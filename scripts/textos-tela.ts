/**
 * Textos que aparecem nos desenhos do Opus guardados no vídeo (para revisar a ortografia). Só leitura.
 * Uso: npx tsx scripts/textos-tela.ts 6d9e88a6[:cena]   (com a cena, mostra o HTML inteiro do desenho)
 */
import { supabaseServico } from "../src/lib/core/banco";
import { textosDoDesenho } from "../src/lib/core/ortografia";

const [p = "", cena = ""] = (process.argv[2] ?? "").trim().split(":");
const { data: vs } = await supabaseServico().from("videos").select("titulo, metadados").gte("id", `${p}-0000-0000-0000-000000000000`).lte("id", `${p}-ffff-ffff-ffff-ffffffffffff`).limit(1);
const v = vs?.[0];
if (!v) throw new Error("vídeo não encontrado");
const desenhos = (v.metadados as { animacoes_sob_medida?: Record<string, { html: string }> } | null)?.animacoes_sob_medida ?? {};
for (const [k, d] of Object.entries(desenhos)) {
  if (cena && Number(cena) !== Number(k) + 1) continue;
  console.log(`TELA cena ${Number(k) + 1}: ${JSON.stringify(textosDoDesenho(d.html))}`);
  if (cena) for (const l of d.html.split("\n")) for (let i = 0; i < Math.max(1, l.length); i += 1500) console.log(`HTML ${l.slice(i, i + 1500)}`);
}
