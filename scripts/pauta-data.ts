/** Muda a data planejada de pautas que ainda não viraram vídeo. Uso: npx tsx scripts/pauta-data.ts "Aleijadinho=2027-01-20" (começo do título) */
import { supabaseServico } from "../src/lib/core/banco";
import { diaPlanejado, motivoDaPauta } from "../src/lib/core/agenda";

const db = supabaseServico();
const { data, error } = await db.from("ideias").select("id, titulo, status, motivo").like("motivo", "[estreia %");
if (error) throw new Error(error.message);
const lista = data ?? [];
for (const par of (process.argv[2] ?? "").split(";").filter(Boolean)) {
  const [t, dia] = par.split("=").map((x) => x.trim());
  if (!/^\d{4}-\d{2}-\d{2}$/.test(dia ?? "")) throw new Error(`data inválida: ${par}`);
  const achadas = lista.filter((i) => i.titulo.startsWith(t));
  if (achadas.length !== 1) throw new Error(`"${t}": ${achadas.length} pautas com data`);
  const ocupada = lista.find((i) => i.id !== achadas[0].id && diaPlanejado(i.motivo).dia === dia);
  if (ocupada) throw new Error(`${dia} já tem a pauta "${ocupada.titulo}"`);
  achadas[0].motivo = motivoDaPauta(dia, diaPlanejado(achadas[0].motivo).motivo);
  const { error: e } = await db.from("ideias").update({ motivo: achadas[0].motivo }).eq("id", achadas[0].id);
  if (e) throw new Error(e.message);
}
for (const i of lista.sort((a, b) => a.motivo.localeCompare(b.motivo))) console.log(`PAUTA ${diaPlanejado(i.motivo).dia} [${i.status}] ${i.titulo}`);
