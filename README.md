# Assistente de voz para Discord

Bot de Discord que entra na call, ouve as pessoas, lê o chat da call e responde falando ou escrevendo.
O que as pessoas falam é transcrito na própria máquina. Só quando alguém chama o bot pelo nome (ou algo parecido), o áudio daquela fala vai para um serviço da internet que entende melhor (Scribe v3, pelo OpenRouter, só em servidores que não guardam o áudio); se ele falhar, vale a transcrição da máquina. O áudio não é gravado, mas o texto fica guardado nos logs (veja "Logs da call"). A voz do bot vem da Fish, pelo OpenRouter
(só o texto da resposta é enviado); se ela falhar, entra a voz da própria máquina. Com a IA online, o texto do que é dito ao bot
(com o nome de quem falou) vai para o serviço de IA.

## 1. Criar o bot no Discord

1. Abra https://discord.com/developers/applications e clique em **New Application**.
2. Em **Bot**, ligue **Message Content Intent**. Sem isso o bot não liga.
3. Ainda em **Bot**, clique em **Reset Token** e copie o token. Não mostre o token a ninguém.
4. Em **OAuth2 > URL Generator**, marque `bot` e `applications.commands`. Nas permissões, marque
   **View Channels**, **Send Messages**, **Read Message History**, **Connect** e **Speak**.
   Para ele poder tirar pessoas, marque também **Move Members** (da call) e **Kick Members** (do servidor).
   Para o nome mudar quando você troca de personagem, marque **Change Nickname**.
5. Abra o link gerado e adicione o bot ao seu servidor.

## 2. Criar a chave da IA

Entre em https://console.groq.com/keys, crie uma conta e uma chave, e guarde para o próximo passo.
Para usar também o OpenRouter, crie uma chave em https://openrouter.ai/keys e cole em `OPENROUTER_KEY`. Ele passa a ser
usado primeiro (`modelosOpenRouter` no `config.json`) e o Groq fica de reserva.
No Groq, o modelo principal é o Qwen 3.8 27B, que é aberto. Veja os limites da sua conta em https://console.groq.com/settings/limits.

## 3. Ligar no PC

Precisa do [Node.js](https://nodejs.org) 22.12 ou mais novo e do [Git para Windows](https://git-scm.com) (o `bzip2` dele descompacta os modelos).

1. Dê dois cliques em `iniciar.bat`. Na primeira vez ele abre o arquivo `.env`: cole o token depois de `DISCORD_TOKEN=` e a chave depois de `LLM_KEY=`, salve e feche.
2. Abra `iniciar.bat` de novo e espere aparecer **Pronto!**. Na primeira vez ele baixa os modelos de voz, o que demora.
3. No Discord, entre em uma call e use `/entrar`.

## Comandos

| Comando | O que faz |
|---|---|
| `/entrar` | Entra na sua call |
| `/sair` | Sai da call |
| `/parar` | Para de falar e de tocar música na hora |
| `/tocar` | Toca uma música do SoundCloud (nome ou link) |
| `/playlist` | Toca uma playlist pelo nome ou estilo; sem nada, o Assistente escolhe |
| `/pular` | Pula a música que está tocando |
| `/config` | Abre o painel de ajustes (só administradores) |
| `/logs` | Escolhe o canal do Discord que recebe os logs da call (só administradores) |
| `/cargos` | Escolhe a quais cargos ele responde ou não (só administradores) |
| `/remover` | Tira alguém da call ou do servidor (só administradores) |
| `/transcrever` | Transforma um áudio ou vídeo em texto |
| `/transcricao` | Manda um arquivo com tudo o que foi dito na call (só quem gerencia o servidor) |
| `/apelido` | Escolhe como o bot chama você; administradores mudam o dos outros |

## Música do SoundCloud

Na call (ou no chat dela), diga o nome do bot e o pedido:

- "Assistente, toca Evidências do Chitãozinho e Xororó"
- "Assistente, coloca a música Oceano do Djavan"
- "Assistente, toca a playlist Sertanejo 2026" ou "Assistente, coloca uma playlist de pagode"
- "Assistente, escolhe uma playlist": ele escolhe pelo clima da conversa, sem repetir as que já tocou
- "Assistente, pula essa", "Assistente, pausa a música", "Assistente, continua" e "Assistente, para a música"
- "Assistente, sai da call"

Se já houver música tocando, a nova entra na fila. Quando o Assistente fala, a música continua, mais baixa que a voz
dele, e depois volta ao volume normal. De cada playlist entram até 50 músicas. Uma playlist nova entra no lugar da antiga, e uma
música pedida passa na frente do resto da playlist. Com música tocando, diga o nome dele ("Assistente, pula") ou fale da música ("pula essa música"); um "passa" solto na conversa não vale. Entre uma música e outra há uns 4 segundos de silêncio. Se a voz estiver em "não ouvir a call", use `/tocar`.
Não precisa de conta nem de chave, mas o PC precisa do `yt-dlp` e do `ffmpeg` (no Docker já vêm juntos):

    winget install yt-dlp.yt-dlp Gyan.FFmpeg

Se um dia as músicas pararem de abrir, atualize o `yt-dlp`. Faixas pagas do SoundCloud não tocam; ele tenta outra versão.
O volume da música muda no `/config`, no botão **Tempo e volume**, e vale até para a que já está tocando.
O volume inicial dos servidores fica em `volumeDaMusica`, no `config.json` (0.4 = 40%).

Nenhuma música fica salva: os pedaços baixados são apagados assim que o download termina, e o resto sai da memória quando ela acaba.

## Tirar pessoas da call ou do servidor

Só administradores. Use `/remover` ou peça na call (por voz ou no chat dela), sempre com o nome do bot:

- "Assistente, tira o João da call"
- "Assistente, expulsa o João do servidor"

Do servidor, ele sempre pede confirmação em um botão, que só quem pediu pode apertar, por 1 minuto. Da call, só confirma se o nome
não for exato. No chat, marcar a pessoa (@) evita engano. Ele não remove o dono, ele mesmo, nem quem tem cargo igual ou maior que o de quem pediu.

O bot precisa das permissões **Mover membros** e **Expulsar membros**, e o cargo dele tem de ficar acima do cargo da pessoa
(Configurações do servidor > Cargos).

## Cargos que ele atende

Em `/cargos` há duas listas: os cargos a que ele responde (vazia = todos) e os que ele ignora. Se a pessoa tiver os dois, ele ignora.
Vale para voz, chat, música e comandos, menos `/config`, `/logs`, `/cargos`, `/apelido`, `/remover` e `/transcricao`; quem gerencia o servidor pode usar
os comandos sempre. O que a pessoa diz continua nos logs. Uma troca de cargo pode levar até 1 minuto para valer na voz.

## Transcrição

- **Mensagem de voz, áudio ou vídeo:** clique com o botão direito na mensagem, **Apps > Transcrever**, ou use `/transcrever` com o arquivo.
  Até 50 MB e 10 minutos. É feita no próprio PC (precisa do `ffmpeg`), e só você vê o resultado.
- **A call inteira:** `/transcricao` manda um arquivo com o que foi dito desde que o bot entrou. Peça antes de ele sair; depois, só nos logs.

## Logs da call

O bot anota, com a hora e o nome da pessoa, tudo o que é falado na call, o chat dela, o que ele responde e as músicas que tocam.

- **No computador:** um arquivo por dia e por servidor em `dados/logs`. Também aparece na janela do bot.
- **No Discord:** use `/logs` dentro do canal que vai receber (ou escolha outro em `canal`). Ele manda uma mensagem ali para confirmar.
  Quem vê o canal lê tudo, então prefira um privado. Para parar, use `/logs` com `desligar`.

Se a voz estiver em "não ouvir a call" ou o chat em "ignorar", essa parte não é anotada. A transcrição pode ter erros.
Os arquivos não são apagados sozinhos. Avise quem entra na call; o bot também avisa quando usa `/entrar`.

## Painel

No painel do `/config` dá para mudar, e vale na hora, só naquele servidor:

- **Voz**: responder sempre, só quando dizem o nome dele, ou não ouvir a call.
- **Chat**: responder a tudo, só quando escrevem o nome dele, só ler, ler e responder, ou ignorar.
- **Como responde ao chat**: falando, escrevendo, ou os dois.
- **Tamanho das respostas**: de bem curtas a bem longas.
- **Trocar para a Luna / para o Assistente**: são dois personagens, cada um com voz, nome e personalidade. Quem está na call ouve a apresentação e a música continua.
  O nome muda só neste servidor e precisa da permissão **Alterar apelido**; a foto é a mesma para os dois.
  A Luna também atende por "Assistente"; o Assistente não atende por "Luna", que pode ser alguém da call.
- **Personalidades**: um campo para cada personagem. Cada servidor tem as suas; vazio volta à padrão.
- **Outros botões**: como chama as pessoas em geral, tempo de conversa sem repetir o nome e volume da música, e voltar ao padrão
  (o personagem escolhido e os apelidos ficam).

Os ajustes ficam em `dados/servidores.json` e valem no lugar do `config.json`.

## Ajustes em `config.json`

Se ele entender errado o nome de um artista ou estilo dito por voz, escreva o nome certo em `nomesDificeis` e reinicie o bot.

A transcrição online usa os créditos do OpenRouter, só nas falas em que chamam o bot pelo nome: cerca de US$ 0,25 por hora dessas falas. Para transcrever só no PC, apague a linha `transcricaoOnline`.

Enquanto alguém fala, a música abaixa para o bot entender melhor. Para ela não abaixar, acrescente `"abaixarAoOuvir": false`.

`nome` (com `apelidos`), `modelo`, `modelosReserva` (usados quando o limite do principal acaba), `personalidade`, `maxPalavras`, `vozOnline` (voz com emoção; apague esse bloco para usar só a voz do PC), `voz` (voz do PC: 0 a 4 femininas, 5 a 9 masculinas; amostras com
`node scripts/amostras.mjs`), `velocidadeDaVoz`, `qualidadeDaVoz` (mais alto = melhor e mais lento),
`bordoesProibidos` (palavras que ele não usa para começar frases),
`segundosDeConversa` (tempo em que dá para continuar sem repetir o nome) e `silencioMs` (pausa que indica o fim da fala).
Em `personagens` ficam os dados da Luna: nome, `artigo` ("a" ou "o"), apelidos, personalidade, `amostra` da voz (com o `textoDaAmostra`) e a `voz` do PC. Dá para mudar o nome dela ou apagar o bloco.
O nome também muda no Discord quando o bot liga. Se mudar o nome, mude também na `personalidade`. Reinicie o bot depois de editar.

Para usar a IA no próprio PC, instale e deixe aberto o Ollama (https://ollama.com), rode `ollama pull qwen3.5:2b`, ponha `LLM_URL=http://127.0.0.1:11434/v1` no `.env` e `qwen3.5:2b` em `modelo`.

### Trocar a voz

Sem amostra, a voz online imita a voz do PC escolhida em `voz`. Para imitar outra, ponha um áudio curto em `vozes/` (essa pasta não vai para o git),
o caminho dele em `vozOnline.amostra` e o que é dito nele em `vozOnline.textoDaAmostra` (ou em `amostra` e `textoDaAmostra` do personagem). Use só a sua voz ou a de quem autorizou.

## Levar para uma VPS (Linux com Docker)

Baixe o projeto na VPS, crie o `.env` com o token e rode:

    docker compose up -d --build

Para rodar a IA na própria VPS, ponha `LLM_URL=http://ollama:11434/v1` no `.env`, `qwen3.5:2b` em `modelo` e rode:

    docker compose --profile local up -d --build
    docker compose exec ollama ollama pull qwen3.5:2b
    docker compose restart bot

Com placa NVIDIA (precisa do NVIDIA Container Toolkit), troque o primeiro comando por:

    docker compose --profile local -f docker-compose.yml -f docker-compose.gpu.yml up -d --build

Não deixe o bot ligado no PC e na VPS ao mesmo tempo com o mesmo token.

## Testes

`npm run teste` roda tudo, menos o Discord. Precisa do `ffmpeg`, do `yt-dlp`, dos modelos baixados (`npm run baixar`) e das chaves no `.env`; gasta alguns pedidos da IA.

## Avisos

- Avise as pessoas da call: o que elas dizem vira texto e fica nos logs. Siga a lei de privacidade do seu país.
- As músicas usam o `yt-dlp`, não a API oficial do SoundCloud. Respeite os termos do site e os direitos dos artistas.
- Nunca publique o seu `.env`: quem tem o token controla o bot.

## Licença

Código sob a licença [MIT](LICENSE). Os modelos de voz são baixados à parte e têm licenças próprias:
[Parakeet](https://huggingface.co/nvidia/parakeet-tdt-0.6b-v3), [Supertonic](https://huggingface.co/Supertone/supertonic-3) e [Silero VAD](https://github.com/snakers4/silero-vad).
