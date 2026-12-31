/**
 * Produz de novo um vídeo pronto (ainda não enviado), com o mesmo roteiro, arte e narração: útil depois de uma correção
 * na montagem (ex.: linha do tempo). Uso: npx tsx scripts/reproduzir.ts 95198c30
 */
import { supabaseServico } from "../src/lib/core/banco";
import { aprovarFinal, enfileirar, refazerAnimacoes } from "../src/lib/fluxo";

const [prefixo = "", modo = "", numero = ""] = (process.argv[2] ?? "").trim().split(":");
// modo "animacoes": refaz só as animações (o Opus desenha as principais); imagens, título, capas e Shorts ficam. Pede OK só depois do modo "liberar".
const db = supabaseServico();
const { data: vs } = await db.from("videos").select("id, canal_id, titulo, status, youtube_video_id, metadados").gte("id", `${prefixo}-0000-0000-0000-000000000000`).lte("id", `${prefixo}-ffff-ffff-ffff-ffffffffffff`).limit(1);
const v = vs?.[0];
if (!v) throw new Error("vídeo não encontrado");
// "short:1" redesenha o Short 1, já animado, que não ficou bom.
// modo "short": o vídeo já tem animações do Opus; falta só o Short animado. Vale também para vídeo aprovado que ainda não
// subiu: o envio espera um novo OK e a data da estreia fica.
if (modo === "short") {
  // Já está na fila só por causa do Short: marca para o vídeo principal não ser montado de novo.
  if (v.status === "produzindo" && (v.metadados as { manter_htmls?: boolean } | null)?.manter_htmls) {
    const { data: fila } = await db.from("tarefas").select("id").eq("video_id", v.id).eq("tipo", "producao").eq("status", "pendente");
    if (!fila?.length) throw new Error("em produção agora: não mexo");
    await db.from("videos").update({ metadados: { ...((v.metadados ?? {}) as object), so_short: true } }).eq("id", v.id);
    console.log("na fila só pelo Short: o vídeo principal fica como está:", v.titulo);
    process.exit(0);
  }
  if (!(await refazerAnimacoes(v.id, db, true, Number(numero) || 0))) throw new Error(`status ${v.status}: só refaço vídeo pronto e não enviado`);
  console.log("na frente da fila (só o Short animado):", v.titulo);
  process.exit(0);
}
// modo "liberar": a versão montada foi conferida; agora sim aparece no painel como "OK final".
if (modo === "liberar") {
  const { data: fila } = await db.from("tarefas").select("id").eq("video_id", v.id).eq("tipo", "producao").in("status", ["pendente", "rodando"]);
  if (v.status !== "produzindo" || !(v.metadados as { em_conferencia?: boolean } | null)?.em_conferencia || fila?.length) throw new Error(`status ${v.status}: não está em conferência`);
  await db.from("videos").update({ status: "aguardando_ok", progresso: null, metadados: { ...((v.metadados ?? {}) as object), em_conferencia: undefined } }).eq("id", v.id);
  console.log("liberado para o OK:", v.titulo);
  // "liberar:aprovado": o Jean já tinha aprovado e só mudou um ajuste que ele mesmo pediu (ex.: o final). O envio volta para a data de antes.
  if (numero === "aprovado") console.log((await aprovarFinal(v.id, db)) ? "  aprovação dele mantida, envio marcado de novo" : "  ATENÇÃO: a aprovação não voltou");
  process.exit(0);
}
// modo "aprovar": o Jean disse na conversa que aprova o vídeo; faz o mesmo que o botão "OK final" do painel.
if (modo === "aprovar") {
  if (v.status !== "aguardando_ok") throw new Error(`status ${v.status}: não espera o OK final`);
  console.log((await aprovarFinal(v.id, db)) ? "aprovado, envio marcado:" : "ATENÇÃO: não aprovou:", v.titulo);
  process.exit(0);
}
// modo "cenas": depois de corrigir-cenas ou de mudar templates/acervos/<id>.json. Animações, título e capas ficam; só as
// cenas que mudaram são montadas de novo.
if (modo === "cenas") {
  // Só pede o OK depois de conferido: ver o modo "liberar".
  await db.from("videos").update({ metadados: { ...((v.metadados ?? {}) as object), em_conferencia: true } }).eq("id", v.id);
  if (!(await refazerAnimacoes(v.id, db, false, 0, true))) throw new Error(`status ${v.status}: só refaço vídeo pronto e não enviado`);
  // "cenas:shorts": a música do canal mudou; troca também a dos Shorts prontos, sem desenhar de novo.
  if (numero === "shorts") {
    const { data: x } = await db.from("videos").select("metadados").eq("id", v.id).single();
    await db.from("videos").update({ metadados: { ...((x?.metadados ?? {}) as object), musica_shorts: true } }).eq("id", v.id);
  }
  console.log(`na frente da fila (só as cenas que mudaram${numero === "shorts" ? " e a música dos Shorts" : ""}):`, v.titulo);
  process.exit(0);
}
// modo "remontar": a pasta de trabalho se perdeu; o vídeo volta com as mesmas imagens (templates/originais) e a mesma narração
// (histórico do ElevenLabs). ":gravar" deixa gravar de novo as falas que não estiverem lá. A prévia aprovada fica guardada para comparar.
if (modo === "remontar") {
  const balde = db.storage.from("previas"), base = `${v.canal_id}/${v.id}`;
  const { data: lista } = await balde.list(v.canal_id, { search: `${v.id}-aprovada.mp4` });
  if (!lista?.length) {
    const { error } = await balde.copy(`${base}.mp4`, `${base}-aprovada.mp4`);
    if (error) throw new Error(`cópia da prévia: ${error.message}`);
  }
  await db.from("videos").update({ metadados: { ...((v.metadados ?? {}) as object), em_conferencia: true, remontar: numero === "gravar" ? "gravar" : "igual" } }).eq("id", v.id);
  if (!(await refazerAnimacoes(v.id, db, false, 0, true))) throw new Error(`status ${v.status}: só refaço vídeo pronto e não enviado`);
  console.log(`na frente da fila (remontar igual, estava ${v.status}):`, v.titulo);
  process.exit(0);
}
if (v.status !== "aguardando_ok" || v.youtube_video_id) throw new Error(`status ${v.status}${v.youtube_video_id ? " (já no YouTube)" : ""}: só produzo de novo vídeo pronto e não enviado`);
// modo "imagens": refaz a pesquisa de imagens reais e guarda animações do Opus, título, capas e Shorts. Só entra na fila
// em 3 h (ou na próxima rodada manual, que adianta), para não cair numa rodada antiga do worker que esteja em andamento.
if (modo === "imagens") await db.from("videos").update({ metadados: { ...((v.metadados ?? {}) as object), so_animacoes: true, refazer_imagens: true, manter_htmls: true } }).eq("id", v.id);
if (modo === "animacoes") await db.from("videos").update({ metadados: { ...((v.metadados ?? {}) as object), so_animacoes: true, em_conferencia: true } }).eq("id", v.id);
await db.from("videos").update({ status: "produzindo", progresso: { etapa: "Na fila para produzir de novo", pct: null, inicio: new Date().toISOString() } }).eq("id", v.id);
if (modo === "imagens") await db.from("tarefas").insert({ tipo: "producao", canal_id: v.canal_id, video_id: v.id, executar_apos: new Date(Date.now() + 3 * 3600_000).toISOString() });
else await enfileirar(db, "producao", { canal_id: v.canal_id, video_id: v.id });
console.log("na fila:", v.titulo);
