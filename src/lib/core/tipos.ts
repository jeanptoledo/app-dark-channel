import { z } from "zod";

/** Uma ideia de pauta gerada para o canal. */
export const IdeiaSchema = z.object({
  titulo: z.string().describe("Título provisório, até 70 caracteres"),
  pergunta_central: z.string().describe("A pergunta que prende o público"),
  resumo: z.string().describe("2 ou 3 frases sobre o caso"),
  termos_de_busca: z.array(z.string()).describe("2 a 4 termos para pesquisar na Wikipedia em português"),
  pontuacao: z.number().int().min(1).max(10).describe("Potencial de audiência e originalidade, de 1 a 10"),
  motivo: z.string().describe("Por que esta pauta funciona, em uma frase"),
  data_especial: z
    .object({ dia: z.string().describe("MM-DD, ou vazio"), motivo: z.string().describe("O que aconteceu nesse dia, em até 8 palavras, com o ano; ou vazio") })
    .optional()
    .describe("Data histórica ligada ao tema"),
});
export type Ideia = z.infer<typeof IdeiaSchema>;
export const ListaIdeiasSchema = z.object({ ideias: z.array(IdeiaSchema) });

/** Animação feita por código (mapa, linha do tempo, documento), no lugar da imagem da cena. */
export const AnimacaoSchema = z.object({
  tipo: z.enum(["mapa", "linha_do_tempo", "documento", "ficha", "ilustracao"]).describe("ilustracao: reservado ao app (abertura e revelação desenhadas pelo Opus)"),
  titulo: z.string().describe("Título curto na tela (ex.: 'A marcha de Aleixo Garcia, 1524'); na ficha, o nome ou número que surge sobre a imagem (ex.: 'Aleixo Garcia', '2.000 homens')"),
  pontos: z.array(z.object({ nome: z.string(), lat: z.number(), lon: z.number(), ano: z.string() })).describe("mapa: lugares na ordem do percurso (2 a 7), com coordenadas reais aproximadas; vazio nos outros tipos"),
  eventos: z.array(z.object({ ano: z.string(), texto: z.string() })).describe("linha_do_tempo: 3 a 6 marcos em ordem, texto de até 8 palavras; vazio nos outros tipos"),
  trecho: z.string().describe("documento: trecho REAL e literal do documento, como está no material de pesquisa (até 45 palavras); vazio nos outros"),
  destaque: z.string().describe("documento: parte exata do trecho a destacar; ficha: linha de apoio curta (ex.: 'náufrago português, morto em 1525'); vazio nos outros"),
  fonte: z.string().describe("documento: de onde vem o trecho (ex.: 'Lei de 7 de novembro de 1831'); vazio nos outros"),
  /** Quantas cenas seguidas a animação cobre (1 a 3), para ela durar o trecho inteiro da narração. */
  cenas_seguidas: z.number().int().optional(),
});
export type Animacao = z.infer<typeof AnimacaoSchema>;

/** Direção de arte única do vídeo: todas as imagens de IA seguem a mesma paleta, luz e textura. */
export const DirecaoArteSchema = z.object({
  paleta: z.array(z.string()).describe("4 a 5 cores em hexadecimal (#RRGGBB) tiradas do contexto da história: época, lugar e clima"),
  tom: z.enum(["quente", "frio", "neutro"]).describe("temperatura geral de cor do vídeo"),
  luz: z.string().describe("luz dominante, em português (ex.: 'fim de tarde enevoado')"),
  textura: z.string().describe("textura e técnica, em português (ex.: 'óleo sobre tela envelhecido')"),
  estilo_ingles: z.string().describe("frase em inglês com paleta, luz, textura e época, para ir em TODAS as imagens de IA"),
  justificativa: z.string().describe("por que essas cores combinam com a história, em uma frase"),
});
export type DirecaoArte = z.infer<typeof DirecaoArteSchema>;

export const CenaSchema = z.object({
  narracao: z.string().describe("Texto falado nesta cena"),
  imagem: z.string().describe("Descrição visual da cena em inglês, concreta, sem texto na imagem"),
  ano: z.string().optional().describe("Ano principal citado nesta cena, só os algarismos (ex.: 1789); vazio se a cena não cita data"),
  capitulo: z.string().optional().describe("Título exato do capítulo a que a cena pertence; vazio nas cenas da introdução"),
  busca: z.string().optional().describe("Termos de busca de imagem real no Wikimedia Commons, recomendados pelo diretor de arte; vazio = IA desenha"),
  animacao: AnimacaoSchema.optional(),
});
export type Cena = z.infer<typeof CenaSchema>;

export const FonteSchema = z.object({ titulo: z.string(), url: z.string() });
export type Fonte = z.infer<typeof FonteSchema>;

export const RoteiroSchema = z.object({
  titulo: z.string(),
  cenas: z.array(CenaSchema),
  fontes: z.array(FonteSchema).describe("Somente fontes que estavam no material de pesquisa"),
  direcao_arte: DirecaoArteSchema.optional(),
  sem_lista: z.boolean().optional().describe("Roteiro com a abertura nova (2/1/2027): a lista de capítulos não aparece na tela"),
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

/** Parecer do comitê editorial sobre um roteiro (uma rodada). */
export const ParecerComiteSchema = z.object({
  membros: z.array(
    z.object({
      membro: z.string().describe("Nome do papel no comitê"),
      nota: z.number().describe("Nota de 0 a 10"),
      pontos_fortes: z.string().describe("Uma ou duas frases"),
      melhorias: z.array(z.string()).describe("Pedidos concretos de mudança, citando a cena [n] quando couber; vazio se nada a mudar"),
    }),
  ),
  nota_geral: z.number().describe("Nota de 0 a 10 do roteiro como um todo"),
  pode_atingir_meta: z.boolean().describe("true se mais uma reescrita pode levar o roteiro à meta; false se o limite é do material ou do tema"),
  limite: z.string().describe("Se não dá para atingir a meta, o motivo em uma frase; senão vazio"),
  pesquisar_mais: z.array(z.string()).describe("Até 4 termos para buscar mais material na Wikipedia (nomes próprios, eventos), se faltar fato para melhorar; senão vazio"),
  resumo: z.string().describe("Duas ou três frases com o veredito do comitê"),
});
export type ParecerComite = z.infer<typeof ParecerComiteSchema>;

/** Esqueleto do vídeo: o plano de uma página que o comitê aprova antes do roteiro completo. */
export const EsqueletoSchema = z.object({
  promessa: z.string().describe("A pergunta central que o gancho abre e o final responde"),
  gancho: z.string().describe("O que acontece nas 2 ou 3 primeiras cenas: o fato mais intrigante, sem entregar o final"),
  personagem: z.string().describe("Quem o ouvinte acompanha, o que quer e o que atrapalha"),
  capitulos: z.array(
    z.object({
      titulo: z.string().describe("Até 5 palavras"),
      pergunta: z.string().describe("A pergunta que o capítulo abre"),
      fatos: z.array(z.string()).describe("Fatos do material, na ordem em que serão contados, com a data quando houver"),
      virada: z.string().describe("O que muda no fim do capítulo e deixa a próxima pergunta no ar"),
    }),
  ),
  final: z.string().describe("A recompensa: a revelação guardada e a resposta (ou o que se sabe de concreto) para a promessa"),
  duracao_minutos: z.number().describe("Duração que o material sustenta com um fato novo por cena"),
  motivo_duracao: z.string().describe("Por que essa duração, em uma frase"),
});
export type Esqueleto = z.infer<typeof EsqueletoSchema>;

export const ParecerEsqueletoSchema = z.object({
  notas: z.object({ gancho: z.number(), ordem: z.number(), final: z.number(), fatos: z.number() }).describe("De 0 a 10"),
  melhorias: z.array(z.string()).describe("Até 6 mudanças concretas no plano; vazio se nada a mudar"),
  aprovado: z.boolean().describe("true se dá para escrever o roteiro com este plano"),
  resumo: z.string(),
});
export type ParecerEsqueleto = z.infer<typeof ParecerEsqueletoSchema>;

/** O que a história precisa ter para quem nunca ouviu falar do assunto. Feito antes do roteiro, com a pesquisa na mão. */
export const MapaHistoriaSchema = z.object({
  itens: z.array(
    z.object({
      assunto: z.string().describe("Até 6 palavras: a pessoa, a causa, a virada ou o desfecho"),
      pergunta: z.string().describe("A pergunta que o público faria, em uma frase"),
      resposta: z.string().describe("O que o material responde, com nomes e datas, em até 2 frases; vazio se o material não responde"),
      essencial: z.boolean().describe("true só se, sem isto, a história fica confusa ou incompleta"),
    }),
  ).describe("De 8 a 14 itens, na ordem da história"),
  pesquisar_mais: z.array(z.string()).describe("Até 4 termos para buscar na Wikipedia o que é essencial e o material não responde; senão vazio"),
});
export type MapaHistoria = z.infer<typeof MapaHistoriaSchema>;

/** Leitor que só conhece o texto: aponta o que ele não entendeu. */
export const LeituraLeigaSchema = z.object({
  resumo: z.string().describe("A história recontada em até 4 frases, como você entendeu"),
  duvidas: z.array(
    z.object({
      cena: z.number().int().describe("Número da cena, entre colchetes no texto"),
      duvida: z.string().describe("O que ficou sem explicação ou deu a entender outra coisa"),
      grave: z.boolean().describe("true se atrapalha entender a história; false se é só curiosidade"),
    }),
  ).describe("Até 8; vazio se tudo ficou claro"),
});

/** O que do mapa ficou fora do roteiro, com a frase que resolve. */
export const CoberturaSchema = z.object({
  faltas: z.array(
    z.object({
      assunto: z.string(),
      cena: z.number().int().describe("Cena em que a informação entra melhor"),
      frase: z.string().describe("Uma frase curta, só com fatos da resposta do mapa, pronta para a narração"),
      essencial: z.boolean(),
    }),
  ).describe("Só o que realmente falta; vazio se está completo"),
});
export type Completude = { mapa: MapaHistoria; faltas: z.infer<typeof CoberturaSchema>["faltas"]; duvidas: z.infer<typeof LeituraLeigaSchema>["duvidas"] };

export type Comite = {
  /** Mapa do que a história precisa ter e o que ainda faltava na versão escolhida. */
  completude?: Completude;
  /** Plano aprovado antes da escrita e as notas de cada versão dele. */
  esqueleto?: { plano: Esqueleto; versoes: ParecerEsqueleto[] };
  /** base: versão de onde a reescrita partiu; recusada: motivo quando a versão não virou a melhor. */
  ciclos: { versao: number; nota: number; resumo: string; membros: ParecerComite["membros"]; base?: number; recusada?: string }[];
  imagens: number;
  aprovado: boolean;
  meta?: number;
  /** Por que o comitê parou antes da meta (vazio se atingiu). */
  parada?: string;
};

/** Revisão final do roteiro (Opus): troca só trechos errados e lista as dúvidas que a pesquisa não resolve. */
export const RevisaoFinalSchema = z.object({
  correcoes: z.array(
    z.object({
      cena: z.number().int().describe("Número da cena, como aparece entre colchetes"),
      trecho: z.string().describe("Trecho errado, copiado EXATAMENTE da narração da cena (o menor trecho que resolve)"),
      correcao: z.string().describe("Texto que entra no lugar do trecho, no mesmo tom e pronto para ser narrado"),
      ano: z.string().describe("Ano correto da cena (só algarismos) se o ano marcado nela também estiver errado; senão vazio"),
      motivo: z.string().describe("O que estava errado, em uma frase"),
      prova: z.string().describe("Frase do material de pesquisa que confirma a correção"),
    }),
  ),
  duvidas: z.array(z.object({ cena: z.number().int(), trecho: z.string(), duvida: z.string().describe("Por que parece errado e o que conferir") })).describe("Suspeitas que o material não confirma nem desmente: não são corrigidas, só avisadas"),
  resumo: z.string(),
});
export type RevisaoFinal = {
  correcoes: (z.infer<typeof RevisaoFinalSchema>["correcoes"][number] & { aplicada: boolean })[];
  duvidas: z.infer<typeof RevisaoFinalSchema>["duvidas"];
  resumo: string;
  custo_usd: number;
  /** Quantas conferências: 1 antes do comitê e, se houve reescrita, 1 no fim. */
  conferencias?: number;
};

export type Checagem = z.infer<typeof ChecagemSchema> & { comite?: Comite; revisao_final?: RevisaoFinal };

export const MetadadosSchema = z.object({
  titulo: z.string().describe("Título final do YouTube, até 70 caracteres"),
  descricao: z.string().describe("Descrição no formato pedido, com capítulos quando solicitado"),
  tags: z.array(z.string()),
  texto_capa: z.string().describe("Texto curto e forte para a capa"),
  prompt_capa: z.string().describe("Descrição visual da capa em inglês"),
});
export type Metadados = z.infer<typeof MetadadosSchema>;

/** Um gasto de API, para somar o custo de cada vídeo. */
/** Um consumo de API: quanto custou (US$) e quanto foi usado (tokens, caracteres, neurons ou unidades de quota). */
export type Custo = { provedor: string; item: string; usd: number; tokensEntrada?: number; tokensSaida?: number; quantidade?: number; unidade?: string; cache?: { gravado: number; lido: number } };
