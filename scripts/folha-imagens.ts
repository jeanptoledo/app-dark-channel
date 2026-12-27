/**
 * Folha de contato de imagens da internet (uma por linha do arquivo, "url"), para olhar as figuras antes de usar num vídeo.
 * Sai no log em base64 (linhas "B64 "). "commons:Nome do arquivo.jpg" usa o Wikimedia Commons.
 * "commons:Arquivo.jpg#recorte=0.3,0.4,0.32,0.32" pega o original e mostra só esse pedaço (x, y, largura e altura, de 0 a 1).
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
// "busca:termos" vira os arquivos que a busca do Commons acha (até 8 por busca).
for (let k = 0; k < urls.length; k++) {
  if (!urls[k].startsWith("busca:")) continue;
  const u = new URL("https://commons.wikimedia.org/w/api.php");
  u.search = new URLSearchParams({ action: "query", format: "json", list: "search", srnamespace: "6", srlimit: "8", srsearch: `${urls[k].slice(6)} filetype:bitmap` }).toString();
  const j = (await (await fetch(u, { headers: UA })).json()) as { query?: { search?: { title: string }[] } };
  const achados = (j.query?.search ?? []).map((x) => `commons:${x.title.slice(5)}`).filter((x) => !urls.includes(x));
  urls.splice(k, 1, ...achados);
  k += achados.length - 1;
}
const dir = await fs.mkdtemp(path.join(os.tmpdir(), "folha-"));
let n = 0;
for (const [k, linha] of urls.entries()) {
  const [u, recorte] = linha.split("#recorte=");
  const r4 = recorte?.split(",").map(Number);
  const url = u.startsWith("commons:") ? `https://commons.wikimedia.org/wiki/Special:FilePath/${encodeURIComponent(u.slice(8))}${r4 ? "" : "?width=1920"}` : u;
  const r = await fetch(url, { headers: UA, signal: AbortSignal.timeout(60_000) }).catch((e) => e as Error);
  if (r instanceof Error || !r.ok) { console.log(`FI ${k + 1} falhou (${r instanceof Error ? r.message : r.status}): ${u.slice(-170)}`); continue; }
  if (u.startsWith("commons:")) {
    const m = new URL("https://commons.wikimedia.org/w/api.php");
    m.search = new URLSearchParams({ action: "query", format: "json", prop: "imageinfo", iiprop: "extmetadata", titles: `File:${u.slice(8)}` }).toString();
    const j = (await (await fetch(m, { headers: UA })).json().catch(() => ({}))) as { query?: { pages?: Record<string, { imageinfo?: { extmetadata?: Record<string, { value: string }> }[] }> } };
    const e = Object.values(j.query?.pages ?? {})[0]?.imageinfo?.[0]?.extmetadata ?? {};
    const x = (c: string) => String(e[c]?.value ?? "-").replace(/<[^>]+>/g, "").replace(/\s+/g, " ").trim().slice(0, 140);
    console.log(`LI ${k + 1} ${x("LicenseShortName")} | ${x("Artist")} | ${x("ImageDescription")}`);
  }
  const f = path.join(dir, `${k}.orig`);
  await fs.writeFile(f, Buffer.from(await r.arrayBuffer()));
  const dim = await executar("ffprobe", ["-v", "error", "-select_streams", "v:0", "-show_entries", "stream=width,height", "-of", "csv=p=0", f]).catch(() => "?");
  console.log(`FI ${k + 1} ${String(dim).trim()} ${u.slice(-170)}`);
  await executar("ffmpeg", ["-y", "-loglevel", "error", "-i", f, "-frames:v", "1", "-vf", `${r4 ? `crop=iw*${r4[2]}:ih*${r4[3]}:iw*${r4[0]}:ih*${r4[1]},` : ""}scale=${L}:${Math.round(L * 0.75)}:force_original_aspect_ratio=decrease,pad=${L}:${Math.round(L * 0.75)}:(ow-iw)/2:(oh-ih)/2:gray,drawtext=text='${k + 1}':x=6:y=6:fontsize=30:fontcolor=yellow:box=1:boxcolor=black,format=rgb24`, path.join(dir, `q-${String(n++).padStart(3, "0")}.png`)]);
  await new Promise((ok) => setTimeout(ok, 700));
}
if (n) {
  const saida = path.join(dir, "folha.jpg");
  await executar("ffmpeg", ["-y", "-loglevel", "error", "-i", path.join(dir, "q-%03d.png"), "-frames:v", "1", "-vf", `tile=${C}x${Math.ceil(n / C)}`, "-q:v", "5", saida]);
  for (const l of (await fs.readFile(saida)).toString("base64").match(/.{1,3000}/g) ?? []) console.log(`B64 ${l}`);
}
