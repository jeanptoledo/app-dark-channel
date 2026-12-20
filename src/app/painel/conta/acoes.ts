"use server";
import { exigirAdmin } from "@/lib/auth";
import { supabaseServidor } from "@/lib/supabase/servidor";

export async function trocarSenha(_: string | null, form: FormData): Promise<string | null> {
  await exigirAdmin();
  const senha = String(form.get("senha") ?? "");
  if (senha.length < 10) return "Use pelo menos 10 caracteres.";
  if (senha !== String(form.get("confirmar") ?? "")) return "As senhas não conferem.";
  const sb = await supabaseServidor();
  const { error } = await sb.auth.updateUser({ password: senha });
  return error ? `Erro: ${error.message}` : "Senha alterada.";
}
