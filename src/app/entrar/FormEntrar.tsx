"use client";
import { useActionState } from "react";
import { entrar } from "./acoes";

export function FormEntrar({ volta, erroInicial }: { volta: string; erroInicial: string | null }) {
  const [erro, acao, enviando] = useActionState(entrar, erroInicial);
  return (
    <form action={acao} className="flex flex-col gap-3">
      <input type="hidden" name="volta" value={volta} />
      <input className="campo" name="email" type="email" placeholder="E-mail" autoComplete="email" required />
      <input className="campo" name="senha" type="password" placeholder="Senha" autoComplete="current-password" required />
      {erro && <p className="text-sm text-destaque">{erro}</p>}
      <button className="botao-principal" disabled={enviando}>{enviando ? "Entrando..." : "Entrar"}</button>
    </form>
  );
}
