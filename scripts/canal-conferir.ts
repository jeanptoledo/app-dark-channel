/**
 * Confere o canal do YouTube com a agenda do app: cada envio (público, agendado ou privado), a data que está no YouTube,
 * a que vídeo do app pertence e o que não bate. Também acha itens de playlist de vídeos que já foram excluídos.
 * Uso: npx tsx scripts/canal-conferir.ts          (só leitura)
 *      npx tsx scripts/canal-conferir.ts limpar   (tira das playlists os itens de vídeos já excluídos; não apaga vídeo)
 */
import { supabaseServico } from "../src/lib/core/banco";
import { accessToken } from "../src/lib/integracoes/youtube";

const limpar = process.argv[2] === "limpar";
const db = supabaseServico();
type Short = { n: number; youtube_id?: string; publicar_em?: string };
type Meta = { shorts?: Short[]; versao_anterior_youtube?: string; versoes_antigas_youtube?: string[] };
const hora = (d?: string | null) => (d ? new Date(d).toLocaleString("pt-BR", { timeZone: "America/Sao_Paulo", day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" }) : "-");

const { data: canais } = await db.from("canais").select("id, nome");
for (const c of canais ?? []) {
  const { data: s } = await db.from("canais_segredos").select("youtube_refresh_token").eq("canal_id", c.id).maybeSingle();
  if (!s?.youtube_refresh_token) continue;
  const headers = { authorization: `Bearer ${await accessToken(s.youtube_refresh_token)}` };
  const api = async (u: string) => {
    const r = await fetch(`https://www.googleapis.com/youtube/v3/${u}`, { headers });
    if (!r.ok) throw new Error(`YouTube ${r.status}: ${(await r.text()).slice(0, 200)}`);
    return (await r.json()) as { items?: any[]; nextPageToken?: string }; // eslint-disable-line @typescript-eslint/no-explicit-any
  };
  const todos = async (u: string) => {
    const xs: any[] = []; // eslint-disable-line @typescript-eslint/no-explicit-any
    for (let p = ""; ; ) {
      const j = await api(`${u}&maxResults=50${p && `&pageToken=${p}`}`);
      xs.push(...(j.items ?? []));
      if (!j.nextPageToken) return xs;
      p = j.nextPageToken;
    }
  };

  // Dono de cada id do YouTube, segundo o app.
  const dono = new Map<string, { nome: string; data?: string | null; papel: string }>();
  const { data: vs } = await db.from("videos").select("id, titulo, status, publicar_em, youtube_video_id, metadados").eq("canal_id", c.id);
  for (const v of vs ?? []) {
    const m = (v.metadados ?? {}) as Meta;
    const nome = `${v.id.slice(0, 8)} ${v.titulo.slice(0, 28)}`;
    for (const x of [m.versao_anterior_youtube, ...(m.versoes_antigas_youtube ?? [])]) if (x) dono.set(x, { nome, papel: "versão antiga" });
    for (const x of m.shorts ?? []) if (x.youtube_id) dono.set(x.youtube_id, { nome, data: x.publicar_em, papel: `Short ${x.n}` });
    if (v.youtube_video_id) dono.set(v.youtube_video_id, { nome, data: v.publicar_em, papel: `vídeo (${v.status})` });
  }

  const envios = (await api("channels?part=contentDetails&mine=true")).items?.[0]?.contentDetails?.relatedPlaylists?.uploads;
  const ids = (await todos(`playlistItems?part=contentDetails&playlistId=${envios}`)).map((i) => i.contentDetails.videoId as string);
  const noYoutube = new Set<string>();
  for (let k = 0; k < ids.length; k += 50)
    for (const y of (await api(`videos?part=snippet,status,contentDetails,statistics&id=${ids.slice(k, k + 50).join(",")}`)).items ?? []) {
      noYoutube.add(y.id);
      const d = dono.get(y.id);
      const quando = y.status.publishAt ?? (y.status.privacyStatus === "public" ? y.snippet.publishedAt : null);
      const alerta = [
        !d && "NÃO ESTÁ NO APP",
        d?.papel === "versão antiga" && y.status.publishAt && "VERSÃO ANTIGA COM ESTREIA MARCADA",
        d?.data && y.status.publishAt && Math.abs(Date.parse(d.data) - Date.parse(y.status.publishAt)) > 60_000 && `DATA DIFERENTE (app ${hora(d.data)})`,
        d && d.papel !== "versão antiga" && y.status.privacyStatus === "private" && !y.status.publishAt && "PRIVADO SEM DATA",
        y.status.uploadStatus !== "processed" && `envio: ${y.status.uploadStatus}`,
      ].filter(Boolean);
      console.log(`YT ${y.id} | ${y.status.publishAt ? "agendado" : y.status.privacyStatus} | ${hora(quando)} | ${y.contentDetails.duration} | ${y.statistics?.viewCount ?? 0} views | "${y.snippet.title}" | subiu ${String(y.snippet.publishedAt).slice(0, 16)} | ${d ? `${d.papel} | ${d.nome}` : "-"}${alerta.length ? ` | <<< ${alerta.join("; ")}` : ""}`);
    }
  for (const [id, d] of dono) if (!noYoutube.has(id)) console.log(`YT ${id} | não existe mais no YouTube | ${d.papel} | ${d.nome}`);

  for (const p of await todos("playlists?part=snippet&mine=true"))
    for (const i of await todos(`playlistItems?part=snippet,contentDetails&playlistId=${p.id}`)) {
      if (noYoutube.has(i.contentDetails.videoId) || i.snippet.title !== "Deleted video") continue;
      if (limpar) {
        const r = await fetch(`https://www.googleapis.com/youtube/v3/playlistItems?id=${i.id}`, { method: "DELETE", headers });
        console.log(`PL ${p.snippet.title}: item de vídeo excluído ${r.ok ? "retirado" : `NÃO saiu (${r.status})`}`);
      } else console.log(`PL ${p.snippet.title}: item de vídeo que já foi excluído`);
    }
}
