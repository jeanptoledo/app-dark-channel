"use client";
import { useActionState } from "react";
import { trocarSenha } from "./acoes";

export function FormSenha() {
  const [msg, acao, enviando] = useActionState(trocarSenha, null);
  return (
    <form action={acao} className="flex max-w-sm flex-col gap-3">
      <input className="campo" name="senha" type="password" placeholder="Nova senha" autoComplete="new-password" required />
      <input className="campo" name="confirmar" type="password" placeholder="Repita a nova senha" autoComplete="new-password" required />
      {msg && <p className={`text-sm ${msg === "Senha alterada." ? "text-ok" : "text-destaque"}`}>{msg}</p>}
      <button className="botao-principal" disabled={enviando}>{enviando ? "Salvando..." : "Trocar senha"}</button>
    </form>
  );
}
