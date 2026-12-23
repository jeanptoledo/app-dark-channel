/**
 * Escolhe a playlist de cada vídeo em andamento que já tem título (metadados) e ainda não tem playlist marcada,
 * para a agenda do app não pôr a mesma playlist em dias seguidos. Só lê a lista de playlists do YouTube.
 * Uso: npx tsx scripts/playlists-planejar.ts
 */
import { STATUS_PLANEJAVEIS } from "../src/lib/agenda";
import { supabaseServico } from "../src/lib/core/banco";
import { escolherPlaylist } from "../src/lib/core/etapas";
import { validarTemplate } from "../src/lib/core/template";
import type { Metadados } from "../src/lib/core/tipos";
import * as yt from "../src/lib/integracoes/youtube";
import { criarProvedores } from "../src/lib/provedores";

const db = supabaseServico();
const { data: canais } = await db.from("canais").select("id, template").eq("ativo", true);
for (const c of canais ?? []) {
  const tp = validarTemplate(c.template);
  const { data: s } = await db.from("canais_segredos").select("youtube_refresh_token").eq("canal_id", c.id).maybeSingle();
  if (!s?.youtube_refresh_token) continue;
  const lista = await yt.listarPlaylists(await yt.accessToken(s.youtube_refresh_token));
  const { data: vs } = await db.from("videos").select("id, titulo, metadados").eq("canal_id", c.id).in("status", [...STATUS_PLANEJAVEIS]);
  for (const v of vs ?? []) {
    const m = v.metadados as (Metadados & { playlist?: unknown }) | null;
    if (!m?.titulo || m.playlist) continue;
    const esc = await escolherPlaylist(tp, criarProvedores(tp).llm, m.titulo, (m.descricao ?? "").slice(0, 600), lista.map((p) => p.titulo));
    if (esc.indice < 0) { console.log(v.id.slice(0, 8), m.titulo, ": sem playlist"); continue; }
    await db.from("videos").update({ metadados: { ...m, playlist: lista[esc.indice] } }).eq("id", v.id);
    console.log(v.id.slice(0, 8), m.titulo, ":", lista[esc.indice].titulo);
  }
}
