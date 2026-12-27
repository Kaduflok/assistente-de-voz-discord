import {
  ActionRowBuilder, ChannelType, ButtonBuilder, ButtonStyle, EmbedBuilder, LabelBuilder, MessageFlags, ModalBuilder,
  PermissionFlagsBits, RoleSelectMenuBuilder, SlashCommandBuilder, StringSelectMenuBuilder, TextInputBuilder, TextInputStyle,
} from 'discord.js';
import { lerAjustes, personagens, restaurarAjustes, salvarAjustes, salvarPersonalidades } from './config.js';
import { limparParaFala } from './texto.js';

export const comandosPainel = [
  new SlashCommandBuilder().setName('config').setDescription('Abre o painel de ajustes do bot')
    .setDefaultMemberPermissions(PermissionFlagsBits.Administrator),
  new SlashCommandBuilder().setName('apelido').setDescription('Escolhe como o bot chama você ou outra pessoa')
    .addStringOption((o) => o.setName('nome').setDescription('O nome que ele vai usar. Deixe vazio para voltar ao normal').setMaxLength(32))
    .addUserOption((o) => o.setName('pessoa').setDescription('De quem é o apelido (vazio = você)')),
  new SlashCommandBuilder().setName('logs').setDescription('Manda os logs da call para este canal ou para outro')
    .addChannelOption((o) => o.setName('canal').setDescription('Onde mandar. Vazio = este canal').addChannelTypes(ChannelType.GuildText))
    .addBooleanOption((o) => o.setName('desligar').setDescription('Para de mandar os logs para o Discord'))
    .setDefaultMemberPermissions(PermissionFlagsBits.Administrator),
  new SlashCommandBuilder().setName('cargos').setDescription('Escolhe a quais cargos o bot responde')
    .setDefaultMemberPermissions(PermissionFlagsBits.Administrator),
];

// Cada menu: o que aparece, o que muda ao escolher e qual opção está valendo.
const menus = {
  voz: {
    titulo: 'Quando alguém fala na call',
    opcoes: {
      sempre: ['Responder sempre', 'Responde a tudo que ouvir', { ouvir: true, quando: 'sempre' }],
      chamado: ['Só quando dizem "{nome}"', 'Depois continua a conversa por um tempo', { ouvir: true, quando: 'chamado' }],
      desligado: ['Não ouvir a call', 'Só usa o chat', { ouvir: false }],
    },
    atual: (a) => (a.ouvir ? a.quando : 'desligado'),
  },
  chat: {
    titulo: 'Quando alguém escreve no chat da call',
    opcoes: {
      sempre: ['Responder a todas as mensagens', 'Gasta mais respostas', { chat: 'responder', quando_chat: 'sempre' }],
      chamado: ['Só quando escrevem "{nome}"', 'Ou quando marcam o bot', { chat: 'responder', quando_chat: 'chamado' }],
      ler: ['Só ler em voz alta', 'Não responde', { chat: 'ler' }],
      ler_e_responder: ['Ler em voz alta e responder', 'Lê e responde a todas', { chat: 'ler_e_responder', quando_chat: 'sempre' }],
      desligado: ['Ignorar o chat', 'Só usa a voz', { chat: 'desligado' }],
    },
    atual: (a) => (a.chat === 'responder' ? a.quando_chat : a.chat),
  },
  saida: {
    titulo: 'Como responde ao chat',
    opcoes: {
      audio: ['Falando na call', 'Só por áudio', { saida: 'audio' }],
      chat: ['Escrevendo no chat', 'Só por texto', { saida: 'chat' }],
      ambos: ['Falando e escrevendo', 'Os dois', { saida: 'ambos' }],
    },
    atual: (a) => a.saida,
  },
  tamanho: {
    titulo: 'Tamanho das respostas',
    opcoes: {
      30: ['Bem curtas', 'Uma ou duas frases', { maxPalavras: 30 }],
      70: ['Médias', 'Até 70 palavras', { maxPalavras: 70 }],
      120: ['Longas', 'Até 120 palavras', { maxPalavras: 120 }],
      200: ['Bem longas', 'Até 200 palavras', { maxPalavras: 200 }],
    },
    atual: (a) => String(a.maxPalavras),
  },
};

const botao = (id, texto, estilo = ButtonStyle.Secondary) =>
  new ButtonBuilder().setCustomId(`painel:${id}`).setLabel(texto).setStyle(estilo);
const linha = (...itens) => new ActionRowBuilder().addComponents(...itens);
/** "o Assistente", "a Luna". */
const com = (p) => `${p.artigo} ${p.nome}`;
/** O outro personagem, para o botão de troca. */
const proximo = (id) => { const ids = Object.keys(personagens); return personagens[ids[(ids.indexOf(id) + 1) % ids.length]]; };
const cortar = (t, n) => (t.length > n ? `${t.slice(0, n - 1)}…` : t);

/** Monta a mensagem do painel com os ajustes atuais do servidor. */
export function montarPainel(guildId, confirmar = false) {
  const a = lerAjustes(guildId);
  const apelidos = Object.entries(a.apelidos);
  const comNome = (t) => t.replace('{nome}', a.bot.nome);
  const lista = apelidos.slice(0, 15).map(([id, n]) => `<@${id}> → ${n}`).join('\n');
  const embed = new EmbedBuilder().setTitle(`Ajustes d${com(a.bot)}`).setColor(0x5865f2)
    .setDescription('Escolha nos menus. A mudança vale na hora, só neste servidor.')
    .addFields(
      { name: 'Quem está na call', value: `**${a.bot.nome}** (voz e personalidade próprias)`, inline: true },
      ...Object.values(menus).map((m) => ({ name: m.titulo, value: comNome(m.opcoes[m.atual(a)]?.[0] ?? 'Personalizado'), inline: true })),
      { name: 'Continua a conversa por', value: a.segundosDeConversa ? `${a.segundosDeConversa} segundos sem repetir o nome` : 'Precisa dizer o nome sempre', inline: true },
      { name: 'Volume da música', value: `${Math.round(a.volumeDaMusica * 100)}%`, inline: true },
      { name: 'Logs da call (mude com /logs)', value: a.canalDeLogs ? `<#${a.canalDeLogs}>` : 'Só no computador do bot', inline: true },
      { name: 'Cargos (mude com /cargos)', value: a.cargosAtende?.length || a.cargosIgnora?.length ? `${a.cargosAtende?.length ? `Responde a ${a.cargosAtende.length}` : 'Responde a todos'}${a.cargosIgnora?.length ? `, ignora ${a.cargosIgnora.length}` : ''}` : 'Responde a todos', inline: true },
      { name: 'Chama as pessoas de', value: a.tratamento || 'Pelo nome ou apelido', inline: true },
      { name: `Personalidade d${com(a.bot)}`, value: cortar(a.personalidade, 300) },
      { name: 'Apelidos (mude com /apelido)', value: lista ? `${lista}${apelidos.length > 15 ? `\ne mais ${apelidos.length - 15}` : ''}` : 'Nenhum ainda' },
    );
  const linhas = Object.entries(menus).map(([id, m]) => linha(
    new StringSelectMenuBuilder().setCustomId(`painel:${id}`).setPlaceholder(m.titulo)
      .addOptions(Object.entries(m.opcoes).map(([value, [label, description]]) => ({
        value, label: cortar(`${m.titulo.split(' ')[0] === 'Quando' ? (id === 'voz' ? 'Voz: ' : 'Chat: ') : ''}${comNome(label)}`, 100), description, default: value === m.atual(a),
      }))),
  ));
  linhas.push(confirmar
    ? linha(botao('restaurar_sim', 'Sim, voltar ao padrão', ButtonStyle.Danger), botao('restaurar_nao', 'Cancelar'))
    : linha(botao('trocar', `Trocar para ${com(proximo(a.bot.id))}`, ButtonStyle.Success), botao('personalidade', 'Personalidades', ButtonStyle.Primary), botao('tratamento', 'Como chama as pessoas'), botao('numeros', 'Tempo e volume'), botao('restaurar', 'Voltar ao padrão', ButtonStyle.Danger)));
  return { embeds: [embed], components: linhas, allowedMentions: { parse: [] } };
}

const cargos = {
  cargosAtende: 'Responder só a estes cargos (vazio = todos)',
  cargosIgnora: 'Nunca responder a estes cargos',
};

/** Painel do /cargos. */
export function montarCargos(guild) {
  const a = lerAjustes(guild.id);
  const valem = (id) => (a[id] ?? []).filter((c) => guild.roles.cache.has(c)).slice(0, 25); // tira os apagados
  const embed = new EmbedBuilder().setTitle(`A quem ${com(a.bot)} responde`).setColor(0x5865f2)
    .setDescription('Vale na hora, para voz, chat e música. Quem tem um cargo ignorado fica sem resposta mesmo tendo um cargo da primeira lista. O que a pessoa diz continua nos logs.')
    .addFields(Object.entries(cargos).map(([id, name]) => ({ name, value: cortar(valem(id).map((c) => `<@&${c}>`).join(' '), 1024) || (id === 'cargosAtende' ? 'Todos' : 'Nenhum') })));
  return {
    embeds: [embed], allowedMentions: { parse: [] },
    components: Object.entries(cargos).map(([id, texto]) => linha(new RoleSelectMenuBuilder().setCustomId(`painel:${id}`)
      .setPlaceholder(texto).setMinValues(0).setMaxValues(25).setDefaultRoles(valem(id)))),
  };
}

export function abrirCargos(i) {
  if (!i.memberPermissions.has(PermissionFlagsBits.Administrator)) {
    return i.reply({ content: 'Só administradores podem mudar os cargos.', flags: MessageFlags.Ephemeral });
  }
  return i.reply({ ...montarCargos(i.guild), flags: MessageFlags.Ephemeral });
}

// Cada janela tem um ou mais campos. `salvar` recebe os textos na ordem e devolve o que muda, ou null se algo não serve.
const janelas = {
  personalidade: {
    titulo: 'Personalidades',
    campos: () => Object.values(personagens).map((x) => ({
      id: x.id, rotulo: `Como é ${com(x)}?`, dica: 'Vazio = volta à personalidade padrão', longo: true, max: 2000, valor: (a) => a.personalidades[x.id],
    })),
    gravar: (g, textos) => salvarPersonalidades(g, Object.fromEntries(Object.keys(personagens).map((id, n) => [id, textos[n]]))),
  },
  tratamento: {
    titulo: 'Como chama as pessoas',
    campos: () => [{ id: 'tratamento', rotulo: 'Jeito de chamar todo mundo', dica: 'Exemplo: chefe, meu parceiro. Vazio = pelo nome', max: 80, valor: (a) => a.tratamento }],
    salvar: ([t]) => ({ tratamento: t.replace(/\s+/g, ' ') }),
  },
  numeros: {
    titulo: 'Tempo de conversa e volume',
    campos: () => [
      { id: 'tempo', rotulo: 'Segundos sem repetir o nome (0 a 600)', dica: '0 = precisa dizer o nome sempre', max: 3, valor: (a) => String(a.segundosDeConversa) },
      { id: 'volume', rotulo: 'Volume da música em % (0 a 100)', dica: 'Só da música; a voz do bot não muda', max: 4, valor: (a) => String(Math.round(a.volumeDaMusica * 100)) },
    ],
    salvar: ([tempo, volume]) => {
      const v = volume.match(/^(\d+)\s*%?$/)?.[1];
      return /^\d+$/.test(tempo) && Number(tempo) <= 600 && v && Number(v) <= 100 ? { segundosDeConversa: Number(tempo), volumeDaMusica: Number(v) / 100 } : null;
    },
    erro: 'Digite o tempo de 0 a 600 e o volume de 0 a 100.',
  },
};

function montarJanela(id, guildId) {
  const j = janelas[id];
  const a = lerAjustes(guildId);
  return new ModalBuilder().setCustomId(`painel:${id}`).setTitle(j.titulo).addLabelComponents(j.campos().map((c) => {
    const campo = new TextInputBuilder().setCustomId(c.id).setRequired(false).setMaxLength(c.max)
      .setStyle(c.longo ? TextInputStyle.Paragraph : TextInputStyle.Short);
    const valor = c.valor(a);
    if (valor) campo.setValue(valor.slice(0, c.max));
    return new LabelBuilder().setLabel(c.rotulo).setDescription(c.dica).setTextInputComponent(campo);
  }));
}

/** Põe o nome do personagem no bot, só neste servidor. O principal usa o nome da conta. Devolve false se o Discord não deixar. */
async function mudarNome(guild, bot) {
  try {
    await guild.members.me.setNickname(bot.id === Object.keys(personagens)[0] ? null : bot.nome);
    return true;
  } catch (e) {
    console.error('não consegui mudar o nome no servidor:', e.message);
    return false;
  }
}

/** Trata cliques, menus e janelas do painel. */
export async function tratarPainel(i) {
  const id = i.customId.slice('painel:'.length);
  const g = i.guildId;
  if (!i.memberPermissions.has(PermissionFlagsBits.Administrator)) {
    return i.reply({ content: 'Só administradores podem mudar os ajustes.', flags: MessageFlags.Ephemeral });
  }
  if (cargos[id]) {
    salvarAjustes(g, { [id]: i.values.filter((c) => c !== g) }); // sem o @everyone
    return i.update(montarCargos(i.guild));
  }
  if (i.isStringSelectMenu()) {
    const escolha = menus[id]?.opcoes[i.values[0]];
    if (escolha) salvarAjustes(g, escolha[2]);
    return i.update(montarPainel(g));
  }
  if (i.isModalSubmit()) {
    const j = janelas[id];
    const textos = j.campos().map((c) => i.fields.getTextInputValue(c.id).trim());
    if (j.gravar) {
      j.gravar(g, textos);
      return i.update(montarPainel(g));
    }
    const mudanca = j.salvar(textos);
    if (!mudanca) return i.reply({ content: j.erro, flags: MessageFlags.Ephemeral });
    salvarAjustes(g, mudanca);
    return i.update(montarPainel(g));
  }
  if (id === 'trocar') {
    const bot = proximo(lerAjustes(g).bot.id);
    salvarAjustes(g, { personagem: bot.id });
    await i.update(montarPainel(g));
    if (!await mudarNome(i.guild, bot)) {
      await i.followUp({ content: `Pronto, agora é ${com(bot)}. Só não consegui mudar o meu nome no servidor: me dê a permissão **Alterar apelido**.`, flags: MessageFlags.Ephemeral });
    }
    return;
  }
  if (janelas[id]) return i.showModal(montarJanela(id, g));
  if (id === 'restaurar_sim') restaurarAjustes(g);
  return i.update(montarPainel(g, id === 'restaurar'));
}

export function abrirPainel(i) {
  if (!i.memberPermissions.has(PermissionFlagsBits.Administrator)) {
    return i.reply({ content: 'Só administradores podem abrir os ajustes.', flags: MessageFlags.Ephemeral });
  }
  return i.reply({ ...montarPainel(i.guildId), flags: MessageFlags.Ephemeral });
}

/** /logs: manda os logs para o canal escolhido ou, sem escolher, para o canal em que o comando foi usado. */
export async function mudarLogs(i) {
  if (!i.memberPermissions.has(PermissionFlagsBits.Administrator)) {
    return i.reply({ content: 'Só administradores podem mudar os logs.', flags: MessageFlags.Ephemeral });
  }
  await i.deferReply({ flags: MessageFlags.Ephemeral });
  if (i.options.getBoolean('desligar')) {
    salvarAjustes(i.guildId, { canalDeLogs: undefined });
    return i.editReply('Pronto, os logs ficam só no computador do bot.');
  }
  const canal = i.options.getChannel('canal') ?? i.channel;
  if (canal?.type !== ChannelType.GuildText) return i.editReply('Use este comando dentro de um canal de texto ou escolha um em "canal".');
  // Uma mensagem de verdade mostra na hora se funciona.
  try { await canal.send('Os logs da call vão aparecer aqui. Quem vê este canal lê tudo o que for dito.'); } catch (e) {
    console.error('não consegui escrever no canal de logs:', e.message);
    return i.editReply(`Não consegui escrever em ${canal}. Confira se posso ver o canal e mandar mensagens nele.`);
  }
  salvarAjustes(i.guildId, { canalDeLogs: canal.id });
  return i.editReply(`Pronto, vou mandar os logs da call em ${canal}.`);
}

/** /apelido: cada um muda o seu; mudar o dos outros exige ser administrador. */
export async function mudarApelido(i) {
  const responder = (content) => i.reply({ content, flags: MessageFlags.Ephemeral, allowedMentions: { parse: [] } });
  const pessoa = i.options.getUser('pessoa') ?? i.user;
  if (pessoa.bot) return responder('Bots não têm apelido.');
  if (pessoa.id !== i.user.id && !i.memberPermissions.has(PermissionFlagsBits.Administrator)) {
    return responder('Você só pode mudar o seu próprio apelido.');
  }
  const digitado = i.options.getString('nome');
  const nome = limparParaFala(digitado ?? '').replace(/[:[\]"]/g, '').trim();
  if (digitado && !nome) return responder('Esse nome não dá para falar. Use letras ou números.');
  const { [pessoa.id]: _, ...apelidos } = lerAjustes(i.guildId).apelidos;
  if (nome) apelidos[pessoa.id] = nome;
  salvarAjustes(i.guildId, { apelidos });
  return responder(nome ? `Pronto, vou chamar ${pessoa} de **${nome}**.` : `Pronto, vou chamar ${pessoa} pelo nome normal.`);
}
