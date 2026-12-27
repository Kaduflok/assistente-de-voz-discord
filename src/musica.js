import { execFile, spawn } from 'node:child_process';
import { once } from 'node:events';
import { mkdtemp, readdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { PassThrough } from 'node:stream';
import { promisify } from 'node:util';
import { config, nomesDeTodos } from './config.js';
import { distancia, normalizar } from './texto.js';

const rodar = promisify(execFile);

// ---------- entender o pedido ----------

const nomes = nomesDeTodos.map(normalizar).join('|');
const inicio = new RegExp(`^(?:[\\s,.!?]+|(?:${nomes}|o|oh|oi|ola|ei|hey|e ai|fala|entao|ai|por favor|(?:voce |vc |tu |ce )?(?:pode|poderia|consegue)|(?:eu )?(?:quero|queria) que (?:voce|vc|tu)|da pra)(?![\\p{L}\\p{N}]))+`, 'u');
const fim = new RegExp(`(?:[\\s,.!?]+(?:${nomes}|ai|por favor|(?:pra|para) (?:mim|gente|nos|a gente)|(?:no|do) sound ?cloud|pelo amor de deus))*[\\s,.!?]*$`, 'u');
const lista = '(?:play ?lists?|pley ?list|pleilist|playlista|album|lista de musicas?)(?![\\p{L}])';
const conhecidos = (config.nomesDificeis ?? []).map(normalizar).join('|') || 'musica';
const tocar = new RegExp(String.raw`^(?:(?:toca|toque|tocar|toques)|(?:quero|queria) ouvir|(?:eu )?pedi(?= .*(?:musica|${conhecidos}))|(?:bota|bote|botar|coloca|coloque|colocar|poe|ponha|por|solta|solte)(?= (?:ai )?(?:(?:pra|para) tocar|(?:(?:a|o|uma|um|aquela|aquele|outra|alguma|qualquer|minha) )?(?:musicas?|som|play ?list|pley ?list|pleilist|playlista|album|lista de)(?![\p{L}])))(?: ai)?(?: (?:pra|para) tocar)?)(?![\p{L}\p{N}])[\s,.]*`, 'u');
const enfeite = /^(?:(?:ai|(?:pra|para) (?:mim|gente|nos|a gente))[\s,]+)*(?:(?:a|o|uma|um|aquela|aquele) )?(?:(?:musica|som|faixa)(?![\p{L}])[\s,:]*(?:chamad[ao] )?(?:(?:do|da|de|dos|das) )?)?/u;
// "uma playlist de rock": o que sobra depois é o tema; sem tema, o bot escolhe.
const playlist = new RegExp(`^(?:(?:ai|a|uma|outra|alguma|qualquer|aquela|minha|(?:pra|para) (?:mim|gente|nos|a gente))[\\s,]+)*${lista}`, 'u');
const escolher = new RegExp(`^(?:escolhe|escolha|escolher|decide|decida|muda|mude|troca|troque|pula|passa)(?: (?:ai|voce|vc|tu|mesmo|a|o|uma|um|umas|de|essa|outra|alguma|qualquer|sozinho))* (?:${lista}|musicas?(?![\\p{L}])|som(?![\\p{L}]))`, 'u');
const antesDoTema = /^(?:[\s,.:]+|(?:(?:pra|para) (?:tocar|mim|gente|nos|a gente)|sozinho|ai|bo[am]s?|bem|legal|massa|voce mesmo|chamad[ao]|do|da|de|dos|das|com)(?![\p{L}\p{N}]))+/u;
const qualquer = /^(?:(?:uma|um|umas|alguma|algum|qualquer|outra) (?:musicas?|som|coisa)|musicas?|som|(?:o )?que (?:voce|vc|tu) (?:quiser|preferir|gostar?|achar melhor))$/;
const controles = {
  parar: /^(?:para|pare|parar|desliga|desligue|tira|tire|tirar)(?: (?:de tocar|com|a|o|essa|esse|musica|faixa|som|isso|tudo|playlist))*$/,
  pular: /^(?:pula|pule|pular|passa|passe|passar|proxima|troca|troque|trocar|muda|mude|mudar|skip|skipa|avanca|vai (?:para|pra) (?:a )?proxima)(?: (?:a|o|essa|esse|esta|este|ai|logo|para|pra|proxima|musica|faixa|som|de|chata|ruim|tambem|tbm|tb|agora|dnv|de novo))*$/,
  pausar: /^(?:pausa|pause|pausar)(?: (?:a|o|essa|esse|musica|som|playlist))*$/,
  continuar: /^(?:continua|continue|continuar|despausa|volta|volte|retoma)(?: (?:a|o|com|tocar|tocando|musica|som|playlist))*$/,
};

/**
 * Diz se um pedido sem o nome do bot é claramente sobre a música que está tocando.
 * "pula essa música" é; "passa" ou "troca" soltos podem ser conversa entre as pessoas.
 */
export function pedidoClaro(texto, acao) {
  const n = normalizar(texto);
  if (acao === 'tocar') return true; // só entra na fila, não troca a atual
  if (acao === 'playlist' || acao === 'escolher') return new RegExp(`(?<![\\p{L}])${lista}`, 'u').test(n);
  if (acao === 'pular' && /(?:pula|pule|pular|skipa?) (?:essa|esta)(?!\p{L})/u.test(n)) return true;
  return /(?<!\p{L})(?:musica|faixa|som|playlist)(?!\p{L})/u.test(n);
}

/**
 * Entende um pedido de música. Devolve { acao, pedido } ou null se a frase for outra coisa.
 * Ações: tocar, playlist, escolher (o bot decide), parar, pular, pausar e continuar.
 */
export function entenderMusica(texto) {
  // Sem acento o texto fica do mesmo tamanho, então dá para cortar o original pela posição.
  const original = texto.normalize('NFC').replace(/\s+/g, ' ');
  const cortar = (s) => original.length - s.length;
  let n = normalizar(original).replace(inicio, '');
  const comeco = cortar(n);
  n = n.replace(fim, '');
  for (const [acao, r] of Object.entries(controles)) if (r.test(n)) return { acao };
  // Com música no fundo, o "pula" costuma ser ouvido como "olha", "olá" ou "bula".
  if (/^(?:vou )?(?:olhar?|ola|ula|bula|pulo|pulha|fula),? (?:a |essa |esta )?musica$/.test(normalizar(original).replace(fim, '').replace(/^[\s,.!?]+/, '').replace(new RegExp(`^(?:${nomes})[\\s,.!?]+`, 'u'), ''))) return { acao: 'pular', duvida: true };
  // Corta o texto original a partir de uma posição da frase sem acentos.
  const resto = (pos) => original.slice(comeco + pos, comeco + n.length).replace(/^["'“”\s]+|["'“”\s]+$/g, '').slice(0, 200);
  const porTema = (pos) => {
    const tema = resto(pos + (n.slice(pos).match(antesDoTema)?.[0].length ?? 0));
    return /[\p{L}\p{N}]/u.test(tema) ? { acao: 'playlist', pedido: tema } : { acao: 'escolher' };
  };
  const e = n.match(escolher);
  if (e) return porTema(e[0].length);
  // "coloca oceano do djavan": sem a palavra música, só vale com o artista.
  const m = n.match(tocar) ?? n.match(/^(?:bota|bote|coloca|coloque|poe|solta)(?: ai)? (?=(?!(?:a |o )?(?:culpa|fe|mao|nome|foto|video|volume)(?!\p{L})).+ (?:do|da|dos|das) .+)/u);
  if (!m) return null;
  const p = n.slice(m[0].length).match(playlist);
  if (p) return porTema(m[0].length + p[0].length);
  // "você consegue tocar música?" é pergunta, não pedido.
  if (qualquer.test(n.slice(m[0].length))) return /consegue/.test(normalizar(original)) ? null : { acao: 'escolher' };
  const pos = m[0].length + n.slice(m[0].length).match(enfeite)[0].length;
  const pedido = resto(pos);
  return /[\p{L}\p{N}]/u.test(pedido) && !/^(?:musicas?|som|aqui|alguma coisa)$/.test(normalizar(pedido)) ? { acao: 'tocar', pedido } : null;
}

/** Como a palavra soa, mais ou menos: "Liu Gela" vira "liujela". */
const som = (s) => normalizar(s).replace(/[^\p{L}\p{N}]+/gu, '').replace(/y/g, 'i').replace(/g(?=[ei])/g, 'j').replace(/gu(?=[ei])/g, 'g')
  .replace(/lh/g, 'l').replace(/h/g, '').replace(/(.)\1+/g, '$1');

/** Troca um nome mal transcrito pelo certo, se soar parecido com um dos `nomesDificeis` do config.json. Olha o pedido inteiro e o que vem depois de "do" ou "com". */
export function corrigirNome(pedido, nomes = config.nomesDificeis ?? []) {
  const [, antes = '', dito = pedido] = pedido.match(/^(.+(?: (?:do|da|de|dos|das|com) (?:(?:o|a) )?|, ))(.+)$/i) ?? [];
  // Também as últimas palavras, para "sete do sete Lil Gela".
  const palavras = pedido.split(' ');
  const finais = [1, 2, 3].filter((n) => n < palavras.length).map((n) => [`${palavras.slice(0, -n).join(' ')} `, palavras.slice(-n).join(' ')]);
  for (const [comeco, parte] of [['', pedido], [antes, dito], ...finais]) {
    const a = som(parte);
    const certo = nomes.find((n) => {
      const b = som(n);
      // Começo e fim iguais: sem isso, nomes de outros artistas seriam trocados.
      return a[0] === b[0] && a.slice(-2) === b.slice(-2) && distancia(a, b) <= Math.floor(b.length * 0.4);
    });
    if (certo) return comeco + certo;
  }
  return pedido;
}

// ---------- achar no SoundCloud ----------

const juntar = (s) => normalizar(s ?? '').replace(/[^\p{L}\p{N}]+/gu, '');
const versoes = /remix|speed|sped|slowed|reverb|grave|cover|karaoke|instrumental|nightcore|ao vivo|live|version|versao|mashup|bootleg|edit|type beat/g;

/** Diz se `parte` aparece em `todo`, aceitando pequenos erros de transcrição. */
function parecido(parte, todo) {
  if (!parte || !todo) return false;
  if (todo.includes(parte)) return true;
  if (parte.length < 6) return false;
  const erros = parte.length >= 8 ? 2 : 1;
  for (let i = 0; i + parte.length - 1 <= todo.length; i++) {
    for (const t of [-1, 0, 1]) if (distancia(parte, todo.slice(i, i + parte.length + t)) <= erros) return true;
  }
  return false;
}

/** Põe na frente a faixa que mais combina com o pedido, de preferência a original do artista. */
export function ordenar(faixas, pedido) {
  const [, titulo = pedido, artista = ''] = pedido.match(/^(.+)(?: (?:do|da|de|dos|das|by) |, )(.+)$/i) ?? [];
  const pedidas = new Set(normalizar(pedido).match(versoes));
  const nota = (f, i) => {
    const t = juntar(f.titulo);
    const a = juntar(f.autor);
    let n = -i * 0.2;
    if (parecido(juntar(pedido), t)) n += 4;
    else if (parecido(juntar(titulo), t)) n += 3;
    if (artista && parecido(juntar(artista), a)) n += 3;
    else if (artista && parecido(juntar(artista), t)) n += 1.5;
    if ((normalizar(f.titulo).match(versoes) ?? []).some((v) => !pedidas.has(v))) n -= 3;
    if (f.segundos && f.segundos < 45) n -= 4; // costuma ser só um trecho
    return n;
  };
  return faixas.map((f, i) => [nota(f, i), f]).sort((x, y) => y[0] - x[0]).map(([, f]) => f);
}

/** Só aceita link do próprio SoundCloud. */
function linkSoundCloud(pedido) {
  const achado = pedido.match(/https?:\/\/[^\s<>]+/)?.[0];
  if (!achado || !URL.canParse(achado)) return null;
  const u = new URL(achado);
  return /^(?:www\.|m\.|on\.)?soundcloud\.com$/.test(u.hostname) ? u.href : null;
}

const PRAZO_MS = 15_000; // para a busca responder e para uma faixa começar

async function consultar(alvo, sinal, itens = 8) {
  // No Windows, fechar o yt-dlp pode deixar um filho dele aberto e a espera não acabaria; por isso o prazo é contado também aqui.
  let relogio;
  const demorou = new Promise((_, falhar) => { relogio = setTimeout(() => falhar(new Error('o SoundCloud demorou demais')), PRAZO_MS + 1000); });
  const pedido = rodar('yt-dlp', ['--ignore-config', '--no-warnings', '--flat-playlist', '--playlist-items', `1:${itens}`, '-J', '--', alvo],
    { signal: sinal, timeout: PRAZO_MS, maxBuffer: 32 * 1024 * 1024, windowsHide: true });
  pedido.catch(() => {});
  const { stdout } = await Promise.race([pedido, demorou]).finally(() => clearTimeout(relogio));
  const j = JSON.parse(stdout);
  // Numa playlist, o SoundCloud só manda o título das primeiras faixas.
  const faixas = (j.entries ?? [j]).filter((e) => e && (e.webpage_url || e.url))
    .map((e) => ({ titulo: e.title ?? '', autor: e.uploader ?? '', segundos: e.duration, url: e.webpage_url ?? e.url }));
  return { titulo: j.title ?? '', autor: j.uploader ?? '', faixas, playlist: Boolean(j.entries) };
}

const porExtenso = { um: 1, primeiro: 1, dois: 2, tres: 3, quatro: 4, cinco: 5, seis: 6, sete: 7, oito: 8, nove: 9, dez: 10, onze: 11, doze: 12 };

/** Datas ditas por voz: "7 do 7", "07 barra 07" e "sete do sete" viram "07/07", como nos títulos. */
export function datas(pedido) {
  const numero = `\\d{1,2}|${Object.keys(porExtenso).join('|')}`;
  return pedido.replace(new RegExp(`(?<![\\p{L}\\p{N}])(${numero})(?: (?:barra|do) |/)(${numero})(?![\\p{L}\\p{N}])`, 'giu'), (tudo, a, b) => {
    const [dia, mes] = [a, b].map((x) => porExtenso[x.toLowerCase()] ?? Number(x));
    return dia >= 1 && dia <= 31 && mes >= 1 && mes <= 12 ? [dia, mes].map((x) => String(x).padStart(2, '0')).join('/') : tudo;
  });
}

/** Procura no SoundCloud. Devolve { faixas } da melhor para a pior ou, se for link de playlist, { playlist: true, titulo, faixas }. */
export async function buscarMusica(pedido, sinal) {
  const link = linkSoundCloud(pedido);
  if (link) return consultar(link, sinal, MAX_DA_PLAYLIST);
  if (/https?:\/\//.test(pedido)) return { faixas: [] };
  pedido = datas(pedido);
  // O "do" de "música do artista" atrapalha a busca do SoundCloud: procura também sem ele.
  const semLigacao = pedido.replace(/^(.+) (?:do|da|de|dos|das|by) (.+)$/i, '$1 $2').replace(/,/g, '');
  const buscas = await Promise.allSettled([...new Set([pedido, semLigacao])].map((b) => consultar(`scsearch8:${b}`, sinal)));
  if (buscas.every((b) => b.status === 'rejected')) throw buscas[0].reason;
  let faixas = [...new Map(buscas.flatMap((b) => b.value?.faixas ?? []).map((f) => [f.url, f])).values()];
  // O nome do artista pode ter sido mal entendido: tenta só com o da música.
  const titulo = pedido.match(/^(.+) (?:do|da|de|dos|das|by) .+$/i)?.[1];
  if (!faixas.length && titulo) ({ faixas } = await consultar(`scsearch8:${titulo}`, sinal));
  return { faixas: ordenar(faixas, pedido) };
}

// O yt-dlp não procura playlists, então a busca usa o mesmo endereço que o site do SoundCloud usa.
const MAX_DA_PLAYLIST = 50;
let clientId;

async function pegarClientId(sinal) {
  const pagina = await (await fetch('https://soundcloud.com/', { signal: sinal })).text();
  const scripts = [...pagina.matchAll(/<script[^>]+src="(https:\/\/a-v2\.sndcdn\.com\/[^"]+)"/g)].map((m) => m[1]);
  for (const s of scripts.reverse()) {
    const id = (await (await fetch(s, { signal: sinal })).text()).match(/client_id\s*:\s*"([0-9a-zA-Z]{32})"/)?.[1];
    if (id) return id;
  }
  throw new Error('não achei o acesso à busca do SoundCloud');
}

async function api(caminho, dados, sinal) {
  for (let vez = 0; ; vez++) {
    clientId ??= await pegarClientId(sinal);
    const r = await fetch(`https://api-v2.soundcloud.com/${caminho}?${new URLSearchParams({ ...dados, client_id: clientId })}`, { signal: sinal });
    if (r.ok) return r.json();
    clientId = null; // venceu: pega outro e tenta mais uma vez
    if (vez || ![401, 403].includes(r.status)) throw new Error(`o SoundCloud respondeu HTTP ${r.status}`);
  }
}

async function procurarPlaylists(busca, sinal) {
  const { collection } = await api('search/playlists', { q: busca, limit: 20 }, sinal);
  return collection.filter((p) => p.track_count >= 3)
    .map((p) => ({ titulo: p.title, autor: p.user?.username ?? '', url: p.permalink_url, curtidas: p.likes_count ?? 0, ids: (p.tracks ?? []).map((t) => t.id) }));
}

const vazias = new Set('a o as os um uma uns umas de do da dos das com e em no na nos nas pra para por que so tipo estilo musica musicas playlist playlists som'.split(' '));
const nacional = /^(?:brasileir[ao]s?|naciona(?:l|is)|brasil|br)$/;

/** As palavras do pedido que importam para a busca. */
const palavrasDe = (pedido) => [...new Set((normalizar(pedido).match(/[\p{L}\p{N}]+/gu) ?? []).filter((p) => !vazias.has(p)))];

/** Diz se a palavra aparece no texto. "brasileiro" também vale como "br" ou "nacional". */
function temPalavra(palavra, texto) {
  const partes = normalizar(texto).match(/[\p{L}\p{N}]+/gu) ?? [];
  if (nacional.test(palavra)) return partes.some((p) => nacional.test(p));
  // Só no começo de uma palavra ou de duas juntas: "emotrap" vale em "emo trap", não em "ritmo trap".
  const erros = palavra.length >= 8 ? 2 : palavra.length >= 6 ? 1 : 0;
  return partes.some((p, i) => [p, p + (partes[i + 1] ?? '')].some((x) => x.startsWith(palavra) || (erros && distancia(palavra, x.slice(0, palavra.length)) <= erros)));
}

/** Põe na frente as playlists que mais combinam com o pedido, olhando o nome e as músicas de dentro. */
async function ordenarPlaylists(playlists, palavras, sinal) {
  const inteiro = palavras.join('');
  const nota = (p, i) => (juntar(p.titulo) === inteiro ? 1 : 0) + palavras.filter((x) => temPalavra(x, `${p.titulo} ${p.autor}`)).length + Math.log10(1 + p.curtidas) * 0.1 - i * 0.01;
  const melhores = playlists.map((p, i) => ({ p, n: nota(p, i) })).sort((x, y) => y.n - x.n);
  await Promise.all(melhores.slice(0, 12).map(async (m) => {
    const faltam = palavras.filter((x) => !nacional.test(x) && !temPalavra(x, `${m.p.titulo} ${m.p.autor}`));
    if (!faltam.length || !m.p.ids.length) return;
    // Uma palavra que não está no nome pode ser um artista que está dentro da playlist.
    const faixas = await api('tracks', { ids: m.p.ids.slice(0, 50).join(',') }, sinal).catch(() => []);
    for (const x of faltam) m.n += Math.min(1, faixas.filter((f) => temPalavra(x, `${f.title} ${f.user?.username ?? ''}`)).length / 5);
  }));
  return melhores.sort((x, y) => y.n - x.n).map(({ p }) => p);
}

/**
 * Acha uma playlist pelo nome ou tema. Com `sortear`, varia entre as primeiras. Devolve { titulo, autor, url, faixas } ou null.
 * `outrasBuscas` recebe o pedido e sugere outros termos; só é usada quando a busca direta não acha algo que combine.
 */
export async function buscarPlaylist(tema, sinal, { sortear = false, evitar = [], outrasBuscas = async () => [] } = {}) {
  const prazo = AbortSignal.timeout(25_000);
  const s = sinal ? AbortSignal.any([sinal, prazo]) : prazo;
  const palavras = palavrasDe(tema);
  let achadas = await procurarPlaylists(tema, s);
  const combina = (p) => palavras.every((x) => temPalavra(x, `${p.titulo} ${p.autor}`));
  if (sortear ? !achadas.length : !achadas.some(combina)) {
    // O SoundCloud exige todas as palavras; um pedido comprido não acha nada. Tenta pedaços dele e termos parecidos.
    const pares = palavras.flatMap((a, i) => palavras.slice(i + 1).map((b) => `${a} ${b}`));
    const buscas = [palavras.join(' '), ...await outrasBuscas(tema, s), ...pares.slice(0, 6), ...palavras.filter((x) => !nacional.test(x)).slice(0, 4)];
    const mais = await Promise.all([...new Set(buscas)].filter((b) => b && b !== tema).map((b) => procurarPlaylists(b, s).catch(() => [])));
    achadas = [...new Map([...achadas, ...mais.flat()].map((p) => [p.url, p])).values()];
  }
  if (!sortear || palavras.length > 1) achadas = await ordenarPlaylists(achadas, palavras, s);
  if (sortear) {
    const novas = achadas.filter((p) => !evitar.includes(p.url));
    achadas = (novas.length ? novas : achadas).slice(0, 5).sort(() => Math.random() - 0.5);
  }
  for (const p of achadas.slice(0, 3)) {
    const { faixas } = await consultar(p.url, sinal, MAX_DA_PLAYLIST);
    if (faixas.length) return { ...p, faixas };
  }
  return null;
}

/** Nome da faixa bom para falar: sem "(Official Video)", "prod." e parecidos. */
export function nomeDaFaixa({ titulo = '', autor = '' }) {
  const limpar = (s) => s.replace(/[([{][^)\]}]*[)\]}]/g, ' ').replace(/[[\](){}@|]|\p{So}/gu, ' ').replace(/\s+/g, ' ').trim();
  const t = limpar(titulo) || titulo.replace(/[[\]]/g, ' ').trim();
  const a = limpar(autor);
  return a && !juntar(t).includes(juntar(a)) ? `${t}, de ${a}` : t;
}

// ---------- tocar ----------

/** Abre a faixa sem salvar em disco. Só devolve quando o som começa a chegar. */
export async function abrirMusica(faixa, sinal) {
  try { return await abrir(faixa, sinal); } catch (e) {
    // Falha passageira do SoundCloud: tenta mais uma vez.
    if (sinal?.aborted || !/HTTP Error (?:408|429|5\d\d)/.test(e.message)) throw e;
    return abrir(faixa, sinal);
  }
}

const TENTATIVAS = 4;

async function abrir(faixa, sinal) {
  sinal?.throwIfAborted();
  const converte = spawn('ffmpeg', ['-loglevel', 'error', '-i', 'pipe:0', '-vn', '-f', 's16le', '-ar', '48000', '-ac', '2', 'pipe:1'], { windowsHide: true });
  // Guarda na memória a faixa baixada e o fim do som, que se perderia quando o ffmpeg fecha.
  const memoria = new PassThrough({ highWaterMark: 48 * 1024 * 1024 });
  const fluxo = new PassThrough({ highWaterMark: 256 * 1024 });
  const parar = new AbortController();
  let erro = '';
  const fechar = () => { parar.abort(); converte.kill(); memoria.destroy(); fluxo.destroy(); };
  converte.stderr.on('data', (d) => { erro = (erro + d).slice(-1000); });
  converte.on('error', (e) => { erro = e.message; fechar(); });
  for (const f of [converte.stdin, converte.stdout, memoria]) f.on('error', () => {}); // fechou antes do fim
  memoria.pipe(converte.stdin);
  converte.stdout.pipe(fluxo);
  baixar(faixa, memoria, parar.signal).catch((e) => {
    if (parar.signal.aborted) return;
    erro = e.message;
    console.warn(`O download de "${faixa.titulo || faixa.url}" não terminou: ${e.message.slice(-300)}`);
    memoria.end(); // toca o que já veio
  });
  try {
    const prazo = AbortSignal.timeout(PRAZO_MS);
    const s = sinal ? AbortSignal.any([sinal, prazo]) : prazo;
    await Promise.race([once(fluxo, 'readable', { signal: s }), once(fluxo, 'close', { signal: s })]);
    if (!fluxo.readableLength) throw new Error(erro.trim() || 'veio sem áudio');
  } catch (e) { fechar(); throw e; }
  return { faixa, fluxo, fechar };
}

/** Baixa a faixa inteira para `destino`. Se a conexão cair, continua de onde parou. */
async function baixar(faixa, destino, sinal) {
  // O yt-dlp usa sempre os mesmos nomes de arquivo temporário: dois downloads na mesma pasta cortam um ao outro.
  const pasta = await mkdtemp(path.join(tmpdir(), `assistente-musica-${process.pid}-`));
  let recebidos = 0;
  try {
    for (let vez = 1; ; vez++) {
      sinal.throwIfAborted();
      // Sem os trechos de 30 segundos das faixas pagas: melhor tentar outra.
      const p = spawn('yt-dlp', ['--ignore-config', '--no-warnings', '--quiet', '--no-playlist', '--no-part', '--abort-on-unavailable-fragments',
        '--print', 'before_dl:FAIXA %(.{title,uploader})j', '-f', 'ba[format_id!*=preview]', '-o', '-', '--', faixa.url],
        { cwd: pasta, windowsHide: true, signal: sinal });
      let erro = '';
      p.stderr.on('data', (d) => {
        erro = (erro + d).slice(-1000);
        // As faixas de playlist chegam sem nome; ele só aparece aqui, logo antes do som.
        const nome = !faixa.titulo && erro.match(/^FAIXA (\{.*\})\r?$/m)?.[1];
        if (nome) { const { title, uploader } = JSON.parse(nome); faixa.titulo = title ?? ''; faixa.autor = uploader ?? ''; }
      });
      const fim = new Promise((resolve, reject) => { p.on('close', resolve); p.on('error', reject); });
      fim.catch(() => {});
      let pular = recebidos; // na nova tentativa, o começo vem de novo
      for await (const pedaco of p.stdout) {
        const novo = pedaco.subarray(pular);
        pular = Math.max(0, pular - pedaco.length);
        if (!novo.length) continue;
        recebidos += novo.length;
        if (!destino.write(novo)) await once(destino, 'drain', { signal: sinal });
      }
      if (await fim === 0) return void destino.end();
      // Sem nada baixado, quem chamou decide se tenta de novo ou passa para outra faixa.
      if (vez >= TENTATIVAS || !recebidos) throw new Error(erro.replace(/^FAIXA .*$/m, '').trim() || 'o yt-dlp parou');
    }
  } finally {
    await rm(pasta, { recursive: true, force: true, maxRetries: 5, retryDelay: 300 }).catch(() => {});
  }
}

const ligado = (pid) => { try { process.kill(pid, 0); return true; } catch { return false; } };

/** Apaga pedaços de música que sobraram se o bot foi fechado no meio de um download. Não mexe nos de um bot ligado. */
export async function apagarRestos() {
  for (const nome of await readdir(tmpdir())) {
    const pid = Number(nome.match(/^assistente-musica-(\d+)-\w{6}$/)?.[1]);
    if (pid && (pid === process.pid || !ligado(pid))) await rm(path.join(tmpdir(), nome), { recursive: true, force: true }).catch(() => {});
  }
}

/** Diz quais programas necessários para a música não estão instalados. */
export async function faltaParaMusica() {
  const r = await Promise.allSettled([rodar('yt-dlp', ['--version'], { windowsHide: true }), rodar('ffmpeg', ['-version'], { windowsHide: true })]);
  return ['yt-dlp', 'ffmpeg'].filter((_, i) => r[i].status === 'rejected');
}
