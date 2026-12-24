// Baixa os modelos de voz para a pasta models/. Uso: npm run baixar
import { existsSync, mkdirSync, createWriteStream, renameSync, rmSync } from 'node:fs';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { pipeline } from 'node:stream/promises';
import { Readable } from 'node:stream';
import path from 'node:path';

const base = 'https://github.com/k2-fsa/sherpa-onnx/releases/download';
const dir = path.resolve(import.meta.dirname, '../models');

const itens = [
  ['asr-models/silero_vad.onnx', 'silero_vad.onnx'],
  ['tts-models/sherpa-onnx-supertonic-3-tts-int8-2026-05-11.tar.bz2', 'sherpa-onnx-supertonic-3-tts-int8-2026-05-11'],
  ['asr-models/sherpa-onnx-nemo-parakeet-tdt-0.6b-v3-int8.tar.bz2', 'sherpa-onnx-nemo-parakeet-tdt-0.6b-v3-int8'],
];

// O tar do Windows trava com arquivos bz2; por isso usa o bzip2 que vem com o Git.
const bzip2Git = 'C:\\Program Files\\Git\\mingw64\\bin\\bzip2.exe';
const bzip2 = process.platform === 'win32' && existsSync(bzip2Git) ? bzip2Git : 'bzip2';
const tar = process.platform === 'win32' ? 'C:\\Windows\\System32\\tar.exe' : 'tar';

/** Descompacta enquanto baixa. */
async function extrair(corpo, destino) {
  const b = spawn(bzip2, ['-dc'], { stdio: ['pipe', 'pipe', 'inherit'] });
  const t = spawn(tar, ['-xf', '-'], { cwd: destino, stdio: ['pipe', 'inherit', 'inherit'] });
  const fins = Promise.all([once(b, 'close'), once(t, 'close')]);
  const [, , [[cb], [ct]]] = await Promise.all([pipeline(corpo, b.stdin), pipeline(b.stdout, t.stdin), fins]);
  if (cb || ct) throw new Error('falha ao extrair');
}

mkdirSync(dir, { recursive: true });
await Promise.all(itens.map(async ([url, destino]) => {
  const final = path.join(dir, destino);
  if (existsSync(final)) { console.log('já existe:', destino); return; }
  console.log('baixando:', destino);
  const r = await fetch(`${base}/${url}`);
  if (!r.ok) throw new Error(`${destino}: HTTP ${r.status}`);
  const corpo = Readable.fromWeb(r.body);
  // Só ganha o nome final depois de completo.
  const parcial = final + '.parcial';
  rmSync(parcial, { recursive: true, force: true });
  if (url.endsWith('.tar.bz2')) {
    mkdirSync(parcial);
    await extrair(corpo, parcial);
    renameSync(path.join(parcial, destino), final);
    rmSync(parcial, { recursive: true });
  } else {
    await pipeline(corpo, createWriteStream(parcial));
    renameSync(parcial, final);
  }
  console.log('pronto:', destino);
}));
