/**
 * Corrige título, gancho e descrição de Shorts ainda não enviados, quando o roteiro do vídeo foi corrigido (o gancho entra
 * na imagem quando o Short é refeito). Textos em templates/correcoes/<8 primeiros do id>.textos.json:
 * { "shorts": { "3": { "gancho": "...", "titulo": "...", "descricao": "..." } } }   Uso: npx tsx scripts/corrigir-textos.ts c6296155
 */
import fs from "node:fs/promises";
import { z } from "zod";
import { supabaseServico } from "../src/lib/core/banco";
import type { InfoShort } from "../src/lib/core/shorts";

const p = (process.argv[2] ?? "").trim();
if (!/^[0-9a-f]{8}$/.test(p)) throw new Error("Informe os 8 primeiros caracteres do id do vídeo");
const novo = z.object({ shorts: z.record(z.string(), z.object({ gancho: z.string().max(60).optional(), titulo: z.string().max(95).optional(), descricao: z.string().optional() }).strict()) }).strict().parse(JSON.parse(await fs.readFile(`templates/correcoes/${p}.textos.json`, "utf8")));
const db = supabaseServico();
const { data: vs } = await db.from("videos").select("id, status, youtube_video_id, metadados").gte("id", `${p}-0000-0000-0000-000000000000`).lte("id", `${p}-ffff-ffff-ffff-ffffffffffff`).limit(1);
const v = vs?.[0];
if (!v || v.youtube_video_id || !["aguardando_ok", "publicando"].includes(v.status)) throw new Error(`vídeo não encontrado, em produção ou já enviado (${v?.status})`);
const meta = v.metadados as { shorts?: InfoShort[]; regravar?: number[] };
const shorts = (meta.shorts ?? []).map((s) => ({ ...s, ...novo.shorts[String(s.n)] }));
const { error } = await db.from("videos").update({ metadados: { ...meta, shorts } }).eq("id", v.id).eq("status", v.status);
if (error) throw new Error(error.message);
for (const s of shorts.filter((x) => novo.shorts[String(x.n)])) {
  const refaz = (meta.regravar ?? []).some((i) => i >= s.cenas[0] && i <= s.cenas[1]);
  console.log(`TXT Short ${s.n}: ${s.gancho} | ${s.titulo} | ${s.descricao} | ${refaz ? "será refeito na montagem" : "ATENÇÃO: o Short não será refeito, o gancho antigo continua na imagem"}`);
}
