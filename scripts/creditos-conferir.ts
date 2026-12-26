/**
 * Confere se a descrição de cada vídeo traz o crédito de toda imagem de licença aberta usada nele. Para o que já está no
 * YouTube, vale a descrição de lá. A licença e o autor vêm do Wikimedia Commons. Só leitura. Uso: relatorio conferir-canal:creditos
 */
import { supabaseServico } from "../src/lib/core/banco";
import { accessToken } from "../src/lib/integracoes/youtube";

const UA = { "user-agent": "DarkStudioBot/1.0 (https://github.com/jeanptoledo/app-dark-channel) node-fetch" };
const plano = (s: string) => { let d = s; try { d = decodeURIComponent(s); } catch { /* endereço cortado no meio */ } return d.replace(/_/g, " ").normalize("NFC").toLowerCase(); };
type Meta = { descricao?: string; fontes?: { creditos: number; lista: string[] } };
type Pagina = { pageid?: number; title: string; imageinfo?: { extmetadata?: Record<string, { value: string }> }[] };

const db = supabaseServico();
const { data: vs } = await db.from("videos").select("id, titulo, status, canal_id, youtube_video_id, metadados").in("status", ["publicado", "agendado", "publicando", "aguardando_ok"]).order("publicar_em", { ascending: true });
const { data: segredos } = await db.from("canais_segredos").select("canal_id, youtube_refresh_token");
const noAr = new Map<string, string>();
for (const s of segredos ?? []) {
  const ids = (vs ?? []).filter((v) => v.canal_id === s.canal_id && v.youtube_video_id).map((v) => v.youtube_video_id as string);
  if (!s.youtube_refresh_token || !ids.length) continue;
  const headers = { authorization: `Bearer ${await accessToken(s.youtube_refresh_token)}` };
  for (let i = 0; i < ids.length; i += 50) {
    const r = await fetch(`https://www.googleapis.com/youtube/v3/videos?part=snippet&id=${ids.slice(i, i + 50).join(",")}`, { headers });
    if (!r.ok) throw new Error(`YouTube ${r.status}`);
    for (const x of ((await r.json()) as { items: { id: string; snippet: { description: string } }[] }).items) noAr.set(x.id, x.snippet.description);
  }
}
for (const v of vs ?? []) {
  const m = (v.metadados ?? {}) as Meta;
  const daqui = m.descricao ?? "";
  const d = v.youtube_video_id ? noAr.get(v.youtube_video_id) : daqui;
  const onde = v.youtube_video_id ? "YouTube" : "app";
  if (d === undefined) { console.log(`CRE ${v.id.slice(0, 8)} ${v.status}: não achei no YouTube`); continue; }
  const lista = m.fontes?.lista ?? [];
  const texto = plano(d);
  const commons = lista.filter((x) => !x.startsWith("openverse:")).map((x) => (/^File:/i.test(x) ? x : `File:${x}`));
  const falta: string[] = [];
  let semResposta = 0;
  for (let i = 0; i < commons.length; i += 40) {
    const u = new URL("https://commons.wikimedia.org/w/api.php");
    const r = await fetch(u, { method: "POST", headers: UA, body: new URLSearchParams({ action: "query", format: "json", prop: "imageinfo", iiprop: "extmetadata", iiextmetadatafilter: "LicenseShortName|Artist", titles: commons.slice(i, i + 40).join("|") }) });
    const paginas = Object.values(((await r.json()) as { query?: { pages?: Record<string, Pagina> } }).query?.pages ?? {});
    for (const p of paginas) {
      const e = p.imageinfo?.[0]?.extmetadata;
      if (!e) { semResposta++; console.log(`CRE   sem página no Commons: ${p.title}`); continue; }
      const l = e.LicenseShortName?.value ?? "?";
      if (/public domain|^pd|cc0|no restrictions/i.test(l)) continue;
      if (!texto.includes(plano(p.title.replace(/^File:/, ""))) && !new RegExp(`curid=${p.pageid}\\b`).test(d)) falta.push(`${p.title} | ${(e.Artist?.value ?? "?").replace(/<[^>]+>/g, "").trim().slice(0, 80)} | ${l}`);
    }
  }
  console.log(`CRE ${v.id.slice(0, 8)} ${v.status} (${onde}) ${v.titulo.slice(0, 45)}: ${d.length} letras, ${lista.length} origens, ${m.fontes?.creditos ?? "?"} créditos esperados, faltam ${falta.length}, sem resposta ${semResposta}${d.trim() === daqui.trim() ? "" : ", texto do YouTube difere do app"} | fim: ${d.slice(-90).replace(/\n/g, " / ")}`);
  for (const f of falta) console.log(`CRE   FALTA ${f}`);
  for (const o of lista.filter((x) => x.startsWith("openverse:"))) console.log(`CRE   openverse ${o}`);
}
