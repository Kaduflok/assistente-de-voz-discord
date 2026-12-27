// Reconhece quando o microfone de alguém só está devolvendo o som do próprio bot (caixa de som ligada).
const QUADRO_MS = 20;
const ATRASO_MAX = 75; // quadros: até 1,5 s entre o bot tocar e o som voltar
const MINIMO = 60; // quadros: com menos de 1,2 s não dá para comparar
export const PARECIDO = 0.7;

/** Força de um pedaço de som: raiz da média dos quadrados. */
export function forca(amostras) {
  let s = 0;
  for (const v of amostras) s += v * v;
  return Math.sqrt(s / (amostras.length || 1));
}

/** Guarda a força do som ao longo do tempo, em escala de volume (dB). */
export class Trilha {
  constructor(maximo = Infinity) { this.maximo = maximo; this.quadros = new Map(); }

  anotar(valor, agora = Date.now()) {
    this.quadros.set(Math.floor(agora / QUADRO_MS), 20 * Math.log10(valor + 1e-3));
    if (this.quadros.size > this.maximo) this.quadros.delete(this.quadros.keys().next().value);
  }

  /** Média com os vizinhos, porque os pacotes não chegam na hora exata. */
  em(q) {
    let s = 0, n = 0;
    for (let i = q - 1; i <= q + 1; i++) if (this.quadros.has(i)) { s += this.quadros.get(i); n++; }
    return n ? s / n : undefined;
  }
}

/** De 0 a 1: quanto as subidas e descidas do microfone acompanham as do som que o bot tocou. */
export function semelhanca(microfone, tocado) {
  const qs = [...microfone.quadros.keys()];
  if (qs.length < MINIMO) return 0;
  const mic = qs.map((q) => microfone.em(q));
  let maior = 0;
  for (let atraso = 0; atraso <= ATRASO_MAX; atraso++) {
    let n = 0, x = 0, y = 0, xx = 0, yy = 0, xy = 0;
    for (let i = 0; i < qs.length; i++) {
      const b = tocado.em(qs[i] - atraso);
      if (b === undefined) continue;
      const a = mic[i];
      n++; x += a; y += b; xx += a * a; yy += b * b; xy += a * b;
    }
    if (n < MINIMO || n < qs.length * 0.8) continue;
    const d = Math.sqrt((n * xx - x * x) * (n * yy - y * y));
    if (d > 0) maior = Math.max(maior, (n * xy - x * y) / d);
  }
  return maior;
}
