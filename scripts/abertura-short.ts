/**
 * Abertura com o mistério num Short animado (teste aprovado pelo Jean em 24/12 só para o Raposo Tavares): troca o trecho e os textos
 * do Short e pede a frase de abertura e a imagem do primeiro quadro. O Short é desenhado na próxima montagem (reproduzir:ID:animacoes ou :short).
 * Dados em templates/aberturas/<8 primeiros do id>.json. Uso: npx tsx scripts/abertura-short.ts b2619885[:aplicar]
 */
import fs from "node:fs/promises";
import { z } from "zod";
import { supabaseServico } from "../src/lib/core/banco";
import type { InfoShort } from "../src/lib/core/shorts";
import type { Roteiro } from "../src/lib/core/tipos";

const [p = "", modo = ""] = (process.argv[2] ?? "").trim().split(":");
if (!/^[0-9a-f]{8}$/.test(p)) throw new Error("Informe os 8 primeiros caracteres do id do vídeo");
const x = z.object({
  n: z.number().int().min(1), cenas: z.tuple([z.number().int().min(1), z.number().int().min(1)]), frase: z.string().min(10).max(120), imagem: z.string().min(20),
  gancho: z.string().max(60), titulo: z.string().max(95), descricao: z.string(), fonte: z.string().min(1),
}).parse(JSON.parse(await fs.readFile(`templates/aberturas/${p}.json`, "utf8")));
const db = supabaseServico();
const { data: vs } = await db.from("videos").select("id, titulo, status, youtube_video_id, roteiro, metadados").gte("id", `${p}-0000-0000-0000-000000000000`).lte("id", `${p}-ffff-ffff-ffff-ffffffffffff`).limit(1);
const v = vs?.[0];
if (!v) throw new Error("vídeo não encontrado");
if (v.youtube_video_id || v.status !== "aguardando_ok") throw new Error(`status ${v.status}: só mudo vídeo que ainda espera o OK`);
const meta = (v.metadados ?? {}) as { shorts?: InfoShort[] };
const [a, b] = [x.cenas[0] - 1, x.cenas[1] - 1];
const shorts = meta.shorts ?? [];
const alvo = shorts.find((s) => s.n === x.n);
if (!alvo) throw new Error(`o vídeo não tem o Short ${x.n}`);
const choque = shorts.find((s) => s.n !== x.n && s.cenas[0] <= b && s.cenas[1] >= a);
if (choque) throw new Error(`o trecho se sobrepõe ao Short ${choque.n}`);
console.log(`ABERTURA ${v.titulo} | Short ${x.n}: "${alvo.titulo}" vira "${x.titulo}"`);
console.log(`ABERTURA fala: ${x.frase} ${(v.roteiro as Roteiro).cenas.slice(a, b + 1).map((c) => c.narracao).join(" ")}`);
if (modo !== "aplicar") console.log("ABERTURA só conferência; nada foi gravado");
else {
  const novos = shorts.map((s) => (s.n === x.n ? { ...s, cenas: [a, b] as [number, number], gancho: x.gancho, titulo: x.titulo, descricao: x.descricao, abertura: { frase: x.frase, imagem: x.imagem }, animado: undefined } : s));
  const { error } = await db.from("videos").update({ metadados: { ...meta, shorts: novos } }).eq("id", v.id).eq("status", v.status);
  if (error) throw new Error(error.message);
  console.log("ABERTURA gravado");
}
