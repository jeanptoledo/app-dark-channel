/**
 * O comitê avalia um roteiro novo (templates/roteiros/<id8>.json) e, com o mesmo material, o que está no banco. Confere também
 * os fatos do novo. Não grava nada. Uso: npx tsx scripts/comite-roteiro.ts b2619885[:novo]
 */
import fs from "node:fs/promises";
import { supabaseServico } from "../src/lib/core/banco";
import { avaliarRoteiro, checarRoteiro } from "../src/lib/core/etapas";
import { pesquisarAmpla } from "../src/lib/core/pesquisa";
import { validarTemplate } from "../src/lib/core/template";
import type { Roteiro } from "../src/lib/core/tipos";
import { llmAnthropic } from "../src/lib/provedores/llm";

const FORMATO = `FORMATO ATUAL DO CANAL, aprovado pelo dono (vale mais que a regra da introdução de uma frase): as primeiras cenas, sem capítulo,
são uma abertura narrada de uns 35 segundos que termina numa pergunta e 1 segundo de silêncio. Não há lista de capítulos.\n\n`;

const [p = "", modo = ""] = (process.argv[2] ?? "").trim().split(":");
if (!/^[0-9a-f]{8}$/.test(p)) throw new Error("Informe os 8 primeiros caracteres do id do vídeo");
const { material: apurado, ...novo } = JSON.parse(await fs.readFile(`templates/roteiros/${p}.json`, "utf8")) as Roteiro & { material: string };
const db = supabaseServico();
const { data: vs } = await db.from("videos").select("titulo, roteiro, ideias(termos_de_busca), canais(template)").gte("id", `${p}-0000-0000-0000-000000000000`).lte("id", `${p}-ffff-ffff-ffff-ffffffffffff`).limit(1);
const v = vs?.[0];
if (!v?.roteiro) throw new Error("vídeo não encontrado");
const t = validarTemplate((v.canais as unknown as { template: unknown }).template);
const ideia = (Array.isArray(v.ideias) ? v.ideias[0] : v.ideias) as { termos_de_busca: string[] } | null;
const base = await pesquisarAmpla(ideia?.termos_de_busca?.length ? ideia.termos_de_busca : [v.titulo], t.idioma.split("-")[0]);
const blocos = [FORMATO, `${apurado}\n\n`, ...(base.blocos ?? [base.texto])];
const material = { fontes: [...novo.fontes, ...base.fontes], texto: blocos.join(""), blocos };
const llm = llmAnthropic();
const meta = t.qualidade.comite.nota_minima;
let usd = 0;
const avaliar = async (nome: string, r: Roteiro) => {
  const { parecer, custo } = await avaliarRoteiro(t, llm, r, material, null, meta);
  usd += custo.usd;
  return [`COM === ${nome}: nota ${parecer.nota_geral} (meta ${meta}) | ${parecer.membros.map((m) => `${m.membro} ${m.nota}`).join("; ")}`, `COM ${parecer.resumo}`, ...parecer.membros.flatMap((m) => [`COM + ${m.membro}: ${m.pontos_fortes}`, ...m.melhorias.map((x) => `COM - ${m.membro}: ${x}`)])].join("\n");
};
const [a, b, c] = await Promise.all([
  avaliar("novo", novo),
  modo === "novo" ? "" : avaliar("atual", v.roteiro as Roteiro),
  checarRoteiro(t, llm, novo, material).then((r) => { usd += r.custo.usd; return JSON.stringify(r); }),
]);
console.log([a, b, `COM FATOS ${c}`, `COM CUSTO US$ ${usd.toFixed(3)}`].filter(Boolean).join("\n"));
