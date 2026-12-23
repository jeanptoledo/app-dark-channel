/**
 * Mostra o que a pesquisa de imagens do tema acha para um vídeo (sem produzir): quantas imagens reais com licença boa,
 * de onde vieram e quantas cenas o pesquisador cobriria. Uso: npx tsx scripts/acervo-tema.ts 2ab5d06b
 */
import { supabaseServico } from "../src/lib/core/banco";
import { distribuirAcervo } from "../src/lib/core/etapas";
import { validarTemplate } from "../src/lib/core/template";
import type { Roteiro } from "../src/lib/core/tipos";
import { palavrasDoAssunto, pesquisarAcervoDoTema } from "../src/lib/provedores/acervo-tema";
import { llmAnthropic } from "../src/lib/provedores/llm";

const db = supabaseServico();
for (const prefixo of (process.argv[2] ?? "").split(",").map((x) => x.trim()).filter(Boolean)) {
  const { data: vs } = await db.from("videos").select("id, titulo, roteiro, canais(template)").gte("id", `${prefixo}-0000-0000-0000-000000000000`).lte("id", `${prefixo}-ffff-ffff-ffff-ffffffffffff`).limit(1);
  const v = vs?.[0];
  if (!v?.roteiro) { console.log(prefixo, ": sem roteiro"); continue; }
  const t = validarTemplate((v.canais as unknown as { template: unknown }).template);
  const roteiro = v.roteiro as Roteiro;
  const freq = new Map<string, number>();
  for (const c of roteiro.cenas) if (c.busca?.trim()) freq.set(c.busca.trim(), (freq.get(c.busca.trim()) ?? 0) + 1);
  const termos = [...freq.entries()].sort((a, b) => b[1] - a[1]).map(([b]) => b);
  const r = await pesquisarAcervoDoTema(roteiro.fontes.map((f) => f.url), termos, 300, palavrasDoAssunto([roteiro.titulo, ...termos]));
  console.log(`\n=== ${prefixo} | ${v.titulo}`);
  console.log(`fontes do roteiro: ${roteiro.fontes.length} (${roteiro.fontes.filter((f) => /wikipedia/.test(f.url)).length} da Wikipédia)`);
  console.log(`arquivos achados: artigos ${r.origem.artigos}, categorias ${r.origem.categorias}, buscas ${r.origem.buscas}; com licença boa e 640px+: ${r.itens.length}`);
  console.log(`categorias usadas: ${r.categorias.join(" | ")}`);
  const d = await distribuirAcervo(t, llmAnthropic(), roteiro, r.itens);
  const cobertas = d.atribuicoes.filter((x) => x >= 0).length;
  console.log(`cenas com imagem real escolhida: ${cobertas} de ${roteiro.cenas.length} (custo US$ ${d.custo?.usd.toFixed(3) ?? "0"})`);
  for (const [i, k] of d.atribuicoes.entries()) if (k >= 0) console.log(`cena ${i + 1}: ${r.itens[k].arquivo.slice(0, 100)} [${r.itens[k].licenca}] | ${roteiro.cenas[i].narracao.slice(0, 80)}`);
}
