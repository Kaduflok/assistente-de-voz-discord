// Testa tudo menos o Discord: voz -> Opus -> transcrição -> IA -> voz. Uso: npm run teste (ou: node scripts/teste.mjs voz | ia)
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { mkdirSync } from 'node:fs';
import OpusScript from 'opusscript';
import { config } from '../src/config.js';
import { aquecerIA, responder } from '../src/ia.js';
import { chamouBot, criarFiltro, limparParaFala, jaUsados, prepararFala, prepararFalaOnline, separarFrases } from '../src/texto.js';
import { carregarVoz, gerarAudio, paraDiscord, sintetizar, transcrever } from '../src/voz.js';

const sherpa = createRequire(import.meta.url)('sherpa-onnx-node');
const ms = async (nome, f) => { const t = performance.now(); const r = await f(); console.log(`  [${Math.round(performance.now() - t)} ms] ${nome}`); return r; };

const parte = process.argv[2];

console.log('1. Texto');
assert(chamouBot('ô falante, tudo bem?', ['Falante']));
assert(chamouBot('Falantes que horas são', ['Falante']));
assert(!chamouBot('ele fala bastante', ['Falante']));
assert(!chamouBot('o beto saiu', ['Bento']));
assert.equal(limparParaFala('**oi** 😀 https://x.com kkkkkkkk'), 'oi link kk');
assert.equal(prepararFala('[risada] Mano, kkkkk que isso [triste] hahaha!'), '<laugh> Mano, <laugh> que isso <laugh>!');
assert.equal(prepararFalaOnline('[animado] Oi **galera** kkkk 😀 [risada] tchau'), '[animado] Oi galera [rindo] [rindo] tchau');
assert.equal(prepararFala('[bem triste] Poxa.'), 'Poxa.');
assert.equal(prepararFala('[eita! Nossa, mano!] 😅'), 'eita! Nossa, mano!');
assert.equal(prepararFala('ele rs2 falou haver'), 'ele rs2 falou haver');
assert.deepEqual(jaUsados([{ role: 'assistant', content: 'Eita, que isso! Foi bom' }, { role: 'user', content: 'mano' }]), ['eita', 'que isso', 'Eita, que isso!']);
assert.deepEqual(separarFrases('Oi! Tudo bem? Eu es'), [['Oi!', 'Tudo bem?'], 'Eu es']);
assert.deepEqual(separarFrases('Custa 3.5 reais'), [[], 'Custa 3.5 reais']);

const f1 = criarFiltro([{ role: 'assistant', content: 'Nossa, foi bom [risada]' }]);
assert.equal(f1('Eita, que isso! nossa, Ana, que azar!'), 'Ana, que azar!');
assert.equal(f1('[risada] Aff, de novo?'), 'Aff, de novo?');
assert.equal(f1('Aff! Para com isso.'), 'Para com isso.');
assert.equal(f1('Eita!'), '');
assert.equal(f1('Nossa casa caiu.'), 'Nossa casa caiu.');

if (parte !== 'ia') {
console.log('2. Voz e transcrição');
await ms('carregar modelos', carregarVoz);
mkdirSync('dados', { recursive: true });
const enc = new OpusScript(48000, 2);
const dec = new OpusScript(16000, 1);
for (const frase of [`${config.nome}, qual é a capital do Brasil?`, 'Eu queria saber que filme a gente podia assistir hoje de noite.']) {
  const audio = await ms('gerar voz', () => sintetizar(frase));
  const pcm = paraDiscord(audio);
  const partes = [];
  for (let i = 0; i + 3840 <= pcm.length; i += 3840) {
    const p = dec.decode(enc.encode(pcm.subarray(i, i + 3840), 960));
    for (let j = 0; j < p.length; j += 2) partes.push(p.readInt16LE(j) / 32768);
  }
  const texto = await ms('transcrever', () => transcrever(Float32Array.from(partes)));
  console.log(`  disse:   ${frase}\n  entendeu: ${texto}`);
  assert(texto.length > 10);
  sherpa.writeWave('dados/teste.wav', { samples: audio.samples, sampleRate: audio.sampleRate });
}
if (config.vozOnline) {
  const real = globalThis.fetch;
  const ouvir = async (texto) => {
    const t = performance.now(); let inicio = 0; const ps = [];
    for await (const p of await gerarAudio(texto)) { inicio ||= performance.now() - t; ps.push(p); }
    const pcm = Buffer.concat(ps);
    const a = Float32Array.from({ length: Math.floor(pcm.length / 12) }, (_, i) => pcm.readInt16LE(i * 12) / 32768);
    console.log(`  [começa em ${Math.round(inicio)} ms, total ${Math.round(performance.now() - t)} ms, ${(a.length / 16000).toFixed(1)} s de fala] ${await transcrever(a)}`);
    return a;
  };
  console.log('  voz online:');
  await ouvir('[animado] Cheguei, pessoal! Hoje eu tô de muito bom humor, então aproveitem.');
  const a = await ouvir('[triste] Poxa, que notícia ruim, eu sinto muito mesmo. [animado] Mas olha, amanhã é outro dia, e a gente vai jogar junto de novo! [risada] Só não vale cair da cadeira, hein?');
  sherpa.writeWave('dados/voz-online.wav', { samples: a, sampleRate: 16000 });
  globalThis.fetch = async () => new Response('cheio', { status: 429 });
  console.log('  sem a voz online, usa a do PC:');
  assert((await ouvir('Agora é a voz do computador.')).length > 8000);
  globalThis.fetch = real;
}
assert.equal(await transcrever(new Float32Array(32000)), '', 'silêncio não pode virar texto');
assert.equal(await transcrever(Float32Array.from({ length: 32000 }, () => (Math.random() - 0.5) * 0.05)), '', 'ruído não pode virar texto');

}
if (parte !== 'voz') {
console.log(`3. IA (${config.modelo})`);
const historico = [];
const perguntas = process.argv[3] ? process.argv.slice(3) : ['oi, tudo bem?', 'qual é a capital do Brasil?', 'indica um jogo pra jogar com os amigos hoje', 'qual foi a primeira coisa que eu te perguntei sobre o Brasil?'];
await ms('carregar IA', aquecerIA);
for (const p of perguntas) {
  const t = performance.now();
  let primeira = 0, r = '';
  for await (const x of responder([...historico, { role: 'user', content: `Ana: ${p}` }])) {
    r += x;
    if (!primeira && separarFrases(r + ' ')[0].length) primeira = performance.now() - t;
  }
  const [fs, fim] = separarFrases(r);
  r = [...fs, fim].map(criarFiltro(historico)).filter(Boolean).join(' ');
  console.log(`  Ana: ${p}\n  ${config.nome}: ${r.trim()}\n  [1a frase ${Math.round(primeira)} ms, total ${Math.round(performance.now() - t)} ms]`);
  assert(r.trim() && !r.includes('<think>'));
  historico.push({ role: 'user', content: `Ana: ${p}` }, { role: 'assistant', content: r.trim() });
}
}
console.log('Tudo certo.');
