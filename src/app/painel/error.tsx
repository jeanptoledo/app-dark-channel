"use client";

import { useEffect } from "react";
import { avisar } from "@/components/Avisos";

export default function Erro({ error, reset }: { error: Error; reset: () => void }) {
  useEffect(() => avisar("Algo deu errado nessa ação. Tente de novo.", "erro"), [error]);
  return (
    <div className="cartao border-destaque">
      <p className="mb-3 text-sm text-destaque">Algo deu errado: {error.message || "erro inesperado"}</p>
      <button className="botao-secundario" onClick={reset}>Tentar de novo</button>
    </div>
  );
}
