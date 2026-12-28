/** Mostra os textos públicos de um vídeo (título, descrição, capa, tags e Shorts), para conferir depois de corrigir cenas. Só leitura. Uso: npx tsx scripts/textos-video.ts c6296155[:termo|termo] */
import { supabaseServico } from "../src/lib/core/banco";

const [p = "", termos = ""] = (process.argv[2] ?? "").trim().split(":");
const { data: vs } = await supabaseServico().from("videos").select("id, titulo, status, metadados, roteiro").gte("id", `${p}-0000-0000-0000-000000000000`).lte("id", `${p}-ffff-ffff-ffff-ffffffffffff`).limit(1);
const v = vs?.[0];
if (!v) throw new Error("vídeo não encontrado");
const m = (v.metadados ?? {}) as Record<string, unknown>;
const campos = { link: `/painel/videos/${v.id}`, titulo_app: v.titulo, status: v.status, titulo: m.titulo, descricao: m.descricao, texto_capa: m.texto_capa, prompt_capa: m.prompt_capa, tags: m.tags, shorts: m.shorts, capas: Object.fromEntries(Object.entries(m).filter(([k]) => /capa|titulos|embalagem/.test(k))) };
for (const [k, x] of Object.entries(campos)) console.log(`TXT ${k}: ${typeof x === "string" ? x.replace(/\n/g, " / ") : JSON.stringify(x)}`);
if (termos) {
  const r = new RegExp(termos, "i");
  const cenas = ((v.roteiro as { cenas?: { narracao: string }[] } | null)?.cenas ?? []).flatMap((c, i) => (r.test(JSON.stringify(c)) ? [i + 1] : []));
  console.log(`TXT achei "${termos}" em: ${[...Object.entries(campos).filter(([, x]) => r.test(JSON.stringify(x) ?? "")).map(([k]) => k), ...cenas.map((c) => `cena ${c}`)].join(", ") || "nada"}`);
  for (const [i, c] of ((v.roteiro as { cenas?: Record<string, unknown>[] } | null)?.cenas ?? []).entries()) if (r.test(String(c.narracao)) || r.test(JSON.stringify(c.animacao ?? ""))) console.log(`TXT cena ${i + 1}: ${String(c.narracao)}${c.animacao ? ` | ${JSON.stringify(c.animacao)}` : ""}`);
}
