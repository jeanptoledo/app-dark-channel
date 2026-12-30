import type { Metadata } from "next";
import Link from "next/link";
import { Botao } from "@/components/Botao";
import { Status } from "@/components/Status";
import { itensDaAgenda, type ItemAgenda } from "@/lib/agenda";
import { diaLocal, horarioDoDia } from "@/lib/core/agenda";
import { supabaseServico } from "@/lib/core/banco";
import { validarTemplate } from "@/lib/core/template";
import { marcarNaAgenda, organizarAgenda } from "../acoes";

export const metadata: Metadata = { title: "Agenda" };
export const dynamic = "force-dynamic";

const DIAS = 35;

/** Etiqueta do que falta para o vídeo estar pronto para a estreia. */
function situacao(i: ItemAgenda) {
  if (i.status === "publicado") return "No ar";
  if (i.status === "agendado") return "Agendado no YouTube";
  if (i.status === "publicando") return i.youtube ? "Enviado" : "Aprovado: sobe na véspera";
  if (i.status === "aguardando_ok") return "Pronto: falta seu OK";
  if (i.status === "produzindo") return "Em produção";
  if (i.status === "aguardando_roteiro") return "Roteiro: falta seu OK";
  return "Escrevendo roteiro";
}

function Cartao({ i, comData, minimo }: { i: ItemAgenda; comData: boolean; minimo: string }) {
  const travado = i.youtube || i.status === "agendado" || i.status === "publicado";
  return (
    <div className="flex flex-wrap items-center gap-x-3 gap-y-1 rounded-lg border border-linha bg-cartao px-3 py-2 text-sm">
      <Link href={`/painel/videos/${i.id}`} className="min-w-0 flex-1 font-medium hover:underline">{i.titulo}</Link>
      <Status status={i.status} />
      <span className="text-xs text-suave">{situacao(i)}</span>
      {i.especial && <span className="rounded-full border border-destaque px-2 py-0.5 text-xs">Data especial {i.especial.dia.split("-").reverse().join("/")}: {i.especial.motivo}</span>}
      {i.playlist && <span className="rounded-full border border-linha px-2 py-0.5 text-xs text-suave">{i.playlist}</span>}
      {!travado && (
        <form action={marcarNaAgenda.bind(null, i.id)} className="flex items-center gap-2">
          <input type="date" name="dia" min={minimo} required className="rounded-md border border-linha bg-transparent px-2 py-1 text-xs" aria-label="Data de estreia" />
          <Botao className="botao-secundario" aguarde="Salvando...">{comData ? "Mudar" : "Agendar"}</Botao>
        </form>
      )}
      {!travado && comData && (
        <form action={marcarNaAgenda.bind(null, i.id)}>
          <Botao className="botao-secundario" aguarde="Tirando...">Tirar da agenda</Botao>
        </form>
      )}
    </div>
  );
}

export default async function Agenda({ searchParams }: { searchParams: Promise<{ erro?: string; ok?: string }> }) {
  const { erro, ok } = await searchParams;
  const db = supabaseServico();
  const { data: canais } = await db.from("canais").select("id, nome, template").eq("ativo", true).order("criado_em");
  if (!canais?.length) return <p className="text-suave">Nenhum canal ainda.</p>;

  return (
    <div className="flex flex-col gap-10">
      <div>
        <h1 className="text-xl font-semibold">Agenda</h1>
        <p className="mt-1 text-sm text-suave">
          Marque aqui a data de estreia de cada vídeo. Nada vai ao YouTube antes da hora: o vídeo aprovado sobe na véspera
          (1 vídeo e os Shorts dele, dentro do limite de envios), e a produção segue a ordem das datas.
        </p>
        {erro && <p className="cartao mt-3 border-destaque text-sm text-destaque">{erro}</p>}
        {ok && <p className="cartao mt-3 border-ok text-sm text-ok">{ok}</p>}
      </div>
      {await Promise.all(
        canais.map(async (c) => {
          const tp = validarTemplate(c.template);
          const fuso = tp.agenda.fuso;
          const itens = await itensDaAgenda(c.id, db);
          const hoje = diaLocal(fuso, new Date());
          const amanha = new Date(Date.parse(`${hoje}T12:00:00Z`) + 864e5).toISOString().slice(0, 10);
          const porDia = new Map<string, ItemAgenda[]>();
          for (const i of itens) if (i.publicar_em) porDia.set(diaLocal(fuso, new Date(i.publicar_em)), [...(porDia.get(diaLocal(fuso, new Date(i.publicar_em))) ?? []), i]);
          const dias = Array.from({ length: DIAS }, (_, d) => new Date(Date.parse(`${hoje}T12:00:00Z`) + d * 864e5).toISOString().slice(0, 10));
          const depois = [...porDia.keys()].filter((d) => d > dias.at(-1)!).sort();
          const semData = itens.filter((i) => !i.publicar_em);
          const fmt = (dia: string) => new Date(horarioDoDia(tp.agenda, dia)).toLocaleDateString("pt-BR", { timeZone: fuso, weekday: "short", day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" });
          let anterior: string | null = null;
          return (
            <section key={c.id} className="flex flex-col gap-4">
              <div className="flex flex-wrap items-center gap-3">
                <h2 className="text-lg font-semibold">{c.nome}</h2>
                <span className="text-sm text-suave">estreias no horário de pico de cada dia</span>
                <form action={organizarAgenda.bind(null, c.id)} className="ml-auto">
                  <Botao className="botao-secundario" aguarde="Organizando...">Organizar automaticamente</Botao>
                </form>
              </div>
              <p className="text-xs text-suave">
                &quot;Organizar automaticamente&quot; põe os vídeos sem data na agenda, um a cada {tp.agenda.intervalo_dias} dias, os mais adiantados primeiro e sem repetir a
                mesma playlist em estreias seguidas. Nos dias do meio sai um Short por dia. Vídeo com data especial vai para a data dele, e quem já tem data não muda.
              </p>
              <ol className="flex flex-col divide-y divide-linha rounded-lg border border-linha">
                {[...dias, ...depois].map((dia) => {
                  const doDia = porDia.get(dia) ?? [];
                  const repetida = doDia[0]?.playlist && doDia[0].playlist === anterior;
                  anterior = doDia[0]?.playlist ?? null;
                  return (
                    <li key={dia} className={`flex flex-col gap-2 px-3 py-2 sm:flex-row sm:items-center ${dia === hoje ? "bg-cartao" : ""}`}>
                      <span className={`w-40 shrink-0 text-sm ${doDia.length ? "font-medium" : "text-suave"}`}>{dia === hoje ? "Hoje" : fmt(dia)}</span>
                      <div className="flex min-w-0 flex-1 flex-col gap-2">
                        {doDia.length ? doDia.map((i) => <Cartao key={i.id} i={i} comData minimo={amanha} />) : <span className="text-xs text-suave">livre</span>}
                        {doDia.length > 1 && <span className="text-xs text-alerta">Dois vídeos no mesmo dia: o limite de envios só comporta um.</span>}
                        {repetida && <span className="text-xs text-alerta">Mesma playlist do dia anterior.</span>}
                      </div>
                    </li>
                  );
                })}
              </ol>
              <div className="flex flex-col gap-2">
                <h3 className="text-sm font-semibold">Sem data ({semData.length})</h3>
                {semData.length ? semData.map((i) => <Cartao key={i.id} i={i} comData={false} minimo={amanha} />) : <p className="text-xs text-suave">Todos os vídeos em andamento já têm data.</p>}
              </div>
            </section>
          );
        }),
      )}
    </div>
  );
}
