import { idDaVoz, type Template } from "../core/template";
import { imagemCloudflare, imagemComReserva, imagemTeste, imagemWikimedia, type Imagem } from "./imagem";
import { llmAnthropic, type Llm } from "./llm";
import { vozElevenLabs, vozOpenAICompativel, vozTeste, type Voz } from "./voz";

export type Provedores = { llm: Llm; voz: Voz; imagem: Imagem; acervo?: Imagem };

/** Escolhe os adaptadores conforme o template do canal. Trocar de provedor = mudar o template. */
export function criarProvedores(t: Template, nomeDaVoz?: string | null): Provedores {
  const id = idDaVoz(t, nomeDaVoz);
  const voz =
    t.voz.provedor === "elevenlabs" ? vozElevenLabs(t, id) : t.voz.provedor === "openai-compativel" ? vozOpenAICompativel(t, id) : vozTeste();
  const principal = t.visual.provedor === "cloudflare" ? imagemCloudflare(t) : imagemTeste();
  const imagem =
    t.visual.provedor === "cloudflare" && t.visual.reserva === "wikimedia"
      ? imagemComReserva(principal, imagemWikimedia(), () => console.log("  Cota de imagens da IA acabou: usando Wikimedia Commons (domínio público)."))
      : principal;
  return { llm: llmAnthropic(), voz, imagem, acervo: t.visual.imagens_reais ? imagemWikimedia("termos") : undefined };
}

export type { Imagem, Llm, Voz };
