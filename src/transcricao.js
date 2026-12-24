import { spawn } from 'node:child_process';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { ApplicationCommandType, ContextMenuCommandBuilder, MessageFlags, PermissionFlagsBits, SlashCommandBuilder } from 'discord.js';
import { transcrever } from './voz.js';

const TAXA = 16000;
const MAX_MB = 50;
const MAX_MINUTOS = 10;
const MAX_ESPERA = 3;
// Só arquivos comuns de áudio e vídeo. Listas (como m3u8) poderiam apontar para outros arquivos do PC.
const FORMATOS = 'mov,mp4,m4a,3gp,3g2,mj2,ogg,mp3,wav,flac,aac,matroska,webm';

export const comandosTranscricao = [
  new SlashCommandBuilder().setName('transcrever').setDescription('Transforma um áudio ou vídeo em texto')
    .addAttachmentOption((o) => o.setName('arquivo').setDescription(`Até ${MAX_MB} MB e ${MAX_MINUTOS} minutos`).setRequired(true)),
  new ContextMenuCommandBuilder().setName('Transcrever').setType(ApplicationCommandType.Message),
  new SlashCommandBuilder().setName('transcricao').setDescription('Manda para você um arquivo com tudo o que foi dito nesta call')
    .setDefaultMemberPermissions(PermissionFlagsBits.ManageGuild),
];

/** Lê qualquer áudio ou vídeo como 16 kHz mono. */
function decodificar(arquivo) {
  return new Promise((ok, falhou) => {
    const p = spawn('ffmpeg', [
      '-nostdin', '-v', 'error', '-protocol_whitelist', 'file', '-format_whitelist', FORMATOS, '-i', arquivo,
      '-vn', '-t', String(MAX_MINUTOS * 60), '-ac', '1', '-ar', String(TAXA), '-f', 'f32le', 'pipe:1',
    ], { stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true, timeout: 120_000 });
    const partes = [];
    let erro = '';
    p.stdout.on('data', (d) => partes.push(d));
    p.stderr.on('data', (d) => { erro = (erro + d).slice(-300); });
    p.on('error', falhou);
    p.on('close', (codigo) => {
      if (codigo !== 0) return falhou(new Error(erro.trim() || `ffmpeg saiu com ${codigo}`));
      const b = Buffer.concat(partes);
      return ok(new Float32Array(b.buffer.slice(b.byteOffset, b.byteOffset + b.length - (b.length % 4))));
    });
  });
}

/** Corta em pedaços de até 25 segundos, no ponto mais silencioso perto do fim. */
export function cortar(audio) {
  const max = 25 * TAXA;
  const passo = TAXA / 10;
  const pedacos = [];
  let i = 0;
  while (audio.length - i > max) {
    let melhor = i + max;
    let menor = Infinity;
    for (let p = i + max - 8 * TAXA; p + passo <= i + max; p += passo) {
      let soma = 0;
      for (let k = p; k < p + passo; k++) soma += Math.abs(audio[k]);
      if (soma < menor) { menor = soma; melhor = p + passo / 2; }
    }
    pedacos.push(audio.subarray(i, melhor));
    i = melhor;
  }
  pedacos.push(audio.subarray(i));
  return pedacos;
}

/** Transcreve um arquivo do PC. */
export async function transcreverArquivo(arquivo) {
  const textos = [];
  for (const p of cortar(await decodificar(arquivo))) if (p.length >= TAXA * 0.2) textos.push(await transcrever(p));
  return textos.filter(Boolean).join(' ');
}

let vez = Promise.resolve();
let esperando = 0;

/** /transcrever e o menu "Transcrever" de uma mensagem. */
export async function comandoTranscrever(i) {
  const { targetMessage: msg } = i;
  const anexos = msg ? [...msg.attachments.values(), ...[...(msg.messageSnapshots?.values() ?? [])].flatMap((s) => [...s.attachments.values()])]
    : [i.options.getAttachment('arquivo')];
  const anexo = anexos.find((a) => /^(?:audio|video)\//.test(a.contentType ?? ''));
  const privado = (content) => i.reply({ content, flags: MessageFlags.Ephemeral });
  if (!anexo) return privado(msg ? 'Essa mensagem não tem áudio nem vídeo.' : 'Mande um arquivo de áudio ou vídeo.');
  if (anexo.size > MAX_MB * 1024 * 1024) return privado(`O arquivo é grande demais. O limite é ${MAX_MB} MB.`);
  if (esperando >= MAX_ESPERA) return privado('Já tenho muitos arquivos na fila. Tente daqui a pouco.');
  await i.deferReply({ flags: MessageFlags.Ephemeral });
  esperando++;
  const fazer = async () => {
    const pasta = await mkdtemp(path.join(os.tmpdir(), 'assistente-audio-'));
    try {
      const r = await fetch(anexo.url, { signal: AbortSignal.timeout(60_000) });
      if (!r.ok) throw new Error(`o Discord respondeu ${r.status}`);
      const arquivo = path.join(pasta, 'audio');
      await writeFile(arquivo, Buffer.from(await r.arrayBuffer()));
      return await transcreverArquivo(arquivo);
    } finally { await rm(pasta, { recursive: true, force: true }).catch(() => {}); }
  };
  // Um arquivo por vez, para não travar a call.
  const trabalho = vez.then(fazer);
  vez = trabalho.catch(() => {});
  let texto;
  try { texto = await trabalho; } catch (e) {
    console.error('não consegui transcrever o arquivo:', e.message);
    return i.editReply('Não consegui ler esse arquivo.');
  } finally { esperando--; }
  if (!texto) return i.editReply('Não ouvi ninguém falando nesse arquivo.');
  const corte = (anexo.duration ?? 0) > MAX_MINUTOS * 60 ? `Só os primeiros ${MAX_MINUTOS} minutos:\n` : '';
  if (corte.length + texto.length <= 1900) return i.editReply({ content: corte + texto, allowedMentions: { parse: [] } });
  return i.editReply({ content: `${corte}Ficou grande, então vai em arquivo.`, files: [{ attachment: Buffer.from(`\ufeff${texto}`), name: 'transcricao.txt' }] });
}

/** /transcricao: o que foi dito na call desde que o bot entrou. */
export async function comandoTranscricao(i, sessao) {
  const privado = (content) => i.reply({ content, flags: MessageFlags.Ephemeral });
  // Quem chega depois não pode ler o que foi dito antes; por isso só quem gerencia o servidor.
  if (!i.memberPermissions.has(PermissionFlagsBits.ManageGuild)) return privado('Só quem gerencia o servidor pode pedir a transcrição.');
  if (!sessao) return privado('Não estou em nenhuma call.');
  if (!sessao.dito.length) return privado('Ainda não ouvi nada nesta call.');
  return i.reply({
    content: 'Tudo o que foi dito desde que entrei. Pode ter erros.', flags: MessageFlags.Ephemeral,
    files: [{ attachment: Buffer.from(`\ufeff${sessao.dito.join('\r\n')}`), name: 'transcricao da call.txt' }],
  });
}
