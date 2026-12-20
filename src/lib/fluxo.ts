import { supabaseServico, type Banco } from "./core/banco";

/**
 * As decisões do dono do canal (painel ou Telegram) passam todas por aqui. Cada uma só vale se o vídeo
 * ainda estiver no status esperado, então dois toques no mesmo botão não duplicam nada.
 * Quem chama confere antes se a pessoa tem permissão.
 */
export type TipoTarefa = "gerar_ideias" | "roteiro" | "producao" | "publicar";

export async function enfileirar(db: Banco, tipo: TipoTarefa, alvo: { canal_id: string; video_id?: string }, executarApos?: Date) {
  const { error } = await db.from("tarefas").insert({ tipo, ...alvo, executar_apos: (executarApos ?? new Date()).toISOString() });
  if (error) throw new Error(`Não consegui enfileirar ${tipo}: ${error.message}`);
}

export async function pedirPautas(canalId: string, db = supabaseServico()) {
  const { count } = await db.from("tarefas").select("id", { count: "exact", head: true }).eq("canal_id", canalId).eq("tipo", "gerar_ideias").in("status", ["pendente", "rodando"]);
  if (count) return false;
  await enfileirar(db, "gerar_ideias", { canal_id: canalId });
  return true;
}

export async function aprovarIdeia(ideiaId: string, db = supabaseServico()) {
  const { data: ideia } = await db.from("ideias").update({ status: "aprovada" }).eq("id", ideiaId).eq("status", "nova").select("id, canal_id, titulo").maybeSingle();
  if (!ideia) return null;
  const { data: video, error } = await db.from("videos").insert({ canal_id: ideia.canal_id, ideia_id: ideia.id, titulo: ideia.titulo, status: "pesquisando" }).select("id").single();
  if (error) throw new Error(error.message);
  await enfileirar(db, "roteiro", { canal_id: ideia.canal_id, video_id: video.id });
  return video.id as string;
}

export async function descartarIdeia(ideiaId: string, db = supabaseServico()) {
  const { data } = await db.from("ideias").update({ status: "descartada" }).eq("id", ideiaId).eq("status", "nova").select("id").maybeSingle();
  return !!data;
}

async function mudarStatus(db: Banco, videoId: string, de: string, para: string, extra: Record<string, unknown> = {}) {
  const { data } = await db.from("videos").update({ status: para, erro: null, ...extra }).eq("id", videoId).eq("status", de).select("id, canal_id").maybeSingle();
  return data as { id: string; canal_id: string } | null;
}

export async function aprovarRoteiro(videoId: string, db = supabaseServico(), voz?: string) {
  const v = await mudarStatus(db, videoId, "aguardando_roteiro", "produzindo", voz ? { voz } : {});
  if (v) await enfileirar(db, "producao", { canal_id: v.canal_id, video_id: v.id });
  return !!v;
}

export async function pedirNovoRoteiro(videoId: string, nota: string, db = supabaseServico()) {
  const v = await mudarStatus(db, videoId, "aguardando_roteiro", "pesquisando", { nota_revisao: nota.trim() || "Faça uma versão melhor: gancho mais forte e frases mais claras." });
  if (v) await enfileirar(db, "roteiro", { canal_id: v.canal_id, video_id: v.id });
  return !!v;
}

export async function aprovarFinal(videoId: string, db = supabaseServico()) {
  const v = await mudarStatus(db, videoId, "aguardando_ok", "publicando");
  if (v) await enfileirar(db, "publicar", { canal_id: v.canal_id, video_id: v.id });
  return !!v;
}

export async function rejeitarFinal(videoId: string, nota: string, db = supabaseServico()) {
  return !!(await mudarStatus(db, videoId, "aguardando_ok", "rejeitado", { nota_revisao: nota.trim() || null }));
}

/** Produz e envia de novo (ex.: subiu no canal errado). O vídeo antigo no YouTube não é apagado. */
export async function reenviar(videoId: string, db = supabaseServico()) {
  const v = await mudarStatus(db, videoId, "aguardando_ok", "produzindo", { youtube_video_id: null });
  if (v) await enfileirar(db, "producao", { canal_id: v.canal_id, video_id: v.id });
  return !!v;
}

/** Vídeo que deu erro volta para a etapa onde parou. */
export async function tentarDeNovo(videoId: string, db = supabaseServico()) {
  const { data: v } = await db.from("videos").select("id, canal_id, roteiro, youtube_video_id").eq("id", videoId).eq("status", "erro").maybeSingle();
  if (!v) return false;
  const [status, tipo]: [string, TipoTarefa] = !v.roteiro ? ["pesquisando", "roteiro"] : ["produzindo", "producao"];
  if (!(await mudarStatus(db, videoId, "erro", status))) return false;
  await enfileirar(db, tipo, { canal_id: v.canal_id, video_id: v.id });
  return true;
}
