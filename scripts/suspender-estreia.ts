/**
 * Suspende a estreia de um vídeo (e dos Shorts dele) no YouTube: ficam privados, sem data, nada é apagado.
 * No app o vídeo volta para "aguardando_ok"; ao aprovar de novo, escolhe-se a data.
 * Uso: npx tsx scripts/suspender-estreia.ts 9abb08f5
 */
import { supabaseServico } from "../src/lib/core/banco";
import { validarTemplate } from "../src/lib/core/template";
import * as yt from "../src/lib/integracoes/youtube";

const prefixo = (process.argv[2] ?? "").trim();
const db = supabaseServico();
const { data: vs } = await db.from("videos").select("id, canal_id, titulo, status, youtube_video_id, metadados, canais(template)").gte("id", `${prefixo}-0000-0000-0000-000000000000`).lte("id", `${prefixo}-ffff-ffff-ffff-ffffffffffff`).limit(1);
const v = vs?.[0];
const ytId = v?.youtube_video_id ?? (v?.metadados as { versao_anterior_youtube?: string } | null)?.versao_anterior_youtube;
if (!v || !ytId) throw new Error("vídeo não encontrado ou não está no YouTube");
const tp = validarTemplate((v.canais as unknown as { template: unknown }).template);
const { data: s } = await db.from("canais_segredos").select("youtube_refresh_token").eq("canal_id", v.canal_id).maybeSingle();
const acesso = await yt.accessToken(s!.youtube_refresh_token);
const meta = (v.metadados ?? {}) as { shorts?: { n: number; youtube_id?: string; publicar_em?: string }[] };
const ids = [ytId, ...(meta.shorts ?? []).map((x) => x.youtube_id).filter((x): x is string => !!x)];
const antes = await yt.situacao(acesso, ids);
for (const it of antes) {
  if (it.status.privacyStatus === "public") console.log(it.id === ytId ? "vídeo" : "short", "já é público: não mexo");
  else await yt.suspender(acesso, it.id, tp.qualidade.conteudo_sintetico);
}
const depois = await yt.situacao(acesso, ids);
for (const it of depois) console.log(it.id === ytId ? "vídeo" : "short", it.status.privacyStatus, it.status.publishAt ?? "sem data");
const shorts = (meta.shorts ?? []).map((x) => (depois.find((d) => d.id === x.youtube_id)?.status.privacyStatus === "public" ? x : { ...x, publicar_em: undefined }));
// Só mexe no app se o vídeo ainda estava agendado (se já está sendo refeito, o status atual fica).
if (v.status === "agendado" || v.status === "publicado") await db.from("videos").update({ status: "aguardando_ok", publicar_em: null, metadados: { ...meta, shorts } }).eq("id", v.id);
console.log(`"${v.titulo}": estreia suspensa (estava ${v.status})`);
