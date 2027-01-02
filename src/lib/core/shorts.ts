import { createHash } from "node:crypto";
import fs from "node:fs/promises";
import path from "node:path";
import { z } from "zod";
import type { Llm } from "../provedores/llm";
import type { Voz } from "../provedores/voz";
import { coresDaAnimacao, dadosDoMapa, renderizarAnimacao } from "./animacoes";
import { animacaoDeShort } from "./etapas";
import { revisarDesenho } from "./ortografia";
import { emParalelo, escolherMusica } from "./producao";
import { clipeDaCena, concatenar, duracao, escreverLegendas, juntarAudios, montarFinal } from "./render";
import type { Template } from "./template";
import type { Custo, Roteiro } from "./tipos";

/** Um Short cortado do vídeo longo (guardado em videos.metadados.shorts). */
export type InfoShort = {
  n: number;
  titulo: string;
  descricao: string;
  gancho: string;
  cenas: [number, number];
  segundos: number;
  /** Animado do começo ao fim (Opus), em vez de imagens com zoom. */
  animado?: boolean;
  /** Abertura com o mistério (teste): frase gravada só para o Short, dita antes do trecho, e a imagem pronta do primeiro quadro. */
  abertura?: { frase: string; imagem: string };
  youtube_id?: string;
  publicar_em?: string;
};

const PlanoSchema = z.object({
  shorts: z.array(
    z.object({
      cena_inicio: z.number().int().describe("Primeira cena do trecho (número da lista)"),
      cena_fim: z.number().int().describe("Última cena do trecho, inclusive"),
      gancho: z.string().describe("Frase curta no topo da tela, até 45 caracteres, que dá vontade de assistir"),
      titulo: z.string().describe("Título do Short no YouTube, até 70 caracteres, sem hashtags"),
      descricao: z.string().describe("Uma ou duas frases para a descrição"),
    }),
  ),
});

const MIN = 20;
const MAX = 58;
const LARG = 1080;
const ALT = 1920;
const nome = (i: number) => String(i).padStart(3, "0");

/** Imagem da cena no Short: a escolhida à mão, senão o quadro do desenho do vídeo longo, senão a imagem da cena. */
async function imagemDoShort(pasta: string, i: number) {
  const base = path.join(pasta, `cena-${nome(i)}`);
  const origem = await fs.readFile(`${base}.jpg.acervo`, "utf8").catch(() => "");
  if (origem.startsWith("curada:")) return `${base}.jpg`;
  const temQuadro = await fs.stat(`${base}.quadro.jpg`).then((x) => x.size > 0, () => false);
  return temQuadro ? `${base}.quadro.jpg` : `${base}.jpg`;
}

/**
 * O Haiku escolhe trechos de cenas seguidas que funcionam sozinhos como Shorts (20 a 58 s).
 * `segredo`: cena (a partir de 1) em que a resposta do vídeo começa; as cenas dela em diante nem entram na lista.
 */
export async function planejarShorts(t: Template, llm: Llm, roteiro: Roteiro, duracoes: number[], segredo?: number) {
  const cenas = segredo ? roteiro.cenas.slice(0, segredo - 1) : roteiro.cenas;
  const prompt = `Escolha ${t.shorts.quantidade} trechos deste vídeo para virar YouTube Shorts verticais (de ${MIN} a ${MAX} segundos cada).
Cada trecho é uma sequência de cenas SEGUIDAS e precisa funcionar sozinho, para quem nunca viu o vídeo:
- a primeira frase já traz o fato mais estranho, sem depender do que veio antes; data e mapa só depois de 3 segundos;
- entrega própria: conta um fato completo (o que é estranho, por que é estranho e o desfecho do trecho). Quem não clicar em nada
  sai sabendo algo novo. Não é trailer nem finge que o trecho ficou pela metade;
- termina com a pergunta maior, que fica para o vídeo completo;
- NUNCA use o trecho que responde à pergunta central do vídeo nem o que mostra a revelação do final, e não os entregue no gancho,
  no título ou na descrição: o Short existe para a pessoa querer ver a resposta no vídeo completo;
- nada da introdução que lista os capítulos ("Neste vídeo vamos contar...") nem da chamada final do canal;
- prefira os momentos mais surpreendentes e variados; os trechos não podem se sobrepor.
Some as durações para ficar entre ${MIN} e ${MAX} s. Gancho e título devem ser honestos: nada de prometer o que o trecho não mostra.

Título do vídeo: ${roteiro.titulo}
${cenas.map((c, i) => `[${i + 1}] (${duracoes[i].toFixed(1)} s) ${c.narracao}`).join("\n")}`;
  const { dados, custo } = await llm.gerar({ tarefa: "rapido", sistema: `Você edita Shorts para o canal de YouTube "${t.nome}" (${t.idioma}).`, prompt, schema: PlanoSchema, maxTokens: 8000 });

  const usados = new Set<number>();
  const planos: Omit<InfoShort, "n">[] = [];
  for (const s of dados.shorts) {
    let a = Math.max(0, s.cena_inicio - 1);
    let b = Math.min(cenas.length - 1, Math.max(a, s.cena_fim - 1));
    const soma = () => duracoes.slice(a, b + 1).reduce((x, y) => x + y, 0);
    while (soma() > MAX && b > a) b--;
    while (soma() > MAX && a < b) a++;
    if (soma() < MIN || soma() > MAX + 2) continue;
    if (Array.from({ length: b - a + 1 }, (_, k) => a + k).some((i) => usados.has(i))) continue;
    for (let i = a; i <= b; i++) usados.add(i);
    planos.push({ titulo: s.titulo.trim().slice(0, 95), descricao: s.descricao.trim(), gancho: s.gancho.trim().slice(0, 60), cenas: [a, b], segundos: Math.round(soma()) });
    if (planos.length >= t.shorts.quantidade) break;
  }
  return { planos, custo };
}

/**
 * Monta os Shorts verticais com o que o vídeo longo já gerou (imagens, narração por cena e tempos das palavras):
 * imagem com zoom lento, legenda grande palavra a palavra, gancho fixo no topo, trilha baixa e chamada para o vídeo completo.
 * Os primeiros `shorts.animados` são animados do começo ao fim pelo Opus (se falhar, ficam com as imagens).
 * `prontos`: Shorts já escolhidos, para refazer com o mesmo trecho, título e gancho.
 */
export async function produzirShorts(t: Template, llm: Llm, roteiro: Roteiro, pasta: string, progresso: (m: string) => void, prontos?: InfoShort[], voz?: Voz, segredo?: number) {
  const custos: Custo[] = [];
  const n = roteiro.cenas.length;
  const audios = roteiro.cenas.map((_, i) => path.join(pasta, `cena-${nome(i)}.mp3`));
  const imagens = await Promise.all(roteiro.cenas.map((_, i) => imagemDoShort(pasta, i)));
  const duracoes = await Promise.all(audios.map((a) => duracao(a).catch(() => 0)));
  if (!n || duracoes.some((d) => d <= 0)) return { shorts: [] as InfoShort[], arquivos: [] as string[], custos };

  let planos: (Omit<InfoShort, "n"> & { n?: number })[] = prontos ?? [];
  if (!prontos) {
    const p = await planejarShorts(t, llm, roteiro, duracoes, segredo);
    planos = p.planos;
    custos.push(p.custo);
  }
  const dir = path.join(pasta, "shorts");
  await fs.mkdir(dir, { recursive: true });
  const shorts: InfoShort[] = [];
  const arquivos: string[] = [];
  for (const [k, plano] of planos.entries()) {
    progresso(`Shorts (${k + 1} de ${planos.length})`);
    const [a, b] = plano.cenas;
    const idx = Array.from({ length: b - a + 1 }, (_, j) => a + j);
    const n = plano.n ?? k + 1;
    const base = path.join(dir, `short-${n}`);
    const falas = idx.map((i) => ({ texto: roteiro.cenas[i].narracao, audio: audios[i], imagem: imagens[i], duracao: duracoes[i], animacao: roteiro.cenas[i].animacao }));
    if (plano.abertura && voz) {
      // O nome leva o texto: mudou a frase, grava de novo; refazer só o desenho não gasta voz.
      const audio = path.join(dir, `abertura-${createHash("sha1").update(plano.abertura.frase).digest("hex").slice(0, 10)}.mp3`);
      if (!(await fs.stat(audio).then((x) => x.size > 0, () => false))) custos.push(await voz.sintetizar(plano.abertura.frase, audio));
      falas.unshift({ texto: plano.abertura.frase, audio, imagem: imagens[a], duracao: await duracao(audio), animacao: undefined });
    }
    const total = falas.reduce((x, f) => x + f.duracao, 0);
    const mudo = `${base}-mudo.mp4`;
    const narracao = `${base}-narracao.wav`;
    let clipes: string[] = [];
    let animado = false;
    if (k < t.shorts.animados) {
      try {
        progresso(`Short ${n} animado do começo ao fim (Opus)`);
        let t0 = 0;
        const trechos = falas.map((f) => {
          const a = f.animacao;
          const x = { ini: t0, fim: t0 + f.duracao, narracao: f.texto, dados: a ? { tipo: a.tipo, titulo: a.titulo, pontos: a.pontos, eventos: a.eventos, trecho: a.trecho, destaque: a.destaque } : undefined };
          t0 = x.fim;
          return x;
        });
        const r = await animacaoDeShort(t, llm, plano.titulo, trechos, total, coresDaAnimacao(roteiro.direcao_arte) as unknown as Record<string, string>, plano.abertura?.imagem);
        const revisado = await revisarDesenho(llm, r.dados.html);
        custos.push(r.custo, ...revisado.custos);
        const mundo = await dadosDoMapa();
        const html = revisado.html.replace(/<head[^>]*>/i, (m) => `${m}<script>window.MUNDO=${mundo};</script>`);
        await renderizarAnimacao({ tipo: "ficha", titulo: plano.titulo, pontos: [], eventos: [], trecho: "", destaque: "", fonte: "" }, total, mudo, LARG, ALT, roteiro.direcao_arte, html);
        animado = true;
      } catch (e) {
        console.warn(`Short ${n} animado falhou, fica com as imagens: ${e instanceof Error ? e.message.slice(0, 200) : e}`);
      }
    }
    if (!animado) {
      clipes = await emParalelo(falas, 2, async (fala, j) => {
        const f = `${base}-cena-${nome(j)}.mp4`;
        await clipeDaCena(fala.imagem, fala.duracao, f, LARG, ALT, j, "zoom-lento");
        return f;
      });
      await concatenar(clipes, mudo);
    }
    await juntarAudios(falas.map((f) => f.audio), narracao);

    // Legendas grandes (4 palavras), mais o gancho fixo no topo e a chamada no fim.
    const tempos = await Promise.all(falas.map((f) => fs.readFile(`${f.audio}.tempos.json`, "utf8").then((x) => JSON.parse(x) as { ini: number; fim: number }[], () => undefined)));
    let ini = 0;
    const blocos = falas.map((f, j) => {
      const bl = { texto: f.texto, inicio: ini, duracao: f.duracao, palavras: tempos[j] };
      ini += f.duracao;
      return bl;
    });
    const legendas = `${base}.ass`;
    await escreverLegendas(blocos, legendas, LARG, ALT);
    const fim = Math.max(0, total - 3.5);
    const ass = (await fs.readFile(legendas, "utf8"))
      .replace(/(Style: Padrao,[^\n]*\n)/, `$1Style: Topo,DejaVu Sans,66,&H004AB8E0,&H004AB8E0,&H64000000,&H64000000,-1,0,0,0,100,100,0,0,3,14,0,8,70,70,230,1\n`)
      .trimEnd() +
      `\nDialogue: 1,${tempo(0)},${tempo(total)},Topo,,0,0,0,,${limpar(plano.gancho)}` +
      `\nDialogue: 1,${tempo(fim)},${tempo(total)},Padrao,,0,0,0,,{\\an5\\pos(540,1450)\\fs50}A história completa está no link abaixo\n`;
    await fs.writeFile(legendas, ass);

    const musica = await musicaDoShort(t, roteiro, pasta, total);
    const destino = `${base}.mp4`;
    await montarFinal({ video: mudo, narracao, destino, legendas, musica, volumeMusica: t.visual.volume_musica, duracao: total });
    if (!process.env.MANTER_SHORTS) for (const f of [...clipes, mudo, narracao]) await fs.rm(f, { force: true });
    shorts.push({ ...plano, n, segundos: Math.round(total), animado: animado || undefined });
    arquivos.push(destino);
  }
  return { shorts, arquivos, custos };
}

/** Tudo o que entra num Short com imagens (trecho, textos, imagens e narração): igual ao guardado, não precisa montar de novo. */
export async function assinaturaDoShort(roteiro: Roteiro, pasta: string, s: InfoShort) {
  const h = createHash("sha1").update(JSON.stringify({ v: 1, cenas: s.cenas, gancho: s.gancho, ...(s.abertura ? { abertura: s.abertura.frase } : {}), textos: roteiro.cenas.slice(s.cenas[0], s.cenas[1] + 1).map((c) => c.narracao) }));
  for (let i = s.cenas[0]; i <= s.cenas[1]; i++) for (const x of [await imagemDoShort(pasta, i), path.join(pasta, `cena-${nome(i)}.mp3`)]) h.update(await fs.readFile(x).catch(() => Buffer.alloc(0)));
  return h.digest("hex");
}

function tempo(s: number) {
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const seg = (s % 60).toFixed(2).padStart(5, "0");
  return `${h}:${String(m).padStart(2, "0")}:${seg}`;
}
const limpar = (x: string) => x.replace(/[{}\\\n]/g, " ").trim();

/** Arco curto: suspense, drama no meio e revelação no fim (só nas trilhas que seguem a cena). */
const musicaDoShort = (t: Template, roteiro: Roteiro, pasta: string, total: number) =>
  escolherMusica(t, roteiro.titulo, pasta, total, 0, [{ ini: 0, emocao: "suspense" }, { ini: total * 0.38, emocao: "drama" }, { ini: total * 0.7, emocao: "revelacao" }]);

/** Troca só a música de um Short pronto: a imagem é copiada como está e o som é refeito com a mesma narração. */
export async function trocarMusicaDoShort(t: Template, roteiro: Roteiro, pasta: string, s: InfoShort, pronto: string, destino: string) {
  const falas = Array.from({ length: s.cenas[1] - s.cenas[0] + 1 }, (_, j) => path.join(pasta, `cena-${nome(s.cenas[0] + j)}.mp3`));
  if (s.abertura) falas.unshift(path.join(pasta, "shorts", `abertura-${createHash("sha1").update(s.abertura.frase).digest("hex").slice(0, 10)}.mp3`));
  const total = (await Promise.all(falas.map((a) => duracao(a)))).reduce((a, b) => a + b, 0);
  const antes = await duracao(pronto);
  if (Math.abs(antes - total) > 0.6) throw new Error(`a narração tem ${total.toFixed(1)} s e o Short, ${antes.toFixed(1)} s`);
  const narracao = `${destino}-narracao.wav`;
  await juntarAudios(falas, narracao);
  await montarFinal({ video: pronto, narracao, destino, musica: await musicaDoShort(t, roteiro, pasta, total), volumeMusica: t.visual.volume_musica, duracao: total, copiarVideo: true });
  await fs.rm(narracao, { force: true });
}
