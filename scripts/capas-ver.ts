/** Mostra as capas atuais numa folha só, na ordem das estreias (base64 no log). Só leitura. Uso: relatorio conferir-canal:capas (ou conferir-canal:capa:ID8, uma só no tamanho original; conferir-canal:capa:todas, todas no tamanho original; conferir-canal:capa:publicadas, as dos vídeos no ar) */
import sharp from "sharp";
import { supabaseServico } from "../src/lib/core/banco";

const db = supabaseServico();
const uma = process.argv[2];
const { data: vs } = await db.from("videos").select("id, titulo, status, youtube_video_id, publicar_em, capa_caminho, metadados").in("status", uma === "publicadas" ? ["publicado"] : ["agendado", "publicando", "aguardando_ok"]).order("publicar_em", { ascending: true });
const enviar = async (b: Buffer) => {
  for (const l of b.toString("base64").match(/.{1,3000}/g) ?? []) await new Promise((ok) => process.stdout.write(`B64 ${l}\n`, ok));
};
if (uma === "todas" || uma === "publicadas") {
  for (const v of vs ?? []) {
    const { data } = await db.storage.from("capas").download(String(v.capa_caminho));
    if (!data) continue;
    console.log(`ORIG ${v.id.slice(0, 8)}`);
    console.log(`CAP ${v.id.slice(0, 8)} ${v.youtube_video_id} ${v.publicar_em} | ${(v.metadados as { texto_capa?: string } | null)?.texto_capa} | ${v.titulo}`);
    await enviar(Buffer.from(await data.arrayBuffer()));
  }
  process.exit(0);
}
if (uma) {
  const v = vs?.find((x) => x.id.startsWith(uma));
  const { data } = v ? await db.storage.from("capas").download(String(v.capa_caminho)) : { data: null };
  if (!data) throw new Error("capa não encontrada");
  await enviar(Buffer.from(await data.arrayBuffer()));
  process.exit(0);
}
const LARG = 640, ALT = 360, COLUNAS = 3;
const pecas: { input: Buffer; left: number; top: number }[] = [];
for (const v of vs ?? []) {
  const { data } = await db.storage.from("capas").download(String(v.capa_caminho));
  console.log(`CAP ${pecas.length + 1} ${v.id.slice(0, 8)} ${v.publicar_em} ${v.status} | ${(v.metadados as { texto_capa?: string } | null)?.texto_capa} | ${v.titulo}${data ? "" : " | SEM CAPA"}`);
  const input = data ? await sharp(Buffer.from(await data.arrayBuffer())).resize(LARG, ALT, { fit: "cover" }).toBuffer() : await sharp({ create: { width: LARG, height: ALT, channels: 3, background: "#000" } }).jpeg().toBuffer();
  pecas.push({ input, left: (pecas.length % COLUNAS) * LARG, top: Math.floor(pecas.length / COLUNAS) * ALT });
}
const folha = await sharp({ create: { width: LARG * COLUNAS, height: ALT * Math.ceil(pecas.length / COLUNAS), channels: 3, background: "#000" } }).composite(pecas).jpeg({ quality: 82 }).toBuffer();
await enviar(folha);
