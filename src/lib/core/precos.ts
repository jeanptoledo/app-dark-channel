/**
 * Tabela de preços usada para estimar o custo de cada vídeo (US$). Conferida em dez/2026:
 * - Claude: https://platform.claude.com/docs/en/about-claude/pricing
 * - ElevenLabs: https://elevenlabs.io/pricing/api
 * - Cloudflare Workers AI: https://developers.cloudflare.com/workers-ai/platform/pricing/
 * Atualize aqui quando os preços mudarem.
 */
export const PRECOS = {
  claude: {
    "claude-sonnet-5-5": { entrada: 2 / 1e6, saida: 10 / 1e6 },
    "claude-haiku-5-5": { entrada: 0.1 / 1e6, saida: 0.5 / 1e6 },
    "claude-opus-5-5": { entrada: 4 / 1e6, saida: 20 / 1e6 },
    "claude-opus-5-6": { entrada: 4 / 1e6, saida: 20 / 1e6 },
  } as Record<string, { entrada: number; saida: number }>,
  elevenlabs: {
    eleven_multilingual_v2: 0.08 / 1000,
    eleven_v3: 0.08 / 1000,
    eleven_flash_v2_5: 0.04 / 1000,
    eleven_turbo_v2_5: 0.04 / 1000,
  } as Record<string, number>,
  cloudflare: {
    // US$ 0,011 por 1.000 neurons acima de 10 mil/dia grátis. flux-1-schnell: 4,8 neurons por tile 512x512 + 9,6 por passo.
    porMilNeurons: 0.011,
    neuronsGratisPorDia: 10_000,
  },
};

export function custoClaude(modelo: string, entrada: number, saida: number) {
  const p = PRECOS.claude[modelo];
  return p ? entrada * p.entrada + saida * p.saida : 0;
}

export function custoElevenLabs(modelo: string, caracteres: number) {
  return caracteres * (PRECOS.elevenlabs[modelo] ?? 0.08 / 1000);
}

/** Neurons de uma imagem flux-1-schnell (tiles de 512x512 + passos). */
export function neuronsFluxSchnell(largura: number, altura: number, passos: number) {
  const tiles = Math.ceil(largura / 512) * Math.ceil(altura / 512);
  return tiles * 4.8 + passos * 9.6;
}
