import { createRequire } from 'node:module';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { chaveOpenRouter, config, personagens, raiz } from './config.js';
import { pareceChamar, prepararFala, prepararFalaOnline, semCirilico } from './texto.js';

const sherpa = createRequire(import.meta.url)('sherpa-onnx-node');
const modelo = (...p) => path.join(raiz, 'models', ...p);
const parakeet = 'sherpa-onnx-nemo-parakeet-tdt-0.6b-v3-int8';
const supertonic = 'sherpa-onnx-supertonic-3-tts-int8-2026-05-11';

// Nomes que a transcrição costuma errar: ela passa a prestar mais atenção neles. "/" e ":" separam os itens.
const nomes = (config.nomesDificeis ?? []).map((n) => n.replace(/[/:]/g, ' ').trim()).filter(Boolean).map((n) => `${n} :3`).join('/');
// Com música tocando, presta atenção também nos comandos.
const comandos = (nome) => [nome, 'pula essa música', 'pula a música', 'para a música', 'próxima música'].map((n) => `${n} :2`).join('/');

let stt, tts, vad;

export async function carregarVoz() {
  [stt, tts] = await Promise.all([
    sherpa.OfflineRecognizer.createAsync({
      featConfig: { sampleRate: 16000, featureDim: 80 },
      modelConfig: {
        transducer: {
          encoder: modelo(parakeet, 'encoder.int8.onnx'),
          decoder: modelo(parakeet, 'decoder.int8.onnx'),
          joiner: modelo(parakeet, 'joiner.int8.onnx'),
        },
        tokens: modelo(parakeet, 'tokens.txt'),
        modelType: 'nemo_transducer',
        numThreads: config.threads,
        provider: 'cpu',
        ...(nomes && { modelingUnit: 'bpe', bpeVocab: modelo(parakeet, 'bpe.vocab') }),
      },
      ...(nomes && { decodingMethod: 'modified_beam_search', maxActivePaths: 4 }),
    }),
    sherpa.OfflineTts.createAsync({
      model: {
        supertonic: {
          durationPredictor: modelo(supertonic, 'duration_predictor.int8.onnx'),
          textEncoder: modelo(supertonic, 'text_encoder.int8.onnx'),
          vectorEstimator: modelo(supertonic, 'vector_estimator.int8.onnx'),
          vocoder: modelo(supertonic, 'vocoder.int8.onnx'),
          ttsJson: modelo(supertonic, 'tts.json'),
          unicodeIndexer: modelo(supertonic, 'unicode_indexer.bin'),
          voiceStyle: modelo(supertonic, 'voice.bin'),
        },
        numThreads: config.threads,
        provider: 'cpu',
      },
      maxNumSentences: 1,
    }),
  ]);
  vad = new sherpa.Vad({
    sileroVad: { model: modelo('silero_vad.onnx'), threshold: 0.5, minSpeechDuration: 0.25, minSilenceDuration: 0.3, windowSize: 512 },
    sampleRate: 16000,
    numThreads: 1,
  }, 40);
  // Prepara já a voz de cada personagem, para a primeira fala não demorar.
  if (livres().length) for (const p of Object.values(personagens)) referenciaDe(p).catch((e) => console.warn(`Não consegui preparar a voz de ${p.nome}: ${e.message}`));
}

/** Diz se há voz humana no áudio (16 kHz mono). Evita transcrever ruído. */
function temFala(amostras) {
  vad.reset();
  vad.clear();
  for (let i = 0; i + 512 <= amostras.length; i += 512) vad.acceptWaveform(amostras.subarray(i, i + 512));
  vad.flush();
  const tem = !vad.isEmpty();
  vad.clear();
  return tem;
}

// ---------- transcrição online, com a do PC de reserva ----------

const PRAZO_TRANSCRICAO_MS = 2500;
const termos = (nome) => [...new Set([nome, ...(config.nomesDificeis ?? []), 'playlist', 'SoundCloud', 'pula a música', 'para a música', 'sai da call'])];
let transcricaoVolta = 0; // quando a online volta a ser tentada, depois de falhar

export const usandoTranscricaoOnline = () => Boolean(config.transcricaoOnline && chaveOpenRouter);

/** Arquivo WAV de 16 bits, mono. */
function wav(amostras, taxa = 16000) {
  const b = Buffer.alloc(44 + amostras.length * 2);
  b.write('RIFF', 0); b.writeUInt32LE(b.length - 8, 4); b.write('WAVEfmt ', 8); b.writeUInt32LE(16, 16);
  b.writeUInt16LE(1, 20); b.writeUInt16LE(1, 22); b.writeUInt32LE(taxa, 24); b.writeUInt32LE(taxa * 2, 28); b.writeUInt16LE(2, 32); b.writeUInt16LE(16, 34);
  b.write('data', 36); b.writeUInt32LE(amostras.length * 2, 40);
  for (let i = 0; i < amostras.length; i++) b.writeInt16LE(Math.max(-32768, Math.min(32767, Math.round(amostras[i] * 32767))), 44 + i * 2);
  return b;
}

async function transcreverOnline(amostras, nome) {
  const r = await fetch('https://openrouter.ai/api/v1/audio/transcriptions', {
    method: 'POST',
    // Fala comprida leva mais tempo para enviar e ler.
    signal: AbortSignal.timeout(PRAZO_TRANSCRICAO_MS + Math.round(amostras.length / 160)),
    headers: { 'content-type': 'application/json', authorization: `Bearer ${chaveOpenRouter}` },
    body: JSON.stringify({
      model: config.transcricaoOnline,
      language: 'pt',
      keyterms: termos(nome),
      provider: { zdr: true }, // só serviços que não guardam o áudio
      input_audio: { data: wav(amostras).toString('base64'), format: 'wav' },
    }),
  });
  if (!r.ok) throw Object.assign(new Error(`HTTP ${r.status} ${(await r.text()).slice(0, 150)}`), { segundos: r.status === 429 ? 20 : 300 });
  // Tira avisos de som, como "(risos)" e "[música]", e as aspas dos nomes de música.
  return String((await r.json()).text ?? '').replace(/\([^)]*\)|\[[^\]]*\]|["“”]/g, ' ').replace(/\s+/g, ' ').trim();
}

async function transcreverNoPC(amostras, comMusica, nome) {
  const s = nomes ? stt.createStream(comMusica ? `${nomes}/${comandos(nome)}` : nomes) : stt.createStream();
  s.acceptWaveform({ samples: amostras, sampleRate: 16000 });
  return semCirilico((await stt.decodeAsync(s)).text.trim());
}

/**
 * Transforma áudio (Float32Array, 16 kHz mono) em texto. Devolve '' se não houver fala.
 * O PC transcreve tudo. Com `online`, o modelo pago só entra quando o PC ouve o nome do bot ou algo parecido.
 */
export async function transcrever(amostras, { comMusica = false, online = false, chamados = [config.nome] } = {}) {
  if (!temFala(amostras)) return '';
  const texto = await transcreverNoPC(amostras, comMusica, chamados[0]);
  if (!online || !usandoTranscricaoOnline() || Date.now() < transcricaoVolta || !pareceChamar(texto, chamados)) return texto;
  try { return await transcreverOnline(amostras, chamados[0]); } catch (e) {
    transcricaoVolta = Date.now() + (e.segundos ?? 20) * 1000;
    console.warn(`A transcrição online falhou (${e.message}); uso a do PC.`);
    return texto;
  }
}

/** Transforma texto em áudio. Devolve { samples, sampleRate }. */
export const sintetizar = (texto, voz = config.voz) =>
  tts.generateAsync({
    text: texto,
    enableExternalBuffer: false,
    // numSteps: mais passos deixam a voz melhor e mais lenta.
    generationConfig: { sid: voz, speed: config.velocidadeDaVoz, numSteps: config.qualidadeDaVoz, extra: { lang: 'pt' } },
  });

/** Conversor para o formato do Discord: 48 kHz, estéreo, 16 bits. Aceita o áudio em pedaços. */
function conversor(taxa) {
  const r = new sherpa.LinearResampler(taxa, 48000);
  return (amostras, fim) => {
    const a = fim ? r.flush(amostras) : r.resample(amostras);
    const pcm = Buffer.alloc(a.length * 4);
    for (let i = 0; i < a.length; i++) {
      const v = Math.max(-32768, Math.min(32767, Math.round(a[i] * 32767)));
      pcm.writeInt16LE(v, i * 4);
      pcm.writeInt16LE(v, i * 4 + 2);
    }
    return pcm;
  };
}

export const paraDiscord = ({ samples, sampleRate }) => conversor(sampleRate)(samples, true);

// ---------- voz online (Fish), com a voz do PC de reserva ----------

const ESPERA_MS = 4000;
const bloqueadas = new Map(); // modelo -> quando volta a ser tentado
const { modelos: online = [] } = config.vozOnline ?? {};
const referencias = new Map();
const FRASE_PADRAO = 'Poxa, Ana... sinto muito mesmo. Doze anos é uma vida inteira juntos. Espera, o Beto passou na faculdade? Que orgulho!';
/** O som e o texto que ensinam a voz do personagem. Sem amostra, a voz do PC dele fala uma frase e serve de modelo. */
async function criarReferencia({ amostra, textoDaAmostra, voz }) {
  let data, format = 'wav', text = FRASE_PADRAO;
  if (amostra) {
    data = readFileSync(path.join(raiz, amostra));
    format = path.extname(amostra).slice(1);
    text = textoDaAmostra;
  } else {
    const { samples, sampleRate } = await sintetizar(FRASE_PADRAO, voz);
    data = wav(samples, sampleRate);
  }
  return [{ type: 'input_audio', input_audio: { data: data.toString('base64'), format } }, { type: 'text', text }];
}
function referenciaDe(personagem) {
  if (!referencias.has(personagem.id)) referencias.set(personagem.id, criarReferencia(personagem));
  return referencias.get(personagem.id);
}
const livres = () => (chaveOpenRouter ? online.filter((m) => Date.now() >= (bloqueadas.get(m) ?? 0)) : []);

export const usandoVozOnline = () => livres().length > 0;

async function pedirVoz(modeloOnline, texto, sinal, personagem) {
  const referencia = await referenciaDe(personagem);
  const prazo = new AbortController();
  const relogio = setTimeout(() => prazo.abort(new Error('demorou demais')), ESPERA_MS);
  try {
    const r = await fetch('https://openrouter.ai/api/v1/audio/speech', {
      method: 'POST',
      signal: sinal ? AbortSignal.any([sinal, prazo.signal]) : prazo.signal,
      headers: { 'content-type': 'application/json', authorization: `Bearer ${chaveOpenRouter}` },
      body: JSON.stringify({ model: modeloOnline, input: texto, response_format: 'pcm', input_references: referencia }),
    });
    if (!r.ok) {
      const e = new Error(`HTTP ${r.status} ${(await r.text()).slice(0, 150)}`);
      e.segundos = Number(r.headers.get('retry-after')) || (r.status === 429 ? 60 : 300);
      throw e;
    }
    const partes = r.body[Symbol.asyncIterator]();
    const primeira = await partes.next(); // só vale quando o som começa a chegar
    if (primeira.done) throw new Error('veio sem áudio');
    const taxa = Number(/rate=(\d+)/.exec(r.headers.get('content-type'))?.[1]) || 44100;
    return tocarEnquantoChega(primeira.value, partes, taxa);
  } finally { clearTimeout(relogio); }
}

async function* tocarEnquantoChega(primeira, partes, taxa) {
  const converter = conversor(taxa);
  let sobra = Buffer.alloc(0);
  try {
    for (let p = { value: primeira }; !p.done; p = await partes.next()) {
      const b = Buffer.concat([sobra, p.value]);
      const n = b.length >> 1;
      sobra = b.subarray(n * 2);
      yield converter(Float32Array.from({ length: n }, (_, i) => b.readInt16LE(i * 2) / 32768), false);
    }
    yield converter(new Float32Array(0), true);
  } catch (e) {
    if (e.name !== 'AbortError') console.warn('a voz online caiu no meio:', e.message);
  } finally { await partes.return?.().catch(() => {}); }
}

/** Transforma texto em som pronto para o Discord, em pedaços. Devolve null se não houver o que falar. */
export async function gerarAudio(texto, sinal, personagem = personagens.assistente) {
  const falado = prepararFala(texto);
  if (!/[\p{L}\p{N}]/u.test(falado)) return null;
  for (const m of livres()) {
    try { return await pedirVoz(m, prepararFalaOnline(texto), sinal, personagem); } catch (e) {
      if (sinal?.aborted) return null;
      bloqueadas.set(m, Date.now() + (e.segundos ?? 60) * 1000);
      console.warn(`Voz ${m} falhou (${e.message}); uso outra.`);
    }
  }
  return [paraDiscord(await sintetizar(falado, personagem.voz))];
}
