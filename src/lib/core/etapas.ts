import { HORIZONTE_DATA_ESPECIAL } from "./agenda";
import { EMOCOES, NOMES_EMOCOES, type Emocao } from "./climas";
import { z } from "zod";
import type { Llm } from "../provedores/llm";
import type { Juiz } from "../provedores/imagem";
import { pesquisarAmpla, type Material } from "./pesquisa";
import { cenasAlvo, palavrasAlvo, type Template } from "./template";
import {
  ChecagemSchema,
  ListaIdeiasSchema,
  MetadadosSchema,
  RoteiroSchema,
  ParecerComiteSchema,
  RevisaoFinalSchema,
  EsqueletoSchema,
  ParecerEsqueletoSchema,
  MapaHistoriaSchema,
  LeituraLeigaSchema,
  CoberturaSchema,
  type MapaHistoria,
  type Completude,
  type Esqueleto,
  type ParecerEsqueleto,
  type RevisaoFinal,
  type Checagem,
  CenaSchema,
  type Comite,
  type ParecerComite,
  type Animacao,
  DirecaoArteSchema,
  AnimacaoSchema,
  type Custo,
  type Ideia,
  type Metadados,
  type Roteiro,
} from "./tipos";

function lista(itens: string[]) {
  return itens.map((i) => `- ${i}`).join("\n");
}

function sistemaCanal(t: Template) {
  return `Você trabalha na produção do canal de YouTube "${t.nome}" (${t.idioma}).
Público: ${t.publico}
Proposta: ${t.descricao.trim()}

Narrador: ${t.identidade.narrador.trim()}
Regras de estilo:
${lista(t.identidade.regras_de_estilo)}
Nunca use estas frases: ${t.identidade.frases_proibidas.map((f) => `"${f}"`).join(", ") || "(nenhuma)"}

O conteúdo precisa ser original, pesquisado e honesto: nada de inventar fatos, datas, nomes ou citações.
Quando algo for teoria ou lenda, diga isso explicitamente.`;
}

/** Lições de audiência editáveis em Canais. Entram como sinal com peso, abaixo dos fatos e das regras do canal; vazio = nada muda. */
function blocoLicoes(t: Template, etapa: keyof Template["qualidade"]["licoes"], comoPesar: string) {
  const itens = t.qualidade.licoes[etapa];
  if (!itens.length) return "";
  return `
Sinais de audiência (aprendidos com o canal e com canais parecidos; são pistas, não regras):
${lista(itens)}
${comoPesar} Um caso forte que foge deles continua forte. Nunca force um sinal que os fatos não sustentam.
`;
}

// ---------------------------------------------------------------- 1. Pauta

export async function gerarIdeias(t: Template, llm: Llm, jaFeitos: string[]): Promise<{ ideias: Ideia[]; custos: Custo[] }> {
  const daquiA = (dias: number) => new Date(Date.now() + dias * 864e5).toLocaleDateString("pt-BR", { timeZone: t.agenda.fuso });
  const prompt = `Sugira ${t.pauta.ideias_por_rodada} pautas novas para o canal.

Territórios de assunto:
${lista(t.pauta.temas)}

Critérios de uma boa pauta:
${lista(t.pauta.criterios)}
${blocoLicoes(t, "pauta", "Prefira pautas que atendam a pelo menos um sinal, variando o assunto dentro da rodada.")}
Proibido:
${lista(t.pauta.vetados)}

Não repita nem chegue perto destes temas já feitos ou já sugeridos:
${jaFeitos.length ? lista(jaFeitos.slice(0, 200)) : "(nenhum ainda)"}

Datas especiais: hoje é ${daquiA(0)}. Quando o tema tiver uma data histórica exata, documentada e central para a história
(execução, batalha, inauguração, nascimento, festa, aniversário da cidade) que caia entre ${daquiA(14)} e ${daquiA(HORIZONTE_DATA_ESPECIAL - 10)},
preencha data_especial com o dia (MM-DD) e o que aconteceu. Se não houver, se cair fora desse período ou se você não tiver certeza
do dia, deixe os dois campos vazios. Procure incluir algumas pautas com data nesse período, mas só se elas forem boas sem a data.

Prefira casos reais e documentados, com artigo na Wikipedia em português ou inglês.
Ordene da melhor para a pior pontuação.`;
  const { dados, custo } = await llm.gerar({ tarefa: "roteiro", sistema: sistemaCanal(t), prompt, schema: ListaIdeiasSchema, maxTokens: 32000 });
  return { ideias: dados.ideias, custos: [custo] };
}

const AvaliacaoPautasSchema = z.object({
  avaliacoes: z.array(
    z.object({
      indice: z.number().int().describe("Número da pauta na lista"),
      views: z.number().describe("Potencial de views no YouTube Brasil, 0 a 10"),
      integridade: z.number().describe("Quanto dá para contar com fontes confiáveis sem inventar, 0 a 10"),
      profundidade: z.number().describe("Se o material encontrado sustenta o vídeo inteiro sem encher linguiça, 0 a 10"),
      data_certa: z.boolean().describe("Só para pauta com data especial: true se o dia e o mês estão certos nas fontes e ligados ao centro da história. Na dúvida, ou sem data, false"),
      titulo: z.string().describe("Título melhorado (até 70 caracteres) ou o mesmo"),
      parecer: z.string().describe("Uma frase: por que traz views e como manter o conteúdo íntegro"),
    }),
  ),
});

/**
 * Comitê de pautas: estrategista de audiência e historiador dão nota de views e de integridade.
 * Pautas com integridade baixa (sem fonte confiável, que obrigariam a inventar) são descartadas.
 */
export async function avaliarPautas(
  t: Template,
  llm: Llm,
  ideias: Ideia[],
  materiais: ({ artigos: string[]; caracteres: number } | null)[] = [],
): Promise<{ ideias: Ideia[]; descartadas: Ideia[]; custo: Custo }> {
  const minimo = Math.round((palavrasAlvo(t) * 7) / 1000) * 1000;
  const prompt = `Você conduz o COMITÊ DE PAUTAS do canal, com três critérios:
- Estrategista de audiência do YouTube Brasil: a pauta gera curiosidade, busca e clique? Tem título e miniatura fortes?
  O público brasileiro procura esse assunto? Já está saturado em português? Nota "views" de 0 a 10.
- Historiador: existem fontes confiáveis (Wikipedia, livros, artigos, acervos) para contar sem inventar? Em origens de ditados
  e mitos populares, a versão popular costuma não ter prova: a pauta só é íntegra se o vídeo puder comparar a versão popular
  com o que os documentos e os especialistas dizem. Nota "integridade" de 0 a 10 (abaixo de 6 = arriscado demais).
- Pergunta (vale nas notas "views" e "integridade"): a pergunta central tem resposta concreta nas fontes (fato, nome, data ou número)?
  Pergunta que termina em "ninguém sabe" é fraca: perde pontos, e o parecer deve sugerir outra pergunta que as fontes respondam.
  A história permite sentir algo (curiosidade, medo, alívio, vitória, tristeza)?
- Roteirista: o MATERIAL DE PESQUISA que o app achou (listado em cada pauta) sustenta um vídeo de ${t.formato.duracao_minutos} minutos
  com fatos novos a cada cena? Considere só artigos que são de fato sobre o assunto (ignore homônimos e temas vizinhos).
  Um vídeo deste tamanho precisa de uns ${minimo} caracteres de material relevante; com menos, o roteiro enche linguiça,
  repete contexto e não passa de nota 7 no comitê de roteiro. Nota "profundidade" de 0 a 10.
${blocoLicoes(t, "pauta", 'Use-os só na nota "views", somando ou tirando no máximo 1,5 ponto, e cite no parecer o sinal que pesou.')}${blocoLicoes(t, "titulo", "Use-os ao melhorar o título.")}Se der para melhorar o título sem prometer o que não é fato, melhore. Avalie todas as pautas.

${ideias
  .map((i, n) => {
    const m = materiais[n];
    const mat = m
      ? `${m.artigos.length} artigo(s), ${Math.round(m.caracteres / 1000)} mil caracteres: ${m.artigos.join("; ") || "nenhum"}`
      : "não medido (falha de acesso à Wikipedia; avalie a profundidade pelo seu conhecimento das fontes)";
    return `[${n}] ${i.titulo}\n    Pergunta: ${i.pergunta_central}\n    Resumo: ${i.resumo}${i.data_especial?.dia ? `\n    Data especial (MM-DD): ${i.data_especial.dia}, ${i.data_especial.motivo}` : ""}\n    Material encontrado: ${mat}`;
  })
  .join("\n")}`;
  const { dados, custo } = await llm.gerar({ tarefa: "roteiro", sistema: sistemaCanal(t), prompt, schema: AvaliacaoPautasSchema, maxTokens: 16000 });
  const porIndice = new Map(dados.avaliacoes.map((a) => [a.indice, a]));
  const aprovadas: Ideia[] = [];
  const descartadas: Ideia[] = [];
  ideias.forEach((i, n) => {
    const a = porIndice.get(n);
    if (!a) return aprovadas.push({ ...i, data_especial: undefined }); // data sem conferência não vale
    const nota = Math.max(1, Math.min(10, Math.round(a.views * 0.4 + a.integridade * 0.3 + a.profundidade * 0.3)));
    const notas = `views ${a.views}/10, integridade ${a.integridade}/10, material ${a.profundidade}/10`;
    // Material só derruba a pauta quando foi medido de verdade.
    const motivoDescarte = a.integridade < 6 ? "integridade abaixo de 6" : a.profundidade < 5 && materiais[n] ? "material de pesquisa abaixo de 5" : "";
    const base = { ...i, titulo: a.titulo.trim() || i.titulo, pontuacao: nota, data_especial: a.data_certa ? i.data_especial : undefined };
    if (motivoDescarte) descartadas.push({ ...base, motivo: `Descartada pelo comitê (${motivoDescarte}): ${notas}. ${a.parecer}` });
    else aprovadas.push({ ...base, motivo: `Comitê: ${notas}. ${a.parecer}` });
  });
  aprovadas.sort((a, b) => b.pontuacao - a.pontuacao);
  return { ideias: aprovadas, descartadas, custo };
}

// ---------------------------------------------------------------- 2. Roteiro

export type Revisao = { nota: string; roteiroAnterior: Roteiro; origem?: "dono" | "comite" };
type IdeiaBase = Pick<Ideia, "titulo" | "pergunta_central" | "resumo"> & { /** Vídeos do canal que já estarão no ar na estreia: o final convida para um deles. */ outros_videos?: string[] };

/**
 * Roteiro completo: o Sonnet escreve, o checador confere os fatos e o comitê editorial avalia e pede melhorias
 * (até `qualidade.comite.ciclos` reescritas ou até a nota mínima). No fim, o diretor de arte recomenda a imagem de cada cena.
 */
export async function escreverRoteiro(
  t: Template,
  llm: Llm,
  ideia: IdeiaBase,
  materialInicial: Material,
  revisao?: Revisao,
  aviso?: (etapa: string) => void,
): Promise<{ roteiro: Roteiro; checagem: Checagem | null; custos: Custo[] }> {
  let material = materialInicial;
  const custos: Custo[] = [];
  const cfg = t.qualidade.comite;
  aviso?.(revisao ? "Reescrevendo o roteiro com o seu pedido" : "Escrevendo o roteiro");
  const comite: Comite | undefined = cfg.ativo ? { ciclos: [], imagens: 0, aprovado: false, meta: cfg.nota_minima } : undefined;
  let esqueleto: Esqueleto | undefined;
  // História completa: antes de escrever, lista o que o público precisa saber e busca o que a pesquisa ainda não responde.
  let mapa: MapaHistoria | undefined;
  if (comite && cfg.completude && material.texto) {
    try {
      aviso?.("Listando o que a história precisa ter");
      const m = await mapearHistoria(t, llm, ideia, material);
      custos.push(...m.custos);
      mapa = m.mapa;
      material = m.material;
    } catch (e) {
      console.warn(`  mapa da história falhou (escreve sem ele): ${(e as Error).message}`);
    }
  }
  // Um pedido do dono parte do roteiro que ele leu: não muda a estrutura por conta própria.
  if (comite && cfg.esqueleto && material.texto && !revisao) {
    try {
      comite.esqueleto = await planejarEsqueleto(t, llm, ideia, material, custos, aviso, mapa);
      esqueleto = comite.esqueleto.plano;
    } catch (e) {
      console.warn(`  esqueleto falhou (escreve sem ele): ${(e as Error).message}`);
    }
    aviso?.("Escrevendo o roteiro");
  }
  let roteiro = await redigir(t, llm, ideia, material, custos, revisao, esqueleto, mapa);
  // O Opus confere os fatos ANTES do comitê, para um erro de data não derrubar a nota nem gastar um ciclo de reescrita.
  let revisaoFinal: RevisaoFinal | undefined;
  const conferir = async (etapa: string, alteradas?: number[]) => {
    if (!t.qualidade.revisao_final || !material.texto) return;
    aviso?.(etapa);
    try {
      const r = await revisarFinal(t, llm, roteiro, material, null, alteradas);
      custos.push(r.custo);
      roteiro = r.roteiro;
      revisaoFinal = {
        correcoes: [...(revisaoFinal?.correcoes ?? []), ...r.revisao.correcoes],
        // As dúvidas de antes continuam valendo se o trecho ainda está no roteiro.
        duvidas: [...(revisaoFinal?.duvidas ?? []).flatMap((d) => { const i = roteiro.cenas.findIndex((c) => c.narracao.includes(d.trecho)); return i < 0 || r.revisao.duvidas.some((x) => x.trecho === d.trecho) ? [] : [{ ...d, cena: i + 1 }]; }), ...r.revisao.duvidas],
        resumo: r.revisao.resumo,
        custo_usd: (revisaoFinal?.custo_usd ?? 0) + r.revisao.custo_usd,
        conferencias: (revisaoFinal?.conferencias ?? 0) + 1,
      };
    } catch (e) {
      console.warn(`  conferência de fatos falhou (segue o roteiro): ${(e as Error).message}`);
    }
  };
  await conferir("Conferindo datas e fatos com a pesquisa (antes do comitê)");
  const conferido = new Set(custos.some((c) => /revisor/.test(c.item)) ? roteiro.cenas.map((c) => c.narracao) : []);
  type Melhor = { roteiro: Roteiro; checagem: Checagem | null; nota: number; graves: number; versao: number; parecer?: ParecerComite; completude?: Completude };
  let melhor: Melhor | null = null;
  let recusa = ""; // por que a última versão não virou a melhor (vai para a próxima reescrita)
  const QUEDA_MAX = 0.5; // variação natural das notas entre avaliações do mesmo texto

  for (let ciclo = 0; ; ciclo++) {
    let checagem: Checagem | null = null;
    if (t.qualidade.checagem_de_fatos && material.texto) {
      aviso?.(`Checando os fatos (versão ${ciclo + 1})`);
      const c = await checarRoteiro(t, llm, roteiro, material);
      checagem = c.checagem;
      custos.push(c.custo);
    }
    // Parte essencial que ficou fora, ou trecho que o leitor leigo não entendeu, pesa como erro grave.
    let completude: Completude | undefined;
    if (mapa) {
      aviso?.(`Conferindo se a história está completa (versão ${ciclo + 1})`);
      try {
        const c = await conferirCompletude(t, llm, roteiro, mapa);
        completude = c.completude;
        custos.push(...c.custos);
      } catch (e) {
        console.warn(`  conferência de história completa falhou (segue sem ela): ${(e as Error).message}`);
      }
    }
    const graves = [...(checagem?.problemas.filter((p) => p.gravidade === "alta") ?? []), ...(completude?.faltas.filter((f) => f.essencial) ?? []), ...(completude?.duvidas.filter((d) => d.grave) ?? [])];
    if (!comite) {
      melhor = { roteiro, checagem, nota: 0, graves: graves.length, versao: ciclo + 1, completude };
      break;
    }
    aviso?.(`Comitê avaliando a versão ${ciclo + 1}`);
    const parecer = await avaliarRoteiro(t, llm, roteiro, material, checagem, cfg.nota_minima);
    custos.push(parecer.custo);
    const p = parecer.parecer;
    // A versão nova só vira a melhor se: tem menos erros graves; ou, com os mesmos erros, sobe a nota geral
    // sem nenhum membro cair mais que a variação natural. Assim uma reescrita não troca o elogio de um membro
    // pela queda de outro. Chegar à meta sem erro grave também vale.
    const quedas = melhor?.parecer
      ? p.membros
          .map((m) => ({ m, antes: melhor!.parecer!.membros.find((x) => x.membro === m.membro) }))
          .filter(({ m, antes }) => antes && antes.nota - m.nota > QUEDA_MAX)
          .map(({ m, antes }) => ({ membro: m.membro, de: antes!.nota, para: m.nota, motivo: m.melhorias.slice(0, 2).join("; "), elogio: antes!.pontos_fortes }))
      : [];
    const bateMeta = p.nota_geral >= cfg.nota_minima && graves.length === 0;
    let motivoRecusa = "";
    if (melhor && !bateMeta) {
      if (graves.length > melhor.graves) motivoRecusa = `tem mais erros graves ou partes faltando (${graves.length}) que a versão ${melhor.versao}`;
      else if (graves.length === melhor.graves && p.nota_geral <= melhor.nota) motivoRecusa = `nota ${p.nota_geral.toFixed(1)} não superou ${melhor.nota.toFixed(1)} da versão ${melhor.versao}`;
      else if (graves.length === melhor.graves && quedas.length) motivoRecusa = `caiu a nota de ${quedas.map((q) => `${q.membro} (${q.de} → ${q.para})`).join(", ")}`;
    }
    comite.ciclos.push({ versao: ciclo + 1, nota: p.nota_geral, resumo: p.resumo, membros: p.membros, base: ciclo ? melhor?.versao : undefined, recusada: motivoRecusa || undefined });
    if (!motivoRecusa) {
      melhor = { roteiro, checagem, nota: p.nota_geral, graves: graves.length, versao: ciclo + 1, parecer: p, completude };
      recusa = "";
    } else {
      recusa =
        `A última tentativa de reescrita foi DESCARTADA porque ${motivoRecusa}.` +
        (quedas.length ? `\n${quedas.map((q) => `- ${q.membro} tinha elogiado: "${q.elogio}". Na tentativa reclamou: ${q.motivo || "piorou"}. Preserve o que ele elogiava.`).join("\n")}` : "") +
        "\nVocê está partindo de novo da melhor versão: faça mudanças menores e mais cirúrgicas.";
    }
    if (bateMeta) {
      comite.aprovado = true;
      break;
    }
    // O comitê avisa quando a meta não é alcançável (falta de material, tema fraco): para em vez de gastar à toa.
    if (!p.pode_atingir_meta) {
      comite.parada = `O comitê parou na nota ${p.nota_geral.toFixed(1)} (meta ${cfg.nota_minima}): ${p.limite || "não vê como melhorar mais com este material."}`;
      break;
    }
    // Estabilizou: duas reescritas seguidas sem superar a melhor nota em pelo menos 0,2. Mais ciclos só gastariam.
    const notas = comite.ciclos.map((c) => c.nota);
    const melhorAntes = Math.max(...notas.slice(0, -2));
    if (notas.length >= 3 && Math.max(...notas.slice(-2)) < melhorAntes + 0.2) {
      comite.parada = `As notas estabilizaram em ${Math.max(...notas).toFixed(1)} (meta ${cfg.nota_minima}): duas reescritas seguidas não melhoraram. Fica a melhor versão.`;
      break;
    }
    if (ciclo >= cfg.ciclos) {
      comite.parada = `Atingiu o máximo de ${cfg.ciclos} reescritas sem chegar à meta ${cfg.nota_minima}.`;
      break;
    }
    aviso?.(`Reescrevendo com as melhorias do comitê (ciclo ${ciclo + 1}, meta ${cfg.nota_minima})`);
    // A reescrita sempre parte da MELHOR versão até aqui, com o parecer dela (nunca de uma versão que piorou).
    const base = melhor!;
    const pb = base.parecer ?? p;
    const gravesBase = base.checagem?.problemas.filter((x) => x.gravidade === "alta") ?? [];
    const pedidos = [
      ...(base.completude?.faltas ?? []).map((f) => `História completa${f.essencial ? " (essencial)" : ""}: falta "${f.assunto}", perto da cena [${f.cena}]. Sugestão: ${f.frase}`),
      ...(base.completude?.duvidas ?? []).map((d) => `Leitor que não conhece o assunto, cena [${d.cena}]: ${d.duvida}${d.grave ? "" : " (só se couber sem alongar)"}`),
      ...gravesBase.map((g) => `Checador de fatos (erro grave): "${g.trecho}": ${g.problema}`),
      ...pb.membros.flatMap((m) => m.melhorias.map((x) => `${m.membro}: ${x}`)),
      ...(ciclo === 0 ? (revisaoFinal?.duvidas ?? []).map((d) => `Conferência de fatos: "${d.trecho}": ${d.duvida} Se o material não resolve, conte como dúvida ou corte.`) : []),
    ];
    const nota = `Nota da versão de partida: ${pb.nota_geral}/10. ${pb.resumo}\nPedidos do comitê:\n${lista(pedidos)}\n` +
      `Pontos fortes que NÃO podem piorar (cada membro precisa manter ou subir a nota):\n${lista(pb.membros.map((m) => `${m.membro} (${m.nota}/10): ${m.pontos_fortes}`))}` +
      (recusa ? `\n\n${recusa}` : "");
    // O comitê pode pedir mais pesquisa: o material novo entra antes da reescrita.
    if (p.pesquisar_mais.length && !/^\(sem material/.test(material.texto)) {
      aviso?.(`Pesquisando mais: ${p.pesquisar_mais.slice(0, 4).join(", ")}`);
      const extra = await pesquisarAmpla(p.pesquisar_mais.slice(0, 4), t.idioma.split("-")[0]).catch(() => null);
      const novas = extra?.fontes.filter((f) => !material.fontes.some((x) => x.url === f.url)) ?? [];
      if (extra && novas.length) {
        // Só acrescenta no fim: o começo continua idêntico e segue valendo no cache.
        const novo = `\n\n${extra.texto}`.slice(0, Math.max(0, 120000 - material.texto.length));
        material = { fontes: [...material.fontes, ...novas], texto: material.texto + novo, blocos: [...(material.blocos ?? [material.texto]), novo] };
      }
    }
    try {
      roteiro = await redigir(t, llm, ideia, material, custos, { nota, roteiroAnterior: base.roteiro, origem: "comite" }, esqueleto, mapa);
    } catch (e) {
      console.warn(`  reescrita do comitê falhou, fica a melhor versão: ${(e as Error).message}`);
      break;
    }
  }

  roteiro = melhor!.roteiro;
  let checagem = melhor!.checagem;
  // Reescrita pode criar erro novo: confere no fim só as cenas que mudaram, antes do diretor de arte (mapas e linhas do
  // tempo já nascem com as datas certas). O material sai do cache, então custa pouco.
  const alteradas = roteiro.cenas.flatMap((c, i) => (conferido.has(c.narracao) ? [] : [i + 1]));
  if (alteradas.length) await conferir(`Conferindo os fatos das ${alteradas.length} cenas reescritas`, alteradas);
  if (comite) {
    comite.completude = melhor!.completude;
    if (cfg.imagens) {
      aviso?.("Diretor de arte escolhendo as imagens das cenas");
      try {
        const arte = await dirigirArte(t, llm, roteiro, material.texto);
        custos.push(arte.custo);
        roteiro = arte.roteiro;
        comite.imagens = roteiro.cenas.filter((c) => c.busca).length;
      } catch (e) {
        console.warn(`  diretor de arte falhou (a produção escolhe as imagens): ${(e as Error).message}`);
      }
    }
    checagem = { ...(checagem ?? { aprovado: true, problemas: [], resumo: "Checagem de fatos desligada." }), comite };
  }
  if (revisaoFinal) checagem = { ...(checagem ?? { aprovado: true, problemas: [], resumo: "Checagem de fatos desligada." }), revisao_final: revisaoFinal };
  return { roteiro, checagem, custos };
}

async function redigir(t: Template, llm: Llm, ideia: IdeiaBase, material: Material, custos: Custo[], revisao?: Revisao, esqueleto?: Esqueleto, mapa?: MapaHistoria): Promise<Roteiro> {
  // A duração segue o material: com pouco fato, o plano aprovado pede um vídeo mais curto.
  const minutos = esqueleto?.duracao_minutos ?? t.formato.duracao_minutos;
  const palavras = Math.round((palavrasAlvo(t) * minutos) / t.formato.duracao_minutos);
  const cenas = Math.max(3, Math.round((cenasAlvo(t) * minutos) / t.formato.duracao_minutos));
  const pedidoRevisao = !revisao
    ? ""
    : revisao.origem === "comite"
      ? `\n\nEsta é uma NOVA VERSÃO. O comitê editorial do canal avaliou a versão anterior. Faça uma REVISÃO CIRÚRGICA:
- aplique todos os pedidos abaixo, mexendo só nas cenas citadas (e nas vizinhas, se precisar de transição);
- copie todas as outras cenas EXATAMENTE como estão, palavra por palavra: reescrever o que já está bom cria erros novos;
- pode cortar ou fundir as cenas que o comitê apontou como barriga ou repetição (o vídeo pode ficar mais curto);
- mantenha as regras acima (fatos só do material, estrutura, capítulos).
${revisao.nota}
Versão anterior (JSON):\n${JSON.stringify({ ...revisao.roteiroAnterior, direcao_arte: undefined, cenas: revisao.roteiroAnterior.cenas.map(({ busca: _b, animacao: _a, ...c }) => c) })}`
      : `\n\nEsta é uma NOVA VERSÃO. O dono do canal pediu: "${revisao.nota}"\nVersão anterior (JSON):\n${JSON.stringify(revisao.roteiroAnterior)}`;
  // Instruções e material não mudam entre as reescritas: vão no cache. Só o pedido de revisão é novo a cada ciclo.
  const instrucoes = `Escreva o roteiro completo de um vídeo sobre:
Título provisório: ${ideia.titulo}
Pergunta central: ${ideia.pergunta_central}
Resumo: ${ideia.resumo}

Duração: ${minutos} minutos, cerca de ${palavras} palavras de narração no total.
Se o material não sustenta essa duração com fatos novos a cada cena, faça um vídeo mais curto (até 60% do tamanho):
é melhor um vídeo mais curto e denso do que encher com contexto genérico, biografia longa ou repetição.
A duração segue a história: quem maratona o canal não pode cansar. Conte uma vez só cada fato, sem resumir o que já foi dito,
e vá até o fim da história: curto não é incompleto (começo, conflito, resposta e o que aconteceu depois).
Divida em cerca de ${cenas} cenas de ${t.formato.segundos_por_cena} segundos (cada cena = 1 imagem na tela).
Estrutura, na ordem:
${lista(t.formato.estrutura)}
Final (as 2 últimas cenas): uma pergunta específica desta história para responder nos comentários e, por último, um convite curto
para ${ideia.outros_videos?.length ? `UM vídeo do canal desta lista, o mais ligado ao assunto, dizendo qual é a ligação. Cite o assunto do vídeo, sem data nem "próximo
vídeo". Se nenhum tiver ligação real, faça só o convite geral:
${lista(ideia.outros_videos.slice(0, 40))}
Convite geral` : "o canal"}: "${t.formato.chamada_final}"
${t.formato.introducao_com_capitulos ? `
Capítulos (obrigatório):
- Divida a história em 4 a 6 capítulos com títulos curtos (até 5 palavras), na ordem em que acontecem.
- Abertura (3 ou 4 cenas antes do primeiro capítulo, até 30 segundos):
  0 a 5 s: a contradição da história, falada e mostrada na mesma cena, com o nome da pessoa ou do objeto.
  5 a 15 s: o fato documentado que a torna séria. Lugar e ano cabem aqui, em meia frase.
  15 a 30 s: UMA pergunta, que o material responde com fato, nome, data ou número. Logo depois começa a primeira ação.
- Proibido na abertura: lista de capítulos, de versões ou de origens, "neste vídeo", biografia, mapa explicativo, saudação e a resposta.
  Hipótese ou lenda é chamada assim na mesma frase. Varie o tipo de entrada: objeto, documento, fala registrada, lugar hoje ou cena datada.
- Primeiro capítulo: a primeira frase já traz o conflito ou o que deu errado. Biografia e contexto da época cabem em no máximo
  1 cena, e só depois disso.
- Último capítulo: primeiro a resposta mais provável, com a prova mais forte do material; só depois o que continua em dúvida.
- Em cada cena, preencha "capitulo" com o título exato do capítulo; nas cenas da abertura deixe "capitulo" vazio.
- A estrutura acima continua valendo dentro dos capítulos.` : ""}

Para cada cena:
- "narracao": o texto falado, pronto para a voz (números e datas por extenso quando ajudar a leitura). O mesmo texto vira
  legenda: escreva na ortografia atual, inclusive em citação de época ("ágil", não "ajil"), e nunca como se pronuncia ("Tapera naevia", não "Tapera NÊ-via").
- "ano": se a cena cita uma data, o ano em algarismos (vira a linha do tempo na tela); senão, vazio.
- "imagem": descrição visual concreta em inglês (lugar, época, objetos, luz), sem pessoas famosas reconhecíveis e sem texto na imagem.

Retenção (gancho, história que prende e recompensa):
- Gancho: abra com UMA promessa clara, a pergunta central do vídeo, tirada do fato mais intrigante do material.
- História que prende: conte como uma narrativa, com personagem, objetivo, obstáculo e virada. Cada capítulo abre uma
  dúvida menor e a responde ao longo dele, deixando outra no ar para o próximo (ciclos abertos). Evite listar fatos soltos.
  Prefira deixar a dúvida no ar por um acontecimento, e não por uma pergunta falada: no vídeo inteiro, a pergunta central aparece
  no gancho e, no máximo, mais uma vez, na hora da resposta; as outras perguntas são poucas (até 3) e nunca dizem o mesmo.
- Emoção: cada capítulo faz o público sentir algo (curiosidade, medo, tensão, alívio, alegria, vitória, tristeza), sempre por
  fatos e cenas do material. Nunca invente fato, fala ou pensamento para emocionar.
- Recompensa: escolha para o gancho uma pergunta que o material responde com algo concreto (fato, nome, data ou número) e
  responda com clareza no último capítulo. Nunca prometa no gancho o que o material não entrega.
- Fator uau: depois da resposta, diga por que a história importa e feche com o fato real mais surpreendente do material,
  que não apareceu antes no vídeo (de preferência algo que o público pode ver hoje). Só então vem a chamada final.

Ritmo: frases curtas e cenas curtas, sempre avançando a história. Datas: só as essenciais, no máximo uma por cena;
no resto prefira referências relativas ("dez anos depois", "naquele inverno"). A linha do tempo na tela mostra o ano.

Use SOMENTE os fatos do material de pesquisa abaixo. Se o material não cobre algo, não invente: trate como lacuna ou teoria.
Pontos sem documentação, contraditórios ou em aberto: o narrador NÃO assume nada como fato. Apresente-os como perguntas
investigativas, conversando com o ouvinte ("E você, o que acha que aconteceu?", "Por que ninguém registrou isso?"),
ou diga claramente que o assunto ainda é uma dúvida. Use isso para criar suspense e deixar perguntas no ar,
sobretudo antes das viradas e no final, sem exagerar (no máximo uma pergunta a cada duas ou três cenas).
Em "fontes", liste apenas URLs que aparecem no material.

<material_de_pesquisa>
`;
  const prefixo = [instrucoes, ...(material.texto ? (material.blocos ?? [material.texto]) : ["(sem material: escreva só o que for amplamente documentado e deixe as fontes vazias)"])];
  const prompt = `
</material_de_pesquisa>${esqueleto ? `

ESQUELETO APROVADO pelo comitê: siga o gancho, a ordem dos capítulos (use estes títulos), as viradas e o final. Pode deixar de fora
um fato fraco, mas não mude a ordem nem adiante a revelação do final.
${JSON.stringify(esqueleto)}` : ""}${blocoMapa(mapa)}${pedidoRevisao}`;

  // O redator escreve só texto e descrição; busca, animação e direção de arte são do diretor de arte.
  const RedacaoSchema = RoteiroSchema.omit({ direcao_arte: true, sem_lista: true }).extend({ cenas: z.array(CenaSchema.omit({ animacao: true, busca: true })) });
  const r = await llm.gerar({ tarefa: "roteiro", sistema: sistemaCanal(t), prefixo, prompt, schema: RedacaoSchema, maxTokens: 48000 });
  custos.push(r.custo);

  // Só valem fontes que estavam no material de pesquisa.
  const permitidas = new Set(material.fontes.map((f) => f.url));
  const roteiro: Roteiro = { ...r.dados, direcao_arte: undefined, sem_lista: true, cenas: r.dados.cenas, fontes: r.dados.fontes.filter((f) => permitidas.has(f.url)) };
  if (!roteiro.fontes.length) roteiro.fontes = material.fontes;
  if (t.qualidade.exigir_fontes && !roteiro.fontes.length) {
    throw new Error("Roteiro sem fontes: a pesquisa não achou material. Escolha outra pauta ou adicione termos de busca.");
  }

  return roteiro;
}

/**
 * Esqueleto: o redator planeja o vídeo em uma página e o comitê avalia gancho, ordem, final e fatos. Corrigir aqui custa
 * centavos; corrigir depois é reescrever o roteiro inteiro. Um ajuste no máximo (o segundo não subiu a nota no teste); fica a versão de maior nota.
 */
export async function planejarEsqueleto(t: Template, llm: Llm, ideia: IdeiaBase, material: Material, custos: Custo[], aviso?: (etapa: string) => void, mapa?: MapaHistoria) {
  const alvo = t.formato.duracao_minutos;
  const pesquisa = [...(material.blocos ?? [material.texto])];
  const pauta = `Título provisório: ${ideia.titulo}\nPergunta central: ${ideia.pergunta_central}\nResumo: ${ideia.resumo}`;
  const regrasPlano = `Planeje o ESQUELETO de um vídeo do canal, antes de escrever o roteiro.
${pauta}

- "gancho": a contradição mais forte do material (quem fez o quê, ou o que não combina), com o nome da pessoa ou do objeto. Cabe em 5 segundos,
  abre a promessa e não entrega o final.
- "personagem": uma pessoa (ou grupo) com objetivo e obstáculo, para a história não virar lista de fatos.
- "capitulos": de 4 a 6, em ordem que faça a curiosidade crescer. A ordem dos fatos tem de ser clara para quem só ouve; um salto no
  tempo só vale se ajudar o suspense. Cada capítulo abre uma pergunta, usa fatos concretos do material e termina numa virada.
- Primeiro capítulo: abre pelo conflito, com no máximo 1 cena de biografia ou contexto.
- "final": responda a promessa com clareza e com a prova mais forte, diga por que a história importa e termine no fator uau: o fato real
  mais surpreendente do material, guardado sem aparecer antes. As dúvidas ficam antes da resposta, nunca no fim.
- A pergunta do gancho precisa ter resposta concreta no material (fato, nome, data ou número). Se a pergunta da pauta não tem, troque-a.
- Emoção: diga em cada capítulo o que o público deve sentir (curiosidade, medo, tensão, alívio, vitória, tristeza), sem inventar fato.
- "duracao_minutos": entre ${Math.ceil(alvo * 0.6)} e ${alvo}. Conte os fatos bons que o material tem: cada cena de ${t.formato.segundos_por_cena} segundos precisa de um fato novo.
  Pouco material = vídeo mais curto, sem enrolação. A história manda na duração: completa, fluida e sem fato ou pergunta repetidos entre capítulos.
- Use só fatos do material. Quando as fontes discordam, mostre a contradição: ela é parte da história.
${blocoLicoes(t, "plano", "Aproveite os que o material permitir.")}
<material_de_pesquisa>
`;
  const regrasComite = `Você é o COMITÊ EDITORIAL do canal (historiador, roteirista de retenção e editor). Avalie o PLANO de um vídeo, antes da escrita.
${pauta}

Notas de 0 a 10, exigentes (7 = pronto para escrever; 9 = excelente):
- "gancho": prende em 20 segundos com uma promessa clara e honesta, que o material cumpre?
- "ordem": os capítulos avançam sem repetir, a cronologia fica clara e cada um deixa uma pergunta no ar?
- "final": responde a promessa com algo concreto, mostra por que a história importa e fecha com um fato surpreendente ainda não contado?
  Pergunta que o material não responde deixa "gancho" e "final" abaixo de 7.
- "fatos": datas, nomes e causas batem com o material? A duração pedida cabe nos fatos que existem?
Em "melhorias", diga exatamente o que trocar (qual fato abre, o que muda de lugar, como termina), citando fatos do material.
"aprovado": true quando nenhuma nota fica abaixo de 7 e não há erro de fato.
${blocoLicoes(t, "plano", 'Quando o material permite e o plano ignorou um sinal, peça em "melhorias"; isso sozinho não reprova o plano.')}
<material_de_pesquisa>
`;
  const media = (p: ParecerEsqueleto) => (p.notas.gancho + p.notas.ordem + p.notas.final + p.notas.fatos) / 4;
  const versoes: ParecerEsqueleto[] = [];
  let melhor: { plano: Esqueleto; parecer: ParecerEsqueleto } | null = null;
  for (let n = 1; n <= 2; n++) {
    aviso?.(n === 1 ? "Planejando gancho, capítulos e final" : `Ajustando o plano do vídeo (versão ${n})`);
    const p = await llm.gerar({
      tarefa: "roteiro", sistema: sistemaCanal(t), prefixo: [regrasPlano, ...pesquisa], schema: EsqueletoSchema, maxTokens: 16000,
      prompt: `\n</material_de_pesquisa>${blocoMapa(mapa)}${melhor ? `\n\nMelhore este plano aplicando os pedidos do comitê e mantendo o que funciona.\nPlano: ${JSON.stringify(melhor.plano)}\nNotas: ${JSON.stringify(melhor.parecer.notas)}\nPedidos:\n${lista(melhor.parecer.melhorias)}` : ""}`,
    });
    custos.push(p.custo);
    const plano: Esqueleto = { ...p.dados, duracao_minutos: Math.min(alvo, Math.max(Math.ceil(alvo * 0.6), Math.round(p.dados.duracao_minutos))) };
    aviso?.(`Comitê avaliando o plano (versão ${n})`);
    const c = await llm.gerar({ tarefa: "roteiro", sistema: sistemaCanal(t), prefixo: [regrasComite, ...pesquisa], schema: ParecerEsqueletoSchema, maxTokens: 12000, prompt: `\n</material_de_pesquisa>${blocoMapa(mapa)}\n\n<plano>\n${JSON.stringify(plano, null, 1)}\n</plano>` });
    custos.push(c.custo);
    versoes.push(c.dados);
    if (!melhor || media(c.dados) > media(melhor.parecer)) melhor = { plano, parecer: c.dados };
    if (c.dados.aprovado || !melhor.parecer.melhorias.length) break;
  }
  return { plano: melhor!.plano, versoes };
}

/** O mapa entra nos pedidos do plano e do roteiro. Completa não é longa: cada item cabe numa frase. */
function blocoMapa(mapa?: MapaHistoria) {
  const itens = mapa?.itens.filter((i) => i.resposta) ?? [];
  if (!itens.length) return "";
  return `

O QUE A HISTÓRIA PRECISA TER: quem nunca ouviu falar do assunto precisa sair sabendo os itens ESSENCIAIS. Cada um entra uma vez só,
em uma frase curta, no ponto em que faz falta. Os outros só entram se ajudarem a história. Não alongue nem vire lista de fatos.
${lista(itens.map((i) => `${i.essencial ? "ESSENCIAL" : "se couber"}: ${i.assunto}. ${i.resposta}`))}`;
}

/** Antes do roteiro: o que o público precisa saber para a história fechar, o que a pesquisa responde e o que ainda falta buscar. */
export async function mapearHistoria(t: Template, llm: Llm, ideia: IdeiaBase, material: Material): Promise<{ mapa: MapaHistoria; material: Material; custos: Custo[] }> {
  const custos: Custo[] = [];
  const pedir = async (m: Material) => {
    const r = await llm.gerar({
      tarefa: "roteiro", sistema: sistemaCanal(t), schema: MapaHistoriaSchema, maxTokens: 12000,
      prefixo: [`Antes de escrever um vídeo, liste o que a história precisa ter para ficar COMPLETA para quem nunca ouviu falar do assunto.
Título provisório: ${ideia.titulo}
Pergunta central: ${ideia.pergunta_central}
Resumo: ${ideia.resumo}

Pense como o público: quem é cada pessoa e qual a relação entre elas (dois irmãos, dois filhos ou dois reis precisam ser distinguidos);
o que cada um queria; por que aconteceu; as viradas; quem ganhou e quem perdeu; o que aconteceu com cada personagem importante no fim;
o que existe hoje. Inclua o fato que todo conhecedor do assunto estranharia não ouvir.
"essencial" é só o que, se faltar, deixa a história confusa ou pela metade (no máximo 8). Use só fatos do material nas respostas.

<material_de_pesquisa>
`, ...(m.blocos ?? [m.texto])],
      prompt: "\n</material_de_pesquisa>",
    });
    custos.push(r.custo);
    return r.dados;
  };
  const mapa = await pedir(material);
  const termos = mapa.pesquisar_mais.slice(0, 4);
  if (!termos.length || !mapa.itens.some((i) => i.essencial && !i.resposta)) return { mapa, material, custos };
  const extra = await pesquisarAmpla(termos, t.idioma.split("-")[0]).catch(() => null);
  const novas = extra?.fontes.filter((f) => !material.fontes.some((x) => x.url === f.url)) ?? [];
  const novo = extra && novas.length ? `\n\n${extra.texto}`.slice(0, Math.max(0, 120000 - material.texto.length)) : "";
  if (!novo) return { mapa, material, custos };
  const maior = { fontes: [...material.fontes, ...novas], texto: material.texto + novo, blocos: [...(material.blocos ?? [material.texto]), novo] };
  return { mapa: await pedir(maior), material: maior, custos };
}

/** Depois do roteiro: um leitor que só tem o texto diz o que não entendeu, e outro confere o que do mapa ficou de fora. */
export async function conferirCompletude(t: Template, llm: Llm, roteiro: Roteiro, mapa: MapaHistoria): Promise<{ completude: Completude; resumo: string; custos: Custo[] }> {
  const texto = `<roteiro>\n${roteiro.cenas.map((c, i) => `[${i + 1}] ${c.narracao}`).join("\n")}\n</roteiro>`;
  const [leigo, cobertura] = await Promise.all([
    llm.gerar({
      tarefa: "roteiro", sistema: "Você é uma pessoa comum assistindo a um vídeo de história. Você NÃO conhece o assunto e não pode usar nada que saiba de fora do texto.", schema: LeituraLeigaSchema, maxTokens: 6000,
      prompt: `${texto}

Diga o que você não entendeu: pessoa citada sem explicar quem é, duas pessoas que parecem a mesma, contradição aparente (alguém morto que reaparece),
salto de tempo ou de lugar, causa que não foi dita, personagem que some sem desfecho, pergunta aberta que ninguém responde.
Dúvida que o próprio texto apresenta como dúvida histórica está certa: não aponte. Não peça detalhes só por curiosidade como graves.`,
    }),
    llm.gerar({
      tarefa: "roteiro", sistema: sistemaCanal(t), schema: CoberturaSchema, maxTokens: 6000,
      prompt: `Compare o roteiro com a lista do que a história precisa ter. Aponte só o que falta de verdade: se o roteiro já diz com outras palavras, não aponte.
Marque "essencial" como está na lista. A frase sugerida tem até 20 palavras e não repete o que o roteiro já conta.

<precisa_ter>
${lista(mapa.itens.filter((i) => i.resposta).map((i) => `${i.essencial ? "[essencial]" : "[se couber]"} ${i.assunto}: ${i.pergunta} ${i.resposta}`))}
</precisa_ter>

${texto}`,
    }),
  ]);
  return { completude: { mapa, faltas: cobertura.dados.faltas, duvidas: leigo.dados.duvidas }, resumo: leigo.dados.resumo, custos: [leigo.custo, cobertura.custo] };
}

export async function checarRoteiro(t: Template, llm: Llm, roteiro: Roteiro, material: Material) {
  const prompt = `Você é o checador de fatos. Compare o roteiro com o material de pesquisa.
Aponte toda afirmação factual (data, nome, número, lugar, causa) que contradiz o material ou que não aparece nele
e não está marcada como teoria. Lacunas apresentadas como pergunta ou dúvida em aberto estão corretas: não aponte. Ignore estilo. Gravidade "alta" = erro que o público notaria ou que deturpa o caso.

<material_de_pesquisa>
${material.texto}
</material_de_pesquisa>

<roteiro>
${roteiro.cenas.map((c, i) => `[${i + 1}] ${c.narracao}`).join("\n")}
</roteiro>`;
  const { dados, custo } = await llm.gerar({ tarefa: "rapido", sistema: sistemaCanal(t), prompt, schema: ChecagemSchema, maxTokens: 16000 });
  return { checagem: dados, custo };
}

/**
 * Revisão final do roteiro pelo Opus: confere datas, nomes, números e causas com o material de pesquisa e troca só o
 * trecho errado, sem reescrever o texto. O que o material não resolve vira dúvida para o dono do canal decidir.
 */
export async function revisarFinal(t: Template, llm: Llm, roteiro: Roteiro, material: Material, checagem: Checagem | null, alteradas?: number[]): Promise<{ roteiro: Roteiro; revisao: RevisaoFinal; custo: Custo }> {
  // Regras e material no cache: a conferência do fim (depois das reescritas) relê os dois por uma fração do preço.
  const instrucoes = `Você faz a REVISÃO FINAL deste roteiro antes da narração. Confira cada fato: datas, ordem dos acontecimentos, contas de tempo
("três anos depois"), nomes, cargos, lugares, números e relações de causa.

- "correcoes": só erros que o material de pesquisa abaixo desmente, ou contradições entre duas cenas que o material resolve.
  Copie o trecho errado exatamente como está na narração e escreva o substituto. Mude o mínimo: não mexa em estilo, ritmo ou opinião.
  Se o mesmo erro aparece em outra cena, faça uma correção para cada cena.
- "duvidas": fatos que parecem errados pelo que você sabe, mas que o material não confirma nem desmente. Não invente a correção.
- Lacunas apresentadas como pergunta, teoria ou lenda estão certas. Se não houver erro, devolva as listas vazias.

<material_de_pesquisa>
`;
  const prompt = `
</material_de_pesquisa>
${alteradas ? `\nSó as cenas ${alteradas.join(", ")} mudaram depois da última conferência: corrija apenas nelas e use as outras como contexto.\n` : ""}${checagem?.problemas.length ? `\n<suspeitas_do_checador>\n${checagem.problemas.map((p) => `- "${p.trecho}": ${p.problema}`).join("\n")}\n</suspeitas_do_checador>\n` : ""}
<roteiro titulo="${roteiro.titulo}">
${roteiro.cenas.map((c, i) => `[${i + 1}]${c.ano ? ` (ano: ${c.ano})` : ""} ${c.narracao}`).join("\n")}
</roteiro>`;
  const { dados, custo } = await llm.gerar({ tarefa: "revisor", sistema: sistemaCanal(t), prefixo: [instrucoes, ...(material.blocos ?? [material.texto])], prompt, schema: RevisaoFinalSchema, maxTokens: 32000 });
  const cenas = roteiro.cenas.map((c) => ({ ...c }));
  const correcoes = dados.correcoes.map((c) => {
    const cena = cenas[c.cena - 1];
    const trecho = c.trecho.trim();
    // Só troca quando o trecho está na cena uma única vez: na dúvida, fica o aviso no painel.
    const aplicada = !!cena && !!trecho && !!c.correcao.trim() && cena.narracao.split(trecho).length === 2;
    if (aplicada) {
      cena.narracao = cena.narracao.split(trecho).join(c.correcao.trim());
      if (/^\d{1,4}$/.test(c.ano.trim())) cena.ano = c.ano.trim();
    }
    return { ...c, aplicada };
  });
  return { roteiro: { ...roteiro, cenas }, revisao: { correcoes, duvidas: dados.duvidas, resumo: dados.resumo, custo_usd: custo.usd }, custo };
}

function roteiroNumerado(roteiro: Roteiro) {
  return roteiro.cenas
    .map((c, i) => `[${i + 1}]${c.capitulo ? ` (capítulo: ${c.capitulo})` : ""}${c.ano ? ` (ano: ${c.ano})` : ""} ${c.narracao}\n    imagem: ${c.imagem}`)
    .join("\n");
}

/** Comitê editorial: quatro especialistas dão nota e pedidos concretos de melhoria. */
export async function avaliarRoteiro(t: Template, llm: Llm, roteiro: Roteiro, material: Material, checagem: Checagem | null, meta = 8) {
  // Regras e material primeiro (iguais em todos os ciclos, vão no cache); checagem e roteiro, que mudam, no fim.
  const instrucoes = `Você conduz o COMITÊ EDITORIAL do canal. Avalie o roteiro abaixo com o olhar de cada membro, de forma exigente:
nota 10 = pronto para publicar num grande canal de história; 8 = bom, com ajustes; abaixo de 7 = precisa de reescrita.
Ajude o roteiro a chegar lá: cada melhoria deve dizer exatamente o que escrever ou cortar. Se faltar fato para melhorar
(contexto raso, lacunas), sugira em "pesquisar_mais" termos para buscar mais material.
A meta do canal é nota ${meta}. Diga com honestidade se outra reescrita consegue chegar à meta ("pode_atingir_meta");
se o limite é do material de pesquisa ou do próprio tema (e não do texto), responda false e explique em "limite".

Membros (avalie todos, nesta ordem):
1. "Historiador": precisão e honestidade. Afirmações batem com o material? Teorias e lendas estão marcadas como tais?
   Lacunas viraram perguntas ao ouvinte em vez de suposições? Falta algum fato forte do material que enriqueceria a história?
2. "Roteirista de retenção": a contradição aparece nos primeiros 5 segundos e a pergunta até os 30? O ritmo avança sem barriga?
   É uma narrativa (personagem, objetivo, obstáculo, virada) e não uma lista de fatos? Cada capítulo abre e fecha uma pergunta
   e deixa outra no ar? O último capítulo entrega a recompensa, respondendo com algo concreto a pergunta do gancho? A história
   desperta emoção (curiosidade, medo, alívio, vitória, tristeza) por fatos, sem inventar? Há um fator uau no fim, um fato real
   surpreendente que não apareceu antes? Se faltar resposta concreta ou fator uau, a nota deste membro fica abaixo de 7. O final deixa
   vontade de ver outro vídeo? A chamada final soa natural?
   Fluidez: a duração é a que a história pede? Aponte cada cena de enrolação, fato recontado ou pergunta que repete outra, e
   diga o que cortar. Aponte também o contrário: parte da história que ficou incompleta. Com repetição clara, nota abaixo de 7.
3. "Editor de narração": o texto é bom de OUVIR? Frases curtas, claras, sem repetição de palavras e ideias, transições suaves
   entre cenas e capítulos, nada de frases proibidas, datas e números fáceis de acompanhar.
4. "Diretor de arte": cada cena tem algo concreto para mostrar (lugar, pessoa histórica, objeto, mapa, documento)?
   As descrições de imagem são específicas, variadas e coerentes com a época? Aponte cenas abstratas demais para ilustrar.

Observações importantes:
- A abertura traz a contradição nos primeiros 5 segundos, o fato documentado até 15 e uma só pergunta até 30. Se ela listar capítulos
  ou versões, começar por biografia ou contexto, ou passar de 30 segundos, peça a correção. Se o primeiro capítulo abrir com biografia ou contexto, ou se o último deixar a resposta mais provável
  para depois das dúvidas, peça a troca da ordem, citando as cenas.
- As descrições de imagem do roteiro são rascunho: depois o diretor de arte escolhe as imagens reais e refaz as descrições.
  O Diretor de arte avalia se a NARRAÇÃO de cada cena oferece algo concreto para mostrar, não a repetição dos rascunhos.
- Cortar cenas de barriga é permitido (o vídeo pode ficar mais curto que o previsto).

Para cada membro: nota, pontos fortes e melhorias. Cada melhoria é um pedido concreto e aplicável que cita a cena ("[12] ..."),
no máximo 6 por membro, só o que realmente aumenta a qualidade. Não peça para aumentar a duração, para remover a estrutura obrigatória
nem para inventar fatos fora do material. A nota geral não é a média: reflete o vídeo como um todo.

<material_de_pesquisa>
`;
  const prefixo = [instrucoes, ...(material.texto ? (material.blocos ?? [material.texto]) : ["(sem material)"])];
  const prompt = `
</material_de_pesquisa>
${checagem?.problemas.length ? `\nO checador de fatos apontou:\n${lista(checagem.problemas.map((p) => `(${p.gravidade}) "${p.trecho}": ${p.problema}`))}\n` : ""}
<roteiro titulo="${roteiro.titulo}">
${roteiroNumerado(roteiro)}
</roteiro>`;
  const { dados, custo } = await llm.gerar({ tarefa: "roteiro", sistema: sistemaCanal(t), prefixo, prompt, schema: ParecerComiteSchema, maxTokens: 16000 });
  return { parecer: dados, custo };
}

const ArteSchema = z.object({
  direcao: DirecaoArteSchema,
  cenas: z.array(
    z.object({
      busca: z.string().describe("1 a 5 palavras para achar uma imagem REAL no Wikimedia Commons, ou vazio"),
      imagem: z.string().describe("SÓ o conteúdo da cena em inglês (lugar, época, objetos, enquadramento), sem palavras de estilo ou cor"),
    }),
  ).describe("Um item por cena, na mesma ordem"),
  animacoes: z
    .array(
      AnimacaoSchema.extend({
        cena: z.number().int().describe("número da cena onde começa, começando em 1"),
        cenas_seguidas: z.number().int().describe("mapa/linha do tempo/documento: quantas cenas seguidas a animação cobre (2 ou 3); ficha: 1"),
      }),
    )
    .describe("animações e fichas espalhadas pelo vídeo inteiro"),
});

/**
 * Diretor de arte: define a direção visual única do vídeo (paleta, luz, textura), recomenda a imagem real do acervo
 * de cada cena, descreve o conteúdo das imagens de IA e escolhe as cenas que viram animação (mapa, linha do tempo, documento).
 */
export async function dirigirArte(t: Template, llm: Llm, roteiro: Roteiro, material = ""): Promise<{ roteiro: Roteiro; custo: Custo }> {
  const capitulos = Math.max(1, new Set(roteiro.cenas.map((c) => (c.capitulo ?? "").trim()).filter(Boolean)).size);
  const n = roteiro.cenas.length;
  const metaAnim = `${Math.max(3, Math.round(n / 12))} a ${Math.max(4, Math.round(n / 8))}`;
  const metaFichas = `${Math.max(2, Math.round(n / 15))} a ${Math.max(3, Math.round(n / 10))}`;
  const prompt = `Você é o diretor de arte do canal. Planeje o visual do vídeo abaixo.

1. "direcao": UMA direção visual para o vídeo inteiro, escolhida pelo contexto da história (época, região, clima, emoção):
   paleta de 4 a 5 cores, tom (quente/frio/neutro), luz e textura. Todas as imagens de IA vão seguir exatamente isso,
   para o vídeo não misturar uma imagem envelhecida com outra de cores fortes. Base do canal: ${t.visual.estilo.trim()}
   A TÉCNICA é a que existia na época da história, como se um artista ou fotógrafo daquele tempo tivesse registrado a cena:
   até 1600, gravura em metal de livro de viagem ou iluminura; de 1600 a 1700, óleo de pintor holandês viajante (à maneira de
   Frans Post) e gravura; de 1700 a 1850, aquarela e litografia de viajante (à maneira de Debret e Rugendas) e óleo histórico;
   de 1850 a 1900, fotografia em albumina, sépia, pose parada; de 1900 a 1945, fotografia preto e branco em placa de vidro ou
   de jornal; de 1945 a 1970, preto e branco de imprensa ou cor desbotada; depois de 1970, foto colorida de filme.
   Vídeo que atravessa épocas usa a técnica do período principal. "estilo_ingles" diz a técnica, o ano aproximado, o material
   (verniz craquelado, papel com manchas, grão da placa) e termina com "No text, no signature, no frame".
   Ajuste a base ao assunto (ex.: Amazônia úmida = verdes profundos e névoa; sertão = ocres e luz dura; Corte imperial = dourados e vermelhos escuros).

2. Para cada cena:
- "busca": de 1 a 5 palavras para achar no Wikimedia Commons uma imagem REAL ligada ao que a narração cita: pessoa histórica,
  lugar, construção, objeto, mapa, documento ou evento (com ano, se ajudar). Use nomes próprios como aparecem em acervos
  (ex.: "Vila Rica Ouro Preto", "Aleijadinho", "mapa Capitania Minas Gerais 1778"). Nunca palavras genéricas sozinhas
  ("ouro", "rio", "floresta", "mina"), que trazem fotos sem relação. Meta: busca em cerca de 2 de cada 3 cenas,
  priorizando as cenas que citam algo concreto. Vazio quando a cena é só clima ou emoção.
- "imagem": em inglês, SÓ o conteúdo para a IA desenhar caso o acervo não tenha nada: lugar, época, objetos, enquadramento.
  De 25 a 60 palavras, mostrando exatamente a AÇÃO que a narração conta (quem faz o quê, onde), com roupas, armas, casas,
  barcos, plantas e relevo certos para aquele lugar e ano. Pessoas pequenas dentro da paisagem ou de costas, nunca um rosto
  em destaque. Nada de símbolo genérico (folha na água, ampulheta, mapa sobre a mesa, corvo, vela) no lugar do acontecimento.
  Plantas e bichos do lugar: diga quais, e nunca savana africana, pinheiro europeu ou cacto onde não existe.
  NÃO escreva estilo, cores, luz ou técnica (isso vem da direção). Sem pessoas famosas reconhecíveis e sem texto.
  Varie os planos (geral, médio, detalhe) e evite repetir a mesma composição em cenas seguidas.

3. "animacoes": o vídeo precisa de MOVIMENTO de verdade, não de imagens paradas uma atrás da outra.
   Meta para este vídeo (${roteiro.cenas.length} cenas, ${capitulos} capítulo(s)): de ${metaAnim} animações longas
   (mapa, linha do tempo ou documento) e de ${metaFichas} fichas, espalhadas por TODOS os capítulos (pelo menos 2 itens por capítulo).
- "mapa": quando a narração fala de um percurso, viagem, expedição, fronteira ou de onde fica um lugar. Pontos na ordem do percurso,
  com latitude e longitude reais aproximadas (graus decimais, sul e oeste negativos). Pode repetir o mapa em outro capítulo
  com outro trecho da rota.
- "linha_do_tempo": quando a narração resume vários anos ou uma sequência de fatos com datas.
- "documento": SÓ quando o material de pesquisa traz o texto literal de um documento, lei, carta ou relato citado na cena.
  Copie o trecho exatamente como está no material; se não houver texto literal, não use este tipo.
- "ficha": nome de pessoa, lugar ou número importante que SURGE sobre a imagem da cena (como num documentário), no momento
  em que a narração o apresenta. "titulo" = o nome ou número; "destaque" = uma linha de apoio curta e verdadeira. Use na
  primeira vez que um personagem ou número marcante aparece.
- "cenas_seguidas": mapa, linha do tempo e documento devem cobrir 2 ou 3 cenas seguidas (10 a 20 segundos), o tempo
  todo em que a narração fala daquilo; ficha cobre 1 cena.
  Não comece animação na primeira cena de um capítulo (ali entra o título do capítulo) e deixe pelo menos 1 cena de imagem
  entre duas animações longas.

Devolva exatamente ${roteiro.cenas.length} itens em "cenas", na ordem das cenas.

<roteiro titulo="${roteiro.titulo}">
${roteiroNumerado(roteiro)}
</roteiro>${material ? `\n\n<material>\n${material.slice(0, 40000)}\n</material>` : ""}`;
  const { dados, custo } = await llm.gerar({ tarefa: "roteiro", sistema: sistemaCanal(t), prompt, schema: ArteSchema, maxTokens: 32000 });
  if (dados.cenas.length !== roteiro.cenas.length) throw new Error(`diretor de arte devolveu ${dados.cenas.length} de ${roteiro.cenas.length} cenas`);
  const anims = validarAnimacoes(roteiro, dados.animacoes, material);
  const cenas = roteiro.cenas.map((c, i) => ({ ...c, busca: dados.cenas[i].busca.trim(), imagem: dados.cenas[i].imagem.trim() || c.imagem, animacao: anims.get(i) }));
  return { roteiro: { ...roteiro, cenas, direcao_arte: dados.direcao }, custo };
}

/** Emoção de cada cena, para a trilha acompanhar a história. */
export async function emocoesDasCenas(t: Template, llm: Llm, roteiro: Roteiro): Promise<{ emocoes: Emocao[]; custo: Custo }> {
  const prompt = `Você é o diretor musical do vídeo. Diga a emoção de cada cena, para a trilha acompanhar a história.

Emoções:
${NOMES_EMOCOES.map((e) => `- "${e}": ${EMOCOES[e]}`).join("\n")}

- Pense em trechos de 2 a 6 cenas seguidas com a mesma emoção; a música não troca a cada frase.
- Use pelo menos 4 emoções diferentes no vídeo, se a história permitir. "revelacao" é rara: só nas viradas de verdade (1 a 3 no vídeo).
- O gancho costuma ser suspense. A última cena, que conversa com o público, é calma.

Devolva os trechos em ordem: a cena onde cada um começa (o primeiro começa na 1; o vídeo tem ${roteiro.cenas.length} cenas) e a emoção.

${roteiro.cenas.map((c, i) => `[${i + 1}]${c.capitulo ? ` (${c.capitulo})` : ""} ${c.narracao}`).join("\n")}`;
  const schema = z.object({ trechos: z.array(z.object({ cena_inicio: z.number().int(), emocao: z.enum(NOMES_EMOCOES) })) });
  const { dados, custo } = await llm.gerar({ tarefa: "rapido", sistema: sistemaCanal(t), prompt, schema, maxTokens: 8000 });
  const trechos = dados.trechos.filter((x) => x.cena_inicio >= 1 && x.cena_inicio <= roteiro.cenas.length).sort((x, y) => x.cena_inicio - y.cena_inicio);
  if (!trechos.length) throw new Error("nenhum trecho válido");
  const emocoes = roteiro.cenas.map((_, i) => trechos.findLast((x) => x.cena_inicio <= i + 1)?.emocao ?? trechos[0].emocao);
  return { emocoes, custo };
}

const LONGA = (a?: Animacao) => !!a && a.tipo !== "ficha";

/**
 * Reserva a abertura e a revelação final para o Opus ilustrar, quando o plano não tem animação ali. O trecho falado diz o que desenhar.
 * Um roteiro quase sem animações ganha antes um plano novo (mapas, linhas do tempo e fichas), só nas cenas livres.
 */
export async function completarAnimacoes(t: Template, llm: Llm, roteiro: Roteiro): Promise<{ roteiro: Roteiro; novas: string[]; custos: Custo[] }> {
  const cenas = roteiro.cenas.map((c) => ({ ...c }));
  const custos: Custo[] = [];
  const novas: string[] = [];
  const n = cenas.length;
  const cap = (i: number) => (cenas[i]?.capitulo ?? "").trim();
  const ocupadas = () => {
    const o = new Set<number>();
    cenas.forEach((c, i) => { if (LONGA(c.animacao)) for (let j = i; j < i + (c.animacao!.cenas_seguidas ?? 1); j++) o.add(j); });
    return o;
  };
  if (cenas.filter((c) => LONGA(c.animacao)).length < 4) {
    const plano = await dirigirArte(t, llm, { ...roteiro, cenas });
    custos.push(plano.custo);
    plano.roteiro.cenas.forEach((c, i) => {
      const a = c.animacao;
      const o = ocupadas();
      const k = a?.cenas_seguidas ?? 1;
      // Documento fica de fora: aqui não há o material da pesquisa para provar o texto literal.
      if (!a || a.tipo === "documento" || cenas[i].animacao || (LONGA(a) && Array.from({ length: k + 2 }, (_, j) => i - 1 + j).some((j) => o.has(j)))) return;
      cenas[i].animacao = a;
      novas.push(`cena ${i + 1}: ${a.tipo}`);
    });
  }
  const primeiro = cenas.findIndex((_, i) => cap(i));
  const ultimo = cap(n - 1) ? cenas.findIndex((_, i) => cap(i) === cap(n - 1)) : -1;
  // A cena 1 leva o título do vídeo, a última do gancho leva a lista de capítulos e a primeira do capítulo leva o título dele.
  const trechos: [string, number[]][] = [
    ["Abertura", Array.from({ length: Math.max(0, primeiro - 2) }, (_, k) => k + 1)],
    ["Revelação", ultimo > 0 ? Array.from({ length: Math.max(0, n - 2 - ultimo - 1) }, (_, k) => ultimo + 1 + k) : []],
  ];
  for (const [titulo, lugares] of trechos) {
    const o = ocupadas();
    if (!lugares.length || lugares.some((i) => o.has(i))) continue;
    const i = lugares[0];
    const k = Math.min(2, lugares.length);
    for (let j = i; j < i + k; j++) cenas[j].animacao = undefined;
    cenas[i].animacao = { tipo: "ilustracao", titulo, pontos: [], eventos: [], trecho: "", destaque: "", fonte: "", cenas_seguidas: k };
    novas.push(`cena ${i + 1}: ${titulo.toLowerCase()} ilustrada`);
  }
  return { roteiro: { ...roteiro, cenas }, novas, custos };
}

/**
 * Valida as animações do diretor de arte: posição, dados mínimos, trecho literal do documento e o espaço entre elas.
 * Animações longas cobrem 1 a 3 cenas e não passam do capítulo; fichas ocupam uma cena sem outra animação.
 */
export function validarAnimacoes(roteiro: Roteiro, lista: (Animacao & { cena: number })[], material = "") {
  const n = roteiro.cenas.length;
  const cap = (i: number) => (roteiro.cenas[i]?.capitulo ?? "").trim();
  const inicioCapitulo = (i: number) => i > 0 && cap(i) !== "" && cap(i) !== cap(i - 1);
  const anims = new Map<number, Animacao>();
  const ocupada = new Set<number>();
  const ordenada = [...lista].sort((a, b) => Number(a.tipo === "ficha") - Number(b.tipo === "ficha") || a.cena - b.cena);
  for (const { cena, ...a } of ordenada) {
    const i = cena - 1;
    if (i < 0 || i >= n || ocupada.has(i) || a.tipo === "ilustracao") continue;
    if (a.tipo === "mapa" && a.pontos.length < 1) continue;
    if (a.tipo === "linha_do_tempo" && a.eventos.length < 2) continue;
    if (a.tipo === "ficha" && !a.titulo.trim()) continue;
    // Documento só com trecho literal do material (integridade): se não achar o texto, descarta.
    if (a.tipo === "documento" && (!a.trecho || (material && !normalizar(material).includes(normalizar(a.trecho).slice(0, 60))))) continue;
    if (a.tipo === "ficha") {
      anims.set(i, { ...a, cenas_seguidas: 1 });
      ocupada.add(i);
      continue;
    }
    if (ocupada.has(i - 1)) continue;
    let k = 1;
    const pedido = Math.min(3, Math.max(1, a.cenas_seguidas ?? 1));
    while (k < pedido && i + k < n && !inicioCapitulo(i + k) && !ocupada.has(i + k) && !ocupada.has(i + k + 1)) k++;
    if (ocupada.has(i + k)) continue;
    anims.set(i, { ...a, cenas_seguidas: k });
    for (let j = i; j < i + k; j++) ocupada.add(j);
  }
  return anims;
}

const normalizar = (s: string) => s.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[^a-z0-9]+/g, " ").trim();

// ---------------------------------------------------------------- 6. Capa e SEO

/** Capítulos do roteiro com o tempo de início de cada um (a introdução vira o 0:00). */
export function capitulosComTempo(roteiro: Roteiro, duracoes: number[]) {
  const inicios: number[] = [];
  duracoes.reduce((acc, d) => (inicios.push(acc), acc + d), 0);
  const lista: { titulo: string; inicio: number; cena: number }[] = [];
  roteiro.cenas.forEach((c, i) => {
    const titulo = (c.capitulo ?? "").trim();
    if (!titulo || lista.at(-1)?.titulo === titulo) return;
    lista.push({ titulo, inicio: inicios[i] ?? 0, cena: i });
  });
  if (lista.length && lista[0].inicio > 0) lista.unshift({ titulo: "Introdução", inicio: 0, cena: 0 });
  return lista;
}

/** prontos: textos que o vídeo já tem (remontagem); com eles, só capítulos e fontes são refeitos e a IA não é chamada. */
export async function gerarMetadados(t: Template, llm: Llm, roteiro: Roteiro, duracoes: number[], prontos?: Metadados, segredo?: number): Promise<{ metadados: Metadados; custo?: Custo }> {
  const capitulos = capitulosComTempo(roteiro, duracoes);
  // O YouTube só mostra capítulos com pelo menos 3 marcas, a primeira em 0:00 e cada uma com 10 s ou mais.
  const capitulosValidos = capitulos.length >= 3 && capitulos.every((c, i) => i === 0 || c.inicio - capitulos[i - 1].inicio >= 10);
  const blocoCapitulos = capitulosValidos ? `Capítulos:\n${capitulos.map((c) => `${fmtTempo(c.inicio)} ${c.titulo}`).join("\n")}` : "";
  // Sem capítulos no roteiro: tempo de início de cada bloco (agrupa as cenas em ~6 capítulos).
  const inicios: number[] = [];
  duracoes.reduce((acc, d) => (inicios.push(acc), acc + d), 0);
  const passo = Math.max(1, Math.ceil(roteiro.cenas.length / 6));
  const marcas = roteiro.cenas
    .map((c, i) => ({ i, t: inicios[i] ?? 0, trecho: segredo && i >= segredo - 1 ? "(a resposta: dê um nome que não a entregue)" : c.narracao.slice(0, 120) }))
    .filter((c) => c.i % passo === 0)
    .map((c) => `${fmtTempo(c.t)} ${c.trecho}`)
    .join("\n");

  const prompt = `Crie os metadados do vídeo para o YouTube.
Regra do título: ${t.seo.modelo_titulo}
Título de trabalho (da pauta aprovada): "${roteiro.titulo}"
Regras do comitê de embalagem (aprendidas com o canal):
- Até 60 caracteres. Os primeiros 45 trazem a tensão concreta: quem fez o quê, ou o que não combina.
- Use o nome mais conhecido da história (caso, lugar, pessoa ou expressão). Ele vem primeiro só se o brasileiro comum já o reconhece
  ("Saci", "Dom Pedro II"); nome pouco conhecido vem depois da tensão. Se o título de trabalho já é forte, mantenha-o.
- Some UM detalhe específico: ano, número, lugar ou pessoa. Pergunta só quando o vídeo a responde.
- Evite "O que aconteceu com...?" genérico: use o gancho mais estranho da história.
- Teste de promessa: cada palavra forte ("sumiu", "nunca", "primeiro", "ninguém", "inventou") precisa de uma cena que a prove. Sem cena, troque a palavra.
- Título, capa e descrição NUNCA entregam a resposta da pergunta central nem a revelação do final: despertam a pergunta.
- Quando houver duelo de versões ou nomes (Florence x Daguerre, Amazonas ou Orinoco), use o duelo na capa.
${blocoLicoes(t, "titulo", "A tensão concreta vem nos primeiros 45 caracteres.")}Texto da capa (texto_capa): 2 ou 3 palavras (no máximo ${t.capa.texto_max_palavras}) que abrem uma pergunta NOVA. Não repete o título,
não resume a conclusão e faz sentido para quem vê a capa sozinha (título "Fernão Dias morreu atrás de esmeraldas. E se não eram esmeraldas?" → capa "Valeu 7 anos?").
A última palavra é a da curiosidade. Imagem (prompt_capa): UM rosto ou objeto do assunto, ocupando pelo menos 1/3 do quadro, à esquerda, reconhecível bem pequeno. Estilo visual da capa: ${t.capa.estilo.trim()}

${blocoCapitulos ? `Na descrição: nesta ordem, em parágrafos curtos: (1) 1 frase com o nome pesquisável e a contradição; 1 frase com o que o vídeo responde, sem entregar a resposta;
(2) "O que é fato: " e 1 frase; na linha seguinte, "O que é hipótese ou lenda: " e 1 frase; (3) uma pergunta desta história, seguida de "Conte nos comentários." e, na linha seguinte, "Inscreva-se para o próximo enigma."
No total, até 900 caracteres. NÃO escreva capítulos (eles são acrescentados depois).` : `Na descrição: nesta ordem, em parágrafos curtos: (1) 1 frase com o nome pesquisável e a contradição; 1 frase com o que o vídeo responde, sem entregar a resposta;
(2) "O que é fato: " e 1 frase; na linha seguinte, "O que é hipótese ou lenda: " e 1 frase; (3) uma pergunta desta história, seguida de "Conte nos comentários." e, na linha seguinte, "Inscreva-se para o próximo enigma."
No total, até 900 caracteres, depois os capítulos.
Use estes tempos de início (o primeiro precisa ser 0:00) e escreva um nome curto para cada capítulo:
${marcas}`}

Tags: 8 a 15, específicas do caso.

Roteiro${segredo ? " (até antes da resposta, que fica só no vídeo)" : ""}:
${roteiro.cenas.slice(0, segredo ? segredo - 1 : undefined).map((c) => c.narracao).join(" ")}`;
  const { dados, custo } = prontos ? { dados: prontos, custo: undefined } : await llm.gerar({ tarefa: "rapido", sistema: sistemaCanal(t), prompt, schema: MetadadosSchema, maxTokens: 16000 });
  const fontes = roteiro.fontes.map((f) => `- ${f.titulo}: ${f.url}`).join("\n");
  const descricao = [dados.descricao.trim(), blocoCapitulos, fontes ? `Fontes:\n${fontes}` : "", t.seo.rodape_descricao.trim()].filter(Boolean).join("\n\n");
  const tags = [...new Set([...dados.tags, ...t.seo.tags_fixas])].slice(0, 30);
  return { metadados: { ...dados, titulo: dados.titulo.slice(0, 100), descricao: descricao.slice(0, 4900), tags }, custo };
}

export function fmtTempo(segundos: number) {
  const s = Math.floor(segundos);
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const ss = String(s % 60).padStart(2, "0");
  return h ? `${h}:${String(m).padStart(2, "0")}:${ss}` : `${m}:${ss}`;
}

// ---------------------------------------------------------------- 3b. Imagens reais da história

const BuscasSchema = z.object({
  buscas: z.array(z.string()).describe("Um item por cena, na mesma ordem"),
});

/**
 * Para cada cena, termos de busca de uma imagem REAL ligada à história (foto, gravura, mapa, documento ou lugar),
 * para procurar em acervos de domínio público. Vazio quando a cena é só clima e não cita nada concreto.
 */
export async function sugerirBuscas(t: Template, llm: Llm, roteiro: Roteiro): Promise<{ buscas: string[]; custo: Custo }> {
  const prompt = `Para cada cena do roteiro abaixo, escreva de 1 a 5 palavras para buscar no Wikimedia Commons uma imagem REAL
ligada ao que a narração cita: pessoa histórica, lugar, construção, objeto, mapa, documento ou evento (com ano, se ajudar).
Use nomes próprios como aparecem em acervos (ex.: "Vila Rica Ouro Preto", "Aleijadinho", "mapa Capitania Minas Gerais 1778").
Seja específico: sempre o nome do lugar, da pessoa ou do objeto da história. Nunca palavras genéricas sozinhas
("ouro", "rio", "floresta", "natureza", "mina"), que trazem fotos de animais, plantas e paisagens sem relação.
Meta: busca preenchida em cerca de 2 de cada 3 cenas (o resto é desenhado por IA em estilo de pintura).
Não repita a mesma busca em cenas seguidas, a não ser que seja o mesmo assunto. Se a cena não cita nada concreto, devolva "".
Devolva exatamente ${roteiro.cenas.length} itens.

${roteiro.cenas.map((c, i) => `[${i + 1}] ${c.narracao}`).join("\n")}`;
  const { dados, custo } = await llm.gerar({ tarefa: "rapido", sistema: sistemaCanal(t), prompt, schema: BuscasSchema, maxTokens: 16000 });
  const buscas = roteiro.cenas.map((_, i) => (dados.buscas[i] ?? "").trim());
  return { buscas, custo };
}

const JuizSchema = z.object({ indice: z.number().int().describe("Número da imagem escolhida, ou -1 se nenhuma serve") });

/**
 * Cria o "juiz" das imagens do acervo: o Haiku lê título, descrição, categorias e data de cada candidata
 * e só aceita a que mostra o assunto da cena. Se nenhuma servir, a cena é desenhada pela IA.
 */
export function juizDeImagens(t: Template, llm: Llm, tema: string, registrar: (c: Custo) => void) {
  return (narracao: string, busca: string): Juiz =>
    async (candidatas) => {
      const prompt = `Vídeo sobre: ${tema}
Trecho narrado nesta cena: ${narracao}
Busca usada: ${busca}

Escolha a imagem do Wikimedia Commons que mostra DIRETAMENTE o assunto do trecho (a pessoa, o lugar, o objeto,
o documento, o mapa ou o evento citado, ou algo claramente da mesma época e lugar).
Recuse imagens de outro país ou região quando a história é de um lugar específico, mesmo que pareçam parecidas
(ex.: linhas de Nazca, no Peru, não servem para geoglifos do Acre).
Rejeite com rigor: animais, plantas, flores, paisagens genéricas, pessoas ou lugares sem relação, fotos modernas
sem ligação com a história, logotipos e imagens cujo único vínculo é uma palavra em comum. Na dúvida, devolva -1.

${candidatas.map((c, i) => `[${i}] ${c.titulo}${c.data ? ` (${c.data})` : ""}\n    descrição: ${c.descricao || "-"}\n    categorias: ${c.categorias || "-"}`).join("\n")}`;
      try {
        const { dados, custo } = await llm.gerar({ tarefa: "rapido", sistema: sistemaCanal(t), prompt, schema: JuizSchema, maxTokens: 4000 });
        registrar(custo);
        return dados.indice >= 0 && dados.indice < candidatas.length ? dados.indice : -1;
      } catch {
        return -1; // sem conferência não arrisca: a IA desenha
      }
    };
}

const DistribuicaoSchema = z.object({
  escolhas: z.array(z.object({ cena: z.number().int().describe("Número da cena"), imagem: z.number().int().describe("Número da imagem do acervo") })),
});

/**
 * Pesquisa de imagens: com o acervo real do tema em mãos (fotos de campo, mapas, documentos, retratos),
 * decide qual imagem mostra o que cada cena narra. Só põe imagem que é mesmo do assunto; o resto fica para a IA.
 */
export async function distribuirAcervo(
  t: Template,
  llm: Llm,
  roteiro: Roteiro,
  itens: { arquivo: string; descricao: string; categorias: string; data: string }[],
) {
  if (!itens.length) return { atribuicoes: roteiro.cenas.map(() => -1), custo: null };
  const prompt = `Você é o pesquisador de imagens de um documentário sobre: ${roteiro.titulo}
Abaixo estão as imagens REAIS que a pesquisa achou (Wikimedia Commons, licenças abertas) e as cenas do roteiro.
Escolha, para cada cena em que isso faça sentido, a imagem real que mostra o que a narração está dizendo:
o lugar exato, a pessoa, o objeto, o documento, o mapa, o sítio arqueológico, a pesquisa de campo, a época.
Regras:
- Só imagens do mesmo assunto, lugar e época da história. Recuse imagens de outro país ou região
  (ex.: Nazca, no Peru, não serve para os geoglifos do Acre), mesmo que pareçam parecidas.
- Uma cena de contexto geral (o estado, a floresta da região, a cidade da história) pode usar foto real do lugar.
- Cada imagem pode aparecer no máximo 2 vezes no vídeo, nunca em cenas seguidas.
- Cena sem imagem real adequada: não inclua (a IA desenha).
- Prefira cobrir o máximo de cenas com imagem que realmente corresponda; não force.

IMAGENS:
${itens.map((x, k) => `[${k}] ${x.arquivo.replace(/^File:/, "")}${x.data ? ` (${x.data})` : ""} | ${x.descricao || "-"} | categorias: ${x.categorias || "-"}`).join("\n")}

CENAS:
${roteiro.cenas.map((c, i) => `[${i + 1}] ${c.narracao.slice(0, 220)}`).join("\n")}`;
  const { dados, custo } = await llm.gerar({ tarefa: "roteiro", sistema: sistemaCanal(t), prompt, schema: DistribuicaoSchema, maxTokens: 12000 });
  const atribuicoes = roteiro.cenas.map(() => -1);
  const usos = new Map<number, number[]>();
  for (const e of dados.escolhas) {
    const i = e.cena - 1;
    if (i < 0 || i >= atribuicoes.length || e.imagem < 0 || e.imagem >= itens.length || atribuicoes[i] >= 0) continue;
    const u = usos.get(e.imagem) ?? [];
    if (u.length >= 2 || u.some((j) => Math.abs(j - i) <= 1)) continue;
    u.push(i);
    usos.set(e.imagem, u);
    atribuicoes[i] = e.imagem;
  }
  return { atribuicoes, custo };
}

const AnimacaoProntaSchema = z.object({
  html: z.string().describe("Documento HTML completo da animação, com window.quadro(t) definido"),
  ideia: z.string().describe("Em uma frase, o que a animação mostra e por que ajuda a entender a cena"),
});

/**
 * Animação sob medida (teste com o Opus 5.6): em vez de preencher um modelo pronto, o modelo escreve a página HTML
 * da animação inteira para aquele trecho, com a paleta do vídeo. O app renderiza quadro a quadro como as outras.
 */
export async function animacaoSobMedida(
  t: Template,
  llm: Llm,
  a: { tipo: string; titulo: string; pontos: unknown[]; eventos: unknown[]; trecho: string; destaque: string; fonte: string },
  narracao: string,
  segundos: number,
  cores: Record<string, string>,
  temMapa: boolean,
) {
  const prompt = `Você é animador de documentários históricos (estilo motion design de canal de história no YouTube).
Escreva UMA animação de ${segundos.toFixed(1)} segundos que acompanha este trecho narrado:
"""${narracao}"""

Plano do diretor de arte (dados conferidos com a pesquisa; não invente fatos, datas, nomes ou números fora disto e da narração):
${JSON.stringify(a)}

Regras técnicas (obrigatórias):
- Devolva um documento HTML completo, 1920x1080, fundo opaco, sem nada externo (sem fontes, imagens, scripts ou CSS de fora).
- Defina window.quadro = function(t) { ... } que desenha o instante t (0 a ${segundos.toFixed(1)} s) de forma DETERMINÍSTICA:
  o app chama quadro(t) para cada quadro (30 por segundo) e tira uma foto. Nada de requestAnimationFrame, setTimeout,
  transições CSS ou animações CSS; nada de Math.random sem semente fixa. Tudo depende só de t.
- Pode usar SVG, canvas 2D ou DOM. Fontes disponíveis: "DejaVu Serif", "DejaVu Sans".
- Paleta do vídeo (use só estas cores e variações de transparência): ${JSON.stringify(cores)}.
${temMapa ? "- Há um mapa-múndi carregado em window.MUNDO = { terra: [[ [lon,lat], ... ], ...], lagos: [...], rios: [{ p: [[lon,lat],...] }] } (polígonos em graus). Use para desenhar o mapa real da região, com projeção simples (x = lon*cos(latMédia), y = -lat).\n" : ""}- Texto em português do Brasil, na ortografia atual mesmo quando cita texto antigo, grande e legível (título 56-72 px, rótulos 30-40 px), dentro de margens de 90 px.
- A faixa de baixo é da legenda do vídeo: nada de texto, rótulo, número ou elemento importante nos 280 px inferiores
  (y acima de 800). O fundo e o mapa podem continuar ali, sem informação.
- Ritmo: entra em 0,5 s, a informação principal se revela até ~70% do tempo, e os últimos ~20% ficam estáveis para leitura.
${a.tipo === "ilustracao" ? `- Este trecho é ${a.titulo === "Abertura" ? "a ABERTURA do vídeo: quadro(0) já mostra a imagem mais marcante completa, grande e em movimento, sem tela vazia" : "a REVELAÇÃO final: a prova mais forte aparece com destaque e o desenho responde à pergunta do vídeo"}.
- Conte com desenho e movimento (silhuetas, lugares, objetos), não com texto: no máximo 4 palavras por vez na tela, sem título fixo.
- Só objetos, roupas, construções e transportes que existiam na época e no lugar. Cada desenho precisa ser entendido em meio segundo
  e não pode parecer outra coisa. O que é suspeita ou lenda não pode aparecer desenhado como fato.
` : ""}- Movimento elegante e com intenção (revelar percurso, contar números, aproximar o detalhe), sem efeitos gratuitos.
Faça melhor do que um modelo genérico: escolha a forma visual que mais ajuda o espectador a entender ESTE trecho.`;
  return llm.gerar({ tarefa: "animador", sistema: sistemaCanal(t), prompt, schema: AnimacaoProntaSchema, maxTokens: 32000 });
}

/** Short vertical animado do começo ao fim: uma página HTML só, com os tempos reais da narração de cada cena. */
export async function animacaoDeShort(
  t: Template,
  llm: Llm,
  titulo: string,
  trechos: { ini: number; fim: number; narracao: string; dados?: unknown }[],
  segundos: number,
  cores: Record<string, string>,
  abertura?: string,
) {
  const prompt = `Você é animador de documentários históricos (estilo motion design de canal de história no YouTube).
Escreva UM Short vertical animado do começo ao fim, de ${segundos.toFixed(1)} segundos, sobre: ${titulo}
A animação acompanha a narração, com os tempos (em segundos) em que cada trecho é falado:
${trechos.map((x) => `[${x.ini.toFixed(1)} a ${x.fim.toFixed(1)}] ${x.narracao}${x.dados ? `\n   dados conferidos: ${JSON.stringify(x.dados)}` : ""}`).join("\n")}

Não invente fatos, datas, nomes ou números fora da narração e dos dados conferidos.

Regras técnicas (obrigatórias):
- Devolva um documento HTML completo, 1080x1920 (vertical), fundo opaco, sem nada externo (sem fontes, imagens, scripts ou CSS de fora).
- Defina window.quadro = function(t) { ... } que desenha o instante t (0 a ${segundos.toFixed(1)} s) de forma DETERMINÍSTICA:
  o app chama quadro(t) para cada quadro (30 por segundo) e tira uma foto. Nada de requestAnimationFrame, setTimeout,
  transições CSS ou animações CSS; nada de Math.random sem semente fixa. Tudo depende só de t.
- Pode usar SVG, canvas 2D ou DOM. Fontes disponíveis: "DejaVu Serif", "DejaVu Sans".
- Paleta do vídeo (use só estas cores e variações de transparência): ${JSON.stringify(cores)}.
- Há um mapa-múndi em window.MUNDO = { terra: [[ [lon,lat], ... ], ...], lagos: [...], rios: [{ p: [[lon,lat],...] }] } (polígonos
  em graus). Se o trecho pedir mapa, use-o com projeção simples (x = lon*cos(latMédia), y = -lat).
- Áreas ocupadas pelo app: y de 200 a 430 (frase do topo), y de 1190 a 1500 (legenda) e y acima de 1500 (botões do YouTube).
  Texto, rótulos, números e o desenho principal ficam entre y = 450 e y = 1170, com 80 px de margem dos lados.
  Fundo e cenário continuam na tela inteira, sem informação nas áreas ocupadas. Vale também durante aproximações de câmera:
  número ou título que passar pela frase do topo fica ilegível, então apague-o antes.
- Textos curtos em português do Brasil, na ortografia atual mesmo quando citam texto antigo, grandes (títulos 64-90 px, rótulos 40 px ou mais). Não repita a narração por escrito.
- Só objetos, roupas, construções e transportes que existiam na época e no lugar do trecho. Cada desenho precisa ser entendido
  em meio segundo e não pode parecer outra coisa (uma bolsa de moedas virada para baixo, por exemplo, parece um balão).

Ritmo de Short: movimento forte já no primeiro segundo; algo novo acontece na tela a cada 2 ou 3 segundos; cada trecho tem a sua
cena, com passagens contínuas entre elas (o elemento de uma vira o da outra)${abertura ? "" : ", e a imagem mais marcante fica para a revelação final"}.${abertura ? `

ABERTURA (o mais importante deste Short: metade das pessoas passa o vídeo nos 2 primeiros segundos):
- quadro(0) já mostra a imagem mais marcante e estranha da história, COMPLETA, grande e contrastada: ${abertura}
- Nada de tela vazia, título, data, mapa ou desenho que se forma aos poucos no começo: quem para no instante 0 já vê a cena pronta.
- Entre 0 e 1 s essa imagem já se move de um jeito que chama o olho. Até os 3 s ela muda de forma visível, conforme a frase falada.
- Data, mapa e nomes de lugar ou de pessoa só aparecem depois dos 3 s, quando o segundo trecho começa.
- A imagem da abertura volta, transformada, no último trecho, para o fim responder ao começo.` : ""}
Conte a história com desenho e movimento (silhuetas, mapas, objetos, contadores), não com texto.`;
  return llm.gerar({ tarefa: "animador", sistema: sistemaCanal(t), prompt, schema: AnimacaoProntaSchema, maxTokens: 48000 });
}

const PlaylistSchema = z.object({ indice: z.number().int().describe("Número da playlist que mais combina, ou -1 se nenhuma") });

/** Escolhe a playlist do canal que combina com o vídeo (Haiku). */
export async function escolherPlaylist(t: Template, llm: Llm, titulo: string, resumo: string, playlists: string[]) {
  if (!playlists.length) return { indice: -1, custo: null };
  const prompt = `Vídeo: ${titulo}\n${resumo}\n\nEm qual destas playlists do canal ele se encaixa melhor?\n${playlists.map((p, i) => `[${i}] ${p}`).join("\n")}\nSe nenhuma combinar, devolva -1.`;
  const { dados, custo } = await llm.gerar({ tarefa: "rapido", sistema: sistemaCanal(t), prompt, schema: PlaylistSchema, maxTokens: 2000 });
  return { indice: dados.indice >= 0 && dados.indice < playlists.length ? dados.indice : -1, custo };
}
