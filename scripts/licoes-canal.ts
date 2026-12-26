/**
 * Lições de audiência do canal (qualidade.licoes): o que pesa na pauta, no plano do vídeo e no título.
 * Uso: npx tsx scripts/licoes-canal.ts ver
 *      npx tsx scripts/licoes-canal.ts aplicar                      (copia as do YAML para o canal; troca as que estiverem lá)
 *      npx tsx scripts/licoes-canal.ts animacoes:6                  (quantas animações o Opus desenha por vídeo novo ou refeito)
 *      npx tsx scripts/licoes-canal.ts trilha:antiga                (música de fundo do canal: antiga, auto ou o nome de um clima)
 *      npx tsx scripts/licoes-canal.ts comparar:janeiro-2027        (comitê de pautas sem e com as lições do YAML; não grava pauta)
 */
import fs from "node:fs";
import { parse } from "yaml";
import { supabaseServico } from "../src/lib/core/banco";
import { avaliarPautas, planejarEsqueleto } from "../src/lib/core/etapas";
import { medirMaterial, pesquisarAmpla } from "../src/lib/core/pesquisa";
import { lerTemplate, validarTemplate } from "../src/lib/core/template";
import type { Custo, Ideia } from "../src/lib/core/tipos";
import { llmAnthropic } from "../src/lib/provedores/llm";

const [comando, arquivo = ""] = (process.argv[2] ?? "ver").split(":");
const doArquivo = lerTemplate("templates/brasil-enigmatico.yaml");
const db = supabaseServico();
const { data: canal, error } = await db.from("canais").select("id, nome, template").eq("template_slug", doArquivo.slug).single();
if (error || !canal) throw new Error(`Canal não encontrado: ${error?.message ?? doArquivo.slug}`);
const t = validarTemplate(canal.template);

if (comando === "aplicar") {
  t.qualidade.licoes = doArquivo.qualidade.licoes;
  const { error: e } = await db.from("canais").update({ template: validarTemplate(t) }).eq("id", canal.id);
  if (e) throw new Error(e.message);
  console.log(`LIC aplicado em ${canal.nome}`);
}

if (comando === "animacoes") {
  t.visual.animacoes_sob_medida = Number(arquivo);
  const { error: e } = await db.from("canais").update({ template: validarTemplate(t) }).eq("id", canal.id);
  if (e) throw new Error(e.message);
}
console.log(`LIC animações do Opus por vídeo: ${t.visual.animacoes_sob_medida}`);

if (comando === "trilha") {
  t.visual.trilha = arquivo as typeof t.visual.trilha;
  const { error: e } = await db.from("canais").update({ template: validarTemplate(t) }).eq("id", canal.id);
  if (e) throw new Error(e.message);
}
console.log(`LIC trilha de fundo: ${t.visual.trilha}, final de ${t.visual.final_segundos} s`);

if (comando === "comparar") {
  if (!/^[a-z0-9-]+$/.test(arquivo)) throw new Error("Informe o nome do arquivo em templates/pautas, sem .yaml");
  const { pautas } = parse(fs.readFileSync(`templates/pautas/${arquivo}.yaml`, "utf8")) as { pautas: Pick<Ideia, "titulo" | "pergunta_central" | "resumo" | "termos_de_busca">[] };
  const ideias: Ideia[] = pautas.map((p) => ({ titulo: p.titulo, pergunta_central: p.pergunta_central, resumo: p.resumo, termos_de_busca: p.termos_de_busca, pontuacao: 5, motivo: "" }));
  const idioma = t.idioma.split("-")[0];
  const materiais: Awaited<ReturnType<typeof medirMaterial>>[] = [];
  // Em série: em paralelo a Wikipedia recusa.
  for (const i of ideias) materiais.push((await medirMaterial(i.termos_de_busca, idioma).catch(() => null)) as (typeof materiais)[number]);
  const sem = { ...t, qualidade: { ...t.qualidade, licoes: { pauta: [], plano: [], titulo: [] } } };
  const com = { ...t, qualidade: { ...t.qualidade, licoes: doArquivo.qualidade.licoes } };
  const llm = llmAnthropic();
  const custos: Custo[] = [];
  const primeira = ideias[0];
  const material = await pesquisarAmpla(primeira.termos_de_busca, idioma);
  const [rodadas, plano] = await Promise.all([
    Promise.all([sem, sem, com, com].map((x) => avaliarPautas(x, llm, ideias, materiais))),
    planejarEsqueleto(com, llm, primeira, material, custos),
  ]);
  rodadas.forEach((r, n) => {
    for (const i of [...r.ideias, ...r.descartadas]) console.log(`LIC ${n < 2 ? "sem" : "COM"} ${(n % 2) + 1} | ${ideias.findIndex((o) => o.pergunta_central === i.pergunta_central)} | ${i.pontuacao}/10 | ${i.titulo} | ${i.motivo}`);
  });
  console.log(`LIC plano de "${primeira.titulo}": ${JSON.stringify(plano)}`);
  const usd = [...rodadas.map((r) => r.custo), ...custos].reduce((s, c) => s + c.usd, 0);
  console.log(`LIC custo US$ ${usd.toFixed(3)}`);
  await db.from("custos").insert({ canal_id: canal.id, video_id: null, provedor: "anthropic", item: "teste das lições de audiência", usd, quantidade: rodadas.length + custos.length, unidade: "chamadas" });
}

for (const [etapa, itens] of Object.entries(t.qualidade.licoes)) console.log(`LIC no canal, ${etapa}: ${itens.length ? itens.join(" | ") : "(nenhuma)"}`);
