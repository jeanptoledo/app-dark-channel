/**
 * Junta ao canal os temas e critérios novos do templates/brasil-enigmatico.yaml e gera uma rodada de pautas
 * só com os temas novos, já avaliadas pelo comitê de pautas (views e integridade).
 * Uso: npx tsx scripts/pautas-novos-temas.ts
 */
import fs from "node:fs";
import { parse } from "yaml";
import { comDataEspecial } from "../src/lib/core/agenda";
import { supabaseServico } from "../src/lib/core/banco";
import { avaliarPautas, gerarIdeias } from "../src/lib/core/etapas";
import { medirMaterial } from "../src/lib/core/pesquisa";
import { validarTemplate } from "../src/lib/core/template";
import { avisar, escaparHtml as h, linkPainel } from "../src/lib/integracoes/telegram";
import { llmAnthropic } from "../src/lib/provedores/llm";

const arquivo = validarTemplate(parse(fs.readFileSync("templates/brasil-enigmatico.yaml", "utf8")));
const db = supabaseServico();
const { data: canal } = await db.from("canais").select("id, nome, template").eq("template_slug", arquivo.slug).single();
if (!canal) throw new Error("Canal não encontrado");
const t = validarTemplate(canal.template);

const novosTemas = arquivo.pauta.temas.filter((x) => !t.pauta.temas.includes(x));
const novosCriterios = arquivo.pauta.criterios.filter((x) => !t.pauta.criterios.includes(x));
t.pauta.temas.push(...novosTemas);
t.pauta.criterios.push(...novosCriterios);
const { error } = await db.from("canais").update({ template: t }).eq("id", canal.id);
if (error) throw new Error(error.message);
console.log(`Temas novos: ${novosTemas.length}, critérios novos: ${novosCriterios.length}`);

const foco = novosTemas.length ? novosTemas : arquivo.pauta.temas.slice(-4);
const [{ data: ideias }, { data: videos }] = await Promise.all([
  db.from("ideias").select("titulo").eq("canal_id", canal.id).limit(300),
  db.from("videos").select("titulo").eq("canal_id", canal.id).limit(300),
]);
const jaFeitos = [...(ideias ?? []), ...(videos ?? [])].map((x) => x.titulo);
const llm = llmAnthropic();
const g = await gerarIdeias({ ...t, pauta: { ...t.pauta, temas: foco, ideias_por_rodada: 12 } }, llm, jaFeitos);
const materiais = await Promise.all(g.ideias.map((i) => medirMaterial(i.termos_de_busca.length ? i.termos_de_busca : [i.titulo], t.idioma.split("-")[0]).catch(() => null)));
const c = await avaliarPautas(t, llm, g.ideias, materiais);
const custos = [...g.custos, c.custo];
console.log(`Geradas ${g.ideias.length}, aprovadas pelo comitê ${c.ideias.length}`);
for (const i of c.ideias) console.log(`- (${i.pontuacao}) ${i.titulo} | ${i.motivo}`);
for (const i of g.ideias.filter((x) => !c.ideias.some((y) => y.pergunta_central === x.pergunta_central))) console.log(`x descartada: ${i.titulo}`);

const { error: e2 } = await db.from("ideias").insert(
  c.ideias.map((i) => ({ canal_id: canal.id, titulo: i.titulo, pergunta_central: i.pergunta_central, resumo: i.resumo, termos_de_busca: i.termos_de_busca, pontuacao: i.pontuacao, motivo: comDataEspecial(i.motivo, i.data_especial?.dia ? i.data_especial : null) })),
);
if (e2) throw new Error(e2.message);
await db.from("custos").insert(custos.map((x) => ({ canal_id: canal.id, video_id: null, provedor: x.provedor, item: x.item, usd: x.usd, tokens_entrada: x.tokensEntrada ?? null, tokens_saida: x.tokensSaida ?? null, quantidade: x.quantidade ?? null, unidade: x.unidade ?? null })));
const total = custos.reduce((a, x) => a + x.usd, 0);
console.log(`Custo: US$ ${total.toFixed(2)}`);
await avisar(
  `<b>${h(canal.nome)}</b>: ${c.ideias.length} pautas novas de ditados, mitos, personagens e cidades perdidas, aprovadas pelo comitê (US$ ${total.toFixed(2)}).\n\n` +
    c.ideias.slice(0, 5).map((i, n) => `${n + 1}. ${h(i.titulo)} (${i.pontuacao}/10)`).join("\n"),
  [[{ texto: "Ver no painel", url: linkPainel("/painel/pautas") }]],
);
