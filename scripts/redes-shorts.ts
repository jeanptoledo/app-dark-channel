/**
 * Lista os Shorts que já estão PÚBLICOS no YouTube e diz se o arquivo original ainda existe (pasta de trabalho ou prévia).
 * Só leitura. Uso: npx tsx scripts/redes-shorts.ts ver | futuros (os que ainda não saíram)
 */
import fs from "node:fs/promises";
import path from "node:path";
import { supabaseServico } from "../src/lib/core/banco";
import type { InfoShort } from "../src/lib/core/shorts";
import type { Roteiro } from "../src/lib/core/tipos";

const db = supabaseServico();
const { data: vs, error } = await db.from("videos").select("id, canal_id, titulo, youtube_video_id, publicar_em, roteiro, metadados").order("publicar_em");
if (error) throw new Error(error.message);
const agora = Date.now();
// "origens:ID,ID": de onde veio cada imagem dos Shorts do vídeo, para pôr o crédito na legenda.
if (process.argv[2]?.startsWith("origens:")) {
  for (const v of (vs ?? []).filter((x) => process.argv[2].slice(8).split(",").some((p) => x.id.startsWith(p)))) {
    const m = v.metadados as { shorts?: InfoShort[]; fontes?: { lista?: string[] }; descricao?: string };
    for (const s of m.shorts ?? []) console.log(`REDES ${v.id.slice(0, 8)} Short ${s.n}: cenas ${s.cenas[0] + 1}-${s.cenas[1] + 1}`);
    for (const o of m.fontes?.lista ?? []) console.log(`REDES   ${JSON.stringify(o)}`);
  }
  process.exit(0);
}
for (const v of vs ?? []) {
  const shorts = ((v.metadados as { shorts?: InfoShort[] } | null)?.shorts ?? []).filter((s) => Boolean(s.youtube_id && s.publicar_em && Date.parse(s.publicar_em) < agora) === (process.argv[2] !== "futuros"));
  if (!shorts.length) continue;
  const { data: arqs } = await db.storage.from("previas").list(v.canal_id, { search: v.id, limit: 100 });
  const pasta = path.resolve("saida", v.id, "shorts");
  const naPasta = await fs.readdir(pasta).catch(() => [] as string[]);
  console.log(`REDES ${v.id.slice(0, 8)} ${v.titulo} | longo ${v.youtube_video_id} ${v.publicar_em} | pasta: ${naPasta.filter((f) => /\.mp4$/.test(f)).join(" ")}`);
  for (const s of shorts) {
    const local = await fs.stat(path.join(pasta, `short-${s.n}.mp4`)).catch(() => null);
    const nuvem = arqs?.find((a) => a.name.startsWith(`${v.id}-short-${s.n}`));
    console.log(`REDES   ${s.n}${s.animado ? "*" : ""} ${s.youtube_id} ${s.segundos}s ${s.publicar_em?.slice(0, 16)} | pasta ${local ? (local.size / 1e6).toFixed(1) + "MB " + local.mtime.toISOString().slice(0, 16) : "FALTA"} | prévia ${nuvem?.name.slice(36) ?? "FALTA"} | ${s.titulo} | gancho: ${s.gancho}`);
    if (process.argv[2] !== "futuros") console.log(`REDES     texto: ${(v.roteiro as Roteiro).cenas.slice(s.cenas[0], s.cenas[1] + 1).map((c) => c.narracao).join(" / ")}`);
  }
}
