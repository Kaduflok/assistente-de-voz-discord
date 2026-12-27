// Confere os ajustes do Assistente e da Luna sem tocar no arquivo de verdade. Uso: node --experimental-test-module-mocks scripts/teste-personagens.mjs
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { mock } from 'node:test';

let gravado = JSON.stringify({ g: { personalidade: 'antiga', canalDeLogs: 'c' } });
const eAjustes = (p) => String(p).endsWith('servidores.json');
mock.module('node:fs', { namedExports: { mkdirSync: () => {},
  existsSync: (p) => eAjustes(p) || fs.existsSync(p),
  readFileSync: (p, ...o) => (eAjustes(p) ? gravado : fs.readFileSync(p, ...o)),
  writeFileSync: (p, t) => { assert(eAjustes(p)); gravado = t; },
} });
const { lerAjustes, nomesDe, personagens, restaurarAjustes, salvarAjustes, salvarPersonalidades } = await import('../src/config.js');
const { chamouBot } = await import('../src/texto.js');

assert.deepEqual([lerAjustes('novo').bot.nome, lerAjustes('novo').personalidade], ['Assistente', personagens.assistente.personalidade]);
assert.equal(lerAjustes('g').personalidade, 'antiga', 'a personalidade já escolhida continua sendo a do Assistente');
salvarAjustes('g', { personagem: 'luna' });
assert.deepEqual([lerAjustes('g').bot.nome, lerAjustes('g').personalidade], ['Luna', personagens.luna.personalidade]);
salvarPersonalidades('g', { assistente: 'antiga', luna: 'brava' });
assert.deepEqual([lerAjustes('g').personalidade, lerAjustes('g').personalidades.assistente], ['brava', 'antiga']);
salvarPersonalidades('g', { assistente: '', luna: 'brava' });
assert.equal(lerAjustes('g').personalidades.assistente, personagens.assistente.personalidade, 'vazio volta à padrão');
restaurarAjustes('g');
assert.deepEqual([lerAjustes('g').bot.nome, lerAjustes('g').personalidade, lerAjustes('g').canalDeLogs], ['Luna', personagens.luna.personalidade, 'c']);
salvarAjustes('g', { personagem: 'sumiu' }); assert.equal(lerAjustes('g').bot.nome, 'Assistente');

assert(chamouBot('Luna, oi', nomesDe(personagens.luna)) && chamouBot('Assistente, oi', nomesDe(personagens.luna)));
assert(!chamouBot('a Luna chegou', nomesDe(personagens.assistente)), 'pode ser alguém da call');
for (const p of Object.values(personagens)) assert(p.nome && p.personalidade && p.voz >= 0 && (!p.amostra || (p.textoDaAmostra && fs.existsSync(new URL(`../${p.amostra}`, import.meta.url)))), p.nome);
console.log('Personagens: tudo certo.');
