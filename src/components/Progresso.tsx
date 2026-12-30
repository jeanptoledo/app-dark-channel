"use client";

import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";

export type DadosProgresso = { etapa: string; pct: number | null; inicio: string; atualizado?: string; /** Nada rodando no app: só o aviso, sem barra. */ parado?: boolean } | null;

const fmt = (s: number) => (s < 60 ? `${Math.max(1, Math.round(s))} s` : `${Math.round(s / 60)} min`);

/**
 * Barra de progresso da produção; recarrega os dados do servidor a cada 20 s enquanto o vídeo está em andamento.
 * Com `espera` (a tarefa ainda não começou), mostra só o aviso parado e confere a cada 1 min se começou.
 */
export function Progresso({ dados, compacto = false, espera }: { dados: DadosProgresso; compacto?: boolean; espera?: string }) {
  const router = useRouter();
  const [agora, setAgora] = useState(() => Date.now());
  useEffect(() => {
    const id = setInterval(() => {
      setAgora(Date.now());
      if (!document.hidden) router.refresh(); // aba escondida não gasta tráfego do banco
    }, espera || dados?.parado ? 60_000 : 20_000);
    return () => clearInterval(id);
  }, [router, espera, dados?.parado]);

  if (espera) return <p className={`text-xs text-suave ${compacto ? "w-40" : ""}`}>{espera}</p>;
  if (dados?.parado) return <p className={`text-xs text-suave ${compacto ? "w-40" : ""}`}>{dados.etapa}</p>;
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
