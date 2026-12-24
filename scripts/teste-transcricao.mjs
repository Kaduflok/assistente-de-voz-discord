// Testa a transcrição de arquivos com áudio de verdade. Uso: node scripts/teste-transcricao.mjs
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { comandoTranscrever, comandoTranscricao, comandosTranscricao, cortar, transcreverArquivo } from '../src/transcricao.js';
import { carregarVoz, paraDiscord, sintetizar } from '../src/voz.js';

comandosTranscricao.forEach((c) => c.toJSON());
await carregarVoz();
const pasta = mkdtempSync(path.join(os.tmpdir(), 'assistente-teste-'));
const f = (n) => path.join(pasta, n);
const ff = (...a) => execFileSync('ffmpeg', ['-nostdin', '-v', 'error', '-y', ...a]);
const amostra = f('amostra.wav');
try {
  // A amostra é falada pela voz do próprio PC.
  writeFileSync(f('amostra.pcm'), paraDiscord(await sintetizar('Doze anos é uma vida inteira juntos. Espera, o Beto passou na faculdade? Que orgulho, cara!')));
  ff('-f', 's16le', '-ar', '48000', '-ac', '2', '-i', f('amostra.pcm'), amostra);
  // Mensagem de voz (ogg/opus), vídeo e um arquivo de mais de 25 segundos.
  ff('-i', amostra, '-c:a', 'libopus', f('voz.ogg'));
  ff('-f', 'lavfi', '-i', 'color=black:s=64x64:r=5', '-i', amostra, '-shortest', f('video.mp4'));
  ff('-stream_loop', '4', '-i', amostra, f('longo.wav'));
  for (const n of ['voz.ogg', 'video.mp4', 'longo.wav']) {
    const t = await transcreverArquivo(f(n));
    console.log(`  ${n}: ${t.slice(0, 90)}... (${t.length} letras)`);
    assert.match(t, /faculdade/i);
    if (n === 'longo.wav') assert.equal(t.match(/faculdade/gi).length, 5);
  }
  assert(cortar(new Float32Array(16000 * 90)).every((p) => p.length <= 25 * 16000));

  // Uma lista que aponta para outro arquivo do PC não abre.
  writeFileSync(f('lista'), `#EXTM3U\n#EXT-X-TARGETDURATION:9\n#EXTINF:9,\n${f('voz.ogg')}\n#EXT-X-ENDLIST\n`);
  writeFileSync(f('concat'), `ffconcat version 1.0\nfile voz.ogg\n`);
  for (const n of ['lista', 'concat']) await assert.rejects(transcreverArquivo(f(n)), n);

  // Pelo comando, baixando o anexo.
  const servidor = http.createServer(async (q, r) => r.end((await import('node:fs')).readFileSync(q.url === '/voz' ? f('voz.ogg') : f('longo.wav')))).listen(0, '127.0.0.1');
  await new Promise((r) => { servidor.once('listening', r); });
  const pedir = async (rota, extra = {}) => {
    const saida = [];
    await comandoTranscrever({ options: { getAttachment: () => ({ contentType: 'audio/ogg', size: 10, url: `http://127.0.0.1:${servidor.address().port}/${rota}`, ...extra }) },
      reply: async (m) => saida.push(m.content), deferReply: async () => {}, editReply: async (m) => saida.push(m.content ?? m) });
    return saida[0];
  };
  assert.match(await pedir('voz'), /faculdade/i);
  assert.match(await pedir('voz', { contentType: 'image/png' }), /Mande um arquivo/);
  assert.match(await pedir('voz', { size: 1e9 }), /grande/);
  servidor.close();

  // /transcricao
  let r;
  const i = (adm) => ({ memberPermissions: { has: () => adm }, reply: async (m) => { r = m; } });
  await comandoTranscricao(i(false), { dito: ['a'] }); assert(!r.files);
  await comandoTranscricao(i(true), { dito: ['[1] Ana (voz): olá', '[2] Assistente (voz): oi'] }); assert.match(r.files[0].attachment.toString(), /olá\r\n.*oi/);
} finally { rmSync(pasta, { recursive: true, force: true }); }
console.log('Transcrição: tudo certo.');
process.exit(0);
