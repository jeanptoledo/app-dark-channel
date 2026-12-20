import Link from "next/link";
import { usd } from "@/components/Status";
import { supabaseServico } from "@/lib/core/banco";
import { PRECOS } from "@/lib/core/precos";
import { NOMES, custoRealCloudflare, num, resumir, total, type LinhaCusto, type Resumo } from "@/lib/consumo";

export const dynamic = "force-dynamic";

function Uso({ r }: { r: Resumo }) {
  if (r.unidade === "tokens") return <>{num(r.tokensEntrada)} entrada + {num(r.tokensSaida)} saída</>;
  return <>{num(r.quantidade)} {r.unidade}</>;
}

function Tabela({ linhas }: { linhas: Resumo[] }) {
  return (
    <table className="w-full text-sm">
      <thead className="text-left text-xs text-suave">
        <tr><th className="py-2">API</th><th>Consumo</th><th className="text-right">Chamadas</th><th className="text-right">Custo</th></tr>
      </thead>
      <tbody>
        {linhas.map((r) => (
          <tr key={r.provedor} className="border-t border-linha">
            <td className="py-2">{NOMES[r.provedor] ?? r.provedor}</td>
            <td><Uso r={r} /></td>
            <td className="text-right">{r.chamadas}</td>
            <td className="text-right">{usd(r.usd)}</td>
          </tr>
        ))}
        <tr className="border-t border-linha font-semibold"><td className="py-2">Total</td><td /><td /><td className="text-right">{usd(total(linhas))}</td></tr>
      </tbody>
    </table>
  );
}

export default async function Consumo({ searchParams }: { searchParams: Promise<{ mes?: string }> }) {
  const { mes } = await searchParams;
  const hoje = new Date();
  const [ano, m] = /^\d{4}-\d{2}$/.test(mes ?? "") ? mes!.split("-").map(Number) : [hoje.getUTCFullYear(), hoje.getUTCMonth() + 1];
  const inicio = new Date(Date.UTC(ano, m - 1, 1));
  const fim = new Date(Date.UTC(ano, m, 1));
  const chave = (d: Date) => `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}`;
  const anterior = chave(new Date(Date.UTC(ano, m - 2, 1)));
  const proximo = chave(fim);

  const db = supabaseServico();
  // O Supabase devolve no máximo 1.000 linhas por consulta: busca em páginas (cada vídeo tem ~200 registros).
  const buscarCustos = async () => {
    const todas: unknown[] = [];
    for (let de = 0; ; de += 1000) {
      const { data: pagina } = await db.from("custos").select("provedor, item, usd, tokens_entrada, tokens_saida, quantidade, unidade, video_id, criado_em").gte("criado_em", inicio.toISOString()).lt("criado_em", fim.toISOString()).order("criado_em").order("id").range(de, de + 999);
      todas.push(...(pagina ?? []));
      if (!pagina || pagina.length < 1000) break;
    }
    return todas;
  };
  const [data, { data: videos }] = await Promise.all([
    buscarCustos(),
    db.from("videos").select("id, titulo, duracao_seg").order("criado_em", { ascending: false }).limit(500),
  ]);
  const linhas = (data ?? []) as LinhaCusto[];
  const mesResumo = resumir(linhas);
  const titulo = new Map((videos ?? []).map((v) => [v.id as string, v]));

  const porVideo = new Map<string, LinhaCusto[]>();
  for (const l of linhas) if (l.video_id) porVideo.set(l.video_id, [...(porVideo.get(l.video_id) ?? []), l]);
  const prontos = [...porVideo.entries()].filter(([id]) => titulo.get(id)?.duracao_seg);
  // Por vídeo mostramos o valor cheio da Cloudflare (sem franquia), para saber quanto custaria em escala.
  const cheio = (ls: LinhaCusto[]) => ls.reduce((a, l) => a + Number(l.usd), 0);
  const media = prontos.length ? prontos.reduce((a, [, ls]) => a + cheio(ls), 0) / prontos.length : null;
  const semVideo = resumir(linhas.filter((l) => !l.video_id));
  const cf = custoRealCloudflare(linhas);
  const maiorDia = Math.max(0, ...cf.dias.values());
  const nomeMes = inicio.toLocaleDateString("pt-BR", { month: "long", year: "numeric", timeZone: "UTC" });

  return (
    <>
      <div className="mb-6 flex items-center gap-3">
        <h1 className="text-xl font-semibold capitalize">Consumo de {nomeMes}</h1>
        <div className="ml-auto flex gap-2 text-sm">
          <Link href={`/painel/consumo?mes=${anterior}`} className="botao botao-secundario">← Anterior</Link>
          <Link href={`/painel/consumo?mes=${proximo}`} className="botao botao-secundario">Próximo →</Link>
        </div>
      </div>

      <div className="mb-8 grid grid-cols-2 gap-3 sm:grid-cols-4">
        <div className="cartao"><p className="text-xs text-suave">Gasto no mês</p><p className="text-2xl font-semibold">{usd(total(mesResumo))}</p></div>
        <div className="cartao"><p className="text-xs text-suave">Vídeos produzidos</p><p className="text-2xl font-semibold">{prontos.length}</p></div>
        <div className="cartao"><p className="text-xs text-suave">Custo médio por vídeo</p><p className="text-2xl font-semibold">{media === null ? "-" : usd(media)}</p></div>
        <div className="cartao"><p className="text-xs text-suave">Cloudflare: maior dia</p><p className="text-2xl font-semibold">{num(maiorDia)}</p><p className="text-xs text-suave">de {num(PRECOS.cloudflare.neuronsGratisPorDia)} neurons grátis</p></div>
      </div>

      <section className="cartao mb-8">
        <h2 className="mb-2 font-semibold">Por API</h2>
        {mesResumo.length ? <Tabela linhas={mesResumo} /> : <p className="text-sm text-suave">Nenhum consumo neste mês.</p>}
        <p className="mt-3 text-xs text-suave">
          Cloudflare: só conta o que passa de 10 mil neurons por dia. YouTube: grátis, limite de 10.000 unidades e 100 envios por dia.
          ElevenLabs: valor pelo preço da API avulsa; num plano mensal o que conta são os créditos (1 caractere = 1 crédito no multilingual v2).
        </p>
      </section>

      <section className="cartao mb-8">
        <h2 className="mb-2 font-semibold">Por vídeo</h2>
        {porVideo.size === 0 ? <p className="text-sm text-suave">Nenhum vídeo neste mês.</p> : (
          <div className="flex flex-col gap-6">
            {[...porVideo.entries()].reverse().map(([id, ls]) => {
              const v = titulo.get(id);
              return (
                <div key={id}>
                  <Link href={`/painel/videos/${id}`} className="font-medium hover:underline">{v?.titulo ?? id}</Link>
                  <span className="ml-2 text-xs text-suave">{v?.duracao_seg ? `${Math.round(v.duracao_seg / 60)} min` : "em andamento"} · valor cheio {usd(cheio(ls))}</span>
                  <Tabela linhas={resumir(ls).map((r) => (r.provedor === "cloudflare" ? { ...r, usd: ls.filter((l) => l.provedor === "cloudflare").reduce((a, l) => a + Number(l.usd), 0) } : r))} />
                </div>
              );
            })}
          </div>
        )}
      </section>

      {semVideo.length > 0 && (
        <section className="cartao">
          <h2 className="mb-2 font-semibold">Pautas (geração de ideias)</h2>
          <Tabela linhas={semVideo} />
        </section>
      )}
    </>
  );
}
