// Testa os pedidos de música e toca alguns segundos do SoundCloud, sem Discord. Uso: node scripts/teste-musica.mjs [pedido]
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, readdirSync, rmdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { setTimeout as esperar } from 'node:timers/promises';
import { abrirMusica, apagarRestos, buscarMusica, buscarPlaylist, corrigirNome, datas, entenderMusica, faltaParaMusica, nomeDaFaixa, ordenar } from '../src/musica.js';

import { pareceChamar, pediuParaSair, semCirilico } from '../src/texto.js';

const pedido = (t) => entenderMusica(t)?.pedido;
const acao = (t) => entenderMusica(t)?.acao;
for (const [frase, certo] of [
  ['assistente toque merdas acontecem do lilgiela', 'merdas acontecem do lilgiela'],
  ['Assistente, toca Merdas Acontecem do Lil Giela.', 'Merdas Acontecem do Lil Giela'],
  ['Ô Assistente, você pode tocar a música Coração de Papel pra mim, por favor?', 'Coração de Papel'],
  ['toca aí uma música do Djavan, Assistente!', 'Djavan'],
  ['Assistente, coloca a música chamada Oceano', 'Oceano'],
  ['Luna, toca Oceano', 'Oceano'],
  ['coloca oceano do djavan', 'oceano do djavan'],
  ['Assistente, bota pra tocar Evidências no SoundCloud', 'Evidências'],
  ['assistente toca https://soundcloud.com/Abc/Def', 'https://soundcloud.com/Abc/Def'],
]) assert.equal(pedido(frase), certo, frase);
for (const f of ['Assistente, você toca violão?', 'Assistente, você consegue tocar música?', 'Assistente, coloca fé nisso', 'Assistente, coloca a culpa do jogo em mim', 'Assistente, o que você acha de tocar bateria?', 'Assistente, para de mentir', 'Assistente, passa a receita', 'Assistente, coloca somente isso', 'Assistente']) {
  assert.equal(entenderMusica(f), null, f);
}
for (const [frase, certo] of [
  ['Assistente, toca a playlist Sertanejo 2026', 'Sertanejo 2026'],
  ['Assistente, coloca uma playlist de rock pra gente', 'rock'],
  ['Assistente, toca uma play list do Lil Giela', 'Lil Giela'],
  ['Assistente, escolhe uma playlist de pagode', 'pagode'],
]) assert.deepEqual(entenderMusica(frase), { acao: 'playlist', pedido: certo }, frase);
for (const f of ['Assistente, escolhe uma playlist', 'Assistente, escolhe você uma playlist pra tocar', 'Assistente, coloca uma playlist aí', 'Assistente, toca outra playlist', 'Assistente, troca de playlist',
  'Assistente, toca uma música aí', 'Assistente, toca qualquer coisa', 'Assistente, toca o que você quiser', 'Assistente, escolhe uma música pra gente', 'Assistente, escolhe uma música boa', 'Assistente, coloca uma playlist bem legal']) assert.equal(acao(f), 'escolher', f);
for (const f of ['Assistente, para a música', 'Assistente, para a playlist', 'assistente para', 'Assistente, para de tocar!', 'desliga o som, Assistente', 'Tire essa música aí, Assistente, pelo amor de Deus.', 'Assistente, parar música.']) assert.equal(acao(f), 'parar', f);
for (const f of ['Assistente, pula essa', 'Assistente, próxima música', 'Assistente, passa pra próxima', 'pula essa musica', 'Assistente, pode pular essa música?', 'Assistente, pula essa música chata', 'Assistente, pula pra próxima faixa', 'Assistente, vai pra próxima', 'assistente skip']) assert.equal(acao(f), 'pular', f);
// A transcrição paga só entra quando parece que chamaram o bot.
for (const f of ['Assistente, oi', 'Acistente, sai da call.', 'Assis tente, toca Oceano', 'Luna, tudo bem?', 'pula essa, Lunah']) assert(pareceChamar(f, ['Luna', 'Assistente']), f);
for (const f of ['Tudo bem com você?', 'todo mundo foi embora', 'ele fez de tudo', 'bota mais uma aí', 'eu assisti um filme', 'vocês assistem isso?', 'a gente joga depois', 'tirei nota boa', '']) assert(!pareceChamar(f, ['Luna', 'Assistente']), f);
for (const f of ['Assistente, sai da call.', 'Ô Assistente, sai da ligação.', 'sai da chamada, assistente', 'Assistente, sai da calma.']) assert(pediuParaSair(f), f);
for (const f of ['Assistente, o Beto sai da call toda hora', 'Beto, sai da call', 'Assistente, sai dessa']) assert(!pediuParaSair(f), f);
assert.equal(corrigirNome('sete do sete Lil Gela', ['Lilgiela']), 'sete do sete Lilgiela');
assert.equal(pedido('Assistente, eu pedi a música Oceano do Djavan.'), 'Oceano do Djavan');
assert.equal(entenderMusica('Assistente, eu pedi desculpa pra ela'), null);
for (const f of ['Vou olhar essa música, Assistente.', 'Olá, música, Assistente.', 'Assistente, bula essa música']) assert.equal(entenderMusica(f)?.duvida, true, f);
assert.equal(entenderMusica('Assistente, olha essa música que legal'), null);
assert.equal(semCirilico('Ассистенте пара музика.'), 'assistente para musica.');
assert.equal(semCirilico('Olá, Assistente!'), 'Olá, Assistente!');
assert.equal(acao('Assistente, pausa a música'), 'pausar');
assert.equal(acao('Assistente, continua a música'), 'continuar');

// Nomes mal transcritos viram o certo; os de outros artistas ficam como estão.
for (const d of ['Liu Gela', 'Ligela', 'Lugela', 'Liguela', 'Lil Gela', 'lilgiela']) assert.equal(corrigirNome(d, ['Lilgiela']), 'Lilgiela', d);
assert.equal(corrigirNome('mamacita do Lil Gela', ['Lilgiela']), 'mamacita do Lilgiela');
assert.equal(corrigirNome('7 do 7, Lil Gela', ['Lilgiela']), '7 do 7, Lilgiela');
assert.equal(pedido('Assistente, tocar 7 do 7, Lil Gela.'), '7 do 7, Lil Gela');
for (const d of ['Ludmilla', 'Liniker', 'Anitta', 'Luísa Sonza', 'Marília Mendonça', 'Oceano do Djavan', 'Garota de Ipanema', 'Evidências', 'Gabriela', 'Aquarela', 'Tim Maia', 'Tokio Hotel', 'emo']) assert.equal(corrigirNome(d), d);

for (const [d, c] of [['07 barra 07 do Lilgiela', '07/07 do Lilgiela'], ['7 do 7, Lilgiela', '07/07, Lilgiela'], ['Sete do sete do Lilgiela', '07/07 do Lilgiela'], ['7/7 do Lilgiela', '07/07 do Lilgiela'], ['Cinco do Djavan', 'Cinco do Djavan'], ['99 do 40', '99 do 40']]) assert.equal(datas(d), c);

const f = (titulo, autor, segundos = 180) => ({ titulo, autor, segundos });
assert.equal(ordenar([f('Oceano (speed + grave)', 'x'), f('Oceano', 'fã'), f('Oceano', 'Djavan'), f('Oceano', 'Djavan', 30)], 'oceano do djavam')[0].autor, 'Djavan');
assert.equal(ordenar([f('Oceano', 'Djavan'), f('Oceano (Remix)', 'x')], 'oceano remix')[0].autor, 'x');
assert.equal(nomeDaFaixa(f('Oceano (prod. y) [HD]', 'Djavan')), 'Oceano, de Djavan');
assert.equal(nomeDaFaixa(f('Oi', '☆LiL GiELA33☆')), 'Oi, de LiL GiELA33');
assert.deepEqual((await buscarMusica('https://127.0.0.1/x')).faixas, [], 'só link do SoundCloud');
assert.deepEqual(await faltaParaMusica(), []);
console.log('Pedidos de música: tudo certo.');

// Restos de um bot fechado à força somem; os de um bot ligado ficam.
const restos = [path.join(tmpdir(), 'assistente-musica-99999999-abcdef'), path.join(tmpdir(), `assistente-musica-${process.ppid}-abcdef`)];
restos.forEach((p) => mkdirSync(p, { recursive: true }));
await apagarRestos();
assert.deepEqual(restos.map(existsSync), [false, true]);
rmdirSync(restos[1]);

const procura = process.argv.slice(2).join(' ') || 'merdas acontecem do lilgiela';
let t = performance.now();
const { faixas } = await buscarMusica(procura);
console.log(`  [${Math.round(performance.now() - t)} ms] ${procura} -> ${faixas.map((x) => `${x.titulo} (${x.autor})`).slice(0, 3).join(' | ')}`);
assert(faixas.length);
t = performance.now();
const m = await abrirMusica(faixas[0]);
console.log(`  [${Math.round(performance.now() - t)} ms] começou: ${nomeDaFaixa(m.faixa)}`);
const partes = [];
for await (const p of m.fluxo) { partes.push(p); if (partes.reduce((n, x) => n + x.length, 0) >= 192000 * 20) break; }
const pcm = Buffer.concat(partes);
let pico = 0;
for (let i = 0; i < pcm.length - 1; i += 2) pico = Math.max(pico, Math.abs(pcm.readInt16LE(i)));
console.log(`  ${(pcm.length / 192000).toFixed(1)} s de som, volume máximo ${Math.round(pico / 327.68)}%`);
assert(pcm.length >= 192000 * 20 && pico > 500);
m.fechar();
// Várias ao mesmo tempo têm de vir inteiras: já aconteceu de um download cortar o outro.
await Promise.all(faixas.slice(0, 5).map(async (faixa) => {
  const x = await abrirMusica(faixa);
  let n = 0;
  for await (const p of x.fluxo) n += p.length;
  console.log(`  inteira: ${Math.round(n / 192000)} de ${Math.round(faixa.segundos)} s, ${nomeDaFaixa(faixa)}`);
  assert(n / 192000 > faixa.segundos - 3);
}));
await Promise.all([['sertanejo', { sortear: true }], ['lilgiela', {}]].map(async ([tema, o]) => {
  const p = await buscarPlaylist(tema, undefined, o);
  console.log(`  playlist "${tema}" -> ${nomeDaFaixa(p)} (${p.faixas.length} faixas)`);
  assert(p.faixas.length >= 3);
  const ultima = await abrirMusica(p.faixas.at(-1)); // sem título, mas tem de abrir
  ultima.fechar();
  console.log(`  última da playlist: ${nomeDaFaixa(ultima.faixa)}`);
  assert(ultima.faixa.titulo, 'o nome aparece ao abrir');
  const link = await buscarMusica(p.url);
  assert(link.playlist && link.faixas.length === p.faixas.length);
}));
// Pedido comprido: a busca direta do SoundCloud não acha nada.
const comprido = await buscarPlaylist('emorap brasileiro com lilgiela');
console.log(`  pedido comprido -> ${nomeDaFaixa(comprido)} (${comprido.faixas.length} faixas)`);
assert(comprido.faixas.length >= 3);
await esperar(1500);
assert.deepEqual(readdirSync(tmpdir()).filter((n) => n.startsWith(`assistente-musica-${process.pid}-`)), [], 'não sobra música no disco');
console.log('SoundCloud: tudo certo.');
