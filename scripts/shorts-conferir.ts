/**
 * Confere se cada Short dos vídeos ainda não publicados tem a prévia guardada (tamanho e data) e toca no painel. Só leitura.
 * Uso: npx tsx scripts/shorts-conferir.ts
 */
import { supabaseServico } from "../src/lib/core/banco";
import type { InfoShort } from "../src/lib/core/shorts";

const db = supabaseServico();
const { data: vs, error } = await db.from("videos").select("id, canal_id, titulo, status, publicar_em, metadados").in("status", ["aguardando_ok", "publicando", "produzindo", "agendado"]).order("publicar_em");
if (error) throw new Error(error.message);
for (const v of vs ?? []) {
  const { data: arqs, error: e } = await db.storage.from("previas").list(v.canal_id, { search: v.id, limit: 100 });
  if (e) throw new Error(e.message);
  const ver = (nome: string) => {
    const a = arqs?.find((x) => x.name === nome);
    return a ? `${((a.metadata?.size ?? 0) / 1e6).toFixed(1)}MB ${a.updated_at?.slice(5, 16)}` : "FALTA";
  };
  const shorts = ((v.metadados as { shorts?: InfoShort[] } | null)?.shorts ?? []) as InfoShort[];
  console.log(`SHORTS ${v.id.slice(0, 8)} ${v.status} ${v.titulo.slice(0, 30)} | longo ${ver(`${v.id}.mp4`)} | ${shorts.map((s) => `${s.n}${s.animado ? "*" : ""}${s.youtube_id ? " no YouTube" : ""} cenas ${s.cenas?.join("-")} ${ver(`${v.id}-short-${s.n}.mp4`)}`).join(" | ") || "nenhum Short"}`);
}
