/**
 * Troca o roteiro de um vídeo pronto para combinar com a abertura desenhada (templates/desenhos/<id8>/roteiro.json):
 * { "ordem": [posição antiga de cada cena do começo, ou -1], "textos": { "cena": { "narracao", "ficha"?, ... } } }.
 * "fontes": [{ titulo, url }] (opcional) entram no começo da lista de fontes da descrição.
 * "shorts": { "n": [cena inicial, cena final] } (opcional) muda o trecho de um Short animado e manda desenhar de novo na montagem.
 * A versão anterior (roteiro e metadados) fica em metadados.antes_da_abertura; ":voltar" desfaz.
 * Uso: npx tsx scripts/aplicar-abertura.ts 14dec2c7[:aplicar|:voltar]   (sem nada, só mostra)
 */
import fs from "node:fs/promises";
import { supabaseServico } from "../src/lib/core/banco";
import type { Roteiro } from "../src/lib/core/tipos";

const [p = "", modo = ""] = (process.argv[2] ?? "").trim().split(":");
if (!/^[0-9a-f]{8}$/.test(p)) throw new Error("Informe os 8 primeiros caracteres do id do vídeo");
const db = supabaseServico();
const { data: vs } = await db.from("videos").select("id, canal_id, titulo, status, youtube_video_id, roteiro, metadados").gte("id", `${p}-0000-0000-0000-000000000000`).lte("id", `${p}-ffff-ffff-ffff-ffffffffffff`).limit(1);
const v = vs?.[0];
if (!v) throw new Error("vídeo não encontrado");
if (v.youtube_video_id || v.status !== "aguardando_ok") throw new Error(`status ${v.status}: só mexo em vídeo pronto e ainda não enviado`);
const meta = (v.metadados ?? {}) as Record<string, unknown>;
type Antes = { roteiro: Roteiro; descricao: unknown; capitulos: unknown; animacoes_sob_medida: unknown; shorts?: unknown };
const antes = meta.antes_da_abertura as Antes | undefined;
const previa = `${v.canal_id}/${v.id}.mp4`, copia = `${v.canal_id}/${v.id}-antes.mp4`;

if (modo === "voltar") {
  if (!antes) throw new Error("não há versão anterior guardada");
  console.log("ABE para voltar: apague templates/desenhos deste vídeo e rode reproduzir:ID:imagens depois deste passo");
  const { error } = await db.from("videos").update({ roteiro: antes.roteiro, metadados: { ...meta, descricao: antes.descricao, capitulos: antes.capitulos, ...(antes.shorts ? { shorts: antes.shorts } : {}), animacoes_sob_medida: antes.animacoes_sob_medida, antes_da_abertura: undefined, ordem_das_cenas: undefined } }).eq("id", v.id);
  if (error) throw new Error(error.message);
  process.exit(0);
}
if (antes) throw new Error("a abertura já foi aplicada");
const { ordem, textos, fontes = [], shorts = {} } = JSON.parse(await fs.readFile(`templates/desenhos/${p}/roteiro.json`, "utf8")) as { ordem: number[]; textos: Record<string, Partial<Roteiro["cenas"][number]> & { sem_animacao?: boolean }>; fontes?: Roteiro["fontes"]; shorts?: Record<string, [number, number]> };
const velho = v.roteiro as Roteiro;
const cenas = velho.cenas.map((c, i) => ({ ...(i < ordem.length && ordem[i] >= 0 ? velho.cenas[ordem[i]] : c) }));
const capitulo1 = velho.cenas.find((c) => c.capitulo)?.capitulo;
// A última cena da abertura já é a 1ª do capítulo 1 (ou a primeira cena antiga que ficou, se houver).
const comeco = ordem.some((x) => x >= 0) ? ordem.findIndex((x) => x >= 0) : ordem.length - 1;
ordem.forEach((de, i) => {
  if (de < 0) cenas[i] = { ...cenas[i], animacao: undefined, ano: "" };
  cenas[i].capitulo = i < comeco ? "" : capitulo1;
});
for (const [k, { sem_animacao, ...t }] of Object.entries(textos)) cenas[Number(k) - 1] = { ...cenas[Number(k) - 1], ...t, ...(sem_animacao ? { animacao: undefined } : {}) };
cenas.forEach((c, i) => { if (JSON.stringify(c) !== JSON.stringify(velho.cenas[i])) console.log(`ABE [${i + 1}] {${c.capitulo ?? ""}} ${c.ano ? `(${c.ano}) ` : ""}${c.narracao}${c.animacao ? ` | ${c.animacao.tipo}: ${c.animacao.titulo}` : ""}`); });
type Short = { n: number; cenas: [number, number]; animado?: boolean };
const novosShorts = (meta.shorts as Short[] | undefined)?.map((s) => (shorts[s.n] ? { ...s, cenas: shorts[s.n].map((x) => x - 1) as [number, number], animado: undefined } : s));
for (const s of novosShorts ?? []) console.log(`ABE Short ${s.n}: cenas ${s.cenas[0] + 1} a ${s.cenas[1] + 1}${s.animado ? " (animado)" : shorts[s.n] ? " (vai ser desenhado de novo)" : ""}`);
if (modo !== "aplicar") { console.log("ABE só conferência; nada foi gravado"); process.exit(0); }
const c = await db.storage.from("previas").copy(previa, copia);
// Vídeo que já tinha subido ao YouTube não tem mais prévia no app: a versão anterior está lá.
if (c.error && !/not found|already exists/i.test(c.error.message)) throw new Error(`cópia da versão atual: ${c.error.message}`);
if (c.error) console.log("ABE sem prévia para copiar");
const guardadas = { ...((meta.animacoes_sob_medida as Record<string, unknown> | undefined) ?? {}) };
for (const k of Object.keys(guardadas)) if (Number(k) < ordem.length) delete guardadas[k];
const { error } = await db.from("videos").update({
  roteiro: { ...velho, cenas, fontes: [...fontes, ...velho.fontes.filter((f) => !fontes.some((n) => n.url === f.url))] },
  metadados: { ...meta, shorts: novosShorts, animacoes_sob_medida: guardadas, ordem_das_cenas: ordem, antes_da_abertura: { roteiro: velho, descricao: meta.descricao, capitulos: meta.capitulos, shorts: meta.shorts, animacoes_sob_medida: meta.animacoes_sob_medida } },
}).eq("id", v.id).eq("status", "aguardando_ok");
if (error) throw new Error(error.message);
console.log("ABE gravado; a versão anterior ficou guardada. Agora: reproduzir:ID:cenas");
