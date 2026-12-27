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

/** Quem o bot pode ser. O primeiro é o principal, com os dados do começo do config.json. */
export const personagens = {
  assistente: {
    nome: config.nome, artigo: config.artigo ?? 'o', apelidos: config.apelidos ?? [], personalidade: config.personalidade,
    amostra: config.vozOnline?.amostra, textoDaAmostra: config.vozOnline?.textoDaAmostra, voz: config.voz,
  },
  ...config.personagens,
};
for (const [id, p] of Object.entries(personagens)) p.id = id;
const principal = personagens.assistente;

/** Os nomes que chamam cada personagem. Os outros também atendem pelo nome do principal; o principal só atende pelo dele. */
export const nomesDe = (p) => [p.nome, ...p.apelidos, ...(p === principal ? [] : [principal.nome, ...principal.apelidos])];
export const nomesDeTodos = [...new Set(Object.values(personagens).flatMap(nomesDe))];

// Ajustes de cada servidor, mudados pelo comando /config.
const arquivo = path.join(raiz, 'dados', 'servidores.json');
const servidores = existsSync(arquivo) ? JSON.parse(readFileSync(arquivo, 'utf8')) : {};

const padrao = {
  personagem: principal.id,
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

/** Os ajustes que valem agora. `bot` é o personagem escolhido, e `personalidade`, a dele neste servidor. */
export function lerAjustes(guildId) {
  const a = { ...padrao, ...servidores[guildId] };
  const bot = personagens[a.personagem] ?? principal;
  // Antes de haver personagens, a personalidade mudada no painel ficava em `personalidade`: é a do principal.
  const personalidades = Object.fromEntries(Object.values(personagens)
    .map((p) => [p.id, a.personalidades?.[p.id] || (p === principal && a.personalidade) || p.personalidade]));
  return { ...a, bot, personalidades, personalidade: personalidades[bot.id] };
}

export function salvarAjustes(guildId, mudancas) {
  // Passar pelo JSON tira o que ficou undefined, que volta a valer o padrão.
  servidores[guildId] = JSON.parse(JSON.stringify({ ...servidores[guildId], ...mudancas }));
  gravar();
  return lerAjustes(guildId);
}

/** Muda a personalidade de cada personagem: { assistente: 'texto', luna: '' }. Vazio volta à padrão. */
export function salvarPersonalidades(guildId, textos) {
  const novas = { ...servidores[guildId]?.personalidades };
  for (const [id, t] of Object.entries(textos)) novas[id] = t && t !== personagens[id].personalidade ? t : undefined;
  return salvarAjustes(guildId, { personalidades: novas, ...('assistente' in textos && { personalidade: undefined }) });
}

/** Volta tudo ao padrão, menos o personagem, os apelidos das pessoas, os cargos e o canal de logs. */
export function restaurarAjustes(guildId) {
  const { personagem, apelidos, canalDeLogs, cargosAtende, cargosIgnora } = lerAjustes(guildId);
  servidores[guildId] = { personagem, apelidos, canalDeLogs, cargosAtende, cargosIgnora };
  gravar();
}

function gravar() {
  mkdirSync(path.dirname(arquivo), { recursive: true });
  writeFileSync(arquivo, JSON.stringify(servidores, null, 2));
}
