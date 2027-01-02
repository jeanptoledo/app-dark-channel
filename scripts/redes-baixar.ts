/**
 * Copia Shorts guardados no app (com título, descrição e falas) para /tmp/redes, para publicar no Instagram e no TikTok.
 * Não muda nada no app. O workflow cifra a pasta antes de deixar para baixar, porque o repositório é público.
 * Uso: npx tsx scripts/redes-baixar.ts 8fb6fee5:2,8fb6fee5:3
 */
import fs from "node:fs/promises";
import { supabaseServico } from "../src/lib/core/banco";
import type { InfoShort } from "../src/lib/core/shorts";
import type { Roteiro } from "../src/lib/core/tipos";

const db = supabaseServico();
await fs.mkdir("/tmp/redes", { recursive: true });
const info: unknown[] = [];
let falta = 0;
for (const par of (process.argv[2] ?? "").split(",").filter(Boolean)) {
  const [p, n] = par.trim().split(":");
  const { data } = await db.from("videos").select("id, canal_id, titulo, youtube_video_id, publicar_em, roteiro, metadados").gte("id", `${p}-0000-0000-0000-000000000000`).lte("id", `${p}-ffff-ffff-ffff-ffffffffffff`).limit(1);
  const v = data?.[0];
  const s = ((v?.metadados as { shorts?: InfoShort[] } | null)?.shorts ?? []).find((x) => x.n === Number(n));
  const { data: blob } = v ? await db.storage.from("previas").download(`${v.canal_id}/${v.id}-short-${n}.mp4`) : { data: null };
  if (!v || !s || !blob) {
    console.log(`REDES ${par}: FALTA`);
    falta++;
    continue;
  }
  await fs.writeFile(`/tmp/redes/${p}-${n}.mp4`, Buffer.from(await blob.arrayBuffer()));
  info.push({ id: p, n: s.n, titulo: s.titulo, gancho: s.gancho, descricao: s.descricao, longo: v.titulo, youtube: v.youtube_video_id, estreia: v.publicar_em, falas: (v.roteiro as Roteiro).cenas.slice(s.cenas[0], s.cenas[1] + 1).map((c) => c.narracao) });
  console.log(`REDES ${par}: ${(blob.size / 1e6).toFixed(1)} MB`);
}
await fs.writeFile("/tmp/redes/info.json", JSON.stringify(info, null, 1));
if (falta) console.log(`REDES ${falta} não encontrados`);
