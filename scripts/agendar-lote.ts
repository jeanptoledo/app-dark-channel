/**
 * Aprova vários vídeos de uma vez, cada um com sua data (às HH:MM da agenda do canal), e põe na fila de publicação.
 * Uso: npx tsx scripts/agendar-lote.ts "193129f4=agora,9abb08f5=2026-12-23" [videos_por_semana]
 */
import { supabaseServico } from "../src/lib/core/banco";
import { validarTemplate } from "../src/lib/core/template";
import { aprovarFinal } from "../src/lib/fluxo";

const [lista = "", porSemana] = process.argv.slice(2);
const db = supabaseServico();

/** "AAAA-MM-DD" às HH:MM no fuso, em UTC (fuso sem horário de verão em dezembro: usa o deslocamento atual). */
function dataNoFuso(dia: string, hhmm: string, fuso: string) {
  const ref = new Date(`${dia}T12:00:00Z`);
  const local = new Date(ref.toLocaleString("en-US", { timeZone: fuso }));
  const utc = new Date(ref.toLocaleString("en-US", { timeZone: "UTC" }));
  const deslocMin = (utc.getTime() - local.getTime()) / 60000;
  const [hh, mm] = hhmm.split(":").map(Number);
  return new Date(Date.UTC(+dia.slice(0, 4), +dia.slice(5, 7) - 1, +dia.slice(8, 10), hh, mm) + deslocMin * 60000);
}

const itens = lista.split(",").map((x) => x.trim()).filter(Boolean).map((x) => x.split("="));
for (const [prefixo, dia] of itens) {
  const { data: vs } = await db.from("videos").select("id, titulo, status, canal_id, canais(template)").gte("id", `${prefixo}-0000-0000-0000-000000000000`).lte("id", `${prefixo}-ffff-ffff-ffff-ffffffffffff`).limit(1);
  const v = vs?.[0];
  if (!v) { console.log(prefixo, "não encontrado"); continue; }
  const tp = validarTemplate((v.canais as unknown as { template: unknown }).template);
  const quando = dia === "agora" ? undefined : dataNoFuso(dia, tp.agenda.horario_publicacao, tp.agenda.fuso);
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
