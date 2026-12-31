/**
 * Agenda do app: o dono marca a data de estreia de cada vídeo aqui, sem gastar envios do YouTube.
 * O vídeo só sobe ao YouTube na véspera (1 vídeo e 4 Shorts por dia, dentro do limite de envios do canal),
 * e a fila de produção segue a ordem das datas.
 */
import { supabaseServico } from "./core/banco";
import { dataEspecial, diaLivrePerto, diaLocal, horarioDoDia, momentoDoEnvio, proximaDataEspecial, type DataEspecial } from "./core/agenda";
import { validarTemplate, type Template } from "./core/template";

type Banco = ReturnType<typeof supabaseServico>;

/** Vídeos que ainda podem entrar ou mudar na agenda (o que já está no YouTube só muda pelo YouTube). */
export const STATUS_PLANEJAVEIS = ["pesquisando", "aguardando_roteiro", "produzindo", "aguardando_ok", "publicando"] as const;

export type ItemAgenda = {
  id: string;
  titulo: string;
  status: string;
  publicar_em: string | null;
  youtube: boolean;
  playlist: string | null;
  /** Data histórica ligada ao tema: o "Organizar automaticamente" põe o vídeo nela. */
  especial: DataEspecial | null;
};

const playlistDe = (metadados: unknown) => {
  const m = metadados as { playlist?: { titulo?: string } | string } | null;
  return typeof m?.playlist === "string" ? m.playlist : (m?.playlist?.titulo ?? null);
};

/** Vídeos do canal para a tela de agenda: marcados (com data) e sem data. */
export async function itensDaAgenda(canalId: string, db: Banco = supabaseServico()) {
  const desde = new Date(Date.now() - 2 * 864e5).toISOString();
  const { data } = await db
    .from("videos")
    .select("id, titulo, status, publicar_em, youtube_video_id, metadados, ideias(motivo)")
    .eq("canal_id", canalId)
    .in("status", [...STATUS_PLANEJAVEIS, "agendado", "publicado"])
    .order("publicar_em", { ascending: true, nullsFirst: false });
  return (data ?? [])
    .filter((v) => v.status !== "publicado" || (v.publicar_em && v.publicar_em >= desde))
    .map((v): ItemAgenda => ({ id: v.id, titulo: (v.metadados as { titulo?: string } | null)?.titulo || v.titulo, status: v.status, publicar_em: v.publicar_em, youtube: !!v.youtube_video_id, playlist: playlistDe(v.metadados), especial: dataEspecial((v.ideias as unknown as { motivo?: string } | null)?.motivo ?? "").especial }));
}

async function carregar(db: Banco, videoId: string) {
  const { data: v } = await db.from("videos").select("id, canal_id, status, youtube_video_id, canais(template)").eq("id", videoId).single();
  if (!v) throw new Error("Vídeo não encontrado");
  return { v, tp: validarTemplate((v.canais as unknown as { template: unknown }).template) };
}

/**
 * Marca (dia = "AAAA-MM-DD") ou tira (dia = null) um vídeo da agenda. Vídeo já aprovado esperando o envio tem a
 * tarefa de envio remarcada para a véspera da nova data. Devolve uma mensagem de erro ou null.
 */
export async function marcarNaAgenda(videoId: string, dia: string | null, db: Banco = supabaseServico()): Promise<string | null> {
  const { v, tp } = await carregar(db, videoId);
  if (v.youtube_video_id || !(STATUS_PLANEJAVEIS as readonly string[]).includes(v.status)) return "Este vídeo já está no YouTube: a data muda pelo YouTube Studio.";
  const quando = dia ? horarioDoDia(tp.agenda, dia) : null;
  if (quando && quando.getTime() < Date.now() + 3600e3) return "Escolha uma data futura.";
  await db.from("videos").update({ publicar_em: quando?.toISOString() ?? null }).eq("id", v.id);
  if (v.status === "publicando") {
    // Aprovado: o envio vai para a véspera da data nova (sem data, sobe na hora e entra no próximo horário livre).
    await db.from("tarefas").update({ executar_apos: (quando ? momentoDoEnvio(quando) : new Date()).toISOString() }).eq("video_id", v.id).eq("tipo", "publicar").eq("status", "pendente");
    const envio = quando && momentoDoEnvio(quando).toLocaleString("pt-BR", { timeZone: tp.agenda.fuso, day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit" });
    await db.from("videos").update({ progresso: { etapa: envio ? `Aprovado: sobe ao YouTube na véspera (${envio})` : "Na fila para enviar ao YouTube", pct: null, inicio: new Date().toISOString() } }).eq("id", v.id);
  }
  await reordenarFila(v.canal_id, db);
  return null;
}

/** Primeiro dia a partir de `desde` ("AAAA-MM-DD") que fica a pelo menos `intervalo_dias` de todas as estreias marcadas. */
export async function proximoDiaLivre(canalId: string, desde: string, exceto = "", db: Banco = supabaseServico()) {
  const { data: canal } = await db.from("canais").select("template").eq("id", canalId).single();
  const { fuso, intervalo_dias } = validarTemplate(canal!.template).agenda;
  const marcados = (await itensDaAgenda(canalId, db)).filter((i) => i.publicar_em && i.id !== exceto).map((i) => Date.parse(diaLocal(fuso, new Date(i.publicar_em!))));
  let dia = Date.parse(desde);
  while (marcados.some((m) => Math.abs(m - dia) < intervalo_dias * 864e5)) dia += 864e5;
  return new Date(dia).toISOString().slice(0, 10);
}

/**
 * Preenche os dias livres (a partir de amanhã) com os vídeos sem data, um a cada `intervalo_dias`: primeiro os mais adiantados
 * (prontos, em produção, roteiro), evitando a mesma playlist em dias seguidos.
 * Vídeo com data especial entra antes de todos, na data dele (ou no dia livre mais perto), e os outros se arrumam em volta.
 * Quem já tem data nunca muda aqui.
 */
export async function organizarAgenda(canalId: string, dias = 120, db: Banco = supabaseServico()) {
  const { data: canal } = await db.from("canais").select("template").eq("id", canalId).single();
  const tp: Template = validarTemplate(canal!.template);
  const itens = await itensDaAgenda(canalId, db);
  const ocupados = new Map<string, ItemAgenda>();
  for (const i of itens) if (i.publicar_em) ocupados.set(diaLocal(tp.agenda.fuso, new Date(i.publicar_em)), i);
  const ordem = ["publicando", "aguardando_ok", "produzindo", "aguardando_roteiro", "pesquisando"];
  const livres = itens.filter((i) => !i.publicar_em && !i.youtube && i.status !== "agendado").sort((a, b) => ordem.indexOf(a.status) - ordem.indexOf(b.status));
  const hoje = diaLocal(tp.agenda.fuso, new Date());
  const marcados: { id: string; dia: string }[] = [];
  const amanha = new Date(Date.parse(hoje) + 864e5).toISOString().slice(0, 10);
  for (const i of [...livres]) {
    const data = i.especial && proximaDataEspecial(i.especial.dia, amanha);
    const dia = data && diaLivrePerto(data, new Set(ocupados.keys()), amanha);
    if (!dia || (await marcarNaAgenda(i.id, dia, db))) continue;
    livres.splice(livres.indexOf(i), 1);
    ocupados.set(dia, { ...i, publicar_em: horarioDoDia(tp.agenda, dia).toISOString() });
    marcados.push({ id: i.id, dia });
  }
  for (let d = 1; d <= dias && livres.length; d++) {
    const dia = new Date(Date.parse(`${hoje}T12:00:00Z`) + d * 864e5).toISOString().slice(0, 10);
    const longe = (outro: string) => Math.abs(Date.parse(outro) - Date.parse(dia)) >= tp.agenda.intervalo_dias * 864e5;
    if (![...ocupados.keys()].every(longe)) continue;
    const ontem = ocupados.get([...ocupados.keys()].filter((x) => x < dia).sort().at(-1) ?? "");
    // A primeira da lista com playlist diferente da da estreia anterior (sem playlist conhecida, serve qualquer uma).
    let k = livres.findIndex((i) => !ontem?.playlist || !i.playlist || i.playlist !== ontem.playlist);
    if (k < 0) k = 0;
    const [escolhido] = livres.splice(k, 1);
    const erro = await marcarNaAgenda(escolhido.id, dia, db);
    if (erro) continue;
    ocupados.set(dia, { ...escolhido, publicar_em: horarioDoDia(tp.agenda, dia).toISOString() });
    marcados.push({ id: escolhido.id, dia });
  }
  return marcados;
}

/**
 * Fila na ordem da agenda: roteiros e produções pendentes de vídeos com estreia mais cedo vêm primeiro
 * (sem data por último). Só mexe em tarefas que já podiam rodar (não adianta tarefa esperando nova tentativa).
 */
export async function reordenarFila(canalId: string, db: Banco = supabaseServico()) {
  const agora = new Date().toISOString();
  const { data: tarefas } = await db.from("tarefas").select("id, video_id, executar_apos").eq("canal_id", canalId).eq("status", "pendente").in("tipo", ["roteiro", "producao"]).lte("executar_apos", agora);
  if (!tarefas?.length) return;
  const ids = [...new Set(tarefas.map((t) => t.video_id).filter(Boolean))] as string[];
  const { data: vs } = await db.from("videos").select("id, publicar_em").in("id", ids);
  const estreia = new Map((vs ?? []).map((v) => [v.id, v.publicar_em ? Date.parse(v.publicar_em) : Infinity]));
  const ordenadas = [...tarefas].sort((a, b) => (estreia.get(a.video_id!) ?? Infinity) - (estreia.get(b.video_id!) ?? Infinity) || Date.parse(a.executar_apos) - Date.parse(b.executar_apos));
  // Datas antigas e crescentes: a ordem de executar_apos é a ordem em que o worker pega (envios priorizados usam 2000-01-01).
  const base = Date.parse("2001-01-01T00:00:00Z");
  for (const [k, t] of ordenadas.entries()) await db.from("tarefas").update({ executar_apos: new Date(base + k * 60_000).toISOString() }).eq("id", t.id).eq("status", "pendente");
}
