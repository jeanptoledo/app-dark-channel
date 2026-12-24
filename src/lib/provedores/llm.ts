import Anthropic from "@anthropic-ai/sdk";
import { betaZodOutputFormat } from "@anthropic-ai/sdk/helpers/beta/zod";
import type { z } from "zod";
import { custoClaude } from "../core/precos";
import type { Custo } from "../core/tipos";

export type PedidoLlm<T> = {
  /** "roteiro" = Sonnet 5.6 (escrita e comitê); "rapido" = Haiku 5.5 (classificar, checar, SEO); "animador" = Opus 5.6 (animações sob medida); "revisor" = Opus 5.6 (revisão final do roteiro). */
  // maxTokens inclui o raciocínio do modelo (thinking), por isso os limites são folgados.
  tarefa: "roteiro" | "rapido" | "animador" | "revisor";
  sistema: string;
  prompt: string;
  /**
   * Blocos fixos que vêm antes de `prompt` e se repetem em chamadas seguidas (ex.: material de pesquisa nos ciclos do
   * comitê). Ficam no cache da API por 1 h: gravar custa 2x a entrada e reler custa 0,05x. O texto precisa ser idêntico.
   */
  prefixo?: string[];
  schema: z.ZodType<T>;
  maxTokens?: number;
};

export interface Llm {
  gerar<T>(pedido: PedidoLlm<T>): Promise<{ dados: T; custo: Custo }>;
}

/**
 * Quanto cada modelo raciocina antes de responder (o raciocínio é cobrado como saída). O Sonnet 5.6 usa "medium", o padrão
 * dele: em "high" a avaliação do comitê escreveu 4x mais que no Sonnet 5.5 e custou quase o triplo (medido em 24/12/2026).
 */
const ESFORCO = { roteiro: "medium", rapido: "low", animador: "high", revisor: "high" } as const;

export const MODELOS = { roteiro: "claude-sonnet-5-6", rapido: "claude-haiku-5-5", animador: "claude-opus-5-6", revisor: "claude-opus-5-6" } as const;

/**
 * Claude com saída estruturada (JSON validado pelo schema Zod).
 * No Sonnet e no Opus liga o "fallback" do servidor: se um classificador de segurança recusar um roteiro
 * (temas de crimes históricos podem disparar falso positivo), a própria API tenta de novo em outro modelo.
 */
export function llmAnthropic(apiKey = process.env.ANTHROPIC_API_KEY): Llm {
  const client = new Anthropic({ apiKey });
  return {
    async gerar<T>({ tarefa, sistema, prompt, prefixo, schema, maxTokens = 16000 }: PedidoLlm<T>) {
      const model = MODELOS[tarefa];
      const blocos = (prefixo ?? []).filter(Boolean);
      const conteudo = blocos.length
        ? [
            // Um ponto de cache no último bloco fixo; a API acha sozinha os blocos anteriores já gravados.
            ...blocos.map((text, k) => ({ type: "text" as const, text, ...(k === blocos.length - 1 ? { cache_control: { type: "ephemeral" as const, ttl: "1h" as const } } : {}) })),
            { type: "text" as const, text: prompt },
          ]
        : prompt;
      // Resposta cortada no meio (o raciocínio gastou o limite) chega como JSON incompleto: tenta de novo com o dobro do limite.
      const pedir = async (limite: number) => client.beta.messages.parse({
        model,
        max_tokens: limite,
        system: sistema,
        messages: [{ role: "user", content: conteudo }],
        output_config: { effort: ESFORCO[tarefa], format: betaZodOutputFormat(schema) },
        ...(tarefa !== "rapido" ? { betas: ["server-side-fallback-2026-07-01"], fallbacks: "default" as const } : {}),
      }, { timeout: 20 * 60 * 1000 });
      let limite = maxTokens;
      let repetiu = false;
      let resposta: Awaited<ReturnType<typeof pedir>> | undefined;
      for (;;) {
        try {
          resposta = await pedir(limite);
          // Raro: a resposta saiu fora do formato pedido (motivo novo do Sonnet 5.6 e do Opus 5.6). Pede de novo uma vez.
          if ((resposta.stop_reason as string) === "schema_enforcement_failed" && !repetiu) {
            repetiu = true;
            continue;
          }
          if (resposta.stop_reason !== "max_tokens") break;
        } catch (e) {
          if (!/Failed to parse structured output/i.test(String(e))) throw e;
        }
        if (limite >= 64000) break;
        limite = Math.min(limite * 2, 64000);
        console.log(`  resposta do modelo cortada (${tarefa}); tentando com ${limite} tokens`);
      }
      if (!resposta) throw new Error("Resposta cortada mesmo com 64000 tokens; o pedido está grande demais.");
      if (resposta.stop_reason === "refusal") {
        throw new Error(`O modelo recusou a tarefa (${resposta.stop_details?.category ?? "sem categoria"}). Ajuste a pauta.`);
      }
      if (resposta.stop_reason === "max_tokens") throw new Error("Resposta cortada por limite de tokens; aumente maxTokens.");
      if (!resposta.parsed_output) throw new Error("O modelo não devolveu o formato esperado.");
      const u = resposta.usage;
      const cache = { gravado: u.cache_creation_input_tokens ?? 0, lido: u.cache_read_input_tokens ?? 0 };
      const entrada = u.input_tokens + cache.gravado + cache.lido;
      return {
        dados: resposta.parsed_output as T,
        custo: { provedor: "anthropic", item: `${resposta.model} (${tarefa})`, usd: custoClaude(model, entrada, u.output_tokens, cache), cache, tokensEntrada: entrada, tokensSaida: u.output_tokens, quantidade: entrada + u.output_tokens, unidade: "tokens" },
      };
    },
  };
}

/** LLM de teste: devolve o que a função `resposta` mandar, sem chamar API nenhuma. */
export function llmTeste(resposta: (pedido: PedidoLlm<unknown>) => unknown): Llm {
  return {
    async gerar<T>(pedido: PedidoLlm<T>) {
      const dados = pedido.schema.parse(resposta(pedido as PedidoLlm<unknown>));
      return { dados, custo: { provedor: "teste", item: pedido.tarefa, usd: 0 } };
    },
  };
}
