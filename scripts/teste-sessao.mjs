// Testa a lógica da call com áudio e IA de mentira, sem Discord. Uso: node --experimental-test-module-mocks scripts/teste-sessao.mjs
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { mock } from 'node:test';
import { setTimeout as esperar } from 'node:timers/promises';
import OpusScript from 'opusscript';
import { Trilha } from '../src/eco.js';

const falou = [];
const ajustes = { chat: 'responder', ouvir: true, quando: 'chamado', quando_chat: 'chamado', saida: 'audio', segundosDeConversa: 1, volumeDaMusica: 0.4, apelidos: {}, bot: { id: 'assistente', nome: 'Falante', artigo: 'o', apelidos: [] } };
let resposta = ['Oi, Ana! ', 'Tudo ', 'certo. E você?'];
let demora = 0;
let pedidos = 0;
let semLimite = false;
let online = false;

// O misturador de verdade é testado em teste-misturador.mjs.
class Misturador {
  tocado = new Trilha(); atenuada = false; volume = 0; pausada = false; musica = null;
  falar(audio, sinal) {
    falou.push(audio); musicaNaFala = this.musica;
    return new Promise((r) => { const t = setTimeout(r, 30); sinal.addEventListener('abort', () => { clearTimeout(t); r(); }); });
  }
  tocarMusica(fluxo, volume, aoAcabar) { this.musica = fluxo.musica; this.volume = volume; this.acabou = aoAcabar; }
  tirarMusica() { this.musica = null; }
  pausar(sim) { this.pausada = sim; }
  fechar() {}
}
let musicaNaFala;
let ouvido = '';
let comMusica;
let foiOnline;
const vozes = [];
mock.module(new URL('../src/misturador.js', import.meta.url).href, { namedExports: { Misturador } });
const conexao = Object.assign(new EventEmitter(), {
  state: { status: 'ready' }, receiver: { speaking: new EventEmitter() }, subscribe() {}, destroy() { this.state.status = 'destroyed'; },
});
const url = (p) => new URL(p, import.meta.url).href;
mock.module('@discordjs/voice', { namedExports: {
  EndBehaviorType: {}, NoSubscriberBehavior: {},
  VoiceConnectionStatus: { Destroyed: 'destroyed', Disconnected: 'disconnected' },
  createAudioPlayer: () => new EventEmitter(), entersState: async () => {}, joinVoiceChannel: () => conexao,
} });
mock.module(url('../src/config.js'), { namedExports: {
  config: { nome: 'Falante', apelidos: [], silencioMs: 700 }, lerAjustes: () => ajustes, nomesDeTodos: ['Falante', 'Fala'], nomesDe: (p) => [p.nome, ...p.apelidos],
} });
mock.module(url('../src/voz.js'), { namedExports: {
  gerarAudio: async (t, sinal, bot) => { textos.push(t); vozes.push(bot.nome); return [Buffer.alloc(3840)]; }, usandoVozOnline: () => online, transcrever: async (a, o) => { ({ comMusica, online: foiOnline } = o); return ouvido; },
} });
const { corrigirNome, entenderMusica, nomeDaFaixa, pedidoClaro } = await import('../src/musica.js');
let fechadas = 0;
let achadas = [{ titulo: 'Som', autor: 'Zé' }];
let quebrada = null;
let demoraBusca = 20;
let evitados;
let buscaDaPlaylist;
let playlist = { titulo: 'Boa', autor: 'Zé', url: 'u1', faixas: [{ titulo: 'P1' }, { titulo: 'P2' }, { titulo: 'P3' }] };
mock.module(url('../src/musica.js'), { namedExports: {
  corrigirNome: (p) => corrigirNome(p, []), entenderMusica, nomeDaFaixa, pedidoClaro, buscarMusica: async (p, sinal) => { await esperar(demoraBusca, null, { signal: sinal }); return { faixas: achadas }; },
  buscarPlaylist: async (tema, sinal, o) => { buscaDaPlaylist = [tema, o.sortear, [...o.evitar]]; return playlist; },
  abrirMusica: async (faixa) => { await esperar(20); if (faixa.titulo === quebrada) throw new Error('bloqueada'); return { faixa, fluxo: { musica: faixa.titulo }, fechar: () => { fechadas++; } }; },
} });
const logs = [];
mock.module(url('../src/registro.js'), { namedExports: { registro: { anotar: (canal, texto, quem = '', como = '') => logs.push(`${quem}|${como}|${texto}`) } } });
class SemLimite extends Error {}
mock.module(url('../src/ia.js'), { namedExports: {
  SemLimite, outrasBuscas: async () => [], escolherTema: async (h, evitar) => { evitados = [...evitar]; return 'lofi'; },
  responder: async function* (h, sinal, a) {
    tocando = a.tocando;
    pedidos++;
    if (semLimite) throw new SemLimite();
    for (const p of resposta) { await esperar(demora, null, { signal: sinal }); yield p; }
  },
} });
let tocando;
const textos = [];
const { Sessao, sessoes } = await import('../src/sessao.js');

const canal = {
  id: 'c', guild: { id: 'g', members: { cache: new Map(), fetch: async (o) => { const id = o.user ?? o; return { id, displayName: id, user: { bot: false }, roles: { cache: new Map(id === 'mudo' ? [['r', 1]] : []) }, permissions: { has: () => false } }; } } },
};
const s = new Sessao(canal);
const zerar = () => { textos.length = 0; falou.length = 0; pedidos = 0; };
const calmo = async () => { do await esperar(20); while (s.atual || s.buscando); };
const respostas = [];
const chat = (texto) => ({
  cleanContent: texto, content: texto, member: { displayName: 'Bia' }, author: { id: 'bia' }, client: { user: { id: 'bot' } },
  mentions: { users: new Map() }, channel: { sendTyping: async () => {} }, reply: async (r) => respostas.push(r),
});

// Sem o nome, ignora. Com o nome, responde frase por frase.
await s.ouviu('ana', 'que dia bonito'); await calmo();
assert.equal(pedidos, 0);
assert.deepEqual(logs, ['ana|voz|que dia bonito'], 'anota até o que não é com o bot');
await s.ouviu('ana', 'falante, tudo bem?'); await calmo();
assert.deepEqual(logs.slice(1), ['ana|voz|falante, tudo bem?', 'Falante|voz|Oi, Ana! Tudo certo. E você?']);
assert.deepEqual(textos, ['Oi, Ana!', 'Tudo certo.', 'E você?']);
assert.equal(falou.length, 3);

// Continua a conversa sem o nome, mas só com a mesma pessoa e por pouco tempo.
zerar();
await s.ouviu('beto', 'e aí?'); await calmo();
assert.equal(pedidos, 0);
await s.ouviu('ana', 'e aí?'); await calmo();
assert.equal(pedidos, 1);
await esperar(1100);
await s.ouviu('ana', 'e aí?'); await calmo();
assert.equal(pedidos, 1);

// Chat: só ler, responder por escrito, desligado.
zerar(); ajustes.chat = 'ler';
s.leuChat(chat('bom dia')); await calmo();
assert.deepEqual([textos, pedidos], [['Bia disse: bom dia'], 0]);
zerar(); Object.assign(ajustes, { chat: 'responder', saida: 'chat' });
s.leuChat(chat('falante, oi')); await calmo();
assert.equal(respostas[0].content, 'Oi, Ana! Tudo certo. E você?');
assert.deepEqual(respostas[0].allowedMentions.parse, []);
assert.equal(textos.length, 0);
zerar(); ajustes.quando_chat = 'sempre';
s.leuChat(chat('bom dia')); await calmo();
assert.equal(pedidos, 1);
await s.ouviu('beto', 'bom dia'); await calmo();
assert.equal(pedidos, 1);
zerar(); ajustes.chat = 'desligado';
s.leuChat(chat('falante, oi')); await calmo();
assert.equal(pedidos, 0);

// Falar por cima corta a resposta antiga; /parar cala tudo.
zerar(); demora = 100;
await s.ouviu('ana', 'falante, um');
await esperar(150);
await s.ouviu('ana', 'falante, dois'); await calmo();
assert.equal(pedidos, 2);
assert.equal(textos.filter((t) => t === 'E você?').length, 1);
zerar();
logs.length = 0;
await s.ouviu('ana', 'falante, três'); await esperar(150); s.parar(); await calmo();
assert.equal(logs.filter((l) => l === '||A resposta foi interrompida').length, 1);
assert(!textos.includes('E você?'));

// Voz online: um começo rápido e o resto junto, mantendo a emoção.
zerar(); online = true; demora = 0;
const antes = resposta;
resposta = ['[animado] Uma primeira frase com tamanho bom para começar logo! ', 'Segunda. ', 'Terceira.'];
await s.ouviu('ana', 'falante, oi'); await calmo();
assert.deepEqual(textos, ['[animado] Uma primeira frase com tamanho bom para começar logo!', '[animado] Segunda. Terceira.']);
online = false; resposta = antes;

// Apelido: vale no lugar do nome.
zerar(); ajustes.apelidos = { bia: 'Bibi' }; ajustes.chat = 'ler';
s.leuChat({ ...chat('oi'), member: { id: 'bia', displayName: 'Bia' } }); await calmo();
assert.deepEqual(textos, ['Bibi disse: oi']);
ajustes.chat = 'responder';

// Música: toca, continua enquanto o bot fala, entra na fila, pula e para.
zerar(); ajustes.apelidos = {}; s.conversas.clear();
await s.ouviu('ana', 'toca som do zé'); await calmo();
assert.equal(s.musica, null, 'sem o nome não toca');
await s.ouviu('ana', 'falante, toca som do zé'); await calmo();
assert.equal(pedidos, 0);
assert.deepEqual(textos, ['[animado] Vou tocar Som, de Zé!']);
assert.deepEqual(logs.slice(-2), ['||Tocando: Som, de Zé', 'Falante|voz|Vou tocar Som, de Zé!']);
assert.equal(s.som.musica, 'Som');
assert.equal(s.som.volume, 0.4);
ajustes.volumeDaMusica = 0.1; s.ajustarVolume(); assert.equal(s.som.volume, 0.1, 'muda durante a música');
musicaNaFala = null;
await s.ouviu('ana', 'falante, tudo bem?'); await calmo();
assert.equal(musicaNaFala, 'Som', 'a música continua enquanto ele fala');
pedidos = 0; await s.ouviu('ana', 'e aí?'); await calmo();
assert.equal(pedidos, 1, 'continua a conversa com música tocando');
for (const f of ['passa', 'próxima!', 'troca', 'para', 'troca a música da cena']) { await s.ouviu('ana', f); await calmo(); }
ajustes.quando_chat = 'sempre'; s.leuChat(chat('pula')); await calmo();
assert.equal(s.musica?.faixa.titulo, 'Som', 'palavra solta não mexe na música');
assert.equal(tocando, 'Som, de Zé', 'a IA sabe o que está tocando');
achadas = [{ titulo: 'Ruim', autor: 'X' }, { titulo: 'Boa', autor: 'X' }]; quebrada = 'Ruim';
zerar(); await s.ouviu('ana', 'falante, toca boa'); await calmo();
assert.match(textos[0], /^Coloquei na fila/);
await s.ouviu('ana', 'falante, pausa a música'); assert.equal(s.som.pausada, true);
await s.ouviu('ana', 'falante, continua'); assert.equal(s.som.pausada, false);
s.som.acabou(); await esperar(80);
assert.equal(s.musica.faixa.titulo, 'Boa', 'acabou: vem a próxima, e a que não abre é trocada');
await s.ouviu('ana', 'falante, para a música'); await esperar(40);
assert.deepEqual([s.musica, s.temMusica, fechadas], [null, false, 2]);
let cancelou = 0;
s.pedirMusica('x', async () => {}, () => { cancelou++; }); s.parar(); await calmo();
assert.deepEqual([cancelou, s.musica], [1, null]);

// Enquanto procura a música, continua conversando e avisa que está procurando.
s.parar(); await calmo(); zerar(); demora = 0; demoraBusca = 2300; quebrada = null; ajustes.saida = 'audio';
await s.ouviu('ana', 'falante, toca som do zé'); await s.ouviu('ana', 'falante, tudo bem?'); await esperar(300);
assert.deepEqual([pedidos, textos.length, s.musica], [1, 3, null], 'respondeu antes de achar a música');
await calmo();
assert.deepEqual([textos[3], s.musica?.faixa.titulo], ['Peraí, estou procurando.', achadas[0].titulo]);
zerar(); await s.ouviu('ana', 'falante, toca som do zé'); await s.ouviu('ana', 'falante, para a música'); await calmo();
assert.deepEqual([textos, s.temMusica], [[], false], 'dá para cancelar durante a busca');
demoraBusca = 20;

// Microfone com a música da caixa de som: ignora. A mesma pessoa chamando o bot: atende. E a música abaixa enquanto ela fala.
await s.ouviu('ana', 'falante, toca som do zé'); await calmo();
const opus = new OpusScript(16000, 1);
const microfone = async (texto, eco) => {
  ouvido = texto; zerar();
  const fluxo = new EventEmitter();
  conexao.receiver.subscribe = () => fluxo;
  s.ouvir('ana');
  let abaixou = false;
  for (let i = 0; i < 90; i++) {
    const nivel = 0.05 + 0.4 * Math.abs(Math.sin(i / 7) * Math.sin(i / 3.1));
    const b = Buffer.alloc(640);
    for (let j = 0; j < 320; j++) b.writeInt16LE(Math.round(Math.sin(j / 3) * nivel * 32767), j * 2);
    s.som.tocado.anotar(eco ? nivel : 0.05 + 0.4 * Math.abs(Math.cos(i / 2.3) * Math.sin(i / 11)));
    fluxo.emit('data', Buffer.from(opus.encode(b, 320)));
    abaixou ||= s.som.atenuada;
    await esperar(16);
  }
  fluxo.emit('close'); await esperar(20); await calmo();
  return abaixou;
};
const falaNormal = await microfone('falante, tudo bem?', false);
assert.deepEqual([falaNormal, pedidos, comMusica, s.som.atenuada, foiOnline], [true, 1, true, false, true]);
s.conversas.set('ana', Date.now() + 1000); logs.length = 0;
await microfone('eu chamo princesa', true);
assert.equal(foiOnline, false, 'o eco não vai para a internet');
assert.deepEqual([pedidos, logs], [0, []], 'a letra da música não vira conversa');
assert.equal(await microfone('falante, oi', true), false, 'depois do eco, esse microfone não abaixa a música por um tempo');
assert.equal(pedidos, 1, 'quem chama pelo nome é sempre atendido');
// Microfone sem pausa: corta em 12 s e continua ouvindo.
const fluxos = [];
conexao.receiver.speaking.users = new Map([['ana', 1]]);
conexao.receiver.subscribe = () => { const f = new EventEmitter(); f.destroy = () => f.emit('close'); fluxos.push(f); return f; };
ouvido = ''; s.ouvir('ana');
const silencio = Buffer.from(opus.encode(Buffer.alloc(640), 320));
for (let i = 0; i < 600; i++) fluxos[0].emit('data', silencio);
assert.equal(fluxos.length, 2);
conexao.receiver.speaking.users.clear(); fluxos[1].emit('close'); await esperar(20);
assert.equal(s.ouvindo.size, 0);
// Com música, a conversa sem o nome dura só 12 segundos.
ajustes.segundosDeConversa = 90; pedidos = 0;
s.conversas.set('ana', Date.now() + 70_000); await s.ouviu('ana', 'e aí?'); await calmo(); assert.equal(pedidos, 0);
s.conversas.set('ana', Date.now() + 85_000); await s.ouviu('ana', 'e aí?'); await calmo(); assert.equal(pedidos, 1);
ajustes.segundosDeConversa = 1; s.conversas.clear();
await s.ouviu('ana', 'Olá, música, falante.'); await calmo(); assert.equal(s.musica, null, 'pula, mesmo ouvido errado');

// "Ler e responder": pensa enquanto lê, e fala na ordem certa.
s.parar(); await calmo(); zerar(); demora = 0; logs.length = 0;
Object.assign(ajustes, { chat: 'ler_e_responder', quando_chat: 'sempre', saida: 'audio' });
const lento = s.som.falar; let falasProntas;
s.som.falar = async function (...x) { falasProntas ??= new Promise((r) => { setTimeout(() => r(pedidos), 25); }); await esperar(60); return lento.apply(this, x); };
s.leuChat(chat('oi')); assert.equal(await esperar(40).then(() => pedidos), 1, 'já pediu a resposta durante a leitura');
await calmo(); s.som.falar = lento;
assert.deepEqual(textos, ['Bia disse: oi', 'Oi, Ana!', 'Tudo certo.', 'E você?']);
assert.equal(falou.length, 4);
Object.assign(ajustes, { chat: 'responder' });
await s.ouviu('ana', 'falante, toca som do zé'); await calmo();
pedidos = 0; s.leuChat(chat('pula essa tbm')); await calmo();
assert.deepEqual([s.musica, pedidos], [null, 0], 'pula essa também, sem o nome');

// Cargo ignorado: anota, mas não responde nem lê. E quem não é administrador não remove ninguém.
s.parar(); await calmo(); zerar(); logs.length = 0; ajustes.cargosIgnora = ['r'];
await s.ouviu('mudo', 'falante, oi'); await calmo();
s.leuChat({ ...chat('falante, oi'), member: { displayName: 'M', roles: { cache: new Map([['r', 1]]) } } }); await calmo();
assert.deepEqual([pedidos, textos, logs.length], [0, [], 2]);
await s.ouviu('ana', 'falante, oi'); await calmo(); assert.equal(pedidos, 1);
delete ajustes.cargosIgnora; zerar();
await s.ouviu('ana', 'falante, tira o beto da call'); await calmo();
assert.deepEqual([pedidos, textos], [0, ['Só administradores podem me pedir isso.']]);
assert(s.dito.some((l) => l.endsWith('ana (voz): falante, tira o beto da call')));

// Sem o nome do bot, mas falando da música: vale (chat em "responder a todas").
achadas = [{ titulo: 'Som', autor: 'Zé' }]; quebrada = null;
s.leuChat(chat('falante, toca som do zé')); await calmo();
pedidos = 0; s.leuChat(chat('pula essa musica')); await calmo();
assert.deepEqual([s.musica, pedidos], [null, 0]);

// Playlists: pelo nome, escolhida por ele, trocada, com pedido no meio.
zerar(); quebrada = null; achadas = [{ titulo: 'Som', autor: 'Zé' }];
await s.ouviu('ana', 'falante, toca uma playlist de rock'); await calmo();
assert.deepEqual(buscaDaPlaylist, ['rock', false, []]);
assert.deepEqual([textos[0], s.musica.faixa.titulo, s.musicas.length], ['[animado] Vou tocar a playlist Boa, de Zé!', 'P1', 2]);
await s.ouviu('ana', 'falante, toca som do zé'); await calmo();
await s.ouviu('ana', 'falante, pula'); await esperar(50);
assert.equal(s.musica.faixa.titulo, 'Som', 'pedido passa na frente da playlist');
playlist = { titulo: 'Calma', autor: 'Zé', url: 'u2', faixas: [{ titulo: 'C1' }, { titulo: 'C2' }] };
zerar(); await s.ouviu('ana', 'falante, escolhe uma playlist'); await calmo();
assert.deepEqual([buscaDaPlaylist[0], buscaDaPlaylist[1], evitados], ['lofi', true, []]);
assert.match(textos[0], /^Coloquei a playlist Calma.* na fila/);
assert.equal(s.musica.faixa.titulo, 'Som', 'a música pedida termina antes');
s.som.acabou(); await esperar(50);
assert.equal(s.musica.faixa.titulo, 'C1');
playlist = { titulo: 'Nova', autor: 'Zé', url: 'u3', faixas: [{ titulo: 'N1' }, { titulo: 'N2' }] };
zerar(); await s.ouviu('ana', 'falante, coloca outra playlist'); await calmo();
assert.deepEqual([evitados, buscaDaPlaylist[2]], [['lofi'], ['u1', 'u2']], 'não repete o que já tocou');
assert.match(textos[0], /Escolhi a playlist Nova/);
assert.deepEqual([s.musica.faixa.titulo, s.musicas.length], ['N1', 1], 'a playlist nova entra no lugar da antiga');
await s.ouviu('ana', 'falante, para a playlist'); assert.equal(s.temMusica, false);
playlist = null; zerar(); await s.ouviu('ana', 'falante, toca a playlist xyz'); await calmo();
assert.match(textos[0], /não achei uma playlist/);
quebrada = 'R'; playlist = { titulo: 'Q', autor: 'Zé', url: 'u4', faixas: Array(20).fill({ titulo: 'R' }) };
zerar(); await s.ouviu('ana', 'falante, toca a playlist q'); await calmo();
assert.match(textos[0], /não me deixou tocar/);
assert.equal(s.musicas.length, 0); quebrada = null;

zerar(); achadas = [];
await s.ouviu('ana', 'falante, toca nada'); await calmo();
assert.match(textos[0], /não achei/);
Object.assign(ajustes, { chat: 'responder', saida: 'chat' }); achadas = [{ titulo: 'Som', autor: 'Zé' }]; respostas.length = 0;
s.leuChat(chat('falante toca som do zé')); await calmo();
assert.equal(respostas[0].content, 'Vou tocar Som, de Zé!');
assert.deepEqual([logs.at(-3), logs.at(-1)], ['Bia|chat|falante toca som do zé', 'Falante|chat|Vou tocar Som, de Zé!']);
s.parar(); assert.equal(s.musica, null); ajustes.saida = 'audio';
s.conversas.clear();

// Sem limite de uso: avisa em voz alta uma vez só.
zerar(); semLimite = true;
await s.ouviu('ana', 'falante, quatro'); await calmo();
await s.ouviu('ana', 'falante, cinco'); await calmo();
assert.equal(textos.filter((t) => t.includes('limite')).length, 1);

// Troca de personagem no painel: se apresenta com a outra voz, esquece a conversa e atende pelo nome novo.
semLimite = false; zerar(); vozes.length = 0; logs.length = 0;
s.conferirPersonagem(); await calmo(); assert.deepEqual(textos, [], 'sem troca, não fala nada');
s.historico.push({ role: 'user', content: 'x' });
const antigo = ajustes.bot;
ajustes.bot = { id: 'luna', nome: 'Faladora', artigo: 'a', apelidos: [] };
s.conferirPersonagem(); await calmo();
assert.deepEqual([textos, vozes, s.historico], [['[animado] Oi, gente! Agora é a Faladora na call.'], ['Faladora'], []]);
assert.match(logs.at(-1), /^Faladora\|voz/);
await s.ouviu('ana', 'falante, oi'); await calmo(); assert.equal(pedidos, 0, 'o nome antigo não vale');
await s.ouviu('ana', 'faladora, oi'); await calmo(); assert.equal(pedidos, 1);
ajustes.bot = antigo; s.conferirPersonagem(); await calmo(); s.conversas.clear();

// "Sai da call": se despede e sai. Falar de outra pessoa não conta.
semLimite = false; zerar();
await s.ouviu('ana', 'falante, o beto sai da call toda hora'); await calmo(); assert.equal(sessoes.size, 1);
await s.ouviu('ana', 'sai da call'); await calmo(); assert.equal(sessoes.size, 1, 'sem o nome não sai');
zerar(); await s.ouviu('ana', 'Falante, sai da call.'); await calmo();
assert.deepEqual([textos, sessoes.size], [['Falou, gente! Tô saindo.'], 0]);
s.sair();
console.log('Lógica da call: tudo certo.');
