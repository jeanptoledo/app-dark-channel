/** Lista os vídeos do canal por status, com data de publicação (para planejar a agenda). Uso: npx tsx scripts/agenda-status.ts */
import { supabaseServico } from "../src/lib/core/banco";
const db = supabaseServico();
const { data: canais } = await db.from("canais").select("id, nome, template");
for (const c of canais ?? []) console.log("canal", c.nome, JSON.stringify((c.template as { agenda: unknown; shorts?: unknown }).agenda), JSON.stringify((c.template as { shorts?: unknown }).shorts));
const { data } = await db.from("videos").select("id, titulo, status, publicar_em, youtube_video_id, duracao_seg, atualizado_em, progresso, metadados").order("atualizado_em", { ascending: false }).limit(60);
for (const v of data ?? []) {
  const shorts = ((v.metadados as { shorts?: { n: number; publicar_em?: string; youtube_id?: string }[] } | null)?.shorts ?? []).map((s) => `${s.n}:${s.publicar_em?.slice(0, 16) ?? "-"}${s.youtube_id ? "*" : ""}`).join(" ");
  console.log(v.id.slice(0, 8), v.status.padEnd(18), (v.publicar_em ?? "").slice(0, 16).padEnd(16), v.youtube_video_id && /publicado|agendado/.test(v.status) ? `YT:${v.youtube_video_id}` : v.youtube_video_id ? "YT" : "--", Math.round((v.duracao_seg ?? 0) / 60) + "min", v.titulo.slice(0, 50), "| YT:", ((v.metadados as { titulo?: string; texto_capa?: string } | null)?.titulo ?? "").slice(0, 60), "| capa:", (v.metadados as { texto_capa?: string } | null)?.texto_capa ?? "", "|", shorts, "| Opus:", Object.keys((v.metadados as { animacoes_sob_medida?: object } | null)?.animacoes_sob_medida ?? {}).length, "| Short animado:", ((v.metadados as { shorts?: { animado?: boolean }[] } | null)?.shorts ?? []).filter((s) => s.animado).length);
}
for (const v of data ?? []) if (v.progresso) console.log("andamento", v.id.slice(0, 8), JSON.stringify(v.progresso), "atualizado", v.atualizado_em);
const { data: tarefas } = await db.from("tarefas").select("id, tipo, status, tentativas, video_id, erro, criado_em, executar_apos").order("criado_em", { ascending: false }).limit(30);
console.log("--- tarefas recentes");
for (const t of tarefas ?? []) console.log("tarefa", t.id, t.tipo.padEnd(12), t.status.padEnd(10), "tent", t.tentativas, (t.video_id ?? "").slice(0, 8), t.criado_em?.slice(0, 16), "exec", t.executar_apos?.slice(0, 16), "|", String(t.erro ?? "").slice(0, 500));
const { data: abertas } = await db.from("tarefas").select("id, tipo, status, video_id, criado_em, executar_apos").in("status", ["pendente", "rodando"]).order("executar_apos").limit(100);
console.log("--- fila (todas as abertas)");
for (const t of abertas ?? []) console.log("aberta", t.id, t.tipo, t.status, (t.video_id ?? "").slice(0, 8), "criada", t.criado_em?.slice(0, 16), "exec", t.executar_apos?.slice(0, 16));
