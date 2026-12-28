/**
 * Tabela de preços usada para estimar o custo de cada vídeo (US$). Conferida em dez/2026:
 * - Claude: https://platform.claude.com/docs/en/about-claude/pricing
 * - ElevenLabs: https://elevenlabs.io/pricing/api
 * - Cloudflare Workers AI: https://developers.cloudflare.com/workers-ai/platform/pricing/
 * Atualize aqui quando os preços mudarem.
 */
export const PRECOS = {
  claude: {
    "claude-sonnet-5-6": { entrada: 2 / 1e6, saida: 10 / 1e6 },
    "claude-sonnet-5-5": { entrada: 2 / 1e6, saida: 10 / 1e6 },
    "claude-haiku-5-5": { entrada: 0.1 / 1e6, saida: 0.5 / 1e6 },
    "claude-opus-5-5": { entrada: 4 / 1e6, saida: 20 / 1e6 },
    "claude-opus-5-6": { entrada: 4 / 1e6, saida: 20 / 1e6 },
  } as Record<string, { entrada: number; saida: number }>,
  /** Pesquisa na web da API da Anthropic: US$ 10 por mil buscas. */
  buscaWeb: 10 / 1000,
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

/** `entrada` é o total de tokens de entrada; a parte gravada no cache de 1 h custa 2x e a lida do cache custa 0,05x. */
export function custoClaude(modelo: string, entrada: number, saida: number, cache = { gravado: 0, lido: 0 }) {
  const p = PRECOS.claude[modelo];
  return p ? (entrada + cache.gravado - 0.95 * cache.lido) * p.entrada + saida * p.saida : 0;
}

export function custoElevenLabs(modelo: string, caracteres: number) {
  return caracteres * (PRECOS.elevenlabs[modelo] ?? 0.08 / 1000);
}

/** Neurons de uma imagem FLUX.2: o dev cobra por tile de 512x512 e por passo; o klein, por megapixel. */
export function neuronsFlux2(modelo: string, largura: number, altura: number, passos: number) {
  if (modelo.endsWith("-dev")) return Math.ceil(largura / 512) * Math.ceil(altura / 512) * 37.5 * passos;
  const [primeiro, outros] = modelo.endsWith("-klein-9b") ? [1363.64, 181.82] : [104.2, 104.2];
  return primeiro + Math.max(0, (largura * altura) / 1048576 - 1) * outros;
}

/** Neurons de uma imagem flux-1-schnell (tiles de 512x512 + passos). */
export function neuronsFluxSchnell(largura: number, altura: number, passos: number) {
  const tiles = Math.ceil(largura / 512) * Math.ceil(altura / 512);
  return tiles * 4.8 + passos * 9.6;
}
