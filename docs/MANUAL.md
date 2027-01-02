# Manual de configuração do Dark Studio

Passo a passo para colocar a aplicação no ar do zero, na ordem em que foi feito no canal **Brasil Enigmático** (dezembro de 2026). Os problemas encontrados estão no fim de cada etapa e na seção [Problemas conhecidos](#problemas-conhecidos).

> Regra de ouro: chaves e senhas vão só na Vercel, nos Secrets do GitHub e no seu `.env` local. Nunca em chat, print ou commit.

## Visão geral

| Peça | Onde fica | Para quê |
|---|---|---|
| Painel | Vercel | Login, aprovar pautas, roteiros e vídeos, conectar o YouTube, editar templates |
| Worker | GitHub Actions (grátis) ou seu PC | Escreve roteiros, gera voz e imagens, monta o vídeo e envia ao YouTube |
| Banco | Supabase | Canais, pautas, vídeos, fila de tarefas, custos e capas |
| Configuração inicial | GitHub Actions, workflow **configurar** | Cria as tabelas, o login de admin e o canal, sem terminal |

## Variáveis e onde cadastrar

| Variável | Onde achar | Vercel | GitHub Secrets |
|---|---|---|---|
| `NEXT_PUBLIC_SUPABASE_URL` | Supabase → Project Settings → API Keys (endereço `https://xxxx.supabase.co`) | sim | sim |
| `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` | Supabase → API Keys (começa com `sb_publishable_`) | sim | não |
| `SUPABASE_SECRET_KEY` | Supabase → API Keys (começa com `sb_secret_`; acesso total, nunca divulgar) | sim | sim |
| `SUPABASE_DB_PASSWORD` | Senha do banco definida ao criar o projeto (Project Settings → Database → Reset password, se esqueceu) | não | sim |
| `APP_URL` | Endereço do app na Vercel, ex.: `https://app-dark-channel.vercel.app` | sim | sim |
| `GOOGLE_CLIENT_ID` e `GOOGLE_CLIENT_SECRET` | Google Cloud → Credenciais → cliente OAuth | sim | sim |
| `ANTHROPIC_API_KEY` | console.anthropic.com → API Keys | não | sim |
| `ELEVENLABS_API_KEY` | elevenlabs.io → Developers → API Keys | não | sim |
| `CLOUDFLARE_ACCOUNT_ID` e `CLOUDFLARE_API_TOKEN` | dash.cloudflare.com (veja a etapa 7) | não | sim |
| `TELEGRAM_BOT_TOKEN`, `TELEGRAM_CHAT_ID`, `TELEGRAM_WEBHOOK_SECRET` | @BotFather (veja a etapa 8) | sim | token e chat id |

- **Vercel:** projeto → Settings → Environment Variables. Depois de mudar qualquer variável, faça um novo deploy (Deployments → ... → Redeploy).
- **GitHub:** repositório → Settings → Secrets and variables → Actions → aba **Secrets** → New repository secret. Não use "Environments" nem "Codespaces".

## 1. Supabase

1. Crie um projeto em [supabase.com/dashboard](https://supabase.com/dashboard) e guarde a senha do banco.
2. Copie a URL e as duas chaves (Project Settings → API Keys) para a Vercel e para o GitHub, conforme a tabela acima.
3. Cadastre `SUPABASE_DB_PASSWORD` nos Secrets do GitHub com a senha do banco. O workflow descobre sozinho o endereço do banco (testa o "pooler" de cada região).
4. No GitHub, aba **Actions** → workflow **configurar** → **Run workflow**. Informe seu e-mail, seu nome e, se quiser, o nome do canal e o arquivo do template (padrão `templates/brasil-enigmatico.yaml`).
5. Abra a execução concluída e role até **Configuração do Dark Studio**: lá está a senha provisória do seu login. Entre no painel, troque a senha em **Conta** e apague a execução (menu "..." → Delete workflow run).

O workflow pode rodar de novo sempre que houver migração nova: ele não apaga nada e não troca a senha de um login que já existe. Com a opção **atualizar_template** marcada, ele substitui o template de um canal existente pelo arquivo do repositório.

Problemas encontrados:
- O botão **Connect** do Supabase abre na aba "Framework", que só mostra URL e chave pública. A string de conexão do banco fica na aba **Direct** → **Session pooler**. Com `SUPABASE_DB_PASSWORD` cadastrado, ela não é mais necessária.
- A senha do banco salva com outro nome não é encontrada. Nomes aceitos: `SUPABASE_DB_PASSWORD` (recomendado), `SUPABASE_DB_URL` (URI completa), `DATABASE_PASSWORD`, `SUPABASE_PASSWORD`, `DB_PASSWORD`, `POSTGRES_PASSWORD` ou `SENHA_BANCO`.

## 2. Vercel

1. Importe o repositório `app-dark-channel` (Add New → Project), como no projeto thiago-motors.
2. Cadastre as variáveis marcadas para a Vercel na tabela, incluindo `APP_URL` com o endereço que a Vercel deu ao projeto.
3. Faça o deploy e entre em `APP_URL/entrar`.

O plano Hobby da Vercel é para uso pessoal e não comercial. Quando a ferramenta for vendida, mude para o Pro.

## 3. Canal no YouTube

1. Em [youtube.com/account](https://www.youtube.com/account) → **Criar um novo canal**, use um nome personalizado (ex.: Brasil Enigmático). Isso cria uma conta de marca, separada do seu perfil pessoal.
2. Defina o identificador (ex.: `@BrasilEnigmatico`) em YouTube Studio → Personalização → Informações básicas.
3. Verifique o canal por telefone em [youtube.com/verify](https://www.youtube.com/verify). Sem isso, o app envia o vídeo, mas a capa personalizada não sobe.

## 4. Google Cloud (YouTube Data API)

1. Em [console.cloud.google.com](https://console.cloud.google.com), crie um projeto.
2. APIs e serviços → Biblioteca → **YouTube Data API v3** → Ativar.
3. **Google Auth Platform** (tela de permissão OAuth): tipo **Externo**, nome do app, e-mail de suporte e e-mail de contato.
4. Em **Público-alvo** (Audience) → **Usuários de teste** → adicione o e-mail da conta Google dona do canal.
5. Credenciais → **Criar credenciais** → **ID do cliente OAuth** → tipo **Aplicativo da Web**. Em "URIs de redirecionamento autorizados", coloque `APP_URL/api/youtube/retorno` (ex.: `https://app-dark-channel.vercel.app/api/youtube/retorno`). Para testar no PC, adicione também `http://localhost:3000/api/youtube/retorno`.
6. Copie o ID do cliente e a chave secreta para `GOOGLE_CLIENT_ID` e `GOOGLE_CLIENT_SECRET`, na **Vercel e nos Secrets do GitHub**: o worker também usa os dois para renovar o acesso. Faça um novo deploy.

A cota padrão permite 100 uploads por dia por projeto, sem auditoria.

Problemas encontrados:
- **Erro 403 `access_denied`** ao conectar: o e-mail não estava na lista de usuários de teste. Resolvido no passo 4.
- **Botão "Publicar app" bloqueado:** enquanto o app fica em modo de teste, o Google **expira a conexão a cada 7 dias**. Quando isso acontecer, a produção falha com erro de OAuth (`invalid_grant`) e você recebe o aviso. Para resolver, entre em Painel → Canais → **Reconectar YouTube**. Para acabar com a expiração, o app precisa sair do modo de teste. Isso exige preencher na Google Auth Platform → Branding a página inicial, a política de privacidade e os domínios autorizados (o domínio da Vercel). Para escopos do YouTube, o Google também pode pedir uma verificação.

## 5. Conectar o YouTube no app

Painel → **Canais** → **Conectar YouTube** → escolha a conta do canal (a conta de marca, não o perfil pessoal) → permita. O painel mostra "YouTube: <nome do canal>".

## 6. Contas de IA (roteiro e voz)

- **Anthropic (roteiros):** em [console.anthropic.com](https://console.anthropic.com), crie a conta, adicione créditos (US$ 5 bastam para começar) e crie uma API Key → Secret `ANTHROPIC_API_KEY` no GitHub. Custo aproximado: US$ 0,30 por vídeo.
- **ElevenLabs (voz):** em [elevenlabs.io](https://elevenlabs.io), crie a conta e desenhe as vozes em Voices → Voice Design. Copie o **Voice ID** de cada uma (o ID não é senha). Crie uma API Key (em Developers → API Keys) com a permissão **Text to Speech: Access** ligada (e, se quiser, Voices: Read) → Secret `ELEVENLABS_API_KEY` no GitHub. Sem essa permissão o ElevenLabs responde "missing_permissions". Custo aproximado: US$ 0,70 por vídeo de 10 minutos.

### Vozes do canal e escolha por vídeo

No template, `voz.vozes` lista as vozes que podem ser escolhidas, e `voz.voz_id` é a padrão. No Brasil Enigmático:

| Nome | Perfil | Voice ID |
|---|---|---|
| historiador (padrão) | Senhor idoso contando histórias, grave e pausado | `Rb2QmD6TaBpWAtESWEXx` |
| contadora | Vovó contando histórias, lenta e rouca | `0Ffa3qkn8fIEeVb3kCgM` |
| investigador | Firme e intenso, ritmo mais rápido | `FmkJi5mZLsgRxcVBJjWe` |

Ao aprovar um roteiro no painel, escolha a voz no seletor ao lado de **Aprovar e produzir**. Pelo Telegram, vale a voz padrão. Para trocar ou acrescentar vozes, edite `voz.vozes` em Painel → Canais → Editar template, ou edite o arquivo YAML e rode o workflow **configurar** com "Substituir o template" marcado.

## 7. Cloudflare (imagens, grátis)

1. Em [dash.cloudflare.com](https://dash.cloudflare.com), crie a conta. O **Account ID** aparece em Workers AI ou na barra lateral da conta → Secret `CLOUDFLARE_ACCOUNT_ID`.
2. Perfil → API Tokens → **Create Token** → modelo "Workers AI" (permissão Workers AI: Read e Edit) → Secret `CLOUDFLARE_API_TOKEN`.

A franquia grátis tem 10 mil neurons por dia, o que dá umas 170 imagens (cerca de 4 vídeos por dia).

## 8. Telegram (aprovar pelo celular)

1. No Telegram, fale com [@BotFather](https://t.me/BotFather) → `/newbot` → escolha nome e usuário (terminado em `bot`) → copie o token.
2. Abra o seu bot e mande qualquer mensagem (ex.: `/start`).
3. Pegue o seu chat id: abra no navegador `https://api.telegram.org/bot<TOKEN>/getUpdates` (troque `<TOKEN>` pelo token) e copie o número em `"chat":{"id": 123456789`. Se vier vazio, mande outra mensagem ao bot e recarregue.
4. Invente um texto longo e aleatório (30+ caracteres, só letras e números) para o segredo do webhook.
5. Cadastre **na Vercel e nos Secrets do GitHub**: `TELEGRAM_BOT_TOKEN`, `TELEGRAM_CHAT_ID` e `TELEGRAM_WEBHOOK_SECRET`. No GitHub, confira também se existe o secret `APP_URL`. Faça um novo deploy na Vercel.
6. GitHub → Actions → workflow **telegram** → **Run workflow**. Ele liga os botões do bot ao painel.

## 9. Worker

O workflow **worker** roda sozinho a cada 2 horas no GitHub Actions: esvazia a fila e sai. Para rodar na hora, use Actions → worker → **Run workflow**. Ele usa os Secrets da tabela acima. No plano grátis, um repositório privado tem 2.000 minutos por mês.

Para rodar no seu PC: Node 22+, FFmpeg, `npm install`, `.env` preenchido e `npm run worker`.

Para conferir se todas as chaves estão certas, rode Actions → **verificar**: o resumo mostra o que falta, sem exibir nenhum valor.

## Worker na hora (opcional)

Sem isto, o worker roda a cada 2 horas. Com isto, cada clique no painel ou no Telegram acorda o worker na hora.

1. GitHub → foto → **Settings** → **Developer settings** → **Personal access tokens** → **Fine-grained tokens** → **Generate new token**.
2. Repository access: **Only select repositories** → `app-dark-channel`. Permissions → Repository → **Actions: Read and write**. Validade: 1 ano.
3. Na Vercel → Settings → Environment Variables: `GITHUB_WORKER_TOKEN` (o token) e `GITHUB_REPO` = `jeanptoledo/app-dark-channel`. Faça um novo deploy.

## Clipes animados (Higgsfield, opcional)

Anima 3 cenas-chave por vídeo (o gancho e o clímax) com vídeo de IA; o resto segue com imagens paradas.

1. Em [cloud.higgsfield.ai](https://cloud.higgsfield.ai), adicione créditos e crie uma **API key**. Ela tem duas partes: o ID da chave e o segredo.
2. No GitHub → Settings → Secrets and variables → Actions → New repository secret: `HIGGSFIELD_API_KEY` (o ID da chave) e `HIGGSFIELD_API_SECRET` (o segredo). Se a chave vier num texto só, no formato `id:segredo`, coloque tudo em `HIGGSFIELD_API_KEY`.
3. Rode Actions → **verificar** para conferir.
4. No painel, ao aprovar um roteiro, a caixa **Clipes animados** liga ou desliga os clipes daquele vídeo. Quantidade, modelo e duração ficam no template (`visual.clipes`).
- O custo de cada clipe aparece na aba Consumo como estimativa (`usd_por_clipe`); o valor real fica no painel do Higgsfield.

## Trilha sonora

Cada vídeo leva uma música de fundo baixa que **abaixa sozinha quando a voz fala** (ducking) e entra e sai com fade.

- **Recomendado (grátis e seguro para monetizar):** no YouTube Studio → **Biblioteca de áudio**, filtre por gênero *Cinematográfico* ou *Ambiente*, humor *Sombrio* ou *Dramático* e **Atribuição não obrigatória**. Baixe de 5 a 10 faixas e envie para a pasta `musicas/brasil-enigmatico/` do repositório (GitHub → pasta → Add file → Upload files). O worker sorteia uma por vídeo.
- **Sem músicas na pasta:** o app gera uma trilha de mistério com FFmpeg (acordes lentos e arpejo suave, grátis, sem direitos autorais). A primeira versão era só de graves e ficava inaudível em celular e notebook; corrigido em 20/12.
- **Níveis:** voz em -16 LUFS; música por volta de -26 LUFS nas pausas e 5 dB mais baixa sob a fala. `npm run teste:trilha` monta um vídeo de teste e falha se a música estiver baixa demais.
- **Volume:** `visual.volume_musica` no template (padrão 0,18). Para desligar, apague `musica` e coloque `musica_sintetica: false`.
- **ElevenLabs Music** (opcional): US$ 0,15 por minuto, só com uso comercial a partir do plano Starter; confira os termos do seu plano antes de usar.

## Miniaturas e imagens

- Cada vídeo gera 3 miniaturas. Na página do vídeo, cada uma tem **Usar no YouTube** (troca a capa do vídeo na hora) e **Baixar**.
- Imagens reais (Wikimedia Commons): antes de aceitar uma foto, o Claude Haiku lê título, descrição, categorias e data e só aceita se ela mostra o assunto da cena. Fotos sem relação (animais, flores, paisagens genéricas) são recusadas e a cena é desenhada pela IA. Custo: frações de centavo por cena.

## Abertura

Cada vídeo abre com 3 segundos só de música e vinheta; o narrador fala o título (que aparece na tela) e então começa o gancho. Ajuste em `formato.abertura_segundos` ou desligue com `formato.abertura_com_titulo: false` no template.

## Relatório de um vídeo

GitHub → Actions → **relatorio** → Run workflow, com o início do id do vídeo (aparece no endereço da página do vídeo). Mostra o custo por API, em que minuto entram os clipes animados e o começo do roteiro.

## Comitê editorial do roteiro

Depois que o roteiro é escrito, um comitê de quatro especialistas (historiador, roteirista de retenção, editor de narração e
diretor de arte) dá nota de 0 a 10 e pede melhorias concretas, cena por cena. O roteiro é reescrito com esses pedidos e
avaliado de novo, até atingir a nota mínima (padrão 8,5) ou o máximo de ciclos (padrão 2). Fica a melhor versão: primeiro a
sem erro grave de fatos, depois a de maior nota. No fim, o diretor de arte escolhe a imagem de cada cena: a busca no acervo
(Wikimedia Commons) e a descrição para a IA, caso o acervo não tenha nada.

- Onde ver: página do vídeo, cartão "Comitê editorial" (notas de cada versão e pedidos de cada membro). Em cada cena aparece
  a imagem real recomendada.
- Onde configurar: Canais, seção "Comitê editorial do roteiro" (ligar/desligar, ciclos, nota para aprovar, diretor de arte).
- Custo: cerca de US$ 0,15 por ciclo (Sonnet) e uns US$ 0,05 do diretor de arte. O roteiro leva de 5 a 15 minutos.

## O que aprendemos com os números (lições de audiência)

Canais → **O que aprendemos com os números** guarda três listas, uma lição por linha: pauta, plano do vídeo e título/capa. Elas
entram nos pedidos ao comitê como pistas com peso, nunca como regra, e abaixo dos fatos. Na pauta, somam ou tiram no máximo
1,5 ponto da nota de views. Não mudam a nota do roteiro, para não causar reescritas a mais. Lista vazia = nada muda.

- As primeiras vieram do estudo dos concorrentes (25/12/2026). Para corrigir a rota, edite a linha e salve: vale para as próximas
  pautas e roteiros. Vídeos prontos e remontagens mantêm título, descrição e tags.
- `relatorio` → `licoes:ver`, `licoes:aplicar` (copia as do YAML, trocando as do canal) e `licoes:comparar:NOME` (comitê de
  pautas sem e com as lições, com um plano de exemplo; não grava pauta nem roteiro).

## Abertura, final e animações do Opus (desde 25/12/2026)

- Roteiros novos: a introdução é uma frase de até 15 palavras (a lista de capítulos aparece só escrita, por pelo menos
  1 s + 1,1 s por capítulo); o primeiro capítulo abre pelo conflito; o último dá primeiro a resposta mais provável; a última cena
  convida para um vídeo do canal ligado ao assunto, que já estará no ar. O comitê cobra isso.
- O Opus desenha 6 animações por vídeo (`visual.animacoes_sob_medida`; `relatorio` → `licoes:animacoes:6`). Gancho e último
  capítulo vêm primeiro: se o plano não tem animação ali, `completarAnimacoes` reserva duas ilustrações ("Abertura" e "Revelação").
  Se o desenho falhar, fica a imagem da cena. Correção pontual (`reproduzir:ID:cenas`) não muda o plano.

## Trilha e final do vídeo

- **Em uso no Brasil Enigmático: `visual.trilha: antiga`**, a de acordes lentos dos primeiros vídeos, igual em todos (pedido do dono
  em 25/12/2026: piano e viola distraíam da história). Trocar no canal: `relatorio` → `licoes:trilha:antiga` (ou `auto`, ou um clima).
  Num vídeo pronto, trocar só o som: `reproduzir:ID:cenas:shorts` (o `:shorts` troca também o dos Shorts, sem desenhar de novo).
- O resto desta lista vale quando `visual.trilha` é `auto` ou um clima.
- Seis trilhas próprias (`src/lib/core/climas.ts`: piano, caixinha, flauta e tambor, cordas, viola, harpa e mar), tocadas por
  instrumentos simulados em código, sem direitos autorais. O Haiku marca a emoção de cada cena (calmo, suspense, ação, drama,
  revelação) e a música muda de andamento, acordes e intensidade junto, com um sopro crescente antes de ação e revelação. As
  emoções ficam em `metadados.emocoes` e valem enquanto a narração for a mesma. Trecho de menos de 6 s se junta ao anterior.
- O worker escolhe um clima diferente dos vídeos que estreiam até 3 dias antes ou depois, e o guarda em `metadados.trilha`.
  Para fixar um clima no canal: `visual.trilha` no template (`antiga` por padrão). Ouvir: `npx tsx scripts/testar-climas.ts pasta`.
- Depois da última fala, 5 s de música com a imagem escurecendo (`visual.final_segundos`; 0 desliga). Shorts não têm esse final.
- Vídeo já aprovado que precise ser remontado no envio usa a trilha e o final com que foi aprovado.

## Prévia antes do YouTube

O vídeo pronto não sobe mais direto ao YouTube. O worker gera uma prévia leve (360p ou 480p, até 45 MB) e guarda no
Supabase Storage (bucket "previas", privado). Na página do vídeo aparece o player. Ao tocar em "Publicar na agenda", o worker
envia o arquivo completo ao YouTube, põe na playlist, define a capa escolhida, agenda e apaga a prévia. Assim só sobem
vídeos aprovados, o que poupa o limite diário de envios do canal. Se o YouTube recusar por limite diário, o app tenta de
novo a cada 6 horas sozinho. Para baixar o arquivo completo, há o workflow "baixar-video" (fica 1 dia; repo público).

#### Proteção por membro (desde 22/12)

Cada reescrita parte sempre da melhor versão até ali, nunca de uma que piorou. Uma versão nova só vira a melhor se
subir a nota geral sem nenhum membro cair mais de 0,5 (a variação natural das notas). Se cair, ela é descartada
(aparece "descartada" no cartão do comitê com o motivo) e a próxima reescrita recebe o que aquele membro elogiava
como regra de "não mexer". Chegar à meta sem erro grave sempre vale.

## Por que um roteiro não chega à meta (e o que o app faz)

Análise de 21/12 em 6 roteiros: as notas paravam em 7 a 7,6 por quatro motivos repetidos. O app agora trata cada um:
1. Pouco material (só um artigo da Wikipedia) obrigava a "encher linguiça". A pesquisa agora usa artigos maiores, também a
   Wikipedia em inglês, e o comitê pode pedir mais pesquisa ("pesquisar_mais") antes de reescrever. O roteiro pode ficar
   até 40% mais curto se o material não sustentar a duração.
2. Cada reescrita refazia o roteiro inteiro e criava erros novos (notas subiam e desciam). Agora a revisão é cirúrgica: só
   as cenas citadas mudam.
3. O comitê tirava nota pela introdução com capítulos (formato fixo do canal) e pelos rascunhos de imagem (que o diretor
   de arte refaz depois). Agora isso não pesa.
4. Pautas: o comitê de pautas mede o material de pesquisa de cada pauta (artigos e caracteres) e dá nota de "material";
   pauta com material fraco (abaixo de 5) é descartada. A nota da pauta = views 40% + integridade 30% + material 30%.

## Shorts

Cada vídeo longo gera de 3 a 6 Shorts verticais (padrão 4), de 20 a 58 segundos. O Haiku escolhe trechos de cenas seguidas
que funcionam sozinhos (abrem com um fato forte e não usam a introdução com capítulos). O app monta em 1080x1920 com as
mesmas imagens e narração (sem custo de voz ou imagem), legenda grande, frase-gancho fixa no topo, trilha baixa e
"A história completa está no link abaixo" no fim (o link é o vídeo relacionado, ligado à mão no Studio). As prévias aparecem na página do vídeo. Depois do OK, o worker envia o vídeo longo e os
Shorts: o Short animado sai 1 hora depois do vídeo longo e os outros saem 1 por dia, a partir do dia seguinte, no primeiro horário livre (Canais > Shorts, padrão
12:00, 15:00, 20:00 e 09:00; `shorts-espalhar` no workflow relatorio separa os que já estão agendados juntos), com o
link do vídeo completo na descrição. Se o YouTube der limite de envios, retoma de onde parou.

## Uso diário

1. O worker mantém pelo menos 3 pautas novas por canal. Escolha uma em **Pautas** ou no Telegram (**Produzir**).
   Para pedir mais, use **Gerar pautas** (pode escolher temas ou escrever um assunto). O cartão logo abaixo do botão mostra
   o andamento: na fila, a etapa atual com barra (ideias, material de pesquisa, comitê, salvando) e, no fim, quantas pautas
   entraram e quantas o comitê descartou. A tela se atualiza sozinha a cada 5 s.
   Para uma série escolhida a dedo, crie `templates/pautas/<nome>.yaml` e rode o workflow **relatorio** com
   `pautas-arquivo:<nome>`: ele inclui o tema no canal e manda escrever os roteiros. Rodar de novo não duplica. Com `dia: "AAAA-MM-DD"` na pauta, o vídeo já entra na agenda.
2. Leia o roteiro, as fontes e a checagem de fatos. **Aprovar e produzir** ou **Pedir nova versão**, com uma nota do que mudar.
3. Assista à prévia na página do vídeo e decida: **Publicar na agenda** (só então ele sobe ao YouTube) ou **Rejeitar**.
4. O app publica no próximo horário livre da agenda do template (padrão: 3 vídeos por semana, às 18h).

## Problemas conhecidos

- **"used up your daily free allocation of 10,000 neurons" (Cloudflare):** a cota grátis de imagens do dia acabou (cerca de 170 imagens, uns 3 vídeos de 10 min). O worker pausa sozinho e continua depois das 21h de Brasília, reaproveitando o que já fez (a pasta de trabalho fica guardada no cache do GitHub). Para não ter limite, ative o Workers Paid na Cloudflare (US$ 5/mês; cada vídeo passa a custar uns US$ 0,03 em imagens).

- **Telegram "secret token contains illegal characters":** corrigido no código; o app envia ao Telegram um hash do `TELEGRAM_WEBHOOK_SECRET`, então qualquer texto com 16+ caracteres serve (o mesmo valor na Vercel e no GitHub).

| Sintoma | Causa | Solução |
|---|---|---|
| Workflow configurar: "Nenhum segredo com a senha do banco" | Senha salva com outro nome ou fora da aba Secrets | Crie `SUPABASE_DB_PASSWORD` em Settings → Secrets and variables → Actions → Secrets |
| Workflow configurar: "a senha está errada" | Senha do banco incorreta | Reset password no Supabase e atualize o Secret |
| Erro 403 `access_denied` ao conectar o YouTube | E-mail fora dos usuários de teste | Google Auth Platform → Público-alvo → adicionar o e-mail |
| Produção falha com `invalid_grant` depois de uma semana | App do Google em modo de teste expira a conexão em 7 dias | Painel → Canais → Reconectar YouTube |
| Vídeo sobe sem a capa | Canal sem verificação por telefone | [youtube.com/verify](https://www.youtube.com/verify) |
| "Canal sem YouTube conectado" | Conexão não feita ou removida | Painel → Canais → Conectar YouTube |

## Pesquisa, esqueleto e conferência de fatos (desde 24/12)

- **Escrita, comitê e diretor de arte**: Claude Sonnet 5.6 (esforço médio). Instruções e material de pesquisa ficam 1 h no
  cache da API, então cada ciclo do comitê não paga de novo por eles.
- **Antes de escrever** (cerca de US$ 0,80 por roteiro no teste): 1) pesquisa funda, com mais artigos da Wikipedia e um dossiê
  de fontes da web (artigos acadêmicos, arquivos, jornais) com datas conferidas e versões que se contradizem; 2) esqueleto, em
  que o comitê avalia gancho, ordem dos capítulos e final em uma página. Com pouco material, o vídeo sai mais curto (até 60%).
- **Conferência de fatos**: o Opus 5.6 confere datas, nomes, números e causas antes do comitê e troca só o trecho errado. Se
  houver reescrita, confere de novo só as cenas que mudaram. O que a pesquisa não resolve vira dúvida, sem mudar o texto.
- Onde ver: página do vídeo, "Conferência de fatos (Opus)" e "Esqueleto aprovado". Onde ligar ou desligar: Canais.
- Comparar o jeito novo com o anterior na mesma pauta: relatorio com `comparar-roteiros:ID` (US$ 4 a 5). Só a pesquisa:
  `pesquisa-teste:ID` (US$ 0,50).
- Testar em um roteiro pronto, sem mudar o vídeo: workflow relatorio com `revisao-teste:ID`.
- **Short animado**: 1 dos Shorts de cada vídeo é animado do começo ao fim pelo Opus (template `shorts.animados`). "Refazer só as
  animações" também anima o Short 1, com o mesmo trecho, título e gancho.
- Imagens: refazer as animações ou enviar um vídeo cujas imagens saíram do cache não troca mais fotos reais por desenhos. O
  app pesquisa as fotos de novo, e um vídeo já aprovado volta a esperar o seu OK.

## Direção de arte e animações (desde 23/12)

- **Direção de arte única por vídeo:** o diretor de arte escolhe paleta (4 a 5 cores), tom (quente/frio/neutro), luz e
  textura pelo contexto da história. A frase de estilo vai no começo de TODAS as imagens de IA, e as descrições das cenas
  trazem só o conteúdo (sem cores próprias). Mudou a direção? As imagens de IA antigas do vídeo são refeitas.
- **Tratamento de cor comum** (template `visual.acabamento`): mesma saturação, temperatura, vinheta e grão em todas as
  imagens, inclusive fotos e gravuras do acervo.
- **Animações por código** (template `visual.animacoes`, grátis): mapa com a rota se desenhando (Natural Earth, domínio
  público), linha do tempo e documento com trecho destacado (só com texto literal do material de pesquisa). O diretor de
  arte escolhe cerca de 1 animação a cada 8 a 12 cenas, em todos os capítulos, e cada uma cobre 2 ou 3 cenas seguidas
  (10 a 20 s). Renderiza com o Chromium (no GitHub Actions usa o Chrome do runner; `CHROME_PATH` opcional).
  Cena com animação não gasta clipe do Higgsfield.
- **Fichas:** nome de personagem, lugar ou número marcante surge sobre a imagem (canto inferior esquerdo), na primeira vez
  que a narração o apresenta.
- **Movimento das imagens paradas:** cada cena alterna aproximar, afastar e atravessar a imagem para um lado ou para o
  outro, com começo e fim suaves (imagens encaixadas, como retratos e documentos, só aproximam de leve).
- **Refazer um vídeo pronto com a arte nova:** workflow relatorio, input `refazer-arte:ID`. A prévia atual fica em
  "Comparar com a versão anterior" na página do vídeo; a narração é reaproveitada. `refazer-arte:ID:manter-paleta` mantém
  a direção de arte e as imagens e refaz só as animações.

## Agenda do app (desde 23/12)

- **Painel > Agenda:** os próximos 35 dias, um vídeo por dia, com a situação de cada um (escrevendo roteiro, roteiro
  esperando OK, em produção, pronto esperando OK, aprovado, agendado no YouTube) e a playlist. Marque a data com o
  calendário de cada vídeo, mude ou tire da agenda. Vídeo já no YouTube só muda pelo YouTube Studio.
- **Organizar automaticamente:** põe os vídeos sem data nos dias livres, os mais adiantados primeiro, sem repetir a
  mesma playlist em dias seguidos. A playlist é escolhida no fim da produção (ou com o relatorio `playlists-planejar`).
- **Envio na véspera:** ao dar o OK final, o vídeo fica "Aprovado: sobe na véspera" e só vai ao YouTube 30 h antes da
  estreia (1 vídeo e 4 Shorts por dia, dentro do limite de ~6 envios do canal). Sem data, sobe na hora e entra no
  próximo horário livre, como antes.
- **Fila na ordem da agenda:** roteiros e produções de estreias mais próximas passam na frente.
- **Vídeo refeito:** a versão nova sobe como vídeo novo; quando ela fica agendada, a versão antiga (privada) é excluída
  do YouTube (pedido do dono: canal limpo). Vídeo público nunca é excluído.
- Relatorio (Actions): `agenda-marcar:ID=AAAA-MM-DD;...`, `agenda-organizar`, `playlists-planejar`, `suspender:ID`,
  `segurar:IDs`, `reproduzir:ID`, `reavaliar:IDs`, `reescrever:IDs`, `nova-versao:ID`, `priorizar:ID[:substitui=ID]`,
  `excluir-antiga:ANTIGO=NOVO`.

### Imagens reais escolhidas a dedo

Quando o Commons tem pouca coisa de um tema, dá para escolher fotos de artigos com licença livre (CC BY), da NASA etc.:
`templates/acervos/<8 primeiros do id do vídeo>.json` lista cada imagem, o crédito e as cenas em que entra (com recorte).
Elas valem mais que as do acervo e entram também nos Shorts com imagens. Ajudam a achar: `pagina-imagens:URL`,
`pdf-imagens URL` e `quadros-short:ID:0` (folha de contato do vídeo inteiro) no workflow relatorio. Depois, `reproduzir:ID:cenas` (monta só as cenas que mudaram, cerca de 2 minutos; `reproduzir:ID:short` mexe só no Short e não abre o vídeo longo).

### Trocar um Short que já está no YouTube
O workflow `trocar-short` refaz um Short como animação completa, sem mexer no vídeo longo: `gerar:ID:N` cria a versão nova, que aparece na página do vídeo para assistir. Depois do seu OK, `enviar:ID:N` envia e agenda a nova no mesmo dia e horário e só então exclui a antiga, que precisa estar privada.

### Corrigir poucas cenas sem reescrever o roteiro
Escreva as trocas em `templates/correcoes/<8 primeiros do id>.json` (cena, trecho atual, trecho novo e fonte). O relatório `corrigir-cenas:ID` mostra como fica; `corrigir-cenas:ID:aplicar` grava. Na próxima montagem (`reproduzir:ID:cenas` ou `reproduzir:ID:short`), só o áudio dessas cenas é gravado de novo, e os Shorts que passam por elas são refeitos. O vídeo volta para "aguardando OK".

Para corrigir só a escrita (o áudio é igual: "ajil" vira "ágil"), ponha `"mesmo_som": true`: a legenda e a tela mudam e nada é regravado. `"desenho": [["de", "para"]]` troca texto que só existe no desenho do Opus.

**Pautas com data combinada:** um arquivo em `templates/pautas/` com `so_cadastrar: true` põe as pautas só na tela Pautas, com a estreia planejada. Nada é escrito nem produzido até o dono tocar em Produzir; aí o vídeo já entra na agenda naquele dia, se estiver livre.

**Abertura com o mistério (teste, só no Raposo Tavares):** `templates/aberturas/<id8>.json` diz o trecho, a frase gravada só para o Short e a imagem do primeiro quadro; `abertura-short:ID:aplicar` grava, e o Short é desenhado na próxima montagem. Os outros vídeos seguem no formato atual.

**Ortografia:** o app revisa sozinho os textos do roteiro (narração, que vira legenda, e telas) e de cada desenho do Opus: ortografia atual até em citação de época e nada de indicação de pronúncia. Só aceita troca de grafia (mesmo número de palavras, mesmos números). Para vídeos já prontos, o relatório `textos-tela:ID[,ID2]:revisar` só aponta.

## Trocar título, descrição e tags de vídeos que ainda vão estrear

Os textos ficam em `templates/textos/<arquivo>.yaml`. No GitHub, workflow **relatorio**:

- `embalagem:textos-ver`: lista os textos atuais.
- `embalagem:textos:<arquivo>`: mostra o antes e o depois, sem mudar nada.
- `embalagem:textos:<arquivo>:aplicar`: troca no app e, se o vídeo já subiu, também no YouTube. Não refaz vídeo nem mexe em capa, data ou aprovação.

Se um vídeo for refeito com imagens novas ou cenas corrigidas, a descrição é escrita de novo: aplique o arquivo outra vez.
Para mudar só a data de uma pauta que ainda não virou vídeo: `pautas-arquivo:data:Aleijadinho=2027-01-20`.
