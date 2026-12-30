import { dataEspecial, diaLivrePerto, diaLocal, diaPlanejado, FOLGA_DATA_ESPECIAL, proximaDataEspecial } from "./core/agenda";
import { supabaseServico, type Banco } from "./core/banco";

/**
 * As decisões do dono do canal (painel ou Telegram) passam todas por aqui. Cada uma só vale se o vídeo
 * ainda estiver no status esperado, então dois toques no mesmo botão não duplicam nada.
 * Quem chama confere antes se a pessoa tem permissão.
 */
export type TipoTarefa = "gerar_ideias" | "roteiro" | "producao" | "publicar";

export async function enfileirar(db: Banco, tipo: TipoTarefa, alvo: { canal_id: string; video_id?: string }, executarApos?: Date) {
  const { error } = await db.from("tarefas").insert({ tipo, ...alvo, executar_apos: (executarApos ?? new Date()).toISOString() });
  if (error) throw new Error(`Não consegui enfileirar ${tipo}: ${error.message}`);
  // No painel/Telegram (Vercel), acorda o worker na hora se houver token configurado.
  if (process.env.VERCEL && !executarApos) {
    const { acordarWorker } = await import("./integracoes/github");
    await acordarWorker();
  }
}

export async function pedirPautas(canalId: string, db = supabaseServico(), foco: string[] = []) {
  if (foco.length) {
    const { data: canal } = await db.from("canais").select("template").eq("id", canalId).single();
    const t = canal?.template as { pauta?: Record<string, unknown> } | undefined;
    if (t?.pauta) await db.from("canais").update({ template: { ...t, pauta: { ...t.pauta, foco } } }).eq("id", canalId);
  }
  const { count } = await db.from("tarefas").select("id", { count: "exact", head: true }).eq("canal_id", canalId).eq("tipo", "gerar_ideias").in("status", ["pendente", "rodando"]);
  if (count) return false;
  await enfileirar(db, "gerar_ideias", { canal_id: canalId });
  return true;
}

/** Roteiro escrito na conversa do projeto: o vídeo fica "em preparo", sem tarefa na fila. Com a opção desligada no canal, o app escreve sozinho. */
async function pedirRoteiro(db: Banco, canalId: string, videoId: string) {
  const { data: canal } = await db.from("canais").select("template").eq("id", canalId).single();
  const { validarTemplate } = await import("./core/template");
  if (!validarTemplate(canal!.template).qualidade.roteiro_na_conversa) return enfileirar(db, "roteiro", { canal_id: canalId, video_id: videoId });
  await db.from("videos").update({ progresso: { etapa: "Roteiro em preparo na conversa do projeto. Você lê e aprova por lá.", pct: null, inicio: new Date().toISOString(), parado: true } }).eq("id", videoId);
}

export async function aprovarIdeia(ideiaId: string, db = supabaseServico()) {
  const { data: ideia } = await db.from("ideias").update({ status: "aprovada" }).eq("id", ideiaId).eq("status", "nova").select("id, canal_id, titulo, motivo").maybeSingle();
  if (!ideia) return null;
  const { data: video, error } = await db.from("videos").insert({ canal_id: ideia.canal_id, ideia_id: ideia.id, titulo: ideia.titulo, status: "pesquisando" }).select("id").single();
  if (error) throw new Error(error.message);
  // Pauta com data combinada: o vídeo já entra na agenda nesse dia, se ele continuar livre. Sem ela, vale a data especial do tema.
  const { dia } = diaPlanejado(ideia.motivo ?? "");
  const { especial } = dataEspecial(ideia.motivo ?? "");
  if (!dia && especial) {
    const { itensDaAgenda, marcarNaAgenda } = await import("./agenda");
    const desde = diaLocal("America/Sao_Paulo", new Date(Date.now() + FOLGA_DATA_ESPECIAL * 864e5));
    const ocupados = new Set((await itensDaAgenda(ideia.canal_id, db)).filter((i) => i.publicar_em).map((i) => diaLocal("America/Sao_Paulo", new Date(i.publicar_em!))));
    const data = proximaDataEspecial(especial.dia, desde);
    const livre = data && diaLivrePerto(data, ocupados, desde);
    if (livre) await marcarNaAgenda(video.id, livre, db);
  }
  if (dia) {
    // A data combinada vale se respeita o intervalo entre estreias; senão, o próximo dia que respeita.
    const { marcarNaAgenda, proximoDiaLivre } = await import("./agenda");
    const cedo = diaLocal("America/Sao_Paulo", new Date(Date.now() + FOLGA_DATA_ESPECIAL * 864e5));
    const erro = await marcarNaAgenda(video.id, await proximoDiaLivre(ideia.canal_id, dia > cedo ? dia : cedo, video.id, db), db);
    if (erro) console.warn(`pauta sem data na agenda (${dia}): ${erro}`);
  }
  await pedirRoteiro(db, ideia.canal_id, video.id);
  return video.id as string;
}

export async function descartarIdeia(ideiaId: string, db = supabaseServico()) {
  const { data } = await db.from("ideias").update({ status: "descartada" }).eq("id", ideiaId).eq("status", "nova").select("id").maybeSingle();
  return !!data;
}

async function mudarStatus(db: Banco, videoId: string, de: string, para: string, extra: Record<string, unknown> = {}) {
  const { data } = await db.from("videos").update({ status: para, erro: null, ...extra }).eq("id", videoId).eq("status", de).select("id, canal_id").maybeSingle();
  return data as { id: string; canal_id: string } | null;
}

export async function aprovarRoteiro(videoId: string, db = supabaseServico(), voz?: string, clipes?: boolean) {
  const v = await mudarStatus(db, videoId, "aguardando_roteiro", "produzindo", { ...(voz ? { voz } : {}), ...(clipes !== undefined ? { clipes } : {}) });
  if (v) await enfileirar(db, "producao", { canal_id: v.canal_id, video_id: v.id });
  return !!v;
}

export async function pedirNovoRoteiro(videoId: string, nota: string, db = supabaseServico()) {
  const v = await mudarStatus(db, videoId, "aguardando_roteiro", "pesquisando", { nota_revisao: nota.trim() || "Faça uma versão melhor: gancho mais forte e frases mais claras." });
  if (v) await pedirRoteiro(db, v.canal_id, v.id);
  return !!v;
}

/** OK final. `quando`: data de publicação escolhida (sem ela, o worker usa o próximo horário livre da agenda). */
export async function aprovarFinal(videoId: string, db = supabaseServico(), quando?: Date) {
  // Sem data escolhida na aprovação, vale a data já marcada na agenda do app (se houver).
  const { data: antes } = await db.from("videos").select("publicar_em, metadados").eq("id", videoId).maybeSingle();
  // Vídeo criado com roteiro pronto (video-da-pauta.ts) que ainda não foi gravado: não há o que enviar.
  if ((antes?.metadados as { sem_previa?: boolean } | null)?.sem_previa) return false;
  const marcada = !quando && antes?.publicar_em && new Date(antes.publicar_em) > new Date() ? new Date(antes.publicar_em) : null;
  const data = quando ?? marcada;
  const v = await mudarStatus(db, videoId, "aguardando_ok", "publicando", { publicar_em: data ? data.toISOString() : null });
  if (!v) return false;
  // Aprovado pela prévia: o arquivo completo está no worker, que envia ao YouTube na véspera da estreia e agenda.
  const { data: atual } = await db.from("videos").select("youtube_video_id").eq("id", v.id).single();
  if (!atual?.youtube_video_id) {
    const { momentoDoEnvio } = await import("./core/agenda");
    const envio = data ? momentoDoEnvio(data) : new Date();
    const depois = envio.getTime() - Date.now() > 60_000;
    const fmt = envio.toLocaleString("pt-BR", { timeZone: "America/Sao_Paulo", dateStyle: "short", timeStyle: "short" });
    await db.from("videos").update({ progresso: { etapa: depois ? `Aprovado: sobe ao YouTube na véspera (${fmt})` : "Na fila para enviar ao YouTube", pct: null, inicio: new Date().toISOString() } }).eq("id", v.id);
    await enfileirar(db, "publicar", { canal_id: v.canal_id, video_id: v.id }, depois ? envio : undefined);
    return true;
  }
  // Publicar/agendar é só uma chamada à API do YouTube: faz na hora, sem esperar o worker.
  // Se der algum erro aqui, cai na fila e o worker tenta de novo.
  try {
    await publicarAgora(v.id, db);
  } catch (e) {
    console.warn("publicação direta falhou, indo para a fila:", e);
    await enfileirar(db, "publicar", { canal_id: v.canal_id, video_id: v.id });
  }
  return true;
}

/** Agenda no próximo horário livre da agenda do canal (ou publica já) e avisa no Telegram. */
export async function publicarAgora(videoId: string, db = supabaseServico()) {
  const yt = await import("./integracoes/youtube");
  const { proximoHorario } = await import("./core/agenda");
  const { validarTemplate } = await import("./core/template");
  const { data: v } = await db.from("videos").select("id, canal_id, titulo, youtube_video_id, canais(template)").eq("id", videoId).single();
  if (!v?.youtube_video_id) throw new Error("Vídeo ainda não foi enviado ao YouTube");
  const tp = validarTemplate((v.canais as unknown as { template: unknown }).template);
  const { data: segredo } = await db.from("canais_segredos").select("youtube_refresh_token").eq("canal_id", v.canal_id).maybeSingle();
  if (!segredo?.youtube_refresh_token) throw new Error("Canal sem YouTube conectado");
  const acesso = await yt.accessToken(segredo.youtube_refresh_token);
  if (tp.identidade.youtube_canal_id && (await yt.meuCanal(acesso)).id !== tp.identidade.youtube_canal_id) throw new Error("YouTube conectado a outro canal");
  const { data: outros } = await db.from("videos").select("publicar_em").eq("canal_id", v.canal_id).in("status", ["agendado", "publicado"]).not("publicar_em", "is", null);
  const quando = proximoHorario(tp.agenda, (outros ?? []).map((o) => new Date(o.publicar_em)));
  await yt.publicar(acesso, v.youtube_video_id, quando, tp.qualidade.conteudo_sintetico);
  await db.from("custos").insert({ canal_id: v.canal_id, video_id: v.id, provedor: "youtube", item: "publicação (videos.update)", usd: 0, quantidade: 50, unidade: "unidades de quota" });
  await db.from("videos").update({ status: quando ? "agendado" : "publicado", publicar_em: (quando ?? new Date()).toISOString() }).eq("id", v.id);
  const { avisar, escaparHtml } = await import("./integracoes/telegram");
  const fmt = (d: Date) => d.toLocaleString("pt-BR", { timeZone: tp.agenda.fuso, dateStyle: "short", timeStyle: "short" });
  await avisar(quando ? `Agendado para ${fmt(quando)}: ${escaparHtml(v.titulo)}` : `Publicado agora: ${escaparHtml(v.titulo)}\n${yt.linkVideo(v.youtube_video_id)}`).catch(() => {});
  return quando;
}

export async function rejeitarFinal(videoId: string, nota: string, db = supabaseServico()) {
  const v = await mudarStatus(db, videoId, "aguardando_ok", "rejeitado", { nota_revisao: nota.trim() || null });
  // Libera o espaço das prévias (vídeo e Shorts) no Storage.
  if (v) await db.storage.from("previas").remove([`${v.canal_id}/${v.id}.mp4`, `${v.canal_id}/${v.id}-antes.mp4`, ...[1, 2, 3, 4, 5, 6].map((n) => `${v.canal_id}/${v.id}-short-${n}.mp4`)]);
  return !!v;
}

/** Produz e envia de novo (ex.: subiu no canal errado). O vídeo antigo no YouTube não é apagado. */
export async function reenviar(videoId: string, db = supabaseServico()) {
  const v = await mudarStatus(db, videoId, "aguardando_ok", "produzindo", { youtube_video_id: null });
  if (v) await enfileirar(db, "producao", { canal_id: v.canal_id, video_id: v.id });
  return !!v;
}

/** Vídeo que deu erro volta para a etapa onde parou. */
export async function tentarDeNovo(videoId: string, db = supabaseServico()) {
  const { data: v } = await db.from("videos").select("id, canal_id, roteiro, youtube_video_id").eq("id", videoId).eq("status", "erro").maybeSingle();
  if (!v) return false;
  const [status, tipo]: [string, TipoTarefa] = !v.roteiro ? ["pesquisando", "roteiro"] : ["produzindo", "producao"];
  if (!(await mudarStatus(db, videoId, "erro", status))) return false;
  if (tipo === "roteiro") await pedirRoteiro(db, v.canal_id, v.id);
  else await enfileirar(db, tipo, { canal_id: v.canal_id, video_id: v.id });
  return true;
}

/**
 * Usa um vídeo que já está no YouTube (ex.: enviado à mão no Studio do canal) em vez de produzir de novo.
 * Confere se o vídeo é do canal configurado, aplica título, descrição, tags e capa já gerados e cancela a produção pendente.
 * Devolve null se deu certo ou a mensagem de erro.
 */
export async function vincularVideo(videoId: string, link: string, db = supabaseServico()): Promise<string | null> {
  const yt = await import("./integracoes/youtube");
  const { validarTemplate } = await import("./core/template");
  const idYoutube = yt.idDoLink(link);
  if (!idYoutube) return "Não reconheci o link. Cole o link do vídeo (youtu.be/... ou o link do Studio).";
  const { data: v } = await db.from("videos").select("id, canal_id, status, metadados, capa_caminho").eq("id", videoId).maybeSingle();
  if (!v || !["produzindo", "erro", "aguardando_ok"].includes(v.status)) return "Este vídeo não está numa etapa que aceite isso.";
  const { data: canal } = await db.from("canais").select("template").eq("id", v.canal_id).single();
  const { data: segredo } = await db.from("canais_segredos").select("youtube_refresh_token").eq("canal_id", v.canal_id).maybeSingle();
  if (!canal || !segredo?.youtube_refresh_token) return "Conecte o YouTube do canal primeiro (Painel > Canais).";
  const t = validarTemplate(canal.template);
  const acesso = await yt.accessToken(segredo.youtube_refresh_token);
  const dono = await yt.canalDoVideo(acesso, idYoutube);
  const esperado = t.identidade.youtube_canal_id ?? (await yt.meuCanal(acesso)).id;
  if (!dono) return "Não achei esse vídeo no canal conectado. Ele precisa estar enviado no canal da marca.";
  if (dono !== esperado) return "Esse vídeo está em outro canal. Envie no canal da marca e cole o link de lá.";

  const meta = v.metadados as { titulo: string; descricao: string; tags: string[] } | null;
  let aviso = "";
  if (meta) {
    await yt.atualizarDados(acesso, idYoutube, {
      titulo: meta.titulo,
      descricao: meta.descricao,
      tags: meta.tags,
      categoria: t.seo.categoria_youtube,
      idioma: t.idioma,
      sintetico: t.qualidade.conteudo_sintetico,
    });
    if (v.capa_caminho) {
      const { data: capa } = await db.storage.from("capas").download(v.capa_caminho);
      if (capa) await yt.definirCapa(acesso, idYoutube, Buffer.from(await capa.arrayBuffer())).catch(() => (aviso = "capa"));
    }
  }
  await db.from("videos").update({ youtube_video_id: idYoutube, status: "aguardando_ok", progresso: null, erro: null }).eq("id", v.id);
  await db.from("tarefas").update({ status: "feita", erro: "Substituída por vídeo enviado à mão" }).eq("video_id", v.id).eq("tipo", "producao").in("status", ["pendente", "falhou"]);
  return aviso ? "Vídeo vinculado, mas a capa não subiu (o canal precisa estar verificado em youtube.com/verify)." : null;
}

/** Sobe de novo a capa principal para o vídeo no YouTube (ex.: depois de verificar o canal por telefone). */
export async function aplicarCapa(videoId: string, variacao = 1, db = supabaseServico()): Promise<string | null> {
  const yt = await import("./integracoes/youtube");
  const { data: v } = await db.from("videos").select("canal_id, youtube_video_id, capa_caminho").eq("id", videoId).maybeSingle();
  if (!v?.youtube_video_id || !v.capa_caminho) return "Este vídeo ainda não tem capa ou não está no YouTube.";
  const { data: segredo } = await db.from("canais_segredos").select("youtube_refresh_token").eq("canal_id", v.canal_id).maybeSingle();
  if (!segredo?.youtube_refresh_token) return "Conecte o YouTube do canal primeiro.";
  const caminho = variacao > 1 ? String(v.capa_caminho).replace(/\.jpg$/, `-${variacao}.jpg`) : v.capa_caminho;
  const { data: capa } = await db.storage.from("capas").download(caminho);
  if (!capa) return "Não achei a capa guardada.";
  try {
    await yt.definirCapa(await yt.accessToken(segredo.youtube_refresh_token), v.youtube_video_id, Buffer.from(await capa.arrayBuffer()));
    return null;
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    if (/429|too many thumbnails/i.test(msg)) return "O YouTube limitou a troca de miniaturas por um tempo (muitas trocas seguidas). Tente de novo daqui a algumas horas.";
    return /permissions to upload and set custom video thumbnails/.test(msg)
      ? "O YouTube ainda não liberou capas personalizadas: verifique o canal por telefone em youtube.com/verify (pode levar até 24 h)."
      : msg.slice(0, 200);
  }
}

/**
 * Refaz um vídeo rejeitado. "roteiro": escreve uma nova versão do roteiro (usa a nota da rejeição) e volta para sua aprovação.
 * "producao": monta e envia de novo com o mesmo roteiro (o vídeo antigo continua privado no YouTube).
 */
export async function refazer(videoId: string, modo: "roteiro" | "producao", nota = "", db = supabaseServico()) {
  const { data: atual } = await db.from("videos").select("nota_revisao").eq("id", videoId).maybeSingle();
  const extra =
    modo === "roteiro"
      ? { nota_revisao: nota.trim() || atual?.nota_revisao || "Refazer: mais dinâmico, com capítulos e menos datas.", youtube_video_id: null }
      : { youtube_video_id: null };
  const v = await mudarStatus(db, videoId, "rejeitado", modo === "roteiro" ? "pesquisando" : "produzindo", extra);
  if (v && modo === "roteiro") await pedirRoteiro(db, v.canal_id, v.id);
  else if (v) await enfileirar(db, "producao", { canal_id: v.canal_id, video_id: v.id });
  return !!v;
}

/**
 * Refaz só as animações de um vídeo pronto (o Opus desenha as principais), sem mexer em imagens, título, capas e Shorts.
 * Vale para vídeo aguardando OK ou aprovado que ainda não subiu (o envio volta a esperar o OK da versão nova; a data fica).
 */
export async function refazerAnimacoes(videoId: string, db = supabaseServico(), soShort = false, redesenhar = 0, soCenas = false) {
  const { data: v } = await db.from("videos").select("id, canal_id, status, youtube_video_id, metadados").eq("id", videoId).maybeSingle();
  if (!v || v.youtube_video_id) return false;
  // Montado e ainda em conferência (status "produzindo", sem tarefa na fila) também pode ser refeito.
  const emConferencia = v.status === "produzindo" && !!(v.metadados as { em_conferencia?: boolean } | null)?.em_conferencia;
  if (emConferencia) {
    const { data: fila } = await db.from("tarefas").select("id").eq("video_id", v.id).eq("tipo", "producao").in("status", ["pendente", "rodando"]);
    if (fila?.length) return false;
  } else if (!["aguardando_ok", "publicando"].includes(v.status)) return false;
  await db.from("tarefas").delete().eq("video_id", v.id).eq("tipo", "publicar").eq("status", "pendente");
  // redesenhar = número do Short animado que não ficou bom: volta a ser desenhado pelo Opus.
  const shorts = (v.metadados as { shorts?: { n: number; animado?: boolean }[] } | null)?.shorts;
  const troca = redesenhar && shorts ? { shorts: shorts.map((s) => (s.n === redesenhar ? { ...s, animado: undefined } : s)) } : {};
  await db.from("videos").update({
    status: "produzindo",
    metadados: { ...((v.metadados ?? {}) as object), so_animacoes: true, ...troca, ...(soShort || soCenas ? { manter_htmls: true, so_short: soCenas ? undefined : true } : {}) },
    progresso: { etapa: soCenas ? "Na fila para corrigir algumas cenas" : soShort ? "Na fila para animar um Short" : "Na fila para refazer as animações", pct: null, inicio: new Date().toISOString() },
  }).eq("id", v.id).eq("status", v.status);
  // Na frente da fila: é um ajuste pedido na hora.
  await db.from("tarefas").insert({ tipo: "producao", canal_id: v.canal_id, video_id: v.id, executar_apos: "2000-01-01T00:00:00Z" });
  if (process.env.VERCEL) {
    const { acordarWorker } = await import("./integracoes/github");
    await acordarWorker();
  }
  return true;
}
