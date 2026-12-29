/**
 * Corrige trechos de poucas cenas de um vídeo pronto e ainda não enviado, sem reescrever o roteiro. A próxima montagem
 * (reproduzir:ID:animacoes ou :short) grava de novo só o áudio das cenas em que a narração mudou.
 * Aceita também { "cena": 67, "ano": "1959", "fonte": ... } para o ano que aparece no alto da tela.
 * { "cena": 16, "sem_ficha": true, "fonte": ... } tira o nome que aparece sobre a imagem.
 * "mesmo_som": true corrige só a escrita (legenda e telas) e guarda o áudio; "desenho": [["de","para"]] troca textos que só existem no desenho.
 * Correções em templates/correcoes/<8 primeiros do id>.json: [{ "cena": 32, "de": "trecho atual", "para": "trecho novo", "fonte": "https://..." }]
 * "de" vale para a narração e para os textos da animação da cena, e precisa existir exatamente como está no roteiro.
 * Uso: npx tsx scripts/corrigir-cenas.ts 0841a83d[:aplicar]   (sem "aplicar", só mostra o que mudaria)
 *   0841a83d:retencao[:aplicar] usa templates/correcoes/0841a83d.retencao.json; no workflow, "ID,ID:retencao" faz vários vídeos
 */
import fs from "node:fs/promises";
import { z } from "zod";
import { mesmoDesenho } from "../src/lib/core/producao";
import { supabaseServico } from "../src/lib/core/banco";
import type { Roteiro } from "../src/lib/core/tipos";

const [p = "", ...resto] = (process.argv[2] ?? "").trim().split(":");
const modo = resto.at(-1) ?? "";
const lote = resto[0] && resto[0] !== "aplicar" ? `.${resto[0].replace(/[^\w-]/g, "")}` : "";
if (!/^[0-9a-f]{8}$/.test(p)) throw new Error("Informe os 8 primeiros caracteres do id do vídeo");
const correcoes = z.array(z.object({ cena: z.number().int().min(1), de: z.string().min(1).optional(), para: z.string().optional(), mesmo_som: z.boolean().optional().describe("só muda a escrita (ágil no lugar de ajil): o áudio gravado continua valendo"), desenho: z.array(z.tuple([z.string().min(1), z.string()])).optional().describe("trocas só no desenho do Opus da cena"), sem_ficha: z.boolean().optional().describe("tira o nome (ficha) que aparece sobre a imagem da cena"), ano: z.string().optional().describe("ano na linha do tempo do alto da tela; vazio tira"), fonte: z.string().min(1) })).parse(JSON.parse(await fs.readFile(`templates/correcoes/${p}${lote}.json`, "utf8")));
const db = supabaseServico();
const { data: vs } = await db.from("videos").select("id, titulo, status, youtube_video_id, roteiro, metadados").gte("id", `${p}-0000-0000-0000-000000000000`).lte("id", `${p}-ffff-ffff-ffff-ffffffffffff`).limit(1);
const v = vs?.[0];
if (!v) throw new Error("vídeo não encontrado");
// Montagem marcada que ainda não começou: a correção entra na mesma passada, sem montar o vídeo duas vezes.
const { data: rodando } = await db.from("tarefas").select("id").eq("video_id", v.id).eq("status", "rodando");
const naFila = v.status === "produzindo" && (v.metadados as { em_conferencia?: boolean } | null)?.em_conferencia === true && !rodando?.length;
if (v.youtube_video_id || (!naFila && !["aguardando_roteiro", "aguardando_ok", "publicando"].includes(v.status))) throw new Error(`status ${v.status}: só corrijo roteiro pronto ou vídeo ainda não enviado`);

const roteiro = v.roteiro as Roteiro;
const meta = (v.metadados ?? {}) as Record<string, unknown>;
const regravar = new Set<number>((meta.regravar as number[] | undefined) ?? []);
const trocar = (x: unknown, de: string, para: string): unknown =>
  typeof x === "string" ? x.replaceAll(de, para) : Array.isArray(x) ? x.map((y) => trocar(y, de, para)) : x && typeof x === "object" ? Object.fromEntries(Object.entries(x).map(([k, y]) => [k, trocar(y, de, para)])) : x;
// Animação sob medida guardada no vídeo: o mesmo trecho muda no desenho pronto, sem pedir outro ao Opus.
const desenhos = { ...((meta.animacoes_sob_medida as Record<string, { html: string; ideia: string; chave?: string }> | undefined) ?? {}) };
let faltam = 0;
for (const c of correcoes) {
  const cena = roteiro.cenas[c.cena - 1];
  if (!cena) throw new Error(`cena ${c.cena} não existe`);
  // Só o ano da linha do tempo do alto da tela (campo "ano" da cena), sem mexer no texto.
  if (c.ano !== undefined && c.ano !== (cena.ano ?? "")) {
    console.log(`COR cena ${c.cena}: ano na tela "${cena.ano ?? ""}" vira "${c.ano}"`);
    cena.ano = c.ano;
  }
  if (c.sem_ficha && cena.animacao?.tipo === "ficha") {
    console.log(`COR cena ${c.cena}: sai o nome "${cena.animacao.titulo}" da tela`);
    delete cena.animacao;
  }
  if (c.de === undefined || c.para === undefined) continue;
  const narracao = cena.narracao.replaceAll(c.de, c.para);
  const animacao = trocar(cena.animacao, c.de, c.para) as typeof cena.animacao;
  // nome do capítulo (aparece na tela e na descrição): muda em todas as cenas do mesmo capítulo
  const capitulo = cena.capitulo, novoCapitulo = capitulo?.replaceAll(c.de, c.para);
  if (capitulo && novoCapitulo && novoCapitulo !== capitulo) {
    for (const x of roteiro.cenas) if (x.capitulo === capitulo) x.capitulo = novoCapitulo;
    console.log(`COR capítulo "${capitulo}" vira "${novoCapitulo}"`);
    if (narracao === cena.narracao && JSON.stringify(animacao) === JSON.stringify(cena.animacao)) continue;
  }
  const mudouTexto = narracao !== cena.narracao;
  const mudouAnimacao = JSON.stringify(animacao) !== JSON.stringify(cena.animacao);
  if (!mudouTexto && !mudouAnimacao) {
    if (c.para && JSON.stringify(cena).includes(JSON.stringify(c.para).slice(1, -1))) {
      console.log(`COR cena ${c.cena}: já aplicada`);
      continue;
    }
    faltam++;
    console.log(`COR cena ${c.cena}: NÃO ACHEI "${c.de}" em: ${cena.narracao} | ano na tela: ${cena.ano || "-"}`);
    continue;
  }
  if (mudouTexto && !c.mesmo_som) regravar.add(c.cena - 1);
  if (cena.ano && c.ano === undefined && c.de.includes(cena.ano) && !narracao.includes(cena.ano)) cena.ano = c.para.match(/\b1[0-9]{3}\b|\b20[0-9]{2}\b/)?.[0] ?? "";
  const desenho = desenhos[c.cena - 1];
  if (mudouAnimacao && desenho && mesmoDesenho(desenho.chave ?? "", JSON.stringify(cena.animacao))) {
    desenhos[c.cena - 1] = { ...desenho, html: desenho.html.replaceAll(c.de, c.para), chave: JSON.stringify(animacao) };
    console.log(`COR cena ${c.cena}: ${desenho.html.split(c.de).length - 1} troca(s) no desenho do Opus`);
  }
  console.log(`COR cena ${c.cena}${mudouTexto ? (c.mesmo_som ? " (mesmo áudio)" : " (regrava)") : ""}${mudouAnimacao ? " (animação)" : ""}: ${narracao}${mudouAnimacao ? ` | ${JSON.stringify(animacao)}` : ""}`);
  roteiro.cenas[c.cena - 1] = { ...cena, narracao, animacao };
  for (const [de, para] of c.desenho ?? []) {
    const d = desenhos[c.cena - 1];
    if (!d?.html.includes(de)) { faltam++; console.log(`COR cena ${c.cena}: NÃO ACHEI no desenho "${de}"`); continue; }
    desenhos[c.cena - 1] = { ...d, html: d.html.replaceAll(de, para) };
    console.log(`COR cena ${c.cena}: desenho "${de}" vira "${para}"`);
  }
}
if (modo !== "aplicar") console.log("COR só conferência; nada foi gravado");
else if (faltam) throw new Error(`${faltam} trecho(s) não encontrados; nada foi gravado`);
else {
  const { error } = await db.from("videos").update(v.status === "aguardando_roteiro" ? { roteiro } : { roteiro, metadados: { ...meta, ...(meta.animacoes_sob_medida ? { animacoes_sob_medida: desenhos } : {}), regravar: [...regravar].sort((a, b) => a - b) } }).eq("id", v.id).eq("status", v.status);
  if (error) throw new Error(error.message);
  console.log(`COR gravado: ${v.titulo} | regravar na próxima montagem: ${[...regravar].map((i) => i + 1).join(", ") || "nenhuma"}`);
}
