/**
 * Publica já um vídeo aprovado que ainda não subiu (status "publicando"): a data vira agora, e o envio vai para a frente
 * da fila. Ao subir, o worker deixa o vídeo público na hora (data a menos de 1 h). Uso: npx tsx scripts/publicar-agora.ts 1bbb92de
 */
import { supabaseServico } from "../src/lib/core/banco";

const p = (process.argv[2] ?? "").trim();
const db = supabaseServico();
const { data } = await db.from("videos").select("id, titulo, status, youtube_video_id").gte("id", `${p}-0000-0000-0000-000000000000`).lte("id", `${p}-ffff-ffff-ffff-ffffffffffff`).limit(1);
const v = data?.[0];
if (!v) throw new Error("vídeo não encontrado");
if (v.status !== "publicando" || v.youtube_video_id) throw new Error(`status ${v.status}: só para vídeo aprovado que ainda não subiu`);
await db.from("videos").update({ publicar_em: new Date().toISOString() }).eq("id", v.id);
const { data: ts } = await db.from("tarefas").update({ executar_apos: "2000-01-01T00:00:00Z" }).eq("video_id", v.id).eq("tipo", "publicar").eq("status", "pendente").select("id");
console.log(`${v.titulo}: data = agora; ${ts?.length ?? 0} envio(s) na frente da fila`);
