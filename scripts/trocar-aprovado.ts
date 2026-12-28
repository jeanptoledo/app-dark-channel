/**
 * Troca no YouTube um vídeo longo que subiu diferente da versão aprovada. Nada é apagado: a versão errada fica privada e o id
 * dela vai para metadados.versoes_guardadas_youtube (o envio só exclui as de versoes_antigas_youtube). Os Shorts não mudam de data.
 * 1) npx tsx scripts/trocar-aprovado.ts 18aab790           solta o longo e põe o envio da versão aprovada na fila
 * 2) npx tsx scripts/trocar-aprovado.ts 18aab790:concluir  com a nova no canal: a errada fica privada e os Shorts apontam para a nova
 */
import { supabaseServico } from "../src/lib/core/banco";
import { validarTemplate } from "../src/lib/core/template";
import * as yt from "../src/lib/integracoes/youtube";

const [p = "", modo = ""] = (process.argv[2] ?? "").trim().split(":");
if (!/^[0-9a-f]{8}$/.test(p)) throw new Error("Informe os 8 primeiros caracteres do id do vídeo");
const db = supabaseServico();
const { data: vs } = await db.from("videos").select("id, canal_id, titulo, status, publicar_em, youtube_video_id, metadados, canais(template)").gte("id", `${p}-0000-0000-0000-000000000000`).lte("id", `${p}-ffff-ffff-ffff-ffffffffffff`).limit(1);
const v = vs?.[0];
if (!v?.youtube_video_id || !["agendado", "publicado"].includes(v.status)) throw new Error(`preciso de um vídeo no YouTube, agendado ou publicado (${v?.status})`);
const sintetico = validarTemplate((v.canais as unknown as { template: unknown }).template).qualidade.conteudo_sintetico;
const { data: s } = await db.from("canais_segredos").select("youtube_refresh_token").eq("canal_id", v.canal_id).maybeSingle();
const acesso = await yt.accessToken(s!.youtube_refresh_token);
const m = (v.metadados ?? {}) as { shorts?: { n: number; youtube_id?: string }[]; versoes_guardadas_youtube?: string[] };

if (modo === "concluir") {
  const novo = v.youtube_video_id;
  const [atual] = await yt.situacao(acesso, [novo]);
  if (!atual || (atual.status.privacyStatus !== "public" && !atual.status.publishAt)) throw new Error("a versão nova ainda não está no ar nem agendada");
  const antigos = (m.versoes_guardadas_youtube ?? []).filter((x) => x !== novo);
  for (const it of antigos.length ? await yt.situacao(acesso, antigos) : []) {
    if (it.status.privacyStatus !== "private" || it.status.publishAt) await yt.suspender(acesso, it.id, sintetico);
  }
  for (const it of antigos.length ? await yt.situacao(acesso, antigos) : []) console.log(`TA versão errada ${it.id}: ${it.status.privacyStatus}, ${it.status.publishAt ?? "sem data"}`);
  for (const x of m.shorts ?? []) if (x.youtube_id) console.log(`TA Short ${x.n} ${x.youtube_id}: ${(await yt.trocarNaDescricao(acesso, x.youtube_id, antigos, novo)) ? "link trocado" : "sem link antigo"}`);
  console.log(`TA nova ${novo}: ${atual.status.privacyStatus}, ${atual.status.publishAt ?? "no ar"}`);
} else {
  const velho = v.youtube_video_id;
  // Agendado: sai da agenda já, para a versão errada não estrear. Público: fica no ar até a nova entrar.
  if (v.status === "agendado") await yt.suspender(acesso, velho, sintetico);
  const { error } = await db
    .from("videos")
    .update({
      status: "publicando",
      youtube_video_id: null,
      publicar_em: v.status === "agendado" ? v.publicar_em : new Date().toISOString(),
      metadados: { ...m, versoes_guardadas_youtube: [...new Set([...(m.versoes_guardadas_youtube ?? []), velho])] },
    })
    .eq("id", v.id)
    .eq("youtube_video_id", velho);
  if (error) throw new Error(error.message);
  const { error: e2 } = await db.from("tarefas").insert({ tipo: "publicar", canal_id: v.canal_id, video_id: v.id, executar_apos: new Date().toISOString() });
  if (e2) throw new Error(e2.message);
  console.log(`TA "${v.titulo}": ${velho} solto (${v.status}); envio da versão aprovada na fila`);
}
