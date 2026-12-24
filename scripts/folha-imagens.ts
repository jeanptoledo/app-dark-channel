/**
 * Folha de contato de imagens da internet (uma por linha do arquivo, "url"), para olhar as figuras antes de usar num vídeo.
 * Sai no log em base64 (linhas "B64 "). "commons:Nome do arquivo.jpg" usa o Wikimedia Commons.
 * Uso: npx tsx scripts/folha-imagens.ts templates/acervos/lista.txt [largura=640] [colunas=3]
 */
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { executar } from "../src/lib/core/processo";

const [arquivo = "", larg = "640", cols = "3"] = process.argv.slice(2);
const L = Number(larg), C = Number(cols);
const UA = { "user-agent": "DarkStudioBot/1.0 (https://github.com/jeanptoledo/app-dark-channel) node-fetch" };
const urls = (await fs.readFile(arquivo, "utf8")).split("\n").map((x) => x.trim()).filter((x) => x && !x.startsWith("#"));
const dir = await fs.mkdtemp(path.join(os.tmpdir(), "folha-"));
let n = 0;
for (const [k, u] of urls.entries()) {
  const url = u.startsWith("commons:") ? `https://commons.wikimedia.org/wiki/Special:FilePath/${encodeURIComponent(u.slice(8))}?width=1920` : u;
  const r = await fetch(url, { headers: UA, signal: AbortSignal.timeout(60_000) }).catch((e) => e as Error);
  if (r instanceof Error || !r.ok) { console.log(`FI ${k + 1} falhou (${r instanceof Error ? r.message : r.status}): ${u.slice(-90)}`); continue; }
  const f = path.join(dir, `${k}.orig`);
  await fs.writeFile(f, Buffer.from(await r.arrayBuffer()));
  const dim = await executar("ffprobe", ["-v", "error", "-select_streams", "v:0", "-show_entries", "stream=width,height", "-of", "csv=p=0", f]).catch(() => "?");
  console.log(`FI ${k + 1} ${String(dim).trim()} ${u.slice(-90)}`);
  await executar("ffmpeg", ["-y", "-loglevel", "error", "-i", f, "-frames:v", "1", "-vf", `scale=${L}:${Math.round(L * 0.75)}:force_original_aspect_ratio=decrease,pad=${L}:${Math.round(L * 0.75)}:(ow-iw)/2:(oh-ih)/2:gray,drawtext=text='${k + 1}':x=6:y=6:fontsize=30:fontcolor=yellow:box=1:boxcolor=black`, path.join(dir, `q-${String(n++).padStart(3, "0")}.png`)]);
  await new Promise((ok) => setTimeout(ok, 700));
}
if (n) {
  const saida = path.join(dir, "folha.jpg");
  await executar("ffmpeg", ["-y", "-loglevel", "error", "-i", path.join(dir, "q-%03d.png"), "-frames:v", "1", "-vf", `tile=${C}x${Math.ceil(n / C)}`, "-q:v", "5", saida]);
  for (const l of (await fs.readFile(saida)).toString("base64").match(/.{1,3000}/g) ?? []) console.log(`B64 ${l}`);
}
