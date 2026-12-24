# Dark Studio

**Manual de configuração passo a passo: [docs/MANUAL.md](docs/MANUAL.md).**

Fábrica de canais no YouTube com IA. Cada nicho é um **template** (arquivo YAML); o pipeline é sempre o mesmo e nada vai ao ar sem o seu OK.

```
pauta → roteiro + checagem → narração → imagens → montagem → capa e SEO → upload PRIVADO → seu OK → publica na agenda
          (você aprova)                                                                  (você aprova)
```

| Parte | Onde roda | O que faz |
|---|---|---|
| Painel (`src/app`) | Vercel | Login, aprovar pautas/roteiros/vídeos, conectar YouTube, editar templates, custos |
| Worker (`worker/index.ts`) | Seu PC, VPS ou GitHub Actions | Executa a fila: Claude, voz, imagens, FFmpeg, upload |
| Banco (`supabase/`) | Supabase | Canais, pautas, vídeos, fila de tarefas, custos, capas |
| Bot do Telegram | Vercel (`/api/telegram`) | Avisos com botões para aprovar pelo celular |

## Contas necessárias

| Serviço | Para quê | Custo |
|---|---|---|
| [Supabase](https://supabase.com/dashboard) | Banco, login e capas | Grátis (plano Free) |
| [Vercel](https://vercel.com) | Painel | Grátis no Hobby para uso pessoal; Pro (US$ 20/mês) quando vender |
| [Anthropic Console](https://console.anthropic.com) | Pautas, roteiros, checagem, SEO | ~US$ 0,30 por vídeo |
| [ElevenLabs](https://elevenlabs.io) | Narração | ~US$ 0,72 por vídeo de 10 min (ou Kokoro local, grátis) |
| [Cloudflare](https://dash.cloudflare.com) | Imagens (FLUX.1 schnell, Workers AI) | Grátis até ~170 imagens/dia |
| [Google Cloud](https://console.cloud.google.com) | YouTube Data API (upload e publicação) | Grátis |
| Telegram ([@BotFather](https://t.me/BotFather)) | Aprovar pelo celular | Grátis |

## Instalação

```bash
npm install
cp .env.example .env        # preencha conforme abaixo
npm run teste:pipeline      # testa a montagem sem gastar nada: gera saida/teste/final.mp4
```

Precisa de Node 22+ e FFmpeg (`sudo apt install ffmpeg fonts-dejavu-core`, `brew install ffmpeg` ou `winget install ffmpeg`).

1. **Supabase**: crie o projeto e copie URL, chave publicável e chave secreta (Project Settings → API Keys).
2. **Tabelas, login e canal sem terminal**: cadastre em GitHub → Settings → Secrets → Actions os segredos `NEXT_PUBLIC_SUPABASE_URL`, `SUPABASE_SECRET_KEY` e `SUPABASE_DB_URL` (Supabase → botão *Connect* → *Session pooler* → URI, com a senha do banco no lugar de `[YOUR-PASSWORD]`). Depois rode o workflow **configurar** na aba Actions com o seu e-mail. A senha provisória aparece no resumo da execução; troque em Painel → Conta.
   Pelo terminal, a alternativa é: baixar o certificado (Database → SSL Configuration) para `supabase/prod-ca-2021.crt`, `npm run sql -- supabase/migrations/0001_inicial.sql`, `npm run usuario -- seu@email.com "Seu nome"`.
3. **Canal**: informe o nome no workflow **configurar** ou rode `npm run canal -- criar templates/historia-misterios.yaml "Enigmas do Tempo"`.
4. **Google / YouTube**: no Google Cloud, crie um projeto, ative a *YouTube Data API v3*, configure a tela de consentimento OAuth (tipo Externo, adicione seu e-mail como usuário de teste) e crie um *ID do cliente OAuth* do tipo "Aplicativo da Web" com o URI de redirecionamento `https://SEU-APP.vercel.app/api/youtube/retorno` (e `http://localhost:3000/api/youtube/retorno` para testar local). Com o app em modo "Teste", o Google expira o acesso a cada 7 dias: publique o app (sem verificação, só para você) para o token durar.
5. **Vercel**: importe o repositório, cadastre as variáveis marcadas com `[web]` no `.env.example` e faça o deploy. Depois, em Painel → Canais → **Conectar YouTube**.
6. **ElevenLabs**: escolha a voz na biblioteca, copie o *Voice ID* e cole em `voz.voz_id` no template (Painel → Canais → Editar template).
7. **Cloudflare**: copie o Account ID e crie um API Token com permissão *Workers AI*.
8. **Telegram**: crie o bot com @BotFather, mande `/start` para ele, pegue seu `chat_id` em `https://api.telegram.org/bot<TOKEN>/getUpdates`, e rode `npx tsx --env-file=.env scripts/telegram-webhook.ts` depois do deploy.
9. **Worker**: `npm run worker` no seu PC (fica olhando a fila) ou, de graça na nuvem, cadastre os mesmos segredos em GitHub → Settings → Secrets → Actions; o workflow `.github/workflows/worker.yml` roda a cada 2 horas.

Para a capa personalizada subir, o canal precisa estar verificado por telefone em [youtube.com/verify](https://www.youtube.com/verify).

## Criar outro nicho

Copie `templates/historia-misterios.yaml`, mude identidade, formato, temas, voz, estilo visual e agenda, e rode `npm run canal -- criar <arquivo> "Nome"`. O formato do template e a validação estão em `src/lib/core/template.ts`.

## Trocar de provedor

Cada provedor fica atrás de um adaptador em `src/lib/provedores/`:

- **Voz**: `elevenlabs`, `openai-compativel` (Kokoro-FastAPI local, grátis, ou OpenAI) ou `teste`.
- **Imagens**: `cloudflare` (qualquer modelo do Workers AI no formato do FLUX schnell) ou `teste`.
- **Texto**: Claude Sonnet 5.6 (roteiro), Opus 5.6 (revisão final do roteiro e animações principais) e Haiku 5.5 (checagem e SEO), com saída JSON validada.

Para outro provedor, crie uma função com a mesma interface e registre em `src/lib/provedores/index.ts`.

## Custos

Cada chamada de API grava o custo estimado na tabela `custos` (preços em `src/lib/core/precos.ts`). O painel mostra o gasto do mês e o custo de cada vídeo.
