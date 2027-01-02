import { caberDescricao, comCreditos } from "./descricao";
import { aplicarFalas, type Desenhos } from "./desenhos";
import { aplicarCuradoria, aplicarOriginais, type Curadoria, type Originais } from "./curadoria";
import { createHash } from "node:crypto";
import fs from "node:fs/promises";
import path from "node:path";
import type { Provedores } from "../provedores";
import { animacaoSobMedida, distribuirAcervo, emocoesDasCenas, gerarMetadados, juizDeImagens, sugerirBuscas } from "./etapas";
import { baixarItemAcervo, palavrasDoAssunto, pesquisarAcervoDoTema, type ItemAcervo } from "../provedores/acervo-tema";
import { revisarDesenho } from "./ortografia";
import { coresDaAnimacao, dadosDoMapa, renderizarAnimacao } from "./animacoes";
import { ACERVOS_VERSAO } from "../provedores/imagem";
import { FALA_ALTA, volumeDaFala } from "../provedores/voz";
import type { Emocao } from "./climas";
import { juntarCurtos, comporTrilha, escolherClima } from "./trilha";
import { FPS, clipeDaCena, filtroAcabamento, comAbertura, comPausaNoInicio, concatenar, duracao, escreverLegendas, extrairQuadro, faixaDeVinhetas, juntarAudios, montarCapa, montarFinal, trilhaSintetica, vinhetaSintetica, clipeDeVideo, type Letreiro, type LinhaDoTempo, type Ficha } from "./render";
import { dimensoes, type Template } from "./template";
import type { Custo, Metadados, Roteiro } from "./tipos";

/** Guarda um quadro do desenho para cada cena que ele cobre: os Shorts com imagens usam esses quadros (ver `imagemDoShort`). */
async function quadrosDoDesenho(arquivo: string, duracoes: number[], primeira: number, pasta: string) {
  let antes = 0;
  for (const [j, d] of duracoes.entries()) {
    const destino = path.join(pasta, `cena-${String(primeira + j).padStart(3, "0")}.quadro.jpg`);
    await extrairQuadro(arquivo, antes + Math.max(d * 0.75, d - 1), destino); // perto do fim: o texto que se escreve na tela já está inteiro
    antes += d;
  }
}

export type ResultadoProducao = {
  video: string;
  capa: string;
  /** Variações da miniatura para o teste A/B (a primeira é a capa principal). */
  capas: string[];
  /** Animações desenhadas sob medida pelo Opus (índice da cena → HTML), para guardar no vídeo. */
  animacoesSobMedida?: Record<number, { html: string; ideia: string; chave: string }>;
  /** Origem das imagens: cenas reais por acervo e cenas desenhadas pela IA. */
  fontes?: { reais: number; ia: number; commons: number; openverse: number; creditos: number; lista: string[] };
  metadados: Metadados;
  /** Emoção de cada cena usada na trilha; `texto` identifica a narração a que pertence. */
  emocoes?: { texto: string; lista: Emocao[] };
  duracaoTotal: number;
  custos: Custo[];
  /** Cenas cujo clipe foi montado agora (as outras foram reaproveitadas). */
  refeitas: number[];
  /** O final.mp4 que já estava na pasta continua valendo: nada mudou no vídeo longo. */
  finalIgual: boolean;
};

/** Muda quando a montagem das cenas muda de um jeito que obriga a refazer os clipes guardados. */
const VERSAO_MONTAGEM = 1;
const resumo = (x: string | Buffer) => createHash("sha1").update(x).digest("hex");

/** Roda `fn` em todos os itens com no máximo `limite` ao mesmo tempo (as APIs limitam chamadas simultâneas). */
export async function emParalelo<T, R>(itens: T[], limite: number, fn: (item: T, i: number) => Promise<R>): Promise<R[]> {
  const resultados: R[] = new Array(itens.length);
  let proximo = 0;
  async function trabalhador() {
    while (proximo < itens.length) {
      const i = proximo++;
      resultados[i] = await fn(itens[i], i);
    }
  }
  await Promise.all(Array.from({ length: Math.min(limite, itens.length) }, trabalhador));
  return resultados;
}

/**
 * Etapas 3 a 6 do pipeline: narração, imagens, montagem, capa e SEO.
 * Tudo fica em `pasta`; se uma API falhar no meio, rodar de novo reaproveita o que já foi gerado.
 */
export async function produzirVideo(
  t: Template,
  roteiro: Roteiro,
  p: Provedores,
  pasta: string,
  progresso: (msg: string, pct?: number) => void = () => {},
  /** htmls: animações sob medida já aprovadas (guardadas no vídeo); com elas, não pede novas ao Opus. */
  opcoes: { htmls?: Record<number, { html: string; ideia: string; chave?: string }>; /** "repor": só redesenha as guardadas que mudaram (correção pontual não ganha animação nova). */ pedirNovas?: boolean | "repor"; emocoes?: { texto: string; lista: Emocao[] }; curadoria?: Curadoria; /** Remontagem de um vídeo aprovado: a imagem que cada cena tinha. */ originais?: Originais; desenhos?: Desenhos; /** Título, abertura da descrição, tags e capa que o vídeo já tem. */ metadados?: Metadados } = {},
): Promise<ResultadoProducao> {
  await fs.mkdir(pasta, { recursive: true });
  const { largura, altura } = dimensoes(t);
  const custos: Custo[] = [];
  const existe = (f: string) => fs.stat(f).then((s) => s.size > 0, () => false);

  // Faixas de % por etapa: imagens 0-25, narração 25-55, montagem 55-80, final 80-92, capa/SEO 92-95 (o envio vai até 100).
  const n = roteiro.cenas.length;
  const faixa = (de: number, ate: number, nome: string) => {
    let feitos = 0;
    progresso(`${nome} (0 de ${n})`, de);
    return () => progresso(`${nome} (${++feitos} de ${n})`, de + ((ate - de) * feitos) / n);
  };
  // Imagens primeiro: se a cota grátis da Cloudflare acabar, paramos antes de pagar a narração.
  // Imagens reais da história primeiro (acervo de domínio público); a IA desenha só o que não for achado.
  let buscas: string[] = roteiro.cenas.map(() => "");
  const arquivoBuscas = path.join(pasta, "buscas.json");
  if (p.acervo) {
    if (await existe(arquivoBuscas)) buscas = JSON.parse(await fs.readFile(arquivoBuscas, "utf8"));
    else if (roteiro.cenas.some((c) => c.busca !== undefined)) {
      // O diretor de arte do comitê já recomendou as buscas de cada cena.
      buscas = roteiro.cenas.map((c) => (c.busca ?? "").trim());
      await fs.writeFile(arquivoBuscas, JSON.stringify(buscas));
    } else {
      progresso("Procurando imagens reais da história", 0);
      const b = await sugerirBuscas(t, p.llm, roteiro);
      buscas = b.buscas;
      custos.push(b.custo);
      await fs.writeFile(arquivoBuscas, JSON.stringify(buscas));
    }
  }
  // Pesquisa de imagens do tema inteiro (artigos da Wikipédia usados, categorias do Commons e buscas), e um
  // pesquisador (Sonnet) decide qual imagem real mostra o que cada cena narra. Feita uma vez por vídeo.
  let tema: { atribuicoes: number[]; itens: ItemAcervo[] } = { atribuicoes: [], itens: [] };
  const arquivoTema = path.join(pasta, "acervo-tema.json");
  if (p.acervo) {
    if (await existe(arquivoTema)) tema = JSON.parse(await fs.readFile(arquivoTema, "utf8"));
    else {
      progresso("Pesquisando imagens reais do tema (Wikipédia, categorias e buscas no Commons)", 0);
      try {
        const freq = new Map<string, number>();
        for (const b of buscas.filter(Boolean)) freq.set(b, (freq.get(b) ?? 0) + 1);
        const termos = [...freq.entries()].sort((a, b) => b[1] - a[1]).map(([b]) => b);
        const r = await pesquisarAcervoDoTema(roteiro.fontes.map((f) => f.url), termos, 300, palavrasDoAssunto([roteiro.titulo, ...termos]));
        const d = await distribuirAcervo(t, p.llm, roteiro, r.itens);
        if (d.custo) custos.push(d.custo);
        tema = { atribuicoes: d.atribuicoes, itens: r.itens };
        await fs.writeFile(arquivoTema, JSON.stringify({ ...tema, categorias: r.categorias, origem: r.origem }));
      } catch (e) {
        console.warn("pesquisa de imagens do tema falhou:", e instanceof Error ? e.message.slice(0, 200) : e);
      }
    }
  }
  // Imagens de acervo que não passaram pelo juiz de relevância (versões antigas) são refeitas.
  for (let i = 0; i < n; i++) {
    const g = path.join(pasta, `cena-${String(i).padStart(3, "0")}.jpg`);
    if ((await existe(`${g}.acervo`)) && !(await existe(`${g}.juiz`))) {
      for (const x of [g, `${g}.acervo`, `${g}.credito`, path.join(pasta, `clipe-${String(i).padStart(3, "0")}.mp4`)]) await fs.rm(x, { force: true });
    }
  }
  // Direção de arte nova (paleta/luz/textura do vídeo): as imagens de IA feitas antes dela são refeitas para seguir o mesmo estilo.
  const direcao = roteiro.direcao_arte;
  const arquivoDirecao = path.join(pasta, "direcao.json");
  if (direcao) {
    const atual = await fs.readFile(arquivoDirecao, "utf8").catch(() => "");
    if (atual !== JSON.stringify(direcao)) {
      for (let i = 0; i < n; i++) {
        const g = path.join(pasta, `cena-${String(i).padStart(3, "0")}.jpg`);
        if ((await existe(g)) && !(await existe(`${g}.acervo`))) {
          for (const x of [g, `${g}.juiz`, path.join(pasta, `animado-${String(i).padStart(3, "0")}.mp4`)]) await fs.rm(x, { force: true });
        }
      }
      for (const x of await fs.readdir(pasta).catch(() => [] as string[])) if (/^animacao-\d+\.mp4$/.test(x)) await fs.rm(path.join(pasta, x), { force: true });
      await fs.writeFile(arquivoDirecao, JSON.stringify(direcao));
    }
  }
  const descricaoIA = (d: string) => (direcao ? (t.visual.modelo.includes("/flux-2-") ? `${d.trim().replace(/\.$/, "")}. ${direcao.estilo_ingles.trim()}` : `${direcao.estilo_ingles.trim()}. Scene: ${d}`) : d);
  const juiz = juizDeImagens(t, p.llm, roteiro.titulo, (c) => custos.push(c));
  const passoImg = faixa(0, 25, "Imagens");
  const imagemVizinha = async (i: number) => {
    for (let d = 1; d < n; d++)
      for (const j of [i - d, i + d]) {
        const g = path.join(pasta, `cena-${String(j).padStart(3, "0")}.jpg`);
        if (j >= 0 && j < n && (await existe(g))) return g;
      }
    return null;
  };
  // Imagens reais escolhidas a dedo para este vídeo valem mais que qualquer outra.
  if (opcoes.curadoria) {
    progresso("Imagens reais escolhidas para o vídeo", 0);
    console.log(`  imagens curadas: ${await aplicarCuradoria(opcoes.curadoria, pasta, n)} cenas`);
  }
  if (opcoes.originais) console.log(`  imagens originais trazidas de volta: ${await aplicarOriginais(opcoes.originais, pasta, n)}`);
  const imagens = await emParalelo(roteiro.cenas, 3, async (cena, i) => {
    const f = path.join(pasta, `cena-${String(i).padStart(3, "0")}.jpg`);
    // Imagem real escolhida pela pesquisa do tema: entra no lugar da imagem de IA (ou de uma cena ainda vazia).
    const escolhida = tema.itens[tema.atribuicoes[i] ?? -1];
    if (escolhida && (!(await existe(f)) || !(await existe(`${f}.acervo`)))) {
      try {
        await baixarItemAcervo(escolhida, `${f}.novo.jpg`);
        await fs.rename(`${f}.novo.jpg`, f);
        for (const x of [".acervo", ".juiz", ".credito"]) await fs.rename(`${f}.novo.jpg${x}`, `${f}${x}`).catch(() => fs.rm(`${f}${x}`, { force: true }));
        await fs.rm(path.join(pasta, `animado-${String(i).padStart(3, "0")}.mp4`), { force: true });
      } catch (e) {
        console.warn(`cena ${i + 1}: imagem do acervo do tema falhou (${e instanceof Error ? e.message : e})`);
      }
    }
    // Cena que ficou com imagem de IA porque os acervos de antes não acharam nada: tenta os acervos novos.
    if (p.acervo && buscas[i] && (await existe(f)) && !(await existe(`${f}.acervo`)) && (await fs.readFile(`${f}.sem-acervo`, "utf8").catch(() => "")) !== ACERVOS_VERSAO) {
      const tmp = `${f}.novo.jpg`;
      try {
        custos.push(await p.acervo.gerar(buscas[i], tmp, { juiz: juiz(cena.narracao, buscas[i]) }));
        await fs.rename(tmp, f);
        for (const x of [".acervo", ".juiz", ".credito"]) await fs.rename(`${tmp}${x}`, `${f}${x}`).catch(() => fs.rm(`${f}${x}`, { force: true }));
        await fs.rm(path.join(pasta, `animado-${String(i).padStart(3, "0")}.mp4`), { force: true });
      } catch {
        await fs.writeFile(`${f}.sem-acervo`, ACERVOS_VERSAO);
      }
    }
    if (!(await existe(f))) {
      let feito = false;
      if (p.acervo && buscas[i]) {
        try {
          custos.push(await p.acervo.gerar(buscas[i], f, { juiz: juiz(cena.narracao, buscas[i]) }));
          feito = true;
        } catch {
          // nada nos acervos: a IA desenha (e a cena guarda quais acervos já foram tentados)
          await fs.writeFile(`${f}.sem-acervo`, ACERVOS_VERSAO);
        }
      }
      if (!feito) {
        try {
          custos.push(await p.imagem.gerar(descricaoIA(cena.imagem), f, { juiz: juiz(cena.narracao, cena.imagem) }));
        } catch (e) {
          // Sem IA e sem imagem relevante no acervo: repete a imagem real mais próxima (com outro enquadramento)
          // em vez de usar uma foto sem relação.
          const vizinha = await imagemVizinha(i);
          if (!vizinha) throw e;
          await fs.copyFile(vizinha, f);
        }
      }
    }
    passoImg();
    return f;
  });

  const { desenhos } = opcoes;
  if (desenhos) await aplicarFalas(desenhos, pasta);
  // Quadros de uma montagem anterior, em cenas que não têm mais desenho.
  const desenhada = new Set([...Array.from({ length: desenhos?.abertura?.cenas ?? 0 }, (_, i) => i), ...Object.entries(desenhos?.cenas ?? {}).flatMap(([c, d]) => Array.from({ length: d.cenas }, (_, j) => Number(c) - 1 + j))]);
  for (const f of await fs.readdir(pasta)) if (f.endsWith(".quadro.jpg") && !desenhada.has(Number(f.slice(5, 8)))) await fs.rm(path.join(pasta, f), { force: true });
  const passoVoz = faixa(25, 55, "Narração");
  const gravadasAgora: number[] = [];
  const audios = await emParalelo(roteiro.cenas, 3, async (cena, i) => {
    const f = path.join(pasta, `cena-${String(i).padStart(3, "0")}.mp3`);
    if (!(await existe(f))) {
      custos.push(await p.voz.sintetizar(cena.narracao, f));
      gravadasAgora.push(i);
    }
    passoVoz();
    return f;
  });
  // Uma fala inteira pode sair mais alta e mais grave que as outras: compara com as vizinhas e grava de novo a que destoa.
  if (gravadasAgora.length) {
    const volumes = await Promise.all(audios.map(volumeDaFala));
    const normal = [...volumes].sort((a, b) => a - b)[Math.floor(volumes.length / 2)];
    for (const i of gravadasAgora) {
      for (let n = 0; n < 2 && normal && volumes[i] > FALA_ALTA * normal; n++) {
        const outra = `${audios[i]}.nova.mp3`;
        custos.push(await p.voz.sintetizar(roteiro.cenas[i].narracao, outra));
        const v = await volumeDaFala(outra);
        console.warn(`cena ${i + 1}: fala destoa das outras (${(volumes[i] / normal).toFixed(2)}), gravada de novo: ${(v / normal).toFixed(2)}`);
        if (v < volumes[i]) {
          volumes[i] = v;
          for (const x of ["", ".tempos.json"]) await fs.copyFile(`${outra}${x}`, `${audios[i]}${x}`).catch(() => undefined);
        }
        for (const x of ["", ".tempos.json"]) await fs.rm(`${outra}${x}`, { force: true });
      }
    }
  }
  // Capítulos: respiro antes de cada um (para a vinheta e o título na tela) e lista na introdução.
  const inicioCap = roteiro.cenas
    .map((c, i) => ({ i, titulo: (c.capitulo ?? "").trim() }))
    .filter((c, k, arr) => c.titulo && (c.i === 0 || (roteiro.cenas[c.i - 1].capitulo ?? "").trim() !== c.titulo) && arr.findIndex((x) => x.i === c.i) === k);
  const comCapitulos = t.formato.introducao_com_capitulos && inicioCap.length >= 2;
  // Abertura desenhada: já traz o começo do capítulo 1, então saem a lista de capítulos, a pausa e o cartão dele.
  const aberturaPronta = desenhos?.abertura;
  const comCartao = aberturaPronta ? inicioCap.filter((c) => c.i >= aberturaPronta.cenas) : inicioCap;
  const PAUSA = 2.8;
  const pausas = roteiro.cenas.map(() => 0);
  if (comCapitulos) {
    for (const c of comCartao) {
      const comPausa = path.join(pasta, `cena-${String(c.i).padStart(3, "0")}-pausa.wav`);
      if (!(await existe(comPausa))) await comPausaNoInicio(audios[c.i], PAUSA, comPausa);
      audios[c.i] = comPausa;
      pausas[c.i] = PAUSA;
    }
  }
  // Abertura: alguns segundos só com música e vinheta, o narrador fala o título e então começa a história.
  let abertura = 0;
  if (t.formato.abertura_com_titulo && !aberturaPronta && roteiro.cenas.length) {
    const falaTitulo = path.join(pasta, "titulo.mp3");
    if (!(await existe(falaTitulo))) custos.push(await p.voz.sintetizar(`${roteiro.titulo.replace(/[?!.…]+$/, "")}.`, falaTitulo));
    const RESPIRO = 1;
    const comTitulo = path.join(pasta, "cena-000-abertura.wav");
    await comAbertura(falaTitulo, audios[0], t.formato.abertura_segundos, RESPIRO, comTitulo);
    abertura = t.formato.abertura_segundos + (await duracao(falaTitulo)) + RESPIRO;
    audios[0] = comTitulo;
    pausas[0] += abertura;
  }
  // Múltiplos exatos de um quadro: cada cena guarda o seu clipe pronto e o som continua casado com a imagem.
  const duracoes = (await Promise.all(audios.map(duracao))).map((d) => Math.ceil(d * FPS - 0.01) / FPS);
  // A introdução é uma frase curta: a cena dura pelo menos o tempo de ler a lista de capítulos na tela.
  if (comCapitulos && !aberturaPronta && !roteiro.sem_lista && inicioCap[0].i > 0) {
    const k = inicioCap[0].i - 1;
    duracoes[k] = Math.max(duracoes[k], Math.ceil((1 + 1.1 * inicioCap.length) * FPS) / FPS + (k === 0 ? abertura : 0));
  }
  const letreiros = new Map<number, Letreiro>();
  if (comCapitulos) {
    inicioCap.forEach((c, n) => comCartao.includes(c) && letreiros.set(c.i, { topo: `CAPÍTULO ${n + 1}`, titulo: c.titulo }));
    const ultimaIntro = inicioCap[0].i - 1;
    if (ultimaIntro >= 0 && !aberturaPronta && !roteiro.sem_lista) {
      letreiros.set(ultimaIntro, { topo: "NESTE VÍDEO", titulo: inicioCap.map((c, n) => `${n + 1}. ${c.titulo}`).join("\n"), pequeno: true, ate: duracoes[ultimaIntro] });
    }
  }

  // Título do vídeo na tela durante a abertura (se a 1ª cena já não tiver letreiro de capítulo ou da lista).
  if (abertura > 0 && !letreiros.has(0)) letreiros.set(0, { titulo: roteiro.titulo, ate: abertura });

  // Linha do tempo: aparece nas cenas que citam um ano (precisa de pelo menos 2 anos diferentes no vídeo).
  const anoDe = (c: (typeof roteiro.cenas)[number]) => {
    const m = (c.ano ?? "").match(/\d{3,4}/);
    return m ? Number(m[0]) : null;
  };
  const anosDoVideo = roteiro.cenas.map(anoDe).filter((a): a is number => a !== null);
  const linhas = new Map<number, LinhaDoTempo>();
  if (new Set(anosDoVideo).size >= 2) {
    roteiro.cenas.forEach((c, i) => {
      const a = anoDe(c);
      if (a !== null && (i === 0 || anoDe(roteiro.cenas[i - 1]) !== a)) linhas.set(i, { anos: anosDoVideo, atual: a });
    });
  }

  // Clipes animados (Higgsfield) no gancho e no clímax; se algum falhar, a cena fica com a imagem parada.
  const animados = new Map<number, string>();
  if (p.animador) {
    const n = roteiro.cenas.length;
    const q = Math.min(t.visual.clipes.quantidade, n);
    const alvos = [0, Math.round(n * 0.75), Math.round(n * 0.4), n - 2, Math.round(n * 0.2), Math.round(n * 0.6)]
      .map((i) => Math.min(Math.max(i, 0), n - 1))
      .map((i) => (roteiro.cenas[i]?.animacao && t.visual.animacoes ? Math.min(i + 1, n - 1) : i)) // cena com animação não gasta clipe
      .filter((i, k, arr) => arr.indexOf(i) === k && !(roteiro.cenas[i]?.animacao && t.visual.animacoes))
      .slice(0, q);
    progresso(`Clipes animados (0 de ${alvos.length})`, 55);
    let feitos = 0;
    await emParalelo(alvos, 2, async (i) => {
      const f = path.join(pasta, `animado-${String(i).padStart(3, "0")}.mp4`);
      try {
        if (!(await existe(f))) custos.push(await p.animador!.animar(imagens[i], roteiro.cenas[i].imagem, f));
        animados.set(i, f);
      } catch (e) {
        console.warn(`clipe animado da cena ${i + 1} falhou:`, e instanceof Error ? e.message.slice(0, 200) : e);
      }
      progresso(`Clipes animados (${++feitos} de ${alvos.length})`, 55);
    });
  }

  // Animações por código (mapa, linha do tempo, documento) nas cenas escolhidas pelo diretor de arte. Cada uma pode cobrir
  // várias cenas seguidas: vira um clipe só, com a duração somada, e as cenas cobertas não ganham clipe próprio.
  // Fichas (nome ou número surgindo) entram sobre a imagem da cena. Se o navegador falhar, a cena fica com a imagem.
  const fichas = new Map<number, Ficha>();
  const cobertas = new Set<number>();
  const longas: { i: number; k: number; segundos: number }[] = [];
  if (t.visual.animacoes) {
    roteiro.cenas.forEach((c, i) => {
      if (aberturaPronta && i < aberturaPronta.cenas) {
        if (i === 0) longas.push({ i, k: aberturaPronta.cenas, segundos: duracoes.slice(0, aberturaPronta.cenas).reduce((x, y) => x + y, 0) });
        else cobertas.add(i);
        return;
      }
      const pronto = desenhos?.cenas[String(i + 1)];
      if (pronto) {
        longas.push({ i, k: pronto.cenas, segundos: duracoes.slice(i, i + pronto.cenas).reduce((x, y) => x + y, 0) });
        for (let j = i + 1; j < i + pronto.cenas; j++) cobertas.add(j);
        return;
      }
      const a = c.animacao;
      if (!a || cobertas.has(i)) return;
      if (a.tipo === "ficha") return void fichas.set(i, { titulo: a.titulo, linha: a.destaque });
      let k = 1;
      while (k < Math.min(3, a.cenas_seguidas ?? 1) && i + k < n && !letreiros.has(i + k) && !roteiro.cenas[i + k].animacao && !desenhos?.cenas[String(i + k + 1)]) k++;
      longas.push({ i, k, segundos: duracoes.slice(i, i + k).reduce((x, y) => x + y, 0) });
      for (let j = i + 1; j < i + k; j++) cobertas.add(j);
    });
  }
  /** `marca`: conteúdo do vídeo da animação (entra na assinatura da cena). `desenhar`: refaz o vídeo, se a limpeza da pasta o tirou. */
  const animacoes = new Map<number, { arquivo: string; segundos: number; marca: string; desenhar: () => Promise<void> }>();
  // As principais (mais longas) o Opus desenha sob medida. O HTML fica guardado no vídeo (metadados), para que uma
  // remontagem use exatamente a mesma animação aprovada, sem pedir outra.
  // Só vale a guardada se a animação planejada na cena for a mesma (roteiro reescrito = animações novas).
  const chaveDe = (i: number) => JSON.stringify(roteiro.cenas[i]?.animacao ?? null);
  const sobMedida = new Map<number, { html: string; ideia: string; chave: string }>(
    Object.entries(opcoes.htmls ?? {}).map(([k, x]) => [Number(k), { ...x, chave: x.chave ?? "" }] as const).filter(([i, x]) => mesmoDesenho(x.chave, chaveDe(i))),
  );
  // Desenhos com imagens reais guardados no repositório: entram no lugar dos outros e não vão para o banco.
  const doRepositorio = new Map<number, string>();
  if (desenhos) {
    if (aberturaPronta) doRepositorio.set(0, aberturaPronta.html);
    for (const [cena, { html }] of Object.entries(desenhos.cenas)) doRepositorio.set(Number(cena) - 1, html);
    for (const [i, html] of doRepositorio) sobMedida.set(i, { html: await fs.readFile(path.join(desenhos.pasta, html), "utf8"), ideia: "desenho com imagens reais", chave: chaveDe(i) });
  }
  if (opcoes.pedirNovas !== false && t.visual.animacoes_sob_medida > 0) {
    // Gancho e último capítulo primeiro (a ilustração só existe se o Opus desenhar), depois as mais longas.
    const fimCap = comCapitulos ? inicioCap[inicioCap.length - 1].i : n;
    const reservada = (i: number) => Number(roteiro.cenas[i].animacao?.tipo === "ilustracao" || i >= fimCap || (comCapitulos && i < inicioCap[0].i));
    const escolhidas = [...longas].sort((a, b) => reservada(b.i) - reservada(a.i) || b.segundos - a.segundos).slice(0, opcoes.pedirNovas === "repor" ? longas.length : t.visual.animacoes_sob_medida)
      .filter(({ i }) => !sobMedida.has(i) && (opcoes.pedirNovas !== "repor" || !!opcoes.htmls?.[i]));
    let feitas = 0;
    for (const { i, k, segundos } of escolhidas) {
      progresso(`Animações sob medida (${++feitas} de ${escolhidas.length})`, 55);
      try {
        const narracao = roteiro.cenas.slice(i, i + k).map((c) => c.narracao).join(" ");
        const { dados, custo } = await animacaoSobMedida(t, p.llm, roteiro.cenas[i].animacao!, narracao, segundos, coresDaAnimacao(direcao), roteiro.cenas[i].animacao!.tipo === "mapa");
        const revisado = await revisarDesenho(p.llm, dados.html);
        custos.push(custo, ...revisado.custos);
        sobMedida.set(i, { html: revisado.html, ideia: dados.ideia, chave: chaveDe(i) });
      } catch (e) {
        console.warn(`animação sob medida da cena ${i + 1} falhou (fica o modelo pronto):`, e instanceof Error ? e.message.slice(0, 200) : e);
      }
    }
  }
  if (longas.length) {
    let feitas = 0;
    progresso(`Animações (0 de ${longas.length})`, 55);
    for (const { i, k, segundos } of longas) {
      const f = path.join(pasta, `animacao-${String(i).padStart(3, "0")}.mp4`);
      // Refaz quando a animação ou a duração mudou (o arquivo .json guarda o que foi renderizado).
      const propria = sobMedida.get(i);
      const assinatura = JSON.stringify({ a: roteiro.cenas[i].animacao, segundos: segundos.toFixed(3), direcao, html: doRepositorio.has(i) ? resumo(propria!.html) : (propria?.html.length ?? 0) });
      try {
        if (!propria && roteiro.cenas[i].animacao?.tipo === "ilustracao") throw new Error("sem o desenho do Opus: fica a imagem da cena");
        const desenhar = async () => {
          let html: string | undefined;
          if (propria) {
            html = propria.html;
            if (!doRepositorio.has(i) && roteiro.cenas[i].animacao!.tipo === "mapa") { const mundo = await dadosDoMapa(); html = html.replace(/<head[^>]*>/i, (m) => `${m}<script>window.MUNDO=${mundo};</script>`); }
          }
          try {
            await renderizarAnimacao(roteiro.cenas[i].animacao!, segundos, f, largura, altura, direcao, html, doRepositorio.has(i) ? desenhos!.pasta : undefined);
          } catch (e) {
            if (doRepositorio.has(i)) throw e;
            if (!html || roteiro.cenas[i].animacao?.tipo === "ilustracao") throw e;
            console.warn(`animação sob medida da cena ${i + 1} não renderizou; usando o modelo pronto`);
            sobMedida.delete(i);
            await renderizarAnimacao(roteiro.cenas[i].animacao!, segundos, f, largura, altura, direcao);
          }
        };
        const mesma = (await fs.readFile(`${f}.json`, "utf8").catch(() => "")) === assinatura;
        // O vídeo da animação pesa muito: a limpeza da pasta pode tirá-lo e deixar só a marca. A cena montada continua valendo.
        let marca = mesma ? await fs.readFile(`${f}.marca`, "utf8").catch(() => "") : "";
        if (!mesma || !(await existe(f) || marca)) {
          await fs.rm(`${f}.marca`, { force: true });
          await desenhar();
          await fs.writeFile(`${f}.json`, assinatura);
          marca = "";
        }
        if (!marca) await fs.writeFile(`${f}.marca`, (marca = resumo(await fs.readFile(f))));
        animacoes.set(i, { arquivo: f, segundos, marca, desenhar });
        if (doRepositorio.has(i) && (await existe(f))) await quadrosDoDesenho(f, duracoes.slice(i, i + k), i, pasta);
        for (let j = i; j < i + k; j++) animados.delete(j);
      } catch (e) {
        console.warn(`animação da cena ${i + 1} falhou:`, e instanceof Error ? e.message.slice(0, 200) : e);
        for (let j = i + 1; j < i + k; j++) cobertas.delete(j);
      }
      progresso(`Animações (${++feitas} de ${longas.length})`, 55);
    }
  }
  const acabamento = t.visual.acabamento ? filtroAcabamento(direcao?.tom) : undefined;

  let blocos: { texto: string; inicio: number; duracao: number; palavras?: { ini: number; fim: number }[] }[] = [];
  if (t.visual.legendas) {
    // Vídeos feitos antes dos tempos por palavra: descobre os tempos no áudio já gravado (sem gravar de novo).
    if (p.voz.alinhar) {
      await emParalelo(roteiro.cenas, 3, async (c, i) => {
        const mp3 = path.join(pasta, `cena-${String(i).padStart(3, "0")}.mp3`);
        if ((await existe(mp3)) && !(await existe(`${mp3}.tempos.json`))) {
          try {
            custos.push(await p.voz.alinhar!(mp3, c.narracao));
          } catch (e) {
            console.warn(`alinhamento da cena ${i + 1} falhou:`, e instanceof Error ? e.message.slice(0, 120) : e);
          }
        }
      });
    }
    const tempos = await Promise.all(
      roteiro.cenas.map((_, i) => fs.readFile(path.join(pasta, `cena-${String(i).padStart(3, "0")}.mp3.tempos.json`), "utf8").then((x) => JSON.parse(x) as { ini: number; fim: number }[], () => undefined)),
    );
    blocos = roteiro.cenas.map((c, i) => ({ texto: c.narracao, inicio: pausas[i], duracao: duracoes[i] - pausas[i], palavras: tempos[i] }));
  }

  // Cada clipe já sai pronto (imagem, textos e legenda) e fica guardado com a assinatura de tudo o que entrou nele.
  // Numa correção, só as cenas com assinatura diferente são montadas de novo; as outras entram como estão.
  const finalSeg = Math.round(t.visual.final_segundos * FPS) / FPS;
  const passoClipe = faixa(56, 80, "Montagem das cenas");
  const refeitas: number[] = [];
  const chaves: string[] = [];
  const clipesTodos = await emParalelo(imagens, 2, async (img, i) => {
    if (cobertas.has(i)) return passoClipe(), null;
    const nome = `clipe-${String(i).padStart(3, "0")}`;
    const f = path.join(pasta, `${nome}.mp4`);
    const animado = animados.get(i);
    const animacao = animacoes.get(i);
    const final = i + (animacao ? longas.find((x) => x.i === i)!.k : 1) >= n ? finalSeg : 0;
    const segundos = (animacao ? animacao.segundos : duracoes[i]) + final;
    let legenda: string | undefined;
    let textoLegenda = "";
    if (blocos.length) {
      // A animação pode cobrir várias cenas: as legendas delas entram em sequência.
      let antes = 0;
      const daqui = blocos.slice(i, i + (animacao ? longas.find((x) => x.i === i)!.k : 1)).map((b, j) => {
        const x = { ...b, inicio: antes + b.inicio };
        antes += duracoes[i + j];
        return x;
      });
      legenda = path.join(pasta, `${nome}.ass`);
      if (aberturaPronta && i === 0) await fs.copyFile(path.join(desenhos!.pasta, aberturaPronta.legenda), legenda);
      else await escreverLegendas(daqui, legenda, largura, altura);
      textoLegenda = await fs.readFile(legenda, "utf8");
    }
    const tem = (x: string) => fs.stat(x).then(() => true, () => false);
    const parada = await tem(`${img}.parada`);
    const origem = animado ?? img;
    const chave = resumo(
      JSON.stringify({
        v: VERSAO_MONTAGEM, tipo: animacao ? "animacao" : animado ? "animado" : "imagem", origem: animacao?.marca ?? resumo(await fs.readFile(origem)), acervo: await tem(`${img}.acervo`), ...((await tem(`${img}.recriacao`)) && !(await tem(`${img}.acervo`)) ? { recriacao: true } : {}), segundos: segundos.toFixed(4),
        largura, altura, i: i % 4, movimento: parada ? "nenhum" : t.visual.movimento, letreiro: letreiros.get(i), linha: linhas.get(i), ficha: fichas.get(i), acabamento, legenda: textoLegenda,
        ...(final ? { final, some: 2 } : {}), ...(fichas.has(i) ? { fichaAlta: true } : {}),
      }),
    );
    chaves[i] = chave;
    if (!(await existe(f)) || (await fs.readFile(`${f}.chave`, "utf8").catch(() => "")) !== chave) {
      await fs.rm(`${f}.chave`, { force: true });
      if (animacao && !(await existe(animacao.arquivo))) await animacao.desenhar();
      if (animacao) await clipeDeVideo(animacao.arquivo, segundos, f, largura, altura, letreiros.get(i), undefined, undefined, undefined, legenda, final);
      else if (animado) await clipeDeVideo(animado, segundos, f, largura, altura, letreiros.get(i), linhas.get(i), acabamento, fichas.get(i), legenda, final);
      else await clipeDaCena(img, segundos, f, largura, altura, i, parada ? "nenhum" : t.visual.movimento, letreiros.get(i), linhas.get(i), acabamento, fichas.get(i), legenda, final);
      // A assinatura só é gravada depois do clipe inteiro: rodada interrompida no meio não deixa clipe quebrado valendo.
      await fs.writeFile(`${f}.chave`, chave);
      refeitas.push(i);
    }
    passoClipe();
    return f;
  });
  const clipes = clipesTodos.filter((x): x is string => !!x);
  console.log(`  cenas montadas agora: ${refeitas.length} de ${clipes.length}`);

  const videoMudo = path.join(pasta, "video-mudo.mp4");
  const narracao = path.join(pasta, "narracao.wav");
  progresso("Vídeo final (música e legendas)", 80);
  const video = path.join(pasta, "final.mp4");
  const fala = duracoes.reduce((a, b) => a + b, 0);
  const total = fala + finalSeg;
  const comecos: number[] = [];
  duracoes.reduce((acc, d) => (comecos.push(acc), acc + d), 0);
  // Emoção de cada cena: a guardada no vídeo vale enquanto a narração for a mesma, para uma remontagem ter a mesma música.
  const textoDasCenas = resumo(JSON.stringify(roteiro.cenas.map((c) => c.narracao))).slice(0, 12);
  let emocoes = opcoes.emocoes?.texto === textoDasCenas ? opcoes.emocoes : undefined;
  if (!emocoes && t.visual.trilha !== "antiga") {
    try {
      const e = await emocoesDasCenas(t, p.llm, roteiro);
      custos.push(e.custo);
      emocoes = { texto: textoDasCenas, lista: e.emocoes };
    } catch (e) {
      console.warn("emoções das cenas falharam (trilha calma):", e instanceof Error ? e.message.slice(0, 160) : e);
    }
  }
  const inicioDeCapitulo = new Set(comCapitulos ? inicioCap.map((c) => c.i) : []);
  const trechos = juntarCurtos(roteiro.cenas.flatMap((_, i) => (i === 0 || inicioDeCapitulo.has(i) || emocoes?.lista[i] !== emocoes?.lista[i - 1] ? [{ ini: Number(comecos[i].toFixed(2)), emocao: emocoes?.lista[i] ?? ("calmo" as Emocao) }] : [])), fala);
  const musica = await escolherMusica(t, roteiro.titulo, pasta, fala, finalSeg, trechos);
  if (emocoes) console.log(`  música por cena: ${trechos.map((x) => `${Math.floor(x.ini / 60)}:${String(Math.floor(x.ini % 60)).padStart(2, "0")} ${x.emocao}`).join(", ")}`);
  if (musica) progresso(`Vídeo final (trilha: ${path.basename(musica)})`, 81);
  let efeitos: string | undefined;
  if (comCapitulos) {
    let vinheta = t.visual.vinheta_capitulo ? path.resolve(t.visual.vinheta_capitulo) : "";
    if (!vinheta || !(await existe(vinheta))) {
      vinheta = path.join(pasta, "vinheta.wav");
      if (!(await existe(vinheta))) await vinhetaSintetica(vinheta);
    }
    const inicios: number[] = [];
    duracoes.reduce((acc, d) => (inicios.push(acc), acc + d), 0);
    efeitos = path.join(pasta, "vinhetas.wav");
    await faixaDeVinhetas(vinheta, [...(abertura > 0 ? [0.3] : []), ...comCartao.map((c) => inicios[c.i] + (c.i === 0 ? abertura : 0))], total, efeitos);
  }
  // Clipes, narração e trilha iguais aos do final.mp4 guardado: ele continua valendo.
  const somDasCenas = await Promise.all(audios.map(async (a) => resumo(await fs.readFile(a))));
  const chaveFinal = resumo(JSON.stringify({ v: VERSAO_MONTAGEM, clipes: chaves.filter(Boolean), somDasCenas, musica: musica && path.basename(musica), volume: t.visual.volume_musica, total: total.toFixed(4), capitulos: inicioCap.map((c) => c.i), abertura, ...(aberturaPronta?.silencio ? { silencio: aberturaPronta.silencio } : {}) }));
  const finalIgual = (await existe(video)) && (await fs.readFile(`${video}.chave`, "utf8").catch(() => "")) === chaveFinal;
  if (!finalIgual) {
    await fs.rm(`${video}.chave`, { force: true });
    await concatenar(clipes, videoMudo);
    await juntarAudios(audios, narracao, duracoes.map((d, i) => (i === n - 1 ? d + finalSeg : d)));
    await montarFinal({ video: videoMudo, narracao, destino: video, musica, volumeMusica: t.visual.volume_musica, duracao: total, efeitos, copiarVideo: true, final: finalSeg, silencio: aberturaPronta?.silencio });
    await fs.writeFile(`${video}.chave`, chaveFinal);
    for (const x of [videoMudo, narracao]) await fs.rm(x, { force: true });
  }

  progresso("Título, descrição e capa", 92);
  const m = await gerarMetadados(t, p.llm, roteiro, duracoes, opcoes.metadados, desenhos?.segredo);
  if (m.custo) custos.push(m.custo);
  // Créditos das imagens de acervo que pedem atribuição (CC BY/BY-SA); domínio público não precisa.
  const creditos = [...new Set([...(desenhos?.creditos ?? []), ...(await Promise.all(imagens.map((f) => fs.readFile(`${f}.credito`, "utf8").catch(() => ""))))].filter(Boolean))];
  m.metadados.descricao = caberDescricao(comCreditos(m.metadados.descricao, creditos));
  const fundoCapa = path.join(pasta, "capa-fundo.jpg");
  if (!(await existe(fundoCapa))) {
    try {
      custos.push(await p.imagem.gerar(`${m.metadados.prompt_capa}. ${t.capa.estilo}`, fundoCapa));
    } catch (e) {
      // Sem imagem nova para a capa (ex.: cota diária acabou): usa a imagem da cena mais forte (a do meio).
      progresso(`Capa com imagem de cena (${e instanceof Error ? e.message.slice(0, 60) : "erro"})`, 93);
      await fs.copyFile(imagens[Math.floor(imagens.length / 2)], fundoCapa);
    }
  }
  // Miniaturas: de preferência imagens reais da história à esquerda; a de IA entra como alternativa.
  const estiloCapa = { moldura: t.capa.moldura, fonte: t.capa.fonte, corTexto: t.capa.cor_texto, corDestaque: t.capa.cor_destaque };
  const fundos = await fundosDasCapas(pasta, n, fundoCapa, t.capa.variacoes);
  const capas: string[] = [];
  for (const [k, fundo] of fundos.entries()) {
    const destino = path.join(pasta, k === 0 ? "capa.jpg" : `capa-${k + 1}.jpg`);
    await montarCapa(fundo, m.metadados.texto_capa, destino, estiloCapa);
    capas.push(destino);
  }
  const capa = capas[0];

  // Fontes: quantas cenas são imagem real (e de qual acervo) e quantas a IA desenhou, com a lista das origens.
  const origens = await Promise.all(imagens.map((f) => fs.readFile(`${f}.acervo`, "utf8").catch(() => "")));
  const fontes = {
    reais: origens.filter(Boolean).length,
    ia: origens.filter((o) => !o).length,
    commons: origens.filter((o) => o && !o.startsWith("openverse:")).length,
    openverse: origens.filter((o) => o.startsWith("openverse:")).length,
    creditos: creditos.length,
    lista: [...new Set(origens.filter(Boolean))].slice(0, 120),
  };
  const animacoesSobMedida = Object.fromEntries([...sobMedida].filter(([i]) => !doRepositorio.has(i)));
  return { emocoes, video, capa, capas, fontes, animacoesSobMedida, metadados: m.metadados, duracaoTotal: total, custos, refeitas, finalIgual };
}

/**
 * Fundos das miniaturas: a primeira imagem real da história (acervo), o fundo de IA da capa e outras imagens reais.
 * Olha as marcas .acervo da pasta (e não só as imagens baixadas nesta rodada), para refazer um vídeo dar as mesmas opções.
 */
export async function fundosDasCapas(pasta: string, n: number, fundoCapa: string, variacoes: number) {
  const existe = (f: string) => fs.stat(f).then(() => true, () => false);
  const reais: string[] = [];
  for (let i = 0; i < n; i++) {
    const g = path.join(pasta, `cena-${String(i).padStart(3, "0")}.jpg`);
    if ((await existe(g)) && (await existe(`${g}.acervo`))) reais.push(g);
  }
  const lista = [...(reais.length ? [reais[0]] : []), ...((await existe(fundoCapa)) ? [fundoCapa] : []), ...reais.slice(1).filter((_, k) => k % 3 === 0)];
  return [...new Set(lista)].slice(0, Math.max(1, variacoes));
}

/** Música do vídeo: o arquivo do template, uma faixa sorteada da pasta (fixa por título) ou a trilha sintética. */
export async function escolherMusica(t: Template, titulo: string, pasta: string, duracao: number, final = 0, trechos: { ini: number; emocao: Emocao }[] = []): Promise<string | undefined> {
  if (t.visual.musica) {
    const alvo = path.resolve(t.visual.musica);
    const info = await fs.stat(alvo).catch(() => null);
    if (info?.isFile()) return alvo;
    if (info?.isDirectory()) {
      const faixas = (await fs.readdir(alvo)).filter((f) => /\.(mp3|m4a|wav|ogg)$/i.test(f)).sort();
      if (faixas.length) {
        let h = 0;
        for (const c of titulo) h = (h * 31 + c.charCodeAt(0)) >>> 0;
        return path.join(alvo, faixas[h % faixas.length]);
      }
    }
  }
  if (!t.visual.musica_sintetica) return undefined;
  if (t.visual.trilha !== "antiga") {
    const clima = t.visual.trilha === "auto" ? escolherClima(titulo, [], []) : t.visual.trilha;
    const pedido = { clima, semente: titulo, fala: duracao, final, trechos };
    // O nome muda com o clima, a duração e os capítulos: trilha diferente nunca reaproveita o arquivo (nem o final.mp4) antigo.
    const nova = path.join(pasta, `trilha-v4-${clima}-${resumo(JSON.stringify(pedido)).slice(0, 10)}.mp3`);
    if (!(await fs.stat(nova).then((s) => s.size > 0, () => false))) await comporTrilha(pedido, nova);
    return nova;
  }
  // v2: trilha audível (a v1, só graves, ficava inaudível). O tamanho vai no nome: com o final de 5 s, ou num Short, a
  // faixa guardada de outro tamanho recomeçaria no meio. A trilha-v2.mp3 é a dos vídeos de antes, sem o final.
  const guardada = path.join(pasta, "trilha-v2.mp3");
  if (!final && (await fs.stat(guardada).then((s) => s.size > 0, () => false))) return guardada;
  const destino = path.join(pasta, `trilha-v2-${Math.ceil(duracao + final)}.mp3`);
  if (!(await fs.stat(destino).then((s) => s.size > 0, () => false))) await trilhaSintetica(duracao + final, destino);
  return destino;
}

/** O banco devolve o JSON com os campos em outra ordem: compara o conteúdo, senão o desenho pronto seria pago de novo. */
export function mesmoDesenho(a: string, b: string) {
  const ordenar = (x: unknown): unknown => (Array.isArray(x) ? x.map(ordenar) : x && typeof x === "object" ? Object.fromEntries(Object.entries(x).sort(([p], [q]) => (p < q ? -1 : 1)).map(([k, v]) => [k, ordenar(v)])) : x);
  try {
    return a === b || JSON.stringify(ordenar(JSON.parse(a))) === JSON.stringify(ordenar(JSON.parse(b)));
  } catch {
    return false;
  }
}
