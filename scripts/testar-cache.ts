/**
 * Mede o cache de prompt: o comitê avalia o mesmo roteiro duas vezes (como em dois ciclos) e mostra quanto foi gravado
 * e lido do cache. Também soma a entrada e a saída do Sonnet nos últimos 4 dias. Uso: npx tsx scripts/testar-cache.ts 0841a83d
 */
import { supabaseServico } from "../src/lib/core/banco";
import { avaliarRoteiro } from "../src/lib/core/etapas";
import { pesquisarAmpla } from "../src/lib/core/pesquisa";
import { validarTemplate } from "../src/lib/core/template";
import type { Roteiro } from "../src/lib/core/tipos";
import { llmAnthropic } from "../src/lib/provedores/llm";

const db = supabaseServico();
const linhas: { usd: number; tokens_entrada: number | null; tokens_saida: number | null }[] = [];
for (let de = 0; ; de += 1000) {
  const { data } = await db.from("custos").select("usd, tokens_entrada, tokens_saida").ilike("item", "%sonnet%(roteiro)%").gte("criado_em", new Date(Date.now() - 4 * 86400_000).toISOString()).order("id").range(de, de + 999);
  linhas.push(...((data ?? []) as typeof linhas));
  if (!data || data.length < 1000) break;
}
const soma = (f: (l: (typeof linhas)[number]) => number) => linhas.reduce((a, l) => a + f(l), 0);
const ent = soma((l) => l.tokens_entrada ?? 0), sai = soma((l) => l.tokens_saida ?? 0);
console.log(`Sonnet em 4 dias: ${linhas.length} chamadas, US$ ${soma((l) => Number(l.usd)).toFixed(2)}; entrada ${ent} tokens (US$ ${(ent * 2 / 1e6).toFixed(2)}), saída ${sai} tokens (US$ ${(sai * 10 / 1e6).toFixed(2)})`);

const p = (process.argv[2] ?? "").trim();
const { data: vs } = await db.from("videos").select("id, canal_id, roteiro, ideias(termos_de_busca), canais(template)").gte("id", `${p}-0000-0000-0000-000000000000`).lte("id", `${p}-ffff-ffff-ffff-ffffffffffff`).limit(1);
const v = vs?.[0];
if (!v?.roteiro) throw new Error("vídeo sem roteiro");
const t = validarTemplate((v.canais as unknown as { template: unknown }).template);
const roteiro = v.roteiro as Roteiro;
const ideia = (Array.isArray(v.ideias) ? v.ideias[0] : v.ideias) as { termos_de_busca: string[] } | null;
const material = await pesquisarAmpla(ideia?.termos_de_busca?.length ? ideia.termos_de_busca : [roteiro.titulo], t.idioma.split("-")[0]);
console.log(`material: ${material.texto.length} caracteres`);
for (const n of [1, 2]) {
  const { custo, parecer } = await avaliarRoteiro(t, llmAnthropic(), roteiro, material, null, t.qualidade.comite.nota_minima);
  await db.from("custos").insert({ canal_id: v.canal_id, video_id: v.id, provedor: "anthropic", item: "teste do cache de prompt", usd: custo.usd, quantidade: custo.quantidade, unidade: "tokens" });
  console.log(`ciclo ${n}: entrada ${custo.tokensEntrada} (gravado ${custo.cache?.gravado}, lido ${custo.cache?.lido}), saída ${custo.tokensSaida}, US$ ${custo.usd.toFixed(4)}; nota ${parecer.nota_geral}, ${parecer.membros.reduce((a, m) => a + m.melhorias.length, 0)} pedidos (${custo.item})`);
}
