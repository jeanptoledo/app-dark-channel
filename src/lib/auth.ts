import "server-only";
import { redirect } from "next/navigation";
import { cache } from "react";
import { supabaseServidor } from "./supabase/servidor";

export type Usuario = { id: string; email: string; nome: string };

/** Quem está logado e tem perfil de admin (uma consulta por requisição). */
export const usuarioAtual = cache(async (): Promise<Usuario | null> => {
  const sb = await supabaseServidor();
  const { data } = await sb.auth.getClaims();
  const claims = data?.claims;
  if (!claims) return null;
  const { data: perfil } = await sb.from("perfis").select("nome, papel").eq("id", claims.sub).maybeSingle();
  if (!perfil || perfil.papel !== "admin") return null;
  return { id: claims.sub, email: String(claims.email ?? ""), nome: perfil.nome };
});

export async function exigirAdmin() {
  const u = await usuarioAtual();
  if (!u) redirect("/entrar?erro=sem-acesso");
  return u;
}
