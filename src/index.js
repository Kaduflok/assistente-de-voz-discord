import {
  ChannelType, Client, Events, GatewayIntentBits, MessageFlags, PermissionFlagsBits, SlashCommandBuilder,
} from 'discord.js';
import { config, lerAjustes, modelos } from './config.js';
import { aquecerIA } from './ia.js';
import { apagarRestos, faltaParaMusica } from './musica.js';
import { atende, comandoDeRemover, comandoRemover, tratarConfirmacao } from './moderacao.js';
import { abrirCargos, abrirPainel, comandosPainel, mudarApelido, mudarLogs, tratarPainel } from './painel.js';
import { registro } from './registro.js';
import { Sessao, sessoes } from './sessao.js';
import { prepararEscrita } from './texto.js';
import { comandoTranscrever, comandoTranscricao, comandosTranscricao } from './transcricao.js';
import { carregarVoz, usandoTranscricaoOnline } from './voz.js';

if (!process.env.DISCORD_TOKEN) {
  console.error('Falta o token: copie .env.exemplo para .env e preencha DISCORD_TOKEN.');
  process.exit(1);
}

if (!modelos.length) {
  console.error('Falta a chave da IA: preencha OPENROUTER_KEY ou LLM_KEY no arquivo .env.');
  process.exit(1);
}

const comandos = [
  new SlashCommandBuilder().setName('entrar').setDescription('Entra na sua call'),
  new SlashCommandBuilder().setName('sair').setDescription('Sai da call'),
  new SlashCommandBuilder().setName('parar').setDescription('Para de falar e de tocar música agora'),
  new SlashCommandBuilder().setName('tocar').setDescription('Toca uma música do SoundCloud na call')
    .addStringOption((o) => o.setName('musica').setDescription('Nome da música e do artista, ou o link').setRequired(true).setMaxLength(200)),
  new SlashCommandBuilder().setName('playlist').setDescription('Toca uma playlist do SoundCloud. Sem nome, o bot escolhe')
    .addStringOption((o) => o.setName('nome').setDescription('Nome, estilo ou artista. Deixe vazio para ele escolher').setMaxLength(200)),
  new SlashCommandBuilder().setName('pular').setDescription('Pula a música que está tocando'),
  comandoRemover,
  ...comandosTranscricao,
  ...comandosPainel,
].map((c) => c.setContexts(0).toJSON());

const client = new Client({
  intents: [
    GatewayIntentBits.Guilds, GatewayIntentBits.GuildVoiceStates,
    GatewayIntentBits.GuildMessages, GatewayIntentBits.MessageContent,
  ],
});

/** Escreve nos logs da call ou, fora dela, na janela do bot. */
const anotarEm = (guildId) => (t) => { const s = sessoes.get(guildId); if (s) s.anotar(t); else console.log(t); };

async function executar(i) {
  const privado = (content) => i.reply({ content, flags: MessageFlags.Ephemeral });
  const sessao = sessoes.get(i.guildId);
  const canal = i.member.voice.channel;

  if (i.commandName === 'config') return abrirPainel(i);
  if (i.commandName === 'apelido') return mudarApelido(i);
  if (i.commandName === 'logs') return mudarLogs(i);
  if (i.commandName === 'cargos') return abrirCargos(i);
  if (i.commandName === 'remover') return comandoDeRemover(i, anotarEm(i.guildId));
  if (i.commandName === 'transcricao') return comandoTranscricao(i, sessao);
  if (!i.memberPermissions.has(PermissionFlagsBits.ManageGuild) && !atende(i.member, lerAjustes(i.guildId))) {
    return privado('Não estou atendendo o seu cargo neste servidor.');
  }
  if (i.commandName === 'transcrever' || i.commandName === 'Transcrever') return comandoTranscrever(i);
  if (i.commandName === 'entrar') {
    if (!canal) return privado('Entre em uma call primeiro.');
    if (canal.type !== ChannelType.GuildVoice) return privado('Só funciono em canais de voz comuns.');
    if (sessao?.canal.id === canal.id) return privado('Já estou nessa call.');
    if (sessao?.canal.members.some((m) => !m.user.bot)) return privado(`Estou em uso em ${sessao.canal}.`);
    if (!canal.permissionsFor(i.guild.members.me).has([PermissionFlagsBits.Connect, PermissionFlagsBits.Speak, PermissionFlagsBits.ViewChannel])) {
      return privado('Não tenho permissão para entrar e falar nessa call.');
    }
    await i.deferReply();
    sessao?.sair();
    const nova = new Sessao(canal);
    try { await nova.pronta(); } catch {
      nova.sair();
      return i.editReply('Não consegui conectar na call.');
    }
    const a = nova.ajustes;
    nova.anotar(`${a.bot.nome} entrou na call`);
    return i.editReply(`Entrei em ${canal}.${a.ouvir ? ` Estou ouvindo a call; ${a.quando === 'sempre' ? 'pode falar comigo' : `diga "${a.bot.nome}" para falar comigo`}. O áudio não é gravado${usandoTranscricaoOnline() ? ', mas quando me chamam pelo nome aquela fala vai para um serviço da internet que a transforma em texto sem guardar' : ''}; o texto do que for dito fica nos logs.` : ''}`);
  }
  // Daqui para baixo: só quem está na call manda.
  if (!sessao) return privado('Não estou em nenhuma call.');
  if (canal?.id !== sessao.canal.id) return privado('Você precisa estar na mesma call que eu.');
  if (i.commandName === 'sair') { sessao.sair(); return i.reply('Saí da call.'); }
  if (i.commandName === 'pular') return sessao.pularMusica() ? i.reply('Pulei.') : privado('Não tem música tocando.');
  if (i.commandName === 'tocar' || i.commandName === 'playlist') {
    await i.deferReply();
    const comando = [`/${i.commandName}`, i.options.getString('musica') ?? i.options.getString('nome')].filter(Boolean).join(' ');
    sessao.anotar(comando, i.member.displayName, 'comando');
    const escrever = (t) => i.editReply({ content: prepararEscrita(t), allowedMentions: { parse: [] } });
    const cancelar = () => escrever('Pedido cancelado.').catch(() => {});
    if (i.commandName === 'playlist') return sessao.pedirPlaylist(i.options.getString('nome') || undefined, escrever, cancelar);
    return sessao.pedirMusica(i.options.getString('musica'), escrever, cancelar);
  }
  sessao.parar();
  return privado('Parei.');
}

client.once(Events.ClientReady, async (c) => {
  await c.application.commands.set(comandos);
  if (c.user.username !== config.nome) {
    await c.user.setUsername(config.nome).catch((e) => console.error('Não consegui mudar o nome no Discord:', e.message));
  }
  console.log(`Pronto! Conectado como ${c.user.tag}`);
});

client.on(Events.InteractionCreate, async (i) => {
  if (!i.inCachedGuild()) return;
  try {
    if (i.isChatInputCommand() || i.isMessageContextMenuCommand()) await executar(i);
    else if (i.customId?.startsWith('remover:')) await tratarConfirmacao(i, anotarEm(i.guildId));
    else if (i.customId?.startsWith('painel:')) {
      await tratarPainel(i);
      const sessao = sessoes.get(i.guildId);
      sessao?.ajustarVolume(); // muda já na música que está tocando
      sessao?.conferirPersonagem();
    }
  } catch (e) {
    console.error(`erro em ${i.commandName ?? i.customId}:`, e);
    // Em vez de "o aplicativo não respondeu", diz que deu erro.
    const aviso = { content: 'Deu um erro aqui. Veja a janela do bot.', flags: MessageFlags.Ephemeral };
    await (i.replied || i.deferred ? i.followUp(aviso) : i.reply(aviso)).catch(() => {});
  }
});

client.on(Events.MessageCreate, (msg) => {
  if (msg.author.bot || !msg.inGuild()) return;
  const sessao = sessoes.get(msg.guildId);
  if (sessao?.canal.id === msg.channelId) sessao.leuChat(msg);
});

client.on(Events.VoiceStateUpdate, (antes, depois) => {
  const sessao = sessoes.get(depois.guild.id);
  if (!sessao) return;
  if (depois.id === client.user.id && depois.channel && depois.channelId !== sessao.canal.id) sessao.canal = depois.channel;
  // Sai sozinho quando não sobra ninguém.
  if (!sessao.canal.members.some((m) => !m.user.bot)) sessao.sair();
});

client.on(Events.Error, (e) => console.error('erro do Discord:', e.message));
const encerrar = async () => {
  for (const s of sessoes.values()) s.sair();
  await Promise.race([registro.encerrar(), new Promise((r) => { setTimeout(r, 2000); })]);
  client.destroy();
  process.exit(0);
};
process.on('SIGINT', encerrar);
process.on('SIGTERM', encerrar);

console.log(`Carregando... IA: ${modelos.map((m) => m.nome).join(', ')}`);
await Promise.all([
  apagarRestos(),
  faltaParaMusica().then((f) => f.length && console.warn(`Para tocar música falta instalar: ${f.join(' e ')}. Veja o LEIA-ME.md.`)),
  carregarVoz(),
  aquecerIA().catch((e) => console.error('A IA não respondeu; o bot vai ligar, mas sem conversar:', e.message)),
]);
try {
  await client.login(process.env.DISCORD_TOKEN);
} catch (e) {
  if (e.code === 'TokenInvalid') console.error('O Discord recusou o token. Pegue o certo na página Bot > Reset Token (não é o Client Secret) e cole em DISCORD_TOKEN no arquivo .env.');
  else if (/disallowed intents/i.test(e.message)) console.error('Ligue o Message Content Intent na página Bot do Discord Developer Portal e tente de novo.');
  else console.error('Não consegui entrar no Discord:', e.message);
  process.exit(1);
}
