// Testa o painel /config e o /apelido sem Discord e sem gravar nada. Uso: node --experimental-test-module-mocks scripts/teste-painel.mjs
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { mock } from 'node:test';
import { PermissionFlagsBits } from 'discord.js';

const real = JSON.parse(readFileSync(new URL('../config.json', import.meta.url), 'utf8'));
const personagens = { assistente: { id: 'assistente', nome: 'Assistente', artigo: 'o', personalidade: real.personalidade }, luna: { id: 'luna', ...real.personagens.luna } };
const padroes = () => ({ assistente: personagens.assistente.personalidade, luna: personagens.luna.personalidade });
const inicio = { ...real.padrao, personagem: 'assistente', personalidades: padroes(), maxPalavras: 120, segundosDeConversa: 90, volumeDaMusica: 0.4, tratamento: '', apelidos: {} };
let a = { ...inicio };
mock.module(new URL('../src/config.js', import.meta.url).href, { namedExports: {
  config: real, personagens, lerAjustes: () => ({ ...a, bot: personagens[a.personagem], personalidade: a.personalidades[a.personagem] }),
  salvarPersonalidades: (g, m) => { for (const id in m) a.personalidades[id] = m[id] || personagens[id].personalidade; },
  salvarAjustes: (g, m) => { a = { ...a, ...m }; },
  restaurarAjustes: () => { a = { ...inicio, personalidades: padroes(), apelidos: a.apelidos }; },
} });
const { abrirCargos, abrirPainel, comandosPainel, montarPainel, mudarApelido, mudarLogs, tratarPainel } = await import('../src/painel.js');

const saida = [];
const json = (p) => ({ ...p, embeds: p.embeds?.map((e) => e.toJSON()), components: p.components?.map((c) => c.toJSON()) });
const interacao = (tipo, id, extra = {}, admin = true) => ({
  customId: `painel:${id}`, guildId: 'g', user: { id: 'u1', toString: () => '<@u1>' }, memberPermissions: { has: (p) => admin && p === PermissionFlagsBits.Administrator }, // quem só gerencia o servidor não passa
  isStringSelectMenu: () => tipo === 'menu', isModalSubmit: () => tipo === 'janela',
  update: async (p) => saida.push(['update', json(p)]), reply: async (p) => saida.push(['reply', p]), showModal: async (m) => saida.push(['modal', m.toJSON()]), ...extra,
});
const menu = (id, v, admin) => tratarPainel(interacao('menu', id, { values: [v] }, admin));
const janela = (id, v) => tratarPainel(interacao('janela', id, { fields: { getTextInputValue: (c) => (typeof v === 'string' ? v : v[c]) } }));
let nomeNoServidor; let podeMudarNome = true;
const servidor = { members: { me: { setNickname: async (n) => { if (!podeMudarNome) throw new Error('sem permissão'); nomeNoServidor = n; } } } };
const botao = (id, admin = true) => tratarPainel(interacao('botao', id, { guild: servidor, followUp: async (m) => saida.push(['followUp', m]) }, admin));
const marcada = (p, linha) => p.components[linha].components[0].options.find((o) => o.default)?.value;

for (const c of comandosPainel.map((x) => x.toJSON())) {
  assert.equal(c.default_member_permissions ?? null, c.name === 'apelido' ? null : String(PermissionFlagsBits.Administrator), c.name);
}
const p = json(montarPainel('g'));
assert.equal(p.components.length, 5);
assert.deepEqual([0, 1, 2, 3].map((l) => marcada(p, l)), ['chamado', 'sempre', 'audio', '120']);

await abrirPainel(interacao('', '', {}, false)); assert(!saida.at(-1)[1].embeds, 'sem ser administrador não abre');
await abrirPainel(interacao('', '')); assert(saida.at(-1)[1].embeds);
await menu('voz', 'sempre'); assert.deepEqual([a.ouvir, a.quando], [true, 'sempre']);
assert.equal(marcada(saida.at(-1)[1], 0), 'sempre');
await menu('voz', 'desligado'); assert.equal(a.ouvir, false);
await menu('chat', 'chamado'); assert.deepEqual([a.chat, a.quando_chat], ['responder', 'chamado']);
await menu('tamanho', '30'); assert.equal(a.maxPalavras, 30);
await menu('saida', 'ambos', false); assert.equal(a.saida, 'audio', 'sem permissão não muda');

for (const id of ['personalidade', 'tratamento', 'numeros']) { await botao(id); assert.equal(saida.at(-1)[0], 'modal'); }
for (const [tempo, volume] of [['abc', '40'], ['601', '40'], ['30', '101'], ['30', 'alto'], ['30', '']]) {
  await janela('numeros', { tempo, volume }); assert.deepEqual([a.segundosDeConversa, a.volumeDaMusica], [90, 0.4]);
}
await janela('numeros', { tempo: '30', volume: '25%' }); assert.deepEqual([a.segundosDeConversa, a.volumeDaMusica], [30, 0.25]);
await janela('numeros', { tempo: '30', volume: '0' }); assert.equal(a.volumeDaMusica, 0);
await janela('tratamento', 'chefe'); assert.equal(a.tratamento, 'chefe');
// Assistente e Luna: cada um com a sua personalidade, e a troca muda o nome no servidor.
await janela('personalidade', { assistente: 'Um pirata.', luna: 'Uma rainha.' }); assert.deepEqual(a.personalidades, { assistente: 'Um pirata.', luna: 'Uma rainha.' });
const campo = (nome) => json(montarPainel('g')).embeds[0].fields.find((f) => f.name === nome)?.value;
assert.equal(campo('Personalidade do Assistente'), 'Um pirata.');
await botao('trocar', false); assert.equal(a.personagem, 'assistente', 'só administradores');
await botao('trocar'); assert.deepEqual([a.personagem, nomeNoServidor, campo('Personalidade da Luna')], ['luna', 'Luna', 'Uma rainha.']);
const daLuna = json(montarPainel('g'));
assert.equal(daLuna.embeds[0].title, 'Ajustes da Luna');
assert.equal(daLuna.components[4].components[0].label, 'Trocar para o Assistente');
assert(!JSON.stringify(daLuna).includes('"Assistente\\"') && JSON.stringify(daLuna.components[0]).includes('Luna'));
podeMudarNome = false; const erro = console.error; console.error = () => {};
await botao('trocar'); console.error = erro;
assert.equal(a.personagem, 'assistente'); assert.match(saida.at(-1)[1].content, /Alterar apelido/);
await janela('personalidade', ''); assert.deepEqual(a.personalidades, padroes());

const apelido = (nome, pessoa, admin = true) => mudarApelido(interacao('', '', { options: { getUser: () => pessoa ?? null, getString: () => nome } }, admin));
await apelido('Rei: do "LoL" 😎'); assert.equal(a.apelidos.u1, 'Rei do LoL');
await apelido('Zé', { id: 'u2' }, false); assert.equal(a.apelidos.u2, undefined);
await apelido('Zé', { id: 'u2' }); assert.equal(a.apelidos.u2, 'Zé');
await apelido('😎'); assert.equal(a.apelidos.u1, 'Rei do LoL');

const mandadas = [];
const canal = (type, pode = true) => ({ id: `c${type}`, type, send: async (m) => { if (!pode) throw new Error('sem acesso'); mandadas.push(m); } });
const logs = (escolhido, aqui, desligar = false, admin = true) => mudarLogs(interacao('', '', {
  channel: aqui, options: { getChannel: () => escolhido, getBoolean: () => desligar }, deferReply: async () => {}, editReply: async () => {},
}, admin));
mock.method(console, 'error', () => {});
await logs(canal(0), null, false, false); assert.equal(a.canalDeLogs, undefined, 'sem permissão não muda');
await logs(null, canal(2)); assert.equal(a.canalDeLogs, undefined, 'chat da call não serve');
await logs(canal(0, false)); assert.equal(a.canalDeLogs, undefined, 'não consegue escrever: não muda');
await logs(null, canal(0)); assert.deepEqual([a.canalDeLogs, mandadas.length], ['c0', 1], 'vazio = o canal do comando');
await logs(null, canal(0), true); assert.equal(a.canalDeLogs, undefined);

// Cargos: o apagado some do menu e o @everyone não entra.
const guild = { id: 'g', roles: { cache: new Map([['r1', 1], ['r2', 1]]) } };
const cargo = (id, values, admin = true) => tratarPainel(interacao('cargo', id, { values, guild }, admin));
await cargo('cargosAtende', ['r1', 'g']); assert.deepEqual(a.cargosAtende, ['r1']);
await cargo('cargosIgnora', ['r2'], false); assert.equal(a.cargosIgnora, undefined, 'sem permissão não muda');
a.cargosIgnora = ['r2', 'apagado'];
await abrirCargos(interacao('', '', { guild }));
assert.deepEqual(json(saida.at(-1)[1]).components.map((l) => l.components[0].default_values.map((d) => d.id)), [['r1'], ['r2']]);
assert(json(montarPainel('g')).embeds[0].fields.some((f) => f.value === 'Responde a 1, ignora 2'));
await cargo('cargosAtende', []); assert.deepEqual(a.cargosAtende, []);

await botao('restaurar'); assert.equal(a.tratamento, 'chefe', 'pede confirmação antes');
await botao('restaurar_sim'); assert.deepEqual([a.tratamento, a.ouvir, a.apelidos.u2], ['', true, 'Zé']);
await apelido(null); assert.equal(a.apelidos.u1, undefined);
a.apelidos = Object.fromEntries(Array.from({ length: 200 }, (_, n) => [String(n).padStart(19, '1'), 'x'.repeat(32)]));
a.personalidades.assistente = 'y'.repeat(2000);
assert(json(montarPainel('g')).embeds[0].fields.every((f) => f.value.length <= 1024));
console.log('Painel: tudo certo.');
