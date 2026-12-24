/**
 * Passa pautas de templates/pautas/<nome>.yaml no comitê de pautas (views, integridade e material) e mostra o resultado.
 * Só avalia: não cria pauta, roteiro nem data na agenda. Roda o comitê duas vezes, porque a nota varia, e mostra as duas.
 * Uso: npx tsx scripts/comite-pautas.ts janeiro-2027
 */
import fs from "node:fs";
import { parse } from "yaml";
import { supabaseServico } from "../src/lib/core/banco";
import { avaliarPautas } from "../src/lib/core/etapas";
import { medirMaterial } from "../src/lib/core/pesquisa";
import { validarTemplate } from "../src/lib/core/template";
import type { Ideia } from "../src/lib/core/tipos";
import { llmAnthropic } from "../src/lib/provedores/llm";

const nome = process.argv[2] ?? "";
if (!/^[a-z0-9-]+$/.test(nome)) throw new Error("Informe o nome do arquivo em templates/pautas, sem .yaml");
const a = parse(fs.readFileSync(`templates/pautas/${nome}.yaml`, "utf8")) as { canal: string; pautas: (Pick<Ideia, "titulo" | "pergunta_central" | "resumo" | "termos_de_busca"> & { reserva?: boolean })[] };
const db = supabaseServico();
const { data: canal, error } = await db.from("canais").select("id, template").eq("template_slug", a.canal).single();
if (error || !canal) throw new Error(`Canal não encontrado: ${error?.message ?? a.canal}`);
const t = validarTemplate(canal.template);

const { data: ja } = await db.from("ideias").select("titulo, status").eq("canal_id", canal.id).order("criado_em");
for (const i of ja ?? []) console.log(`JA ${i.status} | ${i.titulo}`);

// O índice vai no motivo, porque o comitê pode trocar o título e a ordem.
const ideias: Ideia[] = a.pautas.map((p, n) => ({ titulo: p.titulo, pergunta_central: p.pergunta_central, resumo: p.resumo, termos_de_busca: p.termos_de_busca, pontuacao: 5, motivo: String(n) }));
const materiais: Awaited<ReturnType<typeof medirMaterial>>[] = [];
for (const i of ideias) {
  // Em série: em paralelo a Wikipedia recusa.
  const m = await medirMaterial(i.termos_de_busca, t.idioma.split("-")[0]).catch(() => null);
  materiais.push(m as (typeof materiais)[number]);
  console.log(`MAT ${i.titulo} | ${m ? `${Math.round(m.caracteres / 1000)} mil car. | ${m.artigos.join("; ")}` : "não medido"}`);
}
const rodadas = await Promise.all([1, 2].map(() => avaliarPautas(t, llmAnthropic(), ideias, materiais)));
for (const [r, x] of rodadas.entries()) {
  for (const [grupo, lista] of [["ok", x.ideias], ["DESCARTADA", x.descartadas]] as const)
    for (const i of lista) {
      const n = ideias.findIndex((o) => o.pergunta_central === i.pergunta_central);
      console.log(`AVA rodada ${r + 1} | ${n}${a.pautas[n]?.reserva ? " (reserva)" : ""} | ${grupo} ${i.pontuacao}/10 | ${i.titulo} | ${i.motivo}`);
    }
}
const usd = rodadas.reduce((s, x) => s + x.custo.usd, 0);
console.log(`AVA custo US$ ${usd.toFixed(3)}`);
await db.from("custos").insert({ canal_id: canal.id, video_id: null, provedor: "anthropic", item: "comitê de pautas (avaliação)", usd, quantidade: 2, unidade: "chamadas" });
