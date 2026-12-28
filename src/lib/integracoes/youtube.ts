import fs from "node:fs";
import { stat } from "node:fs/promises";
import { Readable } from "node:stream";

/**
 * YouTube Data API v3. Docs: https://developers.google.com/youtube/v3/docs/videos/insert
 * Cota padrão: 100 uploads por dia por projeto, sem auditoria (sobra para uso próprio).
 */
const ESCOPOS = ["https://www.googleapis.com/auth/youtube.upload", "https://www.googleapis.com/auth/youtube"];

function credenciais() {
  const id = process.env.GOOGLE_CLIENT_ID;
  const segredo = process.env.GOOGLE_CLIENT_SECRET;
  if (!id || !segredo) throw new Error("Faltam GOOGLE_CLIENT_ID e GOOGLE_CLIENT_SECRET.");
  return { id, segredo };
}

export function urlRetorno() {
  const base = process.env.APP_URL?.replace(/\/$/, "");
  if (!base) throw new Error("Falta APP_URL.");
  return `${base}/api/youtube/retorno`;
}

export function urlAutorizacao(estado: string) {
  const u = new URL("https://accounts.google.com/o/oauth2/v2/auth");
  u.search = new URLSearchParams({
    client_id: credenciais().id,
    redirect_uri: urlRetorno(),
    response_type: "code",
    scope: ESCOPOS.join(" "),
    access_type: "offline",
    prompt: "consent select_account", // escolher a conta/canal toda vez e garantir o refresh_token
    include_granted_scopes: "true",
    state: estado,
  }).toString();
  return u.toString();
}

async function token(params: Record<string, string>) {
  const { id, segredo } = credenciais();
  const r = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ client_id: id, client_secret: segredo, ...params }),
  });
  const j = (await r.json()) as { access_token?: string; refresh_token?: string; error?: string; error_description?: string };
  if (!r.ok || !j.access_token) throw new Error(`Google OAuth: ${j.error_description ?? j.error ?? r.status}`);
  return j;
}

export async function trocarCodigo(codigo: string) {
  const j = await token({ code: codigo, grant_type: "authorization_code", redirect_uri: urlRetorno() });
  if (!j.refresh_token) throw new Error("O Google não devolveu refresh_token. Remova o acesso do app na sua conta Google e conecte de novo.");
  return { accessToken: j.access_token!, refreshToken: j.refresh_token };
}

export async function accessToken(refreshToken: string) {
  return (await token({ refresh_token: refreshToken, grant_type: "refresh_token" })).access_token!;
}

async function api<T>(acesso: string, caminho: string, init: RequestInit = {}): Promise<T> {
  const r = await fetch(`https://www.googleapis.com${caminho}`, {
    ...init,
    headers: { authorization: `Bearer ${acesso}`, ...(init.headers ?? {}) },
  });
  const texto = await r.text();
  if (!r.ok) throw new Error(`YouTube ${r.status} em ${caminho.split("?")[0]}: ${texto.slice(0, 400)}`);
  return (texto ? JSON.parse(texto) : {}) as T;
}

export async function meuCanal(acesso: string) {
  const j = await api<{ items?: { id: string; snippet: { title: string } }[] }>(acesso, "/youtube/v3/channels?part=snippet&mine=true");
  const c = j.items?.[0];
  if (!c) throw new Error("Esta conta Google não tem canal no YouTube.");
  return { id: c.id, nome: c.snippet.title };
}

export type DadosUpload = {
  titulo: string;
  descricao: string;
  tags: string[];
  categoria: string;
  idioma: string;
  sintetico: boolean;
};

/** Envia o vídeo SEMPRE como privado (upload retomável). Devolve o ID do vídeo. */
export async function enviarVideo(acesso: string, arquivo: string, d: DadosUpload) {
  const tamanho = (await stat(arquivo)).size;
  const idioma = d.idioma.split("-")[0];
  const inicio = await fetch("https://www.googleapis.com/upload/youtube/v3/videos?uploadType=resumable&part=snippet,status", {
    method: "POST",
    headers: {
      authorization: `Bearer ${acesso}`,
      "content-type": "application/json; charset=UTF-8",
      "x-upload-content-length": String(tamanho),
      "x-upload-content-type": "video/mp4",
    },
    body: JSON.stringify({
      snippet: { title: d.titulo, description: d.descricao, tags: d.tags, categoryId: d.categoria, defaultLanguage: idioma, defaultAudioLanguage: idioma },
      status: { privacyStatus: "private", selfDeclaredMadeForKids: false, containsSyntheticMedia: d.sintetico },
    }),
  });
  const destino = inicio.headers.get("location");
  if (!inicio.ok || !destino) throw new Error(`YouTube upload ${inicio.status}: ${(await inicio.text()).slice(0, 400)}`);

  const envio = await fetch(destino, {
    method: "PUT",
    headers: { "content-type": "video/mp4", "content-length": String(tamanho) },
    body: Readable.toWeb(fs.createReadStream(arquivo)) as ReadableStream,
    duplex: "half",
  } as RequestInit & { duplex: "half" });
  const j = (await envio.json().catch(() => ({}))) as { id?: string; error?: { message?: string } };
  if (!envio.ok || !j.id) throw new Error(`YouTube upload ${envio.status}: ${j.error?.message ?? "sem id"}`);
  return j.id;
}

/** Capa personalizada. Exige canal verificado por telefone (youtube.com/verify). */
export async function definirCapa(acesso: string, videoId: string, jpg: string | Buffer) {
  await api(acesso, `/upload/youtube/v3/thumbnails/set?videoId=${encodeURIComponent(videoId)}&uploadType=media`, {
    method: "POST",
    headers: { "content-type": "image/jpeg" },
    body: new Uint8Array(typeof jpg === "string" ? fs.readFileSync(jpg) : jpg),
  });
}

/** Extrai o ID de um link do YouTube (youtu.be, watch?v=, Studio, Shorts) ou aceita o ID puro. */
export function idDoLink(texto: string) {
  const t = texto.trim();
  const m = t.match(/(?:youtu\.be\/|[?&]v=|\/video\/|\/shorts\/|\/live\/)([\w-]{11})/) ?? t.match(/^([\w-]{11})$/);
  return m?.[1] ?? null;
}

/** Canal dono de um vídeo (null se o vídeo não existe ou não é visível para este acesso). */
export async function canalDoVideo(acesso: string, videoId: string) {
  const j = await api<{ items?: { snippet: { channelId: string } }[] }>(acesso, `/youtube/v3/videos?part=snippet&id=${encodeURIComponent(videoId)}`);
  return j.items?.[0]?.snippet.channelId ?? null;
}

/** Troca título, descrição, tags e categoria de um vídeo já enviado e o deixa privado. */
export async function atualizarDados(acesso: string, videoId: string, d: DadosUpload) {
  const idioma = d.idioma.split("-")[0];
  await api(acesso, "/youtube/v3/videos?part=snippet,status", {
    method: "PUT",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      id: videoId,
      snippet: { title: d.titulo, description: d.descricao, tags: d.tags, categoryId: d.categoria, defaultLanguage: idioma, defaultAudioLanguage: idioma },
      status: { privacyStatus: "private", selfDeclaredMadeForKids: false, containsSyntheticMedia: d.sintetico },
    }),
  });
}

/**
 * Torna público agora ou agenda (privado + publishAt). No update, campos de status omitidos são apagados,
 * por isso reenviamos todos.
 */
export async function publicar(acesso: string, videoId: string, quando: Date | null, sintetico: boolean) {
  const status: Record<string, unknown> = { selfDeclaredMadeForKids: false, containsSyntheticMedia: sintetico, embeddable: true, publicStatsViewable: true };
  if (quando) Object.assign(status, { privacyStatus: "private", publishAt: quando.toISOString() });
  else status.privacyStatus = "public";
  await api(acesso, "/youtube/v3/videos?part=status", {
    method: "PUT",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ id: videoId, status }),
  });
}

/** Tira o agendamento: o vídeo fica privado, sem data de estreia (reversível com publicar()). */
export async function suspender(acesso: string, videoId: string, sintetico: boolean) {
  await api(acesso, "/youtube/v3/videos?part=status", {
    method: "PUT",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ id: videoId, status: { privacyStatus: "private", selfDeclaredMadeForKids: false, containsSyntheticMedia: sintetico, embeddable: true, publicStatsViewable: true } }),
  });
}

/** Troca ids de vídeo nos links da descrição, sem mexer no resto (nem na privacidade ou na data). */
export async function trocarNaDescricao(acesso: string, videoId: string, antigos: string[], novo: string) {
  type Snippet = { title: string; description: string; tags?: string[]; categoryId: string; defaultLanguage?: string; defaultAudioLanguage?: string };
  const j = await api<{ items?: { snippet: Snippet }[] }>(acesso, `/youtube/v3/videos?part=snippet&id=${encodeURIComponent(videoId)}`);
  const s = j.items?.[0]?.snippet;
  if (!s || !antigos.some((a) => s.description.includes(a))) return false;
  const description = antigos.reduce((d, a) => d.replaceAll(a, novo), s.description);
  await api(acesso, "/youtube/v3/videos?part=snippet", {
    method: "PUT",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ id: videoId, snippet: { title: s.title, description, tags: s.tags, categoryId: s.categoryId, defaultLanguage: s.defaultLanguage, defaultAudioLanguage: s.defaultAudioLanguage } }),
  });
  return true;
}

/** Situação de publicação de vídeos (privacidade e data agendada). */
export async function situacao(acesso: string, ids: string[]) {
  const j = await api<{ items?: { id: string; status: { privacyStatus: string; publishAt?: string } }[] }>(acesso, `/youtube/v3/videos?part=status&id=${ids.map(encodeURIComponent).join(",")}`);
  return j.items ?? [];
}

/**
 * Horários dos últimos envios do canal. Só os privados e agendados: nos públicos o YouTube mostra a hora da publicação, não
 * a do envio.
 */
export async function enviosRecentes(acesso: string) {
  const c = await api<{ items?: { contentDetails: { relatedPlaylists: { uploads: string } } }[] }>(acesso, "/youtube/v3/channels?part=contentDetails&mine=true");
  const lista = c.items?.[0]?.contentDetails.relatedPlaylists.uploads;
  if (!lista) return [];
  const p = await api<{ items?: { contentDetails: { videoId: string } }[] }>(acesso, `/youtube/v3/playlistItems?part=contentDetails&maxResults=50&playlistId=${encodeURIComponent(lista)}`);
  const ids = (p.items ?? []).map((i) => i.contentDetails.videoId);
  if (!ids.length) return [];
  const v = await api<{ items?: { snippet: { publishedAt: string }; status: { privacyStatus: string } }[] }>(acesso, `/youtube/v3/videos?part=snippet,status&id=${ids.join(",")}`);
  return (v.items ?? []).filter((x) => x.status.privacyStatus === "private").map((x) => new Date(x.snippet.publishedAt));
}

/** Exclui um vídeo do canal (não tem volta). */
export async function excluir(acesso: string, videoId: string) {
  const r = await fetch(`https://www.googleapis.com/youtube/v3/videos?id=${encodeURIComponent(videoId)}`, { method: "DELETE", headers: { authorization: `Bearer ${acesso}` } });
  if (!r.ok && r.status !== 404) throw new Error(`YouTube ${r.status} ao excluir: ${(await r.text()).slice(0, 200)}`);
}

export const linkStudio = (id: string) => `https://studio.youtube.com/video/${id}/edit`;
export const linkVideo = (id: string) => `https://youtu.be/${id}`;

/** Playlists do canal (título e id). */
export async function listarPlaylists(acesso: string) {
  const r = await fetch("https://www.googleapis.com/youtube/v3/playlists?part=snippet&mine=true&maxResults=50", { headers: { authorization: `Bearer ${acesso}` } });
  if (!r.ok) throw new Error(`YouTube ${r.status} em playlists`);
  const j = (await r.json()) as { items?: { id: string; snippet: { title: string } }[] };
  return (j.items ?? []).map((p) => ({ id: p.id, titulo: p.snippet.title }));
}

/** Coloca o vídeo na playlist (vídeo privado fica oculto nela até ser publicado). */
export async function adicionarNaPlaylist(acesso: string, playlistId: string, videoId: string) {
  const r = await fetch("https://www.googleapis.com/youtube/v3/playlistItems?part=snippet", {
    method: "POST",
    headers: { authorization: `Bearer ${acesso}`, "content-type": "application/json" },
    body: JSON.stringify({ snippet: { playlistId, resourceId: { kind: "youtube#video", videoId } } }),
  });
  if (!r.ok) throw new Error(`YouTube ${r.status} em playlistItems: ${(await r.text()).slice(0, 200)}`);
}
