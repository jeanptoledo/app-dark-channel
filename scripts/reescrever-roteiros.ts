/**
 * Reescreve roteiros de vídeos prontos (ainda não enviados) com os pedidos da reavaliação do comitê
 * (scripts/reavaliar-roteiros.ts). Guarda a prévia atual como "-antes" para comparar. Depois do roteiro novo,
 * a produção grava narração, arte e animações novas.
 * Uso: npx tsx scripts/reescrever-roteiros.ts ID,ID,...
 */
import { supabaseServico } from "../src/lib/core/banco";
import { enfileirar } from "../src/lib/fluxo";
import type { ParecerComite } from "../src/lib/core/tipos";

const db = supabaseServico();
for (const prefixo of (process.argv[2] ?? "").split(",").map((x) => x.trim()).filter(Boolean)) {
  const { data: vs } = await db.from("videos").select("id, canal_id, titulo, status, youtube_video_id, checagem").gte("id", `${prefixo}-0000-0000-0000-000000000000`).lte("id", `${prefixo}-ffff-ffff-ffff-ffffffffffff`).limit(1);
  const v = vs?.[0];
  if (!v) { console.log(prefixo, ": não achei"); continue; }
  if (v.status !== "aguardando_ok" || v.youtube_video_id) { console.log(prefixo, `: status ${v.status}${v.youtube_video_id ? " (no YouTube)" : ""}, não mexo`); continue; }
  const parecer = (v.checagem as { reavaliacao?: { parecer: ParecerComite } } | null)?.reavaliacao?.parecer;
  const pedidos = parecer ? parecer.membros.flatMap((m) => m.melhorias.map((x) => `- (${m.membro}) ${x}`)).join("\n") : "";
  const nota = `Reescreva com as regras atuais de retenção: promessa clara no gancho, narrativa com personagem, obstáculo e virada, ciclos abertos entre capítulos e recompensa no final respondendo ao gancho.${pedidos ? `\nPedidos do comitê na reavaliação:\n${pedidos}` : ""}`;
  const pasta = `${v.canal_id}/${v.id}`;
  await db.storage.from("previas").remove([`${pasta}-antes.mp4`]);
  await db.storage.from("previas").copy(`${pasta}.mp4`, `${pasta}-antes.mp4`);
  await db.from("videos").update({ status: "pesquisando", nota_revisao: nota, progresso: { etapa: "Na fila para reescrever o roteiro", pct: null, inicio: new Date().toISOString() } }).eq("id", v.id).eq("status", "aguardando_ok");
  await enfileirar(db, "roteiro", { canal_id: v.canal_id, video_id: v.id });
  console.log(v.id.slice(0, 8), v.titulo, `: na fila para reescrever (${parecer ? parecer.membros.reduce((a, m) => a + m.melhorias.length, 0) : 0} pedidos do comitê)`);
}
