/**
 * Exclui do YouTube a versão antiga de um vídeo substituído (o vídeo e os Shorts dela), depois de conferir que a
 * versão nova já está no YouTube e que nenhum ID é da versão nova. Não tem volta: só com o OK do dono.
 * Uso: npx tsx scripts/excluir-versao-antiga.ts ANTIGO=NOVO   (ex.: 9abb08f5=1bbb92de)
 */
import { supabaseServico } from "../src/lib/core/banco";
import * as yt from "../src/lib/integracoes/youtube";

const [pa = "", pn = ""] = (process.argv[2] ?? "").split("=");
const db = supabaseServico();
const acha = async (p: string) => (await db.from("videos").select("id, canal_id, titulo, status, youtube_video_id, metadados").gte("id", `${p}-0000-0000-0000-000000000000`).lte("id", `${p}-ffff-ffff-ffff-ffffffffffff`).limit(1)).data?.[0];
const antigo = await acha(pa);
const novo = await acha(pn);
if (!antigo || !novo || antigo.id === novo.id) throw new Error("vídeos não encontrados");
if (antigo.status !== "rejeitado") throw new Error(`a versão antiga está "${antigo.status}", não "rejeitado": não excluo`);
if (!novo.youtube_video_id || !["agendado", "publicado"].includes(novo.status)) throw new Error(`a versão nova ainda não está agendada no YouTube (${novo.status}): não excluo a antiga`);
const shortsDe = (m: unknown) => ((m as { shorts?: { youtube_id?: string }[] } | null)?.shorts ?? []).map((s) => s.youtube_id).filter((x): x is string => !!x);
const protegidos = new Set([novo.youtube_video_id, ...shortsDe(novo.metadados)]);
const alvos = [antigo.youtube_video_id ?? (antigo.metadados as { versao_anterior_youtube?: string } | null)?.versao_anterior_youtube, ...shortsDe(antigo.metadados)].filter((x): x is string => !!x && !protegidos.has(x));
const { data: s } = await db.from("canais_segredos").select("youtube_refresh_token").eq("canal_id", antigo.canal_id).maybeSingle();
const acesso = await yt.accessToken(s!.youtube_refresh_token);
const situ = await yt.situacao(acesso, alvos);
for (const it of situ) {
  if (it.status.privacyStatus !== "private") { console.log(it.id, `está ${it.status.privacyStatus}: não excluo`); continue; }
  await yt.excluir(acesso, it.id);
  console.log(it.id, "excluído");
}
await db.from("videos").update({ youtube_video_id: null, metadados: { ...((antigo.metadados as object) ?? {}), excluido_do_youtube: new Date().toISOString() } }).eq("id", antigo.id);
console.log(`"${antigo.titulo}" (versão antiga): ${situ.length} item(ns) conferido(s) no YouTube`);
