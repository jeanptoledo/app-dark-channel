"use server";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { parse } from "yaml";
import { exigirAdmin } from "@/lib/auth";
import { supabaseServico } from "@/lib/core/banco";
import { validarTemplate } from "@/lib/core/template";
import * as fluxo from "@/lib/fluxo";

// Toda ação confere o login de admin antes de mexer no banco com a chave secreta.

function atualizar(videoId?: string) {
  revalidatePath("/painel", "layout");
  if (videoId) revalidatePath(`/painel/videos/${videoId}`);
}

export async function aprovarIdeia(id: string) {
  await exigirAdmin();
  const videoId = await fluxo.aprovarIdeia(id);
  atualizar();
  return videoId;
}

export async function descartarIdeia(id: string) {
  await exigirAdmin();
  await fluxo.descartarIdeia(id);
  atualizar();
}

/** Traz de volta uma pauta que o comitê descartou (o dono discorda do comitê). */
export async function recuperarIdeia(id: string) {
  await exigirAdmin();
  await supabaseServico().from("ideias").update({ status: "nova" }).eq("id", id).eq("status", "descartada");
  atualizar();
}

export async function pedirPautas(canalId: string, form?: FormData) {
  await exigirAdmin();
  const foco = form
    ? [...form.getAll("tema").map(String), ...String(form.get("outro") ?? "").split("\n")].map((x) => x.trim()).filter(Boolean).slice(0, 12)
    : [];
  await fluxo.pedirPautas(canalId, undefined, foco);
  atualizar();
}

export async function aprovarRoteiro(videoId: string, form: FormData) {
  await exigirAdmin();
  const clipes = form.has("clipes_opcao") ? form.get("clipes") === "on" : undefined;
  await fluxo.aprovarRoteiro(videoId, undefined, String(form.get("voz") ?? "") || undefined, clipes);
  atualizar(videoId);
}

export async function pedirNovoRoteiro(videoId: string, form: FormData) {
  await exigirAdmin();
  await fluxo.pedirNovoRoteiro(videoId, String(form.get("nota") ?? ""));
  atualizar(videoId);
}

export async function aprovarFinal(videoId: string) {
  await exigirAdmin();
  await fluxo.aprovarFinal(videoId);
  atualizar(videoId);
}

export async function rejeitarFinal(videoId: string, form: FormData) {
  await exigirAdmin();
  await fluxo.rejeitarFinal(videoId, String(form.get("nota") ?? ""));
  atualizar(videoId);
}

export async function reenviar(videoId: string) {
  await exigirAdmin();
  await fluxo.reenviar(videoId);
  atualizar(videoId);
}

export async function vincularVideo(videoId: string, form: FormData) {
  await exigirAdmin();
  let msg: string | null;
  try {
    msg = await fluxo.vincularVideo(videoId, String(form.get("link") ?? ""));
  } catch (e) {
    msg = e instanceof Error ? e.message.slice(0, 200) : "Erro ao falar com o YouTube.";
  }
  atualizar(videoId);
  redirect(`/painel/videos/${videoId}?vinculo=${encodeURIComponent(msg ?? "ok")}`);
}

export async function aplicarCapa(videoId: string, variacao = 1) {
  await exigirAdmin();
  const msg = await fluxo.aplicarCapa(videoId, variacao);
  atualizar(videoId);
  redirect(`/painel/videos/${videoId}?vinculo=${encodeURIComponent(msg ?? `capa-ok-${variacao}`)}`);
}

export async function refazer(videoId: string, modo: "roteiro" | "producao", form: FormData) {
  await exigirAdmin();
  await fluxo.refazer(videoId, modo, String(form.get("nota") ?? ""));
  atualizar(videoId);
}

export async function refazerAnimacoes(videoId: string) {
  await exigirAdmin();
  await fluxo.refazerAnimacoes(videoId);
  atualizar(videoId);
}

export async function tentarDeNovo(videoId: string) {
  await exigirAdmin();
  await fluxo.tentarDeNovo(videoId);
  atualizar(videoId);
}

/** Salva o template do canal editado no painel (YAML), validando antes. */
export async function salvarTemplate(canalId: string, _: string | null, form: FormData): Promise<string | null> {
  await exigirAdmin();
  try {
    const t = validarTemplate(parse(String(form.get("yaml") ?? "")));
    const { error } = await supabaseServico().from("canais").update({ template: t, template_slug: t.slug }).eq("id", canalId);
    if (error) return `Erro ao salvar: ${error.message}`;
    atualizar();
    return "Template salvo.";
  } catch (e) {
    return `Template inválido: ${e instanceof Error ? e.message.slice(0, 600) : String(e)}`;
  }
}

/** Formulário amigável de configurações: muda só os campos principais do template e valida tudo. */
export async function salvarConfiguracoes(canalId: string, _: string | null, form: FormData): Promise<string | null> {
  await exigirAdmin();
  const db = supabaseServico();
  const { data: canal } = await db.from("canais").select("template").eq("id", canalId).single();
  if (!canal) return "Canal não encontrado.";
  const t = structuredClone(canal.template) as Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any
  const num = (k: string) => Number(String(form.get(k) ?? "").replace(",", "."));
  const liga = (k: string) => form.get(k) === "on";
  const linhas = (k: string) => String(form.get(k) ?? "").split("\n").map((x) => x.trim()).filter(Boolean);
  t.formato = { ...t.formato, duracao_minutos: num("duracao"), palavras_por_minuto: num("ppm"), segundos_por_cena: num("segCena"), abertura_com_titulo: liga("abertura"), abertura_segundos: num("aberturaSeg"), introducao_com_capitulos: liga("capitulos") };
  const voz = String(form.get("voz") ?? "");
  t.voz = { ...t.voz, velocidade: num("velocidade"), ...(t.voz?.vozes?.[voz] ? { voz_id: t.voz.vozes[voz] } : {}) };
  t.visual = { ...t.visual, legendas: liga("legendas"), imagens_reais: liga("reais"), estilo: String(form.get("estilo") ?? t.visual.estilo), volume_musica: num("volume"), clipes: { ...(t.visual?.clipes ?? {}), ativo: liga("clipes"), quantidade: num("qtdClipes") } };
  t.capa = { ...t.capa, variacoes: num("variacoes") };
  const horarios = String(form.get("horaShorts") ?? "").split(/[\s,;]+/).filter((x) => /^([01]\d|2[0-3]):[0-5]\d$/.test(x));
  t.shorts = { ...(t.shorts ?? {}), ativo: liga("shorts"), quantidade: num("qtdShorts"), horarios: horarios.length ? horarios : undefined };
  // Campo de segunda a domingo; o template guarda de domingo a sábado.
  const semana = String(form.get("horarioSemana") ?? "").split(/[\s,;]+/).filter((x) => /^([01]\d|2[0-3]):[0-5]\d$/.test(x));
  if (semana.length !== 7) return "Preencha os 7 horários de estreia, de segunda a domingo, separados por vírgula.";
  t.agenda = { ...t.agenda, videos_por_semana: num("porSemana"), horarios_semana: [semana[6], ...semana.slice(0, 6)] };
  t.aprovacao = { ...t.aprovacao, pauta: liga("aprovaPauta"), roteiro: liga("aprovaRoteiro") };
  t.qualidade = { ...t.qualidade, checagem_de_fatos: liga("checagem"), revisao_final: liga("revisaoFinal"), licoes: { pauta: linhas("licoesPauta"), plano: linhas("licoesPlano"), titulo: linhas("licoesTitulo") }, comite: { ...(t.qualidade?.comite ?? {}), ativo: liga("comite"), ciclos: num("ciclos"), nota_minima: num("notaMinima"), esqueleto: liga("esqueleto"), completude: liga("completude"), imagens: liga("arte") } };
  t.pauta = { ...t.pauta, pesquisa_funda: liga("pesquisaFunda"), ideias_por_rodada: num("ideias"), temas: linhas("temas"), vetados: linhas("vetados") };
  try {
    const valido = validarTemplate(t);
    const { error } = await db.from("canais").update({ template: valido }).eq("id", canalId);
    if (error) return `Erro ao salvar: ${error.message}`;
    atualizar();
    return "Configurações salvas. Valem a partir do próximo vídeo.";
  } catch (e) {
    return `Algum valor ficou fora do permitido: ${e instanceof Error ? e.message.slice(0, 300) : String(e)}`;
  }
}

export async function alternarCanal(canalId: string, ativo: boolean) {
  await exigirAdmin();
  await supabaseServico().from("canais").update({ ativo }).eq("id", canalId);
  atualizar();
}



// ---------------------------------------------------------------- Agenda do app

/** Marca a data de estreia (campo "dia" do formulário, AAAA-MM-DD) ou tira da agenda (sem "dia"). */
export async function marcarNaAgenda(videoId: string, form?: FormData) {
  await exigirAdmin();
  const { marcarNaAgenda } = await import("@/lib/agenda");
  const dia = String(form?.get("dia") ?? "").trim() || null;
  const erro = await marcarNaAgenda(videoId, dia);
  revalidatePath("/painel/agenda");
  atualizar(videoId);
  if (erro) redirect(`/painel/agenda?erro=${encodeURIComponent(erro)}`);
}

/** Preenche os dias livres com os vídeos sem data, sem repetir playlist em dias seguidos. */
export async function organizarAgenda(canalId: string) {
  await exigirAdmin();
  const { organizarAgenda } = await import("@/lib/agenda");
  const feitos = await organizarAgenda(canalId);
  revalidatePath("/painel/agenda");
  atualizar();
  redirect(`/painel/agenda?ok=${encodeURIComponent(feitos.length ? `${feitos.length} vídeo(s) marcados na agenda.` : "Nenhum vídeo sem data para marcar.")}`);
}
