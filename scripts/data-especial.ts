/** Marca a data especial (que vale todo ano) de um vídeo, sem mudar a agenda. Uso: npx tsx scripts/data-especial.ts "ae6de44a=01-13=execução do Frei Caneca, em 1825" (motivo vazio tira) */
import { comDataEspecial, dataEspecial, diaLocal } from "../src/lib/core/agenda";
import { supabaseServico } from "../src/lib/core/banco";

const db = supabaseServico();
for (const par of (process.argv[2] ?? "").split(";").map((x) => x.trim()).filter(Boolean)) {
  const [p, dia, motivo] = par.split("=");
  const { data } = await db.from("videos").select("id, titulo, publicar_em, ideia_id, ideias(motivo)").gte("id", `${p}-0000-0000-0000-000000000000`).lte("id", `${p}-ffff-ffff-ffff-ffffffffffff`).single();
  if (!data?.ideia_id) throw new Error(`${p}: vídeo sem pauta ligada`);
  const antes = (data.ideias as unknown as { motivo: string }).motivo ?? "";
  const { error } = await db.from("ideias").update({ motivo: comDataEspecial(antes, motivo ? { dia, motivo } : null) }).eq("id", data.ideia_id);
  if (error) throw new Error(error.message);
  const { data: d } = await db.from("ideias").select("motivo").eq("id", data.ideia_id).single();
  console.log(`DE ${p} ${data.titulo} | agenda ${data.publicar_em ? diaLocal("America/Sao_Paulo", new Date(data.publicar_em)) : "sem data"} | ${JSON.stringify(dataEspecial(d!.motivo).especial)}`);
}
