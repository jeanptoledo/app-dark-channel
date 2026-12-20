/** Diagnóstico da narração de um vídeo guardado no cache: durações e silêncios por cena. Uso: npx tsx scripts/diagnostico-audio.ts <id> */
import fs from "node:fs";
import path from "node:path";
import { spawnSync } from "node:child_process";

const prefixo = process.argv[2] ?? "";
const pasta = fs.readdirSync("saida").map((d) => path.join("saida", d)).find((d) => path.basename(d).startsWith(prefixo));
if (!pasta) throw new Error("pasta não está no cache");
const roda = (a: string[]) => spawnSync(a[0], a.slice(1), { encoding: "utf8" });
const arquivos = fs.readdirSync(pasta).filter((f) => /^cena-\d+(-pausa)?\.(mp3|wav)$/.test(f)).sort();
console.log("arquivo | ffprobe | decodificado | formato | silêncios >0,4 s");
let somaProbe = 0, somaReal = 0;
for (const f of arquivos) {
  const p = path.join(pasta, f);
  const probe = Number(roda(["ffprobe", "-v", "error", "-show_entries", "format=duration", "-of", "csv=p=0", p]).stdout);
  const fmt = roda(["ffprobe", "-v", "error", "-select_streams", "a:0", "-show_entries", "stream=sample_rate,channels,codec_name", "-of", "csv=p=0", p]).stdout.trim();
  const r = roda(["ffmpeg", "-hide_banner", "-i", p, "-af", "silencedetect=n=-45dB:d=0.4", "-f", "null", "-"]).stderr;
  const tempos = [...r.matchAll(/time=(\d+):(\d+):([\d.]+)/g)].pop();
  const real = tempos ? Number(tempos[1]) * 3600 + Number(tempos[2]) * 60 + Number(tempos[3]) : NaN;
  const sil = [...r.matchAll(/silence_start: ([\d.]+)[\s\S]*?silence_end: ([\d.]+)/g)].map((m) => `${Number(m[1]).toFixed(1)}-${Number(m[2]).toFixed(1)}`).join(" ");
  if (!f.includes("pausa")) { somaProbe += probe; somaReal += real; }
  if (arquivos.indexOf(f) < 14 || sil) console.log(`${f} | ${probe.toFixed(3)} | ${real.toFixed(3)} | ${fmt} | ${sil || "-"}`);
}
console.log(`soma ffprobe ${somaProbe.toFixed(2)} s, soma decodificado ${somaReal.toFixed(2)} s`);
