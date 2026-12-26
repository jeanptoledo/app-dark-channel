/**
 * Desempenho dos vídeos públicos do canal: views, likes, comentários (Data API) e, se a YouTube Analytics API
 * estiver liberada, tempo assistido, retenção, origem do tráfego e impressões/CTR. Uso: npx tsx scripts/desempenho.ts
 */
import { supabaseServico } from "../src/lib/core/banco";
import { accessToken } from "../src/lib/integracoes/youtube";

/* eslint-disable @typescript-eslint/no-explicit-any */
const db = supabaseServico();
const { data: canais } = await db.from("canais").select("id, nome");
for (const c of canais ?? []) {
  const { data: s } = await db.from("canais_segredos").select("youtube_refresh_token").eq("canal_id", c.id).maybeSingle();
  if (!s?.youtube_refresh_token) continue;
  const acesso = await accessToken(s.youtube_refresh_token);
  const get = async (u: string) => {
    const r = await fetch(u.startsWith("http") ? u : `https://www.googleapis.com/youtube/v3/${u}`, { headers: { authorization: `Bearer ${acesso}` } });
    const j = (await r.json()) as Record<string, any>;
    return r.ok ? j : { erro: `${r.status} ${j.error?.message ?? ""}`.slice(0, 200) };
  };
  const ch = (await get("channels?part=statistics,contentDetails,snippet&mine=true")).items?.[0];
  console.log(`# ${c.nome}: ${ch?.statistics?.subscriberCount} inscritos, ${ch?.statistics?.viewCount} views no total, ${ch?.statistics?.videoCount} vídeos`);
  const up = ch?.contentDetails?.relatedPlaylists?.uploads;
  const itens = ((await get(`playlistItems?part=snippet,status,contentDetails&playlistId=${up}&maxResults=50`)).items ?? []) as any[];
  const publicos = itens.filter((v) => v.status.privacyStatus === "public");
  const ids = publicos.map((v) => v.contentDetails.videoId);
  if (!ids.length) {
    console.log("Nenhum vídeo público.");
    continue;
  }
  const stats = ((await get(`videos?part=statistics,contentDetails,snippet&id=${ids.join(",")}`)).items ?? []) as any[];
  for (const v of stats) {
    console.log(`\n## ${v.snippet.title} (${v.id}) publicado ${v.snippet.publishedAt} duração ${v.contentDetails.duration}`);
    console.log(`views ${v.statistics.viewCount ?? 0} | likes ${v.statistics.likeCount ?? 0} | comentários ${v.statistics.commentCount ?? 0}`);
  }

  const inicio = ch?.snippet?.publishedAt?.slice(0, 10) ?? "2026-12-01";
  const fim = new Date().toISOString().slice(0, 10);
  const rel = (q: string) => get(`https://youtubeanalytics.googleapis.com/v2/reports?ids=channel==MINE&startDate=${inicio}&endDate=${fim}&${q}`);
  const linhas = (r: any) => (r.erro ? `ERRO ${r.erro}` : JSON.stringify({ colunas: r.columnHeaders?.map((h: any) => h.name), linhas: r.rows }));
  console.log("\n# Analytics");
  console.log("por vídeo:", linhas(await rel(`dimensions=video&metrics=views,estimatedMinutesWatched,averageViewDuration,averageViewPercentage,subscribersGained,likes&sort=-views&maxResults=20`)));
  console.log("impressões:", linhas(await rel(`dimensions=video&metrics=videoThumbnailImpressions,videoThumbnailImpressionsClickRate&sort=-videoThumbnailImpressions&maxResults=20`)));
  console.log("origem do tráfego:", linhas(await rel(`dimensions=insightTrafficSourceType&metrics=views,estimatedMinutesWatched&sort=-views`)));
  console.log("dispositivo:", linhas(await rel(`dimensions=deviceType&metrics=views&sort=-views`)));
  console.log("país:", linhas(await rel(`dimensions=country&metrics=views&sort=-views&maxResults=5`)));
  // Retenção e origem dos públicos com views (os mais novos ainda não têm dados: a API atrasa uns 2 dias).
  for (const v of stats.filter((v) => Number(v.statistics.viewCount ?? 0) > 0)) {
    const ret = await rel(`dimensions=elapsedVideoTimeRatio&metrics=audienceWatchRatio,relativeRetentionPerformance&filters=video==${v.id}`);
    if (ret.erro || !ret.rows?.length) {
      console.log(`retenção ${v.id}: ${ret.erro ? `ERRO ${ret.erro}` : "sem dados ainda"}`);
      continue;
    }
    const seg = String(v.contentDetails.duration).match(/PT(?:(\d+)M)?(?:(\d+)S)?/);
    const total = Number(seg?.[1] ?? 0) * 60 + Number(seg?.[2] ?? 0);
    // 100 pontos por vídeo: todos os primeiros 15 e depois um a cada 5.
    const pontos = (ret.rows as number[][]).filter((_, i) => i < 15 || i % 5 === 4).map(([r, a, p]) => `${Math.round(r * total)}s:${Math.round(a * 100)}%${p != null ? `(${p.toFixed(2)})` : ""}`);
    console.log(`retenção ${v.id} [segundo:quem assiste(comparado a vídeos do mesmo tamanho, 0 a 1)]: ${pontos.join(" ")}`);
    console.log(`origem ${v.id}:`, linhas(await rel(`dimensions=insightTrafficSourceType&metrics=views,averageViewDuration&filters=video==${v.id}&sort=-views`)));
  }
}
