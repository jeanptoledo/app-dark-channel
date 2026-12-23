/**
 * O comitê reavalia roteiros prontos com as regras atuais (gancho, narrativa, recompensa), sem reescrever.
 * Mostra a nota de antes, a nota nova por membro e o que falta. Uso: npx tsx scripts/reavaliar-roteiros.ts ID,ID,...
 */
import { supabaseServico } from "../src/lib/core/banco";
import { avaliarRoteiro } from "../src/lib/core/etapas";
import { pesquisarAmpla } from "../src/lib/core/pesquisa";
import { validarTemplate } from "../src/lib/core/template";
import type { Checagem, Roteiro } from "../src/lib/core/tipos";
import { llmAnthropic } from "../src/lib/provedores/llm";

const db = supabaseServico();
const llm = llmAnthropic();
let total = 0;
for (const prefixo of (process.argv[2] ?? "").split(",").map((x) => x.trim()).filter(Boolean)) {
  const { data: vs } = await db.from("videos").select("id, titulo, roteiro, checagem, ideias(termos_de_busca), canais(template)").gte("id", `${prefixo}-0000-0000-0000-000000000000`).lte("id", `${prefixo}-ffff-ffff-ffff-ffffffffffff`).limit(1);
  const v = vs?.[0];
  if (!v?.roteiro) { console.log(prefixo, ": sem roteiro"); continue; }
  try {
    const t = validarTemplate((v.canais as unknown as { template: unknown }).template);
    const roteiro = v.roteiro as Roteiro;
    const checagem = v.checagem as Checagem | null;
    const ideia = (Array.isArray(v.ideias) ? v.ideias[0] : v.ideias) as { termos_de_busca: string[] } | null;
    const material = await pesquisarAmpla(ideia?.termos_de_busca?.length ? ideia.termos_de_busca : [roteiro.titulo], t.idioma.split("-")[0]);
    const { parecer, custo } = await avaliarRoteiro(t, llm, roteiro, material, checagem, t.qualidade.comite.nota_minima);
    total += custo.usd;
    const antes = checagem?.comite?.ciclos?.length ? Math.max(...checagem.comite.ciclos.map((c) => c.nota)) : null;
    console.log(`\n=== ${prefixo} | ${v.titulo}`);
    console.log(`NOTA antes ${antes ?? "-"} | agora ${parecer.nota_geral} | membros: ${parecer.membros.map((m) => `${m.membro} ${m.nota}`).join("; ")}`);
    const ret = parecer.membros.find((m) => /reten/i.test(m.membro));
    if (ret) for (const m of ret.melhorias.slice(0, 4)) console.log(`  retenção: ${m.slice(0, 260)}`);
    if (parecer.limite) console.log(`  limite: ${parecer.limite.slice(0, 200)}`);
    await db.from("videos").update({ checagem: { ...(checagem ?? {}), reavaliacao: { em: new Date().toISOString(), parecer } } }).eq("id", v.id);
  } catch (e) {
    console.log(prefixo, ": erro", e instanceof Error ? e.message.slice(0, 200) : e);
  }
}
console.log(`\nCUSTO total: US$ ${total.toFixed(3)}`);
