/** Lista as playlists do canal com os vídeos de cada uma (somente leitura) e os vídeos do app ainda sem YouTube. Uso: npx tsx scripts/playlists-ver.ts */
import { supabaseServico } from "../src/lib/core/banco";
import { accessToken } from "../src/lib/integracoes/youtube";

const db = supabaseServico();
const { data: canais } = await db.from("canais").select("id, nome");
for (const c of canais ?? []) {
  const { data: s } = await db.from("canais_segredos").select("youtube_refresh_token").eq("canal_id", c.id).maybeSingle();
  if (!s?.youtube_refresh_token) continue;
  const acesso = await accessToken(s.youtube_refresh_token);
  const api = async (u: string) => (await fetch(`https://www.googleapis.com/youtube/v3/${u}`, { headers: { authorization: `Bearer ${acesso}` } })).json();
  const pls = (await api("playlists?part=snippet,contentDetails,status&mine=true&maxResults=50")).items ?? [];
  for (const p of pls) {
    const itens = (await api(`playlistItems?part=snippet&playlistId=${p.id}&maxResults=50`)).items ?? [];
    console.log(`PLAYLIST ${p.snippet.title} (${itens.length}) https://www.youtube.com/playlist?list=${p.id} ${p.status?.privacyStatus ?? ""}`);
    for (const i of itens) console.log(`   - ${i.snippet.title}`);
  }
  const { data: vs } = await db.from("videos").select("titulo, status, youtube_video_id").eq("canal_id", c.id).not("status", "in", "(rejeitado)").order("criado_em");
  for (const v of vs ?? []) console.log(`VIDEO ${v.status} ${v.youtube_video_id ? "YT" : "--"} ${v.titulo}`);
}
