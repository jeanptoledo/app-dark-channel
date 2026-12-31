/**
 * Material para montar uma amostra de abertura fora do vídeo: o começo da prévia, as imagens limpas das cenas pedidas e o
 * tempo de cada palavra da introdução. Só lê; não muda nada no vídeo. Sai no log em base64 (linhas "ARQ nome base64").
 * Com um arquivo de templates/amostras/, também grava as falas dele com a voz do canal (gasta crédito de voz) e manda o
 * desenho sob medida da abertura e a narração da 1ª cena, sem guardar nada no banco.
 * Com segundos = 0, em vez do começo manda só o som do vídeo inteiro (som-0.mp3) e o dos Shorts (som-1.mp3 em diante).
 * Uso: npx tsx scripts/amostra-abertura.ts 14dec2c7 40 2,14,40 [abertura-tupi]   (id, segundos do começo, cenas a partir de 1)
 */
import { execFileSync } from "node:child_process";
import { existsSync } from "node:fs";
import fs from "node:fs/promises";
import path from "node:path";
import { supabaseServico } from "../src/lib/core/banco";
import type { Template } from "../src/lib/core/template";
import { criarProvedores } from "../src/lib/provedores";
import { imagemCloudflare } from "../src/lib/provedores/imagem";

const db = supabaseServico();
const [p = "", seg = "40", cenas = "", falas = ""] = process.argv.slice(2);
const { data: vs } = await db.from("videos").select("id, canal_id, voz, metadados").gte("id", `${p}-0000-0000-0000-000000000000`).lte("id", `${p}-ffff-ffff-ffff-ffffffffffff`).limit(1);
const v = vs?.[0];
if (!v) throw new Error("vídeo não encontrado");
// Só baixa a prévia quando ela é usada: até 50 MB de tráfego da Supabase por rodada.
const { data: blob, error } = falas ? { data: null, error: null } : await db.storage.from("previas").download(`${v.canal_id}/${v.id}.mp4`);
if (!blob && !falas) console.log(`SEM PREVIA ${error?.message ?? ""} (vídeo já enviado?)`);
const ff = (...a: string[]) => execFileSync("ffmpeg", ["-y", "-loglevel", "error", ...a]);
const enviar = async (nome: string, f: string) => {
  for (const parte of (await fs.readFile(f)).toString("base64").match(/.{1,4000}/g) ?? []) console.log(`ARQ ${nome} ${parte}`);
};
if (seg === "0") {
  for (const n of [0, 1, 2, 3, 4]) {
    const { data } = await db.storage.from("previas").download(`${v.canal_id}/${v.id}${n ? `-short-${n}` : ""}.mp4`);
    if (!data) { console.log(`SEM SOM ${n}`); continue; }
    await fs.writeFile("/tmp/som.mp4", Buffer.from(await data.arrayBuffer()));
    ff("-i", "/tmp/som.mp4", "-vn", "-ac", "1", "-ar", "22050", "-b:a", "48k", "/tmp/som.mp3");
    await enviar(`som-${n}.mp3`, "/tmp/som.mp3");
  }
} else if (blob) {
  await fs.writeFile("/tmp/previa.mp4", Buffer.from(await blob.arrayBuffer()));
  ff("-i", "/tmp/previa.mp4", "-t", seg, "-vf", "scale=1280:-2", "-c:v", "libx264", "-preset", "veryfast", "-crf", "23", "-c:a", "aac", "-b:a", "160k", "/tmp/comeco.mp4");
  await enviar("comeco.mp4", "/tmp/comeco.mp4");
}

const pasta = path.join("saida", v.id);
const nomes = await fs.readdir(pasta).catch(() => [] as string[]);
console.log(`PASTA ${nomes.length} arquivos`);
for (const f of nomes.filter((x) => /^(cena-00[0-5].*|titulo)\.(mp3|wav)$/.test(x)).sort()) {
  console.log(`DUR ${f} ${execFileSync("ffprobe", ["-v", "error", "-show_entries", "format=duration", "-of", "csv=p=0", path.join(pasta, f)]).toString().trim()}`);
}
for (const f of nomes.filter((x) => /^cena-00[0-4]\.mp3\.tempos\.json$/.test(x)).sort()) console.log(`TEMPOS ${f} ${(await fs.readFile(path.join(pasta, f), "utf8")).replace(/\s+/g, " ")}`);
for (const c of cenas.split(",").filter(Boolean).map(Number)) {
  const f = path.join(pasta, `cena-${String(c - 1).padStart(3, "0")}.jpg`);
  if (!nomes.includes(path.basename(f))) { console.log(`SEM IMAGEM ${c}`); continue; }
  ff("-i", f, "-vf", "scale='min(1600,iw)':-2", "-q:v", "4", "/tmp/c.jpg");
  await enviar(`c${c}.jpg`, "/tmp/c.jpg");
  const som = f.replace(/jpg$/, "mp3");
  if (!nomes.includes(path.basename(som))) continue;
  await enviar(`c${c}.mp3`, som);
  console.log(`TEMPOS c${c} ${(await fs.readFile(`${som}.tempos.json`, "utf8").catch(() => "[]")).replace(/\s+/g, " ")}`);
}

if (falas) {
  const { falas: textos, imagens = [] } = JSON.parse(await fs.readFile(path.join("templates/amostras", `${path.basename(falas)}.json`), "utf8")) as { falas: string[]; imagens?: { nome: string; prompt: string; estilo?: string; modelo?: string }[] };
  const { data: canal } = await db.from("canais").select("template").eq("id", v.canal_id).single();
  const { voz } = criarProvedores(canal!.template as Template, v.voz as string | null, false);
  // Imagens de teste (ou definitivas, para guardar em templates/acervos/img), com estilo e modelo próprios.
  const t = canal!.template as Template;
  await Promise.all(imagens.map(async (i) => {
    try {
      const c = await imagemCloudflare({ ...t, visual: { ...t.visual, modelo: i.modelo ?? t.visual.modelo, estilo: i.estilo ?? t.visual.estilo } }).gerar(i.prompt, `/tmp/${i.nome}.jpg`);
      ff("-i", `/tmp/${i.nome}.jpg`, "-q:v", "3", `/tmp/${i.nome}-ok.jpg`);
      console.log(`CUSTO imagem ${i.nome} US$ ${c.usd.toFixed(3)}`);
    } catch (e) {
      console.log(`SEM imagem ${i.nome}: ${e instanceof Error ? e.message : e}`);
    }
  }));
  for (const i of imagens) if (existsSync(`/tmp/${i.nome}-ok.jpg`)) await enviar(`${i.nome}.jpg`, `/tmp/${i.nome}-ok.jpg`);
  let usd = 0;
  for (const [k, texto] of textos.entries()) {
    const f = `/tmp/fala-${k + 1}.mp3`;
    const c = await voz.sintetizar(texto, f);
    usd += c.usd;
    await enviar(`fala-${k + 1}.mp3`, f);
    console.log(`TEMPOS fala-${k + 1} ${(await fs.readFile(`${f}.tempos.json`, "utf8")).replace(/\s+/g, " ")}`);
  }
  console.log(`CUSTO voz US$ ${usd.toFixed(3)}`);
  if (textos.length && nomes.includes("cena-000.mp3")) await enviar("cena-1.mp3", path.join(pasta, "cena-000.mp3"));
  if (textos.length) for (const [k, d] of Object.entries((v.metadados as { animacoes_sob_medida?: Record<string, { html: string }> } | null)?.animacoes_sob_medida ?? {})) {
    await fs.writeFile("/tmp/d.html", d.html);
    await enviar(`desenho-${Number(k) + 1}.html`, "/tmp/d.html");
  }
}
