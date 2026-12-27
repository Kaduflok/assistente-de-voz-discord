import OpusScript from 'opusscript';
import {
  EndBehaviorType, NoSubscriberBehavior, VoiceConnectionStatus, createAudioPlayer, entersState, joinVoiceChannel,
} from '@discordjs/voice';
import { config, lerAjustes, nomesDe } from './config.js';
import { PARECIDO, Trilha, forca, semelhanca } from './eco.js';
import { SemLimite, escolherTema, outrasBuscas, responder } from './ia.js';
import { Misturador } from './misturador.js';
import { atende, entenderRemocao, pedidoDeRemocao } from './moderacao.js';
import { abrirMusica, buscarMusica, buscarPlaylist, corrigirNome, entenderMusica, nomeDaFaixa, pedidoClaro } from './musica.js';
import { registro } from './registro.js';
import { chamouBot, criarFiltro, pediuParaSair, limparParaFala, prepararEscrita, separarFrases } from './texto.js';
import { gerarAudio, transcrever, usandoVozOnline } from './voz.js';

const TAXA = 16000;
const MIN_AMOSTRAS = TAXA * 0.4;
const MAX_AMOSTRAS = TAXA * 30;
const MAX_COM_MUSICA = TAXA * 12; // o som da caixa pode não ter pausa; um pedido no meio não pode esperar tanto
const MAX_FILA = 5;
const MAX_HISTORICO = 12;
const MAX_MUSICAS = 20; // pedidas uma a uma; as da playlist não contam
const MAX_DITO = 5000; // linhas guardadas para o /transcricao
const MAX_FALHAS = 5; // músicas seguidas que não abrem
const INSISTE_MS = 20_000; // depois disso, não tenta outra versão da mesma música
const CONVERSA_COM_MUSICA_MS = 12_000; // com música tocando, a conversa sem dizer o nome dura só isto
const DEPOIS_DO_ECO_MS = 30_000; // o microfone devolveu a música: por este tempo ela não abaixa por causa dele
const AVISA_MS = 2000; // busca mais longa que isto: avisa que está procurando

export const sessoes = new Map(); // guildId -> Sessao

/** Uma call em andamento: ouve, pensa e fala. */
export class Sessao {
  constructor(canal) {
    this.canal = canal;
    this.guildId = canal.guild.id;
    this.personagem = this.bot.id;
    this.historico = [];
    this.dito = []; // tudo o que foi dito nesta call
    this.vistos = new Map(); // userId -> quando os cargos foram conferidos
    this.ouvindo = new Set();
    this.falando = new Set(); // quem está falando por cima da música
    this.ecos = new Map(); // userId -> até quando o microfone dele não abaixa a música
    this.conversas = new Map(); // userId -> até quando pode falar sem dizer o nome
    this.fila = []; // tarefas de fala, uma por vez
    this.atual = null;
    this.buscas = []; // pedidos de música, um por vez; correm ao lado da conversa, para ele não ficar mudo enquanto procura
    this.buscando = null;
    this.vez = Promise.resolve(); // quem está falando; as falas saem na ordem em que foram pedidas
    this.leituras = new AbortController();
    this.musicas = []; // próximas: { faixas, lista }. `faixas` vai da melhor para a pior; `lista` diz se veio de uma playlist
    this.jaEscolhidas = { temas: [], urls: [] }; // para não repetir as playlists que ele escolhe
    this.musica = null; // a que está tocando
    this.abrindo = null; // controle da que está sendo aberta

    this.player = createAudioPlayer({ behaviors: { noSubscriber: NoSubscriberBehavior.Play, maxMissedFrames: 200 } });
    this.player.on('error', (e) => console.error('erro ao tocar:', e.message));
    this.som = new Misturador(this.player);
    this.conexao = joinVoiceChannel({
      channelId: canal.id,
      guildId: canal.guild.id,
      adapterCreator: canal.guild.voiceAdapterCreator,
      selfDeaf: false,
    });
    this.conexao.on('error', (e) => console.error('erro na call:', e.message));
    this.conexao.on(VoiceConnectionStatus.Disconnected, async () => {
      try {
        // Pode ser só uma troca de canal ou queda rápida.
        await Promise.any([
          entersState(this.conexao, VoiceConnectionStatus.Signalling, 5000),
          entersState(this.conexao, VoiceConnectionStatus.Connecting, 5000),
        ]);
      } catch { this.sair(); }
    });
    this.conexao.subscribe(this.player);
    this.conexao.receiver.speaking.on('start', (id) => this.ouvir(id));
    sessoes.set(this.guildId, this);
  }

  /** Escreve nos logs. Sem `quem`, é um aviso. */
  anotar(texto, quem, como) {
    registro.anotar(this.canal, texto, quem, como);
    if (!quem) return;
    this.dito.push(`[${new Date().toLocaleTimeString('pt-BR')}] ${quem} (${como}): ${texto.replace(/\s+/g, ' ')}`);
    if (this.dito.length > MAX_DITO) this.dito.shift();
  }

  /** Escreve nos logs o que o bot disse. */
  anotarFala(texto, como) { this.anotar(prepararEscrita(texto), this.bot.nome, como); }

  pronta() { return entersState(this.conexao, VoiceConnectionStatus.Ready, 20_000); }

  get ajustes() { return lerAjustes(this.guildId); }

  /** O personagem que está valendo neste servidor. */
  get bot() { return this.ajustes.bot; }

  /** Diz se o texto cita o nome do bot. */
  chamou(texto) { return chamouBot(texto, nomesDe(this.bot)); }

  /** Depois de mexer no painel: se o personagem mudou, esquece a conversa do outro e se apresenta. A música continua. */
  conferirPersonagem() {
    if (this.bot.id === this.personagem) return;
    this.personagem = this.bot.id;
    this.fila.length = 0;
    this.atual?.controle.abort();
    this.leituras.abort();
    this.leituras = new AbortController();
    this.historico = [];
    this.conversas.clear();
    const { nome, artigo } = this.bot;
    this.enfileirar({ userId: null, executar: (sinal) => this.falar(`[animado] Oi, gente! Agora é ${artigo} ${nome} na call.`, sinal) });
  }

  /** O apelido escolhido com /apelido ou, sem ele, o nome no servidor. */
  nomeDe(pessoa) { return this.ajustes.apelidos[pessoa.id] ?? pessoa.displayName; }

  sair() {
    if (sessoes.get(this.guildId) === this) {
      sessoes.delete(this.guildId);
      this.anotar(`${this.bot.nome} saiu da call`);
    }
    this.parar();
    this.som.fechar();
    if (this.conexao.state.status !== VoiceConnectionStatus.Destroyed) this.conexao.destroy();
  }

  /** "Assistente, sai da call": se despede e sai. */
  despedir(avisar) {
    this.parar();
    this.enfileirar({ userId: null, executar: async (sinal) => { try { await avisar('Falou, gente! Tô saindo.', sinal); } finally { this.sair(); } } });
  }

  /** Cala o bot, para a música e esquece o que estava na fila. */
  parar() {
    this.pararMusica();
    this.fila.length = 0;
    this.atual?.controle.abort();
    this.leituras.abort();
    this.leituras = new AbortController();
  }

  // ---------- ouvir a call ----------

  ouvir(userId) {
    if (!this.ajustes.ouvir || this.ouvindo.has(userId)) return;
    const membro = this.canal.guild.members.cache.get(userId);
    if (membro?.user.bot) return;
    this.ouvindo.add(userId);

    // O próprio decodificador Opus já entrega 16 kHz mono, o formato da transcrição.
    const opus = new OpusScript(TAXA, 1);
    const partes = [];
    let total = 0;
    const comMusica = Boolean(this.musica);
    const trilha = new Trilha();
    const fluxo = this.conexao.receiver.subscribe(userId, {
      end: { behavior: EndBehaviorType.AfterSilence, duration: config.silencioMs },
    });
    fluxo.on('data', (pacote) => {
      try {
        const pcm = opus.decode(pacote);
        const f = new Float32Array(pcm.length / 2);
        for (let i = 0; i < f.length; i++) f[i] = pcm.readInt16LE(i * 2) / 32768;
        partes.push(f);
        total += f.length;
        trilha.anotar(forca(f));
        if (partes.length === 3) this.abaixarMusica(userId, true);
        if (total >= (comMusica ? MAX_COM_MUSICA : MAX_AMOSTRAS)) fluxo.destroy();
      } catch { /* pacote perdido ou corrompido */ }
    });
    fluxo.on('error', (e) => console.error('erro ao ouvir:', e.message));
    fluxo.once('close', async () => {
      this.ouvindo.delete(userId);
      this.abaixarMusica(userId, false);
      // Cortado por ser comprido: o Discord só avisa de novo depois de um silêncio, então continua ouvindo por conta própria.
      if (sessoes.get(this.guildId) === this && this.conexao.receiver.speaking.users?.has(userId)) this.ouvir(userId);
      opus.delete();
      if (total < MIN_AMOSTRAS) return;
      const audio = new Float32Array(total);
      let pos = 0;
      for (const p of partes) { audio.set(p, pos); pos += p.length; }
      try {
        const eco = semelhanca(trilha, this.som.tocado) >= PARECIDO;
        const texto = await transcrever(audio, { comMusica, online: !eco, chamados: nomesDe(this.bot) }); // o eco não sai do PC nem gasta créditos
        // O microfone só devolveu o som do bot: não é a pessoa falando.
        if (eco && !this.chamou(texto)) return void this.ecos.set(userId, Date.now() + DEPOIS_DO_ECO_MS);
        if (texto) await this.ouviu(userId, texto);
      } catch (e) { console.error('erro ao transcrever:', e.message); }
    });
  }

  /** Enquanto alguém fala, a música abaixa: entra menos no microfone e o bot entende melhor. */
  abaixarMusica(userId, falando) {
    if (falando && config.abaixarAoOuvir !== false && Date.now() >= (this.ecos.get(userId) ?? 0)) this.falando.add(userId);
    else this.falando.delete(userId);
    this.som.atenuada = this.falando.size > 0;
  }

  /** Se a pessoa ainda pode falar sem dizer o nome. Com música, o prazo é curto e não vale durante uma resposta: pode ser a letra ou alguém cantando. */
  emConversa(userId) {
    const falta = (this.conversas.get(userId) ?? 0) - Date.now();
    if (!this.musica) return falta > 0;
    return !this.atual && falta > Math.max(0, this.ajustes.segundosDeConversa * 1000 - CONVERSA_COM_MUSICA_MS);
  }

  /** A pessoa, com os cargos atuais. O Discord não avisa quando mudam, então confere a cada minuto se houver regra de cargos. */
  async membro(userId) {
    const { members } = this.canal.guild;
    const { cargosAtende, cargosIgnora } = this.ajustes;
    if ((!cargosAtende?.length && !cargosIgnora?.length) || Date.now() - (this.vistos.get(userId) ?? 0) < 60_000) return members.fetch(userId);
    const m = await members.fetch({ user: userId, force: true });
    this.vistos.set(userId, Date.now());
    return m;
  }

  async ouviu(userId, texto) {
    const emConversa = this.emConversa(userId);
    const membro = await this.membro(userId);
    if (membro.user.bot) return;
    this.anotar(texto, membro.displayName, 'voz');
    if (!atende(membro, this.ajustes)) return;
    if (this.ajustes.quando !== 'sempre' && !emConversa && !this.chamou(texto)) return;
    const avisar = (t, sinal) => this.falar(t, sinal);
    if (this.chamou(texto) && this.comandoDeRemocao(texto, userId, [], avisar)) return;
    if (this.chamou(texto) && pediuParaSair(texto, nomesDe(this.bot))) return this.despedir(avisar);
    if (this.comandoDeMusica(texto, userId, this.chamou(texto), avisar)) return;
    this.pedirResposta({ userId, nome: this.nomeDe(membro), texto, saida: 'audio' });
  }

  // ---------- chat da call ----------

  leuChat(msg) {
    const { chat, quando_chat: quando, saida } = this.ajustes;
    const texto = limparParaFala(msg.cleanContent).slice(0, 400);
    if (chat === 'desligado' || !texto) return;
    this.anotar(msg.cleanContent, (msg.member ?? msg.author).displayName, 'chat');
    if (!atende(msg.member, this.ajustes)) return;
    const nome = this.nomeDe(msg.member ?? msg.author);
    const leitura = chat === 'ler' || chat === 'ler_e_responder' ? `${limparParaFala(nome)} disse: ${texto}` : '';
    const responde = chat !== 'ler' && (quando === 'sempre' || msg.mentions.users.has(msg.client.user.id) || this.chamou(msg.content));
    if (!responde && leitura) this.enfileirar({ userId: null, executar: () => this.lerEmVoz(leitura) });
    if (responde) {
      const avisar = async (t, sinal) => {
        if (saida !== 'audio') await msg.reply({ content: prepararEscrita(t), allowedMentions: { parse: [], repliedUser: false } });
        if (saida === 'chat') this.anotarFala(t, 'chat');
        else await this.falar(t, sinal);
      };
      const chamou = msg.mentions.users.has(msg.client.user.id) || this.chamou(msg.content);
      // As pessoas marcadas no texto, menos o bot. Uma resposta a alguém não conta como marcação.
      const ids = [...new Set([...msg.content.matchAll(/<@!?(\d+)>/g)].map((m) => m[1]))].filter((id) => id !== msg.client.user.id);
      if (chamou && this.comandoDeRemocao(msg.cleanContent, msg.author.id, ids, avisar)) return void (leitura && this.lerEmVoz(leitura));
      if (chamou && pediuParaSair(msg.cleanContent, nomesDe(this.bot))) return this.despedir(avisar);
      // Enquanto lê a mensagem em voz alta, já procura a música ou pensa na resposta.
      if (this.comandoDeMusica(msg.cleanContent, msg.author.id, chamou, avisar)) return void (leitura && this.lerEmVoz(leitura));
      this.pedirResposta({ userId: msg.author.id, nome, texto, saida, msg, leitura });
    }
  }

  // ---------- remover pessoas ----------

  /** Se o texto pedir para tirar alguém, atende e devolve true. Quem confere a permissão é o pedidoDeRemocao. */
  comandoDeRemocao(texto, userId, ids, avisar) {
    const c = entenderRemocao(texto);
    if (!c) return false;
    this.cortarResposta(userId);
    this.enfileirar({ userId, executar: (sinal) => pedidoDeRemocao({
      canal: this.canal, pedinteId: userId, ids, ...c, avisar: (t) => avisar(t, sinal), anotar: (t) => this.anotar(t),
    }) });
    return true;
  }

  // ---------- música ----------

  /** Se o texto for um pedido de música, atende e devolve true. */
  comandoDeMusica(texto, userId, chamou, avisar) {
    // "eu pedi sete do sete do Lil Gela" só vale como pedido com um artista conhecido; por isso o nome é corrigido antes.
    const c = entenderMusica(texto) ?? (chamou ? entenderMusica(corrigirNome(texto.replace(/[\s.!?]+$/, ''))) : null);
    if (!c) return false;
    if (c.pedido && !/https?:/.test(c.pedido)) c.pedido = corrigirNome(c.pedido);
    if (c.duvida && !(chamou && this.temMusica)) return false;
    // Com música tocando e sem o nome do bot, um "passa" ou "troca" solto não vale: pode ser conversa entre as pessoas.
    if (!chamou && this.temMusica && !pedidoClaro(texto, c.acao)) return false;
    if (['tocar', 'playlist', 'escolher'].includes(c.acao)) {
      this.cortarResposta(userId);
      if (c.acao === 'tocar') this.pedirMusica(c.pedido, avisar);
      else this.pedirPlaylist(c.pedido, avisar);
      return true;
    }
    // "para", "pula" e "continua" só são da música se houver uma.
    if (!this.temMusica) return false;
    if (c.acao === 'parar') this.pararMusica();
    else if (c.acao === 'pular') this.pularMusica();
    else if (c.acao === 'pausar') this.som.pausar(true);
    else this.som.pausar(false);
    return true;
  }

  get temMusica() { return Boolean(this.musica || this.abrindo || this.musicas.length || this.buscando); }

  /** `cancelar` é chamado se o pedido for descartado antes de terminar. */
  pedirMusica(pedido, avisar, cancelar) {
    this.enfileirarBusca({ cancelar, executar: (sinal) => this.comAviso(this.procurarMusica(pedido, avisar, sinal), sinal) });
  }

  /** Sem `pedido`, o bot escolhe a playlist pelo clima da conversa. */
  pedirPlaylist(pedido, avisar, cancelar) {
    this.enfileirarBusca({ cancelar, executar: (sinal) => this.comAviso(this.procurarPlaylist(pedido, avisar, sinal), sinal) });
  }

  /** Se a busca demorar, avisa em voz alta, para ninguém achar que ele não ouviu. */
  async comAviso(busca, sinal) {
    const relogio = setTimeout(() => {
      if (!sinal.aborted && !this.musica && this.ajustes.saida !== 'chat') this.falar('Peraí, estou procurando.', sinal).catch(() => {});
    }, AVISA_MS);
    try { return await busca; } finally { clearTimeout(relogio); }
  }

  /** Faz a busca; se o SoundCloud falhar, avisa e devolve undefined. */
  async buscar(busca, avisar, sinal) {
    try {
      const r = await busca();
      sinal.throwIfAborted();
      return r;
    } catch (e) {
      if (sinal.aborted) throw e;
      console.error('erro ao procurar música:', e.message.slice(0, 300));
      await avisar('[triste] Poxa, não consegui falar com o SoundCloud agora. Tenta de novo daqui a pouco.', sinal);
    }
  }

  async procurarMusica(pedido, avisar, sinal) {
    const achado = await this.buscar(() => buscarMusica(pedido, sinal), avisar, sinal);
    if (!achado) return;
    const { faixas } = achado;
    if (!faixas.length) return avisar('[triste] Poxa, não achei essa música no SoundCloud.', sinal);
    if (achado.playlist) return this.tocarPlaylist(achado, avisar, sinal);
    if (this.musicas.filter((m) => !m.lista).length >= MAX_MUSICAS) return avisar('A fila de músicas está cheia. Espera acabar alguma.', sinal);
    const temOutra = this.musica || this.abrindo;
    // Pedido de alguém passa na frente do resto da playlist.
    const lugar = this.musicas.findIndex((m) => m.lista);
    this.musicas.splice(lugar < 0 ? this.musicas.length : lugar, 0, { faixas: faixas.slice(0, 3), lista: false });
    if (temOutra) return avisar(`Coloquei na fila: ${nomeDaFaixa(faixas[0])}.`, sinal);
    const faixa = await this.proximaMusica();
    sinal.throwIfAborted();
    return avisar(faixa ? `[animado] Vou tocar ${nomeDaFaixa(faixa)}!` : '[triste] Achei a música, mas o SoundCloud não me deixou tocar.', sinal);
  }

  async procurarPlaylist(pedido, avisar, sinal) {
    const { temas, urls } = this.jaEscolhidas;
    const achada = await this.buscar(async () => {
      const tema = pedido ?? await escolherTema(this.historico, temas, sinal);
      if (!pedido) temas.push(tema);
      return (await buscarPlaylist(tema, sinal, { sortear: !pedido, evitar: urls, outrasBuscas })) ?? { faixas: [] };
    }, avisar, sinal);
    this.jaEscolhidas = { temas: temas.slice(-5), urls: urls.slice(-20) };
    if (!achada) return;
    if (!achada.faixas.length) return avisar('[triste] Poxa, não achei uma playlist assim no SoundCloud.', sinal);
    this.jaEscolhidas.urls.push(achada.url);
    return this.tocarPlaylist(achada, avisar, sinal, !pedido);
  }

  /** Troca a playlist que estiver tocando; se for uma música pedida, espera ela acabar. */
  async tocarPlaylist(playlist, avisar, sinal, escolhida = false) {
    const nome = nomeDaFaixa(playlist);
    this.musicas = [...this.musicas.filter((m) => !m.lista), ...playlist.faixas.map((f) => ({ faixas: [f], lista: true }))];
    if (this.abrindo?.lista) { this.abrindo.abort(); this.abrindo = null; }
    if (this.musica?.lista) this.tirarMusica();
    if (this.musica || this.abrindo) return avisar(`Coloquei a playlist ${nome} na fila.`, sinal);
    const faixa = await this.proximaMusica();
    sinal.throwIfAborted();
    if (!faixa) return avisar('[triste] Achei a playlist, mas o SoundCloud não me deixou tocar.', sinal);
    return avisar(escolhida ? `[animado] Escolhi a playlist ${nome}. Espero que vocês gostem!` : `[animado] Vou tocar a playlist ${nome}!`, sinal);
  }

  /** Abre a próxima música da fila que funcionar. Devolve a faixa ou null. */
  async proximaMusica() {
    if (this.musica || this.abrindo) return null;
    const controle = this.abrindo = new AbortController();
    let falhas = 0;
    try {
      while (this.musicas.length) {
        const { faixas, lista } = this.musicas.shift();
        controle.lista = lista;
        const inicio = Date.now();
        for (const faixa of faixas) {
          if (Date.now() - inicio > INSISTE_MS) break;
          try {
            const musica = await abrirMusica(faixa, controle.signal);
            if (controle.signal.aborted) { musica.fechar(); return null; }
            this.musica = { ...musica, lista };
            this.anotar(`Tocando: ${nomeDaFaixa(faixa) || faixa.url}`);
            this.som.tocarMusica(musica.fluxo, this.ajustes.volumeDaMusica, () => {
              if (this.musica?.fluxo === musica.fluxo) this.pularMusica();
            });
            return faixa;
          } catch (e) {
            if (controle.signal.aborted) return null;
            console.warn(`Não consegui abrir "${faixa.titulo || faixa.url}": ${e.message}`);
          }
        }
        // Se nada abre, o problema é geral: não insiste na playlist inteira.
        if (++falhas >= MAX_FALHAS) this.musicas.length = 0;
      }
      return null;
    } finally { if (this.abrindo === controle) this.abrindo = null; }
  }

  /** Põe a música que está tocando no volume escolhido no painel. */
  ajustarVolume() { this.som.volume = this.ajustes.volumeDaMusica; }

  tirarMusica() {
    this.som.tirarMusica();
    this.musica?.fechar();
    this.musica = null;
  }

  /** Passa para a próxima da fila; se não houver, só para. */
  pularMusica() {
    if (!this.musica) return false;
    this.tirarMusica();
    this.proximaMusica();
    return true;
  }

  pararMusica() {
    this.musicas.length = 0;
    for (const t of this.buscas) t.cancelar?.();
    this.buscas.length = 0;
    this.buscando?.cancelar?.();
    this.buscando?.controle.abort();
    this.abrindo?.abort();
    this.abrindo = null;
    this.tirarMusica();
  }

  // ---------- responder ----------

  /** Se a mesma pessoa fala por cima, a resposta antiga dela é cortada. */
  cortarResposta(userId) {
    if (this.atual?.userId === userId) this.atual.controle.abort();
  }

  pedirResposta(pedido) {
    this.cortarResposta(pedido.userId);
    this.enfileirar({ userId: pedido.userId, executar: (sinal) => this.responderPedido(pedido, sinal) });
  }

  enfileirar(tarefa) {
    if (this.fila.length >= MAX_FILA) this.fila.shift();
    this.fila.push(tarefa);
    if (!this.atual) this.rodarFila();
  }

  enfileirarBusca(tarefa) {
    if (this.buscas.length >= MAX_FILA) this.buscas.shift().cancelar?.();
    this.buscas.push(tarefa);
    if (!this.buscando) this.rodarBuscas();
  }

  async rodarBuscas() {
    let tarefa;
    while ((tarefa = this.buscas.shift())) {
      this.buscando = { cancelar: tarefa.cancelar, controle: new AbortController() };
      const { signal } = this.buscando.controle;
      try { await tarefa.executar(signal); } catch (e) {
        if (!signal.aborted) console.error('erro ao procurar música:', e.message);
      }
    }
    this.buscando = null;
  }

  async rodarFila() {
    let tarefa;
    while ((tarefa = this.fila.shift())) {
      this.atual = { userId: tarefa.userId, controle: new AbortController() };
      const { signal } = this.atual.controle;
      try { await tarefa.executar(signal); } catch (e) {
        if (signal.aborted) continue;
        console.error('erro ao responder:', e.message);
        // Avisa em voz alta, no máximo uma vez a cada 5 minutos.
        if (e instanceof SemLimite && Date.now() > (this.proximoAviso ?? 0)) {
          this.proximoAviso = Date.now() + 5 * 60_000;
          await this.falar('Gente, acabou meu limite de uso por agora. Daqui a pouco eu volto a conversar.', signal).catch(() => {});
        }
      }
    }
    this.atual = null;
  }

  async responderPedido({ userId, nome, texto, saida, msg, leitura }, sinal) {
    if (leitura) this.lerEmVoz(leitura);
    this.historico.push({ role: 'user', content: `${nome}: ${texto}` });
    this.historico = this.historico.slice(-MAX_HISTORICO);

    const emAudio = saida !== 'chat';
    if (saida !== 'audio') msg.channel.sendTyping().catch(() => {});
    let inteiro = '';
    let resto = '';
    let falas = Promise.resolve();
    // Fala cada frase assim que ela fica pronta, sem esperar a resposta toda.
    let espera = '';
    let comecou = false;
    let emocao = '';
    const filtrar = criarFiltro(this.historico);
    const dizer = (bruta) => {
      const frase = filtrar(bruta);
      if (!frase) return;
      inteiro += `${frase} `;
      if (!emAudio) return;
      // A voz online tem limite de pedidos: fala um começo rápido e junta o resto em um pedido só.
      espera = `${espera} ${frase}`.trim();
      if (!usandoVozOnline() || (!comecou && espera.length >= 50)) soltar();
    };
    const soltar = () => {
      if (!espera) return;
      // O segundo pedaço continua com a emoção do primeiro, se não trouxer outra.
      if (!espera.startsWith('[')) espera = `${emocao} ${espera}`.trim();
      emocao = espera.match(/\[(?!risada)[^\]]*\]/gi)?.at(-1) ?? emocao;
      const fala = this.tocar(gerarAudio(espera, sinal, this.bot), sinal);
      espera = '';
      comecou = true;
      falas = Promise.all([falas, fala]);
      falas.catch(() => {});
    };
    try {
      for await (const pedaco of responder(this.historico, sinal, { ...this.ajustes, procurando: Boolean(this.buscando), tocando: this.musica && (nomeDaFaixa(this.musica.faixa) || 'uma música') })) {
        const [frases, novo] = separarFrases(resto + pedaco);
        resto = novo;
        frases.forEach(dizer);
      }
      if (resto.trim()) dizer(resto);
      soltar();
    } finally {
      if (inteiro.trim()) {
        this.historico.push({ role: 'assistant', content: inteiro.trim() });
        this.anotarFala(inteiro, { audio: 'voz', chat: 'chat', ambos: 'voz e chat' }[saida]);
        if (sinal.aborted) this.anotar('A resposta foi interrompida');
      } else this.historico.pop(); // sem resposta: não deixa pergunta solta no histórico
    }
    if (msg && saida !== 'audio' && inteiro.trim() && !sinal.aborted) {
      await msg.reply({ content: prepararEscrita(inteiro).slice(0, 2000), allowedMentions: { parse: [], repliedUser: false } });
    }
    try { await falas; } finally { if (sinal.aborted) this.anotar('A resposta foi interrompida'); }
    if (!sinal.aborted) this.conversas.set(userId, Date.now() + this.ajustes.segundosDeConversa * 1000);
  }

  // ---------- falar ----------

  async falar(texto, sinal) {
    this.anotarFala(texto, 'voz');
    await this.tocar(gerarAudio(texto, sinal, this.bot), sinal);
  }

  /** Lê uma mensagem do chat. Só /parar interrompe; uma mensagem nova da mesma pessoa não corta a leitura. */
  async lerEmVoz(texto) {
    try { await this.falar(texto, this.leituras.signal); } catch (e) { console.error('erro ao ler o chat:', e.message); }
  }

  /** Toca um áudio que ainda pode estar sendo gerado, depois das falas pedidas antes dele. */
  async tocar(audio, sinal) {
    audio.catch(() => {}); // o erro aparece no await, quando chegar a vez
    const antes = this.vez;
    let passar;
    this.vez = new Promise((r) => { passar = r; });
    const cancelou = new Promise((r) => { if (sinal.aborted) r(); else sinal.addEventListener('abort', r, { once: true }); });
    try {
      await Promise.race([antes, cancelou]);
      const pronto = await audio;
      if (!pronto || sinal.aborted) return;
      await this.som.falar(pronto, AbortSignal.any([sinal, AbortSignal.timeout(180_000)]));
    } finally { antes.then(passar); }
  }
}
