import { createClient } from "@supabase/supabase-js";

/**
 * Cliente com a chave secreta (ignora as regras de acesso). Usado pelo worker e pelo servidor do painel,
 * sempre depois de conferir quem está pedindo. Nunca importar em componente de navegador.
 */
export function supabaseServico() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const chave = process.env.SUPABASE_SECRET_KEY;
  if (!url || !chave) throw new Error("Faltam NEXT_PUBLIC_SUPABASE_URL e SUPABASE_SECRET_KEY (veja .env.example).");
  return createClient(url, chave, { auth: { persistSession: false, autoRefreshToken: false } });
}

export type Banco = ReturnType<typeof supabaseServico>;
