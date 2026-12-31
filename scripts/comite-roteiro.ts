/**
 * O comitê avalia um roteiro novo (templates/roteiros/<id8>.json) e, com o mesmo material, o que está no banco. Confere também
 * os fatos do novo. Não grava nada. Uso: npx tsx scripts/comite-roteiro.ts b2619885[:novo]
 * Só o que está no banco (vídeo já montado, sem arquivo novo): npx tsx scripts/comite-roteiro.ts b2619885:atual
 * Pauta que ainda não virou vídeo: roteiro em templates/roteiros/AAAA-MM-DD.json (o dia dela) e npx tsx scripts/comite-roteiro.ts AAAA-MM-DD:novo
 * História completa (o que a história precisa ter, o que falta e o que um leitor leigo não entendeu): npx tsx scripts/comite-roteiro.ts 8fb6fee5:completa
 * Ler o roteiro inteiro do banco, sem custo: npx tsx scripts/comite-roteiro.ts 8fb6fee5:ler
 */
import fs from "node:fs/promises";
import { parse } from "yaml";
import { supabaseServico } from "../src/lib/core/banco";
import { avaliarRoteiro, checarRoteiro, conferirCompletude, mapearHistoria } from "../src/lib/core/etapas";
import { pesquisarAmpla } from "../src/lib/core/pesquisa";
import { validarTemplate } from "../src/lib/core/template";
import type { Roteiro } from "../src/lib/core/tipos";
import { llmAnthropic } from "../src/lib/provedores/llm";

const FORMATO = `FORMATO ATUAL DO CANAL, aprovado pelo dono (vale mais que a regra da introdução de uma frase): as primeiras cenas, sem capítulo,
são uma abertura narrada de uns 35 segundos que termina numa pergunta e 1 segundo de silêncio. Não há lista de capítulos.\n\n`;

const [p = "", modo = ""] = (process.argv[2] ?? "").trim().split(":");
const pauta = /^\d{4}-\d{2}-\d{2}$/.test(p) && (modo === "novo" || modo === "completa");
if (!pauta && !/^[0-9a-f]{8}$/.test(p)) throw new Error("Informe os 8 primeiros caracteres do id do vídeo, ou AAAA-MM-DD:novo (ou :completa) para uma pauta");
const db = supabaseServico();
/** Canal e buscas: do vídeo no banco ou, se ele ainda não existe, do arquivo de pautas. */
async function origem() {
  if (pauta) {
    for (const f of (await fs.readdir("templates/pautas")).filter((x) => x.endsWith(".yaml"))) {
      const a = parse(await fs.readFile(`templates/pautas/${f}`, "utf8")) as { canal: string; pautas?: { dia?: string; titulo: string; termos_de_busca: string[] }[] };
      const x = a.pautas?.find((y) => y.dia === p);
      if (!x) continue;
      const { data } = await db.from("canais").select("template").eq("template_slug", a.canal).single();
      return { template: data?.template as unknown, buscas: x.termos_de_busca, atual: null };
    }
    throw new Error(`nenhuma pauta em ${p}`);
  }
  const { data: vs } = await db.from("videos").select("titulo, roteiro, ideias(termos_de_busca), canais(template)").gte("id", `${p}-0000-0000-0000-000000000000`).lte("id", `${p}-ffff-ffff-ffff-ffffffffffff`).limit(1);
  const v = vs?.[0];
  if (!v?.roteiro) throw new Error("vídeo não encontrado");
  const ideia = (Array.isArray(v.ideias) ? v.ideias[0] : v.ideias) as { termos_de_busca: string[] } | null;
  return { template: (v.canais as unknown as { template: unknown }).template, buscas: ideia?.termos_de_busca?.length ? ideia.termos_de_busca : [v.titulo as string], atual: v.roteiro as Roteiro };
}
const o = await origem();
if (modo === "atual" && !o.atual) throw new Error("não há roteiro no banco");
const temArquivo = await fs.access(`templates/roteiros/${p}.json`).then(() => true, () => false);
if (modo === "ler") {
  // Só leitura, sem IA: o texto inteiro e o que o comitê deixou anotado.
  const { cenas, ...resto } = o.atual as Roteiro & Record<string, unknown>;
  cenas.forEach((c, i) => console.log(`LER [${i + 1}] ${c.capitulo ?? ""} | ${c.narracao}`));
  for (const [k, v] of Object.entries(resto)) console.log(`LER ${k}: ${JSON.stringify(v).slice(0, 6000)}`);
  process.exit(0);
}
const { material: apurado = "", ...novo } = (modo === "atual" || !temArquivo ? o.atual : JSON.parse(await fs.readFile(`templates/roteiros/${p}.json`, "utf8"))) as Roteiro & { material?: string };
const t = validarTemplate(o.template);
const base = await pesquisarAmpla(o.buscas, t.idioma.split("-")[0]);
const blocos = [FORMATO, `${apurado}\n\n`, ...(base.blocos ?? [base.texto])];
const material = { fontes: [...novo.fontes, ...base.fontes], texto: blocos.join(""), blocos };
const llm = llmAnthropic();
const meta = t.qualidade.comite.nota_minima;
let usd = 0;
if (modo === "completa") {
  const { mapa, material: maior, custos } = await mapearHistoria(t, llm, { titulo: novo.titulo, pergunta_central: novo.titulo, resumo: novo.cenas.slice(0, 5).map((c) => c.narracao).join(" ") }, material);
  const c = await conferirCompletude(t, llm, novo, mapa);
  for (const i of mapa.itens) console.log(`COM ${i.essencial ? "ESSENCIAL" : "se couber"} | ${i.assunto} | ${i.pergunta} | ${i.resposta || "(o material não responde)"}`);
  for (const f of c.completude.faltas) console.log(`COM FALTA${f.essencial ? " essencial" : ""} cena ${f.cena} | ${f.assunto} | ${f.frase}`);
  for (const d of c.completude.duvidas) console.log(`COM LEIGO${d.grave ? " grave" : ""} cena ${d.cena} | ${d.duvida}`);
  console.log(`COM RESUMO DO LEIGO ${c.resumo}\nCOM fontes ${maior.fontes.length} | CUSTO US$ ${[...custos, ...c.custos].reduce((a, x) => a + x.usd, 0).toFixed(3)}`);
  process.exit(0);
}
const avaliar = async (nome: string, r: Roteiro) => {
  const { parecer, custo } = await avaliarRoteiro(t, llm, r, material, null, meta);
  usd += custo.usd;
  return [`COM === ${nome}: nota ${parecer.nota_geral} (meta ${meta}) | ${parecer.membros.map((m) => `${m.membro} ${m.nota}`).join("; ")}`, `COM ${parecer.resumo}`, ...parecer.membros.flatMap((m) => [`COM + ${m.membro}: ${m.pontos_fortes}`, ...m.melhorias.map((x) => `COM - ${m.membro}: ${x}`)])].join("\n");
};
const [a, b, c] = await Promise.all([
  avaliar(modo || "novo", novo),
  modo || !o.atual ? "" : avaliar("atual", o.atual),
  checarRoteiro(t, llm, novo, material).then((r) => { usd += r.custo.usd; return JSON.stringify(r); }),
]);
console.log([a, b, `COM FATOS ${c}`, `COM CUSTO US$ ${usd.toFixed(3)}`].filter(Boolean).join("\n"));
