import { createHash } from "node:crypto";
import fs from "node:fs/promises";
import path from "node:path";
import { z } from "zod";
import type { Llm } from "../provedores/llm";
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

/** O Haiku escolhe trechos de cenas seguidas que funcionam sozinhos como Shorts (20 a 58 s). */
export async function planejarShorts(t: Template, llm: Llm, roteiro: Roteiro, duracoes: number[]) {
  const prompt = `Escolha ${t.shorts.quantidade} trechos deste vídeo para virar YouTube Shorts verticais (de ${MIN} a ${MAX} segundos cada).
Cada trecho é uma sequência de cenas SEGUIDAS e precisa funcionar sozinho, para quem nunca viu o vídeo:
- a primeira frase já prende (um fato surpreendente, uma pergunta, um mistério), sem depender do que veio antes;
- conta um momento completo e termina com curiosidade ou revelação forte;
- nada da introdução que lista os capítulos ("Neste vídeo vamos contar...") nem da chamada final do canal;
- prefira os momentos mais surpreendentes e variados; os trechos não podem se sobrepor.
Some as durações para ficar entre ${MIN} e ${MAX} s. Gancho e título devem ser honestos: nada de prometer o que o trecho não mostra.

Título do vídeo: ${roteiro.titulo}
${roteiro.cenas.map((c, i) => `[${i + 1}] (${duracoes[i].toFixed(1)} s) ${c.narracao}`).join("\n")}`;
  const { dados, custo } = await llm.gerar({ tarefa: "rapido", sistema: `Você edita Shorts para o canal de YouTube "${t.nome}" (${t.idioma}).`, prompt, schema: PlanoSchema, maxTokens: 8000 });

  const usados = new Set<number>();
  const planos: Omit<InfoShort, "n">[] = [];
  for (const s of dados.shorts) {
    let a = Math.max(0, s.cena_inicio - 1);
    let b = Math.min(roteiro.cenas.length - 1, Math.max(a, s.cena_fim - 1));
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
export async function produzirShorts(t: Template, llm: Llm, roteiro: Roteiro, pasta: string, progresso: (m: string) => void, prontos?: InfoShort[]) {
  const custos: Custo[] = [];
  const n = roteiro.cenas.length;
  const audios = roteiro.cenas.map((_, i) => path.join(pasta, `cena-${nome(i)}.mp3`));
  const imagens = roteiro.cenas.map((_, i) => path.join(pasta, `cena-${nome(i)}.jpg`));
  const duracoes = await Promise.all(audios.map((a) => duracao(a).catch(() => 0)));
  if (!n || duracoes.some((d) => d <= 0)) return { shorts: [] as InfoShort[], arquivos: [] as string[], custos };

  let planos: (Omit<InfoShort, "n"> & { n?: number })[] = prontos ?? [];
  if (!prontos) {
    const p = await planejarShorts(t, llm, roteiro, duracoes);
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
    const total = idx.reduce((x, i) => x + duracoes[i], 0);
    const mudo = `${base}-mudo.mp4`;
    const narracao = `${base}-narracao.wav`;
    let clipes: string[] = [];
    let animado = false;
    if (k < t.shorts.animados) {
      try {
        progresso(`Short ${n} animado do começo ao fim (Opus)`);
        let t0 = 0;
        const trechos = idx.map((i) => {
          const a = roteiro.cenas[i].animacao;
          const x = { ini: t0, fim: t0 + duracoes[i], narracao: roteiro.cenas[i].narracao, dados: a ? { tipo: a.tipo, titulo: a.titulo, pontos: a.pontos, eventos: a.eventos, trecho: a.trecho, destaque: a.destaque } : undefined };
          t0 = x.fim;
          return x;
        });
        const r = await animacaoDeShort(t, llm, plano.titulo, trechos, total, coresDaAnimacao(roteiro.direcao_arte) as unknown as Record<string, string>);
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
      clipes = await emParalelo(idx, 2, async (i, j) => {
        const f = `${base}-cena-${nome(i)}.mp4`;
        await clipeDaCena(imagens[i], duracoes[i], f, LARG, ALT, j, "zoom-lento");
        return f;
      });
      await concatenar(clipes, mudo);
    }
    await juntarAudios(idx.map((i) => audios[i]), narracao);

    // Legendas grandes (4 palavras), mais o gancho fixo no topo e a chamada no fim.
    const tempos = await Promise.all(idx.map((i) => fs.readFile(`${audios[i]}.tempos.json`, "utf8").then((x) => JSON.parse(x) as { ini: number; fim: number }[], () => undefined)));
    let ini = 0;
    const blocos = idx.map((i, j) => {
      const bl = { texto: roteiro.cenas[i].narracao, inicio: ini, duracao: duracoes[i], palavras: tempos[j] };
      ini += duracoes[i];
      return bl;
    });
    const legendas = `${base}.ass`;
    await escreverLegendas(blocos, legendas, LARG, ALT);
    const fim = Math.max(0, total - 3.5);
    const ass = (await fs.readFile(legendas, "utf8"))
      .replace(/(Style: Padrao,[^\n]*\n)/, `$1Style: Topo,DejaVu Sans,66,&H004AB8E0,&H004AB8E0,&H64000000,&H64000000,-1,0,0,0,100,100,0,0,3,14,0,8,70,70,230,1\n`)
      .trimEnd() +
      `\nDialogue: 1,${tempo(0)},${tempo(total)},Topo,,0,0,0,,${limpar(plano.gancho)}` +
      `\nDialogue: 1,${tempo(fim)},${tempo(total)},Padrao,,0,0,0,,{\\an5${animado ? "\\pos(540,1450)" : ""}\\fs58}Vídeo completo no canal\n`;
    await fs.writeFile(legendas, ass);

    const musica = await escolherMusica(t, roteiro.titulo, pasta, Math.max(total, 60));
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
  const h = createHash("sha1").update(JSON.stringify({ v: 1, cenas: s.cenas, gancho: s.gancho, textos: roteiro.cenas.slice(s.cenas[0], s.cenas[1] + 1).map((c) => c.narracao) }));
  for (let i = s.cenas[0]; i <= s.cenas[1]; i++) for (const x of ["jpg", "mp3"]) h.update(await fs.readFile(path.join(pasta, `cena-${nome(i)}.${x}`)).catch(() => Buffer.alloc(0)));
  return h.digest("hex");
}

function tempo(s: number) {
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const seg = (s % 60).toFixed(2).padStart(5, "0");
  return `${h}:${String(m).padStart(2, "0")}:${seg}`;
}
const limpar = (x: string) => x.replace(/[{}\\\n]/g, " ").trim();
