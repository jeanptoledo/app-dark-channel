/** Devolve no log o som da prévia do vídeo (base64, mono), inteiro ou só um trecho, para investigar a voz. Uso: npx tsx scripts/ouvir-trecho.ts b2619885[:128-146]. Pelo relatório: quadros-short:b2619885:som[:128-146] */
import { execFileSync } from "node:child_process";
import fs from "node:fs/promises";
import { supabaseServico } from "../src/lib/core/banco";

const db = supabaseServico();
const [p = "", trecho = ""] = (process.argv[2] ?? "").trim().split(":");
if (!/^[0-9a-f]{8}$/.test(p)) throw new Error("diga os 8 primeiros caracteres do vídeo");
const { data: vs } = await db.from("videos").select("id, canal_id").gte("id", `${p}-0000-0000-0000-000000000000`).lte("id", `${p}-ffff-ffff-ffff-ffffffffffff`).limit(1);
const v = vs?.[0];
if (!v) throw new Error("vídeo não encontrado");
const { data: blob, error } = await db.storage.from("previas").download(`${v.canal_id}/${v.id}.mp4`);
if (!blob) throw new Error(error?.message ?? "prévia não encontrada");
await fs.writeFile("/tmp/previa.mp4", Buffer.from(await blob.arrayBuffer()));
const [a, b] = trecho.split("-");
execFileSync("ffmpeg", ["-y", "-loglevel", "error", ...(b ? ["-ss", a, "-to", b] : []), "-i", "/tmp/previa.mp4", "-vn", "-ac", "1", "-b:a", "64k", "/tmp/trecho.mp3"]);
for (const parte of (await fs.readFile("/tmp/trecho.mp3")).toString("base64").match(/.{1,2000}/g) ?? []) console.log(`B64 ${parte}`);
