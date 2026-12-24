/** Lista, por vídeo, quantos registros de custo existem, o total e a divisão por provedor (sem títulos: os logs do repositório são públicos). */
import { supabaseServico } from "../src/lib/core/banco";

const db = supabaseServico();
const { data: videos } = await db.from("videos").select("id, titulo, status, duracao_seg, criado_em").order("criado_em", { ascending: false }).limit(30);
for (const v of videos ?? []) {
  const { data: c, error } = await db.from("custos").select("provedor, usd").eq("video_id", v.id);
  const total = (c ?? []).reduce((a, x) => a + Number(x.usd), 0);
  const porProv = new Map<string, number>();
  for (const x of c ?? []) porProv.set(x.provedor, (porProv.get(x.provedor) ?? 0) + Number(x.usd));
  const provs = [...porProv].map(([p, u]) => `${p} ${u.toFixed(2)}`).join(", ");
  const marca = /geoglif/i.test(v.titulo ?? "") ? " <- GEOGLIFOS" : "";
  console.log(`${String(v.id).slice(0, 8)} ${v.status} dur=${v.duracao_seg ?? "-"} custos=${c?.length ?? 0} US$${total.toFixed(2)} [${provs}]${marca}${error ? ` erro=${error.message}` : ""}`);
}
