/**
 * Worker: pega tarefas da fila no Supabase e executa o pipeline. Roda em qualquer lugar com Node 22 e FFmpeg:
 * seu PC, uma VPS ou o GitHub Actions (veja .github/workflows/worker.yml).
 *   npm run worker            → fica rodando e olha a fila a cada 20 s
 *   npm run worker:uma-vez    → esvazia a fila e sai (para rodar agendado)
 */
import { caberDescricao } from "../src/lib/core/descricao";
import { corrigirRoteiro, revisarOrtografia, textosDoRoteiro } from "../src/lib/core/ortografia";
import { execFile } from "node:child_process";
import { createHash } from "node:crypto";
import fs from "node:fs/promises";
import path from "node:path";
import { promisify } from "node:util";
import { comDataEspecial, diasDosShorts, horarioDoShort, horariosDosShorts, momentoDoEnvio, ordemDosShorts, proximaVagaDeEnvio, proximoHorario } from "../src/lib/core/agenda";
import { supabaseServico } from "../src/lib/core/banco";
import { completarAnimacoes, avaliarPautas, escolherPlaylist, escreverRoteiro, gerarIdeias } from "../src/lib/core/etapas";
import { aprofundarPesquisa } from "../src/lib/core/aprofundar";
import { medirMaterial, pesquisarAmpla } from "../src/lib/core/pesquisa";
import { NOMES_CLIMAS, type Emocao } from "../src/lib/core/climas";
import { escolherClima } from "../src/lib/core/trilha";
import { produzirVideo } from "../src/lib/core/producao";
import { validarTemplate, type Template } from "../src/lib/core/template";
import { gerarPrevia } from "../src/lib/core/render";
import { lerCuradoria, lerOriginais } from "../src/lib/core/curadoria";
import { lerDesenhos, moverCenas } from "../src/lib/core/desenhos";
import { assinaturaDoShort, produzirShorts, trocarMusicaDoShort, type InfoShort } from "../src/lib/core/shorts";
import type { Checagem, Custo, Metadados, Roteiro } from "../src/lib/core/tipos";
import { MetadadosSchema } from "../src/lib/core/tipos";
import { aprovarIdeia, aprovarRoteiro, pedirPautas } from "../src/lib/fluxo";
import { avisar, escaparHtml as h, linkPainel } from "../src/lib/integracoes/telegram";
import * as yt from "../src/lib/integracoes/youtube";
import { criarProvedores } from "../src/lib/provedores";
import { baixarGravacao, chaveDaFala, historicoElevenLabs } from "../src/lib/provedores/historico-voz";
import { saltoDeVoz, type Voz } from "../src/lib/provedores/voz";
import { llmAnthropic } from "../src/lib/provedores/llm";

const executarArquivo = promisify(execFile);
const db = supabaseServico();
const UMA_VEZ = process.argv.includes("--uma-vez");
// Nenhuma chamada externa pode ficar pendurada para sempre (uma API que não responde travava a rodada inteira):
// 5 min por chamada; envios grandes (PUT, como o upload do YouTube) têm 40 min.
const fetchOriginal = globalThis.fetch;
globalThis.fetch = ((entrada: RequestInfo | URL, init?: RequestInit) => {
  if (init?.signal) return fetchOriginal(entrada, init);
  const ms = (init?.method ?? "GET").toUpperCase() === "PUT" ? 40 * 60_000 : 5 * 60_000;
  return fetchOriginal(entrada, { ...init, signal: AbortSignal.timeout(ms) });
}) as typeof fetch;

const PASTA = path.resolve(process.env.PASTA_TRABALHO || "saida");

type Tarefa = { id: number; tipo: string; canal_id: string; video_id: string | null; tentativas: number; max_tentativas: number };
type Canal = { id: string; nome: string; template: Template; ativo: boolean };

/** Clima da trilha: o que o vídeo já tem ou um diferente dos vídeos que estreiam até 3 dias antes ou depois. */
async function climaDoVideo(canalId: string, videoId: string) {
  const { data } = await db.from("videos").select("id, titulo, publicar_em, metadados").eq("canal_id", canalId);
  const clima = (x: { metadados: unknown }) => (x.metadados as { trilha?: string } | null)?.trilha ?? "";
  const eu = (data ?? []).find((x) => x.id === videoId);
  const atual = NOMES_CLIMAS.find((c) => eu && c === clima(eu));
  if (atual) return atual;
  const outros = (data ?? []).filter((x) => x.id !== videoId && clima(x));
  const perto = outros.filter((x) => eu?.publicar_em && x.publicar_em && Math.abs(Date.parse(x.publicar_em) - Date.parse(eu.publicar_em)) < 3.5 * 86400e3);
  return escolherClima(eu?.titulo ?? videoId, perto.map(clima), outros.map(clima));
}

async function carregarCanal(id: string): Promise<Canal> {
  const { data, error } = await db.from("canais").select("id, nome, template, ativo").eq("id", id).single();
  if (error || !data) throw new Error(`Canal ${id} não encontrado`);
  return { ...data, template: validarTemplate(data.template) };
}

async function registrarCustos(canalId: string, videoId: string | null, custos: Custo[]) {
  if (!custos.length) return;
  const linhas = custos.map((c) => ({ canal_id: canalId, video_id: videoId, provedor: c.provedor, item: c.item, usd: c.usd, tokens_entrada: c.tokensEntrada ?? null, tokens_saida: c.tokensSaida ?? null, quantidade: c.quantidade ?? null, unidade: c.unidade ?? null }));
  const { error } = await db.from("custos").insert(linhas);
  if (!error) return;
  // Não perde o registro inteiro por uma linha ruim: tenta uma por uma e avisa qual falhou.
  console.warn("custos: gravação em lote falhou:", error.message);
  for (const l of linhas) {
    const r = await db.from("custos").insert(l);
    if (r.error) console.warn(`  custo não gravado (${l.provedor} | ${l.item}):`, r.error.message);
  }
}

const somar = (c: Custo[]) => c.reduce((a, x) => a + x.usd, 0);
const usd = (n: number) => `US$ ${n.toFixed(2)}`;

// ---------------------------------------------------------------- 1. Pauta
/**
 * Andamento da geração de pautas, mostrado na tela Pautas. A tabela tarefas não tem coluna de progresso,
 * então enquanto a tarefa roda o campo `erro` guarda um JSON {etapa, pct, inicio}; ao terminar, {resumo}.
 */
function andamentoPautas(id: number, inicio: string) {
  return (etapa: string, pct: number) =>
    void db.from("tarefas").update({ erro: JSON.stringify({ etapa, pct, inicio }), atualizado_em: new Date().toISOString() }).eq("id", id).then(({ error }) => error && console.warn("andamento:", error.message));
}

async function tarefaGerarIdeias(t: Tarefa): Promise<string> {
  const andamento = andamentoPautas(t.id, new Date().toISOString());
  andamento("Lendo o canal e as pautas já feitas", 5);
  const canal = await carregarCanal(t.canal_id);
  const [{ data: ideias }, { data: videos }] = await Promise.all([
    db.from("ideias").select("titulo").eq("canal_id", canal.id).order("criado_em", { ascending: false }).limit(300),
    db.from("videos").select("titulo").eq("canal_id", canal.id).limit(300),
  ]);
  const jaFeitos = [...(ideias ?? []), ...(videos ?? [])].map((x) => x.titulo);
  // Temas escolhidos no painel valem só para esta rodada.
  const foco = canal.template.pauta.foco;
  const tp = foco.length ? { ...canal.template, pauta: { ...canal.template.pauta, temas: foco } } : canal.template;
  if (foco.length) {
    const { data: bruto } = await db.from("canais").select("template").eq("id", canal.id).single();
    const t0 = bruto?.template as { pauta: Record<string, unknown> };
    await db.from("canais").update({ template: { ...t0, pauta: { ...t0.pauta, foco: [] } } }).eq("id", canal.id);
  }
  andamento(foco.length ? `Pensando em pautas sobre: ${foco.join(", ").slice(0, 120)}` : "Pensando em pautas novas", 15);
  const g = await gerarIdeias(tp, llmAnthropic(), jaFeitos);
  const custos = g.custos;
  let novas = g.ideias;
  let recusadas: typeof novas = [];
  try {
    // Uma pauta por vez: medir todas juntas gera rajada na Wikipedia (HTTP 429) e o material sai vazio.
    const materiais: ({ artigos: string[]; caracteres: number } | null)[] = [];
    for (const [n, i] of novas.entries()) {
      andamento(`Medindo o material de pesquisa (${n + 1} de ${novas.length})`, 25 + Math.round((n / novas.length) * 40));
      materiais.push(
        await medirMaterial(i.termos_de_busca.length ? i.termos_de_busca : [i.titulo], canal.template.idioma.split("-")[0]).catch((e) => {
          console.warn(`  material de "${i.titulo}": ${e instanceof Error ? e.message : e}`);
          return null;
        }),
      );
    }
    andamento(`Comitê avaliando views, integridade e material de ${novas.length} pautas`, 70);
    const c = await avaliarPautas(canal.template, llmAnthropic(), novas, materiais);
    custos.push(c.custo);
    for (const [n, i] of novas.entries()) console.log(`  pauta ${n}: ${i.titulo} | material: ${materiais[n] ? `${materiais[n]!.artigos.length} artigos, ${Math.round(materiais[n]!.caracteres / 1000)} mil car.` : "não medido"}`);
    for (const i of c.ideias) console.log(`  aprovada: ${i.titulo} (${i.pontuacao}/10) ${i.motivo.slice(0, 160)}`);
    for (const i of c.descartadas) console.log(`  descartada: ${i.titulo} ${i.motivo.slice(0, 200)}`);
    novas = c.ideias;
    recusadas = c.descartadas;
  } catch (e) {
    console.warn("comitê de pautas:", e instanceof Error ? e.message.slice(0, 200) : e);
  }
  andamento("Salvando as pautas aprovadas", 95);
  // As descartadas ficam guardadas (status "descartada") para o painel mostrar o motivo e permitir recuperar.
  if (recusadas.length) {
    const { error: e2 } = await db.from("ideias").insert(recusadas.map((i) => ({ canal_id: canal.id, titulo: i.titulo, pergunta_central: i.pergunta_central, resumo: i.resumo, termos_de_busca: i.termos_de_busca, pontuacao: i.pontuacao, motivo: comDataEspecial(i.motivo, i.data_especial?.dia ? i.data_especial : null), status: "descartada" })));
    if (e2) console.warn("descartadas:", e2.message);
  }
  const { data: gravadas, error } = await db
    .from("ideias")
    .insert(novas.map((i) => ({ canal_id: canal.id, titulo: i.titulo, pergunta_central: i.pergunta_central, resumo: i.resumo, termos_de_busca: i.termos_de_busca, pontuacao: i.pontuacao, motivo: comDataEspecial(i.motivo, i.data_especial?.dia ? i.data_especial : null) })))
    .select("id, titulo, pontuacao")
    .order("pontuacao", { ascending: false });
  if (error) throw new Error(error.message);
  await registrarCustos(canal.id, null, custos);
  const descartadas = recusadas.length;
  const resumo = `${gravadas?.length ?? 0} pautas novas${descartadas > 0 ? `, ${descartadas} descartadas pelo comitê (veja o motivo em "Descartadas pelo comitê")` : ""} (${usd(somar(custos))})`;

  if (!canal.template.aprovacao.pauta && gravadas?.[0]) {
    await aprovarIdeia(gravadas[0].id, db);
    await avisar(`<b>${h(canal.nome)}</b>: escolhi a pauta "${h(gravadas[0].titulo)}" e já comecei o roteiro.`);
    return `${resumo}. A melhor já foi para o roteiro.`;
  }
  const top = (gravadas ?? []).slice(0, 5);
  await avisar(
    `<b>${h(canal.nome)}</b>: ${gravadas?.length ?? 0} pautas novas (${usd(somar(custos))}). As melhores:\n\n` +
      top.map((i, n) => `${n + 1}. ${h(i.titulo)} (${i.pontuacao}/10)`).join("\n"),
    [...top.map((i, n) => [{ texto: `Produzir ${n + 1}`, dados: `ia:${i.id}` }]), [{ texto: "Ver todas no painel", url: linkPainel("/painel/pautas") }]],
  );
  return resumo;
}

// ---------------------------------------------------------------- 2. Roteiro
async function tarefaRoteiro(t: Tarefa) {
  const canal = await carregarCanal(t.canal_id);
  const { data: v } = await db.from("videos").select("id, titulo, roteiro, nota_revisao, versao_roteiro, publicar_em, ideia_id, ideias(titulo, pergunta_central, resumo, termos_de_busca)").eq("id", t.video_id!).single();
  if (!v) throw new Error("Vídeo não encontrado");
  const ideia = (Array.isArray(v.ideias) ? v.ideias[0] : v.ideias) as { titulo: string; pergunta_central: string; resumo: string; termos_de_busca: string[] } | null;
  const base = ideia ?? { titulo: v.titulo, pergunta_central: "", resumo: "", termos_de_busca: [] };
  const tp = canal.template;
  await db.from("videos").update({ progresso: { etapa: "Pesquisando e escrevendo o roteiro (5 a 15 min com o comitê)", pct: null, inicio: new Date().toISOString() } }).eq("id", v.id);

  let material = tp.pauta.pesquisar_wikipedia
    ? await pesquisarAmpla(base.termos_de_busca.length ? base.termos_de_busca : [base.titulo], tp.idioma.split("-")[0])
    : { fontes: [], texto: "" };
  // O final convida para um vídeo que já vai estar no ar quando este estrear (sem data: os publicados até hoje).
  const { data: doCanal } = await db.from("videos").select("id, titulo, publicar_em, metadados").eq("canal_id", canal.id).in("status", ["publicado", "agendado", "publicando", "aguardando_ok"]).not("publicar_em", "is", null).order("publicar_em", { ascending: false });
  const limite = v.publicar_em ? Date.parse(v.publicar_em) : Date.now();
  const outros_videos = (doCanal ?? []).filter((x) => x.id !== v.id && Date.parse(x.publicar_em) < limite).map((x) => (x.metadados as { titulo?: string } | null)?.titulo ?? x.titulo);
  const revisao = v.nota_revisao && v.roteiro ? { nota: v.nota_revisao, roteiroAnterior: v.roteiro as Roteiro } : undefined;
  const inicioRoteiro = new Date().toISOString();
  const aviso = (etapa: string) => {
    console.log(`  [${v.id.slice(0, 8)}] ${etapa}`);
    void db.from("videos").update({ progresso: { etapa, pct: null, inicio: inicioRoteiro } }).eq("id", v.id).then(() => {});
  };
  const custosPesquisa: Custo[] = [];
  if (tp.pauta.pesquisa_funda && tp.pauta.pesquisar_wikipedia) {
    const f = await aprofundarPesquisa(tp, llmAnthropic(), base, material, aviso);
    material = f.material;
    custosPesquisa.push(...f.custos);
  }
  const escrito = await escreverRoteiro(tp, llmAnthropic(), { ...base, outros_videos }, material, revisao, aviso);
  const { checagem, custos } = escrito;
  let roteiro = escrito.roteiro;
  custos.push(...custosPesquisa);
  // a narração vira legenda e os textos vão para a tela: revisa a escrita antes de guardar (falha aqui não perde o roteiro)
  try {
    aviso("Revisando a ortografia dos textos da tela");
    const { trocas, custo } = await revisarOrtografia(llmAnthropic(), textosDoRoteiro(roteiro));
    for (const x of trocas) console.log(`  ortografia: "${x.de}" vira "${x.para}" (${x.motivo.slice(0, 100)})`);
    roteiro = corrigirRoteiro(roteiro, trocas);
    if (custo) custos.push(custo);
  } catch (e) {
    console.warn("revisão de ortografia:", e instanceof Error ? e.message.slice(0, 150) : e);
  }

  await db
    .from("videos")
    .update({ roteiro, checagem, titulo: roteiro.titulo, versao_roteiro: (v.versao_roteiro ?? 0) + 1, nota_revisao: null, status: "aguardando_roteiro", progresso: null })
    .eq("id", v.id);
  await registrarCustos(canal.id, v.id, custos);

  const graves = (checagem as Checagem | null)?.problemas.filter((p) => p.gravidade === "alta").length ?? 0;
  if (!tp.aprovacao.roteiro && graves === 0 && !(checagem as Checagem | null)?.comite?.parada) {
    await aprovarRoteiro(v.id, db);
    return;
  }
  const palavras = roteiro.cenas.reduce((a, c) => a + c.narracao.split(/\s+/).length, 0);
  await avisar(
    `<b>Roteiro pronto:</b> ${h(roteiro.titulo)}\n${roteiro.cenas.length} cenas, ${palavras} palavras, ${roteiro.fontes.length} fontes, ${usd(somar(custos))}.\n` +
      (checagem ? `Checagem: ${checagem.aprovado ? "sem erro grave" : `${graves} problema(s) grave(s)`}. ${h(checagem.resumo)}` : "") +
      ((checagem as Checagem | null)?.comite
        ? (() => {
            const c = (checagem as Checagem).comite!;
            return `\nComitê: ${c.ciclos.map((x) => x.nota.toFixed(1)).join(" → ")} (${c.ciclos.length} versão(ões))${c.aprovado ? ", meta atingida" : ""}. ${c.imagens} imagens reais recomendadas.` +
              (c.parada ? `\n<b>Atenção:</b> ${h(c.parada)}` : "");
          })()
        : "") +
      ((checagem as Checagem | null)?.revisao_final
        ? (() => {
            const r = (checagem as Checagem).revisao_final!;
            return `\nConferência de fatos (Opus): ${r.correcoes.filter((c) => c.aplicada).length} correção(ões), ${r.duvidas.length} dúvida(s) para conferir no painel.`;
          })()
        : "") +
      `\n\n<i>${h(roteiro.cenas[0]?.narracao ?? "")}</i>`,
    [
      [{ texto: "Ler no painel", url: linkPainel(`/painel/videos/${v.id}`) }],
      [{ texto: "Aprovar e produzir", dados: `ra:${v.id}` }, { texto: "Refazer", dados: `rn:${v.id}` }],
    ],
  );
}

/** Grava a etapa e o % no vídeo (no máximo a cada 3 s, ou quando a etapa muda) para a barra do painel. */
function medidorDeProgresso(videoId: string) {
  const inicio = new Date().toISOString();
  let ultimo = 0;
  let ultimaEtapa = "";
  let pct = 0;
  return (etapa: string, novoPct?: number) => {
    console.log(`  [${videoId.slice(0, 8)}] ${etapa}`);
    if (novoPct !== undefined) pct = Math.max(pct, Math.min(100, novoPct));
    const base = etapa.replace(/\s*\(.*$/, "");
    const agora = Date.now();
    if (agora - ultimo < 3000 && base === ultimaEtapa) return;
    ultimo = agora;
    ultimaEtapa = base;
    void db
      .from("videos")
      .update({ progresso: { etapa, pct: Math.round(pct), inicio, atualizado: new Date(agora).toISOString() } })
      .eq("id", videoId)
      .then(({ error }) => error && console.warn("progresso:", error.message));
  };
}

/** Antes de gastar e de enviar: o token precisa ser do canal configurado no template. */
async function conferirCanalYoutube(tp: Template, refreshToken: string) {
  const esperado = tp.identidade.youtube_canal_id;
  if (!esperado) return;
  const atual = await yt.meuCanal(await yt.accessToken(refreshToken));
  if (atual.id !== esperado) {
    throw new Error(`O YouTube conectado é o canal "${atual.nome}", não o deste canal. Reconecte em Painel > Canais escolhendo o canal da marca.`);
  }
}

// ---------------------------------------------------------------- 3 a 7. Produção e upload privado
async function tarefaProducao(t: Tarefa) {
  const canal = await carregarCanal(t.canal_id);
  const tp = canal.template;
  const { data: v } = await db.from("videos").select("id, roteiro, youtube_video_id, voz, clipes, metadados, duracao_seg").eq("id", t.video_id!).single();
  if (!v?.roteiro) throw new Error("Vídeo sem roteiro aprovado");
  const versaoAnterior = (v.metadados as { versao_anterior_youtube?: string } | null)?.versao_anterior_youtube;
  if (tp.visual.trilha === "auto") tp.visual.trilha = await climaDoVideo(canal.id, v.id);

  const { data: segredo } = await db.from("canais_segredos").select("youtube_refresh_token").eq("canal_id", canal.id).maybeSingle();
  if (!segredo?.youtube_refresh_token) throw new Error("Canal sem YouTube conectado. Conecte em Painel > Canais.");
  // Montar não depende do YouTube: se a conexão venceu, o vídeo fica pronto e o envio confere o canal de novo.
  await conferirCanalYoutube(tp, segredo.youtube_refresh_token).catch((e) => {
    if (!/Google OAuth:/.test(String(e))) throw e;
    console.warn("conexão do YouTube vencida; montando assim mesmo");
  });

  const pasta = path.join(PASTA, v.id);
  const progresso = medidorDeProgresso(v.id);
  // Animações sob medida: um vídeo produzido de novo do zero pede novas; refazer só a montagem reaproveita as guardadas.
  const htmlsGuardados = (v.metadados as { animacoes_sob_medida?: Record<number, { html: string; ideia: string }> } | null)?.animacoes_sob_medida;
  // "Só animações" (refazer apenas as animações de um vídeo aprovado): imagens, título, descrição e capas ficam como estão.
  const antigos = (v.metadados ?? {}) as Record<string, unknown>;
  // Roteiro trocado inteiro (scripts/roteiro-do-arquivo.ts): voz e imagens guardadas são do texto antigo. Só na primeira tentativa.
  if (antigos.do_zero === true) {
    await fs.rm(pasta, { recursive: true, force: true });
    const { error } = await db.from("videos").update({ metadados: { ...antigos, do_zero: undefined } }).eq("id", v.id);
    if (error) throw new Error(error.message);
    console.log("  roteiro novo: a pasta de trabalho antiga saiu");
  }
  const soAnimacoes = antigos.so_animacoes === true;
  // Se as imagens se perderam do cache, a pesquisa de imagens reais roda de novo (sem ela, tudo viraria desenho de IA).
  const desenhos = await lerDesenhos(v.id);
  // Cenas que trocaram de lugar no roteiro: imagens e narração da pasta acompanham.
  const ordem = antigos.ordem_das_cenas as number[] | undefined;
  if (ordem && (await temImagens(pasta, (v.roteiro as Roteiro).cenas.length)) && (await moverCenas(pasta, ordem))) console.log("  imagens e narração mudaram de lugar com as cenas");
  const refazerImagens = soAnimacoes && !antigos.remontar && (antigos.refazer_imagens === true || !(await temImagens(pasta, (v.roteiro as Roteiro).cenas.length)));
  if (refazerImagens) console.log("  imagens refeitas com a pesquisa de acervos (título, capas e Shorts ficam)");
  const provs = criarProvedores(tp, v.voz, v.clipes);
  const cofre = `${canal.id}/${v.id}-voz.tar.gz`;
  if (antigos.do_zero !== true) {
    const voltaram = await recuperarVoz(cofre, pasta, v.roteiro as Roteiro, v.voz).catch((e) => (console.warn("  cópia da narração:", e instanceof Error ? e.message.slice(0, 200) : e), 0));
    if (voltaram) console.log(`  narração recuperada da cópia: ${voltaram} cenas`);
  }
  const curadoria = await lerCuradoria(v.id);
  // Vídeo pronto que perdeu a pasta de trabalho: volta com as mesmas imagens e a mesma narração, sem nada de novo.
  const remontar = antigos.remontar as "igual" | "gravar" | undefined;
  const originais = remontar ? await lerOriginais(v.id) : undefined;
  if (remontar) {
    if (!originais) throw new Error("remontagem: falta templates/originais deste vídeo");
    const voltaram = await falasDoHistorico(v.roteiro as Roteiro, pasta, tp, provs.voz, new Set(Object.keys(desenhos?.falas ?? {}).map(Number)), remontar === "gravar");
    console.log(`  narração trazida do histórico do ElevenLabs: ${voltaram} cenas`);
  }
  // Cenas com o texto corrigido (scripts/corrigir-cenas.ts): só o áudio delas é gravado de novo.
  const cenas = (v.roteiro as Roteiro).cenas;
  const regravar = Array.isArray(antigos.regravar) ? (antigos.regravar as number[]) : [];
  for (const i of regravar) for (const f of [".mp3", ".mp3.tempos.json", "-pausa.wav"]) await fs.rm(path.join(pasta, `cena-${String(i).padStart(3, "0")}${f}`), { force: true });
  if (regravar.length) console.log(`  narração regravada nas cenas ${regravar.map((i) => i + 1).join(", ")}`);
  const tocaAnimacao = Object.keys(htmlsGuardados ?? {}).some((k) => regravar.some((i) => i >= Number(k) && i < Number(k) + (cenas[Number(k)]?.animacao?.cenas_seguidas ?? 1)));
  // Só um Short vai mudar: o vídeo longo (já montado e com prévia no painel) nem é aberto.
  const longoFica = soAnimacoes && antigos.so_short === true && !refazerImagens && !regravar.length && (await temNarracao(pasta, cenas.length));
  if (longoFica) console.log("  só o Short muda: o vídeo principal fica como está");
  // Animações novas: reserva a abertura e a revelação final para o Opus. Correção pontual de vídeo pronto não muda o plano.
  const custosPlano: Custo[] = [];
  if (!longoFica && antigos.manter_htmls !== true && tp.visual.animacoes && tp.visual.animacoes_sob_medida >= 4) {
    try {
      const plano = await completarAnimacoes(tp, provs.llm, v.roteiro as Roteiro);
      custosPlano.push(...plano.custos);
      if (plano.novas.length) {
        const { error } = await db.from("videos").update({ roteiro: plano.roteiro }).eq("id", v.id);
        if (error) throw new Error(error.message);
        v.roteiro = plano.roteiro;
        console.log(`  animações planejadas: ${plano.novas.join("; ")}`);
      }
    } catch (e) {
      console.warn("  plano de abertura e revelação falhou (segue o roteiro):", e instanceof Error ? e.message.slice(0, 200) : e);
    }
  }
  // Remontagem: os textos que o vídeo já tem são os que valem, então a IA não é chamada para escrevê-los de novo.
  const textos = MetadadosSchema.safeParse(antigos), corte = textos.success ? textos.data.descricao.indexOf("\n\nCapítulos:\n") : -1;
  const metadadosProntos = soAnimacoes && textos.success && corte > 0 ? { ...textos.data, descricao: textos.data.descricao.slice(0, corte) } : undefined;
  const r = longoFica ? null : await produzirVideo(tp, v.roteiro as Roteiro, soAnimacoes && !refazerImagens ? { ...provs, acervo: undefined } : provs, pasta, progresso, { htmls: tocaAnimacao || (soAnimacoes && antigos.manter_htmls !== true) ? undefined : htmlsGuardados, pedirNovas: antigos.manter_htmls === true && !tocaAnimacao ? "repor" : undefined, curadoria, originais, desenhos, emocoes: antigos.emocoes as { texto: string; lista: Emocao[] } | undefined, metadados: metadadosProntos });
  const custos: Custo[] = [...custosPlano, ...(r?.custos ?? [])];
  // Remontagem igual: título, descrição, créditos e capítulos são os aprovados.
  if (r && remontar) for (const k of ["titulo", "descricao", "tags", "texto_capa", "prompt_capa", "capitulos"]) if (antigos[k] !== undefined) (r.metadados as Record<string, unknown>)[k] = antigos[k];
  if (r && soAnimacoes && !remontar) {
    // Com imagens novas a descrição também é nova: os créditos das fotos ficam nela.
    for (const k of ["titulo", ...(refazerImagens || curadoria || desenhos || regravar.length ? [] : ["descricao"]), "tags", "texto_capa", "prompt_capa", ...(regravar.length || desenhos ? [] : ["capitulos"])]) if (antigos[k] !== undefined) (r.metadados as Record<string, unknown>)[k] = antigos[k];
    // O texto de abertura (escrito à mão ou revisado) continua; só capítulos, fontes e créditos vêm da versão nova.
    const marca = "\n\nCapítulos:\n";
    const [velha, nova] = [String(antigos.descricao ?? ""), r.metadados.descricao];
    if (velha.includes(marca) && nova.includes(marca)) r.metadados.descricao = caberDescricao(velha.slice(0, velha.indexOf(marca)) + nova.slice(nova.indexOf(marca)));
  }

  const capaCaminho = `${canal.id}/${v.id}.jpg`;
  if (r && !soAnimacoes) await db.storage.from("capas").upload(capaCaminho, await fs.readFile(r.capa), { contentType: "image/jpeg", upsert: true });
  // Variações para o teste A/B (Studio > Testar e comparar): ficam no painel para baixar.
  for (const [k, extra] of (soAnimacoes || !r ? [] : r.capas.slice(1)).entries()) {
    await db.storage.from("capas").upload(`${canal.id}/${v.id}-${k + 2}.jpg`, await fs.readFile(extra), { contentType: "image/jpeg", upsert: true });
  }
  // Opções que não existem mais nesta versão saem do armazenamento (senão a página mostra miniatura antiga repetida).
  const sobras = soAnimacoes || !r ? [] : [2, 3, 4].filter((k) => k > r.capas.length).map((k) => `${canal.id}/${v.id}-${k}.jpg`);
  if (sobras.length) await db.storage.from("capas").remove(sobras);

  // Prévia leve no painel: o vídeo só vai ao YouTube depois do seu OK (economiza envios do limite diário do canal).
  // A marca (assinatura do final.mp4) diz qual versão está no painel: se é a mesma, não gera nem envia de novo.
  const marcaPrevia = path.join(pasta, "previa.chave");
  const chaveFinal = await fs.readFile(path.join(pasta, "final.mp4.chave"), "utf8").catch(() => "");
  const previaIgual = !!r?.finalIgual && !!chaveFinal && (await fs.readFile(marcaPrevia, "utf8").catch(() => "")) === chaveFinal;
  let temPrevia = !r || previaIgual;
  if (r && !previaIgual && !v.youtube_video_id) {
    progresso("Gerando a prévia para o painel", 96);
    try {
      const previa = await gerarPrevia(r.video, path.join(pasta, "previa.mp4"), r.duracaoTotal);
      await garantirBucketPrevias();
      const { error } = await db.storage.from("previas").upload(`${canal.id}/${v.id}.mp4`, await fs.readFile(previa), { contentType: "video/mp4", upsert: true });
      if (error) throw new Error(error.message);
      temPrevia = true;
      await fs.writeFile(marcaPrevia, chaveFinal);
      await fs.rm(previa, { force: true });
    } catch (e) {
      console.warn("prévia:", e instanceof Error ? e.message.slice(0, 200) : e);
    }
  }

  // Shorts verticais cortados do vídeo (sobem ao YouTube 1 por dia depois do OK do vídeo longo).
  let shorts: InfoShort[] = [];
  const shortsAntigos = (antigos.shorts as InfoShort[] | undefined) ?? [];
  if (soAnimacoes && shortsAntigos.length) {
    // Os Shorts ficam como estão, menos o que falta animar: mesmo trecho, título e gancho, agora desenhado pelo Opus.
    shorts = shortsAntigos;
    // Short animado com a narração antiga: volta a ser desenhado com o texto certo.
    shorts = shorts.map((x) => (x.animado && !x.youtube_id && regravar.some((i) => i >= x.cenas[0] && i <= x.cenas[1]) ? { ...x, animado: undefined } : x));
    // O envio ao YouTube apaga as prévias dos Shorts. Num vídeo que voltou de lá, elas precisam ser refeitas, mesmo sem nada ter mudado.
    const { data: guardadas, error: erroLista } = await db.storage.from("previas").list(canal.id, { search: v.id, limit: 100 });
    if (erroLista) console.warn("lista de prévias:", erroLista.message);
    const semPrevia = new Set(guardadas ? shorts.filter((x) => !x.youtube_id && !guardadas.some((g) => g.name === `${v.id}-short-${x.n}.mp4`)).map((x) => x.n) : []);
    if (semPrevia.size) console.log(`  Shorts sem prévia: ${[...semPrevia].join(", ")}; vão ser refeitos`);
    shorts = shorts.map((x) => (x.animado && semPrevia.has(x.n) ? { ...x, animado: undefined } : x));
    const faltam = tp.shorts.animados - shorts.filter((s) => s.animado).length;
    if (faltam > 0 && !v.youtube_video_id) {
      try {
        const s = await produzirShorts(tp, criarProvedores(tp).llm, v.roteiro as Roteiro, pasta, (m) => progresso(m, 97), shorts.filter((x) => !x.animado && !x.youtube_id).slice(0, faltam), provs.voz);
        custos.push(...s.custos);
        for (const [k, novo] of s.shorts.entries()) {
          if (!novo.animado) continue;
          const { error } = await db.storage.from("previas").upload(`${canal.id}/${v.id}-short-${novo.n}.mp4`, await fs.readFile(s.arquivos[k]), { contentType: "video/mp4", upsert: true });
          if (error) throw new Error(`upload do Short ${novo.n}: ${error.message}`);
          shorts = shorts.map((x) => (x.n === novo.n ? novo : x));
        }
      } catch (e) {
        console.warn("short animado:", e instanceof Error ? e.message.slice(0, 300) : e);
      }
    }
    // Imagens trocadas no vídeo longo entram também nos Shorts que usam imagens (mesmo trecho, título e gancho).
    // O mesmo vale para o Short que contém uma cena com a narração corrigida.
    const mudou = (x: InfoShort) => regravar.some((i) => i >= x.cenas[0] && i <= x.cenas[1]);
    const chaveDoShort = (x: InfoShort) => path.join(pasta, "shorts", `short-${x.n}.chave`);
    const comImagens: InfoShort[] = [];
    // Na remontagem igual, os Shorts prontos continuam valendo.
    if (remontar) {
      await fs.mkdir(path.join(pasta, "shorts"), { recursive: true });
      for (const x of shorts.filter((x) => !x.animado && !semPrevia.has(x.n))) await fs.writeFile(chaveDoShort(x), await assinaturaDoShort(v.roteiro as Roteiro, pasta, x));
    }
    for (const x of shorts.filter((x) => r && !x.animado && !x.youtube_id && (curadoria || mudou(x) || semPrevia.has(x.n)))) {
      if (semPrevia.has(x.n) || (await fs.readFile(chaveDoShort(x), "utf8").catch(() => "")) !== (await assinaturaDoShort(v.roteiro as Roteiro, pasta, x))) comImagens.push(x);
    }
    if (comImagens.length && !v.youtube_video_id) {
      try {
        const s = await produzirShorts({ ...tp, shorts: { ...tp.shorts, animados: 0 } }, criarProvedores(tp).llm, v.roteiro as Roteiro, pasta, (m) => progresso(m, 98), comImagens, provs.voz);
        for (const [k, novo] of s.shorts.entries()) {
          const { error } = await db.storage.from("previas").upload(`${canal.id}/${v.id}-short-${novo.n}.mp4`, await fs.readFile(s.arquivos[k]), { contentType: "video/mp4", upsert: true });
          if (error) throw new Error(`upload do Short ${novo.n}: ${error.message}`);
          await fs.writeFile(chaveDoShort(novo), await assinaturaDoShort(v.roteiro as Roteiro, pasta, novo));
        }
      } catch (e) {
        console.warn("shorts com as imagens novas:", e instanceof Error ? e.message.slice(0, 300) : e);
      }
    }
    // A música do canal mudou: os Shorts prontos trocam só o som, com o mesmo desenho.
    if (antigos.musica_shorts === true) {
      for (const x of shorts.filter((x) => !x.youtube_id)) {
        progresso(`Trocando a música do Short ${x.n}`, 98);
        const caminho = `${canal.id}/${v.id}-short-${x.n}.mp4`;
        const { data: blob, error } = await db.storage.from("previas").download(caminho);
        if (error || !blob) throw new Error(`Short ${x.n}: ${error?.message ?? "prévia não encontrada"}`);
        await fs.mkdir(path.join(pasta, "shorts"), { recursive: true });
        const [pronto, novo] = [path.join(pasta, "shorts", `short-${x.n}-antes.mp4`), path.join(pasta, "shorts", `short-${x.n}.mp4`)];
        await fs.writeFile(pronto, Buffer.from(await blob.arrayBuffer()));
        await trocarMusicaDoShort(tp, v.roteiro as Roteiro, pasta, x, pronto, novo);
        const { error: e2 } = await db.storage.from("previas").upload(caminho, await fs.readFile(novo), { contentType: "video/mp4", upsert: true });
        if (e2) throw new Error(`upload do Short ${x.n}: ${e2.message}`);
        await fs.rm(pronto, { force: true });
        console.log(`  Short ${x.n}: música trocada`);
      }
    }
  }
  else if (tp.shorts.ativo && tp.shorts.quantidade > 0 && !v.youtube_video_id) {
    try {
      progresso("Cortando os Shorts", 97);
      const s = await produzirShorts(tp, criarProvedores(tp).llm, v.roteiro as Roteiro, pasta, (m) => progresso(m, 97), undefined, undefined, desenhos?.segredo);
      custos.push(...s.custos);
      await garantirBucketPrevias();
      for (const [k, arq] of s.arquivos.entries()) {
        const { error } = await db.storage.from("previas").upload(`${canal.id}/${v.id}-short-${s.shorts[k].n}.mp4`, await fs.readFile(arq), { contentType: "video/mp4", upsert: true });
        if (error) throw new Error(`upload do Short ${s.shorts[k].n}: ${error.message}`);
      }
      shorts = s.shorts;
    } catch (e) {
      console.warn("shorts:", e instanceof Error ? e.message.slice(0, 300) : e);
    }
  }

  // Remontagem que ainda vai ser conferida: só pede o OK depois de reproduzir:ID:liberar, para ninguém aprovar uma versão que ainda muda.
  const emConferencia = !!(antigos as { em_conferencia?: boolean }).em_conferencia;
  await db
    .from("videos")
    .update({ metadados: { ...(soAnimacoes ? antigos : emConferencia ? { em_conferencia: true } : {}), ...r?.metadados, so_animacoes: undefined, so_short: undefined, refazer_imagens: undefined, manter_htmls: undefined, remontar: undefined, musica_shorts: undefined, regravar: undefined, shorts, ...(r ? { ...(remontar ? {} : { fontes: r.fontes }), animacoes_sob_medida: r.animacoesSobMedida, trilha: tp.visual.trilha, final_segundos: tp.visual.final_segundos, emocoes: r.emocoes } : {}), ...(versaoAnterior ? { versao_anterior_youtube: versaoAnterior } : {}) }, capa_caminho: capaCaminho, ...(r ? { duracao_seg: Math.round(r.duracaoTotal) } : {}), ...(emConferencia ? { status: "produzindo", progresso: { etapa: "Montado: em conferência antes do seu OK", pct: null, inicio: new Date().toISOString() } } : { status: "aguardando_ok", progresso: null }) })
    .eq("id", v.id);
  await registrarCustos(canal.id, v.id, custos);
  const meta = (r?.metadados ?? antigos) as Metadados;
  const minutos = Math.round((r?.duracaoTotal ?? Number(v.duracao_seg ?? 0)) / 60);
  // Playlist escolhida já agora (leitura barata da API), para a agenda do app não pôr a mesma playlist em dias seguidos.
  if (r && !remontar) try {
    const lista = await yt.listarPlaylists(await yt.accessToken(segredo.youtube_refresh_token));
    const esc = await escolherPlaylist(tp, criarProvedores(tp).llm, meta.titulo, meta.descricao.slice(0, 600), lista.map((p) => p.titulo));
    if (esc.custo) await registrarCustos(canal.id, v.id, [esc.custo]);
    if (esc.indice >= 0) {
      const { data: atual } = await db.from("videos").select("metadados").eq("id", v.id).single();
      await db.from("videos").update({ metadados: { ...(atual?.metadados as object), playlist: lista[esc.indice] } }).eq("id", v.id);
    }
  } catch (e) {
    console.warn("playlist:", e instanceof Error ? e.message.slice(0, 150) : e);
  }
  if (!v.youtube_video_id) await guardarVoz(cofre, pasta, v.roteiro as Roteiro, v.voz).catch((e) => console.warn("  cópia da narração:", e instanceof Error ? e.message.slice(0, 200) : e));
  // Guarda imagens, narração, cenas montadas (uma correção refaz só as que mudarem) e o final.mp4, que sobe ao YouTube depois do OK.
  await limparPesados(pasta, "sobras");

  const { data: soma } = await db.from("custos").select("usd").eq("video_id", v.id);
  const total = (soma ?? []).reduce((a, x) => a + Number(x.usd), 0);
  if (v.youtube_video_id) {
    await avisar(
      `<b>Vídeo pronto:</b> ${h(meta.titulo)}\n${minutos} min, custo total ${usd(total)}.\nAssista e dê o OK para publicar.`,
      [
        [{ texto: "Assistir", url: yt.linkVideo(v.youtube_video_id) }],
        [{ texto: "Publicar na agenda", dados: `fa:${v.id}` }, { texto: "Rejeitar", dados: `fr:${v.id}` }],
      ],
    );
    return;
  }
  if (emConferencia) return;
  await avisar(
    `<b>Vídeo pronto para assistir:</b> ${h(meta.titulo)}\n${minutos} min, custo total ${usd(total)}.\n` +
      `${temPrevia ? "A prévia está no painel." : "A prévia não subiu; veja no painel."}${shorts.length ? ` ${shorts.length} Shorts prontos também.` : ""} Ele só vai ao YouTube quando você aprovar.`,
    [
      [{ texto: "Assistir no painel", url: linkPainel(`/painel/videos/${v.id}`) }],
      [{ texto: "Publicar na agenda", dados: `fa:${v.id}` }, { texto: "Rejeitar", dados: `fr:${v.id}` }],
    ],
  );
}

async function garantirBucketPrevias() {
  const { data } = await db.storage.getBucket("previas");
  if (!data) await db.storage.createBucket("previas", { public: false, fileSizeLimit: "50MB" });
}

/** A pasta de trabalho ainda tem a imagem de todas as cenas? */
async function temImagens(pasta: string, cenas: number) {
  const nomes = new Set(await fs.readdir(pasta).catch(() => [] as string[]));
  for (let i = 0; i < cenas; i++) if (!nomes.has(`cena-${String(i).padStart(3, "0")}.jpg`)) return false;
  return true;
}

async function temNarracao(pasta: string, cenas: number) {
  const nomes = new Set(await fs.readdir(pasta).catch(() => [] as string[]));
  for (let i = 0; i < cenas; i++) if (!nomes.has(`cena-${String(i).padStart(3, "0")}.mp3`)) return false;
  return true;
}

/**
 * Apaga o que é pesado e se refaz (montagem); fica o que custa dinheiro (imagens, narração, clipes de IA).
 * "sobras": só os arquivos de passagem. "final": também o final.mp4, se as cenas montadas estão guardadas (juntá-las leva
 * menos de 1 minuto). "animacoes": os vídeos das animações, que são o que mais pesa (8 dos 9,7 GB em 28/12); fica a marca de
 * cada um, e as cenas montadas continuam valendo. "tudo": também as cenas montadas.
 */
async function limparPesados(pasta: string, nivel: "sobras" | "final" | "animacoes" | "tudo") {
  const nomes = await fs.readdir(pasta).catch(() => [] as string[]);
  const temCenas = nomes.some((n) => /^clipe-\d+\.mp4\.chave$/.test(n));
  for (const n of nomes) {
    const sai =
      /^(video-mudo\.mp4|previa\.mp4|narracao\.wav|vinhetas\.wav|cena-\d+-pausa.*)$/.test(n) ||
      (/^final\.mp4/.test(n) && (nivel === "tudo" || (nivel === "final" && temCenas))) ||
      (/^clipe-\d+\./.test(n) && nivel === "tudo");
    if (sai) await fs.rm(path.join(pasta, n), { force: true });
  }
  if (nivel !== "animacoes" && nivel !== "tudo") return;
  for (const n of nomes.filter((x) => /^animacao-\d+\.mp4$/.test(x))) {
    const f = path.join(pasta, n);
    if (!nomes.includes(`${n}.marca`)) await fs.writeFile(`${f}.marca`, createHash("sha1").update(await fs.readFile(f)).digest("hex"));
    await fs.rm(f, { force: true });
  }
  // Os Shorts prontos estão no bucket "previas", e o envio baixa de lá.
  for (const n of await fs.readdir(path.join(pasta, "shorts")).catch(() => [] as string[])) if (/^short-.*\.mp4$/.test(n)) await fs.rm(path.join(pasta, "shorts", n), { force: true });
}

const nomeDaFala = (i: number) => `cena-${String(i).padStart(3, "0")}.mp3`;
const textosDaVoz = (r: Roteiro, voz: string | null) => r.cenas.map((c) => createHash("sha1").update(`${voz ?? ""}|${c.narracao}`).digest("hex"));

/** Cópia da narração (o que custa voz) fora da pasta de trabalho: em 24/12 o cache se perdeu e tudo foi gravado de novo. */
async function guardarVoz(cofre: string, pasta: string, r: Roteiro, voz: string | null) {
  if (!(await temNarracao(pasta, r.cenas.length))) return;
  await fs.writeFile(path.join(pasta, "voz.json"), JSON.stringify(textosDaVoz(r, voz)));
  const nomes = new Set(await fs.readdir(pasta));
  const arquivos = r.cenas.flatMap((_, i) => [nomeDaFala(i), `${nomeDaFala(i)}.tempos.json`]).filter((n) => nomes.has(n));
  const tar = path.join(pasta, "voz.tar.gz");
  await executarArquivo("tar", ["-czf", tar, "-C", pasta, "voz.json", ...arquivos]);
  const { error } = await db.storage.from("previas").upload(cofre, await fs.readFile(tar), { contentType: "application/gzip", upsert: true });
  await fs.rm(tar, { force: true });
  if (error) throw new Error(error.message);
}

/** Traz da cópia só as falas que faltam na pasta e cujo texto (e voz) é o mesmo. Devolve quantas voltaram. */
async function recuperarVoz(cofre: string, pasta: string, r: Roteiro, voz: string | null) {
  await fs.mkdir(pasta, { recursive: true });
  const nomes = new Set(await fs.readdir(pasta));
  const faltam = r.cenas.map((_, i) => i).filter((i) => !nomes.has(nomeDaFala(i)));
  if (!faltam.length) return 0;
  const { data } = await db.storage.from("previas").download(cofre);
  if (!data) return 0;
  const tmp = await fs.mkdtemp(path.join(pasta, "voz-"));
  try {
    await fs.writeFile(path.join(tmp, "voz.tar.gz"), Buffer.from(await data.arrayBuffer()));
    await executarArquivo("tar", ["-xzf", path.join(tmp, "voz.tar.gz"), "-C", tmp]);
    const guardados = JSON.parse(await fs.readFile(path.join(tmp, "voz.json"), "utf8")) as string[];
    const certos = textosDaVoz(r, voz);
    let n = 0;
    for (const i of faltam) {
      if (guardados[i] !== certos[i]) continue;
      for (const f of [`${nomeDaFala(i)}.tempos.json`, nomeDaFala(i)]) await fs.copyFile(path.join(tmp, f), path.join(pasta, f)).catch(() => {});
      n++;
    }
    return n;
  } finally {
    await fs.rm(tmp, { recursive: true, force: true });
  }
}

/**
 * Falas que faltam na pasta e que o ElevenLabs ainda guarda no histórico: baixa a mesma gravação (não gasta crédito) e mede o tempo
 * das palavras. Se alguma não estiver lá, só segue com `podeGravar`, para o vídeo aprovado não mudar de voz sem ninguém saber.
 */
async function falasDoHistorico(r: Roteiro, pasta: string, tp: Template, voz: Voz, prontas: Set<number>, podeGravar: boolean) {
  await fs.mkdir(pasta, { recursive: true });
  const nomes = new Set(await fs.readdir(pasta));
  const faltam = r.cenas.map((_, i) => i).filter((i) => !nomes.has(nomeDaFala(i)) && !prontas.has(i + 1));
  if (!faltam.length) return 0;
  let n = 0;
  const sem: number[] = [];
  try {
    const guardadas = await historicoElevenLabs();
    for (const i of faltam) {
      const f = path.join(pasta, nomeDaFala(i));
      const tomadas = guardadas.filter((x) => x.chave === chaveDaFala(r.cenas[i].narracao, tp.voz.pronuncias)).slice(0, 4);
      if (!tomadas.length) { sem.push(i + 1); continue; }
      // Mais de uma gravação da mesma fala: o app tinha ficado com a mais regular.
      let melhor = Infinity;
      for (const t of tomadas) {
        await fs.writeFile(`${f}.tomada`, await baixarGravacao(t.id));
        const salto = tomadas.length > 1 ? await saltoDeVoz(`${f}.tomada`) : 0;
        if (salto < melhor) { melhor = salto; await fs.rename(`${f}.tomada`, f); }
        await fs.rm(`${f}.tomada`, { force: true });
      }
      if (tomadas.length > 1) console.log(`  cena ${i + 1}: ${tomadas.length} gravações no histórico`);
      await voz.alinhar?.(f, r.cenas[i].narracao);
      n++;
    }
  } catch (e) {
    if (!podeGravar) throw e;
    console.warn("  histórico de voz:", e instanceof Error ? e.message.slice(0, 200) : e);
  }
  if (sem.length && !podeGravar) throw new Error(`remontagem: falas ${sem.join(", ")} não estão no histórico de voz`);
  return n;
}

/** Envia o final.mp4 ao YouTube (privado), põe na playlist do tema e define a capa. Devolve o id do vídeo. */
async function enviarAoYoutube(canalId: string, tp: Template, videoId: string, arquivo: string, meta: Metadados, capa: string | null, custos: Custo[], acesso: string) {
  const ytId = await yt.enviarVideo(acesso, arquivo, {
    titulo: meta.titulo,
    descricao: meta.descricao,
    tags: meta.tags,
    categoria: tp.seo.categoria_youtube,
    idioma: tp.idioma,
    sintetico: tp.qualidade.conteudo_sintetico,
  });
  await db.from("videos").update({ youtube_video_id: ytId }).eq("id", videoId);
  try {
    const escolhida = (meta as Metadados & { playlist?: { id: string; titulo: string } }).playlist;
    if (escolhida?.id) {
      await yt.adicionarNaPlaylist(acesso, escolhida.id, ytId);
      console.log(`  playlist: ${escolhida.titulo}`);
    } else {
      const lista = await yt.listarPlaylists(acesso);
      const esc = await escolherPlaylist(tp, criarProvedores(tp).llm, meta.titulo, meta.descricao.slice(0, 600), lista.map((p) => p.titulo));
      if (esc.custo) custos.push(esc.custo);
      if (esc.indice >= 0) {
        await yt.adicionarNaPlaylist(acesso, lista[esc.indice].id, ytId);
        console.log(`  playlist: ${lista[esc.indice].titulo}`);
      }
    }
  } catch (e) {
    console.warn("playlist:", e instanceof Error ? e.message.slice(0, 150) : e);
  }
  if (capa) {
    try {
      await yt.definirCapa(acesso, ytId, capa);
    } catch (e) {
      console.warn("capa:", e instanceof Error ? e.message.slice(0, 200) : e);
    }
  }
  // Quota do YouTube (grátis): videos.insert + thumbnails.set.
  custos.push({ provedor: "youtube", item: "envio + capa", usd: 0, quantidade: 51, unidade: "unidades de quota" });
  void canalId;
  return ytId;
}

// ---------------------------------------------------------------- 8. Publicação depois do OK
/**
 * Remonta o vídeo aprovado igual à prévia, com as mesmas peças da produção (desenhos com imagens reais, falas gravadas e
 * imagens escolhidas a dedo). Sem acervo: na hora de enviar não há pesquisa nova de imagens.
 */
async function remontarAprovado(canal: { template: Template }, v: { id: string; roteiro: unknown; metadados: unknown; voz: string | null; clipes: unknown }, pasta: string, progresso: (msg: string, pct?: number) => void) {
  const m = (v.metadados ?? {}) as { trilha?: Template["visual"]["trilha"]; final_segundos?: number; animacoes_sob_medida?: Record<number, { html: string; ideia: string }>; emocoes?: { texto: string; lista: Emocao[] } };
  // Trilha e final também são os da versão aprovada (os vídeos de antes de 25/12/2026 não têm essa marca).
  const { trilha = "antiga", final_segundos = 0 } = m;
  const aprovado = { ...canal.template, visual: { ...canal.template.visual, trilha, final_segundos } };
  return produzirVideo(aprovado, v.roteiro as Roteiro, { ...criarProvedores(canal.template, v.voz, v.clipes as never), acervo: undefined }, pasta, progresso, {
    htmls: m.animacoes_sob_medida,
    pedirNovas: false,
    curadoria: await lerCuradoria(v.id),
    desenhos: await lerDesenhos(v.id),
    emocoes: m.emocoes,
    // Os textos do vídeo já estão prontos: a IA não é chamada para escrevê-los de novo.
    metadados: MetadadosSchema.safeParse(v.metadados).data,
  });
}

/** O final.mp4 tem a mesma assinatura da prévia que o dono viu? */
async function igualAoAprovado(pasta: string) {
  const ler = (f: string) => fs.readFile(path.join(pasta, f), "utf8").catch(() => "");
  const [previa, final] = await Promise.all([ler("previa.chave"), ler("final.mp4.chave")]);
  return !!previa && previa === final;
}

/** Ensaio do envio (entrada "conferir" do worker): remonta os aprovados e diz se saem iguais à prévia. Não envia nada. */
async function conferirAprovados(prefixos: string[]) {
  const { data } = await db.from("videos").select("id, canal_id, status, youtube_video_id, roteiro, metadados, voz, clipes, publicar_em").in("status", ["publicando", "agendado", "publicado", "aguardando_ok"]).order("publicar_em");
  // "todos" são os aprovados que ainda vão subir; os outros só entram pelo id.
  for (const v of (data ?? []).filter((x) => (prefixos.includes("todos") && x.status === "publicando" && !x.youtube_video_id) || prefixos.some((p) => x.id.startsWith(p)))) {
    const pasta = path.join(PASTA, v.id);
    try {
      if (!(await temImagens(pasta, (v.roteiro as Roteiro).cenas.length))) {
        console.log(`CONFERE ${v.id.slice(0, 8)}: faltam imagens no cache`);
        continue;
      }
      const guardado = await fs.stat(path.join(pasta, "final.mp4")).then(() => true, () => false);
      const r = await remontarAprovado(await carregarCanal(v.canal_id), v, pasta, () => {});
      console.log(`CONFERE ${v.id.slice(0, 8)}: ${(await igualAoAprovado(pasta)) ? "igual à prévia aprovada" : "DIFERENTE da prévia aprovada"} (${r.duracaoTotal.toFixed(1)} s, final ${guardado ? "guardado" : "remontado"}, cenas montadas agora: ${r.refeitas.length})`);
    } catch (e) {
      console.log(`CONFERE ${v.id.slice(0, 8)}: erro: ${e instanceof Error ? e.message.slice(0, 200) : e}`);
    }
  }
}

async function tarefaPublicar(t: Tarefa) {
  const canal = await carregarCanal(t.canal_id);
  const { data: v } = await db.from("videos").select("id, titulo, status, publicar_em, youtube_video_id, roteiro, metadados, capa_caminho, voz, clipes").eq("id", t.video_id!).single();
  if (!v) throw new Error("Vídeo não encontrado");
  // Tarefa de envio esquecida na fila: sem o OK da versão atual (status "publicando") nada sobe ao YouTube.
  if (!v.youtube_video_id && v.status !== "publicando") return `envio ignorado: o vídeo está "${v.status}", sem aprovação para publicar`;
  // Agenda do app: o vídeo só sobe ao YouTube na véspera da estreia (o limite de envios do canal é por dia).
  // Envio antecipado (Jean, 30/12): sobe antes da véspera e fica agendado no YouTube para a mesma data de estreia.
  const antecipado = !!(v.metadados as { envio_antecipado?: boolean } | null)?.envio_antecipado;
  if (!antecipado && !v.youtube_video_id && v.status === "publicando" && v.publicar_em) {
    const envio = momentoDoEnvio(new Date(v.publicar_em));
    if (envio.getTime() - Date.now() > 2 * 3600e3) {
      await db.from("tarefas").insert({ tipo: "publicar", canal_id: t.canal_id, video_id: v.id, executar_apos: envio.toISOString() });
      return `envio remarcado para a véspera da estreia (${envio.toISOString().slice(0, 16)}Z)`;
    }
  }
  const { data: segredo } = await db.from("canais_segredos").select("youtube_refresh_token").eq("canal_id", canal.id).maybeSingle();
  if (!segredo?.youtube_refresh_token) throw new Error("Canal sem YouTube conectado");

  if (!v.youtube_video_id) {
    // Aprovado pela prévia: agora sim envia o arquivo completo ao YouTube.
    await conferirCanalYoutube(canal.template, segredo.youtube_refresh_token);
    const pasta = path.join(PASTA, v.id);
    const progresso = medidorDeProgresso(v.id);
    let arquivo = path.join(pasta, "final.mp4");
    const custos: Custo[] = [];
    if (!(await fs.stat(arquivo).then(() => true, () => false))) {
      if (!(await temImagens(pasta, (v.roteiro as Roteiro).cenas.length))) {
        // As imagens aprovadas se perderam: não envia uma versão que ninguém viu. Refaz e volta a esperar o OK (a data fica).
        await db.from("videos").update({ status: "produzindo", metadados: { ...((v.metadados ?? {}) as object), so_animacoes: true, manter_htmls: true, ...((await lerOriginais(v.id)) ? { remontar: "igual" } : { refazer_imagens: true }) } }).eq("id", v.id);
        await db.from("tarefas").insert({ tipo: "producao", canal_id: t.canal_id, video_id: v.id, executar_apos: "2000-01-01T00:00:00Z" });
        return "as imagens aprovadas se perderam do cache: vídeo refeito, à espera de novo OK";
      }
      // O arquivo se perdeu (cache do GitHub): remonta reaproveitando imagens e narração já pagas.
      const r = await remontarAprovado(canal, v, pasta, progresso);
      arquivo = r.video;
      custos.push(...r.custos);
    }
    if (!(await igualAoAprovado(pasta))) throw new Error("O arquivo montado não é igual à versão aprovada (a prévia do painel). Nada foi enviado ao YouTube.");
    progresso("Enviando ao YouTube", 95);
    let capa: string | null = null;
    if (v.capa_caminho) {
      const { data: blob } = await db.storage.from("capas").download(String(v.capa_caminho));
      if (blob) {
        capa = path.join(pasta, "capa-escolhida.jpg");
        await fs.writeFile(capa, Buffer.from(await blob.arrayBuffer()));
      }
    }
    const acesso = await yt.accessToken(segredo.youtube_refresh_token);
    v.youtube_video_id = await enviarAoYoutube(canal.id, canal.template, v.id, arquivo, v.metadados as Metadados, capa, custos, acesso);
    await registrarCustos(canal.id, v.id, custos);
    await limparPesados(pasta, "tudo");
    await db.storage.from("previas").remove([`${canal.id}/${v.id}.mp4`, `${canal.id}/${v.id}-antes.mp4`, `${canal.id}/${v.id}-voz.tar.gz`]);
    await db.from("videos").update({ progresso: null }).eq("id", v.id);
  }

  const fmt = (d: Date) => d.toLocaleString("pt-BR", { timeZone: canal.template.agenda.fuso, dateStyle: "short", timeStyle: "short" });
  // Numa nova tentativa (ex.: limite de envios nos Shorts), o vídeo longo já pode estar agendado: não agenda de novo.
  const { data: atual } = await db.from("videos").select("status, publicar_em").eq("id", v.id).single();
  let base: Date;
  if ((atual?.status === "agendado" || atual?.status === "publicado") && atual.publicar_em) {
    base = new Date(atual.publicar_em);
  } else {
    // Data escolhida pelo dono (gravada em publicar_em antes de aprovar) vale mais que a agenda automática;
    // se ela já passou (ex.: envio atrasou pelo limite do YouTube), publica na hora.
    const escolhida = atual?.status === "publicando" && atual.publicar_em ? new Date(atual.publicar_em) : null;
    let quando: Date | null;
    if (escolhida) quando = escolhida.getTime() - Date.now() < 3600e3 ? null : escolhida;
    else {
      const { data: outros } = await db.from("videos").select("publicar_em").eq("canal_id", canal.id).in("status", ["agendado", "publicado"]).not("publicar_em", "is", null);
      quando = proximoHorario(canal.template.agenda, (outros ?? []).map((o) => new Date(o.publicar_em)));
    }
    await conferirCanalYoutube(canal.template, segredo.youtube_refresh_token);
    await yt.publicar(await yt.accessToken(segredo.youtube_refresh_token), v.youtube_video_id, quando, canal.template.qualidade.conteudo_sintetico);
    await registrarCustos(canal.id, v.id, [{ provedor: "youtube", item: "publicação (videos.update)", usd: 0, quantidade: 50, unidade: "unidades de quota" }]);
    base = quando ?? new Date();
    await db.from("videos").update({ status: quando ? "agendado" : "publicado", publicar_em: base.toISOString() }).eq("id", v.id);
    await avisar(quando ? `Agendado para ${fmt(quando)}: ${h(v.titulo)}` : `Publicado agora: ${h(v.titulo)}\n${yt.linkVideo(v.youtube_video_id)}`);
    await excluirVersaoAnterior(v.id, v.youtube_video_id, segredo.youtube_refresh_token);
  }
  await enviarShorts(canal, v.id, v.youtube_video_id, base, segredo.youtube_refresh_token, fmt);
}

/**
 * Vídeo refeito: a versão nova já está no YouTube, então a antiga (privada, guardada em metadados.versao_anterior_youtube)
 * é excluída, a pedido do dono (canal limpo). Nunca exclui vídeo público nem o próprio vídeo novo.
 */
async function excluirVersaoAnterior(videoId: string, novoYt: string, refresh: string) {
  try {
    const { data } = await db.from("videos").select("metadados").eq("id", videoId).single();
    const m = (data?.metadados ?? {}) as { versao_anterior_youtube?: string; excluido_do_youtube?: string; versoes_antigas_youtube?: string[]; shorts?: InfoShort[] };
    const atuais = new Set([novoYt, ...(m.shorts ?? []).map((x) => x.youtube_id)]);
    // versoes_antigas_youtube: vídeo e Shorts de um envio desfeito (scripts/refazer-enviado.ts).
    const antigos = [m.excluido_do_youtube ? undefined : m.versao_anterior_youtube, ...(m.versoes_antigas_youtube ?? [])].filter((x): x is string => !!x && !atuais.has(x));
    if (!antigos.length) return;
    const acesso = await yt.accessToken(refresh);
    for (const it of await yt.situacao(acesso, antigos)) {
      if (it.status.privacyStatus !== "private") {
        console.log(`  versão anterior ${it.id} está ${it.status.privacyStatus}: não excluo`);
        continue;
      }
      await yt.excluir(acesso, it.id);
      console.log(`  versão anterior ${it.id} excluída do YouTube`);
    }
    await db.from("videos").update({ metadados: { ...m, versoes_antigas_youtube: undefined, excluido_do_youtube: new Date().toISOString() } }).eq("id", videoId);
  } catch (e) {
    console.warn("excluir versão anterior:", e instanceof Error ? e.message.slice(0, 160) : e);
  }
}

/** Envia os Shorts do vídeo: o animado sai 1 hora depois do longo (tempo de ligar o vídeo relacionado no Studio), os outros nos dias livres até a próxima estreia (1 Short por dia no canal). Retoma de onde parou. */
async function enviarShorts(canal: Canal, videoId: string, longo: string, base: Date, refresh: string, fmt: (d: Date) => string) {
  const { data: vv } = await db.from("videos").select("metadados").eq("id", videoId).single();
  const meta = vv?.metadados as (Metadados & { shorts?: InfoShort[] }) | null;
  const shorts = meta?.shorts ?? [];
  // Já no YouTube, mas sem data: a estreia foi suspensa para refazer só o vídeo longo (scripts/trocar-longo.ts).
  const suspenso = (s: InfoShort) => !!s.youtube_id && !s.publicar_em;
  if (!meta || !shorts.some((s) => !s.youtube_id || suspenso(s))) return;
  const tp = canal.template;
  const pasta = path.join(PASTA, videoId, "shorts");
  await fs.mkdir(pasta, { recursive: true });
  const acesso = await yt.accessToken(refresh);
  const feitos: string[] = [];
  const perdidos: number[] = [];
  // Shorts que o canal já tem no YouTube: dois não saem no mesmo horário.
  const { data: outros } = await db.from("videos").select("metadados").eq("canal_id", canal.id).in("status", ["publicando", "agendado", "publicado"]);
  const ocupados = (outros ?? []).flatMap((o) => (o.metadados as { shorts?: InfoShort[] } | null)?.shorts ?? []).filter((x) => x.youtube_id && x.publicar_em).map((x) => new Date(x.publicar_em!));
  const { data: prox } = await db.from("videos").select("publicar_em").eq("canal_id", canal.id).neq("id", videoId).not("status", "in", "(rejeitado,erro)").gt("publicar_em", base.toISOString()).order("publicar_em").limit(1);
  const livres = diasDosShorts(tp.agenda.fuso, base, prox?.[0]?.publicar_em ? new Date(prox[0].publicar_em) : null, horariosDosShorts(tp), ocupados);
  const guardados: number[] = [];
  for (const { short: s, dias: posicao } of ordemDosShorts(shorts)) {
    if (s.youtube_id && !suspenso(s)) continue;
    const dias = posicao === 0 ? 0 : livres.shift();
    if (dias === undefined) {
      guardados.push(s.n); // sem dia livre: o arquivo continua no app
      continue;
    }
    const caminho = `${canal.id}/${videoId}-short-${s.n}.mp4`;
    // O animado sai 1 hora depois do vídeo (Jean, 2/1/2027); se essa hora já passou, vai ao ar agora.
    const estreia = new Date(base.getTime() + 3600e3);
    const quando = dias === 0 ? (estreia.getTime() - Date.now() > 10 * 60_000 ? estreia : null) : horarioDoShort(tp.agenda.fuso, base, dias, horariosDosShorts(tp), ocupados);
    const dados: yt.DadosUpload = {
      titulo: s.titulo.slice(0, 95),
      descricao: `${s.descricao}\n\nVídeo completo: toque no link abaixo do nome do canal.\n\n#shorts #historiadobrasil #misterios`,
      tags: meta.tags,
      categoria: tp.seo.categoria_youtube,
      idioma: tp.idioma,
      sintetico: tp.qualidade.conteudo_sintetico,
    };
    let id = s.youtube_id;
    if (id) await yt.atualizarDados(acesso, id, dados); // a descrição passa a apontar para o vídeo longo novo
    else {
      let arquivo = path.join(pasta, `short-${s.n}.mp4`);
      if (!(await fs.stat(arquivo).then(() => true, () => false))) {
        const { data: blob } = await db.storage.from("previas").download(caminho);
        if (!blob) {
          console.warn(`Short ${s.n}: arquivo não encontrado, pulando`);
          perdidos.push(s.n);
          continue;
        }
        arquivo = path.join(pasta, `short-${s.n}-baixado.mp4`);
        await fs.writeFile(arquivo, Buffer.from(await blob.arrayBuffer()));
      }
      id = await yt.enviarVideo(acesso, arquivo, dados);
    }
    await yt.publicar(acesso, id, quando, tp.qualidade.conteudo_sintetico);
    s.youtube_id = id;
    s.publicar_em = (quando ?? new Date()).toISOString();
    ocupados.push(new Date(s.publicar_em));
    await db.from("videos").update({ metadados: { ...meta, shorts } }).eq("id", videoId);
    await db.storage.from("previas").remove([caminho]);
    await registrarCustos(canal.id, videoId, [{ provedor: "youtube", item: `Short ${s.n} (envio + agendamento)`, usd: 0, quantidade: 51, unidade: "unidades de quota" }]);
    feitos.push(`${fmt(quando ?? new Date())}: ${h(s.titulo)}`);
  }
  await fs.rm(pasta, { recursive: true, force: true });
  if (guardados.length) console.log(`Shorts guardados no app, sem dia livre: ${guardados.join(", ")}`);
  if (perdidos.length) await avisar(`<b>Atenção:</b> ${perdidos.length === 1 ? "o Short" : "os Shorts"} ${perdidos.join(", ")} de ${h(meta.titulo)} não foram enviados: o arquivo não existe mais e precisa ser refeito.`);
  if (feitos.length) await avisar(`<b>Shorts agendados</b> (${feitos.length}):\n${feitos.join("\n")}`);
}

const TAREFAS: Record<string, (t: Tarefa) => Promise<void | string>> = {
  gerar_ideias: tarefaGerarIdeias,
  roteiro: tarefaRoteiro,
  producao: tarefaProducao,
  publicar: tarefaPublicar,
};

async function executar(t: Tarefa) {
  console.log(`> tarefa ${t.id} ${t.tipo} (tentativa ${t.tentativas})`);
  try {
    const resumo = await TAREFAS[t.tipo](t);
    await db.from("tarefas").update({ status: "feita", erro: resumo ? JSON.stringify({ resumo }) : null, atualizado_em: new Date().toISOString() }).eq("id", t.id);
    console.log(`  ok`);
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    console.error(`  erro: ${msg}`);
    if (/daily free allocation|neurons/i.test(msg)) {
      // Cota grátis diária da Cloudflare acabou: espera a renovação (00:00 UTC) sem gastar tentativa.
      const amanha = new Date();
      amanha.setUTCHours(24, 5, 0, 0);
      await db
        .from("tarefas")
        .update({ status: "pendente", tentativas: Math.max(0, t.tentativas - 1), erro: msg.slice(0, 2000), executar_apos: amanha.toISOString(), atualizado_em: new Date().toISOString() })
        .eq("id", t.id);
      if (t.video_id) {
        await db.from("videos").update({ progresso: { etapa: "Pausado: acabou a cota grátis de imagens de hoje. Continua sozinho às 21h (Brasília)", pct: null, inicio: new Date().toISOString() } }).eq("id", t.video_id);
      }
      await avisar("A cota grátis diária de imagens da Cloudflare acabou. A produção continua sozinha depois das 21h (Brasília), aproveitando o que já foi feito.");
      return;
    }
    if (/credit balance is too low/i.test(msg)) {
      // Acabou o crédito da API da Anthropic: espera 1 h sem gastar tentativa (continua sozinho quando houver crédito).
      await db
        .from("tarefas")
        .update({ status: "pendente", tentativas: Math.max(0, t.tentativas - 1), erro: msg.slice(0, 2000), executar_apos: new Date(Date.now() + 3600_000).toISOString(), atualizado_em: new Date().toISOString() })
        .eq("id", t.id);
      if (t.video_id) {
        await db.from("videos").update({ progresso: { etapa: "Pausado: acabou o crédito da API da Anthropic (Claude). Continua sozinho depois da recarga", pct: null, inicio: new Date().toISOString() } }).eq("id", t.video_id);
      }
      await avisar("Acabou o crédito da API da Anthropic (Claude). Recarregue em console.anthropic.com > Billing; o app continua sozinho em até 1 hora.");
      return;
    }
    if (/Google OAuth:.*(expired|revoked|invalid_grant)/i.test(msg)) {
      // A conexão com o YouTube venceu (a cada 7 dias, com o app do Google em modo de teste): espera a reconexão sem gastar tentativa.
      await db
        .from("tarefas")
        .update({ status: "pendente", tentativas: Math.max(0, t.tentativas - 1), erro: msg.slice(0, 2000), executar_apos: new Date(Date.now() + 1800_000).toISOString(), atualizado_em: new Date().toISOString() })
        .eq("id", t.id);
      if (t.video_id) {
        await db.from("videos").update({ progresso: { etapa: "Vídeo pronto, aguardando: a conexão com o YouTube venceu. Toque em Reconectar YouTube, em Canais", pct: null, inicio: new Date().toISOString() } }).eq("id", t.video_id);
      }
      await avisar("A conexão do app com o YouTube venceu. Abra Painel > Canais > Reconectar YouTube; o envio continua sozinho depois.", [[{ texto: "Abrir Canais", url: linkPainel("/painel/canais") }]]);
      return;
    }
    if (/uploadLimitExceeded|exceeded the number of videos/i.test(msg)) {
      // Limite diário de envios do canal no YouTube: o vídeo está pronto; tenta de novo quando a leva de envios mais antiga
      // completar 24 h (ideia do Jean, confere com as recusas de 22 a 24/12), sem gastar tentativa.
      let envios: Date[] = [];
      try {
        const { data: s } = await db.from("canais_segredos").select("youtube_refresh_token").eq("canal_id", t.canal_id).maybeSingle();
        if (s?.youtube_refresh_token) envios = await yt.enviosRecentes(await yt.accessToken(s.youtube_refresh_token));
      } catch (e) {
        console.warn("horários dos envios:", e instanceof Error ? e.message.slice(0, 150) : e);
      }
      const depois = proximaVagaDeEnvio(envios);
      await db
        .from("tarefas")
        .update({ status: "pendente", tentativas: Math.max(0, t.tentativas - 1), erro: msg.slice(0, 2000), executar_apos: depois.toISOString(), atualizado_em: new Date().toISOString() })
        .eq("id", t.id);
      const hora = depois.toLocaleTimeString("pt-BR", { timeZone: "America/Sao_Paulo", hour: "2-digit", minute: "2-digit" });
      if (t.video_id) {
        await db.from("videos").update({ progresso: { etapa: `Vídeo pronto, aguardando o YouTube: o canal atingiu o limite de envios do dia. Tenta de novo às ${hora} (Brasília)`, pct: null, inicio: new Date().toISOString() } }).eq("id", t.video_id);
      }
      await avisar(`O YouTube recusou o envio: o canal atingiu o limite diário de vídeos enviados. O vídeo está pronto e o app tenta de novo sozinho às ${hora} (Brasília).`);
      return;
    }
    const desistir = t.tentativas >= t.max_tentativas;
    const espera = new Date(Date.now() + 2 ** t.tentativas * 60_000);
    await db
      .from("tarefas")
      .update({ status: desistir ? "falhou" : "pendente", erro: msg.slice(0, 2000), executar_apos: espera.toISOString(), atualizado_em: new Date().toISOString() })
      .eq("id", t.id);
    if (desistir) {
      if (t.video_id) await db.from("videos").update({ status: "erro", erro: msg.slice(0, 2000) }).eq("id", t.video_id);
      await avisar(`<b>Falhou</b> (${t.tipo}) depois de ${t.tentativas} tentativas:\n${h(msg.slice(0, 600))}`, t.video_id ? [[{ texto: "Abrir no painel", url: linkPainel(`/painel/videos/${t.video_id}`) }]] : []);
    }
  }
}

/** Mantém um estoque mínimo de pautas em cada canal ativo, para nunca faltar o que aprovar. */
async function reporPautas() {
  const { data: canais } = await db.from("canais").select("id, template").eq("ativo", true);
  for (const c of canais ?? []) {
    if (validarTemplate(c.template).qualidade.roteiro_na_conversa) continue; // pautas também são feitas na conversa (Jean, 30/12)
    const { count } = await db.from("ideias").select("id", { count: "exact", head: true }).eq("canal_id", c.id).eq("status", "nova");
    if ((count ?? 0) < 3) await pedirPautas(c.id, db);
  }
}

const dormir = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function limparTrabalhosAntigos() {
  const nomes = await fs.readdir(PASTA).catch(() => [] as string[]);
  for (const n of nomes) {
    const p = path.join(PASTA, n);
    const info = await fs.stat(p).catch(() => null);
    if (info?.isDirectory() && Date.now() - info.mtimeMs > 21 * 24 * 3600 * 1000) await fs.rm(p, { recursive: true, force: true });
    // Depois de 3 dias sai só a montagem: imagens e narração ficam, para o vídeo aprovado poder ser remontado igual na véspera da estreia.
    else if (info?.isDirectory() && Date.now() - info.mtimeMs > 3 * 24 * 3600 * 1000) await limparPesados(p, "tudo");
  }
}

/**
 * O cache do GitHub aceita 10 GB por repositório: acima disso ele apaga tudo, inclusive a cópia recém-salva (aconteceu em
 * 24/12: narrações e imagens de todos os vídeos se perderam). O vídeo montado é o que pesa e se refaz igual com o que fica,
 * então só guardam o final.mp4 os vídeos que estreiam primeiro, até o limite.
 */
const LIMITE_PASTA = 4.5 * 1024 ** 3;
async function tamanho(p: string): Promise<number> {
  const info = await fs.lstat(p).catch(() => null);
  if (!info?.isDirectory()) return info?.size ?? 0;
  return (await Promise.all((await fs.readdir(p)).map((n) => tamanho(path.join(p, n))))).reduce((a, b) => a + b, 0);
}
async function caberNoCache() {
  const ids = (await fs.readdir(PASTA).catch(() => [] as string[])).filter((n) => /^[0-9a-f-]{36}$/.test(n));
  if (!ids.length) return;
  const { data, error } = await db.from("videos").select("id, status, publicar_em, youtube_video_id").in("id", ids);
  if (error) throw new Error(`sem o banco não sei o que é aprovado, então não limpo: ${error.message.slice(0, 200)}`);
  const quando = new Map((data ?? []).map((v) => [v.id as string, v.youtube_video_id ? Infinity : v.publicar_em ? new Date(v.publicar_em).getTime() : Infinity]));
  let total = await tamanho(PASTA);
  const antes = total;
  // Da estreia mais distante (e dos já enviados) para a mais próxima. Primeiro sai o final.mp4 de quem tem as cenas montadas
  // (é a mesma coisa em dobro); só se ainda não couber saem as cenas.
  // Os aprovados saem por último (vão ao YouTube como foram vistos), e antes deles os mexidos há pouco, que podem ter correção.
  const aprovado = new Set((data ?? []).filter((v) => v.status === "publicando").map((v) => v.id as string));
  const mexido = new Map(await Promise.all(ids.map(async (id) => [id, (await fs.stat(path.join(PASTA, id))).mtimeMs] as const)));
  const guardar = (id: string) => (aprovado.has(id) ? 2 : quando.get(id) !== Infinity && Date.now() - (mexido.get(id) ?? 0) < 3 * 3600_000 ? 1 : 0);
  ids.sort((a, b) => guardar(a) - guardar(b) || (quando.get(b) ?? Infinity) - (quando.get(a) ?? Infinity) || 0);
  // O que já está no YouTube não será remontado: sai toda a montagem, mesmo com espaço de sobra.
  const enviado = new Set((data ?? []).filter((v) => v.youtube_video_id).map((v) => v.id as string));
  for (const id of ids.filter((x) => enviado.has(x))) {
    const cheio = await tamanho(path.join(PASTA, id));
    await limparPesados(path.join(PASTA, id), "tudo");
    total -= cheio - (await tamanho(path.join(PASTA, id)));
  }
  for (const nivel of ["final", "animacoes", "tudo"] as const) {
    for (const id of ids) {
      if (total <= LIMITE_PASTA) break;
      const p = path.join(PASTA, id);
      const cheio = await tamanho(p);
      await limparPesados(p, nivel);
      const saiu = cheio - (await tamanho(p));
      total -= saiu;
      if (saiu) console.log(`  ${id.slice(0, 8)}: saiu ${(saiu / 1024 ** 3).toFixed(2)} GB (${{ final: "vídeo final, cenas guardadas", animacoes: "vídeos das animações", tudo: "montagem inteira" }[nivel]})`);
    }
  }
  const gb = (x: number) => (x / 1024 ** 3).toFixed(1);
  console.log(`Pasta de trabalho: ${gb(antes)} GB${total < antes ? `, reduzida para ${gb(total)} GB` : ""} (${ids.length} vídeos)`);
  if (total > 8 * 1024 ** 3) await avisar(`Atenção: a pasta de trabalho está com ${gb(total)} GB, perto do limite de 10 GB do cache, mesmo depois da limpeza automática. Avise o Claude.`);
}

/** Vídeos ainda não enviados cuja narração só existe na pasta de trabalho ganham a cópia. */
async function guardarVozes() {
  const ids = (await fs.readdir(PASTA).catch(() => [] as string[])).filter((n) => /^[0-9a-f-]{36}$/.test(n));
  if (!ids.length) return;
  const { data } = await db.from("videos").select("id, canal_id, roteiro, voz, metadados").in("id", ids).is("youtube_video_id", null).not("roteiro", "is", null);
  for (const v of data ?? []) {
    // Texto trocado e ainda não gravado: a voz da pasta não é a deste roteiro.
    const m = (v.metadados ?? {}) as { do_zero?: boolean; regravar?: number[]; ordem_das_cenas?: number[] };
    if (m.do_zero || m.regravar?.length || m.ordem_das_cenas) continue;
    const nome = `${v.id}-voz.tar.gz`;
    const { data: lista, error } = await db.storage.from("previas").list(v.canal_id, { search: nome });
    if (error || lista?.some((x) => x.name === nome) || !(await temNarracao(path.join(PASTA, v.id), (v.roteiro as Roteiro).cenas.length))) continue;
    await guardarVoz(`${v.canal_id}/${nome}`, path.join(PASTA, v.id), v.roteiro as Roteiro, v.voz);
    console.log(`  ${v.id.slice(0, 8)}: narração copiada para fora da pasta`);
  }
}

/** Dispara outra execução do workflow (o GITHUB_TOKEN pode disparar workflow_dispatch). */
async function chamarNovaRodada() {
  const repo = process.env.GITHUB_REPOSITORY;
  const token = process.env.GITHUB_TOKEN;
  if (!repo || !token) return;
  const r = await fetch(`https://api.github.com/repos/${repo}/actions/workflows/worker.yml/dispatches`, {
    method: "POST",
    headers: { authorization: `Bearer ${token}`, accept: "application/vnd.github+json" },
    body: JSON.stringify({ ref: "main", inputs: { agora: "false" } }),
  });
  console.log(`Tempo da rodada esgotado: nova rodada ${r.ok ? "chamada" : `não chamada (${r.status})`}.`);
}

async function principal() {
  // Só leva as narrações da pasta para o armazenamento (workflow "reserva"); não mexe na fila.
  if (process.argv.includes("--guardar-vozes")) return guardarVozes();
  // Banco recusando (ex.: limite da Supabase, 30/12): sem saber o que é aprovado, nada da pasta pode ser limpo e nada roda.
  const { error: semBanco } = await db.from("canais").select("id").limit(1);
  if (semBanco) {
    console.warn(`Banco indisponível, a rodada não mexe em nada: ${semBanco.message.slice(0, 300)}`);
    return;
  }
  await limparTrabalhosAntigos();
  await guardarVozes().catch((e) => console.warn("cópia das narrações:", e instanceof Error ? e.message.slice(0, 200) : e));
  await caberNoCache().catch((e) => console.warn("limpar pasta:", e));
  console.log(`Worker iniciado (${UMA_VEZ ? "uma vez" : "contínuo"}). Pasta de trabalho: ${PASTA}`);
  // Status certo no app: vídeo agendado cuja estreia já passou está no ar.
  const { data: noAr } = await db.from("videos").update({ status: "publicado" }).eq("status", "agendado").lt("publicar_em", new Date().toISOString()).select("id");
  if (noAr?.length) console.log(`  ${noAr.length} vídeo(s) agendado(s) que já estrearam marcados como publicados.`);
  if (process.argv.includes("--agora")) {
    // Rodada manual: tarefas pendentes que estavam esperando (nova tentativa ou cota) rodam já.
    // Envios ao YouTube marcados para a véspera da estreia (agenda do app) continuam esperando.
    // Mantém a ordem em que elas estavam marcadas.
    const agora = Date.now();
    const { data } = await db.from("tarefas").select("id").eq("status", "pendente").neq("tipo", "publicar").gt("executar_apos", new Date(agora).toISOString()).order("executar_apos").order("id");
    for (const [k, t] of (data ?? []).entries()) await db.from("tarefas").update({ executar_apos: new Date(agora - (data!.length - k) * 1000).toISOString() }).eq("id", t.id).eq("status", "pendente");
    if (data?.length) console.log(`  ${data.length} tarefa(s) adiantada(s) para agora.`);
  }
  // No GitHub Actions só roda um worker por vez (concurrency "worker"): o que estiver "rodando" ficou órfão
  // de uma rodada interrompida. Libera já em vez de esperar a trava de 90 min (o trabalho feito está no cache).
  if (process.env.GITHUB_ACTIONS === "true" && !process.env.WORKER_LOCAL_TAMBEM) {
    const { data: soltas } = await db.from("tarefas").update({ travada_ate: new Date().toISOString() }).eq("status", "rodando").select("id");
    if (soltas?.length) console.log(`  ${soltas.length} tarefa(s) de rodada interrompida liberada(s).`);
  }
  const conferir = process.argv.find((a) => a.startsWith("--conferir="))?.slice("--conferir=".length);
  if (conferir) await conferirAprovados(conferir.split(",").map((x) => x.trim()).filter(Boolean));
  const inicioRodada = Date.now();
  let ultimaReposicao = 0;
  for (;;) {
    if (Date.now() - ultimaReposicao > 30 * 60_000) {
      await reporPautas().catch((e) => console.warn("reporPautas:", e));
      ultimaReposicao = Date.now();
    }
    // Limite de tempo do GitHub: depois de 70 min não começa outra tarefa; chama uma rodada nova para continuar.
    if (UMA_VEZ && process.env.GITHUB_ACTIONS === "true" && Date.now() - inicioRodada > 70 * 60_000) {
      const { count } = await db.from("tarefas").select("id", { count: "exact", head: true }).eq("status", "pendente").lte("executar_apos", new Date().toISOString());
      if (count) await chamarNovaRodada();
      break;
    }
    const { data, error } = await db.rpc("pegar_tarefa");
    if (error) throw new Error(`Fila: ${error.message}`);
    const tarefa = (data as Tarefa[] | null)?.[0];
    if (tarefa) {
      await executar(tarefa);
      // Depois de cada tarefa, e não só no fim: se a rodada for interrompida, a pasta que se salva já cabe no cache.
      if (process.env.GITHUB_ACTIONS === "true") await caberNoCache().catch((e) => console.warn("limpar pasta:", e));
      continue;
    }
    if (UMA_VEZ) break;
    await dormir(20_000);
  }
  await caberNoCache().catch((e) => console.warn("limpar pasta:", e));
  console.log("Fila vazia, saindo.");
}

// Sai na hora: uma conexão esquecida aberta prendeu a rodada (e a fila inteira) por meia hora em 28/12.
principal().then(
  () => process.exit(0),
  (e) => {
    console.error(e);
    process.exit(1);
  },
);
