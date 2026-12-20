/**
 * Confere se cada chave existe e funciona, sem mostrar nenhum valor. Rodado pelo workflow "verificar".
 */
import fs from "node:fs";

type Resultado = [nome: string, ok: boolean, detalhe: string];
const r: Resultado[] = [];
const env = (n: string) => process.env[n]?.trim() ?? "";

async function testar(nome: string, vars: string[], teste?: () => Promise<string>) {
  const faltando = vars.filter((v) => !env(v));
  if (faltando.length) return r.push([nome, false, `falta: ${faltando.join(", ")}`]);
  if (!teste) return r.push([nome, true, "cadastrado"]);
  try {
    r.push([nome, true, (await teste()).slice(0, 600)]);
  } catch (e) {
    r.push([nome, false, e instanceof Error ? e.message.slice(0, 400) : String(e)]);
  }
}

async function json(url: string, init?: RequestInit) {
  const resp = await fetch(url, init);
  const corpo = await resp.json().catch(() => ({}));
  if (!resp.ok) {
    const d = (corpo as { detail?: { status?: string } | string }).detail;
    const motivo = typeof d === "object" && d?.status ? ` (${d.status})` : "";
    throw new Error(`HTTP ${resp.status}${motivo}`);
  }
  return corpo as Record<string, unknown>;
}

await testar("Supabase", ["NEXT_PUBLIC_SUPABASE_URL", "SUPABASE_SECRET_KEY"], async () => {
  await json(`${env("NEXT_PUBLIC_SUPABASE_URL")}/rest/v1/canais?select=nome`, { headers: { apikey: env("SUPABASE_SECRET_KEY"), authorization: `Bearer ${env("SUPABASE_SECRET_KEY")}` } });
  return "conectou";
});
await testar("APP_URL", ["APP_URL"], async () => `${env("APP_URL")}`);
await testar("Anthropic", ["ANTHROPIC_API_KEY"], async () => {
  await json("https://api.anthropic.com/v1/models?limit=1", { headers: { "x-api-key": env("ANTHROPIC_API_KEY"), "anthropic-version": "2023-06-01" } });
  return "chave válida";
});
await testar("ElevenLabs", ["ELEVENLABS_API_KEY"], async () => {
  // Gera "Oi" (2 caracteres) com uma voz pública: confere a permissão de texto para fala, a única que o app usa.
  const resp = await fetch("https://api.elevenlabs.io/v1/text-to-speech/JBFqnCBsd6RMkjVDRZzb?output_format=mp3_22050_32", {
    method: "POST",
    headers: { "xi-api-key": env("ELEVENLABS_API_KEY"), "content-type": "application/json" },
    body: JSON.stringify({ text: "Oi", model_id: "eleven_multilingual_v2" }),
  });
  if (!resp.ok) {
    const d = ((await resp.json().catch(() => ({}))) as { detail?: { status?: string } }).detail;
    throw new Error(`HTTP ${resp.status}${d?.status ? ` (${d.status})` : ""}`);
  }
  // Tempos por palavra (usados para sincronizar a legenda).
  const r2 = await fetch("https://api.elevenlabs.io/v1/text-to-speech/JBFqnCBsd6RMkjVDRZzb/with-timestamps?output_format=mp3_22050_32", {
    method: "POST",
    headers: { "xi-api-key": env("ELEVENLABS_API_KEY"), "content-type": "application/json" },
    body: JSON.stringify({ text: "Oi, tudo bem?", model_id: "eleven_multilingual_v2" }),
  });
  const j2 = (await r2.json().catch(() => ({}))) as { alignment?: { characters?: string[] }; audio_base64?: string };
  let alinhamento = "não testado";
  if (j2.audio_base64) {
    const form = new FormData();
    form.append("file", new Blob([Buffer.from(j2.audio_base64, "base64")], { type: "audio/mpeg" }), "oi.mp3");
    form.append("text", "Oi, tudo bem?");
    const r3 = await fetch("https://api.elevenlabs.io/v1/forced-alignment", { method: "POST", headers: { "xi-api-key": env("ELEVENLABS_API_KEY") }, body: form });
    const j3 = (await r3.json().catch(() => ({}))) as { words?: unknown[] };
    alinhamento = r3.ok && j3.words?.length ? "ok" : `falhou HTTP ${r3.status}`;
  }
  return `chave válida (texto para fala ok; tempos por letra: ${r2.ok && j2.alignment?.characters?.length ? "ok" : `falhou HTTP ${r2.status}`}; alinhamento de áudio pronto: ${alinhamento})`;
});
await testar("Cloudflare", ["CLOUDFLARE_ACCOUNT_ID", "CLOUDFLARE_API_TOKEN"], async () => {
  const j = await json("https://api.cloudflare.com/client/v4/user/tokens/verify", { headers: { authorization: `Bearer ${env("CLOUDFLARE_API_TOKEN")}` } });
  if (!(j.result as { status?: string } | undefined)?.status?.includes("active")) throw new Error("token inativo");
  // Gera 1 imagem pequena de verdade (custa ~US$ 0,001) para ver se a cota/plano está liberado.
  const { imagemCloudflare } = await import("../src/lib/provedores/imagem");
  const { lerTemplate } = await import("../src/lib/core/template");
  const os = await import("node:os");
  try {
    await imagemCloudflare(lerTemplate("templates/brasil-enigmatico.yaml")).gerar("old map of colonial Brazil", `${os.tmpdir()}/cf.jpg`);
    return "token ativo; geração de imagem ok";
  } catch (e) {
    throw new Error(`token ativo, mas a geração falhou: ${e instanceof Error ? e.message.slice(0, 250) : e}`);
  }
});
await testar("Google (YouTube)", ["GOOGLE_CLIENT_ID", "GOOGLE_CLIENT_SECRET"]);
if (env("GOOGLE_CLIENT_ID") && env("SUPABASE_SECRET_KEY")) {
  // Para cada canal: qual canal do YouTube o token conectado aponta e se é o esperado no template.
  const { supabaseServico } = await import("../src/lib/core/banco");
  const yt = await import("../src/lib/integracoes/youtube");
  const db = supabaseServico();
  const { data: canais } = await db.from("canais").select("id, nome, template");
  const { data: segredos } = await db.from("canais_segredos").select("canal_id, youtube_refresh_token");
  for (const c of canais ?? []) {
    const rt = segredos?.find((x) => x.canal_id === c.id)?.youtube_refresh_token;
    await testar(`YouTube de "${c.nome}"`, [], async () => {
      if (!rt) throw new Error("não conectado");
      const atual = await yt.meuCanal(await yt.accessToken(rt));
      const esperado = (c.template as { identidade?: { youtube_canal_id?: string } }).identidade?.youtube_canal_id;
      if (esperado && atual.id !== esperado) throw new Error(`conectado ao canal errado: "${atual.nome}"`);
      return `conectado a "${atual.nome}"`;
    });
  }
  const { data: tarefas } = await db.from("tarefas").select("tipo, status").in("status", ["pendente", "rodando"]);
  await testar("Fila do worker", [], async () => (tarefas?.length ? tarefas.map((t) => `${t.tipo} (${t.status})`).join(", ") : "vazia"));
}
await testar("Wikimedia Commons (imagens reais)", [], async () => {
  const { imagemWikimedia } = await import("../src/lib/provedores/imagem");
  const os = await import("node:os");
  const w = imagemWikimedia("termos");
  const achou: string[] = [];
  for (const termo of ["Ouro Preto igreja", "Aleijadinho", "mapa Capitania Minas Gerais"]) {
    const destino = `${os.tmpdir()}/wiki-${achou.length}.jpg`;
    try {
      await w.gerar(termo, destino);
      achou.push(`${termo}: ${fs.existsSync(`${destino}.credito`) ? "com crédito" : "domínio público"}`);
    } catch (e) {
      achou.push(`${termo}: ${e instanceof Error ? e.message.slice(0, 160) : e}`);
    }
  }
  return achou.join("; ");
});
await testar("Wikimedia + juiz de relevância", ["ANTHROPIC_API_KEY"], async () => {
  const { imagemWikimedia } = await import("../src/lib/provedores/imagem");
  const { juizDeImagens } = await import("../src/lib/core/etapas");
  const { lerTemplate } = await import("../src/lib/core/template");
  const { llmAnthropic } = await import("../src/lib/provedores/llm");
  const os = await import("node:os");
  const w = imagemWikimedia("termos");
  const juiz = juizDeImagens(lerTemplate("templates/brasil-enigmatico.yaml"), llmAnthropic(), "A febre do ouro em Minas Gerais no século XVIII", () => {});
  const casos = [
    ["ouro", "Em 1695, bandeirantes encontraram ouro nos córregos de Minas Gerais e começou a maior corrida do ouro da colônia."],
    ["Ouro Preto igreja", "Com o ouro, Vila Rica ergueu igrejas barrocas cobertas de talha dourada."],
    ["mineração ouro Brasil colonial", "Escravizados passavam o dia na água, lavando cascalho em bateias em busca de pepitas."],
  ];
  const r: string[] = [];
  for (const [i, [busca, narracao]] of casos.entries()) {
    const destino = `${os.tmpdir()}/juiz-${i}.jpg`;
    try {
      await w.gerar(busca, destino, { juiz: juiz(narracao, busca) });
      r.push(`"${busca}" → ${fs.readFileSync(`${destino}.acervo`, "utf8").replace(/^File:/, "").slice(0, 70)}`);
    } catch (e) {
      r.push(`"${busca}" → nenhuma relevante (IA desenharia)`);
    }
  }
  return r.join("; ");
});
await testar("Higgsfield (clipes animados)", ["HIGGSFIELD_API_KEY"], async () => {
  const { conferirChave } = await import("../src/lib/provedores/clipe");
  const temSegredo = !!env("HIGGSFIELD_API_SECRET") || env("HIGGSFIELD_API_KEY").includes(":");
  try {
    const forma = await conferirChave();
    // Sobe uma imagem pequena de teste (não gasta crédito) para conferir o envio ao armazenamento.
    const { subirImagem } = await import("../src/lib/provedores/clipe");
    const os = await import("node:os");
    const teste = `${os.tmpdir()}/hf-teste.jpg`;
    fs.writeFileSync(teste, Buffer.from("/9j/4AAQSkZJRgABAQEASABIAAD/2wBDAP//////////////////////////////////////////////////////////////////////////////////////wgALCAABAAEBAREA/8QAFBABAAAAAAAAAAAAAAAAAAAAAP/aAAgBAQABPxA=", "base64"));
    const url = await subirImagem(teste);
    return `chave válida (${forma}); envio de imagem ok (${new URL(url).hostname})`;
  } catch (e) {
    const msg = e instanceof Error ? e.message.replace(/[A-Za-z0-9_-]{24,}/g, "***") : String(e);
    const k = env("HIGGSFIELD_API_KEY");
    const s = env("HIGGSFIELD_API_SECRET");
    const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
    const forma = (v: string) => `${v.length} car., ${v.includes(":") ? "com" : "sem"} ":", ${uuid.test(v) ? "UUID" : v.includes(":") && uuid.test(v.split(":")[0]) ? "UUID:segredo" : "não UUID"}${/\s/.test(v) ? ", tem espaço" : ""}`;
    throw new Error(
      `KEY: ${forma(k)} | SECRET: ${s ? forma(s) : "vazio"} | ${msg.slice(0, 90)}`,
    );
  }
});
await testar("Telegram", ["TELEGRAM_BOT_TOKEN", "TELEGRAM_CHAT_ID"], async () => {
  const j = await json(`https://api.telegram.org/bot${env("TELEGRAM_BOT_TOKEN")}/getMe`);
  return `bot @${(j.result as { username?: string }).username}`;
});
await testar("Telegram (segredo do webhook)", ["TELEGRAM_WEBHOOK_SECRET"]);

const tabela = ["| Serviço | OK | Detalhe |", "|---|---|---|", ...r.map(([n, ok, d]) => `| ${n} | ${ok ? "sim" : "NÃO"} | ${d} |`)].join("\n");
console.log(r.map(([n, ok, d]) => `${ok ? "OK  " : "FALTA"} ${n}: ${d}`).join("\n"));
if (process.env.GITHUB_STEP_SUMMARY) fs.appendFileSync(process.env.GITHUB_STEP_SUMMARY, `## Verificação das chaves\n\n${tabela}\n`);
