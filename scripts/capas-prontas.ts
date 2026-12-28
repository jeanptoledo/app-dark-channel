/**
 * Troca só a capa (e o texto dela) por uma pronta em templates/embalagens/<id8>.jpg, com o OK do Jean. Não mexe na descrição.
 * Com "titulo", também põe no vídeo o título do roteiro aprovado (só em vídeo que ainda não está no YouTube).
 * Vídeo que já está no YouTube recebe a capa lá também; os outros sobem com ela. A anterior fica em capas/<canal>/antes/.
 * Uso: relatorio conferir-canal:capas:ARQUIVO[:aplicar]   (sem "aplicar", só mostra)
 */
import fs from "node:fs/promises";
import { parse } from "yaml";
import { z } from "zod";
import { supabaseServico } from "../src/lib/core/banco";
import * as yt from "../src/lib/integracoes/youtube";

const [nome = "", modo = ""] = (process.argv[2] ?? "").trim().split(":");
if (!/^[a-z0-9-]+$/.test(nome)) throw new Error("Informe o nome do arquivo em templates/embalagens, sem .yaml");
const itens = z.array(z.object({ id: z.string().regex(/^[0-9a-f]{8}$/), texto_capa: z.string().min(1), titulo: z.string().min(1).max(100).optional() }).strict()).parse(parse(await fs.readFile(`templates/embalagens/${nome}.yaml`, "utf8")));
const db = supabaseServico();

for (const novo of itens) {
  const { data: vs } = await db.from("videos").select("id, canal_id, status, youtube_video_id, metadados, capa_caminho").gte("id", `${novo.id}-0000-0000-0000-000000000000`).lte("id", `${novo.id}-ffff-ffff-ffff-ffffffffffff`).limit(1);
  const v = vs?.[0];
  if (!v || !["publicado", "agendado", "publicando", "aguardando_ok"].includes(v.status)) throw new Error(`${novo.id}: não achei ou está em produção (${v?.status})`);
  const arquivo = `templates/embalagens/${novo.id}.jpg`;
  const imagem = await fs.readFile(arquivo);
  const meta = (v.metadados ?? {}) as Record<string, unknown>;
  console.log(`CAP ${novo.id} ${v.status} ${v.youtube_video_id ? "no YouTube" : "só no app"} | ${meta.texto_capa} -> ${novo.texto_capa}`);
  if (novo.titulo && v.youtube_video_id) throw new Error(`${novo.id}: já está no YouTube, troque o título com embalagem-publicada`);
  if (novo.titulo) console.log(`CAP   título: ${meta.titulo} -> ${novo.titulo}`);
  if (modo !== "aplicar") continue;
  const { data: atual } = await db.storage.from("capas").download(String(v.capa_caminho));
  if (!atual) throw new Error(`${novo.id}: não consegui ler a capa atual, então não troco`);
  const guardada = `${v.canal_id}/antes/${v.id}-${Date.now()}.jpg`;
  const copia = await db.storage.from("capas").upload(guardada, Buffer.from(await atual.arrayBuffer()), { contentType: "image/jpeg" });
  if (copia.error) throw new Error(`cópia da capa: ${copia.error.message}`);
  if (v.youtube_video_id) {
    const { data: s } = await db.from("canais_segredos").select("youtube_refresh_token").eq("canal_id", v.canal_id).maybeSingle();
    await yt.definirCapa(await yt.accessToken(s?.youtube_refresh_token as string), v.youtube_video_id, arquivo);
  }
  const caminho = `${v.canal_id}/${v.id}.jpg`;
  const envio = await db.storage.from("capas").upload(caminho, imagem, { contentType: "image/jpeg", upsert: true });
  if (envio.error) throw new Error(`capa no app: ${envio.error.message}`);
  const { error } = await db.from("videos").update({ metadados: { ...meta, texto_capa: novo.texto_capa, ...(novo.titulo ? { titulo: novo.titulo } : {}) }, capa_caminho: caminho }).eq("id", v.id);
  if (error) throw new Error(`app: ${error.message}`);
  console.log(`CAP   trocada; anterior em ${guardada}`);
}
