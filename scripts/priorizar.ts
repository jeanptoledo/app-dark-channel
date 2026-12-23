/**
 * Passa as tarefas pendentes de um vídeo para a frente da fila (ex.: envio que precisa sair hoje).
 * Com "substitui=ID", marca a versão antiga como rejeitada (continua privada no YouTube, nada é apagado).
 * Uso: npx tsx scripts/priorizar.ts 1bbb92de[:substitui=9abb08f5]
 */
import { supabaseServico } from "../src/lib/core/banco";

const [prefixo = "", extra = ""] = (process.argv[2] ?? "").split(":");
const db = supabaseServico();
const acha = async (p: string) => (await db.from("videos").select("id, titulo, status").gte("id", `${p}-0000-0000-0000-000000000000`).lte("id", `${p}-ffff-ffff-ffff-ffffffffffff`).limit(1)).data?.[0];
const v = await acha(prefixo);
if (!v) throw new Error("vídeo não encontrado");
const { data } = await db.from("tarefas").update({ executar_apos: "2000-01-01T00:00:00Z" }).eq("video_id", v.id).eq("status", "pendente").select("id, tipo");
console.log(`${v.titulo}: ${data?.length ?? 0} tarefa(s) na frente da fila (${(data ?? []).map((t) => t.tipo).join(", ")})`);
const antigo = extra.startsWith("substitui=") ? await acha(extra.slice(10)) : null;
if (antigo && antigo.status === "aguardando_ok") {
  await db.from("videos").update({ status: "rejeitado", nota_revisao: `Substituído pela versão nova ${v.id.slice(0, 8)}.` }).eq("id", antigo.id);
  console.log(`versão antiga ${antigo.id.slice(0, 8)} marcada como substituída`);
}
