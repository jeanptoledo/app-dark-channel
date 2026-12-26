/**
 * Troca só o vídeo longo de um vídeo já enviado e suspenso (privado, sem data; ver suspender-estreia.ts): solta o ID do longo
 * (guardado em metadados.versoes_antigas_youtube, para excluir quando a versão nova estiver agendada) e mantém os Shorts no canal,
 * que são agendados de novo no envio. O vídeo continua "aguardando_ok". Uso: npx tsx scripts/trocar-longo.ts 6d9e88a6=2026-12-26
 */
import { horarioDoDia } from "../src/lib/core/agenda";
import { supabaseServico } from "../src/lib/core/banco";
import { validarTemplate } from "../src/lib/core/template";
import * as yt from "../src/lib/integracoes/youtube";

const [p = "", dia = ""] = (process.argv[2] ?? "").trim().split("=");
const db = supabaseServico();
const { data: vs } = await db.from("videos").select("id, canal_id, titulo, status, youtube_video_id, metadados, canais(template)").gte("id", `${p}-0000-0000-0000-000000000000`).lte("id", `${p}-ffff-ffff-ffff-ffffffffffff`).limit(1);
const v = vs?.[0];
if (!v?.youtube_video_id || v.status !== "aguardando_ok" || !/^\d{4}-\d{2}-\d{2}$/.test(dia)) throw new Error("preciso de um vídeo suspenso (aguardando_ok, no YouTube) e da data");
const tp = validarTemplate((v.canais as unknown as { template: unknown }).template);
const m = (v.metadados ?? {}) as { shorts?: { youtube_id?: string }[]; versoes_antigas_youtube?: string[] };
const { data: s } = await db.from("canais_segredos").select("youtube_refresh_token").eq("canal_id", v.canal_id).maybeSingle();
const ids = [v.youtube_video_id, ...(m.shorts ?? []).map((x) => x.youtube_id)].filter((x): x is string => !!x);
const situ = await yt.situacao(await yt.accessToken(s!.youtube_refresh_token), ids);
if (situ.length !== ids.length || situ.some((i) => i.status.privacyStatus !== "private" || i.status.publishAt)) throw new Error("há item público, com data ou que não existe mais no YouTube");
const { error } = await db.from("videos").update({
  youtube_video_id: null,
  publicar_em: horarioDoDia(tp.agenda, dia).toISOString(),
  metadados: { ...m, versoes_antigas_youtube: [...new Set([...(m.versoes_antigas_youtube ?? []), v.youtube_video_id])] },
}).eq("id", v.id).eq("status", "aguardando_ok");
if (error) throw new Error(error.message);
console.log(`TL "${v.titulo}": vídeo longo solto, ${ids.length - 1} Shorts mantidos no canal; estreia ${dia}`);
