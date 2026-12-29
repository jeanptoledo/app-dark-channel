/** Mostra quadros de um Short da prévia (ou do vídeo inteiro, com o número 0) (folha de contato em base64 no log), para conferir margens. "2-novo" mostra a troca à espera do OK. Uso: npx tsx scripts/quadros-short.ts 6d9e88a6:1 */
import { execFileSync, spawnSync } from "node:child_process";
import fs from "node:fs/promises";
import { supabaseServico } from "../src/lib/core/banco";

const db = supabaseServico();
const [p = "", n = "1", trecho = ""] = (process.argv[2] ?? "").trim().split(":");
// "ID,ID2:fim": os últimos 8 s de cada prévia, uma linha por vídeo, com a duração e o volume segundo a segundo.
if (n === "fim") {
  const ids = p.split(",");
  for (const [k, id] of ids.entries()) {
    const { data } = await db.from("videos").select("id, canal_id").gte("id", `${id}-0000-0000-0000-000000000000`).lte("id", `${id}-ffff-ffff-ffff-ffffffffffff`).limit(1);
    const { data: b, error } = await db.storage.from("previas").download(`${data![0].canal_id}/${data![0].id}.mp4`);
    if (error || !b) throw new Error(`${id}: ${error?.message}`);
    await fs.writeFile("/tmp/v.mp4", Buffer.from(await b.arrayBuffer()));
    const dur = Number(execFileSync("ffprobe", ["-v", "error", "-show_entries", "format=duration", "-of", "csv=p=0", "/tmp/v.mp4"]).toString());
    execFileSync("ffmpeg", ["-y", "-loglevel", "error", "-ss", String(dur - 8), "-i", "/tmp/v.mp4", "-vf", "fps=1,scale=240:135,tile=8x1", "-frames:v", "1", `/tmp/fim-${k}.png`]);
    const volumes = Array.from({ length: 8 }, (_, j) => spawnSync("ffmpeg", ["-ss", String(dur - 8 + j), "-t", "1", "-i", "/tmp/v.mp4", "-vn", "-af", "volumedetect", "-f", "null", "-"]).stderr.toString().match(/mean_volume: (\S+)/)?.[1]);
    console.log(`FIM ${id} ${dur.toFixed(1)} s | volume dos últimos 8 s: ${volumes.join(" ")}`);
  }
  execFileSync("ffmpeg", ["-y", "-loglevel", "error", ...ids.flatMap((_, k) => ["-i", `/tmp/fim-${k}.png`]), ...(ids.length > 1 ? ["-filter_complex", `vstack=inputs=${ids.length}`] : []), "-q:v", "4", "/tmp/folha.jpg"]);
  for (const parte of (await fs.readFile("/tmp/folha.jpg")).toString("base64").match(/.{1,2000}/g) ?? []) console.log(`B64 ${parte}`);
  process.exit(0);
}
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
