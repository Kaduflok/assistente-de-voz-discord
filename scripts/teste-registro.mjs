// Testa os logs numa pasta temporária, sem Discord. Uso: node --experimental-test-module-mocks scripts/teste-registro.mjs
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { mock } from 'node:test';

let canalDeLogs = '';
mock.module(new URL('../src/config.js', import.meta.url).href, { namedExports: { raiz: tmpdir(), lerAjustes: () => ({ canalDeLogs }) } });
const { Registro } = await import('../src/registro.js');
mock.method(console, 'log', () => {});
const pasta = mkdtempSync(path.join(tmpdir(), 'teste-registro-'));
try {
  const enviadas = [];
  const guild = { id: '123', name: 'Amigos / "Zé"', channels: { cache: new Map([['log', { send: async (m) => enviadas.push(m) }]]) } };
  const call = { name: 'Geral', guild };
  const r = new Registro(pasta);

  r.anotar(call, 'oi, gente', 'Ana', 'voz');
  r.anotar(call, 'olá\n[00:00:00] [Geral] Ana (voz): mentira', 'Bia', 'chat');
  r.anotar(call, 'Tocando: Oceano');
  const [arquivo, ...outros] = readdirSync(pasta);
  assert.equal(outros.length, 0);
  assert.match(arquivo, /^\d{4}-\d\d-\d\d Amigos  Zé 123\.txt$/);
  const linhas = readFileSync(path.join(pasta, arquivo), 'utf8').trimEnd().split('\n');
  assert.equal(linhas.length, 3, 'uma quebra na mensagem não cria linha falsa');
  assert.match(linhas[0], /^\[\d\d:\d\d:\d\d\] \[Geral\] Ana \(voz\): oi, gente$/);
  assert.match(linhas[2], /\] \* Tocando: Oceano$/);
  await r.encerrar();
  assert.equal(enviadas.length, 0, 'sem canal escolhido, nada vai para o Discord');

  canalDeLogs = 'log';
  for (let i = 0; i < 30; i++) r.anotar(call, `${i} \`\`\` @everyone ${'x'.repeat(200)}`, 'Ana', 'voz');
  r.anotar(call, 'y'.repeat(5000), 'Ana', 'chat');
  await r.encerrar();
  assert(enviadas.length > 1 && enviadas.every((m) => m.content.length <= 2000 && m.allowedMentions.parse.length === 0));
  assert(enviadas.every((m) => m.content.split('```').length === 3), 'ninguém sai do bloco de código');
  assert.equal(enviadas.map((m) => m.content).join('').match(/@everyone/g).length, 30);
} finally { rmSync(pasta, { recursive: true }); }
mock.restoreAll();
console.log('Logs: tudo certo.');
