/**
 * Cria o vídeo de uma pauta com data usando um roteiro já escrito e aprovado pelo dono, sem passar pelo roteirista do app.
 * Não gasta voz nem IA: o vídeo nasce "em conferência" e só é gravado com roteiro-do-arquivo:ID:gravar.
 * O roteiro (templates/roteiros/AAAA-MM-DD.json) traz título, cenas, fontes e, em "pauta", pergunta, resumo e buscas.
 * Uso: npx tsx scripts/video-da-pauta.ts 2027-01-14[:criar]   (sem nada, só confere)
 */
import fs from "node:fs/promises";
import { z } from "zod";
import { marcarNaAgenda } from "../src/lib/agenda";
import { diaPlanejado } from "../src/lib/core/agenda";
import { supabaseServico } from "../src/lib/core/banco";
import { RoteiroSchema } from "../src/lib/core/tipos";

const [dia = "", modo = ""] = (process.argv[2] ?? "").trim().split(":");
if (!/^\d{4}-\d{2}-\d{2}$/.test(dia)) throw new Error("Use AAAA-MM-DD");
const arquivo = JSON.parse(await fs.readFile(`templates/roteiros/${dia}.json`, "utf8"));
const roteiro = RoteiroSchema.parse(arquivo);
const pauta = z.object({ pergunta_central: z.string().min(1), resumo: z.string().min(1), termos_de_busca: z.array(z.string()).min(1) }).parse(arquivo.pauta);

const db = supabaseServico();
const { data, error } = await db.from("ideias").select("id, canal_id, titulo, motivo").eq("status", "nova").like("motivo", "[estreia %");
if (error) throw new Error(error.message);
const achadas = (data ?? []).filter((i) => diaPlanejado(i.motivo).dia === dia);
if (achadas.length !== 1) throw new Error(`${dia}: ${achadas.length} pautas esperando produção`);
const ideia = achadas[0];
console.log(`PAUTA ${dia}: "${ideia.titulo}" vira "${roteiro.titulo}" | ${roteiro.cenas.length} cenas`);
if (modo !== "criar") {
  console.log("PAUTA só conferência; nada foi criado");
  process.exit(0);
}

const { data: presa, error: e1 } = await db.from("ideias").update({ ...pauta, titulo: roteiro.titulo, status: "aprovada" }).eq("id", ideia.id).eq("status", "nova").select("id");
if (e1 || !presa?.length) throw new Error(e1?.message ?? "a pauta mudou de status no meio do caminho");
const { data: video, error: e2 } = await db.from("videos").insert({
  canal_id: ideia.canal_id, ideia_id: ideia.id, titulo: roteiro.titulo, roteiro, status: "aguardando_ok", metadados: { em_conferencia: true, sem_previa: true },
}).select("id").single();
if (e2) {
  await db.from("ideias").update({ status: "nova" }).eq("id", ideia.id);
  throw new Error(e2.message);
}
const erro = await marcarNaAgenda(video.id, dia, db);
if (erro) console.warn(`PAUTA sem data na agenda: ${erro}`);
console.log(`PAUTA criada: vídeo ${video.id}`);
