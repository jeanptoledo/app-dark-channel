import { z } from "zod";
import type { Llm } from "../provedores/llm";
import type { Custo, Roteiro } from "./tipos";

const TrocasSchema = z.object({
  trocas: z.array(z.object({ de: z.string().describe("palavra ou trecho curto exatamente como está no texto"), para: z.string().describe("o mesmo trecho na ortografia atual"), motivo: z.string() })),
});
export type TrocaDeOrtografia = z.infer<typeof TrocasSchema>["trocas"][number];

function distancia(a: string, b: string) {
  let linha = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const nova = [i];
    for (let j = 1; j <= b.length; j++) nova[j] = Math.min(linha[j] + 1, nova[j - 1] + 1, linha[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    linha = nova;
  }
  return linha[b.length];
}

/** Só vale troca de escrita: mesma quantidade de palavras, mesmos números e grafia parecida. Nada que mude o sentido. */
export function trocaSegura(x: { de: string; para: string }, textos: string[]) {
  const de = x.de.trim(), para = x.para.trim();
  const palavras = (s: string) => s.split(/\s+/).length;
  const numeros = (s: string) => s.replace(/\D/g, "");
  if (de.length < 3 || de === para || !textos.some((t) => t.includes(de))) return false;
  return palavras(de) === palavras(para) && numeros(de) === numeros(para) && distancia(de.toLowerCase(), para.toLowerCase()) <= Math.max(2, Math.floor(de.length / 3));
}

/** Troca a palavra inteira (sem mexer em pedaço de outra palavra). */
export function trocarTexto(texto: string, x: { de: string; para: string }) {
  const de = x.de.trim().replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  return texto.replace(new RegExp(`(?<![\\p{L}\\d])${de}(?![\\p{L}\\d])`, "gu"), () => x.para.trim());
}

/** Revisor de ortografia dos textos que o público lê (legendas, telas e desenhos). Devolve só trocas seguras. */
export async function revisarOrtografia(llm: Llm, textos: string[]): Promise<{ trocas: TrocaDeOrtografia[]; custo: Custo | null }> {
  if (!textos.length) return { trocas: [], custo: null };
  const prompt = `Estes textos aparecem escritos na tela de um documentário para o YouTube. Aponte SÓ erros de escrita que o público notaria:
- ortografia, acento ou letra trocada pela norma atual do português do Brasil;
- grafia antiga dentro de citação de época (ex.: "ajil" vira "ágil", "pharmacia" vira "farmácia");
- indicação de pronúncia no lugar da escrita certa (ex.: "Tapera NÊ-via" vira "Tapera naevia").
Não aponte: nomes próprios e títulos de obras ou jornais com a grafia original, nomes científicos certos, palavras em outra língua, gírias e formas
faladas aceitas ("dum", "pra"), estilo, pontuação, maiúsculas de título, nem números. Não troque uma palavra por outra. Na dúvida, não aponte.
Sem erros, devolva a lista vazia.

${textos.map((x) => `- ${x}`).join("\n")}`;
  const { dados, custo } = await llm.gerar({ tarefa: "roteiro", sistema: "Você é revisor de textos em português do Brasil. Preciso e econômico: só aponta erro certo.", prompt, schema: TrocasSchema, maxTokens: 6000 });
  return { trocas: dados.trocas.filter((x) => trocaSegura(x, textos)), custo };
}

/** Textos de um roteiro que o público lê: narração (vira legenda), capítulos e textos das animações prontas. */
export function textosDoRoteiro(r: Roteiro) {
  return r.cenas.flatMap((c) => [
    c.narracao,
    ...(c.capitulo ? [c.capitulo] : []),
    ...(c.animacao ? [c.animacao.titulo, c.animacao.trecho, c.animacao.destaque, c.animacao.fonte, ...c.animacao.pontos.map((p) => p.nome), ...c.animacao.eventos.map((e) => e.texto)] : []),
  ]).filter(Boolean);
}

/** Aplica as trocas em todos os textos de um roteiro (devolve outro objeto). */
export function corrigirRoteiro(r: Roteiro, trocas: TrocaDeOrtografia[]): Roteiro {
  const t = (s: string) => trocas.reduce(trocarTexto, s);
  return {
    ...r,
    cenas: r.cenas.map((c) => ({
      ...c,
      narracao: t(c.narracao),
      ...(c.capitulo ? { capitulo: t(c.capitulo) } : {}),
      ...(c.animacao
        ? { animacao: { ...c.animacao, titulo: t(c.animacao.titulo), trecho: t(c.animacao.trecho), destaque: t(c.animacao.destaque), fonte: t(c.animacao.fonte), pontos: c.animacao.pontos.map((p) => ({ ...p, nome: t(p.nome) })), eventos: c.animacao.eventos.map((e) => ({ ...e, texto: t(e.texto) })) } }
        : {}),
    })),
  };
}

/** Revisa os textos de um desenho pronto e troca só dentro deles. Se a revisão falhar, o desenho segue como veio. */
export async function revisarDesenho(llm: Llm, html: string): Promise<{ html: string; custos: Custo[] }> {
  try {
    const { trocas, custo } = await revisarOrtografia(llm, textosDoDesenho(html));
    for (const x of trocas) console.log(`  ortografia no desenho: "${x.de}" vira "${x.para}" (${x.motivo.slice(0, 100)})`);
    return { html: trocas.reduce(trocarTexto, html), custos: custo ? [custo] : [] };
  } catch (e) {
    console.warn("revisão de ortografia do desenho:", e instanceof Error ? e.message.slice(0, 150) : e);
    return { html, custos: [] };
  }
}

/** Textos em português que aparecem num desenho HTML: o que está entre as tags e nas strings do script. */
export function textosDoDesenho(html: string): string[] {
  const semCss = html.replace(/<style[\s\S]*?<\/style>/gi, " ");
  const scripts = [...semCss.matchAll(/<script[^>]*>([\s\S]*?)<\/script>/gi)].map((m) => m[1]).join("\n");
  const marcacao = semCss.replace(/<script[\s\S]*?<\/script>/gi, " ").replace(/<[^>]+>/g, "\n");
  const literais = [...scripts.matchAll(/"((?:[^"\\\n]|\\.)*)"|'((?:[^'\\\n]|\\.)*)'|`((?:[^`\\]|\\.)*)`/g)].map((m) => (m[1] ?? m[2] ?? m[3]).replace(/<[^>]+>/g, "\n"));
  const achados = [marcacao, ...literais].flatMap((x) => x.split("\n")).map((x) => x.replace(/\s+/g, " ").trim());
  // Fica o que parece texto: tem palavra de 3 letras ou mais e não é código, cor, fonte ou caminho de desenho.
  return [...new Set(achados)].filter((x) => /\p{L}{3,}/u.test(x) && !/^[a-z][\w-]*$|[{};=#<>]|^\s*[MLCQAZ][\d\s.,-]|px|rgba?\(|translate|rotate|scale|serif|http|^\$/.test(x));
}
