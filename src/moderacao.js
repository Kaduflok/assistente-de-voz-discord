import {
  ActionRowBuilder, ButtonBuilder, ButtonStyle, MessageFlags, PermissionFlagsBits, SlashCommandBuilder,
} from 'discord.js';
import { config, lerAjustes, nomesDeTodos } from './config.js';
import { distancia, normalizar } from './texto.js';

const VALE_MS = 60_000; // tempo para confirmar

export const comandoRemover = new SlashCommandBuilder().setName('remover').setDescription('Tira alguém da call ou do servidor (só administradores)')
  .addUserOption((o) => o.setName('pessoa').setDescription('Quem sai').setRequired(true))
  .addStringOption((o) => o.setName('de').setDescription('De onde').setRequired(true)
    .addChoices({ name: 'Da call (pode voltar)', value: 'call' }, { name: 'Do servidor (precisa de convite para voltar)', value: 'servidor' }))
  .setDefaultMemberPermissions(PermissionFlagsBits.Administrator);

// ---------- quem o bot atende ----------

/** Diz se o bot responde a essa pessoa, pelos cargos escolhidos em /cargos. O cargo ignorado vence. */
export function atende(membro, ajustes) {
  const { cargosAtende = [], cargosIgnora = [] } = ajustes;
  if (!cargosAtende.length && !cargosIgnora.length) return true;
  const tem = (id) => Boolean(membro?.roles?.cache.has(id));
  if (cargosIgnora.some(tem)) return false;
  // Cargo apagado do servidor não conta; senão ele pararia de responder a todo mundo.
  const valem = cargosAtende.filter((id) => membro?.guild?.roles.cache.has(id) ?? true);
  return !valem.length || valem.some(tem);
}

// ---------- entender o pedido ----------

const nomes = nomesDeTodos.map(normalizar).join('|');
const inicio = new RegExp(`^(?:[\\s,.!?]+|(?:<@!?\\d+>|@?(?:${nomes})|o|oi|ola|ei|hey|ai|entao|por favor|(?:voce |vc )?(?:pode|consegue))(?![\\p{L}\\p{N}]))+`, 'u');
const fim = new RegExp(`(?:[\\s,.!?]+(?:${nomes}|ai|agora|por favor|pra mim))*[\\s,.!?]*$`, 'u');
const verbo = '(?:tira|tire|tirar|remove|remova|remover|expulsa|expulse|expulsar|kicka|kick|kickar|kika|desconecta|desconecte|desconectar|derruba|derrube|derrubar)';
const pedido = new RegExp(`^${verbo}(?: ai)? (?:(?:o|a) )?(.+?) (?:da|do|dessa|desse|desta|deste) (call|chamada|canal|sala|servidor|server)$`, 'u');
const coisa = /^(?:musicas?|som|playlist|faixa|volume|bot|audio)(?!\p{L})/u;

/** Entende "tira o João da call" e "expulsa o João do servidor". Devolve { onde, nome } ou null. */
export function entenderRemocao(texto) {
  const n = normalizar(texto).replace(/\s+/g, ' ').replace(inicio, '').replace(fim, '');
  const m = n.match(pedido);
  if (!m || coisa.test(m[1])) return null;
  return { onde: /^serv/.test(m[2]) ? 'servidor' : 'call', nome: m[1].replace(/^@/, '') };
}

const juntar = (s) => normalizar((s ?? '').normalize('NFKC')).replace(/[^\p{L}\p{N}]+/gu, '');

/** Procura a pessoa pelo nome. Devolve { achados, certo }; `certo` é falso quando o nome só parece. */
export function acharPessoa(nome, membros, apelidos = {}) {
  const alvo = juntar(nome);
  if (!alvo) return { achados: [], certo: false };
  const lista = membros.map((m) => ({
    m, nomes: [apelidos[m.id], m.displayName, m.user.globalName, m.user.username].map(juntar).filter(Boolean),
  }));
  const quem = (teste) => lista.filter((x) => x.nomes.some(teste)).map((x) => x.m);
  const iguais = quem((n) => n === alvo);
  if (iguais.length) return { achados: iguais, certo: true };
  if (alvo.length < 3) return { achados: [], certo: false };
  const comecam = quem((n) => n.startsWith(alvo));
  if (comecam.length) return { achados: comecam, certo: false };
  const erros = alvo.length >= 8 ? 2 : alvo.length >= 5 ? 1 : 0;
  return { achados: erros ? quem((n) => distancia(n, alvo) <= erros) : [], certo: false };
}

// ---------- remover ----------

/**
 * Confere tudo de novo no Discord e remove. Devolve { ok, texto }.
 * Com `soConferir`, só diz se daria certo.
 */
export async function remover(guild, pedinteId, alvoId, onde, soConferir = false) {
  const nao = (texto) => ({ ok: false, texto });
  // force: sem isso, um cargo tirado agora há pouco ainda poderia valer.
  const buscar = (user) => guild.members.fetch({ user, force: true }).catch(() => null);
  const [pedinte, alvo] = await Promise.all([buscar(pedinteId), buscar(alvoId)]);
  if (!pedinte?.permissions.has(PermissionFlagsBits.Administrator)) return nao('Só administradores podem me pedir isso.');
  if (!alvo) return nao('Essa pessoa não está no servidor.');
  if (alvo.id === guild.client.user.id) return nao('Para eu sair da call, use /sair.');
  if (alvo.id === pedinte.id) return nao('Essa pessoa é você. Aí é melhor sair por conta própria.');
  const nome = alvo.displayName;
  if (alvo.id === guild.ownerId) return nao(`Não posso remover ${nome}: é quem manda no servidor.`);
  if (pedinte.id !== guild.ownerId && alvo.roles.highest.comparePositionTo(pedinte.roles.highest) >= 0) {
    return nao(`Não posso remover ${nome}: tem um cargo igual ou maior que o seu.`);
  }
  const motivo = `Pedido de ${pedinte.user.username} por ${lerAjustes(guild.id).bot?.nome ?? config.nome}`;
  if (onde === 'servidor') {
    if (!alvo.kickable) return nao(`Não consigo remover ${nome}. Preciso da permissão Expulsar membros e de um cargo acima do dele.`);
    if (!soConferir) await alvo.kick(motivo);
    return { ok: true, texto: `Pronto, tirei ${nome} do servidor.` };
  }
  const canal = alvo.voice.channel;
  if (!canal) return nao(`${nome} não está em nenhuma call.`);
  if (!canal.permissionsFor(guild.members.me).has(PermissionFlagsBits.MoveMembers)) return nao('Não consigo: preciso da permissão Mover membros.');
  if (!soConferir) await alvo.voice.disconnect(motivo);
  return { ok: true, texto: `Pronto, tirei ${nome} da call.` };
}

/** Mensagem que pede a confirmação. Só quem pediu consegue apertar. */
export const pedirConfirmacao = (pedinteId, alvoId, onde) => ({
  content: `<@${pedinteId}>, tirar <@${alvoId}> ${onde === 'servidor' ? '**do servidor**? A pessoa só volta com convite.' : 'da call?'} Vale por 1 minuto.`,
  components: [new ActionRowBuilder().addComponents(
    new ButtonBuilder().setCustomId(`remover:${onde}:${alvoId}:${pedinteId}`).setLabel('Sim, tirar').setStyle(ButtonStyle.Danger),
    new ButtonBuilder().setCustomId(`remover:nao:${alvoId}:${pedinteId}`).setLabel('Cancelar').setStyle(ButtonStyle.Secondary),
  )],
  allowedMentions: { parse: [] },
});

/** Trata os botões da confirmação. */
export async function tratarConfirmacao(i, anotar) {
  const [, onde, alvoId, pedinteId] = i.customId.split(':');
  if (i.user.id !== pedinteId) return i.reply({ content: 'Só quem pediu pode confirmar.', flags: MessageFlags.Ephemeral });
  const fechar = (content) => i.editReply({ content, components: [], allowedMentions: { parse: [] } });
  await i.deferUpdate();
  if (onde === 'nao') return fechar('Cancelado.');
  if (Date.now() - i.message.createdTimestamp > VALE_MS) return fechar('Passou de 1 minuto. Peça de novo.');
  const r = await tentar(i.guild, pedinteId, alvoId, onde);
  if (r.ok) anotar(`${r.texto} Quem pediu: ${i.member.displayName}`);
  return fechar(r.texto);
}

/** Como `remover`, mas um erro do Discord vira resposta. */
export async function tentar(...args) {
  try { return await remover(...args); } catch (e) {
    console.error('não consegui remover:', e.message);
    return { ok: false, texto: 'O Discord não deixou eu fazer isso.' };
  }
}

/** /remover */
export async function comandoDeRemover(i, anotar) {
  await i.deferReply({ flags: MessageFlags.Ephemeral });
  const alvo = i.options.getUser('pessoa');
  const onde = i.options.getString('de');
  const r = await tentar(i.guild, i.user.id, alvo.id, onde, onde === 'servidor');
  if (r.ok && onde === 'servidor') return i.editReply(pedirConfirmacao(i.user.id, alvo.id, onde));
  if (r.ok) anotar(`${r.texto} Quem pediu: ${i.member.displayName}`);
  return i.editReply({ content: r.texto, allowedMentions: { parse: [] } });
}

/** Pedido por voz ou pelo chat da call. `avisar` responde do jeito que a pessoa falou. */
export async function pedidoDeRemocao({ canal, pedinteId, ids, onde, nome, avisar, anotar }) {
  const { guild } = canal;
  const pedinte = await guild.members.fetch({ user: pedinteId, force: true });
  if (!pedinte.permissions.has(PermissionFlagsBits.Administrator)) return avisar('Só administradores podem me pedir isso.');
  if (ids.length > 1) return avisar('Uma pessoa de cada vez, por favor.');
  let alvoId = ids[0];
  let certo = true;
  if (!alvoId) {
    const { apelidos } = lerAjustes(guild.id);
    let r = acharPessoa(nome, [...canal.members.values()], apelidos);
    if (!r.achados.length && onde === 'servidor') {
      const outros = await guild.members.fetch({ query: nome, limit: 20 }).catch(() => new Map());
      r = acharPessoa(nome, [...outros.values()], apelidos);
    }
    if (!r.achados.length) return avisar(`Não achei ${nome}${onde === 'call' ? ' nesta call' : ''}. Marque a pessoa no chat ou use /remover.`);
    if (r.achados.length > 1) return avisar('Achei mais de uma pessoa com esse nome. Marque a certa no chat ou use /remover.');
    alvoId = r.achados[0].id;
    certo = r.certo;
  }
  // Do servidor, ou com um nome só parecido, pede a confirmação antes.
  const confirmar = onde === 'servidor' || !certo;
  const r = await tentar(guild, pedinteId, alvoId, onde, confirmar);
  if (r.ok && confirmar) {
    try { await canal.send(pedirConfirmacao(pedinteId, alvoId, onde)); } catch (e) {
      console.error('não consegui pedir a confirmação:', e.message);
      return avisar('Não consegui escrever no chat da call. Use /remover.');
    }
    return avisar('Confirma no botão que deixei no chat da call.');
  }
  if (r.ok) anotar(`${r.texto} Quem pediu: ${pedinte.displayName}`);
  return avisar(r.texto);
}
