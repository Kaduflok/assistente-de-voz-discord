import OpusScript from 'opusscript';
import { Readable } from 'node:stream';
import { StreamType, createAudioResource } from '@discordjs/voice';
import { Trilha } from './eco.js';

const AMOSTRAS = 960; // 20 ms a 48 kHz
const QUADRO = AMOSTRAS * 4; // estéreo, 16 bits
const FOLGA = 25; // quadros de silêncio antes de desligar o som
const SEGURA = 35; // quadros com a música ainda baixa depois da fala, para não subir entre as frases
const PASSO = 0.1; // quanto o volume anda por quadro: muda em uns 0,2 s, sem tranco

/** Volume da música enquanto o bot fala: bem abaixo da voz, mesmo com a música em 100%. */
const baixo = (volume) => Math.min(volume * 0.3, 0.12);

/** Junta a voz e a música em um som só. Quando a voz entra, a música continua, mais baixa. */
export class Misturador {
  constructor(player) {
    this.player = player;
    this.opus = new OpusScript(48000, 2, OpusScript.Application.AUDIO);
    this.voz = null; // { fluxo, acabar }
    this.musica = null; // { fluxo, aoAcabar }
    this.volume = 1;
    this.pausada = false;
    this.ganho = 0; // volume da música neste instante
    this.segura = 0;
    this.atenuada = false; // alguém está falando: a música abaixa para o bot entender
    this.tocado = new Trilha(2500); // força do que saiu nos últimos 50 s, para reconhecer o eco
    this.vazios = 0;
    this.saida = null;
    // Se o tocador cair, o próximo som liga de novo.
    player.on('error', () => { this.saida = null; if (this.voz || this.musica) this.ligar(); });
  }

  /** Toca a fala. Termina quando ela acaba ou quando `sinal` cancela. */
  falar(audio, sinal) {
    if (sinal.aborted) return Promise.resolve();
    this.voz?.acabar();
    return new Promise((resolve) => {
      const pedacos = async function* () {
        for await (const pcm of audio) for (let i = 0; i < pcm.length; i += QUADRO) yield pcm.subarray(i, i + QUADRO);
      };
      const fluxo = Readable.from(pedacos(), { objectMode: false });
      const voz = { fluxo, acabar: () => {
        sinal.removeEventListener('abort', voz.acabar);
        if (this.voz === voz) this.voz = null;
        fluxo.destroy();
        resolve();
      } };
      fluxo.on('error', (e) => { if (e.name !== 'AbortError') console.error('erro ao falar:', e.message); });
      sinal.addEventListener('abort', voz.acabar);
      this.voz = voz;
      this.ligar();
    });
  }

  /** Começa uma música (48 kHz, estéreo, 16 bits). `aoAcabar` é chamado só se ela chegar ao fim. */
  tocarMusica(fluxo, volume, aoAcabar) {
    fluxo.on('error', (e) => console.error('erro na música:', e.message));
    this.musica = { fluxo, aoAcabar };
    this.volume = volume;
    this.pausada = false;
    this.ganho = this.voz ? baixo(volume) : volume;
    this.ligar();
  }

  tirarMusica() { this.musica = null; }

  pausar(sim) {
    this.pausada = sim;
    if (this.musica) this.ligar();
  }

  ligar() {
    this.vazios = 0;
    if (this.saida) return;
    // Guarda só um quadro pronto, para a voz entrar e parar na hora.
    const saida = this.saida = new Readable({ objectMode: true, highWaterMark: 1, read: () => {
      const pcm = this.saida === saida ? this.misturar() : null;
      if (pcm) return saida.push(this.opus.encode(pcm, AMOSTRAS));
      if (this.saida === saida) this.saida = null;
      saida.push(null);
    } });
    this.player.play(createAudioResource(saida, { inputType: StreamType.Opus }));
  }

  /** Os próximos 20 ms de som, ou null se não houver mais nada. */
  misturar() {
    const voz = this.voz && ler(this.voz.fluxo);
    if (voz === FIM) this.voz.acabar();
    const temVoz = Buffer.isBuffer(voz);
    this.segura = temVoz ? SEGURA : Math.max(0, this.segura - 1);

    let musica = this.musica && !this.pausada ? ler(this.musica.fluxo) : null;
    if (musica === FIM) {
      const { aoAcabar } = this.musica;
      this.musica = musica = null;
      queueMicrotask(aoAcabar);
    }

    const ativo = this.voz || (this.musica && !this.pausada);
    this.vazios = ativo ? 0 : this.vazios + 1;
    if (this.vazios > FOLGA) return null;

    const alvo = this.segura || this.atenuada ? baixo(this.volume) : this.volume;
    const antes = this.ganho;
    this.ganho = antes < alvo ? Math.min(alvo, antes + PASSO) : Math.max(alvo, antes - PASSO);
    const pcm = Buffer.alloc(QUADRO);
    let soma = 0;
    for (let i = 0; i < QUADRO; i += 2) {
      let v = temVoz && i + 1 < voz.length ? voz.readInt16LE(i) : 0;
      if (musica && i + 1 < musica.length) v += musica.readInt16LE(i) * (antes + (this.ganho - antes) * (i / QUADRO));
      v = Math.max(-32768, Math.min(32767, Math.round(v)));
      pcm.writeInt16LE(v, i);
      soma += (v / 32768) ** 2;
    }
    this.tocado.anotar(Math.sqrt(soma / (QUADRO / 2)));
    return pcm;
  }

  fechar() {
    this.voz?.acabar();
    this.musica = null;
    this.saida = null;
    this.player.stop(true);
  }
}

const FIM = Symbol('fim');

/** Lê 20 ms. Devolve null se o som ainda não chegou e FIM se acabou. */
function ler(fluxo) {
  const b = fluxo.read(QUADRO);
  if (b) return b;
  return fluxo.readableEnded || fluxo.destroyed ? FIM : null;
}
