/**
 * Segura o envio ao YouTube de vídeos aprovados que ainda não subiram (status "publicando"): voltam para "aguardando_ok"
 * e as tarefas de envio pendentes são canceladas. Nada é apagado; ao aprovar de novo, escolhe-se a data.
 * Uso: npx tsx scripts/segurar-envio.ts 18aab790,b2619885
 */
import { supabaseServico } from "../src/lib/core/banco";

const db = supabaseServico();
const { data } = await db.from("videos").select("id, titulo, status, youtube_video_id").eq("status", "publicando");
for (const pedido of (process.argv[2] ?? "").split(",").map((x) => x.trim()).filter(Boolean)) {
  const v = (data ?? []).find((x) => x.id.startsWith(pedido));
  if (!v) { console.log(pedido, ": não está esperando envio"); continue; }
  if (v.youtube_video_id) { console.log(pedido, ": já está no YouTube, não mexo"); continue; }
  const { data: canceladas } = await db.from("tarefas").delete().eq("video_id", v.id).eq("tipo", "publicar").eq("status", "pendente").select("id");
  await db.from("videos").update({ status: "aguardando_ok", publicar_em: null, progresso: null }).eq("id", v.id).eq("status", "publicando");
  console.log(v.id.slice(0, 8), v.titulo, `: envio segurado (${canceladas?.length ?? 0} tarefa(s) de envio cancelada(s))`);
}
