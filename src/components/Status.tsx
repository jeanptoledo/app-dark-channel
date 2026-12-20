const NOMES: Record<string, [string, string]> = {
  pesquisando: ["Escrevendo roteiro", "text-suave"],
  aguardando_roteiro: ["Aprovar roteiro", "text-alerta"],
  produzindo: ["Produzindo", "text-suave"],
  aguardando_ok: ["OK final", "text-alerta"],
  publicando: ["Publicando", "text-suave"],
  agendado: ["Agendado", "text-ok"],
  publicado: ["Publicado", "text-ok"],
  rejeitado: ["Rejeitado", "text-suave"],
  erro: ["Erro", "text-destaque"],
};

export function Status({ status }: { status: string }) {
  const [nome, cor] = NOMES[status] ?? [status, "text-suave"];
  return <span className={`text-xs font-medium uppercase tracking-wide ${cor}`}>{nome}</span>;
}

export const usd = (n: number) => `US$ ${n.toFixed(2)}`;
