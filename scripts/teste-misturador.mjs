// Confere, com o tocador real do Discord e sem rede, se a voz fica mais alta e a música não para. Uso: node scripts/teste-misturador.mjs
import assert from 'node:assert/strict';
import { Readable } from 'node:stream';
import { setTimeout as esperar } from 'node:timers/promises';
import OpusScript from 'opusscript';
import { NoSubscriberBehavior, createAudioPlayer } from '@discordjs/voice';
import { Misturador } from '../src/misturador.js';

/** Som de um tom só, em pedaços de 20 ms. */
const tom = function* (hz, segundos, forca = 12000) {
  for (let q = 0; q < segundos * 50; q++) {
    const b = Buffer.alloc(3840);
    for (let i = 0; i < 960; i++) { const v = Math.round(forca * Math.sin(2 * Math.PI * hz * (q * 960 + i) / 48000)); b.writeInt16LE(v, i * 4); b.writeInt16LE(v, i * 4 + 2); }
    yield b;
  }
};
/** Força de um tom dentro do som. */
const medir = (pcm, hz) => {
  let s = 0, c = 0;
  const n = pcm.length / 4;
  for (let i = 0; i < n; i++) { const v = pcm.readInt16LE(i * 4); s += v * Math.sin(2 * Math.PI * hz * i / 48000); c += v * Math.cos(2 * Math.PI * hz * i / 48000); }
  return Math.round(2 * Math.hypot(s, c) / n);
};

const player = createAudioPlayer({ behaviors: { noSubscriber: NoSubscriberBehavior.Play, maxMissedFrames: 200 } });
const pacotes = [];
player.subscribe({ state: { status: 'ready' }, prepareAudioPacket: (p) => { pacotes.push(p); }, dispatchAudio: () => true, setSpeaking() {}, onSubscriptionRemoved() {} });
const m = new Misturador(player);
const dec = new OpusScript(48000, 2);
const nivel = () => { const pcm = Buffer.concat(pacotes.splice(0).filter((p) => p.length > 3).slice(-10).map((p) => Buffer.from(dec.decode(p)))); return { musica: medir(pcm, 400), voz: medir(pcm, 1000) }; };
const sinal = () => new AbortController().signal;

let acabou = 0;
m.tocarMusica(Readable.from(tom(400, 8), { objectMode: false }), 1, () => { acabou++; });
await esperar(800);
const so = nivel();
const fala = m.falar(tom(1000, 1), sinal());
await esperar(700);
const junto = nivel();
await fala;
await esperar(1400);
const depois = nivel();
console.log('só música:', so, '| com a voz:', junto, '| depois:', depois);
assert(so.musica > 8000);
assert(junto.voz > 7000 && junto.musica > 500 && junto.voz > junto.musica * 4, 'a voz fica bem mais alta e a música continua');
assert(depois.musica > 8000 && depois.voz < 300, 'a música volta ao volume');

m.atenuada = true; await esperar(500); nivel(); await esperar(250);
const ouvindo = nivel().musica;
assert(ouvindo > 500 && ouvindo < so.musica * 0.3, 'abaixa enquanto alguém fala');
m.atenuada = false; await esperar(500); nivel(); await esperar(250);
assert(nivel().musica > 8000, 'e volta depois');
assert(m.tocado.quadros.size > 50);

const corte = new AbortController();
const longa = m.falar(tom(1000, 5), corte.signal);
await esperar(300); corte.abort(); await longa;
await esperar(150); nivel(); await esperar(250);
assert(nivel().voz < 300, 'parar corta só a voz');

m.pausar(true); await esperar(800);
assert.equal(player.state.status, 'idle', 'pausada e sem voz: silêncio');
await m.falar(tom(1000, 0.3), sinal());
m.pausar(false);
const limite = Date.now() + 5000;
while (!acabou && Date.now() < limite) await esperar(50);
assert.equal(acabou, 1, 'avisa quando a música acaba');
await esperar(800);
assert.equal(player.state.status, 'idle');
pacotes.length = 0;
await m.falar(tom(1000, 0.5), sinal());
assert(nivel().voz > 7000, 'fala normal sem música');
m.fechar();
console.log('Voz com música: tudo certo.');
