/** Mostra as capas atuais numa folha só, na ordem das estreias (base64 no log). Só leitura. Uso: relatorio conferir-canal:capas */
import sharp from "sharp";
import { supabaseServico } from "../src/lib/core/banco";

const db = supabaseServico();
const { data: vs } = await db.from("videos").select("id, titulo, status, publicar_em, capa_caminho, metadados").in("status", ["agendado", "publicando", "aguardando_ok"]).order("publicar_em", { ascending: true });
const LARG = 640, ALT = 360, COLUNAS = 3;
const pecas: { input: Buffer; left: number; top: number }[] = [];
for (const v of vs ?? []) {
  const { data } = await db.storage.from("capas").download(String(v.capa_caminho));
  console.log(`CAP ${pecas.length + 1} ${v.id.slice(0, 8)} ${v.publicar_em} ${v.status} | ${(v.metadados as { texto_capa?: string } | null)?.texto_capa} | ${v.titulo}${data ? "" : " | SEM CAPA"}`);
  const input = data ? await sharp(Buffer.from(await data.arrayBuffer())).resize(LARG, ALT, { fit: "cover" }).toBuffer() : await sharp({ create: { width: LARG, height: ALT, channels: 3, background: "#000" } }).jpeg().toBuffer();
  pecas.push({ input, left: (pecas.length % COLUNAS) * LARG, top: Math.floor(pecas.length / COLUNAS) * ALT });
}
const folha = await sharp({ create: { width: LARG * COLUNAS, height: ALT * Math.ceil(pecas.length / COLUNAS), channels: 3, background: "#000" } }).composite(pecas).jpeg({ quality: 82 }).toBuffer();
for (const l of folha.toString("base64").match(/.{1,3000}/g) ?? []) await new Promise((ok) => process.stdout.write(`B64 ${l}\n`, ok));
