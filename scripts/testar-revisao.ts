/**
 * Testa, sem mudar o vídeo: (1) se o modelo do roteiro aceita todos os formatos de resposta que o app usa e (2) a revisão
 * final do Opus em um roteiro pronto, mostrando o que ele corrigiria e o custo. Uso: npx tsx scripts/testar-revisao.ts 0841a83d
 */
import Anthropic from "@anthropic-ai/sdk";
import { betaZodOutputFormat } from "@anthropic-ai/sdk/helpers/beta/zod";
import { supabaseServico } from "../src/lib/core/banco";
import { avaliarPautas, avaliarRoteiro, dirigirArte, distribuirAcervo, escreverRoteiro, gerarIdeias, revisarFinal } from "../src/lib/core/etapas";
import { pesquisarAmpla } from "../src/lib/core/pesquisa";
import { validarTemplate } from "../src/lib/core/template";
import type { Checagem, Ideia, Roteiro } from "../src/lib/core/tipos";
import { llmAnthropic, MODELOS, type Llm } from "../src/lib/provedores/llm";

const db = supabaseServico();
const p = (process.argv[2] ?? "").trim();
const { data: vs } = await db.from("videos").select("id, canal_id, titulo, roteiro, checagem, ideias(titulo, pergunta_central, resumo, termos_de_busca), canais(template)").gte("id", `${p}-0000-0000-0000-000000000000`).lte("id", `${p}-ffff-ffff-ffff-ffffffffffff`).limit(1);
const v = vs?.[0];
if (!v?.roteiro) throw new Error("vídeo sem roteiro");
const t = validarTemplate((v.canais as unknown as { template: unknown }).template);
const roteiro = v.roteiro as Roteiro;
const ideia = ((Array.isArray(v.ideias) ? v.ideias[0] : v.ideias) ?? { titulo: v.titulo, pergunta_central: "", resumo: "", termos_de_busca: [] }) as Ideia;
const material = await pesquisarAmpla(ideia.termos_de_busca.length ? ideia.termos_de_busca : [roteiro.titulo], t.idioma.split("-")[0]);

// 1. Formatos: pedido com limite mínimo de resposta. Um formato recusado volta como erro 400 antes de gerar qualquer texto.
const api = new Anthropic();
class Aceito extends Error {}
const sonda: Llm = {
  async gerar({ tarefa, schema }) {
    await api.beta.messages.create({
      model: MODELOS[tarefa], max_tokens: 1, messages: [{ role: "user", content: "oi" }],
      output_config: { effort: "low", format: betaZodOutputFormat(schema) },
      ...(tarefa !== "rapido" ? { betas: ["server-side-fallback-2026-07-01"], fallbacks: "default" as const } : {}),
    });
    throw new Aceito();
  },
};
const provas: [string, () => Promise<unknown>][] = [
  ["pautas", () => gerarIdeias(t, sonda, [])],
  ["comitê de pautas", () => avaliarPautas(t, sonda, [{ ...ideia, pontuacao: 5, motivo: "" }], [null])],
  ["escrita do roteiro", () => escreverRoteiro(t, sonda, ideia, material)],
  ["comitê do roteiro", () => avaliarRoteiro(t, sonda, roteiro, material, null)],
  ["diretor de arte", () => dirigirArte(t, sonda, roteiro)],
  ["imagens do acervo", () => distribuirAcervo(t, sonda, roteiro, [{ arquivo: "a", descricao: "a", categorias: "", data: "" }])],
  ["revisão final", () => revisarFinal(t, sonda, roteiro, material, null)],
];
const formatos = Promise.all(provas.map(async ([nome, f]) => {
  const r = await f().then(() => "sem chamada", (e) => (e instanceof Aceito ? "ok" : `ERRO ${e instanceof Error ? e.message.slice(0, 300) : e}`));
  console.log(`REV formato ${nome}: ${r}`);
}));

// 2. Revisão final de verdade, só leitura.
const revisao = revisarFinal(t, llmAnthropic(), roteiro, material, v.checagem as Checagem | null);
const [{ revisao: r, custo }] = await Promise.all([revisao, formatos]);
await db.from("custos").insert({ canal_id: v.canal_id, video_id: v.id, provedor: "anthropic", item: "claude-opus-5-6 (teste da revisão final)", usd: custo.usd, quantidade: custo.quantidade, unidade: "tokens" });
console.log(`REV ${roteiro.titulo}: ${roteiro.cenas.length} cenas; entrada ${custo.tokensEntrada}, saída ${custo.tokensSaida}, US$ ${custo.usd.toFixed(3)}`);
for (const c of r.correcoes) console.log(`REV correção cena ${c.cena}${c.aplicada ? "" : " (NÃO APLICÁVEL)"}: "${c.trecho}" => "${c.correcao}"${c.ano ? ` [ano ${c.ano}]` : ""} | ${c.motivo} | prova: ${c.prova}`);
for (const d of r.duvidas) console.log(`REV dúvida cena ${d.cena}: "${d.trecho}" | ${d.duvida}`);
console.log(`REV resumo: ${r.resumo}`);
