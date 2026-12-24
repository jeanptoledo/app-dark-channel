/**
 * Produz de novo um vídeo pronto (ainda não enviado), com o mesmo roteiro, arte e narração: útil depois de uma correção
 * na montagem (ex.: linha do tempo). Uso: npx tsx scripts/reproduzir.ts 95198c30
 */
import { supabaseServico } from "../src/lib/core/banco";
import { enfileirar } from "../src/lib/fluxo";

const [prefixo = "", modo = ""] = (process.argv[2] ?? "").trim().split(":");
// modo "animacoes": refaz só as animações (o Opus desenha as principais); imagens, título, capas e Shorts ficam.
const db = supabaseServico();
const { data: vs } = await db.from("videos").select("id, canal_id, titulo, status, youtube_video_id, metadados").gte("id", `${prefixo}-0000-0000-0000-000000000000`).lte("id", `${prefixo}-ffff-ffff-ffff-ffffffffffff`).limit(1);
const v = vs?.[0];
if (!v) throw new Error("vídeo não encontrado");
if (v.status !== "aguardando_ok" || v.youtube_video_id) throw new Error(`status ${v.status}${v.youtube_video_id ? " (já no YouTube)" : ""}: só produzo de novo vídeo pronto e não enviado`);
if (modo === "animacoes") await db.from("videos").update({ metadados: { ...((v.metadados ?? {}) as object), so_animacoes: true } }).eq("id", v.id);
await db.from("videos").update({ status: "produzindo", progresso: { etapa: "Na fila para produzir de novo", pct: null, inicio: new Date().toISOString() } }).eq("id", v.id);
await enfileirar(db, "producao", { canal_id: v.canal_id, video_id: v.id });
console.log("na fila:", v.titulo);
