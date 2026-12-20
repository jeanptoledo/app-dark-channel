import { z } from "zod";
import type { Llm } from "../provedores/llm";
import type { Juiz } from "../provedores/imagem";
import type { Material } from "./pesquisa";
import { cenasAlvo, palavrasAlvo, type Template } from "./template";
import {
  ChecagemSchema,
  ListaIdeiasSchema,
  MetadadosSchema,
  RoteiroSchema,
  type Checagem,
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

// ---------------------------------------------------------------- 1. Pauta

export async function gerarIdeias(t: Template, llm: Llm, jaFeitos: string[]): Promise<{ ideias: Ideia[]; custos: Custo[] }> {
  const prompt = `Sugira ${t.pauta.ideias_por_rodada} pautas novas para o canal.

Territórios de assunto:
${lista(t.pauta.temas)}

Critérios de uma boa pauta:
${lista(t.pauta.criterios)}

Proibido:
${lista(t.pauta.vetados)}

Não repita nem chegue perto destes temas já feitos ou já sugeridos:
${jaFeitos.length ? lista(jaFeitos.slice(0, 200)) : "(nenhum ainda)"}

Prefira casos reais e documentados, com artigo na Wikipedia em português ou inglês.
Ordene da melhor para a pior pontuação.`;
  const { dados, custo } = await llm.gerar({ tarefa: "roteiro", sistema: sistemaCanal(t), prompt, schema: ListaIdeiasSchema, maxTokens: 32000 });
  return { ideias: dados.ideias, custos: [custo] };
}

// ---------------------------------------------------------------- 2. Roteiro

export type Revisao = { nota: string; roteiroAnterior: Roteiro };

export async function escreverRoteiro(
  t: Template,
  llm: Llm,
  ideia: Pick<Ideia, "titulo" | "pergunta_central" | "resumo">,
  material: Material,
  revisao?: Revisao,
): Promise<{ roteiro: Roteiro; checagem: Checagem | null; custos: Custo[] }> {
  const palavras = palavrasAlvo(t);
  const cenas = cenasAlvo(t);
  const pedidoRevisao = revisao
    ? `\n\nEsta é uma NOVA VERSÃO. O dono do canal pediu: "${revisao.nota}"\nVersão anterior (JSON):\n${JSON.stringify(revisao.roteiroAnterior)}`
    : "";

  const prompt = `Escreva o roteiro completo de um vídeo sobre:
Título provisório: ${ideia.titulo}
Pergunta central: ${ideia.pergunta_central}
Resumo: ${ideia.resumo}

Duração: ${t.formato.duracao_minutos} minutos, cerca de ${palavras} palavras de narração no total.
Divida em cerca de ${cenas} cenas de ${t.formato.segundos_por_cena} segundos (cada cena = 1 imagem na tela).
Estrutura, na ordem:
${lista(t.formato.estrutura)}
Termine a última cena com esta chamada, adaptada ao assunto: "${t.formato.chamada_final}"
${t.formato.introducao_com_capitulos ? `
Capítulos (obrigatório):
- Divida a história em 4 a 6 capítulos com títulos curtos (até 5 palavras), na ordem em que acontecem.
- Gancho (2 ou 3 cenas, antes da introdução, ~15 a 25 s): abra com o momento mais intrigante da história e termine com uma
  pergunta ou mistério que prenda o ouvinte. Não entregue o final. Uma frase solta seguida da lista de capítulos soa abrupta.
- Introdução (1 cena, logo depois do gancho): o narrador diz, com naturalidade: "Neste vídeo vamos contar a história de ...,
  com os seguintes capítulos: ..., ..., ... e .... Estão prontos?" Cite todos os capítulos pelo título exato, na ordem,
  separados por vírgula e "e" no último, SEM ler números ("um", "dois"): os números já aparecem na tela.
- Em cada cena, preencha "capitulo" com o título exato do capítulo; nas cenas do gancho e da introdução deixe "capitulo" vazio.
- A estrutura acima continua valendo dentro dos capítulos.` : ""}

Para cada cena:
- "narracao": o texto falado, pronto para a voz (números e datas por extenso quando ajudar a leitura).
- "ano": se a cena cita uma data, o ano em algarismos (vira a linha do tempo na tela); senão, vazio.
- "imagem": descrição visual concreta em inglês (lugar, época, objetos, luz), sem pessoas famosas reconhecíveis e sem texto na imagem.

Ritmo: frases curtas e cenas curtas, sempre avançando a história. Datas: só as essenciais, no máximo uma por cena;
no resto prefira referências relativas ("dez anos depois", "naquele inverno"). A linha do tempo na tela mostra o ano.

Use SOMENTE os fatos do material de pesquisa abaixo. Se o material não cobre algo, não invente: trate como lacuna ou teoria.
Pontos sem documentação, contraditórios ou em aberto: o narrador NÃO assume nada como fato. Apresente-os como perguntas
investigativas, conversando com o ouvinte ("E você, o que acha que aconteceu?", "Por que ninguém registrou isso?"),
ou diga claramente que o assunto ainda é uma dúvida. Use isso para criar suspense e deixar perguntas no ar,
sobretudo antes das viradas e no final, sem exagerar (no máximo uma pergunta a cada duas ou três cenas).
Em "fontes", liste apenas URLs que aparecem no material.

<material_de_pesquisa>
${material.texto || "(sem material: escreva só o que for amplamente documentado e deixe as fontes vazias)"}
</material_de_pesquisa>${pedidoRevisao}`;

  const custos: Custo[] = [];
  const r = await llm.gerar({ tarefa: "roteiro", sistema: sistemaCanal(t), prompt, schema: RoteiroSchema, maxTokens: 48000 });
  custos.push(r.custo);

  // Só valem fontes que estavam no material de pesquisa.
  const permitidas = new Set(material.fontes.map((f) => f.url));
  const roteiro: Roteiro = { ...r.dados, fontes: r.dados.fontes.filter((f) => permitidas.has(f.url)) };
  if (!roteiro.fontes.length) roteiro.fontes = material.fontes;
  if (t.qualidade.exigir_fontes && !roteiro.fontes.length) {
    throw new Error("Roteiro sem fontes: a pesquisa não achou material. Escolha outra pauta ou adicione termos de busca.");
  }

  let checagem: Checagem | null = null;
  if (t.qualidade.checagem_de_fatos && material.texto) {
    const c = await checarRoteiro(t, llm, roteiro, material);
    checagem = c.checagem;
    custos.push(c.custo);
  }
  return { roteiro, checagem, custos };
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

export async function gerarMetadados(t: Template, llm: Llm, roteiro: Roteiro, duracoes: number[]): Promise<{ metadados: Metadados; custo: Custo }> {
  const capitulos = capitulosComTempo(roteiro, duracoes);
  // O YouTube só mostra capítulos com pelo menos 3 marcas, a primeira em 0:00 e cada uma com 10 s ou mais.
  const capitulosValidos = capitulos.length >= 3 && capitulos.every((c, i) => i === 0 || c.inicio - capitulos[i - 1].inicio >= 10);
  const blocoCapitulos = capitulosValidos ? `Capítulos:\n${capitulos.map((c) => `${fmtTempo(c.inicio)} ${c.titulo}`).join("\n")}` : "";
  // Sem capítulos no roteiro: tempo de início de cada bloco (agrupa as cenas em ~6 capítulos).
  const inicios: number[] = [];
  duracoes.reduce((acc, d) => (inicios.push(acc), acc + d), 0);
  const passo = Math.max(1, Math.ceil(roteiro.cenas.length / 6));
  const marcas = roteiro.cenas
    .map((c, i) => ({ i, t: inicios[i] ?? 0, trecho: c.narracao.slice(0, 120) }))
    .filter((c) => c.i % passo === 0)
    .map((c) => `${fmtTempo(c.t)} ${c.trecho}`)
    .join("\n");

  const prompt = `Crie os metadados do vídeo para o YouTube.
Regra do título: ${t.seo.modelo_titulo}
Texto da capa (texto_capa): no máximo ${t.capa.texto_max_palavras} palavras, que COMPLETAM o título sem repeti-lo
(título "O que aconteceu com Percy Fawcett?" → capa "A expedição que sumiu"); a última palavra é a da curiosidade. Estilo visual da capa: ${t.capa.estilo.trim()}

${blocoCapitulos ? "Na descrição: 2 parágrafos curtos que despertam curiosidade sem mentir. NÃO escreva capítulos (eles são acrescentados depois)." : `Na descrição: 2 parágrafos curtos que despertam curiosidade sem mentir, depois os capítulos.
Use estes tempos de início (o primeiro precisa ser 0:00) e escreva um nome curto para cada capítulo:
${marcas}`}

Tags: 8 a 15, específicas do caso.

Roteiro:
${roteiro.cenas.map((c) => c.narracao).join(" ")}`;
  const { dados, custo } = await llm.gerar({ tarefa: "rapido", sistema: sistemaCanal(t), prompt, schema: MetadadosSchema, maxTokens: 16000 });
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

const PlaylistSchema = z.object({ indice: z.number().int().describe("Número da playlist que mais combina, ou -1 se nenhuma") });

/** Escolhe a playlist do canal que combina com o vídeo (Haiku). */
export async function escolherPlaylist(t: Template, llm: Llm, titulo: string, resumo: string, playlists: string[]) {
  if (!playlists.length) return { indice: -1, custo: null };
  const prompt = `Vídeo: ${titulo}\n${resumo}\n\nEm qual destas playlists do canal ele se encaixa melhor?\n${playlists.map((p, i) => `[${i}] ${p}`).join("\n")}\nSe nenhuma combinar, devolva -1.`;
  const { dados, custo } = await llm.gerar({ tarefa: "rapido", sistema: sistemaCanal(t), prompt, schema: PlaylistSchema, maxTokens: 2000 });
  return { indice: dados.indice >= 0 && dados.indice < playlists.length ? dados.indice : -1, custo };
}
