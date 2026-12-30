import type { Metadata } from "next";
import { AndamentoPautas, type TarefaPautas } from "@/components/AndamentoPautas";
import { Botao } from "@/components/Botao";
import { dataEspecial, diaPlanejado } from "@/lib/core/agenda";
import { supabaseServico } from "@/lib/core/banco";
import { aprovarIdeia, descartarIdeia, pedirPautas, recuperarIdeia } from "../acoes";

export const metadata: Metadata = { title: "Pautas" };
export const dynamic = "force-dynamic";

function temasDe(template: unknown): string[] {
  const t = template as { pauta?: { temas?: unknown } } | null;
  return Array.isArray(t?.pauta?.temas) ? (t!.pauta!.temas as unknown[]).map(String) : [];
}

export default async function Pautas() {
  const db = supabaseServico();
  const [{ data: canais }, { data: ideias }, { data: tarefas }, { data: recusadas }] = await Promise.all([
    db.from("canais").select("id, nome, template").eq("ativo", true).order("criado_em"),
    db.from("ideias").select("id, canal_id, titulo, pergunta_central, resumo, pontuacao, motivo").eq("status", "nova").order("pontuacao", { ascending: false }),
    db.from("tarefas").select("canal_id, status, erro, tentativas, max_tentativas, executar_apos, criado_em, atualizado_em").eq("tipo", "gerar_ideias").order("criado_em", { ascending: false }).limit(20),
    db.from("ideias").select("id, canal_id, titulo, pergunta_central, pontuacao, motivo").eq("status", "descartada").like("motivo", "Descartada pelo comitê%")
      .gte("criado_em", new Date(Date.now() - 7 * 24 * 3600_000).toISOString()).order("criado_em", { ascending: false }).limit(60),
  ]);
  if (!canais?.length) return <p className="text-suave">Nenhum canal ainda. Crie um com <code>npm run canal -- criar templates/historia-misterios.yaml &quot;Nome&quot;</code>.</p>;

  return (
    <div className="flex flex-col gap-10">
      {canais.map((c) => {
        // As combinadas para um dia vêm primeiro, na ordem das datas.
        const doCanal = (ideias ?? []).filter((i) => i.canal_id === c.id).map((i) => ({ ...i, dia: diaPlanejado(i.motivo).dia, ...dataEspecial(diaPlanejado(i.motivo).motivo) }))
          .sort((a, b) => (a.dia ?? "9999").localeCompare(b.dia ?? "9999"));
        const tarefa = ((tarefas ?? []).find((t) => t.canal_id === c.id) ?? null) as TarefaPautas;
        const emAndamento = tarefa?.status === "pendente" || tarefa?.status === "rodando";
        return (
          <section key={c.id}>
            <div className="mb-3 flex items-center gap-3">
              <h2 className="text-lg font-semibold">{c.nome}</h2>
            </div>
            <form action={pedirPautas.bind(null, c.id)} className="cartao mb-4 flex flex-col gap-3">
              <p className="text-sm font-medium">Gerar pautas</p>
              <details className="text-sm">
                <summary className="cursor-pointer text-suave">Escolher temas (sem escolher, usa todos os temas do canal)</summary>
                <div className="mt-2 flex flex-col gap-2">
                  {temasDe(c.template).map((tema) => (
                    <label key={tema} className="flex items-start gap-2">
                      <input type="checkbox" name="tema" value={tema} className="mt-1" />
                      <span>{tema}</span>
                    </label>
                  ))}
                </div>
              </details>
              <input name="outro" className="campo text-sm" placeholder="Outro assunto (opcional). Ex.: origem de ditados populares do Nordeste" />
              <p className="text-xs text-suave">O comitê de pautas dá nota de views e de integridade e descarta o que não tem fonte confiável.</p>
              <AndamentoPautas tarefa={tarefa} />
              {emAndamento ? (
                <p className="text-xs text-suave">Já tem um pedido em andamento. As pautas aparecem logo abaixo quando ele terminar.</p>
              ) : (
                <div><Botao className="botao-secundario" mensagem="Pedido de pautas na fila. Acompanhe o andamento aqui.">Gerar pautas</Botao></div>
              )}
            </form>
            {doCanal.length === 0 && <p className="text-sm text-suave">Sem pautas novas. O worker gera mais quando o estoque cai abaixo de 3.</p>}
            <ul className="flex flex-col gap-2">
              {doCanal.map((i) => (
                <li key={i.id} className="cartao flex flex-col gap-3 sm:flex-row sm:items-start">
                  <div className="min-w-0 flex-1">
                    <p className="font-medium">{i.titulo} <span className="ml-2 text-xs text-suave">{i.pontuacao}/10</span></p>
                    {i.dia && <p className="mt-1 text-xs text-texto">Estreia planejada: {i.dia.split("-").reverse().join("/")}. Nada é produzido até você tocar em Produzir.</p>}
                    {i.especial && <p className="mt-1 text-xs text-texto">Data especial: {i.especial.dia.split("-").reverse().join("/")} ({i.especial.motivo}).{i.dia ? "" : " Ao produzir, o vídeo já entra na agenda nesse dia."}</p>}
                    <p className="mt-1 text-sm text-texto/80">{i.pergunta_central}</p>
                    <p className="mt-1 text-sm text-suave">{i.resumo}</p>
                    <p className="mt-1 text-xs text-suave">Por quê: {i.motivo}</p>
                  </div>
                  <div className="flex gap-2">
                    <form action={async () => { "use server"; await aprovarIdeia(i.id); }}>
                      <Botao mensagem="Pauta aprovada. A data está reservada e o roteiro será feito na conversa do projeto.">Produzir</Botao>
                    </form>
                    <form action={descartarIdeia.bind(null, i.id)}>
                      <Botao className="botao-secundario" mensagem="Pauta descartada.">Descartar</Botao>
                    </form>
                  </div>
                </li>
              ))}
            </ul>
            {(() => {
              const desc = (recusadas ?? []).filter((i) => i.canal_id === c.id);
              if (!desc.length) return null;
              return (
                <details className="mt-4">
                  <summary className="cursor-pointer text-sm text-suave">Descartadas pelo comitê nos últimos 7 dias ({desc.length})</summary>
                  <ul className="mt-2 flex flex-col gap-2">
                    {desc.map((i) => (
                      <li key={i.id} className="cartao flex flex-col gap-2 opacity-80 sm:flex-row sm:items-start">
                        <div className="min-w-0 flex-1">
                          <p className="font-medium">{i.titulo} <span className="ml-2 text-xs text-suave">{i.pontuacao}/10</span></p>
                          <p className="mt-1 text-sm text-texto/80">{i.pergunta_central}</p>
                          <p className="mt-1 text-xs text-suave">{i.motivo.replace(/^Descartada pelo comitê /, "Motivo ")}</p>
                        </div>
                        <form action={recuperarIdeia.bind(null, i.id)}>
                          <Botao className="botao-secundario" mensagem="Pauta recuperada. Ela voltou para a lista acima.">Recuperar</Botao>
                        </form>
                      </li>
                    ))}
                  </ul>
                </details>
              );
            })()}
          </section>
        );
      })}
    </div>
  );
}
