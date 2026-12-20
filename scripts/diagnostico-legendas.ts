/**
 * Confere se cada legenda tem voz por baixo: remonta a narração do vídeo (cache) como a produção faz
 * e lista as legendas que caem em silêncio. Uso: npx tsx scripts/diagnostico-legendas.ts <id>
 */
import fs from "node:fs";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { supabaseServico } from "../src/lib/core/banco";
import { comPausaNoInicio, duracao, juntarAudios } from "../src/lib/core/render";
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
if (caps.length >= 2) for (const c of caps) { const p = path.join(pasta, `diag-${pad(c.i)}-pausa.wav`); await comPausaNoInicio(audios[c.i], 2.8, p); audios[c.i] = p; pausas[c.i] = 2.8; }
const dur = await Promise.all(audios.map(duracao));
const narr = path.join(pasta, "diag-narracao.wav");
await juntarAudios(audios, narr);
console.log(`soma das cenas ${dur.reduce((a, b) => a + b, 0).toFixed(2)} s; narração junta ${(await duracao(narr)).toFixed(2)} s`);
// Envelope: RMS a cada 50 ms.
const raw = spawnSync("ffmpeg", ["-v", "error", "-i", narr, "-ac", "1", "-ar", "8000", "-f", "s16le", "-"], { maxBuffer: 1 << 30 }).stdout as Buffer;
const amostras = new Int16Array(raw.buffer, raw.byteOffset, Math.floor(raw.length / 2));
const rms = (de: number, ate: number) => { let s = 0, n = 0; for (let k = Math.floor(de * 8000); k < Math.min(amostras.length, ate * 8000); k++) { s += amostras[k] ** 2; n++; } return n ? 20 * Math.log10(Math.sqrt(s / n) / 32768 + 1e-9) : -120; };
let t = 0;
let ruins = 0;
roteiro.cenas.forEach((c, i) => {
  const ini = t + pausas[i], fim = t + dur[i];
  const nivel = rms(ini, fim);
  const antes = pausas[i] ? rms(t, ini) : null;
  const mmss = (s: number) => `${Math.floor(s / 60)}:${(s % 60).toFixed(1).padStart(4, "0")}`;
  const flag = nivel < -40 ? " <<< SILÊNCIO" : "";
  if (i < 6 || pausas[i] || flag) console.log(`cena ${i + 1} ${mmss(ini)}-${mmss(fim)} voz ${nivel.toFixed(1)} dB${antes !== null ? ` | pausa ${antes.toFixed(1)} dB` : ""}${flag} | ${c.narracao.slice(0, 60)}`);
  if (flag) ruins++;
  t += dur[i];
});
console.log(`cenas sem voz onde há legenda: ${ruins}`);
