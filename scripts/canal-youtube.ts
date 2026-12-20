/**
 * Lê (sem mudar nada) as configurações públicas do canal do YouTube: descrição, palavras-chave, país, idioma,
 * trailer, playlists, seções, estatísticas e vídeos recentes. Uso: npx tsx scripts/canal-youtube.ts
 */
import { supabaseServico } from "../src/lib/core/banco";
import { accessToken } from "../src/lib/integracoes/youtube";

const db = supabaseServico();
const { data: canais } = await db.from("canais").select("id, nome");
for (const c of canais ?? []) {
  const { data: s } = await db.from("canais_segredos").select("youtube_refresh_token").eq("canal_id", c.id).maybeSingle();
  if (!s?.youtube_refresh_token) continue;
  const acesso = await accessToken(s.youtube_refresh_token);
  const get = async (u: string) => (await fetch(`https://www.googleapis.com/youtube/v3/${u}`, { headers: { authorization: `Bearer ${acesso}` } })).json() as Promise<Record<string, any>>; // eslint-disable-line @typescript-eslint/no-explicit-any
  const ch = (await get("channels?part=snippet,brandingSettings,status,statistics,topicDetails,contentDetails&mine=true")).items?.[0];
  console.log(`# ${c.nome}`);
  console.log(JSON.stringify({ snippet: { ...ch?.snippet, thumbnails: undefined, localized: undefined }, branding: ch?.brandingSettings, status: ch?.status, statistics: ch?.statistics, topics: ch?.topicDetails }, null, 1));
  const pl = await get(`playlists?part=snippet,contentDetails,status&mine=true&maxResults=50`);
  console.log("PLAYLISTS:", (pl.items ?? []).map((p: any) => `${p.snippet.title} (${p.contentDetails.itemCount}, ${p.status.privacyStatus})`).join(" | ") || "nenhuma"); // eslint-disable-line @typescript-eslint/no-explicit-any
  const sec = await get(`channelSections?part=snippet,contentDetails&mine=true`);
  console.log("SEÇÕES:", (sec.items ?? []).map((x: any) => `${x.snippet.type}${x.snippet.title ? `:${x.snippet.title}` : ""}`).join(" | ") || "nenhuma"); // eslint-disable-line @typescript-eslint/no-explicit-any
  const up = ch?.contentDetails?.relatedPlaylists?.uploads;
  if (up) {
    const it = await get(`playlistItems?part=snippet,status&playlistId=${up}&maxResults=20`);
    // O repositório é público: título só dos vídeos públicos; dos outros, só a contagem.
    const itens = (it.items ?? []) as any[]; // eslint-disable-line @typescript-eslint/no-explicit-any
    const publicos = itens.filter((v) => v.status.privacyStatus === "public");
    console.log(`VÍDEOS: ${publicos.length} públicos, ${itens.length - publicos.length} privados/agendados. Públicos: ${publicos.map((v) => v.snippet.title).join(" | ") || "-"}`);
  }
}
