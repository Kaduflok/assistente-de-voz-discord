// Grava uma amostra de cada voz em dados/vozes/. Uso: node scripts/amostras.mjs
import { createRequire } from 'node:module';
import { mkdirSync } from 'node:fs';
import { carregarVoz, paraDiscord, sintetizar, transcrever } from '../src/voz.js';

const { writeWave } = createRequire(import.meta.url)('sherpa-onnx-node');
const frase = 'E aí, galera! Aqui é o Assistente. Hoje eu tô animado, bora jogar alguma coisa? Me conta, como foi o seu dia?';

/** Tom médio da voz em Hz: abaixo de uns 165 costuma ser masculina. */
function tom(a) {
  const tons = [];
  for (let i = 0; i + 1600 < a.length; i += 1600) {
    const q = a.subarray(i, i + 1600);
    const e = q.reduce((s, x) => s + x * x, 0);
    if (e < 5) continue;
    let melhor = 0, atraso = 0;
    for (let d = 40; d < 230; d++) {
      let c = 0;
      for (let j = 0; j + d < 1600; j++) c += q[j] * q[j + d];
      c /= 1600 - d;
      if (c > melhor) { melhor = c; atraso = d; }
    }
    if (melhor * 1600 > e * 0.5) tons.push(16000 / atraso);
  }
  return Math.round(tons.sort((x, y) => x - y)[tons.length >> 1]);
}

await carregarVoz();
mkdirSync('dados/vozes', { recursive: true });
for (let v = 0; v < 10; v++) {
  const t = performance.now();
  const audio = await sintetizar(frase, v);
  const ms = Math.round(performance.now() - t);
  writeWave(`dados/vozes/voz-${v}.wav`, { samples: audio.samples, sampleRate: audio.sampleRate });
  const pcm = paraDiscord(audio);
  const a = Float32Array.from({ length: Math.floor(pcm.length / 12) }, (_, i) => pcm.readInt16LE(i * 12) / 32768);
  console.log(`voz ${v}: ${tom(a)} Hz, ${(a.length / 16000).toFixed(1)}s de fala em ${ms} ms | ${await transcrever(a)}`);
}
