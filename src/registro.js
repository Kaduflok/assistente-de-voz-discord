import { appendFileSync, mkdirSync } from 'node:fs';
import path from 'node:path';
import { lerAjustes, raiz } from './config.js';

const JUNTA_MS = 3000; // o Discord limita mensagens seguidas: junta as linhas antes de mandar
const LIMITE = 1900;

const dois = (n) => String(n).padStart(2, '0');
/** Uma linha só: ninguém consegue inventar outra linha do log com uma quebra no meio da mensagem. */
const limpar = (t) => t.replace(/[\p{Cc}\p{Zl}\p{Zp}]+/gu, ' ').trim();

/** Escreve o que acontece na call em um arquivo por dia e, se escolhido com /logs, em um canal do Discord. */
export class Registro {
  constructor(pasta = path.join(raiz, 'dados', 'logs')) {
    this.pasta = pasta;
    this.espera = new Map(); // guildId -> { guild, linhas, relogio }
  }

  /** `quem` vazio é um aviso do bot, como "Tocando". `como` diz se foi por voz ou pelo chat. */
  anotar(canal, texto, quem = '', como = '') {
    const { guild } = canal;
    const d = new Date();
    const hora = `${dois(d.getHours())}:${dois(d.getMinutes())}:${dois(d.getSeconds())}`;
    const autor = quem ? `${limpar(quem)}${como ? ` (${como})` : ''}: ` : '* ';
    const linha = `[${hora}] [${limpar(canal.name)}] ${autor}${limpar(texto)}`;
    console.log(linha);
    try {
      mkdirSync(this.pasta, { recursive: true });
      const servidor = guild.name.replace(/[^\p{L}\p{N} _-]/gu, '').trim().slice(0, 40);
      const dia = `${d.getFullYear()}-${dois(d.getMonth() + 1)}-${dois(d.getDate())}`;
      appendFileSync(path.join(this.pasta, `${dia} ${servidor} ${guild.id}.txt`), `${linha}\n`);
    } catch (e) { console.error('não consegui escrever o log:', e.message); }

    if (!lerAjustes(guild.id).canalDeLogs) return;
    let e = this.espera.get(guild.id);
    if (!e) this.espera.set(guild.id, e = { guild, linhas: [] });
    e.linhas.push(linha);
    e.relogio ??= setTimeout(() => this.mandar(guild.id), JUNTA_MS);
  }

  /** Manda para o canal do Discord as linhas que estão esperando. */
  async mandar(guildId) {
    const e = this.espera.get(guildId);
    if (!e) return;
    this.espera.delete(guildId);
    clearTimeout(e.relogio);
    const canal = e.guild.channels.cache.get(lerAjustes(guildId).canalDeLogs);
    if (!canal) return;
    const mensagens = [''];
    for (const l of e.linhas) {
      // Em bloco de código: nomes, links e marcações aparecem como texto puro.
      const linha = l.replaceAll('`', "'").slice(0, LIMITE);
      if (mensagens.at(-1).length + linha.length > LIMITE) mensagens.push('');
      mensagens[mensagens.length - 1] += `${linha}\n`;
    }
    try {
      for (const m of mensagens) await canal.send({ content: `\`\`\`\n${m}\`\`\``, allowedMentions: { parse: [] } });
    } catch (erro) { console.error('não consegui mandar o log para o Discord:', erro.message); }
  }

  /** Manda tudo o que falta, antes de desligar. */
  async encerrar() { await Promise.all([...this.espera.keys()].map((id) => this.mandar(id))); }
}

export const registro = new Registro();
