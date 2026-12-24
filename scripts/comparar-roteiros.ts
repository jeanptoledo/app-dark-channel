/**
 * Compara o jeito novo de escrever (pesquisa funda, esqueleto e Opus antes do comitê) com o anterior, na mesma pauta e com
 * os mesmos modelos, sem mudar o vídeo. No fim, o mesmo comitê avalia as duas versões finais duas vezes, com a mesma pesquisa.
 * Uso: npx tsx scripts/comparar-roteiros.ts 5467c5f3
 */
import { aprofundarPesquisa } from "../src/lib/core/aprofundar";
import { supabaseServico } from "../src/lib/core/banco";
import { avaliarRoteiro, escreverRoteiro } from "../src/lib/core/etapas";
import { pesquisarAmpla } from "../src/lib/core/pesquisa";
import { validarTemplate } from "../src/lib/core/template";
import type { Custo } from "../src/lib/core/tipos";
import { llmAnthropic } from "../src/lib/provedores/llm";

const db = supabaseServico();
const p = (process.argv[2] ?? "").trim();
const { data: vs } = await db.from("videos").select("id, canal_id, titulo, ideias(titulo, pergunta_central, resumo, termos_de_busca), canais(template)").gte("id", `${p}-0000-0000-0000-000000000000`).lte("id", `${p}-ffff-ffff-ffff-ffffffffffff`).limit(1);
const v = vs?.[0];
const ideia = (Array.isArray(v?.ideias) ? v.ideias[0] : v?.ideias) as { titulo: string; pergunta_central: string; resumo: string; termos_de_busca: string[] } | null;
if (!v || !ideia) throw new Error("vídeo sem pauta");
const t = validarTemplate((v.canais as unknown as { template: unknown }).template);
const llm = llmAnthropic();
const usd = (cs: Custo[]) => cs.reduce((a, c) => a + c.usd, 0);
const log = (x: string) => console.log(`CMP ${x}`);

const base = await pesquisarAmpla(ideia.termos_de_busca.length ? ideia.termos_de_busca : [ideia.titulo], t.idioma.split("-")[0]);
const antes = { ...t, qualidade: { ...t.qualidade, revisao_final: false, comite: { ...t.qualidade.comite, esqueleto: false } } };
const novoT = { ...t, qualidade: { ...t.qualidade, revisao_final: true, comite: { ...t.qualidade.comite, esqueleto: true } } };
const [a, n] = await Promise.all([
  escreverRoteiro(antes, llm, ideia, base, undefined, (e) => console.log(`  [antes] ${e}`)).then((r) => ({ ...r, material: base })),
  (async () => {
    const f = await aprofundarPesquisa(novoT, llm, ideia, base, (e) => console.log(`  [novo] ${e}`));
    const r = await escreverRoteiro(novoT, llm, ideia, f.material, undefined, (e) => console.log(`  [novo] ${e}`));
    return { ...r, custos: [...f.custos, ...r.custos], material: f.material };
  })(),
]);
for (const [nome, r] of [["antes", a], ["novo", n]] as const) {
  const c = r.checagem?.comite;
  const palavras = r.roteiro.cenas.reduce((x, y) => x + y.narracao.split(/\s+/).length, 0);
  log(`${nome}: notas ${c?.ciclos.map((x) => x.nota.toFixed(1)).join(" -> ")} | ${r.roteiro.cenas.length} cenas, ${palavras} palavras | material ${r.material.texto.length} caracteres, ${r.material.fontes.length} fontes | US$ ${usd(r.custos).toFixed(2)}`);
  if (c?.parada) log(`${nome}: ${c.parada}`);
  const itens = new Map<string, number>();
  for (const x of r.custos) itens.set(x.item, (itens.get(x.item) ?? 0) + x.usd);
  log(`${nome} custos: ${[...itens].map(([k, u]) => `${k} ${u.toFixed(3)}`).join("; ")}`);
}
const e = n.checagem?.comite?.esqueleto;
if (e) log(`esqueleto: ${e.versoes.map((x) => JSON.stringify(x.notas)).join(" -> ")} | ${e.plano.duracao_minutos} min (${e.plano.motivo_duracao})`);
const rf = n.checagem?.revisao_final;
if (rf) {
  log(`Opus: ${rf.conferencias} conferência(s), US$ ${rf.custo_usd.toFixed(3)}, ${rf.correcoes.length} correções, ${rf.duvidas.length} dúvidas`);
  for (const c of rf.correcoes) log(`  correção cena ${c.cena}${c.aplicada ? "" : " (não aplicada)"}: "${c.trecho}" => "${c.correcao}" | ${c.motivo}`);
}
for (const f of n.material.fontes) log(`fonte: ${f.titulo.slice(0, 80)} ${f.url}`);
// Júri: mesma pesquisa para os dois. A média de duas avaliações reduz a variação natural das notas.
const juri = await Promise.all([a, n].map((r) => Promise.all([1, 2].map(() => avaliarRoteiro(t, llm, r.roteiro, n.material, null, t.qualidade.comite.nota_minima)))));
juri.forEach((js, k) => log(`júri ${k ? "novo" : "antes"}: ${js.map((j) => `${j.parecer.nota_geral} (${j.parecer.membros.map((m) => m.nota).join("/")})`).join(" e ")}`));
const todos = [...a.custos, ...n.custos, ...juri.flat().map((j) => j.custo)];
log(`custo total do teste: US$ ${usd(todos).toFixed(2)}`);
await db.from("custos").insert({ canal_id: v.canal_id, video_id: v.id, provedor: "anthropic", item: "teste: comparação de roteiros", usd: usd(todos), quantidade: todos.length, unidade: "chamadas" });
await db.from("videos").select("metadados").eq("id", v.id).single().then(({ data }) => db.from("videos").update({ metadados: { ...((data?.metadados ?? {}) as object), teste_roteiro_novo: { quando: new Date().toISOString(), roteiro: n.roteiro, checagem: n.checagem } } }).eq("id", v.id));
