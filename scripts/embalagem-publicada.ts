/**
 * Troca título e capa de vídeos JÁ publicados, com o OK do Jean. A capa vem pronta em templates/embalagens/<id8>.jpg.
 * A capa e os textos anteriores ficam guardados (capas/<canal>/antes/ e metadados.embalagem_anterior).
 * Uso: npx tsx scripts/embalagem-publicada.ts publicados-2026-12-25[:aplicar]   (sem "aplicar", só mostra)
 */
import fs from "node:fs/promises";
import { parse } from "yaml";
import { z } from "zod";
import { supabaseServico } from "../src/lib/core/banco";
import * as yt from "../src/lib/integracoes/youtube";

const [nome = "", modo = ""] = (process.argv[2] ?? "").trim().split(":");
if (!/^[a-z0-9-]+$/.test(nome)) throw new Error("Informe o nome do arquivo em templates/embalagens, sem .yaml");
const Item = z.object({ id: z.string().regex(/^[0-9a-f]{8}$/), titulo: z.string().min(1).max(100), texto_capa: z.string().min(1), tags: z.array(z.string()).optional(), credito: z.string().optional() });
const itens = z.array(Item).parse(parse(await fs.readFile(`templates/embalagens/${nome}.yaml`, "utf8")));
const db = supabaseServico();

for (const novo of itens) {
  const { data: vs } = await db.from("videos").select("id, canal_id, status, youtube_video_id, publicar_em, metadados, capa_caminho").gte("id", `${novo.id}-0000-0000-0000-000000000000`).lte("id", `${novo.id}-ffff-ffff-ffff-ffffffffffff`).limit(1);
  const v = vs?.[0];
  // Logo depois da estreia o app ainda pode mostrar "agendado".
  const noAr = v?.status === "publicado" || (v?.status === "agendado" && new Date(v.publicar_em) <= new Date());
  if (!v?.youtube_video_id || !noAr) throw new Error(`${novo.id}: não é um vídeo publicado (${v?.status ?? "não achei"})`);
  const { data: s } = await db.from("canais_segredos").select("youtube_refresh_token").eq("canal_id", v.canal_id).maybeSingle();
  const acesso = await yt.accessToken(s?.youtube_refresh_token as string);
  const api = async (caminho: string, init?: RequestInit) => {
    const r = await fetch(`https://www.googleapis.com/youtube/v3/${caminho}`, { ...init, headers: { authorization: `Bearer ${acesso}`, "content-type": "application/json" } });
    const j = await r.json();
    if (!r.ok) throw new Error(`YouTube ${r.status}: ${j.error?.message ?? ""}`.slice(0, 200));
    return j;
  };
  const ler = async () => (await api(`videos?part=snippet&id=${v.youtube_video_id}`)).items?.[0]?.snippet;
  const antes = await ler();
  if (!antes) throw new Error(`${novo.id}: não achei no YouTube`);
  const credito = novo.credito && !antes.description.includes(novo.credito) ? `\n\nImagem da capa: ${novo.credito}` : "";
  const description = `${antes.description.trimEnd()}${credito}`;
  if (description.length > 5000) throw new Error(`${novo.id}: descrição longa demais`);
  const tags = [...new Set([...(novo.tags ?? []), ...(antes.tags ?? [])])];
  console.log(`EMB ${novo.id} "${antes.title}" -> "${novo.titulo}" | descrição ${antes.description.length} -> ${description.length} | tags ${antes.tags?.length ?? 0} -> ${tags.length}`);
  if (modo !== "aplicar") continue;

  const meta = (v.metadados ?? {}) as Record<string, unknown>;
  const { data: capaAtual } = await db.storage.from("capas").download(String(v.capa_caminho));
  if (!capaAtual) throw new Error(`${novo.id}: não consegui ler a capa atual, então não troco`);
  const guardada = `${v.canal_id}/antes/${v.id}-${Date.now()}.jpg`;
  const copia = await db.storage.from("capas").upload(guardada, Buffer.from(await capaAtual.arrayBuffer()), { contentType: "image/jpeg" });
  if (copia.error) throw new Error(`cópia da capa: ${copia.error.message}`);

  const { categoryId, defaultLanguage, defaultAudioLanguage } = antes;
  await api("videos?part=snippet", { method: "PUT", body: JSON.stringify({ id: v.youtube_video_id, snippet: { title: novo.titulo, description, tags, categoryId, defaultLanguage, defaultAudioLanguage } }) });
  const arquivo = `templates/embalagens/${novo.id}.jpg`;
  await yt.definirCapa(acesso, v.youtube_video_id, arquivo);
  const caminho = `${v.canal_id}/${v.id}.jpg`;
  const envio = await db.storage.from("capas").upload(caminho, await fs.readFile(arquivo), { contentType: "image/jpeg", upsert: true });
  if (envio.error) throw new Error(`capa no app: ${envio.error.message}`);
  const embalagem_anterior = meta.embalagem_anterior ?? { titulo: antes.title, descricao: antes.description, tags: antes.tags, texto_capa: meta.texto_capa, capa: guardada, trocada_em: new Date().toISOString() };
  const { error } = await db.from("videos").update({ metadados: { ...meta, titulo: novo.titulo, descricao: description, tags, texto_capa: novo.texto_capa, embalagem_anterior }, capa_caminho: caminho }).eq("id", v.id);
  if (error) throw new Error(`app: ${error.message}`);
  console.log(`EMB   no ar: "${(await ler())?.title}" | capa enviada | anterior guardada em ${guardada}`);
}
