/** Mostra as cenas (narração e animação) de um roteiro que citam um termo. Uso: npx tsx scripts/roteiro-busca.ts ID:termo */
import { supabaseServico } from "../src/lib/core/banco";
import type { Roteiro } from "../src/lib/core/tipos";
const [p = "", termo = ""] = (process.argv[2] ?? "").split(":");
const db = supabaseServico();
const { data } = await db.from("videos").select("roteiro").gte("id", `${p}-0000-0000-0000-000000000000`).lte("id", `${p}-ffff-ffff-ffff-ffffffffffff`).limit(1);
const r = data?.[0]?.roteiro as Roteiro | undefined;
const re = new RegExp(termo, "i");
for (const [i, c] of (r?.cenas ?? []).entries()) {
  const anim = c.animacao ? JSON.stringify(c.animacao) : "";
  if (re.test(c.narracao) || re.test(anim)) console.log(`[${i + 1}] ${c.narracao}${anim ? `\n    animação: ${anim.slice(0, 600)}` : ""}`);
}
for (const f of r?.fontes ?? []) if (re.test(f.titulo)) console.log("fonte:", f.titulo);
