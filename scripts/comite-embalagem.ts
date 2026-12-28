/**
 * Comitê de embalagem: avalia título e texto da miniatura dos vídeos (publicados, agendados e prontos) e sugere melhorias.
 * Também troca o título de um vídeo no YouTube sem mexer em status/agenda.
 * Uso: npx tsx scripts/comite-embalagem.ts analisar
 *      npx tsx scripts/comite-embalagem.ts "titulo:193129f4=Novo título"
 *      npx tsx scripts/comite-embalagem.ts textos-ver | "textos:<arquivo>[:aplicar]" (ver scripts/textos-publicos.ts)
 */
import { z } from "zod";
import { supabaseServico } from "../src/lib/core/banco";
import { validarTemplate } from "../src/lib/core/template";
import { accessToken } from "../src/lib/integracoes/youtube";
import { llmAnthropic } from "../src/lib/provedores/llm";
import { textosPublicos } from "./textos-publicos";

const arg = process.argv[2] ?? "analisar";
const db = supabaseServico();
const { data: canal } = await db.from("canais").select("id, nome, template").limit(1).single();
if (!canal) throw new Error("sem canal");
const tp = validarTemplate(canal.template);
const { data: s } = await db.from("canais_segredos").select("youtube_refresh_token").eq("canal_id", canal.id).maybeSingle();
const acesso = s?.youtube_refresh_token ? await accessToken(s.youtube_refresh_token).catch((e) => { console.warn(`sem YouTube: ${e.message}`); return null; }) : null;
const yt = async (u: string, init: RequestInit = {}) => {
  const r = await fetch(`https://www.googleapis.com/youtube/v3/${u}`, { ...init, headers: { authorization: `Bearer ${acesso}`, "content-type": "application/json" } });
  const txt = await r.text();
  if (!r.ok) throw new Error(`YouTube ${r.status}: ${txt.slice(0, 300)}`);
  return JSON.parse(txt);
};
const porPrefixo = async (p: string) =>
  (await db.from("videos").select("id, titulo, status, metadados, youtube_video_id").gte("id", `${p}-0000-0000-0000-000000000000`).lte("id", `${p}-ffff-ffff-ffff-ffffffffffff`).limit(1)).data?.[0];

if (arg.startsWith("titulo:")) {
  for (const par of arg.slice(7).split(";")) {
    const [p, novo] = [par.slice(0, par.indexOf("=")), par.slice(par.indexOf("=") + 1).trim()];
    const v = await porPrefixo(p);
    if (!v) { console.log("não achei", p); continue; }
    if (v.youtube_video_id && acesso) {
      // Só o snippet: status, agenda e privacidade ficam como estão.
      const atual = (await yt(`videos?part=snippet&id=${v.youtube_video_id}`)).items?.[0]?.snippet;
      if (!atual) { console.log("vídeo não encontrado no YouTube", p); continue; }
      const snippet = { title: novo.slice(0, 100), description: atual.description, tags: atual.tags, categoryId: atual.categoryId, defaultLanguage: atual.defaultLanguage, defaultAudioLanguage: atual.defaultAudioLanguage };
      await yt("videos?part=snippet", { method: "PUT", body: JSON.stringify({ id: v.youtube_video_id, snippet }) });
      console.log(`YouTube: "${atual.title}" -> "${novo}"`);
    }
    await db.from("videos").update({ metadados: { ...(v.metadados as object), titulo: novo } }).eq("id", v.id);
    console.log("app atualizado", p);
  }
  process.exit(0);
}

if (arg.startsWith("textos")) {
  await textosPublicos(arg, db, canal.id, yt);
  process.exit(0);
}

// ---- análise
const { data: vs } = await db.from("videos").select("id, titulo, status, metadados, youtube_video_id, publicar_em").in("status", ["publicado", "agendado", "publicando", "aguardando_ok"]).order("publicar_em", { ascending: true });
const lista = (vs ?? []).filter((v) => (v.metadados as { titulo?: string } | null)?.titulo);
const stats = new Map<string, number>();
const ids = lista.map((v) => v.youtube_video_id).filter(Boolean) as string[];
if (acesso && ids.length) for (const i of (await yt(`videos?part=statistics,status&id=${ids.join(",")}`)).items ?? []) if (i.status.privacyStatus === "public") stats.set(i.id, Number(i.statistics.viewCount ?? 0));

const Schema = z.object({
  avaliacoes: z.array(z.object({
    indice: z.number().int(),
    nota_titulo: z.number().describe("0 a 10"),
    nota_capa: z.number().describe("0 a 10"),
    problema: z.string().describe("o principal problema, em uma frase"),
    titulo_sugerido: z.string().describe("até 70 caracteres; igual ao atual se já estiver ótimo"),
    capa_sugerida: z.string().describe(`até ${tp.capa.texto_max_palavras} palavras, completa o título sem repetir`),
    ganho: z.enum(["alto", "medio", "baixo"]).describe("quanto a troca deve melhorar cliques e buscas"),
  })),
  licoes: z.array(z.string()).describe("3 a 5 regras gerais para os próximos títulos e capas do canal"),
});
const prompt = `Você conduz o COMITÊ DE EMBALAGEM (título + texto da miniatura) do canal ${canal.nome}, com três membros:
- Estrategista de cliques do YouTube Brasil: o par título + capa desperta curiosidade em 1 segundo? A capa completa o título sem repetir?
- Especialista em busca: o título usa os termos que o brasileiro digita (nome popular do caso, expressão conhecida, personagem)?
  Ex.: um vídeo sobre a origem de "para inglês ver" precisa ter "para inglês ver" no título.
- Historiador: o título promete só o que o vídeo entrega? Nada de sensacionalismo falso.
Regra de título do canal: ${tp.seo.modelo_titulo}
${tp.qualidade.licoes.titulo.length ? `Sinais de audiência (pistas, não regras):\n${tp.qualidade.licoes.titulo.map((l) => `- ${l}`).join("\n")}\n` : ""}Para cada vídeo dê notas, aponte o principal problema e sugira título e capa melhores (mantenha o atual quando já for ótimo).
Views só existem para vídeos públicos e o canal é novo (poucos dias): use como sinal fraco.

${lista.map((v, n) => {
  const m = v.metadados as { titulo: string; texto_capa?: string };
  const views = v.youtube_video_id && stats.has(v.youtube_video_id) ? `${stats.get(v.youtube_video_id)} views` : "ainda não público";
  return `[${n}] Pauta: ${v.titulo}\n    Título atual: ${m.titulo}\n    Capa atual: ${m.texto_capa ?? "-"}\n    Situação: ${v.status}${v.publicar_em ? ` (${v.publicar_em.slice(0, 10)})` : ""}, ${views}`;
}).join("\n")}`;
const { dados, custo } = await llmAnthropic().gerar({ tarefa: "roteiro", sistema: "Você é um comitê editorial experiente de canais de história no YouTube Brasil. Responda em português.", prompt, schema: Schema, maxTokens: 16000 });
console.log(`custo: US$ ${custo.usd.toFixed(3)}`);
for (const a of dados.avaliacoes) {
  const v = lista[a.indice];
  if (!v) continue;
  const m = v.metadados as { titulo: string; texto_capa?: string };
  console.log(`\n### ${v.id.slice(0, 8)} [${v.status}] título ${a.nota_titulo}/10, capa ${a.nota_capa}/10, ganho ${a.ganho}`);
  console.log(`atual:    ${m.titulo} | capa: ${m.texto_capa ?? "-"}`);
  console.log(`sugerido: ${a.titulo_sugerido} | capa: ${a.capa_sugerida}`);
  console.log(`problema: ${a.problema}`);
}
console.log("\nLIÇÕES:");
for (const l of dados.licoes) console.log(`- ${l}`);
