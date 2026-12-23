/**
 * Relatório de um vídeo: custo por API, onde entram os clipes animados (minuto:segundo) e o começo do roteiro.
 * Usa a pasta de trabalho guardada no cache (saida/<id>) para medir os tempos. Não mostra segredos.
 * Uso: npx tsx scripts/relatorio.ts <início do id do vídeo>
 */
import fs from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { supabaseServico } from "../src/lib/core/banco";
import type { Roteiro } from "../src/lib/core/tipos";

const prefixo = process.argv[2] ?? "";
const db = supabaseServico();
const { data: videos } = await db.from("videos").select("id, titulo, roteiro, metadados, clipes, criado_em").order("criado_em", { ascending: false }).limit(50);
const v = (videos ?? []).find((x) => String(x.id).startsWith(prefixo));
if (!v) throw new Error(`Vídeo ${prefixo} não encontrado`);
const roteiro = v.roteiro as Roteiro;
console.log(`# ${(v.metadados as { titulo?: string } | null)?.titulo ?? v.titulo} (${v.id})`);

const { data: custos } = await db.from("custos").select("provedor, item, usd, quantidade, unidade").eq("video_id", v.id);
const grupos = new Map<string, { usd: number; qtd: number; unidade: string; n: number }>();
for (const c of custos ?? []) {
  const k = `${c.provedor} | ${c.item}`;
  const g = grupos.get(k) ?? { usd: 0, qtd: 0, unidade: c.unidade ?? "", n: 0 };
  g.usd += Number(c.usd);
  g.qtd += Number(c.quantidade ?? 0);
  g.n++;
  grupos.set(k, g);
}
console.log("\n## Custo");
for (const [k, g] of [...grupos].sort((a, b) => b[1].usd - a[1].usd)) console.log(`${k}: US$ ${g.usd.toFixed(4)} (${g.n} chamadas, ${g.qtd} ${g.unidade})`);
console.log(`TOTAL: US$ ${[...grupos.values()].reduce((a, g) => a + g.usd, 0).toFixed(4)}`);

const pasta = path.join("saida", v.id);
const dur = (f: string) => Number(execFileSync("ffprobe", ["-v", "error", "-show_entries", "format=duration", "-of", "default=nw=1:nk=1", f], { encoding: "utf8" }));
const pad = (i: number) => String(i).padStart(3, "0");
if (fs.existsSync(pasta)) {
  // Mesma regra da produção: pausa de 2,8 s antes de cada capítulo (se houver 2 ou mais).
  const caps = roteiro.cenas.map((c, i) => ({ i, t: (c.capitulo ?? "").trim() })).filter((c) => c.t && (c.i === 0 || (roteiro.cenas[c.i - 1].capitulo ?? "").trim() !== c.t));
  const comCap = caps.length >= 2;
  let t = 0;
  const inicio: number[] = [];
  roteiro.cenas.forEach((_, i) => {
    inicio.push(t);
    const mp3 = path.join(pasta, `cena-${pad(i)}.mp3`);
    const tit = path.join(pasta, "titulo.mp3");
    t += (fs.existsSync(mp3) ? dur(mp3) : 0) + (comCap && caps.some((c) => c.i === i) ? 2.8 : 0) + (i === 0 && fs.existsSync(tit) ? 3 + dur(tit) + 1 : 0);
  });
  const mmss = (s: number) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, "0")}`;
  console.log(`\n## Clipes animados (duração total ~${mmss(t)})`);
  const anim = fs.readdirSync(pasta).filter((f) => /^animado-\d+\.mp4$/.test(f));
  if (!anim.length) console.log("nenhum");
  for (const f of anim.sort()) {
    const i = Number(f.match(/\d+/)![0]);
    console.log(`cena ${i + 1}: ${mmss(inicio[i])} a ${mmss(inicio[i + 1] ?? t)} | ${roteiro.cenas[i].narracao.slice(0, 120)}`);
  }
  const comAnim = roteiro.cenas.map((c, i) => (c.animacao ? i : -1)).filter((i) => i >= 0);
  const fimAnim = (i: number) => inicio[i + (roteiro.cenas[i].animacao!.cenas_seguidas ?? 1)] ?? t;
  const longas = comAnim.filter((i) => roteiro.cenas[i].animacao!.tipo !== "ficha");
  const somaAnim = longas.reduce((a, i) => a + (fimAnim(i) - inicio[i]), 0);
  console.log(`\n## Animações por código: ${longas.length} longas + ${comAnim.length - longas.length} fichas, ${somaAnim.toFixed(1)} s de ${t.toFixed(0)} s (${((100 * somaAnim) / t).toFixed(1)}%)`);
  for (const i of comAnim) {
    const f = path.join(pasta, `animacao-${pad(i)}.mp4`);
    console.log(`cena ${i + 1}: ${mmss(inicio[i])} a ${mmss(fimAnim(i))} (${(fimAnim(i) - inicio[i]).toFixed(1)} s) ${roteiro.cenas[i].animacao!.tipo} "${roteiro.cenas[i].animacao!.titulo}" | arquivo: ${fs.existsSync(f) ? `${dur(f).toFixed(1)} s` : "NÃO EXISTE"}`);
  }
  const origem = roteiro.cenas.map((_, i) => { try { return fs.readFileSync(path.join(pasta, `cena-${pad(i)}.jpg.acervo`), "utf8"); } catch { return ""; } });
  const ov = origem.filter((o) => o.startsWith("openverse:")).length;
  const reais = origem.filter(Boolean).length;
  console.log(`\n## Fontes das imagens: ${reais} reais (${reais - ov} Commons, ${ov} Openverse) e ${origem.length - reais} de IA`);
  for (const [i, o] of origem.entries()) if (o) console.log(`cena ${i + 1}: ${o.slice(0, 140)}`);
  const durs = roteiro.cenas.map((_, i) => (inicio[i + 1] ?? t) - inicio[i]);
  console.log(`cenas: ${durs.length}, média ${(t / durs.length).toFixed(1)} s; capítulos: ${caps.length}`);
} else console.log("\n(pasta de trabalho não está no cache: sem tempos)");

console.log("\n## Começo do roteiro");
roteiro.cenas.slice(0, 8).forEach((c, i) => console.log(`[${i + 1}]${c.capitulo ? ` {${c.capitulo}}` : ""} ${c.narracao}`));
