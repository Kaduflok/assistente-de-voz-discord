// Testa a remoção de pessoas e os cargos com um servidor de mentira. Uso: node --experimental-test-module-mocks scripts/teste-moderacao.mjs
import assert from 'node:assert/strict';
import { mock } from 'node:test';
import { PermissionFlagsBits as P } from 'discord.js';

mock.module(new URL('../src/config.js', import.meta.url).href, { namedExports: { config: { nome: 'Assistente', apelidos: ['Assistent'] }, nomesDeTodos: ['Assistente', 'Assistent'], lerAjustes: () => ({ apelidos: { 5: 'Zezinho' } }) } });
const { acharPessoa, atende, comandoRemover, entenderRemocao, pedidoDeRemocao, remover, tratarConfirmacao } = await import('../src/moderacao.js');
comandoRemover.toJSON();
mock.method(console, 'error', () => {});

for (const [t, onde, nome] of [
  ['Assistente, tira o João da call', 'call', 'joao'], ['assistente expulsa a Maria Clara do servidor', 'servidor', 'maria clara'],
  ['@Assistente kicka @pedro do server', 'servidor', 'pedro'], ['Assistente, pode desconectar o Zé da chamada, por favor?', 'call', 'ze'],
]) assert.deepEqual(entenderRemocao(t), { onde, nome }, t);
for (const t of ['Assistente, não tira o João da call', 'Assistente, tira a música da call', 'Assistente, tira essa playlist', 'Assistente, quem tirou o João da call?',
  'Assistente, o João saiu da call', 'Assistente, tira o João da call não', 'Assistente, para a música']) assert.equal(entenderRemocao(t), null, t);

// Servidor: 1 dono, 2 adm, 3 e 5 comuns, 4 outro adm igual ao 2, 9 bot.
const feito = [];
const guild = { id: 'g', ownerId: '1', client: { user: { id: '9' } }, roles: { cache: new Map([['r1', 1], ['r2', 1]]) } };
let podeMover = true;
const pessoa = (id, nome, nivel, adm, naCall = true) => ({
  id, displayName: nome, guild, user: { username: nome.toLowerCase(), globalName: null, bot: false }, nivel,
  permissions: { has: (p) => p === P.Administrator && adm }, kickable: nivel < 8,
  roles: { cache: new Map(), highest: { nivel, comparePositionTo: (o) => nivel - o.nivel } },
  kick: async () => feito.push(`servidor ${id}`),
  voice: { channel: naCall ? { permissionsFor: () => ({ has: () => podeMover }) } : null, disconnect: async () => feito.push(`call ${id}`) },
});
const gente = new Map([pessoa('1', 'Dono', 9, true), pessoa('2', 'Marcos', 5, true), pessoa('3', 'João', 1, false), pessoa('4', 'Outro', 5, true),
  pessoa('5', 'xX_Jose_Xx', 1, false), pessoa('6', 'Longe', 1, false, false), pessoa('9', 'Assistente', 7, false)].map((m) => [m.id, m]));
let forcou = 0;
guild.members = { me: {}, fetch: async (o) => {
  if (o.query) return new Map([...gente].filter(([, m]) => m.displayName.toLowerCase().startsWith(o.query)));
  if (o.force) forcou++;
  if (!gente.has(o.user)) throw new Error('não existe');
  return gente.get(o.user);
} };

// Quem pode e quem não pode.
const nega = async (...x) => { const r = await remover(guild, ...x); assert.equal(r.ok, false, r.texto); assert.deepEqual(feito, []); return r.texto; };
assert.match(await nega('3', '5', 'call'), /administradores/);
await nega('2', '1', 'servidor'); await nega('2', '4', 'servidor'); await nega('2', '9', 'call'); await nega('2', '2', 'servidor'); await nega('2', '77', 'servidor'); await nega('2', '6', 'call');
podeMover = false; assert.match(await nega('2', '3', 'call'), /Mover membros/); podeMover = true;
gente.get('3').kickable = false; assert.match(await nega('2', '3', 'servidor'), /Expulsar membros/); gente.get('3').kickable = true;
assert((await remover(guild, '2', '3', 'servidor', true)).ok); assert.deepEqual(feito, [], 'só conferir não remove');
assert((await remover(guild, '1', '4', 'call')).ok); assert.deepEqual(feito.splice(0), ['call 4']);
assert(forcou > 0);

// Nomes.
const todos = [...gente.values()];
assert.deepEqual([acharPessoa('joao', todos).achados[0].id, acharPessoa('joao', todos).certo], ['3', true]);
assert.equal(acharPessoa('zezinho', todos, { 5: 'Zezinho' }).achados[0].id, '5');
assert.deepEqual([acharPessoa('marco', todos).achados[0].id, acharPessoa('marco', todos).certo], ['2', false]);
assert.equal(acharPessoa('todo mundo', todos).achados.length, 0);
assert.equal(acharPessoa('jo', todos).achados.length, 0);

// Pedido pela call.
const mandadas = []; const ditas = [];
const canal = { guild, members: gente, send: async (m) => mandadas.push(m) };
const pedir = (pedinteId, nome, onde, ids = []) => pedidoDeRemocao({ canal, pedinteId, ids, onde, nome, avisar: async (t) => ditas.push(t), anotar: () => {} });
await pedir('3', 'xx_jose_xx', 'call'); assert.match(ditas.at(-1), /administradores/);
await pedir('2', 'joao', 'call'); assert.deepEqual(feito.splice(0), ['call 3']);
await pedir('2', 'joa', 'call'); assert.deepEqual([feito.length, mandadas.length], [0, 1], 'nome parecido pede confirmação');
await pedir('2', 'joao', 'servidor'); assert.deepEqual([feito.length, mandadas.length], [0, 2], 'do servidor sempre confirma');
await pedir('2', 'x', 'call', ['3', '5']); await pedir('2', 'ninguem', 'servidor');
assert.deepEqual([feito.length, mandadas.length], [0, 2]);

// Botões.
const botoes = mandadas[1].components[0].toJSON().components.map((c) => c.custom_id);
const clicar = (user, customId, idade = 0) => tratarConfirmacao({
  user: { id: user }, member: { displayName: 'x' }, customId, guild, message: { createdTimestamp: Date.now() - idade },
  reply: async () => {}, deferUpdate: async () => {}, editReply: async (m) => ditas.push(m.content),
}, () => {});
await clicar('3', botoes[0]); await clicar('4', botoes[0]); await clicar('2', botoes[1]); await clicar('2', botoes[0], 61_000);
assert.deepEqual(feito, [], 'outra pessoa, cancelar ou tarde demais não remove');
const eraAdm = gente.get('2').permissions; gente.get('2').permissions = { has: () => false };
await clicar('2', botoes[0]); assert.deepEqual(feito, [], 'perdeu o cargo antes de confirmar');
gente.get('2').permissions = eraAdm;
await clicar('2', botoes[0]); assert.deepEqual(feito, ['servidor 3']);

// Cargos.
const com = (...c) => ({ guild, roles: { cache: new Map(c.map((x) => [x, 1])) } });
assert(atende(com(), {})); assert(atende(null, { cargosAtende: [] }));
assert(atende(com('r1'), { cargosAtende: ['r1'] })); assert(!atende(com('r2'), { cargosAtende: ['r1'] }));
assert(!atende(com('r1', 'r2'), { cargosAtende: ['r1'], cargosIgnora: ['r2'] }), 'o ignorado vence');
assert(atende(com(), { cargosAtende: ['apagado'] })); assert(!atende(null, { cargosAtende: ['r1'] }));
console.log('Remoção e cargos: tudo certo.');
