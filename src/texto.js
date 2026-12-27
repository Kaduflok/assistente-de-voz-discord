import { config } from './config.js';

export const normalizar = (s) => s.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();

export function distancia(a, b) {
  let ant = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const cur = [i];
    for (let j = 1; j <= b.length; j++) {
      cur[j] = Math.min(ant[j] + 1, cur[j - 1] + 1, ant[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    }
    ant = cur;
  }
  return ant[b.length];
}

const russas = Object.fromEntries('а a б b в v г g д d е e ё io ж j з z и i й i к k л l м m н n о o п p р r с s т t у u ф f х h ц ts ч ch ш sh щ sh ъ _ ы i ь _ э e ю iu я ia'.split(' ')
  .reduce((l, x, i, t) => (i % 2 ? l : [...l, [x, t[i + 1].replace('_', '')]]), []));

/** Com barulho, a transcrição às vezes ouve português e escreve com letras russas: "Ассистенте пара музика" vira "assistente para musica". */
export function semCirilico(texto) {
  if (!/\p{Script=Cyrillic}/u.test(texto)) return texto;
  return texto.toLowerCase().replace(/\p{Script=Cyrillic}/gu, (l) => russas[l] ?? '').replace(/muzika|muziku/g, 'musica');
}

/** Diz se o texto cita o nome do bot. Nomes longos aceitam um erro de transcrição. */
export function chamouBot(texto, nomes = [config.nome, ...config.apelidos]) {
  const palavras = normalizar(texto).match(/[\p{L}\p{N}]+/gu) || [];
  return nomes.some((n) => {
    const alvo = normalizar(n);
    return palavras.some((p) => p === alvo || (alvo.length >= 6 && distancia(p, alvo) <= 1));
  });
}

/** Diz se a pessoa pode ter chamado o bot, aceitando o nome mal ouvido ("Acistente", "assis tente"). Decide quando vale usar a transcrição paga. */
export function pareceChamar(texto, nomes) {
  if (chamouBot(texto, nomes)) return true;
  const palavras = normalizar(texto).match(/[\p{L}\p{N}]+/gu) ?? [];
  const juntas = palavras.slice(1).map((p, i) => palavras[i] + p); // o nome pode vir partido em dois
  return nomes.map(normalizar).some((n) => [...palavras, ...juntas].some((p) => distancia(p, n) <= Math.floor(n.length / 4)));
}

/** "Assistente, sai da call". A frase toda tem de ser o pedido, porque "sai da call, Beto" é com outra pessoa. */
export function pediuParaSair(texto, nomes = [config.nome, ...config.apelidos]) {
  const n = normalizar(texto).replace(/[^\p{L}\p{N}]+/gu, ' ').trim().split(' ').filter((p) => !nomes.some((x) => normalizar(x) === p)).join(' ');
  return /^(?:(?:o|oh|ei|agora|entao|ja) )*(?:(?:voce |vc )?pode )?(?:sai|saia|sair|desconecta|desconectar)(?: fora)? (?:da|dessa|desta|do) (?:call|chamada|ligacao|canal|calma|cal|col)(?: (?:ai|agora|por favor|ja))*$/.test(n);
}

/** Deixa o texto bom para ser falado: sem links, emojis, código ou marcação. */
export function limparParaFala(texto) {
  return texto
    .replace(/```[\s\S]*?```/g, ' trecho de código ')
    .replace(/https?:\/\/\S+/g, ' link ')
    .replace(/<a?:(\w+):\d+>/g, ' $1 ')
    .replace(/<[@#][!&]?\d+>/g, ' ')
    .replace(/[\p{Extended_Pictographic}\u200d\ufe0f]/gu, '')
    .replace(/[*_~`#>|]/g, '')
    .replace(/(\p{L})\1{3,}/gu, '$1$1')
    .replace(/\s+/g, ' ')
    .trim();
}

/** Texto para a voz: risadas escritas viram risada de verdade. */
export function prepararFala(texto) {
  const partes = texto
    .split(/\[risadas?\]|(?<![\p{L}\p{N}])(?:k{2,}|(?:ha|he|rs){2,}h?)(?![\p{L}\p{N}])/giu)
    .map((p) => limparParaFala(p.replace(/\[[\p{L}\p{N} ]+\]/gu, ' ').replace(/[[\]]/g, ' ')));
  return partes.join(' <laugh> ').replace(/(<laugh>\s*){2,}/g, '<laugh> ').replace(/\s+([,.!?])/g, '$1').trim();
}

const bordoes = ['eita', 'aff', 'nossa', 'oxe', 'mano', 'véi', 'velho', 'uhul', 'que isso', 'tá doido', 'bora', 'caramba', 'putz', 'meu deus', 'ih', 'rapaz', 'cara'];

/** Bordões e começos de frase das últimas respostas, para o bot não repetir. */
export function jaUsados(historico) {
  const falas = historico.filter((h) => h.role === 'assistant').slice(-4).map((h) => h.content);
  const texto = ` ${normalizar(falas.join(' ')).replace(/[^\p{L}\p{N}]+/gu, ' ')} `;
  const comecos = falas.map((f) => f.replace(/\[[^\]]*\]/g, '').trim().split(/\s+/).slice(0, 3).join(' '));
  return [...new Set([...bordoes.filter((b) => texto.includes(` ${normalizar(b)} `)), ...comecos])];
}

const inicioBordao = new RegExp(`^((?:\\[[^\\]]*\\]\\s*)*)(${[...bordoes, 'uhu', 'ah', 'opa'].join('|')})(?:\\s*[,!?.…]+\\s*|$)`, 'iu');

/**
 * Cria um filtro que corta bordões do começo das frases: os proibidos na config e os já ditos há pouco.
 * A IA nem sempre obedece ao pedido de não repetir, por isso o corte é feito aqui.
 */
export function criarFiltro(historico) {
  const ditos = new Set([...(config.bordoesProibidos ?? []), ...jaUsados(historico)].map(normalizar));
  const riuAgora = /\[risada/i.test(historico.findLast((h) => h.role === 'assistant')?.content ?? '');
  return (frase) => {
    let f = riuAgora ? frase.replace(/\[risadas?\]\s*/gi, '') : frase;
    let m;
    while ((m = f.match(inicioBordao))) {
      const b = normalizar(m[2]);
      if (!ditos.has(b)) { ditos.add(b); break; }
      f = m[1] + f.slice(m[0].length).replace(/^\p{Ll}/u, (l) => l.toUpperCase());
    }
    return f.trim();
  };
}

/** Texto para a voz online, que entende emoções entre colchetes, como [triste]. */
export function prepararFalaOnline(texto) {
  return texto
    .replace(/(?<![\p{L}\p{N}])(?:k{2,}|(?:ha|he|rs){2,}h?)(?![\p{L}\p{N}])/giu, '[risada]')
    .split(/(\[[\p{L} ,]{2,40}\])/u)
    .map((p, i) => (i % 2 ? p.replace(/^\[risadas?\]$/i, '[rindo]') : limparParaFala(p)))
    .filter(Boolean).join(' ').replace(/\s+([,.!?])/g, '$1').trim();
}

/** Texto para o chat: a risada vira kkkk e as outras emoções somem. */
export const prepararEscrita = (texto) => texto
  .replace(/\[risadas?\]/gi, 'kkkk').replace(/\[[\p{L} ,]{2,40}\]\s*/gu, '').trim();

/** Tira do começo do buffer as frases já completas. Devolve [frases, resto]. */
export function separarFrases(buffer) {
  const frases = [];
  let resto = buffer;
  let m;
  while ((m = resto.match(/^([\s\S]*?[.!?…]+["')\]]*)\s+([\s\S]*)$/)) || (m = resto.match(/^([^\n]+)\n+([\s\S]*)$/))) {
    if (m[1].trim()) frases.push(m[1].trim());
    resto = m[2];
  }
  return [frases, resto];
}
