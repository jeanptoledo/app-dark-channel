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

export async function pedirPautas(canalId: string) {
  await exigirAdmin();
  await fluxo.pedirPautas(canalId);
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

export async function alternarCanal(canalId: string, ativo: boolean) {
  await exigirAdmin();
  await supabaseServico().from("canais").update({ ativo }).eq("id", canalId);
  atualizar();
}

