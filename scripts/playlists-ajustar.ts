/**
 * Põe vídeos já enviados nas playlists e tira itens de vídeos apagados.
 * Uso: npx tsx scripts/playlists-ajustar.ts "542195b0=Mistérios do Brasil Colônia;bc3009db=Tesouros e cidades perdidas"
 */
import { supabaseServico } from "../src/lib/core/banco";
import { accessToken } from "../src/lib/integracoes/youtube";

const pares = (process.argv[2] ?? "").split(";").map((x) => x.split("=")).filter((x) => x.length === 2);
const db = supabaseServico();
const { data: canais } = await db.from("canais").select("id");
for (const c of canais ?? []) {
  const { data: s } = await db.from("canais_segredos").select("youtube_refresh_token").eq("canal_id", c.id).maybeSingle();
  if (!s?.youtube_refresh_token) continue;
  const acesso = await accessToken(s.youtube_refresh_token);
  const api = async (u: string, init: RequestInit = {}) => {
    const r = await fetch(`https://www.googleapis.com/youtube/v3/${u}`, { ...init, headers: { authorization: `Bearer ${acesso}`, "content-type": "application/json" } });
    const txt = await r.text();
    if (!r.ok) throw new Error(`${r.status} ${txt.slice(0, 300)}`);
    return txt ? JSON.parse(txt) : {};
  };
  const pls = ((await api("playlists?part=snippet&mine=true&maxResults=50")).items ?? []) as { id: string; snippet: { title: string } }[];
  for (const p of pls) {
    const itens = (await api(`playlistItems?part=snippet,status&playlistId=${p.id}&maxResults=50`)).items ?? [];
    for (const i of itens) {
      if (i.snippet.title === "Deleted video" || i.snippet.title === "Private video" && !i.snippet.resourceId) {
        await api(`playlistItems?id=${i.id}`, { method: "DELETE" });
        console.log(`removido item apagado de ${p.snippet.title}`);
      }
    }
  }
  for (const [prefixo, titulo] of pares) {
    const { data: vs } = await db.from("videos").select("id, titulo, youtube_video_id").gte("id", `${prefixo}-0000-0000-0000-000000000000`).lte("id", `${prefixo}-ffff-ffff-ffff-ffffffffffff`).limit(1);
    const v = vs?.[0];
    const pl = pls.find((p) => p.snippet.title === titulo);
    if (!v?.youtube_video_id || !pl) { console.log("pulado", prefixo, titulo, !v ? "(vídeo?)" : !pl ? "(playlist?)" : "(sem YouTube)"); continue; }
    const ja = ((await api(`playlistItems?part=snippet&playlistId=${pl.id}&maxResults=50`)).items ?? []).some((i: { snippet: { resourceId: { videoId: string } } }) => i.snippet.resourceId?.videoId === v.youtube_video_id);
    if (!ja) await api("playlistItems?part=snippet", { method: "POST", body: JSON.stringify({ snippet: { playlistId: pl.id, resourceId: { kind: "youtube#video", videoId: v.youtube_video_id } } }) });
    console.log(ja ? "já estava" : "adicionado", v.titulo, "->", titulo);
  }
}
