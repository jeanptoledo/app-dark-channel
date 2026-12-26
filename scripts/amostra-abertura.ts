/**
 * Material para montar uma amostra de abertura fora do vídeo: o começo da prévia, as imagens limpas das cenas pedidas e o
 * tempo de cada palavra da introdução. Só lê; não muda nada no vídeo. Sai no log em base64 (linhas "ARQ nome base64").
 * Uso: npx tsx scripts/amostra-abertura.ts 14dec2c7 40 2,14,40   (id, segundos do começo, cenas contadas a partir de 1)
 */
import { execFileSync } from "node:child_process";
import fs from "node:fs/promises";
import path from "node:path";
import { supabaseServico } from "../src/lib/core/banco";

const db = supabaseServico();
const [p = "", seg = "40", cenas = ""] = process.argv.slice(2);
const { data: vs } = await db.from("videos").select("id, canal_id").gte("id", `${p}-0000-0000-0000-000000000000`).lte("id", `${p}-ffff-ffff-ffff-ffffffffffff`).limit(1);
const v = vs?.[0];
if (!v) throw new Error("vídeo não encontrado");
const { data: blob, error } = await db.storage.from("previas").download(`${v.canal_id}/${v.id}.mp4`);
if (!blob) throw new Error(error?.message ?? "prévia não encontrada");
const ff = (...a: string[]) => execFileSync("ffmpeg", ["-y", "-loglevel", "error", ...a]);
const enviar = async (nome: string, f: string) => {
  for (const parte of (await fs.readFile(f)).toString("base64").match(/.{1,4000}/g) ?? []) console.log(`ARQ ${nome} ${parte}`);
};
await fs.writeFile("/tmp/previa.mp4", Buffer.from(await blob.arrayBuffer()));
ff("-i", "/tmp/previa.mp4", "-t", seg, "-vf", "scale=1280:-2", "-c:v", "libx264", "-preset", "veryfast", "-crf", "23", "-c:a", "aac", "-b:a", "160k", "/tmp/comeco.mp4");
await enviar("comeco.mp4", "/tmp/comeco.mp4");

const pasta = path.join("saida", v.id);
const nomes = await fs.readdir(pasta).catch(() => [] as string[]);
console.log(`PASTA ${nomes.length} arquivos`);
for (const f of nomes.filter((x) => /^(cena-00[0-5].*|titulo)\.(mp3|wav)$/.test(x)).sort()) {
  console.log(`DUR ${f} ${execFileSync("ffprobe", ["-v", "error", "-show_entries", "format=duration", "-of", "csv=p=0", path.join(pasta, f)]).toString().trim()}`);
}
for (const f of nomes.filter((x) => /^cena-00[0-4]\.mp3\.tempos\.json$/.test(x)).sort()) console.log(`TEMPOS ${f} ${(await fs.readFile(path.join(pasta, f), "utf8")).replace(/\s+/g, " ")}`);
for (const c of cenas.split(",").filter(Boolean).map(Number)) {
  const f = path.join(pasta, `cena-${String(c - 1).padStart(3, "0")}.jpg`);
  if (!nomes.includes(path.basename(f))) { console.log(`SEM IMAGEM ${c}`); continue; }
  ff("-i", f, "-vf", "scale='min(1600,iw)':-2", "-q:v", "4", "/tmp/c.jpg");
  await enviar(`c${c}.jpg`, "/tmp/c.jpg");
}
