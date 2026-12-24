/**
 * Refaz um vídeo que subiu ao YouTube por engano (já suspenso, privado e sem data): solta o vídeo do YouTube, guarda os
 * IDs antigos em metadados.versoes_antigas_youtube (para excluir depois que a versão nova estiver agendada), busca as
 * imagens reais de novo e refaz as animações. Volta a esperar o OK. Uso: npx tsx scripts/refazer-enviado.ts 554058e4=2026-12-30
 */
import { horarioDoDia } from "../src/lib/core/agenda";
import { supabaseServico } from "../src/lib/core/banco";
import { validarTemplate } from "../src/lib/core/template";
import * as yt from "../src/lib/integracoes/youtube";

const [p = "", dia = ""] = (process.argv[2] ?? "").trim().split("=");
const db = supabaseServico();
const { data: vs } = await db.from("videos").select("id, canal_id, titulo, status, youtube_video_id, metadados, canais(template)").gte("id", `${p}-0000-0000-0000-000000000000`).lte("id", `${p}-ffff-ffff-ffff-ffffffffffff`).limit(1);
const v = vs?.[0];
if (!v?.youtube_video_id || v.status !== "aguardando_ok" || !/^\d{4}-\d{2}-\d{2}$/.test(dia)) throw new Error("preciso de um vídeo suspenso (aguardando_ok, no YouTube) e da data nova");
const tp = validarTemplate((v.canais as unknown as { template: unknown }).template);
const m = (v.metadados ?? {}) as { shorts?: { youtube_id?: string; publicar_em?: string }[]; versao_anterior_youtube?: string; versoes_antigas_youtube?: string[] };
const ids = [v.youtube_video_id, ...(m.shorts ?? []).map((s) => s.youtube_id)].filter((x): x is string => !!x);
const { data: s } = await db.from("canais_segredos").select("youtube_refresh_token").eq("canal_id", v.canal_id).maybeSingle();
const situ = await yt.situacao(await yt.accessToken(s!.youtube_refresh_token), ids);
if (situ.some((i) => i.status.privacyStatus !== "private" || i.status.publishAt)) throw new Error("há item público ou com data no YouTube: suspenda antes");
await db.from("videos").update({
  youtube_video_id: null,
  status: "produzindo",
  publicar_em: horarioDoDia(tp.agenda, dia).toISOString(),
  progresso: { etapa: "Na fila para refazer com as fotos reais e as animações do Opus", pct: null, inicio: new Date().toISOString() },
  metadados: { ...m, shorts: (m.shorts ?? []).map((x) => ({ ...x, youtube_id: undefined, publicar_em: undefined })), versoes_antigas_youtube: [...new Set([...(m.versoes_antigas_youtube ?? []), ...ids])], so_animacoes: true, refazer_imagens: true },
}).eq("id", v.id);
await db.from("tarefas").insert({ tipo: "producao", canal_id: v.canal_id, video_id: v.id });
console.log(`"${v.titulo}": ${ids.length} itens antigos guardados; na fila para refazer, estreia ${dia}`);
