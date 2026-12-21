/**
 * Diagnóstico da geração de pautas: acesso à Wikipedia (user-agent antigo x novo, rajada) e as últimas pautas gravadas.
 * Uso: npx tsx scripts/diagnostico-pautas.ts
 */
import { supabaseServico } from "../src/lib/core/banco";
import { falhasWikipedia, medirMaterial } from "../src/lib/core/pesquisa";

const url = "https://pt.wikipedia.org/w/api.php?action=query&list=search&srsearch=Aleijadinho&format=json";
for (const [nome, ua] of [["UA antigo", "DarkStudio/0.1 (gerador de roteiros documentais; uso de baixo volume)"], ["UA novo", "DarkStudioBot/1.0 (https://github.com/jeanptoledo/app-dark-channel) node-fetch"]]) {
  const r = await fetch(url, { headers: { "user-agent": ua } }).catch((e) => e as Error);
  console.log(nome, r instanceof Error ? r.message : r.status);
}
const rajada = await Promise.all(Array.from({ length: 30 }, () => fetch(url, { headers: { "user-agent": "DarkStudio/0.1 (gerador de roteiros documentais; uso de baixo volume)" } }).then((r) => r.status).catch(() => 0)));
console.log("rajada de 30 (UA antigo):", Object.entries(rajada.reduce<Record<number, number>>((a, s) => ((a[s] = (a[s] ?? 0) + 1), a), {})));
for (const termos of [["Aleijadinho"], ["Lei Feijó 1831", "para inglês ver"], ["Fordlândia"]]) {
  const t = Date.now();
  const m = await medirMaterial(termos).catch((e) => String(e));
  console.log(termos.join(" / "), "=>", typeof m === "string" ? m : `${m.artigos.length} artigos, ${m.caracteres} car.`, `${(Date.now() - t) / 1000}s`);
}
console.log("falhas:", falhasWikipedia);

const db = supabaseServico();
const { data } = await db.from("ideias").select("titulo, status, pontuacao, motivo, criado_em").gte("criado_em", new Date(Date.now() - 2 * 86400_000).toISOString()).order("criado_em", { ascending: false }).limit(40);
for (const i of data ?? []) console.log(i.criado_em.slice(0, 16), i.status, `${i.pontuacao}/10`, i.titulo, "|", i.motivo.slice(0, 140));
const { data: tarefas } = await db.from("tarefas").select("id, status, erro, criado_em, atualizado_em").eq("tipo", "gerar_ideias").order("criado_em", { ascending: false }).limit(5);
for (const t of tarefas ?? []) console.log("tarefa", t.id, t.status, t.criado_em.slice(0, 16), (t.erro ?? "").slice(0, 200));
