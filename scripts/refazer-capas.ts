/**
 * Troca o texto das capas (miniaturas) e, se o vídeo já está no YouTube, envia a capa nova.
 * Fundo: o da produção (cache do worker) ou, se sumiu, uma imagem nova da IA com o prompt da capa.
 * Uso: npx tsx scripts/refazer-capas.ts "542195b0=Cinco toneladas de ferro;bb5049ed=Diários que sumiram"
 */
import fs from "node:fs/promises";
import path from "node:path";
import { supabaseServico } from "../src/lib/core/banco";
import { montarCapa } from "../src/lib/core/render";
import { validarTemplate } from "../src/lib/core/template";
import type { Metadados, Roteiro } from "../src/lib/core/tipos";
import { fundosDasCapas } from "../src/lib/core/producao";
import * as yt from "../src/lib/integracoes/youtube";
import { criarProvedores } from "../src/lib/provedores";

const pares = (process.argv[2] ?? "").split(";").map((x) => [x.slice(0, x.indexOf("=")), x.slice(x.indexOf("=") + 1).trim()]).filter(([a, b]) => a && b);
const db = supabaseServico();
const PASTA = path.resolve(process.env.PASTA_TRABALHO || "saida");
const existe = (f: string) => fs.stat(f).then(() => true, () => false);
const tokens = new Map<string, string>();

for (const [prefixo, texto] of pares) {
  const { data: vs } = await db.from("videos").select("id, canal_id, titulo, metadados, roteiro, youtube_video_id, canais(template)").gte("id", `${prefixo}-0000-0000-0000-000000000000`).lte("id", `${prefixo}-ffff-ffff-ffff-ffffffffffff`).limit(1);
  const v = vs?.[0];
  if (!v) { console.log("não achei", prefixo); continue; }
  const tp = validarTemplate((v.canais as unknown as { template: unknown }).template);
  const meta = v.metadados as Metadados;
  const tmp = path.join(PASTA, "capas-novas", v.id);
  await fs.rm(tmp, { recursive: true, force: true });
  await fs.mkdir(tmp, { recursive: true });
  let fundo = path.join(PASTA, v.id, "capa-fundo.jpg");
  if (!(await existe(fundo))) {
    fundo = path.join(tmp, "fundo.jpg");
    await criarProvedores(tp).imagem.gerar(`${meta.prompt_capa}. ${tp.capa.estilo}`, fundo);
    console.log(prefixo, "fundo novo da IA (o da produção não estava no cache)");
  }
  // Refaz TODAS as opções com o texto novo, com os mesmos fundos da produção (1ª = imagem real da história, se houver).
  const roteiro = v.roteiro as Roteiro | null;
  const fundos = await fundosDasCapas(path.join(PASTA, v.id), roteiro?.cenas.length ?? 0, fundo, tp.capa.variacoes);
  const estilo = { moldura: tp.capa.moldura, fonte: tp.capa.fonte, corTexto: tp.capa.cor_texto, corDestaque: tp.capa.cor_destaque };
  const opcoes: string[] = [];
  for (const [k, f] of fundos.entries()) {
    const destino = path.join(tmp, k === 0 ? "capa.jpg" : `capa-${k + 1}.jpg`);
    await montarCapa(f, texto, destino, estilo);
    opcoes.push(destino);
  }
  const capa = opcoes[0];
  const caminho = `${v.canal_id}/${v.id}.jpg`;
  await db.storage.from("capas").upload(caminho, await fs.readFile(capa), { contentType: "image/jpeg", upsert: true });
  for (const [k, extra] of opcoes.slice(1).entries()) await db.storage.from("capas").upload(`${v.canal_id}/${v.id}-${k + 2}.jpg`, await fs.readFile(extra), { contentType: "image/jpeg", upsert: true });
  const sobras = [2, 3, 4].filter((k) => k > opcoes.length).map((k) => `${v.canal_id}/${v.id}-${k}.jpg`);
  if (sobras.length) await db.storage.from("capas").remove(sobras);
  console.log(prefixo, `${opcoes.length} opção(ões) de miniatura${fundos[0] !== fundo ? " (1ª com imagem real)" : ""}`);
  await db.from("videos").update({ metadados: { ...meta, texto_capa: texto }, capa_caminho: caminho }).eq("id", v.id);
  let yts = "ainda não está no YouTube (vai com a capa nova)";
  if (v.youtube_video_id) {
    let acesso = tokens.get(v.canal_id);
    if (!acesso) {
      const { data: s } = await db.from("canais_segredos").select("youtube_refresh_token").eq("canal_id", v.canal_id).maybeSingle();
      acesso = await yt.accessToken(s!.youtube_refresh_token);
      tokens.set(v.canal_id, acesso);
    }
    try {
      await yt.definirCapa(acesso, v.youtube_video_id, capa);
      yts = "capa trocada no YouTube";
    } catch (e) {
      yts = `YouTube recusou a capa: ${e instanceof Error ? e.message.slice(0, 160) : e}`;
    }
  }
  console.log(`${prefixo} "${texto}": ${yts}`);
}
