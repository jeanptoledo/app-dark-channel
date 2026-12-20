import fs from "node:fs/promises";
import { neuronsFluxSchnell, PRECOS } from "../core/precos";
import { executar } from "../core/processo";
import type { Template } from "../core/template";
import type { Custo } from "../core/tipos";

export interface Imagem {
  /** Gera uma imagem JPEG para `prompt` em `destino`. A montagem recorta e anima depois. */
  gerar(prompt: string, destino: string): Promise<Custo>;
}

/** Junta a descrição da cena com o estilo fixo do canal. */
export function promptCompleto(t: Template, cena: string) {
  const negativo = t.visual.negativo ? ` Avoid: ${t.visual.negativo}.` : "";
  return `${cena.trim()}. Style: ${t.visual.estilo.trim()}.${negativo}`;
}

/**
 * Cloudflare Workers AI com FLUX.1 [schnell] (licença Apache 2.0). Os primeiros 10 mil neurons por dia são grátis,
 * o que dá cerca de 170 imagens/dia. https://developers.cloudflare.com/workers-ai/models/flux-1-schnell/
 */
export function imagemCloudflare(t: Template, conta = process.env.CLOUDFLARE_ACCOUNT_ID, token = process.env.CLOUDFLARE_API_TOKEN): Imagem {
  if (!conta || !token) throw new Error("Faltam CLOUDFLARE_ACCOUNT_ID e CLOUDFLARE_API_TOKEN.");
  const passos = 4; // FLUX schnell foi feito para 4 passos; mais passos gastam a cota grátis sem ganho visível
  return {
    async gerar(prompt, destino) {
      const r = await fetch(`https://api.cloudflare.com/client/v4/accounts/${conta}/ai/run/${t.visual.modelo}`, {
        method: "POST",
        headers: { authorization: `Bearer ${token}`, "content-type": "application/json" },
        body: JSON.stringify({ prompt: promptCompleto(t, prompt).slice(0, 2000), steps: passos }),
      });
      const corpo = (await r.json().catch(() => null)) as { success?: boolean; result?: { image?: string }; errors?: unknown } | null;
      if (!r.ok || !corpo?.result?.image) throw new Error(`Cloudflare ${r.status}: ${JSON.stringify(corpo?.errors ?? corpo).slice(0, 300)}`);
      await fs.writeFile(destino, Buffer.from(corpo.result.image, "base64"));
      // Custo só acima da franquia diária grátis; aqui registramos o valor cheio para saber quanto custaria.
      const neurons = neuronsFluxSchnell(1024, 1024, passos);
      const usd = (neurons / 1000) * PRECOS.cloudflare.porMilNeurons;
      return { provedor: "cloudflare", item: t.visual.modelo, usd, quantidade: neurons, unidade: "neurons" };
    },
  };
}

/** Imagem de teste: um degradê aleatório, para testar a montagem sem gastar. */
export function imagemTeste(): Imagem {
  let semente = 1;
  return {
    async gerar(_prompt, destino) {
      await executar("ffmpeg", ["-y", "-loglevel", "error", "-f", "lavfi", "-i", `gradients=s=1024x1024:seed=${semente++}:n=3`, "-frames:v", "1", "-q:v", "3", destino]);
      return { provedor: "teste", item: "imagem", usd: 0 };
    },
  };
}
