/**
 * Textos que aparecem nos desenhos do Opus guardados no vídeo (para revisar a ortografia). Só leitura.
 * Uso: npx tsx scripts/textos-tela.ts 6d9e88a6[:cena]   (com a cena, mostra o HTML inteiro do desenho)
 *      ...textos-tela.ts 6d9e88a6:revisar   (o revisor de ortografia aponta erros no roteiro, nas telas e nos desenhos; nada é gravado)
 */
import { supabaseServico } from "../src/lib/core/banco";
import { revisarOrtografia, textosDoDesenho, textosDoRoteiro } from "../src/lib/core/ortografia";
import type { Roteiro } from "../src/lib/core/tipos";
import { llmAnthropic } from "../src/lib/provedores/llm";

const [p = "", cena = ""] = (process.argv[2] ?? "").trim().split(":");
const { data: vs } = await supabaseServico().from("videos").select("titulo, roteiro, metadados").gte("id", `${p}-0000-0000-0000-000000000000`).lte("id", `${p}-ffff-ffff-ffff-ffffffffffff`).limit(1);
const v = vs?.[0];
if (!v) throw new Error("vídeo não encontrado");
const desenhos = (v.metadados as { animacoes_sob_medida?: Record<string, { html: string }> } | null)?.animacoes_sob_medida ?? {};
if (cena === "revisar") {
  const roteiro = v.roteiro as Roteiro;
  const textos = [...textosDoRoteiro(roteiro), ...Object.values(desenhos).flatMap((d) => textosDoDesenho(d.html))];
  // controle: erros plantados no meio; se o revisor não achar, a lista vazia não vale nada
  const controle = ["um caboclinho, dum pé só, muito ajil, que saltava na garupa", "Agora, um detalhe: a ave é a Tapera NÊ-via."];
  const r = await revisarOrtografia(llmAnthropic(), [...textos.slice(0, 40), ...controle, ...textos.slice(40)]);
  const custo = r.custo, trocas = r.trocas.filter((x) => !controle.some((c) => c.includes(x.de.trim())));
  console.log(`TELA ${p} controle: achou ${controle.filter((c) => r.trocas.some((x) => c.includes(x.de.trim()))).length} de ${controle.length}`);
  console.log(`TELA ${p} ${v.titulo}: ${trocas.length} troca(s) em ${textos.length} textos${custo ? ` | US$ ${custo.usd.toFixed(3)}` : ""}`);
  for (const x of trocas) {
    const onde = roteiro.cenas.flatMap((c, i) => (textosDoRoteiro({ ...roteiro, cenas: [c] }).some((t) => t.includes(x.de.trim())) ? [i + 1] : []));
    console.log(`TELA   "${x.de}" vira "${x.para}" | cenas ${onde.join(", ") || "só no desenho"} | ${x.motivo}`);
  }
  process.exit(0);
}
for (const [k, d] of Object.entries(desenhos)) {
  if (cena && Number(cena) !== Number(k) + 1) continue;
  console.log(`TELA cena ${Number(k) + 1}: ${JSON.stringify(textosDoDesenho(d.html))}`);
  if (cena) for (const l of d.html.split("\n")) for (let i = 0; i < Math.max(1, l.length); i += 1500) console.log(`HTML ${l.slice(i, i + 1500)}`);
}
