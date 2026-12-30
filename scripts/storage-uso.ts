/** Mostra quanto cada tipo de arquivo ocupa no Storage da Supabase e de quais vídeos. Só lista. Uso: npx tsx scripts/storage-uso.ts */
import { supabaseServico } from "../src/lib/core/banco";

const db = supabaseServico();
const { data: vs } = await db.from("videos").select("id, status");
const status = new Map((vs ?? []).map((v) => [v.id as string, v.status as string]));
const soma = new Map<string, { n: number; b: number }>();
let total = 0;
const { data: baldes, error } = await db.storage.listBuckets();
if (error) throw new Error(error.message);
async function andar(balde: string, pasta: string) {
  for (let k = 0; ; k += 1000) {
    const { data } = await db.storage.from(balde).list(pasta, { limit: 1000, offset: k });
    for (const x of data ?? []) {
      if (!x.id) { await andar(balde, pasta ? `${pasta}/${x.name}` : x.name); continue; }
      const b = Number((x.metadata as { size?: number } | null)?.size ?? 0);
      const id = x.name.slice(0, 36);
      const tipo = x.name.slice(36).replace(/\d+/g, "N") || x.name;
      const c = `${balde} ${tipo} ${status.get(id) ?? "sem vídeo no app"}`;
      const s = soma.get(c) ?? { n: 0, b: 0 };
      soma.set(c, { n: s.n + 1, b: s.b + b });
      total += b;
    }
    if ((data ?? []).length < 1000) break;
  }
}
for (const b of baldes ?? []) await andar(b.name, "");
for (const [c, s] of [...soma].sort((a, b) => b[1].b - a[1].b)) console.log(`USO ${(s.b / 1e6).toFixed(0).padStart(6)} MB ${String(s.n).padStart(4)}x ${c}`);
console.log(`USO total ${(total / 1e6).toFixed(0)} MB`);
