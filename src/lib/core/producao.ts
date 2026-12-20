import fs from "node:fs/promises";
import path from "node:path";
import type { Provedores } from "../provedores";
import { gerarMetadados } from "./etapas";
import { clipeDaCena, concatenar, duracao, escreverLegendas, juntarAudios, montarCapa, montarFinal, trilhaSintetica } from "./render";
import { dimensoes, type Template } from "./template";
import type { Custo, Metadados, Roteiro } from "./tipos";

export type ResultadoProducao = {
  video: string;
  capa: string;
  metadados: Metadados;
  duracaoTotal: number;
  custos: Custo[];
};

/** Roda `fn` em todos os itens com no máximo `limite` ao mesmo tempo (as APIs limitam chamadas simultâneas). */
async function emParalelo<T, R>(itens: T[], limite: number, fn: (item: T, i: number) => Promise<R>): Promise<R[]> {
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
  progresso: (msg: string) => void = () => {},
): Promise<ResultadoProducao> {
  await fs.mkdir(pasta, { recursive: true });
  const { largura, altura } = dimensoes(t);
  const custos: Custo[] = [];
  const existe = (f: string) => fs.stat(f).then((s) => s.size > 0, () => false);

  progresso(`Narração de ${roteiro.cenas.length} cenas`);
  const audios = await emParalelo(roteiro.cenas, 3, async (cena, i) => {
    const f = path.join(pasta, `cena-${String(i).padStart(3, "0")}.mp3`);
    if (!(await existe(f))) custos.push(await p.voz.sintetizar(cena.narracao, f));
    return f;
  });
  const duracoes = await Promise.all(audios.map(duracao));

  progresso("Imagens das cenas");
  const imagens = await emParalelo(roteiro.cenas, 3, async (cena, i) => {
    const f = path.join(pasta, `cena-${String(i).padStart(3, "0")}.jpg`);
    if (!(await existe(f))) custos.push(await p.imagem.gerar(cena.imagem, f));
    return f;
  });

  progresso("Montagem das cenas");
  const clipes = await emParalelo(imagens, 2, async (img, i) => {
    const f = path.join(pasta, `clipe-${String(i).padStart(3, "0")}.mp4`);
    if (!(await existe(f))) await clipeDaCena(img, duracoes[i], f, largura, altura, i, t.visual.movimento);
    return f;
  });

  const videoMudo = path.join(pasta, "video-mudo.mp4");
  const narracao = path.join(pasta, "narracao.wav");
  await concatenar(clipes, videoMudo);
  await juntarAudios(audios, narracao);

  let legendas: string | undefined;
  if (t.visual.legendas) {
    legendas = path.join(pasta, "legendas.ass");
    let inicio = 0;
    const blocos = roteiro.cenas.map((c, i) => {
      const b = { texto: c.narracao, inicio, duracao: duracoes[i] };
      inicio += duracoes[i];
      return b;
    });
    await escreverLegendas(blocos, legendas, largura, altura);
  }

  progresso("Vídeo final");
  const video = path.join(pasta, "final.mp4");
  const total = duracoes.reduce((a, b) => a + b, 0);
  const musica = await escolherMusica(t, roteiro.titulo, pasta, total);
  if (musica) progresso(`Trilha: ${path.basename(musica)}`);
  await montarFinal({ video: videoMudo, narracao, destino: video, legendas, musica, volumeMusica: t.visual.volume_musica, duracao: total });

  progresso("Título, descrição e capa");
  const m = await gerarMetadados(t, p.llm, roteiro, duracoes);
  custos.push(m.custo);
  const fundoCapa = path.join(pasta, "capa-fundo.jpg");
  if (!(await existe(fundoCapa))) custos.push(await p.imagem.gerar(`${m.metadados.prompt_capa}. ${t.capa.estilo}`, fundoCapa));
  const capa = path.join(pasta, "capa.jpg");
  await montarCapa(fundoCapa, m.metadados.texto_capa, capa);

  return { video, capa, metadados: m.metadados, duracaoTotal: duracoes.reduce((a, b) => a + b, 0), custos };
}

/** Música do vídeo: o arquivo do template, uma faixa sorteada da pasta (fixa por título) ou a trilha sintética. */
async function escolherMusica(t: Template, titulo: string, pasta: string, duracao: number): Promise<string | undefined> {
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
  const destino = path.join(pasta, "trilha.mp3");
  if (!(await fs.stat(destino).then((s) => s.size > 0, () => false))) await trilhaSintetica(duracao, destino);
  return destino;
}
