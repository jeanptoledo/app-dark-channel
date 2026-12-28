/** Mostra de onde veio cada imagem dos vídeos ainda não enviados (para refazer igual se a pasta de trabalho se perder). Só leitura. Uso: npx tsx scripts/origens-imagens.ts id8,id8|todos */
import { supabaseServico } from "../src/lib/core/banco";

const p = (process.argv[2] ?? "todos").split(",");
const { data } = await supabaseServico().from("videos").select("id, status, duracao_seg, metadados, roteiro").is("youtube_video_id", null).not("roteiro", "is", null).in("status", ["publicando", "aguardando_ok", "produzindo"]).order("publicar_em");
for (const v of data ?? []) {
  if (!p.includes("todos") && !p.some((x) => v.id.startsWith(x))) continue;
  const m = (v.metadados ?? {}) as Record<string, unknown>;
  const f = Object.entries(m).find(([, x]) => x && typeof x === "object" && Array.isArray((x as { lista?: unknown }).lista));
  const im = f?.[1] as { reais: number; ia: number; lista: string[] } | undefined;
  console.log(`ORI ${v.id.slice(0, 8)} ${v.status} ${v.duracao_seg}s cenas ${(v.roteiro as { cenas: unknown[] }).cenas.length} | ${f?.[0]}: reais ${im?.reais}, ia ${im?.ia}, origens ${im?.lista.length} | desenhos guardados ${Object.keys((m.animacoes_sob_medida as object) ?? {}).join(",")} | campos ${Object.keys(m).join(",")}`);
  if (!p.includes("todos")) for (const o of im?.lista ?? []) console.log(`ORI   ${o}`);
}
