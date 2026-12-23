/** Gasto por dia (horário de Brasília) e por serviço, nos últimos 4 dias. Uso: npx tsx scripts/gasto-por-dia.ts */
import { supabaseServico } from "../src/lib/core/banco";

const db = supabaseServico();
const desde = new Date(Date.now() - 4 * 86400_000).toISOString();
const linhas: { provedor: string; item: string; usd: number; criado_em: string }[] = [];
for (let de = 0; ; de += 1000) {
  const { data } = await db.from("custos").select("provedor, item, usd, criado_em").gte("criado_em", desde).order("id").range(de, de + 999);
  linhas.push(...((data ?? []) as typeof linhas));
  if (!data || data.length < 1000) break;
}
const dias = new Map<string, Map<string, number>>();
for (const l of linhas) {
  const dia = new Date(new Date(l.criado_em).getTime() - 3 * 3600_000).toISOString().slice(0, 10);
  const k = l.provedor === "anthropic" ? `anthropic ${/haiku|rapido/i.test(l.item) ? "haiku" : "sonnet"}` : l.provedor;
  const m = dias.get(dia) ?? new Map<string, number>();
  m.set(k, (m.get(k) ?? 0) + Number(l.usd));
  dias.set(dia, m);
}
for (const [dia, m] of [...dias.entries()].sort()) {
  const total = [...m.values()].reduce((a, b) => a + b, 0);
  console.log(`${dia}: US$ ${total.toFixed(2)} | ${[...m.entries()].sort((a, b) => b[1] - a[1]).map(([k, v]) => `${k} ${v.toFixed(2)}`).join(", ")}`);
}
