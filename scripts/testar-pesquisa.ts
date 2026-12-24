/** Roda só a pesquisa funda de uma pauta e mostra custo, fontes e o dossiê (não muda o vídeo). Uso: npx tsx scripts/testar-pesquisa.ts 5467c5f3 */
import { aprofundarPesquisa } from "../src/lib/core/aprofundar";
import { supabaseServico } from "../src/lib/core/banco";
import { pesquisarAmpla } from "../src/lib/core/pesquisa";
import { validarTemplate } from "../src/lib/core/template";
import { llmAnthropic } from "../src/lib/provedores/llm";

const db = supabaseServico();
const p = (process.argv[2] ?? "").trim();
const { data: vs } = await db.from("videos").select("id, canal_id, ideias(titulo, pergunta_central, resumo, termos_de_busca), canais(template)").gte("id", `${p}-0000-0000-0000-000000000000`).lte("id", `${p}-ffff-ffff-ffff-ffffffffffff`).limit(1);
const v = vs?.[0];
const ideia = (Array.isArray(v?.ideias) ? v.ideias[0] : v?.ideias) as { titulo: string; pergunta_central: string; resumo: string; termos_de_busca: string[] } | null;
if (!v || !ideia) throw new Error("vídeo sem pauta");
const t = validarTemplate((v.canais as unknown as { template: unknown }).template);
const base = await pesquisarAmpla(ideia.termos_de_busca.length ? ideia.termos_de_busca : [ideia.titulo], t.idioma.split("-")[0]);
const { material, custos } = await aprofundarPesquisa(t, llmAnthropic(), ideia, base);
for (const c of custos) console.log(`PSQ ${c.item}: US$ ${c.usd.toFixed(3)} (entrada ${c.tokensEntrada ?? "-"}, saída ${c.tokensSaida ?? "-"}, quantidade ${c.quantidade})`);
console.log(`PSQ material ${base.texto.length} -> ${material.texto.length} caracteres; fontes ${base.fontes.length} -> ${material.fontes.length}`);
for (const l of (material.blocos?.at(-1) ?? "").split("\n")) if (l.trim()) console.log(`PSQ | ${l}`);
await db.from("custos").insert({ canal_id: v.canal_id, video_id: v.id, provedor: "anthropic", item: "teste: pesquisa funda", usd: custos.reduce((a, c) => a + c.usd, 0), quantidade: custos.length, unidade: "chamadas" });
