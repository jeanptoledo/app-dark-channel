/**
 * Apaga do bucket "previas" só as cópias em vídeo de versões já trocadas (-antes, -roteiro-antigo, -aprovada), com o OK do Jean
 * (card de 30/12/2026). Ficam: prévia atual, Shorts, narração e os .json/.jpg. O tupi (14dec2c7) fica inteiro até ser remontado.
 * Uso: npx tsx scripts/limpar-previas-antigas.ts [aplicar]
 */
import { supabaseServico } from "../src/lib/core/banco";

const aplicar = process.argv[2] === "aplicar";
const db = supabaseServico();
const balde = db.storage.from("previas");
const { data: vs, error } = await db.from("videos").select("id, canal_id, status, youtube_video_id");
if (error) throw new Error(error.message);
let total = 0;
for (const canal of new Set((vs ?? []).map((v) => v.canal_id as string))) {
  const { data: lista, error: e } = await balde.list(canal, { limit: 1000 });
  if (e) throw new Error(e.message);
  const nomes = new Set((lista ?? []).map((x) => x.name));
  const sai: string[] = [];
  for (const x of lista ?? []) {
    const m = /^([0-9a-f-]{36})-(antes|roteiro-antigo|aprovada)\.mp4$/.exec(x.name);
    if (!m) continue;
    const v = vs!.find((k) => k.id === m[1]);
    const mb = Number((x.metadata as { size?: number } | null)?.size ?? 0) / 1e6;
    const atual = !!v && (!!v.youtube_video_id || nomes.has(`${m[1]}.mp4`));
    const fica = m[1].startsWith("14dec2c7") ? "tupi, ainda serve de referência" : !atual ? "sem versão atual guardada" : "";
    console.log(`LIMPA ${fica ? "FICA" : "sai "} ${m[1].slice(0, 8)} ${m[2]} ${mb.toFixed(0)} MB ${v?.status ?? "?"} ${fica}`);
    if (!fica) { sai.push(`${canal}/${x.name}`); total += mb; }
  }
  if (aplicar && sai.length) {
    const { data, error: e2 } = await balde.remove(sai);
    if (e2) throw new Error(e2.message);
    console.log(`LIMPA apagados ${data?.length ?? 0} de ${sai.length}`);
  }
}
console.log(`LIMPA ${aplicar ? "liberados" : "seriam liberados"} ${total.toFixed(0)} MB`);
