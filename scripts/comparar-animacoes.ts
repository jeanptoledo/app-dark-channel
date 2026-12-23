/**
 * Teste do Opus 5.6 nas animações: para as animações longas de um vídeo, renderiza a versão atual (modelo pronto,
 * planejada pelo Sonnet) e uma versão sob medida escrita pelo Opus 5.6, e monta um vídeo de comparação
 * (atual e depois Opus, cada trecho em tela cheia) que aparece na página do vídeo no app.
 * Guarda o HTML do Opus em metadados.animacoes_opus para reaproveitar se o Jean aprovar.
 * Uso: npx tsx scripts/comparar-animacoes.ts 0841a83d[:MAX]
 */
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { coresDaAnimacao, dadosDoMapa, renderizarAnimacao } from "../src/lib/core/animacoes";
import { supabaseServico } from "../src/lib/core/banco";
import { animacaoSobMedida } from "../src/lib/core/etapas";
import { validarTemplate } from "../src/lib/core/template";
import type { Roteiro } from "../src/lib/core/tipos";
import { llmAnthropic } from "../src/lib/provedores/llm";

const [prefixo = "", maxTxt = "6"] = (process.argv[2] ?? "").split(":");
const MAX = Number(maxTxt) || 6;
const db = supabaseServico();
const { data: vs } = await db.from("videos").select("id, canal_id, roteiro, metadados, canais(template)").gte("id", `${prefixo}-0000-0000-0000-000000000000`).lte("id", `${prefixo}-ffff-ffff-ffff-ffffffffffff`).limit(1);
const v = vs?.[0];
if (!v?.roteiro) throw new Error("vídeo sem roteiro");
const t = validarTemplate((v.canais as unknown as { template: unknown }).template);
const roteiro = v.roteiro as Roteiro;
const pasta = path.join("saida", v.id);
const tmp = path.join("saida", `comparacao-${v.id.slice(0, 8)}`);
fs.mkdirSync(tmp, { recursive: true });
const pad = (i: number) => String(i).padStart(3, "0");
const dur = (f: string) => Number(execFileSync("ffprobe", ["-v", "error", "-show_entries", "format=duration", "-of", "csv=p=0", f]).toString().trim());
const segundosDaCena = (i: number) => {
  const f = path.join(pasta, `cena-${pad(i)}.mp3`);
  return fs.existsSync(f) ? dur(f) : Math.max(4, roteiro.cenas[i].narracao.length / 14);
};

const longas = roteiro.cenas.map((c, i) => ({ c, i })).filter(({ c }) => c.animacao && c.animacao.tipo !== "ficha");
console.log(`animações longas no roteiro: ${longas.length}; testando ${Math.min(MAX, longas.length)}`);
const cores = coresDaAnimacao(roteiro.direcao_arte);
const llm = llmAnthropic();
let custoOpus = 0;
const guardadas: { cena: number; segundos: number; ideia: string; html: string }[] = [];
const trechos: string[] = [];
const fonte = "/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf";
const rotulo = (txt: string) => `drawbox=x=40:y=40:w=${txt.length * 26 + 60}:h=70:color=black@0.65:t=fill,drawtext=fontfile=${fonte}:text='${txt}':x=70:y=55:fontsize=40:fontcolor=white`;

for (const { c, i } of longas.slice(0, MAX)) {
  const a = c.animacao!;
  const k = Math.max(1, Math.min(3, a.cenas_seguidas ?? 1));
  const idx = Array.from({ length: k }, (_, j) => i + j).filter((j) => j < roteiro.cenas.length);
  const seg = idx.reduce((s, j) => s + segundosDaCena(j), 0);
  const narracao = idx.map((j) => roteiro.cenas[j].narracao).join(" ");
  const atual = path.join(tmp, `atual-${pad(i)}.mp4`);
  const opus = path.join(tmp, `opus-${pad(i)}.mp4`);
  await renderizarAnimacao(a, seg, atual, 1920, 1080, roteiro.direcao_arte);
  let ok = false;
  for (let tentativa = 0; tentativa < 2 && !ok; tentativa++) {
    try {
      const { dados, custo } = await animacaoSobMedida(t, llm, a, narracao, seg, cores, a.tipo === "mapa");
      custoOpus += custo.usd;
      await db.from("custos").insert({ canal_id: v.canal_id, video_id: v.id, provedor: "anthropic", item: "claude-opus-5-6 (teste animações)", usd: custo.usd, quantidade: custo.quantidade, unidade: "tokens" });
      let html = dados.html;
      if (a.tipo === "mapa") html = html.replace(/<head[^>]*>/i, (m) => `${m}<script>window.MUNDO=${"__MUNDO__"};</script>`).replace("__MUNDO__", await dadosDoMapa());
      await renderizarAnimacao(a, seg, opus, 1920, 1080, roteiro.direcao_arte, html);
      guardadas.push({ cena: i, segundos: seg, ideia: dados.ideia, html: dados.html });
      console.log(`cena ${i + 1} (${a.tipo}, ${seg.toFixed(1)} s): Opus ok, US$ ${custo.usd.toFixed(3)} | ${dados.ideia}`);
      ok = true;
    } catch (e) {
      console.log(`cena ${i + 1}: tentativa ${tentativa + 1} do Opus falhou (${e instanceof Error ? e.message.slice(0, 160) : e})`);
    }
  }
  for (const [arq, txt] of [[atual, "ATUAL (modelo pronto)"], [opus, "OPUS 5.6 (sob medida)"]] as const) {
    if (!fs.existsSync(arq)) continue;
    const saida = path.join(tmp, `rot-${path.basename(arq)}`);
    execFileSync("ffmpeg", ["-y", "-loglevel", "error", "-i", arq, "-vf", `scale=1280:720,${rotulo(txt).replace(/x=70:y=55:fontsize=40/, "x=60:y=52:fontsize=34")}`, "-c:v", "libx264", "-preset", "veryfast", "-crf", "26", "-pix_fmt", "yuv420p", "-an", saida]);
    trechos.push(saida);
  }
}
if (!trechos.length) throw new Error("nada para comparar");
const lista = path.join(tmp, "lista.txt");
fs.writeFileSync(lista, trechos.map((f) => `file '${path.resolve(f)}'`).join("\n"));
const final = path.join(tmp, "comparacao.mp4");
execFileSync("ffmpeg", ["-y", "-loglevel", "error", "-f", "concat", "-safe", "0", "-i", lista, "-c", "copy", "-movflags", "+faststart", final]);
const tamanho = fs.statSync(final).size;
const { error } = await db.storage.from("previas").upload(`${v.canal_id}/${v.id}-comparacao.mp4`, fs.readFileSync(final), { contentType: "video/mp4", upsert: true });
if (error) throw new Error(`upload da comparação: ${error.message}`);
const meta = (v.metadados ?? {}) as Record<string, unknown>;
await db.from("videos").update({ metadados: { ...meta, animacoes_opus: { quando: new Date().toISOString(), custo_usd: custoOpus, itens: guardadas } } }).eq("id", v.id);
console.log(`comparação enviada (${(tamanho / 1e6).toFixed(1)} MB, ${dur(final).toFixed(0)} s); Opus: ${guardadas.length} animações, US$ ${custoOpus.toFixed(2)} no total`);
