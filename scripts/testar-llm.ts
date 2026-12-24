/** Uma chamada curta a cada modelo do app, com resposta estruturada, para conferir a conexão (centavos). Uso: npx tsx scripts/testar-llm.ts */
import { z } from "zod";
import { llmAnthropic } from "../src/lib/provedores/llm";

const schema = z.object({ capital: z.string(), numeros: z.array(z.number()) });
await Promise.all(
  (["rapido", "roteiro", "animador", "revisor"] as const).map(async (tarefa) => {
    const t0 = Date.now();
    const r = await llmAnthropic().gerar({ tarefa, sistema: "Responda no formato pedido.", prompt: "Capital do Acre e os números de 1 a 5.", schema, maxTokens: 4000 });
    console.log(`LLM ${tarefa}: ${JSON.stringify(r.dados)} | ${r.custo.item} | US$ ${r.custo.usd.toFixed(4)} | ${((Date.now() - t0) / 1000).toFixed(1)} s`);
  }),
);
