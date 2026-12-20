import type { Template } from "../core/template";
import { imagemCloudflare, imagemTeste, type Imagem } from "./imagem";
import { llmAnthropic, type Llm } from "./llm";
import { vozElevenLabs, vozOpenAICompativel, vozTeste, type Voz } from "./voz";

export type Provedores = { llm: Llm; voz: Voz; imagem: Imagem };

/** Escolhe os adaptadores conforme o template do canal. Trocar de provedor = mudar o template. */
export function criarProvedores(t: Template): Provedores {
  const voz =
    t.voz.provedor === "elevenlabs" ? vozElevenLabs(t) : t.voz.provedor === "openai-compativel" ? vozOpenAICompativel(t) : vozTeste();
  const imagem = t.visual.provedor === "cloudflare" ? imagemCloudflare(t) : imagemTeste();
  return { llm: llmAnthropic(), voz, imagem };
}

export type { Imagem, Llm, Voz };
