/**
 * Refaz um vídeo pronto com a direção de arte nova (paleta única, tratamento de cor e animações por código).
 * Guarda a prévia atual como "-antes" para comparar. A narração já paga é reaproveitada.
 * Uso: npx tsx scripts/refazer-arte.ts 95198c30 [manter-paleta]
 * Com "manter-paleta", a direção de arte atual fica (as imagens já aprovadas não são refeitas) e só as animações mudam.
 */
import { supabaseServico } from "../src/lib/core/banco";
import { dirigirArte } from "../src/lib/core/etapas";
import { pesquisarAmpla } from "../src/lib/core/pesquisa";
import { validarTemplate } from "../src/lib/core/template";
import type { Roteiro } from "../src/lib/core/tipos";
import { llmAnthropic } from "../src/lib/provedores/llm";

const [prefixo = "", opcao = ""] = (process.argv[2] ?? "").split(":");
const manter = opcao === "manter-paleta" || process.argv[3] === "manter-paleta";
const db = supabaseServico();
const { data: vs } = await db.from("videos").select("id, canal_id, titulo, status, roteiro, youtube_video_id, metadados, ideias(termos_de_busca), canais(template)").gte("id", `${prefixo}-0000-0000-0000-000000000000`).lte("id", `${prefixo}-ffff-ffff-ffff-ffffffffffff`).limit(1);
const v = vs?.[0];
if (!v) throw new Error("vídeo não encontrado");
if (v.status !== "aguardando_ok") throw new Error(`status ${v.status}: só refaço vídeo pronto e ainda não publicado`);
const t = validarTemplate((v.canais as unknown as { template: unknown }).template);
const ideia = (Array.isArray(v.ideias) ? v.ideias[0] : v.ideias) as { termos_de_busca: string[] } | null;
const roteiro = v.roteiro as Roteiro;
const material = await pesquisarAmpla(ideia?.termos_de_busca?.length ? ideia.termos_de_busca : [roteiro.titulo], t.idioma.split("-")[0]);
console.log(`material: ${material.fontes.length} fontes, ${material.texto.length} caracteres`);
const { roteiro: novo, custo } = await dirigirArte(t, llmAnthropic(), roteiro, material.texto);
if (manter && roteiro.direcao_arte) novo.direcao_arte = roteiro.direcao_arte;
console.log(`diretor de arte: US$ ${custo.usd.toFixed(3)}`);
console.log("direção:", JSON.stringify(novo.direcao_arte));
for (const [i, c] of novo.cenas.entries()) if (c.animacao) console.log(`animação cena ${i + 1} (+${(c.animacao.cenas_seguidas ?? 1) - 1}): ${c.animacao.tipo} "${c.animacao.titulo}" ${c.animacao.tipo === "ficha" ? c.animacao.destaque : ""} ${JSON.stringify(c.animacao.pontos.length ? c.animacao.pontos : c.animacao.eventos.length ? c.animacao.eventos : c.animacao.trecho).slice(0, 300)}`);
// As buscas no acervo (imagens reais) ficam como estavam: só as imagens de IA são refeitas no estilo novo.
const cenas = novo.cenas.map((c, i) => ({ ...c, busca: roteiro.cenas[i]?.busca ?? c.busca, imagem: manter ? (roteiro.cenas[i]?.imagem ?? c.imagem) : c.imagem }));
await db.from("custos").insert({ canal_id: v.canal_id, video_id: v.id, provedor: custo.provedor, item: "diretor de arte (refazer com arte nova)", usd: custo.usd, tokens_entrada: custo.tokensEntrada ?? null, tokens_saida: custo.tokensSaida ?? null });
const pasta = `${v.canal_id}/${v.id}`;
await db.storage.from("previas").remove([`${pasta}-antes.mp4`]);
const { error: e1 } = await db.storage.from("previas").copy(`${pasta}.mp4`, `${pasta}-antes.mp4`);
if (e1 && !/exists/i.test(e1.message)) console.warn("prévia anterior:", e1.message);
// Já estava no YouTube (estreia suspensa): a versão nova sobe como vídeo novo; a antiga fica privada, guardada em metadados.
const antigo = v.youtube_video_id ? { youtube_video_id: null, metadados: { ...((v.metadados as object | null) ?? {}), versao_anterior_youtube: v.youtube_video_id } } : {};
if (v.youtube_video_id) console.log("versão antiga no YouTube (fica privada):", v.youtube_video_id);
await db.from("videos").update({ ...antigo, roteiro: { ...novo, cenas }, status: "produzindo", progresso: { etapa: "Na fila para refazer com a arte nova", pct: null, inicio: new Date().toISOString() } }).eq("id", v.id);
await db.from("tarefas").insert({ tipo: "producao", canal_id: v.canal_id, video_id: v.id });
console.log("na fila:", v.titulo);
