/** Marca datas na agenda do app. Uso: npx tsx scripts/agenda-marcar.ts "516efc23=2027-01-05;c6296155=2027-01-12" (vazio tira) */
import { marcarNaAgenda } from "../src/lib/agenda";
import { supabaseServico } from "../src/lib/core/banco";

const db = supabaseServico();
for (const par of (process.argv[2] ?? "").split(";").map((x) => x.trim()).filter(Boolean)) {
  const [p, dia] = par.split("=");
  const { data } = await db.from("videos").select("id, titulo").gte("id", `${p}-0000-0000-0000-000000000000`).lte("id", `${p}-ffff-ffff-ffff-ffffffffffff`).limit(1);
  if (!data?.[0]) { console.log(p, ": não achei"); continue; }
  const erro = await marcarNaAgenda(data[0].id, dia?.trim() || null, db);
  console.log(p, data[0].titulo, ":", erro ?? (dia ? `marcado para ${dia}` : "tirado da agenda"));
}
