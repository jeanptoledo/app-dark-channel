"use client";

import { useEffect, useState } from "react";

type Aviso = { id: number; texto: string; tipo: "ok" | "erro" | "info" };

/** Mostra um aviso (toast) no canto da tela. Pode ser chamado de qualquer componente do navegador. */
export function avisar(texto: string, tipo: Aviso["tipo"] = "info") {
  window.dispatchEvent(new CustomEvent("aviso", { detail: { texto, tipo } }));
}

export function Avisos() {
  const [lista, setLista] = useState<Aviso[]>([]);
  useEffect(() => {
    let n = 0;
    const ouvir = (e: Event) => {
      const { texto, tipo } = (e as CustomEvent<{ texto: string; tipo: Aviso["tipo"] }>).detail;
      const id = ++n;
      setLista((l) => [...l, { id, texto, tipo }]);
      setTimeout(() => setLista((l) => l.filter((a) => a.id !== id)), 5000);
    };
    window.addEventListener("aviso", ouvir);
    return () => window.removeEventListener("aviso", ouvir);
  }, []);
  return (
    <div className="pointer-events-none fixed bottom-4 right-4 z-50 flex max-w-sm flex-col gap-2" aria-live="polite">
      {lista.map((a) => (
        <div
          key={a.id}
          className={`pointer-events-auto rounded-lg border px-4 py-3 text-sm shadow-lg ${
            a.tipo === "ok" ? "border-ok bg-cartao text-ok" : a.tipo === "erro" ? "border-destaque bg-cartao text-destaque" : "border-linha bg-cartao text-texto"
          }`}
        >
          {a.texto}
        </div>
      ))}
    </div>
  );
}
