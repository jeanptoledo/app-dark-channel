/** Notas do comitê nos roteiros recentes: nota por membro, parada e tamanho do material. */
import { supabaseServico } from "../src/lib/core/banco";
import type { Checagem } from "../src/lib/core/tipos";

const db = supabaseServico();
const { data } = await db.from("videos").select("id, titulo, checagem, criado_em, ideias(pontuacao, motivo)").order("criado_em", { ascending: false }).limit(8);
for (const v of data ?? []) {
  const c = (v.checagem as Checagem | null)?.comite;
  if (!c) continue;
  const ideia = (Array.isArray(v.ideias) ? v.ideias[0] : v.ideias) as { pontuacao: number; motivo: string } | null;
  console.log(`\n=== ${v.id.slice(0, 8)} ${v.titulo} | pauta ${ideia?.pontuacao ?? "?"}/10 | notas ${c.ciclos.map((x) => x.nota).join(" -> ")}`);
  if (c.parada) console.log(`PARADA: ${c.parada}`);
  const ult = c.ciclos[c.ciclos.length - 1];
  for (const m of ult?.membros ?? []) console.log(`  ${m.membro} ${m.nota}: ${m.melhorias.slice(0, 3).join(" | ").slice(0, 400)}`);
  console.log(`  resumo: ${ult?.resumo}`);
  const fatos = (v.checagem as Checagem).problemas?.length ?? 0;
  console.log(`  checagem: ${fatos} problema(s)`);
  const rf = (v.checagem as Checagem).revisao_final;
  if (rf) {
    const { data: gasto } = await db.from("custos").select("provedor, item, usd").eq("video_id", v.id);
    console.log(`  revisão do Opus: ${rf.correcoes.length} correção(ões), ${rf.correcoes.filter((x) => x.aplicada).length} aplicada(s); custo do vídeo até agora US$ ${(gasto ?? []).reduce((a, x) => a + Number(x.usd), 0).toFixed(2)}`);
    for (const x of rf.correcoes) console.log(`    [${x.cena}] ${x.aplicada ? "ok" : "não"}: ${x.trecho.slice(0, 120)} => ${x.correcao.slice(0, 120)} (${x.motivo.slice(0, 160)})`);
  }
}
