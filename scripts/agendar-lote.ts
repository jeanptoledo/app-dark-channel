/**
 * Aprova vários vídeos de uma vez, cada um com sua data (às HH:MM da agenda do canal), e põe na fila de publicação.
 * Uso: npx tsx scripts/agendar-lote.ts "193129f4=agora,9abb08f5=2026-12-23" [videos_por_semana]
 */
import { horarioDoDia } from "../src/lib/core/agenda";
import { supabaseServico } from "../src/lib/core/banco";
import { validarTemplate } from "../src/lib/core/template";
import { aprovarFinal } from "../src/lib/fluxo";

const [lista = "", porSemana] = process.argv.slice(2);
const db = supabaseServico();

const itens = lista.split(",").map((x) => x.trim()).filter(Boolean).map((x) => x.split("="));
for (const [prefixo, dia] of itens) {
  const { data: vs } = await db.from("videos").select("id, titulo, status, canal_id, canais(template)").gte("id", `${prefixo}-0000-0000-0000-000000000000`).lte("id", `${prefixo}-ffff-ffff-ffff-ffffffffffff`).limit(1);
  const v = vs?.[0];
  if (!v) { console.log(prefixo, "não encontrado"); continue; }
  const tp = validarTemplate((v.canais as unknown as { template: unknown }).template);
  const quando = dia === "agora" ? undefined : horarioDoDia(tp.agenda, dia);
  const ok = await aprovarFinal(v.id, db, quando ?? new Date());
  console.log(ok ? "na fila" : `pulado (status ${v.status})`, prefixo, quando ? quando.toISOString() : "agora", v.titulo);
}

if (porSemana) {
  const { data: canais } = await db.from("canais").select("id, template");
  for (const c of canais ?? []) {
    const t = c.template as { agenda: { videos_por_semana: number } };
    await db.from("canais").update({ template: { ...t, agenda: { ...t.agenda, videos_por_semana: Number(porSemana) } } }).eq("id", c.id);
    console.log("agenda: videos_por_semana =", porSemana);
  }
}
