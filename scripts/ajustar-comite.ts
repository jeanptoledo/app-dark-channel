/** Ajusta a meta e a trava de ciclos do comitê em todos os canais. Uso: npx tsx scripts/ajustar-comite.ts 8 5 */
import { supabaseServico } from "../src/lib/core/banco";
import { validarTemplate } from "../src/lib/core/template";

const meta = Number(process.argv[2] ?? 8);
const ciclos = Number(process.argv[3] ?? 5);
const db = supabaseServico();
const { data: canais } = await db.from("canais").select("id, nome, template");
for (const c of canais ?? []) {
  const t = validarTemplate(c.template);
  t.qualidade.comite = { ...t.qualidade.comite, nota_minima: meta, ciclos };
  const { error } = await db.from("canais").update({ template: validarTemplate(t) }).eq("id", c.id);
  console.log(`${c.nome}: meta ${meta}, máximo ${ciclos} ciclos ${error ? `ERRO ${error.message}` : "ok"}`);
}
