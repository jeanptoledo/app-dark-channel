"use client";

import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";

export type DadosProgresso = { etapa: string; pct: number | null; inicio: string; atualizado?: string } | null;

const fmt = (s: number) => (s < 60 ? `${Math.max(1, Math.round(s))} s` : `${Math.round(s / 60)} min`);

/** Barra de progresso da produção; recarrega os dados do servidor a cada 5 s enquanto o vídeo está em andamento. */
export function Progresso({ dados, compacto = false }: { dados: DadosProgresso; compacto?: boolean }) {
  const router = useRouter();
  const [agora, setAgora] = useState(() => Date.now());
  useEffect(() => {
    const id = setInterval(() => {
      setAgora(Date.now());
      router.refresh();
    }, 5000);
    return () => clearInterval(id);
  }, [router]);

  if (!dados) return <p className="text-xs text-suave">Na fila do worker…</p>;
  const decorrido = (agora - new Date(dados.inicio).getTime()) / 1000;
  const pct = dados.pct;
  const restante = pct && pct >= 3 && pct < 100 ? (decorrido / pct) * (100 - pct) : null;
  return (
    <div className={compacto ? "w-40" : "w-full"}>
      <div className="h-2 w-full overflow-hidden rounded-full bg-linha">
        {pct === null ? (
          <div className="h-full w-1/3 animate-pulse rounded-full bg-ok" />
        ) : (
          <div className="h-full rounded-full bg-ok transition-all duration-700" style={{ width: `${pct}%` }} />
        )}
      </div>
      <p className="mt-1 text-xs text-suave">
        {pct !== null && <b className="text-texto">{pct}% · </b>}
        {dados.etapa}
        {!compacto && <> · {fmt(decorrido)} decorridos{restante !== null && <> · faltam ~{fmt(restante)}</>}</>}
      </p>
    </div>
  );
}
