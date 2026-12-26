/** O que uma remontagem de cenas vai tocar: cenas marcadas para regravar, animações do Opus e trechos dos Shorts. Só leitura. Uso: npx tsx scripts/remontagem-ver.ts ID[,ID2] */
import { supabaseServico } from "../src/lib/core/banco";
import type { Roteiro } from "../src/lib/core/tipos";

const db = supabaseServico();
for (const p of (process.argv[2] ?? "").split(",").filter((x) => /^[0-9a-f]{8}$/.test(x))) {
  const { data } = await db.from("videos").select("titulo, status, publicar_em, roteiro, metadados").gte("id", `${p}-0000-0000-0000-000000000000`).lte("id", `${p}-ffff-ffff-ffff-ffffffffffff`).limit(1);
  const v = data?.[0];
  if (!v) { console.log(`REM ${p}: não encontrado`); continue; }
  const m = (v.metadados ?? {}) as { regravar?: number[]; trilha?: string; final_segundos?: number; animacoes_sob_medida?: Record<string, unknown>; shorts?: { n: number; animado?: boolean; cenas: [number, number]; abertura?: unknown }[] };
  const cenas = (v.roteiro as Roteiro).cenas;
  console.log(`REM ${p} ${v.status} ${v.publicar_em} | trilha ${m.trilha ?? "antiga"} | final ${m.final_segundos ?? 0} s | regravar ${(m.regravar ?? []).map((i) => i + 1).join(", ") || "nada"}`);
  for (const i of m.regravar ?? []) console.log(`REM   cena ${i + 1}: ${cenas[i]?.narracao}`);
  console.log(`REM   Opus: ${Object.keys(m.animacoes_sob_medida ?? {}).map((k) => `${Number(k) + 1}-${Number(k) + (cenas[Number(k)]?.animacao?.cenas_seguidas ?? 1)}`).join(", ")}`);
  for (const s of m.shorts ?? []) console.log(`REM   Short ${s.n}${s.animado ? " animado" : ""}: cenas ${s.cenas[0] + 1} a ${s.cenas[1] + 1}${s.abertura ? " (abertura própria)" : ""}`);
}
