/** Mostra quadros de um Short da prévia (ou do vídeo inteiro, com o número 0) (folha de contato em base64 no log), para conferir margens. "2-novo" mostra a troca à espera do OK. Uso: npx tsx scripts/quadros-short.ts 6d9e88a6:1 */
import { execFileSync } from "node:child_process";
import fs from "node:fs/promises";
import { supabaseServico } from "../src/lib/core/banco";

const db = supabaseServico();
const [p = "", n = "1", trecho = ""] = (process.argv[2] ?? "").trim().split(":");
const { data: vs } = await db.from("videos").select("id, canal_id").gte("id", `${p}-0000-0000-0000-000000000000`).lte("id", `${p}-ffff-ffff-ffff-ffffffffffff`).limit(1);
const v = vs?.[0];
if (!v) throw new Error("vídeo não encontrado");
const { data: blob, error } = await db.storage.from("previas").download(n === "0" ? `${v.canal_id}/${v.id}.mp4` : `${v.canal_id}/${v.id}-short-${n.replace(/[^\w-]/g, "")}.mp4`);
if (!blob) throw new Error(error?.message ?? "Short não encontrado");
await fs.writeFile("/tmp/short.mp4", Buffer.from(await blob.arrayBuffer()));
// ":0-4" no fim mostra 12 quadros só do segundo 0 ao 4.
if (/^[\d.]+-[\d.]+$/.test(trecho)) {
  const [a, b] = trecho.split("-");
  execFileSync("ffmpeg", ["-y", "-loglevel", "error", "-ss", a, "-to", b, "-i", "/tmp/short.mp4", "-an", "/tmp/trecho.mp4"]);
  await fs.rename("/tmp/trecho.mp4", "/tmp/short.mp4");
}
const seg = Number(execFileSync("ffprobe", ["-v", "error", "-show_entries", "format=duration", "-of", "csv=p=0", "/tmp/short.mp4"]).toString());
execFileSync("ffmpeg", ["-y", "-loglevel", "error", "-i", "/tmp/short.mp4", "-vf", n === "0" && trecho ? `fps=${(12 / seg).toFixed(4)},scale=480:-1,tile=3x4` : n === "0" ? `fps=${(120 / seg).toFixed(4)},scale=240:-1,tile=10x12` : `fps=${(12 / seg).toFixed(4)},scale=300:-1,tile=6x2`, "-frames:v", "1", "-q:v", "5", "/tmp/folha.jpg"]);
console.log(`QUADROS ${seg.toFixed(1)} s`);
for (const parte of (await fs.readFile("/tmp/folha.jpg")).toString("base64").match(/.{1,2000}/g) ?? []) console.log(`B64 ${parte}`);
