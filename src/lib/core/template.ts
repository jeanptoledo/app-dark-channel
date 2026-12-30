import fs from "node:fs";
import { parse } from "yaml";
import { z } from "zod";
import { NOMES_CLIMAS } from "./climas";

/**
 * Um template descreve um nicho inteiro. Criar um canal novo = escrever um template, não código.
 * O pipeline (pauta → roteiro → voz → imagens → montagem → capa/SEO → upload → OK) é sempre o mesmo.
 */
export const TemplateSchema = z.object({
  slug: z.string().regex(/^[a-z0-9-]+$/),
  nome: z.string(),
  idioma: z.string().default("pt-BR"),
  publico: z.string(),
  descricao: z.string(),

  identidade: z.object({
    narrador: z.string().describe("Persona e tom de voz do narrador"),
    regras_de_estilo: z.array(z.string()).default([]),
    frases_proibidas: z.array(z.string()).default([]),
    youtube_canal_id: z.string().optional().describe("ID do canal (UC...) onde os vídeos devem subir; o app recusa outro canal"),
  }),

  formato: z.object({
    abertura_com_titulo: z.boolean().default(true).describe("Abre com alguns segundos só de música e vinheta, o narrador fala o título do vídeo e então começa"),
    abertura_segundos: z.number().min(0).max(10).default(3),
    introducao_com_capitulos: z.boolean().default(true).describe("Abre apresentando os capítulos e mostra o título de cada capítulo na tela"),
    tipo: z.enum(["longo", "short"]),
    duracao_minutos: z.number().positive(),
    palavras_por_minuto: z.number().positive().default(150),
    segundos_por_cena: z.number().positive().default(12),
    estrutura: z.array(z.string()).min(1).describe("Blocos do roteiro, na ordem"),
    chamada_final: z.string(),
  }),

  pauta: z.object({
    temas: z.array(z.string()).min(1).describe("Territórios de assunto do canal"),
    criterios: z.array(z.string()).default([]),
    vetados: z.array(z.string()).default([]),
    ideias_por_rodada: z.number().int().min(1).max(30).default(10),
    pesquisar_wikipedia: z.boolean().default(true),
    pesquisa_funda: z.boolean().default(true).describe("Antes do roteiro, busca mais artigos e monta um dossiê com fontes da web (datas, personagens, versões que se contradizem)"),
    foco: z.array(z.string()).default([]).describe("Temas só da próxima rodada de pautas (escolhidos no painel; o worker limpa depois)"),
  }),

  voz: z.object({
    provedor: z.enum(["elevenlabs", "openai-compativel", "teste"]),
    voz_id: z.string().describe("Voz padrão"),
    vozes: z.record(z.string(), z.string()).default({}).describe("Vozes que podem ser escolhidas por vídeo: nome → ID"),
    modelo: z.string().optional(),
    velocidade: z.number().min(0.5).max(2).default(1),
    pronuncias: z.record(z.string(), z.string()).default({}),
  }),

  visual: z.object({
    provedor: z.enum(["cloudflare", "teste"]),
    modelo: z.string().default("@cf/black-forest-labs/flux-1-schnell"),
    estilo: z.string().describe("Prompt base acrescentado a toda imagem"),
    negativo: z.string().default(""),
    proporcao: z.enum(["16:9", "9:16"]).default("16:9"),
    movimento: z.enum(["zoom-lento", "nenhum"]).default("zoom-lento"),
    legendas: z.boolean().default(true),
    clipes: z
      .object({
        ativo: z.boolean().default(false).describe("Anima algumas cenas-chave (gancho e clímax) com vídeo de IA"),
        quantidade: z.number().int().min(1).max(6).default(3),
        modelo: z.string().default("wan/v2.7/image-to-video").describe("Endpoint de imagem→vídeo do Higgsfield"),
        segundos: z.number().int().min(2).max(10).default(5),
        resolucao: z.enum(["720p", "1080p"]).default("1080p"),
        movimento: z.string().default("subtle cinematic motion, slow camera push in, natural gentle movement, historical documentary, no text"),
        usd_por_clipe: z.number().min(0).default(0.5).describe("Estimativa de custo por clipe, para a aba Consumo"),
      })
      .default({ ativo: false, quantidade: 3, modelo: "wan/v2.7/image-to-video", segundos: 5, resolucao: "1080p", movimento: "subtle cinematic motion, slow camera push in, natural gentle movement, historical documentary, no text", usd_por_clipe: 0.5 }),
    imagens_reais: z.boolean().default(true).describe("Procura primeiro fotos, gravuras e mapas reais da história (Wikimedia Commons); a IA preenche o resto"),
    reserva: z.enum(["wikimedia", "nenhuma"]).default("wikimedia").describe("De onde tirar imagens quando a cota grátis da IA acaba"),
    musica: z.string().optional().describe("MP3 sem direitos autorais ou PASTA com vários (um é sorteado por vídeo), relativo à raiz do projeto"),
    volume_musica: z.number().min(0).max(1).default(0.12),
    vinheta_capitulo: z.string().optional().describe("Som curto tocado em cada título de capítulo (arquivo); sem ele, usa uma vinheta sintética"),
    acabamento: z.boolean().default(true).describe("Tratamento de cor igual em todas as imagens (saturação, temperatura, vinheta, grão)"),
    animacoes: z.boolean().default(true).describe("Mapas, linhas do tempo e documentos animados por código nas cenas escolhidas pelo diretor de arte"),
    animacoes_sob_medida: z.number().int().min(0).max(20).default(6).describe("Quantas das animações principais (abertura, revelação final e as mais longas) o Opus 5.6 desenha sob medida em cada vídeo novo; 0 desliga"),
    trilha: z.enum(["auto", "antiga", ...NOMES_CLIMAS]).default("antiga").describe("Trilha de fundo: antiga = a de acordes lentos dos primeiros vídeos, igual em todos; auto = o worker escolhe uma das seis trilhas novas, diferente dos vídeos vizinhos na agenda"),
    final_segundos: z.number().min(0).max(20).default(5).describe("Segundos só de música e imagem escurecendo depois da última fala do vídeo longo"),
    musica_sintetica: z.boolean().default(true).describe("Sem arquivo de música, gera um fundo ambiente grave com FFmpeg (grátis, sem direitos)"),
  }),

  shorts: z
    .object({
      ativo: z.boolean().default(true).describe("Corta Shorts verticais de cada vídeo longo"),
      quantidade: z.number().int().min(0).max(6).default(4),
      animados: z.number().int().min(0).max(6).default(1).describe("Quantos dos Shorts são animados do começo ao fim (Opus 5.6)"),
      horarios: z
        .array(z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/))
        .min(1)
        .default(["12:00", "15:00", "20:00", "09:00"])
        .describe("Horários dos Shorts, em ordem de preferência: o canal solta 1 por dia, e o animado sai na hora da estreia"),
    })
    .default({ ativo: true, quantidade: 4, animados: 1, horarios: ["12:00", "15:00", "20:00", "09:00"] }),

  capa: z.object({
    estilo: z.string(),
    texto_max_palavras: z.number().int().min(1).max(8).default(4),
    moldura: z.string().optional().describe("PNG 1280x720 transparente com degradê, borda e emblema, colado por cima da imagem"),
    fonte: z.string().optional().describe("Arquivo .ttf do texto da miniatura"),
    cor_texto: z.string().default("#FFFFFF"),
    cor_destaque: z.string().default("#E0B84A").describe("Cor da última palavra (a da curiosidade)"),
    variacoes: z.number().int().min(1).max(3).default(1).describe("Quantas miniaturas gerar para o teste A/B do YouTube"),
  }),

  seo: z.object({
    modelo_titulo: z.string(),
    tags_fixas: z.array(z.string()).default([]),
    rodape_descricao: z.string().default(""),
    categoria_youtube: z.string().default("27"),
  }),

  qualidade: z.object({
    exigir_fontes: z.boolean().default(true),
    checagem_de_fatos: z.boolean().default(true),
    comite: z
      .object({
        ativo: z.boolean().default(true).describe("Comitê editorial avalia o roteiro e pede melhorias antes de você ler"),
        ciclos: z.number().int().min(0).max(8).default(5).describe("Trava de segurança: máximo de reescritas mesmo sem atingir a meta"),
        nota_minima: z.number().min(0).max(10).default(7).describe("Meta: reescreve até o comitê dar esta nota"),
        completude: z.boolean().default(true).describe("Antes do roteiro, lista o que a história precisa ter; depois, confere se ficou completa e clara para quem não conhece o assunto"),
        esqueleto: z.boolean().default(true).describe("O comitê aprova gancho, ordem dos capítulos e final em uma página, antes do roteiro completo"),
        imagens: z.boolean().default(true).describe("Diretor de arte recomenda a imagem de cada cena"),
      })
      .default({ ativo: true, ciclos: 5, nota_minima: 7, esqueleto: true, completude: true, imagens: true }),
    licoes: z
      .object({
        pauta: z.array(z.string()).default([]).describe("Pesam nas ideias novas e na nota de views do comitê de pautas"),
        plano: z.array(z.string()).default([]).describe("Pesam no esqueleto do vídeo: abertura, capítulos e final"),
        titulo: z.array(z.string()).default([]).describe("Pesam no título e no texto da capa"),
      })
      .default({ pauta: [], plano: [], titulo: [] })
      .describe("O que os números do canal e dos concorrentes ensinaram. São sinais, não regras: mude quando os números mudarem"),
    roteiro_na_conversa: z.boolean().default(true).describe("O roteiro é escrito na conversa do projeto, com o dono (Jean, 30/12): o app só reserva a data e mostra o andamento. Desligado, o app escreve sozinho"),
    revisao_final: z.boolean().default(true).describe("O Opus 5.6 confere datas e fatos do roteiro final com a pesquisa e corrige os trechos errados"),
    conteudo_sintetico: z.boolean().default(true).describe("Marca o vídeo como conteúdo alterado/sintético no YouTube"),
  }),

  agenda: z.object({
    videos_por_semana: z.number().int().min(0).max(21).default(3),
    intervalo_dias: z.number().int().min(1).max(30).default(3).describe("Dias entre uma estreia e outra; nos dias do meio sai 1 Short por dia"),
    horario_publicacao: z.string().regex(/^\d{2}:\d{2}$/).default("18:00"),
    horarios_semana: z
      .array(z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/))
      .length(7)
      .default(["14:00", "17:00", "17:00", "16:00", "18:00", "18:00", "18:00"])
      .describe("Horário de estreia de domingo a sábado, 1 a 2 h antes do pico do público (YouTube Studio, 29/12); vale para vídeos e para o Short do dia"),
    fuso: z.string().default("America/Sao_Paulo"),
  }),

  aprovacao: z.object({
    pauta: z.boolean().default(true),
    roteiro: z.boolean().default(true),
    final: z.literal(true).default(true).describe("O OK final é sempre obrigatório"),
  }),
});

export type Template = z.infer<typeof TemplateSchema>;

export function lerTemplate(caminho: string): Template {
  const bruto = parse(fs.readFileSync(caminho, "utf8"));
  return TemplateSchema.parse(bruto);
}

/** Templates gravados no banco (snapshot de quando o canal foi criado) passam pela mesma validação. */
export function validarTemplate(dados: unknown): Template {
  return TemplateSchema.parse(dados);
}

/** ID da voz escolhida para o vídeo (pelo nome cadastrado em voz.vozes); sem escolha, a voz padrão. */
export function idDaVoz(t: Template, nome?: string | null) {
  return (nome && t.voz.vozes[nome]) || t.voz.voz_id;
}

/** Nome da voz do vídeo como aparece no painel: a escolhida ou, sem escolha, o nome da voz padrão do canal. */
export function nomeDaVoz(t: Template, nome?: string | null) {
  if (nome && t.voz.vozes[nome]) return nome;
  return Object.keys(t.voz.vozes).find((n) => t.voz.vozes[n] === t.voz.voz_id) ?? "padrão";
}

export function dimensoes(t: Template) {
  return t.visual.proporcao === "16:9" ? { largura: 1920, altura: 1080 } : { largura: 1080, altura: 1920 };
}

export function palavrasAlvo(t: Template) {
  return Math.round(t.formato.duracao_minutos * t.formato.palavras_por_minuto);
}

export function cenasAlvo(t: Template) {
  return Math.max(3, Math.round((t.formato.duracao_minutos * 60) / t.formato.segundos_por_cena));
}
