/** Mostra as cenas (narração e animação) de um roteiro que citam um termo. Com o termo "tudo", mostra o roteiro inteiro, o comitê, a conferência de fatos e o custo. Uso: npx tsx scripts/roteiro-busca.ts ID:termo */
import { supabaseServico } from "../src/lib/core/banco";
import type { Checagem, Roteiro } from "../src/lib/core/tipos";
const [p = "", termo = ""] = (process.argv[2] ?? "").split(":");
const db = supabaseServico();
const { data } = await db.from("videos").select("id, titulo, roteiro, checagem").gte("id", `${p}-0000-0000-0000-000000000000`).lte("id", `${p}-ffff-ffff-ffff-ffffffffffff`).limit(1);
const r = data?.[0]?.roteiro as Roteiro | undefined;
const tudo = termo === "tudo";
const re = new RegExp(tudo ? "" : termo, "i");
if (tudo && data?.[0]) {
  const k = data[0].checagem as Checagem | null;
  console.log("TÍTULO", data[0].titulo, "|", r?.cenas.reduce((a, c) => a + c.narracao.split(/\s+/).length, 0), "palavras");
  for (const [n, c] of (k?.comite?.ciclos ?? []).entries()) console.log("CICLO", n + 1, JSON.stringify(c).slice(0, 2500));
  console.log("PARADA", k?.comite?.parada ?? "-", "| meta atingida:", k?.comite?.aprovado, "| problemas:", JSON.stringify(k?.problemas ?? []));
  for (const c of k?.revisao_final?.correcoes ?? []) console.log("OPUS", JSON.stringify(c));
  for (const d of k?.revisao_final?.duvidas ?? []) console.log("DÚVIDA", JSON.stringify(d));
  const { data: gastos } = await db.from("custos").select("provedor, usd").eq("video_id", data[0].id);
  const soma: Record<string, number> = {};
  for (const g of gastos ?? []) soma[g.provedor] = (soma[g.provedor] ?? 0) + Number(g.usd);
  console.log("CUSTO", JSON.stringify(soma), "opus conferência", k?.revisao_final?.custo_usd);
}
for (const [i, c] of (r?.cenas ?? []).entries()) {
  const anim = c.animacao ? JSON.stringify(c.animacao) : "";
  if (re.test(c.narracao) || re.test(anim)) console.log(`[${i + 1}]${c.capitulo ? ` {${c.capitulo}}` : ""} ${c.narracao}${anim ? `\n    animação: ${anim.slice(0, 600)}` : ""}`);
}
for (const f of r?.fontes ?? []) if (re.test(f.titulo)) console.log("fonte:", f.titulo);
