import { PRECOS } from "./core/precos";

export type LinhaCusto = {
  provedor: string;
  item: string;
  usd: number | string;
  tokens_entrada: number | null;
  tokens_saida: number | null;
  quantidade: number | string | null;
  unidade: string | null;
  video_id: string | null;
  criado_em: string;
};

export type Resumo = { provedor: string; usd: number; tokensEntrada: number; tokensSaida: number; quantidade: number; unidade: string; chamadas: number };

export const NOMES: Record<string, string> = {
  anthropic: "Anthropic (Claude)",
  elevenlabs: "ElevenLabs (voz)",
  cloudflare: "Cloudflare (imagens)",
  youtube: "YouTube (quota)",
  "tts-local": "Voz local (Kokoro)",
  higgsfield: "Higgsfield (clipes animados, estimado)",
  wikimedia: "Wikimedia Commons (grátis)",
};

/**
 * A Cloudflare dá 10 mil neurons grátis por dia (UTC). O worker grava o valor cheio de cada imagem;
 * aqui descontamos a franquia dia a dia para mostrar o que é cobrado de verdade.
 */
export function custoRealCloudflare(linhas: LinhaCusto[]) {
  const porDia = new Map<string, number>();
  for (const l of linhas) {
    if (l.provedor !== "cloudflare") continue;
    const dia = l.criado_em.slice(0, 10);
    porDia.set(dia, (porDia.get(dia) ?? 0) + Number(l.quantidade ?? 0));
  }
  let usd = 0;
  for (const n of porDia.values()) usd += (Math.max(0, n - PRECOS.cloudflare.neuronsGratisPorDia) / 1000) * PRECOS.cloudflare.porMilNeurons;
  return { usd, dias: porDia };
}

export function resumir(linhas: LinhaCusto[]): Resumo[] {
  const m = new Map<string, Resumo>();
  for (const l of linhas) {
    const r = m.get(l.provedor) ?? { provedor: l.provedor, usd: 0, tokensEntrada: 0, tokensSaida: 0, quantidade: 0, unidade: l.unidade ?? "", chamadas: 0 };
    r.usd += Number(l.usd);
    r.tokensEntrada += l.tokens_entrada ?? 0;
    r.tokensSaida += l.tokens_saida ?? 0;
    r.quantidade += Number(l.quantidade ?? 0);
    r.unidade ||= l.unidade ?? "";
    r.chamadas += 1;
    m.set(l.provedor, r);
  }
  const cf = m.get("cloudflare");
  if (cf) cf.usd = custoRealCloudflare(linhas).usd;
  return [...m.values()].sort((a, b) => b.usd - a.usd);
}

export const total = (r: Resumo[]) => r.reduce((a, x) => a + x.usd, 0);
export const num = (n: number) => Math.round(n).toLocaleString("pt-BR");
