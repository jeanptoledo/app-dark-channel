import { idDaVoz, type Template } from "../core/template";
import { imagemCloudflare, imagemComReserva, imagemTeste, imagemWikimedia, imagemAcervos, imagemOpenverse, type Imagem } from "./imagem";
import { animadorHiggsfield, type Animador } from "./clipe";
import { llmAnthropic, type Llm } from "./llm";
import { vozElevenLabs, vozOpenAICompativel, vozTeste, type Voz } from "./voz";

export type Provedores = { llm: Llm; voz: Voz; imagem: Imagem; acervo?: Imagem; animador?: Animador };

/** Escolhe os adaptadores conforme o template do canal. Trocar de provedor = mudar o template. */
export function criarProvedores(t: Template, nomeDaVoz?: string | null, clipes?: boolean | null): Provedores {
  const id = idDaVoz(t, nomeDaVoz);
  const voz =
    t.voz.provedor === "elevenlabs" ? vozElevenLabs(t, id) : t.voz.provedor === "openai-compativel" ? vozOpenAICompativel(t, id) : vozTeste();
  const principal = t.visual.provedor === "cloudflare" ? imagemCloudflare(t) : imagemTeste();
  const imagem =
    t.visual.provedor === "cloudflare" && t.visual.reserva === "wikimedia"
      ? imagemComReserva(principal, imagemWikimedia(), (motivo) => console.log(`  Cota de imagens da IA acabou: usando Wikimedia Commons. Motivo: ${motivo.slice(0, 200)}`))
      : principal;
  // Clipes: liga pelo template ou por vídeo (clipes = true/false no vídeo vence o template). Sem chave, fica desligado.
  const querClipes = (clipes ?? t.visual.clipes.ativo) && !!process.env.HIGGSFIELD_API_KEY;
  return { llm: llmAnthropic(), voz, imagem, acervo: t.visual.imagens_reais ? imagemAcervos([imagemWikimedia("termos"), imagemOpenverse()]) : undefined, animador: querClipes ? animadorHiggsfield(t) : undefined };
}

export type { Imagem, Llm, Voz };
