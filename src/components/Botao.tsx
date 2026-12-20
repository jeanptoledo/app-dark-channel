"use client";

import { useEffect, useRef } from "react";
import { useFormStatus } from "react-dom";
import { avisar } from "./Avisos";

/**
 * Botão de formulário com retorno: fica desabilitado com "Aguarde..." enquanto a ação roda
 * e mostra um aviso quando termina.
 */
export function Botao({
  children,
  className = "botao-principal",
  mensagem,
  aguarde = "Aguarde...",
}: {
  children: React.ReactNode;
  className?: string;
  mensagem?: string;
  aguarde?: string;
}) {
  const { pending } = useFormStatus();
  const antes = useRef(false);
  useEffect(() => {
    if (antes.current && !pending && mensagem) avisar(mensagem, "ok");
    antes.current = pending;
  }, [pending, mensagem]);
  return (
    <button className={className} disabled={pending} aria-busy={pending}>
      {pending && <span className="h-3.5 w-3.5 animate-spin rounded-full border-2 border-current border-t-transparent" aria-hidden />}
      {pending ? aguarde : children}
    </button>
  );
}
