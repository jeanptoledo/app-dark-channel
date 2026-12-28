/**
 * Procura no histórico do ElevenLabs as falas dos vídeos que ainda não subiram (quando a pasta de trabalho se perde). Só lê e
 * conta quantas cenas têm a gravação lá. Uso: npx tsx scripts/historico-voz.ts [id8,id8]
 */
import { supabaseServico } from "../src/lib/core/banco";
import { historicoElevenLabs, chaveDaFala } from "../src/lib/provedores/historico-voz";
import type { Roteiro } from "../src/lib/core/tipos";
import type { Template } from "../src/lib/core/template";

const pedidos = (process.argv[2] ?? "").split(",").filter((p) => p && p !== "todos");
const db = supabaseServico();
const { data: vs, error } = await db.from("videos").select("id, roteiro, voz, publicar_em, canais(template)").is("youtube_video_id", null).in("status", ["publicando", "aguardando_ok", "produzindo"]).order("publicar_em");
if (error) throw new Error(error.message);
const itens = await historicoElevenLabs();
console.log(`HIST ${itens.length} gravações, de ${new Date(Math.min(...itens.map((x) => x.quando))).toISOString().slice(0, 16)} a ${new Date(Math.max(...itens.map((x) => x.quando))).toISOString().slice(0, 16)}`);
const porTexto = new Map(itens.map((x) => [x.chave, x]));
for (const v of vs ?? []) {
  if (pedidos.length && !pedidos.some((p) => v.id.startsWith(p))) continue;
  const tp = (v.canais as unknown as { template: Template }).template;
  const cenas = (v.roteiro as Roteiro).cenas;
  const faltam = cenas.flatMap((c, i) => (porTexto.has(chaveDaFala(c.narracao, tp.voz.pronuncias)) ? [] : [i + 1]));
  console.log(`HIST ${v.id.slice(0, 8)}: ${cenas.length - faltam.length} de ${cenas.length} falas no histórico${faltam.length ? `; faltam ${faltam.join(", ")}` : ""}`);
}
