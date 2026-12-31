/**
 * Acerta a próxima tentativa de envio de um vídeo aprovado que o YouTube recusou pelo limite: 24 h depois da leva de envios
 * mais antiga do canal. Uso: npx tsx scripts/horario-envio.ts bc3009db[:aplicar|:agora|:antecipar]
 * "antecipar:AAAA-MM-DDTHHMM" (Brasília) marca a hora do envio. Vários de uma vez: rode com "ID:antecipar:HORA,ID:antecipar:HORA".
 * "antecipar": vídeo aprovado sobe já, sem esperar a véspera, e fica agendado no YouTube para a data de estreia que já tinha.
 */
import { proximaVagaDeEnvio } from "../src/lib/core/agenda";
import { supabaseServico } from "../src/lib/core/banco";
import { accessToken, enviosRecentes } from "../src/lib/integracoes/youtube";
import { quandoCurto } from "../src/lib/espera";

const db = supabaseServico();
for (const pedido of (process.argv[2] ?? "").trim().split(",")) await acertar(pedido);

async function acertar(pedido: string) {
const [p = "", modo = "", hora = ""] = pedido.trim().split(":");
if (!/^[0-9a-f]{8}$/.test(p)) throw new Error("Informe os 8 primeiros caracteres do id do vídeo");
const { data: vs } = await db.from("videos").select("id, canal_id, titulo, status, publicar_em, youtube_video_id, metadados").gte("id", `${p}-0000-0000-0000-000000000000`).lte("id", `${p}-ffff-ffff-ffff-ffffffffffff`).limit(1);
const v = vs?.[0];
if (!v) throw new Error("vídeo não encontrado");
const { data: s } = await db.from("canais_segredos").select("youtube_refresh_token").eq("canal_id", v.canal_id).maybeSingle();
if (!s?.youtube_refresh_token) throw new Error("canal sem YouTube conectado");
const envios = (await enviosRecentes(await accessToken(s.youtube_refresh_token))).filter((d) => d.getTime() > Date.now() - 24 * 3600_000).sort((a, b) => a.getTime() - b.getTime());
console.log(`HE envios das últimas 24 h: ${envios.map((d) => d.toISOString().slice(5, 16)).join(", ") || "nenhum"}`);
// "agora": tenta já (se o YouTube recusar, o worker remarca sozinho para a próxima vaga).
if (modo === "antecipar") {
  if (v.status !== "publicando" || v.youtube_video_id || !v.publicar_em) throw new Error(`só antecipa vídeo aprovado, com data e fora do YouTube (está "${v.status}")`);
  const { error } = await db.from("videos").update({ metadados: { ...(v.metadados as object), envio_antecipado: true } }).eq("id", v.id);
  if (error) throw new Error(error.message);
}
const jaVai = modo === "agora" || modo === "antecipar";
const m = /^(\d{4}-\d\d-\d\d)T(\d\d)(\d\d)$/.exec(hora);
if (hora && !m) throw new Error(`hora inválida: ${hora}`);
const marcada = m ? new Date(`${m[1]}T${m[2]}:${m[3]}:00-03:00`) : null;
if (marcada && v.publicar_em && marcada.getTime() > Date.parse(v.publicar_em) - 12 * 3600_000) throw new Error("envio marcado perto demais da estreia");
const vaga = marcada ?? (jaVai ? new Date() : proximaVagaDeEnvio(envios));
console.log(`HE próxima vaga: ${vaga.toISOString()} (${quandoCurto(vaga)}, Brasília)`);
if (modo === "aplicar" || jaVai) {
  const { data } = await db.from("tarefas").update({ executar_apos: vaga.toISOString() }).eq("video_id", v.id).eq("tipo", "publicar").eq("status", "pendente").select("id");
  if (data?.length) await db.from("videos").update({ progresso: { etapa: marcada ? `Aprovado: sobe ao YouTube em ${marcada.toLocaleString("pt-BR", { timeZone: "America/Sao_Paulo", dateStyle: "short", timeStyle: "short" })}, com a estreia mantida` : jaVai ? "Na fila para subir ao YouTube" : `Vídeo pronto, aguardando o YouTube: o canal atingiu o limite de envios do dia. Tenta de novo ${quandoCurto(vaga)} (Brasília)`, pct: null, inicio: new Date().toISOString() } }).eq("id", v.id);
  console.log(`HE ${data?.length ?? 0} envio(s) remarcado(s): ${v.titulo}`);
}
}
