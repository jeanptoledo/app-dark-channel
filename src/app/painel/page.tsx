import Link from "next/link";
import { Progresso, type DadosProgresso } from "@/components/Progresso";
import { Status, usd } from "@/components/Status";
import { TagVoz } from "@/components/TagVoz";
import { esperas } from "@/lib/espera";
import { supabaseServico } from "@/lib/core/banco";
import { nomeDaVoz, validarTemplate } from "@/lib/core/template";
import { resumir, total, type LinhaCusto } from "@/lib/consumo";

export const dynamic = "force-dynamic";

type Linha = { id: string; titulo: string; status: string; atualizado_em: string; erro: string | null; progresso: DadosProgresso; voz: string | null; canais: { nome: string; template: unknown } | null };

/** Voz do vídeo (escolhida ou a padrão do canal) e as opções do canal. */
function vozDe(v: Linha) {
  try {
    const t = validarTemplate(v.canais?.template);
    return { nome: nomeDaVoz(t, v.voz), opcoes: Object.keys(t.voz.vozes) };
  } catch {
    return { nome: v.voz ?? "padrão", opcoes: [] };
  }
}

function Lista({ titulo, videos, vazio, espera = {} }: { titulo: string; videos: Linha[]; vazio: string; espera?: Record<string, string> }) {
  return (
    <section className="mb-8">
      <h2 className="mb-3 text-sm font-semibold uppercase tracking-wide text-suave">{titulo}</h2>
      {videos.length === 0 ? (
        <p className="text-sm text-suave">{vazio}</p>
      ) : (
        <ul className="flex flex-col gap-2">
          {videos.map((v) => {
            const voz = vozDe(v);
            return (
              <li key={v.id}>
                <Link href={`/painel/videos/${v.id}`} className="cartao flex items-center gap-4 hover:border-suave">
                  <div className="min-w-0 flex-1">
                    <p className="truncate font-medium">{v.titulo}</p>
                    <div className="mt-1 flex flex-wrap items-center gap-2 text-xs text-suave">
                      <span>{v.canais?.nome} · {new Date(v.atualizado_em).toLocaleString("pt-BR", { timeZone: "America/Sao_Paulo", dateStyle: "short", timeStyle: "short" })}</span>
                      <TagVoz nome={voz.nome} vozes={voz.opcoes} />
                    </div>
                    {v.erro && <p className="mt-1 truncate text-xs text-destaque">{v.erro}</p>}
                  </div>
                  {["pesquisando", "produzindo", "publicando"].includes(v.status) && <Progresso dados={v.progresso} espera={espera[v.id]} compacto />}
                  <Status status={v.status} />
                </Link>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}

export default async function Aprovacoes() {
  const db = supabaseServico();
  const inicioMes = new Date();
  inicioMes.setUTCDate(1);
  inicioMes.setUTCHours(0, 0, 0, 0);
  const [{ data: videos }, { data: custos }, { count: pautas }] = await Promise.all([
    db.from("videos").select("id, titulo, status, atualizado_em, erro, progresso, voz, canais(nome, template)").order("atualizado_em", { ascending: false }).limit(100),
    db.from("custos").select("provedor, item, usd, tokens_entrada, tokens_saida, quantidade, unidade, video_id, criado_em").gte("criado_em", inicioMes.toISOString()),
    db.from("ideias").select("id", { count: "exact", head: true }).eq("status", "nova"),
  ]);
  const todos = (videos ?? []) as unknown as Linha[];
  const por = (...s: string[]) => todos.filter((v) => s.includes(v.status));
  const espera = await esperas(db, por("pesquisando", "produzindo", "publicando").map((v) => v.id));
  const gastoMes = total(resumir((custos ?? []) as LinhaCusto[]));

  return (
    <>
      <div className="mb-8 grid grid-cols-2 gap-3 sm:grid-cols-4">
        <div className="cartao"><p className="text-xs text-suave">Esperando você</p><p className="text-2xl font-semibold">{por("aguardando_roteiro", "aguardando_ok").length}</p></div>
        <div className="cartao"><p className="text-xs text-suave">Em produção</p><p className="text-2xl font-semibold">{por("pesquisando", "produzindo", "publicando").length}</p></div>
        <Link href="/painel/pautas" className="cartao hover:border-suave"><p className="text-xs text-suave">Pautas para escolher</p><p className="text-2xl font-semibold">{pautas ?? 0}</p></Link>
        <Link href="/painel/consumo" className="cartao hover:border-suave"><p className="text-xs text-suave">Gasto de API no mês</p><p className="text-2xl font-semibold">{usd(gastoMes)}</p></Link>
      </div>
      <Lista titulo="Esperando sua aprovação" videos={por("aguardando_roteiro", "aguardando_ok", "erro")} vazio="Nada pendente. Escolha uma pauta para começar um vídeo." />
      <Lista titulo="Em produção" espera={espera} videos={por("pesquisando", "produzindo", "publicando")} vazio="Nenhum vídeo em produção." />
      <Lista titulo="Rejeitados (para refazer)" videos={por("rejeitado").slice(0, 20)} vazio="Nenhum vídeo rejeitado." />
      <Lista titulo="Publicados e agendados" videos={por("agendado", "publicado").slice(0, 20)} vazio="Nenhum vídeo publicado ainda." />
    </>
  );
}
