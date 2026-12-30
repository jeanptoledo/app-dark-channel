import type { Metadata } from "next";
import { Botao } from "@/components/Botao";
import { notFound, redirect } from "next/navigation";
import { Progresso, type DadosProgresso } from "@/components/Progresso";
import { Status, usd } from "@/components/Status";
import { esperas } from "@/lib/espera";
import { supabaseServico } from "@/lib/core/banco";
import { TagVoz } from "@/components/TagVoz";
import { nomeDaVoz, validarTemplate } from "@/lib/core/template";
import type { Checagem, Metadados, Roteiro } from "@/lib/core/tipos";
import { Copiar } from "@/components/Copiar";
import type { InfoShort } from "@/lib/core/shorts";
import { linkStudio, linkVideo } from "@/lib/integracoes/youtube";
import { aprovarFinal, aprovarRoteiro, pedirNovoRoteiro, aplicarCapa, refazer, refazerAnimacoes, reenviar, rejeitarFinal, tentarDeNovo, vincularVideo } from "../../acoes";

export const metadata: Metadata = { title: "Vídeo" };
export const dynamic = "force-dynamic";

export default async function Video({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ vinculo?: string }> }) {
  const { id } = await params;
  const { vinculo } = await searchParams;
  const db = supabaseServico();
  // Link curto: só o começo do id (ex.: /painel/videos/6d9e88a6) leva à página do vídeo.
  if (/^[0-9a-f]{8}$/.test(id)) {
    const { data: curto } = await db.from("videos").select("id").gte("id", `${id}-0000-0000-0000-000000000000`).lte("id", `${id}-ffff-ffff-ffff-ffffffffffff`).limit(1).maybeSingle();
    if (!curto) notFound();
    redirect(`/painel/videos/${curto.id}`);
  }
  const [{ data: v }, { data: custos }] = await Promise.all([
    db.from("videos").select("*, canais(nome, template)").eq("id", id).maybeSingle(),
    db.from("custos").select("provedor, usd").eq("video_id", id),
  ]);
  if (!v) notFound();
  const roteiro = v.roteiro as Roteiro | null;
  const checagem = v.checagem as Checagem | null;
  const meta = v.metadados as Metadados | null;
  const total = (custos ?? []).reduce((a, c) => a + Number(c.usd), 0);
  const espera = ["pesquisando", "produzindo", "publicando"].includes(v.status) ? (await esperas(db, [v.id]))[v.id] : undefined;
  const previa =
    // Aprovado ou voltando para a produção também mostra: a prévia fica guardada até o envio ao YouTube.
    ["aguardando_ok", "publicando", "produzindo"].includes(v.status) && !v.youtube_video_id
      ? (await db.storage.from("previas").createSignedUrl(`${v.canal_id}/${v.id}.mp4`, 4 * 3600)).data?.signedUrl ?? null
      : null;
  // Versão anterior guardada quando o vídeo é refeito (para comparar com a nova).
  const previaAntes =
    v.status === "aguardando_ok" && !v.youtube_video_id
      ? (await db.storage.from("previas").createSignedUrl(`${v.canal_id}/${v.id}-antes.mp4`, 4 * 3600)).data?.signedUrl ?? null
      : null;
  // Teste das animações sob medida (Opus 5.6): vídeo com a animação atual e a nova, uma depois da outra.
  const comparacaoAnimacoes = (meta as { animacoes_opus?: unknown } | null)?.animacoes_opus
    ? (await db.storage.from("previas").createSignedUrl(`${v.canal_id}/${v.id}-comparacao.mp4`, 4 * 3600)).data?.signedUrl ?? null
    : null;
  const shorts = ((meta as (Metadados & { shorts?: InfoShort[] }) | null)?.shorts ?? []);
  // Troca de um Short já enviado: a versão nova espera o OK aqui.
  const trocaShort = (meta as { troca_short?: InfoShort } | null)?.troca_short;
  const previaTroca = trocaShort ? (await db.storage.from("previas").createSignedUrl(`${v.canal_id}/${v.id}-short-${trocaShort.n}-novo.mp4`, 4 * 3600)).data?.signedUrl ?? null : null;
  const baixarTroca = trocaShort ? (await db.storage.from("previas").createSignedUrl(`${v.canal_id}/${v.id}-short-${trocaShort.n}-novo.mp4`, 4 * 3600, { download: `short-${trocaShort.n}-novo.mp4` })).data?.signedUrl ?? null : null;
  const previasShorts =
    // Aprovado ou voltando para a produção também mostra: a prévia fica guardada até o envio ao YouTube.
    ["aguardando_ok", "publicando", "produzindo"].includes(v.status)
      ? await Promise.all(shorts.map(async (s) => s.youtube_id ? null : (await db.storage.from("previas").createSignedUrl(`${v.canal_id}/${v.id}-short-${s.n}.mp4`, 4 * 3600)).data?.signedUrl ?? null))
      : [];
  // As 3 opções de capa: link para ver e link que baixa de verdade (Content-Disposition: attachment).
  const capas = v.capa_caminho
    ? (
        await Promise.all(
          [1, 2, 3].map(async (n) => {
            const caminho = n === 1 ? String(v.capa_caminho) : String(v.capa_caminho).replace(/\.jpg$/, `-${n}.jpg`);
            const ver = (await db.storage.from("capas").createSignedUrl(caminho, 3600)).data?.signedUrl;
            const baixar = (await db.storage.from("capas").createSignedUrl(caminho, 3600, { download: `capa-${n}.jpg` })).data?.signedUrl;
            return ver && baixar ? { n, ver, baixar } : null;
          }),
        )
      ).filter((c): c is { n: number; ver: string; baixar: string } => !!c)
    : [];
  const capa = capas[0]?.ver ?? null;
  const canal = v.canais as { nome: string; template: unknown } | null;
  const vozes = canal ? Object.keys(validarTemplate(canal.template).voz.vozes) : [];
  const vozAtual = canal ? nomeDaVoz(validarTemplate(canal.template), v.voz) : (v.voz ?? "padrão");
  // Roteiro aprovado que ainda não foi gravado: não há vídeo para assistir nem para aprovar.
  const semVideo = v.status === "aguardando_ok" && !!(meta as { sem_previa?: boolean } | null)?.sem_previa;
  const palavras = roteiro?.cenas.reduce((a, c) => a + c.narracao.split(/\s+/).length, 0) ?? 0;

  return (
    <div className="flex flex-col gap-6">
      <div>
        <p className="text-xs text-suave">{canal?.nome}</p>
        <h1 className="text-2xl font-semibold">{meta?.titulo ?? v.titulo}</h1>
        <div className="mt-1 flex flex-wrap items-center gap-3 text-sm text-suave">
          {semVideo ? <span>Vai ser gravado</span> : <Status status={v.status} />}
          {roteiro && <span>Roteiro v{v.versao_roteiro} · {roteiro.cenas.length} cenas · {palavras} palavras</span>}
          <TagVoz nome={vozAtual} vozes={vozes} />
          {v.duracao_seg && <span>{Math.round(v.duracao_seg / 60)} min</span>}
          <span>Custo: {usd(total)}</span>
        </div>
        {["pesquisando", "produzindo", "publicando"].includes(v.status) && (
          <div className="cartao mt-3"><Progresso dados={v.progresso as DadosProgresso} espera={espera} /></div>
        )}
        {vinculo && (
          <p className={`cartao mt-3 text-sm ${vinculo === "ok" || vinculo.startsWith("capa-ok") ? "border-ok text-ok" : "border-destaque text-destaque"}`}>
            {vinculo === "ok" ? "Vídeo vinculado: título, descrição e capa aplicados. Assista e dê o OK." : vinculo.startsWith("capa-ok") ? `Miniatura ${vinculo.split("-")[2] ?? 1} aplicada no YouTube.` : vinculo}
          </p>
        )}
        {["produzindo", "erro", "aguardando_ok"].includes(v.status) && v.metadados && (
          <details className="cartao mt-3 text-sm">
            <summary className="cursor-pointer">Já tenho este vídeo pronto no YouTube</summary>
            <p className="mt-2 text-xs text-suave">
              Envie o arquivo pelo YouTube Studio do canal (como privado) e cole o link aqui. O app aplica o título, a descrição,
              as tags e a capa gerados e cancela a produção, sem gastar de novo.
            </p>
            <form action={vincularVideo.bind(null, v.id)} className="mt-2 flex flex-col gap-2 sm:flex-row">
              <input name="link" className="campo" placeholder="https://youtu.be/..." required />
              <Botao className="botao-principal whitespace-nowrap" aguarde="Conferindo no YouTube...">Usar este vídeo</Botao>
            </form>
          </details>
        )}
      </div>

      {v.status === "erro" && (
        <div className="cartao border-destaque">
          <p className="mb-3 whitespace-pre-wrap text-sm text-destaque">{v.erro}</p>
          <form action={tentarDeNovo.bind(null, v.id)}><Botao mensagem="Voltou para a fila. O worker retoma de onde parou.">Tentar de novo</Botao></form>
        </div>
      )}

      {v.status === "rejeitado" && (
        <div className="cartao flex flex-col gap-3 border-alerta">
          <p className="text-sm">
            Você rejeitou este vídeo{v.nota_revisao ? <> com a nota: <i>&quot;{v.nota_revisao}&quot;</i></> : ""}. O vídeo antigo continua privado no YouTube
            (pode apagar no Studio). Como quer refazer?
          </p>
          <form action={refazer.bind(null, v.id, "roteiro")} className="flex flex-col gap-2 sm:flex-row">
            <input name="nota" className="campo" placeholder="O que mudar no roteiro? (opcional)" />
            <Botao className="botao-principal whitespace-nowrap" mensagem="Nova versão do roteiro na fila. Ela volta para sua aprovação.">Refazer o roteiro</Botao>
          </form>
          <form action={refazer.bind(null, v.id, "producao")} className="flex flex-wrap items-center gap-2 text-xs text-suave">
            <Botao className="botao-secundario" mensagem="Produção na fila com o mesmo roteiro.">Só produzir de novo</Botao>
            <span>Mesmo roteiro, com as melhorias novas de imagem, ritmo e capa.</span>
          </form>
        </div>
      )}

      {v.status === "aguardando_roteiro" && (
        <div className="cartao flex flex-col gap-3 border-alerta">
          <p className="text-sm">Leia o roteiro abaixo. Escolha a voz e aprove: a narração, as imagens e o vídeo são produzidos e você recebe uma prévia aqui antes de ir ao YouTube.</p>
          <div className="flex flex-wrap gap-2">
            <form action={aprovarRoteiro.bind(null, v.id)} className="flex flex-wrap items-center gap-2">
              {vozes.length > 0 && (
                <select name="voz" defaultValue={vozAtual} className="campo w-auto" aria-label="Voz do narrador">
                  {vozes.map((n) => <option key={n} value={n}>Voz: {n}</option>)}
                </select>
              )}
              <input type="hidden" name="clipes_opcao" value="1" />
              <label className="flex items-center gap-1.5 text-sm text-suave" title="Anima algumas cenas-chave com vídeo de IA (Higgsfield)">
                <input type="checkbox" name="clipes" defaultChecked={canal ? validarTemplate(canal.template).visual.clipes.ativo : false} />
                Clipes animados
              </label>
              <Botao mensagem="Roteiro aprovado. A produção entrou na fila.">Aprovar e produzir</Botao>
            </form>
          </div>
          <form action={pedirNovoRoteiro.bind(null, v.id)} className="flex flex-col gap-2 sm:flex-row">
            <input name="nota" className="campo" placeholder="O que mudar? Ex.: gancho mais forte, explicar melhor a teoria X" />
            <Botao className="botao-secundario whitespace-nowrap" mensagem="Pedido anotado. A nova versão será feita na conversa do projeto.">Pedir nova versão</Botao>
          </form>
        </div>
      )}

      {semVideo && (
        <div className="cartao border-alerta">
          <p className="text-sm">O roteiro deste vídeo está aprovado e ele ainda vai ser gravado. A prévia e o botão de aprovar aparecem aqui quando a montagem terminar.</p>
        </div>
      )}

      {v.status === "aguardando_ok" && !semVideo && !v.youtube_video_id && (
        <div className="cartao flex flex-col gap-3 border-alerta">
          <p className="text-sm">O vídeo está pronto. Assista à prévia (qualidade reduzida, só para conferir). Ele só vai ao YouTube quando você aprovar.</p>
          {previa ? (
            <video controls preload="metadata" playsInline className="w-full rounded-lg bg-black" src={previa} poster={capas[0]?.ver} />
          ) : (
            <p className="text-sm text-suave">A prévia não está disponível. Você pode aprovar mesmo assim e assistir no YouTube depois do envio (fica privado até o horário agendado).</p>
          )}
          {previaAntes && (
            <details className="text-sm">
              <summary className="cursor-pointer text-suave">Comparar com a versão anterior</summary>
              <video controls preload="none" playsInline className="mt-2 w-full rounded-lg bg-black" src={previaAntes} />
            </details>
          )}
          {comparacaoAnimacoes && (
            <details className="text-sm" open>
              <summary className="cursor-pointer text-suave">Teste: animações atuais × Opus 5.6 (sob medida)</summary>
              <video controls preload="none" playsInline className="mt-2 w-full rounded-lg bg-black" src={comparacaoAnimacoes} />
            </details>
          )}
          <div className="flex flex-wrap gap-2">
            <form action={refazerAnimacoes.bind(null, v.id)}><Botao className="botao-secundario" aguarde="Colocando na fila..." mensagem="Na frente da fila: o Opus refaz as animações principais. Imagens, título, capas e Shorts ficam iguais (uns 20 minutos).">Refazer só as animações (Opus)</Botao></form>
            <form action={aprovarFinal.bind(null, v.id)}><Botao aguarde="Mandando para o YouTube..." mensagem="Aprovado! O app vai enviar ao YouTube e agendar (uns 15 minutos).">Publicar na agenda</Botao></form>
          </div>
          <form action={rejeitarFinal.bind(null, v.id)} className="flex flex-col gap-2 sm:flex-row">
            <input name="nota" className="campo" placeholder="Motivo (opcional)" />
            <Botao className="botao-secundario whitespace-nowrap" mensagem="Vídeo rejeitado.">Rejeitar</Botao>
          </form>
          <form action={reenviar.bind(null, v.id)} className="flex flex-wrap items-center gap-2 text-xs text-suave">
            <Botao className="botao-secundario" mensagem="A produção entrou na fila de novo.">Produzir de novo</Botao>
            <span>Remonta o vídeo e os Shorts com a versão mais nova do app, reaproveitando imagens e narração (custa centavos).</span>
          </form>
        </div>
      )}

      {previa && v.status !== "aguardando_ok" && (
        <section className="cartao">
          <h2 className="mb-1 font-semibold">Vídeo principal</h2>
          <p className="mb-3 text-sm text-suave">
            {v.status === "publicando" ? "Versão que você aprovou (qualidade reduzida, só para conferir)." : "Versão anterior. A nova aparece aqui quando a produção terminar."}
          </p>
          <video controls preload="metadata" playsInline className="w-full rounded-lg bg-black" src={previa} poster={capas[0]?.ver} />
        </section>
      )}

      {v.youtube_video_id && v.status === "publicado" && (
        <section className="cartao">
          <h2 className="mb-3 font-semibold">Vídeo principal</h2>
          <iframe className="aspect-video w-full rounded-lg bg-black" src={`https://www.youtube-nocookie.com/embed/${v.youtube_video_id}`} title={meta?.titulo ?? v.titulo} allow="fullscreen; picture-in-picture" allowFullScreen loading="lazy" />
        </section>
      )}

      {v.youtube_video_id && ["agendado", "publicando"].includes(v.status) && (
        <section className="cartao">
          <h2 className="mb-1 font-semibold">Vídeo principal</h2>
          <p className="mb-3 text-sm text-suave">Já está no YouTube, privado até a estreia. Toque para assistir lá, com a conta do canal.</p>
          <a href={linkVideo(v.youtube_video_id)} target="_blank" rel="noreferrer">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            {capa ? <img src={capa} alt="Assistir no YouTube" className="w-full rounded-lg border border-linha" /> : <span className="underline">Assistir no YouTube</span>}
          </a>
        </section>
      )}

      {trocaShort && previaTroca && (
        <section className="cartao border-alerta">
          <h2 id="short-novo" className="mb-1 scroll-mt-20 font-semibold">Short {trocaShort.n} novo, todo animado</h2>
          <p className="mb-3 text-sm text-suave">Esperando o seu OK para entrar no lugar do atual, no mesmo dia e horário. Nada mudou no canal ainda.</p>
          <video controls preload="metadata" playsInline className="aspect-[9/16] w-full max-w-xs rounded-lg bg-black object-contain" src={previaTroca} />
          <p className="mt-2 text-sm">{trocaShort.titulo} · {trocaShort.segundos} s</p>
          {baixarTroca && <a href={baixarTroca} className="botao-secundario mt-3 inline-block">Baixar o vídeo</a>}
          <Copiar rotulo="Título" texto={trocaShort.titulo.slice(0, 95)} />
          <Copiar rotulo="Descrição" texto={`${trocaShort.descricao}${v.youtube_video_id ? `\n\nA história completa: https://youtu.be/${v.youtube_video_id}` : ""}\n\n#shorts #historiadobrasil #misterios`} />
        </section>
      )}

      {shorts.length > 0 && (
        <section className="cartao">
          <h2 className="mb-1 font-semibold">Shorts ({shorts.length})</h2>
          <p className="mb-3 text-sm text-suave">
            Cortes verticais deste vídeo. Depois do OK, o todo animado estreia junto com o vídeo longo e os outros saem 1 por dia, a partir do dia seguinte.
          </p>
          <div id="shorts" className="grid scroll-mt-20 grid-cols-2 gap-3 sm:grid-cols-4">
            {shorts.map((s, k) => (
              <div key={s.n} className="flex flex-col gap-1 text-xs">
                {previasShorts[k] ? (
                  <video controls preload="metadata" playsInline className="aspect-[9/16] w-full rounded-lg bg-black object-contain" src={previasShorts[k]!} />
                ) : s.youtube_id ? null : (
                  <p className="flex aspect-[9/16] items-center justify-center rounded-lg border border-alerta p-3 text-center">Falta o arquivo deste Short. Ele precisa ser refeito antes do OK.</p>
                )}
                <p className="font-medium text-texto">{s.titulo}</p>
                <p className="text-suave">{s.segundos} s · cenas {s.cenas[0] + 1} a {s.cenas[1] + 1}{s.animado ? " · todo animado (Opus)" : ""}</p>
                {s.youtube_id && (
                  <a className="underline" href={linkVideo(s.youtube_id)} target="_blank" rel="noreferrer">
                    {s.publicar_em ? `Agendado ${new Date(s.publicar_em).toLocaleString("pt-BR", { timeZone: "America/Sao_Paulo", dateStyle: "short", timeStyle: "short" })}` : "ver no YouTube"}
                  </a>
                )}
              </div>
            ))}
          </div>
        </section>
      )}

      {v.status === "aguardando_ok" && v.youtube_video_id && (
        <div className="cartao flex flex-col gap-3 border-alerta">
          <p className="text-sm">O vídeo está no seu canal como <b>privado</b>. Assista e decida.</p>
          <div className="flex flex-wrap gap-2">
            <a className="botao-secundario" href={linkVideo(v.youtube_video_id)} target="_blank" rel="noreferrer">Assistir</a>
            <a className="botao-secundario" href={linkStudio(v.youtube_video_id)} target="_blank" rel="noreferrer">Abrir no Studio</a>
            <form action={aprovarFinal.bind(null, v.id)}><Botao aguarde="Agendando no YouTube..." mensagem="Aprovado! O vídeo foi agendado no YouTube.">Publicar na agenda</Botao></form>
          </div>
          <form action={rejeitarFinal.bind(null, v.id)} className="flex flex-col gap-2 sm:flex-row">
            <input name="nota" className="campo" placeholder="Motivo (opcional)" />
            <Botao className="botao-secundario whitespace-nowrap" mensagem="Vídeo rejeitado.">Rejeitar</Botao>
          </form>
          <form action={reenviar.bind(null, v.id)} className="flex flex-wrap items-center gap-2 text-xs text-suave">
            <Botao className="botao-secundario" mensagem="A produção entrou na fila de novo.">Produzir e enviar de novo</Botao>
            <span>Use se subiu no canal errado: monta o vídeo outra vez (cerca de US$ 1) e envia ao canal conectado agora.</span>
          </form>
        </div>
      )}

      {(v.status === "agendado" || v.status === "publicado") && v.youtube_video_id && (
        <p className="text-sm text-suave">
          {v.status === "agendado" ? "Agendado para " : "Publicado em "}
          {v.publicar_em && new Date(v.publicar_em).toLocaleString("pt-BR", { timeZone: "America/Sao_Paulo", dateStyle: "short", timeStyle: "short" })} ·{" "}
          <a className="underline" href={linkVideo(v.youtube_video_id)} target="_blank" rel="noreferrer">ver no YouTube</a>
        </p>
      )}

      {(capa || meta?.descricao) && (
        <section className="grid gap-4 sm:grid-cols-[320px_1fr]">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          {capa && (
            <div className="flex flex-col gap-2">
              <p className="text-xs text-suave">
                Escolha a miniatura.{" "}
                {v.youtube_video_id ? "\"Usar no YouTube\" troca a capa do vídeo na hora." : "Quando o vídeo estiver no YouTube, aparece o botão para usar a escolhida."}
              </p>
              {capas.map((c) => (
                <div key={c.n} className="flex flex-col gap-1">
                  <a href={c.ver} target="_blank" rel="noreferrer">
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img src={c.ver} alt={`Miniatura ${c.n}`} className="w-full rounded-lg border border-linha" />
                  </a>
                  <div className="flex flex-wrap items-center gap-2 text-xs">
                    <span className="text-suave">Opção {c.n}</span>
                    {v.youtube_video_id && (
                      <form action={aplicarCapa.bind(null, v.id, c.n)}>
                        <Botao className="botao-secundario" aguarde="Enviando ao YouTube...">Usar no YouTube</Botao>
                      </form>
                    )}
                    <a className="botao-secundario" href={c.baixar} download={`capa-${c.n}.jpg`}>Baixar</a>
                  </div>
                </div>
              ))}
            </div>
          )}
          {meta?.descricao && (
            <div className="text-sm">
              <p className="mb-2 whitespace-pre-wrap text-suave">{meta.descricao}</p>
              <p className="text-xs text-suave">Tags: {(meta.tags ?? []).join(", ")}</p>
            </div>
          )}
        </section>
      )}

      {checagem?.comite && checagem.comite.ciclos.length > 0 && (
        <section className="cartao">
          <h2 className="mb-2 font-semibold">
            Comitê editorial{" "}
            <span className={`text-sm ${checagem.comite.aprovado ? "text-ok" : "text-alerta"}`}>
              notas {checagem.comite.ciclos.map((c) => c.nota.toFixed(1)).join(" → ")}
              {checagem.comite.meta ? ` · meta ${checagem.comite.meta}` : ""}
              {checagem.comite.aprovado ? " (meta atingida)" : " (abaixo da meta)"}
            </span>
          </h2>
          <p className="mb-3 text-sm text-suave">
            {checagem.comite.parada ? <span className="block text-alerta">{checagem.comite.parada}</span> : null}
            {checagem.comite.ciclos.length} versão(ões) avaliada(s). {checagem.comite.imagens} cena(s) com imagem real recomendada pelo diretor de arte.
          </p>
          {checagem.comite.completude && (
            <details className="mb-2 text-sm">
              <summary className="cursor-pointer font-medium">
                História completa ({checagem.comite.completude.mapa.itens.filter((i) => i.essencial).length} pontos essenciais, {checagem.comite.completude.faltas.filter((f) => f.essencial).length} faltando, {checagem.comite.completude.duvidas.filter((d) => d.grave).length} trecho(s) confuso(s))
              </summary>
              <ul className="my-2 list-disc pl-5">
                {checagem.comite.completude.mapa.itens.map((x, i) => <li key={i}><span className="font-medium">{x.assunto}</span>{x.essencial ? " (essencial)" : ""}: {x.resposta || "a pesquisa não responde"}</li>)}
              </ul>
              {checagem.comite.completude.faltas.map((f, i) => <p key={`f${i}`} className="text-alerta">Falta {f.assunto} (cena {f.cena}): {f.frase}</p>)}
              {checagem.comite.completude.duvidas.map((d, i) => <p key={`d${i}`} className="text-suave">Leitor leigo, cena {d.cena}: {d.duvida}</p>)}
            </details>
          )}
          {checagem.comite.esqueleto && (
            <details className="mb-2 text-sm">
              <summary className="cursor-pointer font-medium">
                Esqueleto aprovado antes da escrita ({checagem.comite.esqueleto.plano.duracao_minutos} min, {checagem.comite.esqueleto.versoes.length} versão(ões))
              </summary>
              <p className="my-2 text-suave">{checagem.comite.esqueleto.versoes.at(-1)?.resumo}</p>
              <p><span className="font-medium">Gancho:</span> {checagem.comite.esqueleto.plano.gancho}</p>
              <ol className="my-2 list-decimal pl-5">
                {checagem.comite.esqueleto.plano.capitulos.map((c, i) => <li key={i}><span className="font-medium">{c.titulo}</span>: {c.pergunta}</li>)}
              </ol>
              <p><span className="font-medium">Final:</span> {checagem.comite.esqueleto.plano.final}</p>
              <p className="mt-1 text-suave">Duração: {checagem.comite.esqueleto.plano.motivo_duracao}</p>
            </details>
          )}
          {checagem.comite.ciclos.map((c) => (
            <details key={c.versao} className="mb-2 text-sm" open={c.versao === checagem.comite!.ciclos.length}>
              <summary className="cursor-pointer font-medium">
                Versão {c.versao}: nota {c.nota.toFixed(1)}
                {c.base && <span className="ml-2 text-xs font-normal text-suave">(reescrita a partir da versão {c.base})</span>}
                {c.recusada && <span className="ml-2 text-xs font-normal text-alerta">descartada</span>}
              </summary>
              {c.recusada && <p className="mt-2 text-xs text-alerta">Não virou a melhor versão: {c.recusada}.</p>}
              <p className="my-2 text-suave">{c.resumo}</p>
              <ul className="flex flex-col gap-2">
                {c.membros.map((m) => (
                  <li key={m.membro} className="border-l-2 border-linha pl-3">
                    <span className="font-medium">{m.membro}</span> <span className="text-suave">({m.nota.toFixed(1)})</span>: {m.pontos_fortes}
                    {m.melhorias.length > 0 && (
                      <ul className="mt-1 list-disc pl-5 text-suave">
                        {m.melhorias.map((x, i) => <li key={i}>{x}</li>)}
                      </ul>
                    )}
                  </li>
                ))}
              </ul>
            </details>
          ))}
        </section>
      )}

      {checagem?.revisao_final && (
        <section className="cartao">
          <h2 className="mb-2 font-semibold">
            Conferência de fatos (Opus){" "}
            <span className="text-sm text-suave">
              {checagem.revisao_final.correcoes.filter((c) => c.aplicada).length} correção(ões), {checagem.revisao_final.duvidas.length} dúvida(s)
            </span>
          </h2>
          <p className="mb-2 text-sm text-suave">{checagem.revisao_final.resumo}</p>
          <ul className="flex flex-col gap-2 text-sm">
            {checagem.revisao_final.correcoes.map((c, i) => (
              <li key={`c${i}`} className="border-l-2 border-linha pl-3">
                <span className={c.aplicada ? "text-ok" : "text-alerta"}>[cena {c.cena}{c.aplicada ? "" : ", não aplicada"}]</span> “{c.trecho}” → “{c.correcao}”
                <span className="block text-suave">{c.motivo}</span>
              </li>
            ))}
            {checagem.revisao_final.duvidas.map((d, i) => (
              <li key={`d${i}`} className="border-l-2 border-linha pl-3">
                <span className="text-alerta">[cena {d.cena}, para conferir]</span> “{d.trecho}”: {d.duvida}
              </li>
            ))}
          </ul>
        </section>
      )}

      {checagem && (
        <section className="cartao">
          <h2 className="mb-2 font-semibold">Checagem de fatos {checagem.aprovado ? <span className="text-sm text-ok">sem erro grave</span> : <span className="text-sm text-destaque">com problemas</span>}</h2>
          <p className="mb-2 text-sm text-suave">{checagem.resumo}</p>
          <ul className="flex flex-col gap-2 text-sm">
            {checagem.problemas.map((p, i) => (
              <li key={i} className="border-l-2 border-linha pl-3">
                <span className={p.gravidade === "alta" ? "text-destaque" : p.gravidade === "media" ? "text-alerta" : "text-suave"}>[{p.gravidade}]</span> “{p.trecho}”: {p.problema}
              </li>
            ))}
          </ul>
        </section>
      )}

      {roteiro && (
        <section>
          <h2 className="mb-3 font-semibold">Roteiro</h2>
          <ol className="flex flex-col gap-3">
            {roteiro.cenas.map((c, i) => (
              <li key={i} className="cartao">
                <p className="text-xs text-suave">Cena {i + 1}</p>
                <p className="mt-1 leading-relaxed">{c.narracao}</p>
                {c.busca ? <p className="mt-2 text-xs text-suave">Imagem real (acervo): {c.busca}</p> : null}
                <p className="mt-1 text-xs italic text-suave">Imagem{c.busca ? " (se o acervo não tiver)" : ""}: {c.imagem}</p>
              </li>
            ))}
          </ol>
          {roteiro.fontes.length > 0 && (
            <div className="mt-4 text-sm">
              <h3 className="mb-1 font-semibold">Fontes</h3>
              <ul className="list-disc pl-5 text-suave">
                {roteiro.fontes.map((f) => (
                  <li key={f.url}><a className="underline" href={f.url} target="_blank" rel="noreferrer">{f.titulo}</a></li>
                ))}
              </ul>
            </div>
          )}
        </section>
      )}
    </div>
  );
}
