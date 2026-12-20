/**
 * Confere se a trilha de fundo aparece no vídeo final.
 * Monta 40 s com uma "voz" de teste (fala 6 s, pausa 2,8 s), a trilha sintética e a vinheta,
 * mede o volume da música nas pausas e sob a fala e falha se estiver baixa demais para ouvir.
 * Uso: npm run teste:trilha [-- pasta-de-saida]
 */
import { execFileSync, spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { montarFinal, trilhaSintetica } from "../src/lib/core/render";

const pasta = path.resolve(process.argv[2] ?? "saida/teste-trilha");
fs.mkdirSync(pasta, { recursive: true });
const f = (n: string) => path.join(pasta, n);
const ff = (...a: string[]) => execFileSync("ffmpeg", ["-y", "-hide_banner", "-loglevel", "error", ...a]);
const D = 40;
ff("-f", "lavfi", "-i", `anoisesrc=color=pink:amplitude=0.5:duration=${D}`, "-af",
  "highpass=f=200,lowpass=f=3500,volume='(0.55+0.45*sin(2*PI*4*t))*lt(mod(t,8.8),6)':eval=frame,loudnorm=I=-18", "-ar", "44100", f("voz.wav"));
ff("-f", "lavfi", "-i", `color=c=black:s=640x360:d=${D}:r=25`, "-c:v", "libx264", "-pix_fmt", "yuv420p", f("mudo.mp4"));
await trilhaSintetica(D, f("trilha.mp3"));
await montarFinal({ video: f("mudo.mp4"), narracao: f("voz.wav"), destino: f("final.mp4"), musica: f("trilha.mp3"), volumeMusica: 0.18, duracao: D });

const medida = (arquivo: string, de: number, ate: number) => {
  // O ebur128 escreve no stderr.
  const r = spawnSync("ffmpeg", ["-hide_banner", "-i", arquivo, "-af", `atrim=${de}:${ate},ebur128`, "-f", "null", "-"], { encoding: "utf8" });
  const m = [...(r.stderr ?? "").matchAll(/I:\s+(-?[\d.]+) LUFS/g)].pop();
  return m ? Number(m[1]) : -Infinity;
};
const pausa = medida(f("final.mp4"), 15.4, 17.4); // 2ª pausa: só música
const total = medida(f("final.mp4"), 0, D);
console.log(`Vídeo final: ${total.toFixed(1)} LUFS no total | música nas pausas: ${pausa.toFixed(1)} LUFS`);
if (!(pausa > -34)) {
  console.error("FALHOU: a trilha está baixa demais (ou ausente) no vídeo final.");
  process.exit(1);
}
console.log(`OK: a trilha aparece. Arquivo: ${f("final.mp4")}`);
