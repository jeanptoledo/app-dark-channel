import type { Metadata } from "next";
import { Botao } from "@/components/Botao";
import { stringify } from "yaml";
import { supabaseServico } from "@/lib/core/banco";
import { alternarCanal, pedirPautas } from "../acoes";
import { EditorTemplate } from "./EditorTemplate";
import { ConfigCanal, type ConfigBasica } from "./ConfigCanal";
import { validarTemplate } from "@/lib/core/template";

function configDe(bruto: unknown): ConfigBasica | null {
  try {
    const t = validarTemplate(bruto);
    const vozes = Object.keys(t.voz.vozes);
    return {
      duracao: t.formato.duracao_minutos, ppm: t.formato.palavras_por_minuto, segCena: t.formato.segundos_por_cena,
      abertura: t.formato.abertura_com_titulo, aberturaSeg: t.formato.abertura_segundos, capitulos: t.formato.introducao_com_capitulos, legendas: t.visual.legendas,
      vozes: vozes.length ? vozes : ["padrão"], vozAtual: vozes.find((v) => t.voz.vozes[v] === t.voz.voz_id) ?? vozes[0] ?? "padrão", velocidade: t.voz.velocidade,
      reais: t.visual.imagens_reais, clipes: t.visual.clipes.ativo, qtdClipes: t.visual.clipes.quantidade, estilo: t.visual.estilo,
      volume: t.visual.volume_musica, variacoes: t.capa.variacoes,
      shorts: t.shorts.ativo, qtdShorts: t.shorts.quantidade, horaShorts: t.shorts.horarios.join(", "),
      porSemana: t.agenda.videos_por_semana, horarioSemana: [...t.agenda.horarios_semana.slice(1), t.agenda.horarios_semana[0]].join(", "),
      aprovaPauta: t.aprovacao.pauta, aprovaRoteiro: t.aprovacao.roteiro, checagem: t.qualidade.checagem_de_fatos, revisaoFinal: t.qualidade.revisao_final, pesquisaFunda: t.pauta.pesquisa_funda, esqueleto: t.qualidade.comite.esqueleto, completude: t.qualidade.comite.completude,
      comite: t.qualidade.comite.ativo, ciclos: t.qualidade.comite.ciclos, notaMinima: t.qualidade.comite.nota_minima, arte: t.qualidade.comite.imagens,
      ideias: t.pauta.ideias_por_rodada, temas: t.pauta.temas.join("\n"), vetados: t.pauta.vetados.join("\n"),
      licoesPauta: t.qualidade.licoes.pauta.join("\n"), licoesPlano: t.qualidade.licoes.plano.join("\n"), licoesTitulo: t.qualidade.licoes.titulo.join("\n"),
    };
  } catch {
    return null;
  }
}

export const metadata: Metadata = { title: "Canais" };
export const dynamic = "force-dynamic";

export default async function Canais({ searchParams }: { searchParams: Promise<{ youtube?: string; nome?: string }> }) {
  const { youtube, nome } = await searchParams;
  const db = supabaseServico();
  const [{ data: canais }, { data: segredos }] = await Promise.all([
    db.from("canais").select("id, nome, template_slug, template, youtube_canal_nome, ativo").order("criado_em"),
    db.from("canais_segredos").select("canal_id, youtube_refresh_token"),
  ]);
  const conectado = new Set((segredos ?? []).filter((s) => s.youtube_refresh_token).map((s) => s.canal_id));

  return (
    <div className="flex flex-col gap-6">
      {youtube === "ok" && <p className="cartao border-ok text-sm text-ok">YouTube conectado.</p>}
      {youtube === "canal-errado" && (
        <p className="cartao border-destaque text-sm text-destaque">
          Você escolheu o canal &quot;{nome}&quot;, que não é o deste canal. Clique em Conectar YouTube de novo e, na tela do Google,
          escolha o canal da marca (não a sua conta pessoal).
        </p>
      )}
      {youtube === "erro" && <p className="cartao border-destaque text-sm text-destaque">Não deu para conectar o YouTube. Tente de novo.</p>}
      {!canais?.length && (
        <p className="text-suave">Nenhum canal. No terminal: <code>npm run canal -- criar templates/historia-misterios.yaml &quot;Nome do canal&quot;</code></p>
      )}
      {canais?.map((c) => (
        <section key={c.id} className="cartao flex flex-col gap-4">
          <div className="flex flex-wrap items-center gap-3">
            <div>
              <h2 className="text-lg font-semibold">{c.nome}</h2>
              <p className="text-xs text-suave">
                Template {c.template_slug} · {c.ativo ? "ativo" : "pausado"} ·{" "}
                {conectado.has(c.id) ? `YouTube: ${c.youtube_canal_nome}` : "YouTube não conectado"}
              </p>
            </div>
            <div className="ml-auto flex flex-wrap gap-2">
              <a href={`/api/youtube/conectar?canal=${c.id}`} className="botao-secundario">{conectado.has(c.id) ? "Reconectar YouTube" : "Conectar YouTube"}</a>
              <form action={pedirPautas.bind(null, c.id)}><Botao className="botao-secundario" mensagem="Pedido de pautas na fila.">Gerar pautas</Botao></form>
              <form action={alternarCanal.bind(null, c.id, !c.ativo)}><Botao className="botao-secundario" mensagem={c.ativo ? "Canal pausado." : "Canal ativado."}>{c.ativo ? "Pausar" : "Ativar"}</Botao></form>
            </div>
          </div>
          {(() => {
            const cfg = configDe(c.template);
            return cfg ? (
              <details open>
                <summary className="cursor-pointer text-sm font-medium hover:text-texto">Configurações do canal</summary>
                <div className="mt-3"><ConfigCanal canalId={c.id} c={cfg} /></div>
              </details>
            ) : null;
          })()}
          <details>
            <summary className="cursor-pointer text-sm text-suave hover:text-texto">Avançado: editar o template completo (YAML)</summary>
            <div className="mt-3"><EditorTemplate canalId={c.id} yaml={stringify(c.template)} /></div>
          </details>
        </section>
      ))}
    </div>
  );
}
