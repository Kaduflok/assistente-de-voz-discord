import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';

export const raiz = path.resolve(import.meta.dirname, '..');
const arquivoEnv = path.join(raiz, '.env');
if (existsSync(arquivoEnv)) process.loadEnvFile(arquivoEnv);

export const config = JSON.parse(readFileSync(path.join(raiz, 'config.json'), 'utf8'));
const url = (process.env.LLM_URL || 'http://127.0.0.1:11434/v1').replace(/\/$/, '');
const local = /127\.0\.0\.1|localhost|\/\/ollama:/.test(url);
let { LLM_KEY: chave = '', OPENROUTER_KEY: chaveOpenRouter = '' } = process.env;
// Chave do OpenRouter colada no lugar da outra: também serve.
if (chave.startsWith('sk-or-') && !url.includes('openrouter')) { chaveOpenRouter ||= chave; chave = ''; }

export { chaveOpenRouter };

/** Modelos na ordem em que são tentados. O OpenRouter vem primeiro quando tem chave. */
export const modelos = [
  ...(chaveOpenRouter ? config.modelosOpenRouter ?? [] : [])
    .map((nome) => ({ nome, url: 'https://openrouter.ai/api/v1', chave: chaveOpenRouter })),
  ...(chave || local ? [config.modelo, ...(local ? [] : config.modelosReserva ?? [])] : [])
    .map((nome) => ({ nome, url, chave, local })),
];

// Ajustes de cada servidor, mudados pelo comando /config.
const arquivo = path.join(raiz, 'dados', 'servidores.json');
const servidores = existsSync(arquivo) ? JSON.parse(readFileSync(arquivo, 'utf8')) : {};

const padrao = {
  personalidade: config.personalidade,
  maxPalavras: config.maxPalavras,
  segundosDeConversa: config.segundosDeConversa,
  volumeDaMusica: config.volumeDaMusica ?? 0.4,
  tratamento: '',
  canalDeLogs: '',
  apelidos: {},
  cargosAtende: [], // vazio = todos
  cargosIgnora: [],
  ...config.padrao,
};

export const lerAjustes = (guildId) => ({ ...padrao, ...servidores[guildId] });

export function salvarAjustes(guildId, mudancas) {
  // Passar pelo JSON tira o que ficou undefined, que volta a valer o padrão.
  servidores[guildId] = JSON.parse(JSON.stringify({ ...servidores[guildId], ...mudancas }));
  gravar();
  return lerAjustes(guildId);
}

/** Volta tudo ao padrão, menos os apelidos das pessoas, os cargos e o canal de logs. */
export function restaurarAjustes(guildId) {
  const { apelidos, canalDeLogs, cargosAtende, cargosIgnora } = lerAjustes(guildId);
  servidores[guildId] = { apelidos, canalDeLogs, cargosAtende, cargosIgnora };
  gravar();
}

function gravar() {
  mkdirSync(path.dirname(arquivo), { recursive: true });
  writeFileSync(arquivo, JSON.stringify(servidores, null, 2));
}
