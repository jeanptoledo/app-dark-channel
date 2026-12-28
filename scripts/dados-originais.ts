/** Baixa a prévia de um vídeo e as origens das imagens dele para scripts/achar_originais.py. Uso: npx tsx scripts/dados-originais.ts id8 previa.mp4 dados.json */
import fs from "node:fs/promises";
import { supabaseServico } from "../src/lib/core/banco";
import type { Roteiro } from "../src/lib/core/tipos";

const [p = "", previa = "", dados = ""] = process.argv.slice(2);
const db = supabaseServico();
const { data: vs } = await db.from("videos").select("id, canal_id, roteiro, metadados").gte("id", `${p}-0000-0000-0000-000000000000`).lte("id", `${p}-ffff-ffff-ffff-ffffffffffff`).limit(1);
const v = vs?.[0];
if (!v) throw new Error("vídeo não encontrado");
const { data: blob, error } = await db.storage.from("previas").download(`${v.canal_id}/${v.id}.mp4`);
if (!blob) throw new Error(error?.message ?? "sem prévia");
await fs.writeFile(previa, Buffer.from(await blob.arrayBuffer()));
const cenas = (v.roteiro as Roteiro).cenas;
const desenhos = JSON.parse(await fs.readFile(`templates/desenhos/${p}/desenhos.json`, "utf8").catch(() => "{}")) as { abertura?: { cenas: number }; cenas?: Record<string, { cenas: number }> };
const cobertas = new Set<number>(Array.from({ length: desenhos.abertura?.cenas ?? 0 }, (_, i) => i + 1));
for (const [c, d] of Object.entries(desenhos.cenas ?? {})) for (let j = 0; j < d.cenas; j++) cobertas.add(Number(c) + j);
const guardados = Object.keys((v.metadados as { animacoes_sob_medida?: object }).animacoes_sob_medida ?? {}).map(Number);
const origens = (v.metadados as { fontes?: { lista?: string[] } }).fontes?.lista ?? [];
await fs.writeFile(dados, JSON.stringify({ id: p, origens, cenas: cenas.map((c, i) => ({ narracao: c.narracao, cartao: i >= (desenhos.abertura?.cenas ?? 0) && !!c.capitulo && c.capitulo !== cenas[i - 1]?.capitulo })) }));
cenas.forEach((c, i) => console.log(`CENA ${p} ${i + 1}${cobertas.has(i + 1) ? " [desenho]" : ""}${guardados.includes(i) ? " [opus]" : ""}${c.animacao ? ` [${c.animacao.tipo}${c.animacao.cenas_seguidas ? ` x${c.animacao.cenas_seguidas}` : ""}]` : ""} ${c.narracao} || ${c.imagem}`));
