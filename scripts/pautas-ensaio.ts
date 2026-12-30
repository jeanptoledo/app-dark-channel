/** Gera e avalia 5 pautas sem gravar nada, para conferir o pedido e as datas especiais. Uso: npx tsx scripts/pautas-ensaio.ts */
import { supabaseServico } from "../src/lib/core/banco";
import { avaliarPautas, gerarIdeias } from "../src/lib/core/etapas";
import { validarTemplate } from "../src/lib/core/template";
import { llmAnthropic } from "../src/lib/provedores/llm";

const db = supabaseServico();
const { data: canal } = await db.from("canais").select("id, template").eq("ativo", true).order("criado_em").limit(1).single();
const t = validarTemplate(canal!.template);
const [{ data: a }, { data: b }] = await Promise.all([db.from("ideias").select("titulo").eq("canal_id", canal!.id).limit(300), db.from("videos").select("titulo").eq("canal_id", canal!.id).limit(300)]);
const g = await gerarIdeias({ ...t, pauta: { ...t.pauta, ideias_por_rodada: 5 } }, llmAnthropic(), [...(a ?? []), ...(b ?? [])].map((x) => x.titulo));
for (const i of g.ideias) console.log(`ENSAIO ideia: ${i.titulo} | data ${JSON.stringify(i.data_especial)}`);
const c = await avaliarPautas(t, llmAnthropic(), g.ideias);
for (const i of [...c.ideias, ...c.descartadas]) console.log(`ENSAIO comitê ${i.pontuacao}: ${i.titulo} | data ${JSON.stringify(i.data_especial)}`);
console.log(`ENSAIO custo US$ ${[...g.custos, c.custo].reduce((s, x) => s + x.usd, 0).toFixed(2)}`);
