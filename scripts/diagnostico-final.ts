/**
 * Remonta o áudio final de um vídeo do cache (narração + trilha + vinhetas, como montarFinal faz)
 * e confere, cena a cena, se a voz continua audível no arquivo final. Uso: npx tsx scripts/diagnostico-final.ts <id>
 */
import path from "node:path";
import { spawnSync, execFileSync } from "node:child_process";
import fs from "node:fs";
import { supabaseServico } from "../src/lib/core/banco";
import { comPausaNoInicio, duracao, faixaDeVinhetas, juntarAudios, montarFinal, trilhaSintetica, vinhetaSintetica } from "../src/lib/core/render";
import type { Roteiro } from "../src/lib/core/tipos";

const prefixo = process.argv[2] ?? "";
const { data: videos } = await supabaseServico().from("videos").select("id, roteiro").order("criado_em", { ascending: false }).limit(50);
const v = (videos ?? []).find((x) => String(x.id).startsWith(prefixo))!;
const roteiro = v.roteiro as Roteiro;
const pasta = path.join("saida", v.id);
const pad = (i: number) => String(i).padStart(3, "0");
const caps = roteiro.cenas.map((c, i) => ({ i, t: (c.capitulo ?? "").trim() })).filter((c) => c.t && (c.i === 0 || (roteiro.cenas[c.i - 1].capitulo ?? "").trim() !== c.t));
const audios = roteiro.cenas.map((_, i) => path.join(pasta, `cena-${pad(i)}.mp3`));
const pausas = audios.map(() => 0);
for (const c of caps) { const p = path.join(pasta, `diag-${pad(c.i)}-pausa.wav`); await comPausaNoInicio(audios[c.i], 2.8, p); audios[c.i] = p; pausas[c.i] = 2.8; }
const dur = await Promise.all(audios.map(duracao));
const total = dur.reduce((a, b) => a + b, 0);
const narr = path.join(pasta, "diag-narracao.wav");
await juntarAudios(audios, narr);
const trilha = path.join(pasta, "diag-trilha.mp3");
await trilhaSintetica(total, trilha);
const vinheta = path.join(pasta, "diag-vinheta.wav");
await vinhetaSintetica(vinheta);
const inicios: number[] = [];
dur.reduce((acc, d) => (inicios.push(acc), acc + d), 0);
const efeitos = path.join(pasta, "diag-vinhetas.wav");
await faixaDeVinhetas(vinheta, caps.map((c) => inicios[c.i]), total, efeitos);
const mudo = path.join(pasta, "diag-mudo.mp4");
execFileSync("ffmpeg", ["-y", "-loglevel", "error", "-f", "lavfi", "-i", `color=c=black:s=320x180:r=10:d=${total.toFixed(2)}`, "-c:v", "libx264", "-preset", "ultrafast", "-pix_fmt", "yuv420p", mudo]);
const final = path.join(pasta, "diag-final.mp4");
await montarFinal({ video: mudo, narracao: narr, destino: final, musica: trilha, volumeMusica: 0.18, duracao: total, efeitos });
console.log(`narração ${total.toFixed(2)} s; final ${(await duracao(final)).toFixed(2)} s`);

const env = (f: string) => {
  const raw = spawnSync("ffmpeg", ["-v", "error", "-i", f, "-ac", "1", "-ar", "8000", "-f", "s16le", "-"], { maxBuffer: 1 << 30 }).stdout as Buffer;
  return new Int16Array(raw.buffer, raw.byteOffset, Math.floor(raw.length / 2));
};
const a = env(narr), b = env(final);
const rms = (x: Int16Array, de: number, ate: number) => { let s = 0, n = 0; for (let k = Math.floor(de * 8000); k < Math.min(x.length, ate * 8000); k++) { s += x[k] ** 2; n++; } return n ? 20 * Math.log10(Math.sqrt(s / n) / 32768 + 1e-9) : -120; };
let t = 0, ruins = 0;
roteiro.cenas.forEach((c, i) => {
  const ini = t + pausas[i], fim = t + dur[i];
  // Fala pura vs. final: a música soma um pouco; se o final ficar bem abaixo da fala, a voz sumiu.
  const nv = rms(a, ini, fim), fv = rms(b, ini, fim);
  const flag = fv < nv - 6 ? " <<< VOZ SUMIU" : "";
  if (i < 5 || pausas[i] || flag) console.log(`cena ${i + 1} ${ini.toFixed(1)}-${fim.toFixed(1)} s | fala ${nv.toFixed(1)} dB | final ${fv.toFixed(1)} dB${flag}`);
  if (flag) ruins++;
  t += dur[i];
});
// Janelas de 1 s no começo, para ver cortes curtos.
const linha: string[] = [];
for (let s = 0; s < 60; s++) linha.push(`${s}:${(rms(b, s, s + 1) - rms(a, s, s + 1)).toFixed(0)}`);
console.log(`final menos fala, por segundo (0-60 s): ${linha.join(" ")}`);
console.log(`cenas com voz sumida: ${ruins}`);
fs.rmSync(mudo, { force: true });
