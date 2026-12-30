"use client";

import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { Progresso } from "./Progresso";

export type TarefaPautas = {
  status: string;
  erro: string | null;
  tentativas: number;
  max_tentativas: number;
  executar_apos: string;
  criado_em: string;
  atualizado_em: string;
} | null;

const hora = (iso: string) => new Date(iso).toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit", timeZone: "America/Sao_Paulo" });

function lerJson(s: string | null): Record<string, unknown> | null {
  if (!s?.startsWith("{")) return null;
  try {
    return JSON.parse(s) as Record<string, unknown>;
  } catch {
    return null;
  }
}

/** Recarrega a página a cada 5 s enquanto a geração de pautas está na fila ou rodando. */
function Recarregar() {
  const router = useRouter();
  useEffect(() => {
    const id = setInterval(() => { if (!document.hidden) router.refresh(); }, 20_000);
    return () => clearInterval(id);
  }, [router]);
  return null;
}

/** Mostra em que pé está o último pedido de pautas do canal: na fila, rodando (com etapa), pronto ou com erro. */
export function AndamentoPautas({ tarefa }: { tarefa: TarefaPautas }) {
  const [agora] = useState(() => Date.now());
  if (!tarefa) return null;
  const dados = lerJson(tarefa.erro);

  if (tarefa.status === "rodando") {
    const etapa = typeof dados?.etapa === "string" ? dados.etapa : "Começando";
    const pct = typeof dados?.pct === "number" ? dados.pct : null;
    const inicio = typeof dados?.inicio === "string" ? dados.inicio : tarefa.atualizado_em;
    return (
      <div className="rounded-lg border border-linha p-3">
        <p className="mb-2 text-sm font-medium">Gerando pautas (leva de 2 a 5 min)</p>
        <Progresso dados={{ etapa, pct, inicio }} />
      </div>
    );
  }

  if (tarefa.status === "pendente") {
    const depois = new Date(tarefa.executar_apos).getTime() > agora + 60_000;
    const falha = tarefa.erro && !dados ? tarefa.erro : null;
    return (
      <div className="rounded-lg border border-linha p-3 text-sm">
        <Recarregar />
        <p className="flex items-center gap-2 font-medium">
          <span className="h-3 w-3 animate-spin rounded-full border-2 border-current border-t-transparent" aria-hidden />
          {depois ? `Pedido de pautas agendado para ${hora(tarefa.executar_apos)}` : "Pedido de pautas na fila. O worker começa em instantes."}
        </p>
        {falha && (
          <p className="mt-1 text-xs text-suave">
            A tentativa {tarefa.tentativas} de {tarefa.max_tentativas} falhou: {falha.slice(0, 200)}
          </p>
        )}
      </div>
    );
  }

  // Terminou: mostra o resultado só se for recente (até 12 h).
  if (agora - new Date(tarefa.atualizado_em).getTime() > 12 * 3600_000) return null;
  if (tarefa.status === "falhou") {
    return (
      <div className="rounded-lg border border-destaque/60 p-3 text-sm">
        <p className="font-medium">A geração de pautas falhou às {hora(tarefa.atualizado_em)}.</p>
        <p className="mt-1 text-xs text-suave">{(tarefa.erro ?? "").slice(0, 300)}</p>
        <p className="mt-1 text-xs text-suave">Pode pedir de novo pelo botão.</p>
      </div>
    );
  }
  const resumo = typeof dados?.resumo === "string" ? dados.resumo : "Pautas geradas";
  return (
    <div className="rounded-lg border border-ok/50 p-3 text-sm">
      <p className="font-medium">✓ Pronto às {hora(tarefa.atualizado_em)}: {resumo}.</p>
    </div>
  );
}
