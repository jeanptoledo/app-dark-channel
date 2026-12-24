import type { SupabaseClient } from "@supabase/supabase-js";

type Tarefa = { video_id: string | null; tipo: string; status: string; executar_apos: string | null; erro: string | null };

const FUSO = "America/Sao_Paulo";

/** "hoje às 18:21", "amanhã às 00:21" ou "27/12 às 12:00", no horário de Brasília. */
export function quandoCurto(d: Date, agora = new Date()) {
  const dia = (x: Date) => x.toLocaleDateString("pt-BR", { timeZone: FUSO, day: "2-digit", month: "2-digit" });
  const hora = d.toLocaleTimeString("pt-BR", { timeZone: FUSO, hour: "2-digit", minute: "2-digit" });
  const nome = dia(d) === dia(agora) ? "hoje" : dia(d) === dia(new Date(agora.getTime() + 24 * 3600e3)) ? "amanhã" : dia(d);
  return `${nome} às ${hora}`;
}

/** Aviso parado de uma tarefa que ainda não começou (ou null se ela está rodando: aí vale a barra de andamento). */
export function avisoDeEspera(t: Omit<Tarefa, "video_id">, agora = new Date()): string | null {
  if (t.status !== "pendente") return null;
  const apos = t.executar_apos ? new Date(t.executar_apos) : agora;
  const futuro = apos.getTime() > agora.getTime();
  const erro = t.erro ?? "";
  const quando = quandoCurto(apos, agora).replace(/^(?=\d)/, "em ");
  if (t.tipo === "publicar") {
    if (/uploadLimitExceeded|exceeded the number of videos/i.test(erro))
      return `O YouTube atingiu o limite de envios do dia. ${futuro ? `Nova tentativa ${quando}.` : "Nova tentativa em instantes."}`;
    if (erro) return `O envio ao YouTube falhou. ${futuro ? `Nova tentativa ${quando}.` : "Nova tentativa em instantes."}`;
    return futuro ? `Aprovado. Sobe ao YouTube ${quando}.` : "Aprovado. Na fila para subir ao YouTube.";
  }
  const motivo = /credit balance is too low/i.test(erro) ? "Pausado: acabou o crédito da Anthropic. " : /daily free allocation|neurons/i.test(erro) ? "Pausado: acabou a cota de imagens do dia. " : "";
  return `${motivo}${futuro ? `Na fila. Começa a partir de ${quandoCurto(apos, agora)}.` : "Na fila. Começa quando o worker terminar o que está fazendo."}`;
}

/** Aviso de espera por vídeo. Vídeo com tarefa rodando fica de fora. */
export async function esperas(db: SupabaseClient, ids: string[]): Promise<Record<string, string>> {
  if (!ids.length) return {};
  const { data } = await db.from("tarefas").select("video_id, tipo, status, executar_apos, erro").in("video_id", ids).in("status", ["pendente", "rodando"]).order("executar_apos");
  const lista = (data ?? []) as Tarefa[];
  const rodando = new Set(lista.filter((t) => t.status === "rodando").map((t) => t.video_id));
  const r: Record<string, string> = {};
  for (const t of lista) {
    if (!t.video_id || rodando.has(t.video_id) || r[t.video_id]) continue;
    const aviso = avisoDeEspera(t);
    if (aviso) r[t.video_id] = aviso;
  }
  return r;
}
