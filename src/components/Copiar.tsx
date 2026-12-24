"use client";
import { useState } from "react";

/** Texto com botão de copiar (para colar em outro app no celular). */
export function Copiar({ rotulo, texto }: { rotulo: string; texto: string }) {
  const [ok, setOk] = useState(false);
  return (
    <div className="mt-3">
      <div className="flex items-center justify-between gap-2">
        <span className="text-sm font-medium">{rotulo}</span>
        <button
          type="button"
          className="botao-secundario"
          onClick={async () => {
            await navigator.clipboard.writeText(texto);
            setOk(true);
            setTimeout(() => setOk(false), 2000);
          }}
        >
          {ok ? "Copiado" : "Copiar"}
        </button>
      </div>
      <p className="mt-1 whitespace-pre-wrap text-sm select-text">{texto}</p>
    </div>
  );
}
