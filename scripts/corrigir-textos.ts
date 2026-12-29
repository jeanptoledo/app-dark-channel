/**
 * Corrige título, gancho e descrição de Shorts ainda não enviados, quando o roteiro do vídeo foi corrigido (o gancho entra
 * na imagem quando o Short é refeito). Textos em templates/correcoes/<8 primeiros do id>.textos.json:
 * { "shorts": { "3": { "gancho": "...", "titulo": "...", "descricao": "...", "cenas": [9, 14] } } }   ("cenas": outro trecho, contado
 * a partir de 1; vale também para vídeo em conferência, e o Short sai de novo no reproduzir:ID:cenas)   "sem_tags": ["..."] tira tags do vídeo. Uso: npx tsx scripts/corrigir-textos.ts c6296155
 */
import fs from "node:fs/promises";
import { z } from "zod";
import { supabaseServico } from "../src/lib/core/banco";
import { lerDesenhos } from "../src/lib/core/desenhos";
import type { InfoShort } from "../src/lib/core/shorts";
import type { Roteiro } from "../src/lib/core/tipos";

const p = (process.argv[2] ?? "").trim();
if (!/^[0-9a-f]{8}$/.test(p)) throw new Error("Informe os 8 primeiros caracteres do id do vídeo");
const novo = z.object({ shorts: z.record(z.string(), z.object({ gancho: z.string().max(60).optional(), titulo: z.string().max(95).optional(), descricao: z.string().optional(), cenas: z.tuple([z.number().int().min(1), z.number().int().min(1)]).optional() }).strict()), sem_tags: z.array(z.string()).optional() }).strict().parse(JSON.parse(await fs.readFile(`templates/correcoes/${p}.textos.json`, "utf8")));
const db = supabaseServico();
const { data: vs } = await db.from("videos").select("id, canal_id, status, youtube_video_id, roteiro, metadados").gte("id", `${p}-0000-0000-0000-000000000000`).lte("id", `${p}-ffff-ffff-ffff-ffffffffffff`).limit(1);
const v = vs?.[0];
const conferindo = v?.status === "produzindo" && Boolean((v.metadados as { em_conferencia?: boolean } | null)?.em_conferencia);
if (conferindo) {
  const { data: fila } = await db.from("tarefas").select("id").eq("video_id", v!.id).in("status", ["pendente", "rodando"]);
  if (fila?.length) throw new Error("há tarefa na fila: espere a montagem terminar");
}
if (!v || v.youtube_video_id || !(conferindo || ["aguardando_ok", "publicando"].includes(v.status))) throw new Error(`vídeo não encontrado, em produção ou já enviado (${v?.status})`);
const meta = v.metadados as { shorts?: InfoShort[]; regravar?: number[]; tags?: string[] };
const total = (v.roteiro as Roteiro).cenas.length;
const segredo = (await lerDesenhos(v.id))?.segredo ?? total + 1;
const shorts = (meta.shorts ?? []).map((s): InfoShort => {
  const { cenas, ...textos } = novo.shorts[String(s.n)] ?? {};
  if (!cenas) return { ...s, ...textos };
  if (s.animado || s.youtube_id) throw new Error(`Short ${s.n}: ${s.animado ? "o animado" : "um Short já enviado"} não muda de trecho aqui`);
  if (cenas[0] > cenas[1] || cenas[1] > total || cenas[1] >= segredo) throw new Error(`Short ${s.n}: trecho ${cenas.join("-")} inválido (${total} cenas, a resposta começa na ${segredo})`);
  return { ...s, ...textos, cenas: [cenas[0] - 1, cenas[1] - 1] };
});
const { error } = await db.from("videos").update({ metadados: { ...meta, shorts, ...(novo.sem_tags && meta.tags ? { tags: meta.tags.filter((t) => !novo.sem_tags!.includes(t)) } : {}) } }).eq("id", v.id).eq("status", v.status);
if (error) throw new Error(error.message);
// Trecho ou gancho novo (o gancho fica gravado na imagem; o animado é redesenhado): sem a prévia antiga, a montagem refaz o Short (sem isto ele só seria refeito em vídeo com imagens escolhidas à mão).
const trocados = shorts.filter((x) => novo.shorts[String(x.n)]?.cenas || novo.shorts[String(x.n)]?.gancho).map((x) => `${v.canal_id}/${v.id}-short-${x.n}.mp4`);
if (trocados.length) await db.storage.from("previas").remove(trocados);
for (const s of shorts.filter((x) => novo.shorts[String(x.n)])) {
  const refaz = (meta.regravar ?? []).some((i) => i >= s.cenas[0] && i <= s.cenas[1]);
  console.log(`TXT Short ${s.n}: ${s.gancho} | ${s.titulo} | ${s.descricao} | ${refaz || novo.shorts[String(s.n)].cenas || novo.shorts[String(s.n)].gancho ? "será refeito na montagem (reproduzir:ID:cenas)" : "ATENÇÃO: o Short não será refeito, o gancho antigo continua na imagem"}`);
}
