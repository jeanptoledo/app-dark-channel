/**
 * Guarda uma cópia dos Shorts na pasta redes/ do bucket previas, porque o app apaga a prévia assim que o Short sobe ao YouTube.
 * Só acrescenta a cópia: não muda nem apaga nada do app. Uso: npx tsx scripts/redes-guardar.ts 703b7442:1,4afe1d4e:1
 */
import { supabaseServico } from "../src/lib/core/banco";

const db = supabaseServico();
const bucket = db.storage.from("previas");
let falhas = 0;
for (const par of (process.argv[2] ?? "").split(",").filter(Boolean)) {
  const [p, n] = par.trim().split(":");
  const { data } = await db.from("videos").select("id, canal_id").gte("id", `${p}-0000-0000-0000-000000000000`).lte("id", `${p}-ffff-ffff-ffff-ffffffffffff`).limit(1);
  const v = data?.[0];
  const { error } = v ? await bucket.copy(`${v.canal_id}/${v.id}-short-${n}.mp4`, `redes/${p}-${n}.mp4`) : { error: { message: "vídeo não encontrado" } };
  if (error && !/exists/i.test(error.message)) falhas++;
  console.log(`REDES guardar ${par}: ${error?.message ?? "ok"}`);
}
const { data: lista, error } = await bucket.list("redes", { limit: 100 });
if (error) throw new Error(error.message);
for (const a of lista ?? []) console.log(`REDES guardado ${a.name} ${((a.metadata?.size ?? 0) / 1e6).toFixed(1)} MB`);
if (falhas) process.exit(1);
