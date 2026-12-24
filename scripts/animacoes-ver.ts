/**
 * Mostra quais animações da versão atual de um vídeo foram desenhadas pelo Opus, os custos de cada produção (imagens,
 * clipes, Opus) e título, capas e contagem de imagens. Só leitura. Uso: npx tsx scripts/animacoes-ver.ts bc3009db
 */
import { supabaseServico } from "../src/lib/core/banco";

const db = supabaseServico();
const p = (process.argv[2] ?? "").trim();
const { data: vs } = await db.from("videos").select("id, titulo, status, publicar_em, youtube_video_id, atualizado_em, metadados").gte("id", `${p}-0000-0000-0000-000000000000`).lte("id", `${p}-ffff-ffff-ffff-ffffffffffff`).limit(1);
const v = vs?.[0];
if (!v) throw new Error("vídeo não encontrado");
const m = (v.metadados ?? {}) as { titulo?: string; texto_capa?: string; so_animacoes?: boolean; animacoes_sob_medida?: Record<string, { html: string; ideia: string }>; fontes?: { reais: number; ia: number; commons: number; openverse: number; lista?: string[] }; shorts?: { n: number; titulo?: string }[] };
console.log(`VER ${v.status} | publica ${v.publicar_em} | YouTube ${v.youtube_video_id ?? "-"} | atualizado ${v.atualizado_em}`);
console.log(`VER título: ${m.titulo} | capa: ${m.texto_capa} | Shorts: ${m.shorts?.length ?? 0}${((v.metadados as { shorts?: { n: number; animado?: boolean }[] } | null)?.shorts ?? []).map((s) => ` [${s.n}${s.animado ? " ANIMADO" : ""}]`).join("")}`);
console.log(`VER imagens: ${m.fontes ? `${m.fontes.reais} reais, ${m.fontes.ia} IA (${m.fontes.commons} Commons, ${m.fontes.openverse} Openverse)` : "sem contagem"}`);
for (const x of m.fontes?.lista ?? []) console.log(`VER   real: ${x.slice(0, 140)}`);
const opus = Object.entries(m.animacoes_sob_medida ?? {});
console.log(`VER animações do Opus: ${opus.length}`);
for (const [i, a] of opus) console.log(`VER   cena ${Number(i) + 1}: ${a.html.length} caracteres de HTML; ${a.ideia.slice(0, 160)}`);
const { data: custos } = await db.from("custos").select("provedor, item, usd, criado_em").eq("video_id", v.id).order("criado_em").limit(1000);
const grupos = new Map<string, { n: number; usd: number }>();
for (const c of custos ?? []) {
  const k = `${c.criado_em.slice(0, 16)} ${c.provedor} ${String(c.item).slice(0, 60)}`;
  const g = grupos.get(k) ?? { n: 0, usd: 0 };
  grupos.set(k, { n: g.n + 1, usd: g.usd + Number(c.usd) });
}
for (const [k, g] of [...grupos].slice(-45)) console.log(`VER custo ${k}: ${g.n}x US$ ${g.usd.toFixed(3)}`);
