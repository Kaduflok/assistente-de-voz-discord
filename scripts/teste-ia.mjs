// Confere o que acontece quando a IA trava, sem internet. Uso: node --experimental-test-module-mocks scripts/teste-ia.mjs
import assert from 'node:assert/strict';
import { mock } from 'node:test';

const real = { nome: 'Assistente', apelidos: [], bordoesProibidos: [] };
const modelos = ['a', 'b'].map((nome) => ({ nome, url: 'http://ia', chave: 'x' }));
const ajustes = { personalidade: '', maxPalavras: 30, tratamento: '', bot: { nome: 'Luna', artigo: 'a' } };
mock.module(new URL('../src/config.js', import.meta.url).href, { namedExports: { config: real, modelos, lerAjustes: () => ajustes } });
const { responder } = await import('../src/ia.js');
mock.method(console, 'warn', () => {});

const linha = (t) => new TextEncoder().encode(t === null ? ': processando\n\n' : `data: ${JSON.stringify({ choices: [{ delta: { content: t } }] })}\n\n`);
/** Resposta que manda os pedaços e fecha ou fica travada. */
const resposta = (pedacos, trava, signal) => new Response(new ReadableStream({ start(c) {
  pedacos.forEach((p) => c.enqueue(linha(p)));
  if (trava) signal.addEventListener('abort', () => c.error(signal.reason)); else c.close();
} }));
let comportamento;
const tentados = [];
let instrucao;
globalThis.fetch = async (_, o) => { const { model, messages } = JSON.parse(o.body); instrucao = messages[0].content; tentados.push(model); return comportamento[model](o.signal); };
const pedir = async () => { let t = ''; const i = performance.now(); for await (const p of responder([{ role: 'user', content: 'oi' }])) t += p; return [t, performance.now() - i]; };

// Aceita o pedido e trava antes da primeira palavra: passa para o próximo e deixa o travado de lado.
comportamento = { a: (s) => resposta([null], true, s), b: () => resposta(['oi ', 'gente'], false) };
let [t, ms] = await pedir();
assert.equal(t, 'oi gente');
assert.match(instrucao, /Seu nome é Luna e você é mulher/); assert(!instrucao.includes('Assistente'));
assert(ms < 5000, `demorou ${ms} ms`);
[t, ms] = await pedir();
assert.deepEqual([t, tentados], ['oi gente', ['a', 'b', 'b']]);
assert(ms < 200);
// Manda só o começo da emoção e trava, ou acaba nisso: não conta como resposta.
mock.timers.enable({ apis: ['Date'], now: Date.now() + 120_000 });
comportamento.a = (s) => resposta(['['], true, s);
[t, ms] = await pedir();
assert.equal(t, 'oi gente');
assert(ms < 5000);
mock.timers.setTime(Date.now() + 120_000);
comportamento.a = () => resposta(['[anim'], false);
[t] = await pedir();
assert.equal(t, 'oi gente');
mock.timers.setTime(Date.now() + 120_000);
comportamento.a = () => resposta(['[animado] ', 'Oi, Ana. ', 'Tudo bem?'], false);
[t] = await pedir();
assert.equal(t, '[animado] Oi, Ana. Tudo bem?');
comportamento.a = (s) => resposta(['['], true, s);
// Trava no meio e ninguém mais responde: entrega o que veio.
comportamento.b = (s) => resposta(['metade'], true, s);
[t, ms] = await pedir();
assert.equal(t, 'metade');
assert(ms < 10_000);
console.log('IA travada: tudo certo.');
