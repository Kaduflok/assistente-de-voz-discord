// Testa o painel /config e o /apelido sem Discord e sem gravar nada. Uso: node --experimental-test-module-mocks scripts/teste-painel.mjs
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { mock } from 'node:test';
import { PermissionFlagsBits } from 'discord.js';

const real = JSON.parse(readFileSync(new URL('../config.json', import.meta.url), 'utf8'));
const inicio = { ...real.padrao, personalidade: real.personalidade, maxPalavras: 120, segundosDeConversa: 90, volumeDaMusica: 0.4, tratamento: '', apelidos: {} };
let a = { ...inicio };
mock.module(new URL('../src/config.js', import.meta.url).href, { namedExports: {
  config: real, lerAjustes: () => a,
  salvarAjustes: (g, m) => { a = { ...a, ...m }; if (a.personalidade === undefined) a.personalidade = inicio.personalidade; },
  restaurarAjustes: () => { a = { ...inicio, apelidos: a.apelidos }; },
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
const janela = (id, v) => tratarPainel(interacao('janela', id, { fields: { getTextInputValue: () => v } }));
const botao = (id) => tratarPainel(interacao('botao', id));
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

for (const id of ['personalidade', 'tratamento', 'tempo', 'volume']) { await botao(id); assert.equal(saida.at(-1)[0], 'modal'); }
await janela('tempo', 'abc'); assert.equal(a.segundosDeConversa, 90);
await janela('tempo', '30'); assert.equal(a.segundosDeConversa, 30);
for (const v of ['101', '-5', 'alto', '']) { await janela('volume', v); assert.equal(a.volumeDaMusica, 0.4, v); }
await janela('volume', '25%'); assert.equal(a.volumeDaMusica, 0.25);
await janela('volume', '0'); assert.equal(a.volumeDaMusica, 0);
await janela('tratamento', 'chefe'); assert.equal(a.tratamento, 'chefe');
await janela('personalidade', 'Um pirata.'); assert.equal(a.personalidade, 'Um pirata.');
await janela('personalidade', ''); assert.equal(a.personalidade, inicio.personalidade);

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
a.personalidade = 'y'.repeat(2000);
assert(json(montarPainel('g')).embeds[0].fields.every((f) => f.value.length <= 1024));
console.log('Painel: tudo certo.');
