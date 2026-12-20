import { z } from "zod";

/** Uma ideia de pauta gerada para o canal. */
export const IdeiaSchema = z.object({
  titulo: z.string().describe("Título provisório, até 70 caracteres"),
  pergunta_central: z.string().describe("A pergunta que prende o público"),
  resumo: z.string().describe("2 ou 3 frases sobre o caso"),
  termos_de_busca: z.array(z.string()).describe("2 a 4 termos para pesquisar na Wikipedia em português"),
  pontuacao: z.number().int().min(1).max(10).describe("Potencial de audiência e originalidade, de 1 a 10"),
  motivo: z.string().describe("Por que esta pauta funciona, em uma frase"),
});
export type Ideia = z.infer<typeof IdeiaSchema>;
export const ListaIdeiasSchema = z.object({ ideias: z.array(IdeiaSchema) });

export const CenaSchema = z.object({
  narracao: z.string().describe("Texto falado nesta cena"),
  imagem: z.string().describe("Descrição visual da cena em inglês, concreta, sem texto na imagem"),
  ano: z.string().optional().describe("Ano principal citado nesta cena, só os algarismos (ex.: 1789); vazio se a cena não cita data"),
  capitulo: z.string().optional().describe("Título exato do capítulo a que a cena pertence; vazio nas cenas da introdução"),
});
export type Cena = z.infer<typeof CenaSchema>;

export const FonteSchema = z.object({ titulo: z.string(), url: z.string() });
export type Fonte = z.infer<typeof FonteSchema>;

export const RoteiroSchema = z.object({
  titulo: z.string(),
  cenas: z.array(CenaSchema),
  fontes: z.array(FonteSchema).describe("Somente fontes que estavam no material de pesquisa"),
});
export type Roteiro = z.infer<typeof RoteiroSchema>;

export const ChecagemSchema = z.object({
  aprovado: z.boolean().describe("true se não há erro factual grave"),
  problemas: z.array(
    z.object({
      trecho: z.string(),
      problema: z.string(),
      gravidade: z.enum(["baixa", "media", "alta"]),
    }),
  ),
  resumo: z.string(),
});
export type Checagem = z.infer<typeof ChecagemSchema>;

export const MetadadosSchema = z.object({
  titulo: z.string().describe("Título final do YouTube, até 70 caracteres"),
  descricao: z.string().describe("Descrição com 2 parágrafos e capítulos"),
  tags: z.array(z.string()),
  texto_capa: z.string().describe("Texto curto e forte para a capa"),
  prompt_capa: z.string().describe("Descrição visual da capa em inglês"),
});
export type Metadados = z.infer<typeof MetadadosSchema>;

/** Um gasto de API, para somar o custo de cada vídeo. */
/** Um consumo de API: quanto custou (US$) e quanto foi usado (tokens, caracteres, neurons ou unidades de quota). */
export type Custo = { provedor: string; item: string; usd: number; tokensEntrada?: number; tokensSaida?: number; quantidade?: number; unidade?: string };
