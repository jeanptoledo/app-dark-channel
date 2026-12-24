/**
 * Troca um Short de um vídeo que já está no YouTube por uma versão animada do começo ao fim (Opus), sem tocar no vídeo
 * longo nem nos outros Shorts. O antigo só sai do canal depois que o novo está agendado no mesmo dia e horário.
 *   ver:ID:N     mostra o Short atual e o que há na pasta de trabalho
 *   gerar:ID:N   desenha o novo (mesmo trecho, título e gancho) e guarda a prévia para o OK do dono
 *   enviar:ID:N  depois do OK: envia, agenda e só então exclui o antigo (que precisa estar privado)
 * Uso: npx tsx scripts/trocar-short.ts gerar:1bbb92de:2
 */
import fs from "node:fs/promises";
import path from "node:path";
import { supabaseServico } from "../src/lib/core/banco";
import { produzirShorts, type InfoShort } from "../src/lib/core/shorts";
import { validarTemplate } from "../src/lib/core/template";
import type { Metadados, Roteiro } from "../src/lib/core/tipos";
import * as yt from "../src/lib/integracoes/youtube";
import { criarProvedores } from "../src/lib/provedores";

type Meta = Metadados & { shorts?: InfoShort[]; troca_short?: InfoShort };

const [modo = "", prefixo = "", num = "", idNovo = ""] = (process.argv[2] ?? "").trim().split(":");
const n = Number(num);
const db = supabaseServico();
const { data: vs } = await db.from("videos").select("id, canal_id, titulo, status, youtube_video_id, roteiro, metadados, canais(template)").gte("id", `${prefixo}-0000-0000-0000-000000000000`).lte("id", `${prefixo}-ffff-ffff-ffff-ffffffffffff`).limit(1);
const v = vs?.[0];
if (!v) throw new Error("vídeo não encontrado");
const tp = validarTemplate((v.canais as unknown as { template: unknown }).template);
const lerMeta = async () => ((await db.from("videos").select("metadados").eq("id", v.id).single()).data?.metadados ?? {}) as Meta;
const atual = (v.metadados as Meta).shorts?.find((s) => s.n === n);
if (!atual?.youtube_id) throw new Error(`Short ${n} não está no YouTube: use reproduzir:ID:short`);
const pasta = path.resolve(process.env.PASTA_TRABALHO || "saida", v.id);
const previa = `${v.canal_id}/${v.id}-short-${n}-novo.mp4`;
console.log(`TROCA ${v.titulo} | Short ${n}: ${atual.titulo} | cenas ${atual.cenas[0] + 1}-${atual.cenas[1] + 1}, ${atual.segundos} s | sai ${atual.publicar_em}`);

if (modo === "ver" || modo === "gerar") {
  const arquivos = await fs.readdir(pasta).catch(() => [] as string[]);
  console.log(`TROCA pasta de trabalho: ${arquivos.filter((f) => /^cena-\d+\.mp3$/.test(f)).length} narrações de ${(v.roteiro as Roteiro).cenas.length} cenas`);
}
if (modo === "gerar") {
  const r = await produzirShorts({ ...tp, shorts: { ...tp.shorts, animados: 1 } }, criarProvedores(tp).llm, v.roteiro as Roteiro, pasta, (m) => console.log(`  ${m}`), [{ ...atual, youtube_id: undefined, publicar_em: undefined, animado: undefined }]);
  if (r.custos.length) await db.from("custos").insert(r.custos.map((c) => ({ canal_id: v.canal_id, video_id: v.id, provedor: c.provedor, item: c.item, usd: c.usd, tokens_entrada: c.tokensEntrada ?? null, tokens_saida: c.tokensSaida ?? null, quantidade: c.quantidade ?? null, unidade: c.unidade ?? null })));
  if (!r.shorts[0]?.animado) throw new Error("o Short novo não saiu animado; nada foi trocado");
  const { error } = await db.storage.from("previas").upload(previa, await fs.readFile(r.arquivos[0]), { contentType: "video/mp4", upsert: true });
  if (error) throw new Error(error.message);
  await db.from("videos").update({ metadados: { ...(await lerMeta()), troca_short: r.shorts[0] } }).eq("id", v.id);
  console.log(`TROCA pronto para assistir: ${r.shorts[0].segundos} s, US$ ${r.custos.reduce((a, c) => a + c.usd, 0).toFixed(2)}`);
}
// "baixar": deixa o arquivo final e os textos prontos, para o dono subir pelo celular. Não envia nem muda nada.
if (modo === "baixar") {
  const meta = await lerMeta();
  if (meta.troca_short?.n !== n) throw new Error("não há Short novo esperando troca");
  const { data: blob } = await db.storage.from("previas").download(previa);
  if (!blob) throw new Error("prévia do Short novo não encontrada");
  await fs.writeFile("/tmp/short-novo.mp4", Buffer.from(await blob.arrayBuffer()));
  console.log(`BAIXAR título: ${meta.troca_short.titulo.slice(0, 95)}`);
  for (const l of `${meta.troca_short.descricao}\n\nA história completa: ${yt.linkVideo(v.youtube_video_id!)}\n\n#shorts #historiadobrasil #misterios`.split("\n")) console.log(`BAIXAR | ${l}`);
  console.log(`BAIXAR tags: ${meta.tags.join(", ")} | categoria ${tp.seo.categoria_youtube} | sintético ${tp.qualidade.conteudo_sintetico}`);
}
// "registrar:ID:N:IDYOUTUBE": o dono subiu o Short novo à mão. Põe no app no lugar do antigo e tira o antigo do canal.
if (modo === "registrar") {
  if (!/^[\w-]{11}$/.test(idNovo) || idNovo === atual.youtube_id) throw new Error("informe o id do YouTube do Short novo");
  const meta = await lerMeta();
  if (meta.troca_short?.n !== n) throw new Error("não há Short novo esperando troca");
  const { data: segredo } = await db.from("canais_segredos").select("youtube_refresh_token").eq("canal_id", v.canal_id).maybeSingle();
  if (!segredo?.youtube_refresh_token) throw new Error("canal sem YouTube conectado");
  const acesso = await yt.accessToken(segredo.youtube_refresh_token);
  if ((await yt.canalDoVideo(acesso, idNovo)) !== tp.identidade.youtube_canal_id) throw new Error("o Short informado não é deste canal");
  const [novoNoAr] = await yt.situacao(acesso, [idNovo]);
  if (!novoNoAr) throw new Error("o YouTube não achou o Short informado");
  if (novoNoAr.status.privacyStatus !== "public" && !novoNoAr.status.publishAt) throw new Error(`o Short novo está ${novoNoAr.status.privacyStatus} e sem data; o antigo não foi tocado`);
  // É mesmo o arquivo novo? O YouTube diz ao dono o nome e o tamanho do que foi enviado.
  const { data: blob } = await db.storage.from("previas").download(previa);
  const r = await fetch(`https://www.googleapis.com/youtube/v3/videos?part=snippet,status,fileDetails&id=${idNovo}`, { headers: { authorization: `Bearer ${acesso}` } });
  const y = ((await r.json()) as { items?: { snippet: { title: string; description: string }; status: { containsSyntheticMedia?: boolean; madeForKids?: boolean }; fileDetails?: { fileName?: string; fileSize?: string } }[] }).items?.[0];
  console.log(`TROCA no canal: ${JSON.stringify(y)} | arquivo novo: ${blob?.size} bytes`);
  if (blob && y?.fileDetails?.fileSize && Number(y.fileDetails.fileSize) !== blob.size && process.env.CONFERIDO !== "1") throw new Error("o arquivo enviado não tem o tamanho do Short novo; nada foi trocado");
  const [antes] = await yt.situacao(acesso, [atual.youtube_id]);
  await db.from("videos").update({ metadados: { ...meta, troca_short: undefined, shorts: meta.shorts!.map((s) => (s.n === n ? { ...meta.troca_short!, youtube_id: idNovo, publicar_em: novoNoAr.status.publishAt ?? new Date().toISOString() } : s)) } }).eq("id", v.id);
  if (antes && antes.status.privacyStatus === "private") {
    await yt.excluir(acesso, atual.youtube_id);
    console.log("TROCA o antigo, que ainda não tinha saído, foi tirado do canal");
  } else console.log("TROCA o antigo já está público: ficou no canal");
  await db.storage.from("previas").remove([previa]);
  console.log(`TROCA registrada: ${idNovo} (${novoNoAr.status.publishAt ?? "no ar"})`);
}
if (modo === "enviar") {
  const meta = await lerMeta();
  const novo = meta.troca_short;
  if (novo?.n !== n || !atual.publicar_em) throw new Error("não há Short novo esperando troca");
  const quando = new Date(atual.publicar_em);
  if (quando.getTime() - Date.now() < 15 * 60_000) throw new Error("o Short antigo já saiu ou sai em menos de 15 min; nada foi trocado");
  const { data: segredo } = await db.from("canais_segredos").select("youtube_refresh_token").eq("canal_id", v.canal_id).maybeSingle();
  if (!segredo?.youtube_refresh_token) throw new Error("canal sem YouTube conectado");
  const acesso = await yt.accessToken(segredo.youtube_refresh_token);
  if (tp.identidade.youtube_canal_id && (await yt.meuCanal(acesso)).id !== tp.identidade.youtube_canal_id) throw new Error("YouTube conectado a outro canal");
  const [antes] = await yt.situacao(acesso, [atual.youtube_id]);
  if (antes && antes.status.privacyStatus !== "private") throw new Error("o Short antigo já está público; nada foi trocado");
  const { data: blob } = await db.storage.from("previas").download(previa);
  if (!blob) throw new Error("prévia do Short novo não encontrada");
  await fs.writeFile("/tmp/short-novo.mp4", Buffer.from(await blob.arrayBuffer()));
  const id = await yt.enviarVideo(acesso, "/tmp/short-novo.mp4", {
    titulo: novo.titulo.slice(0, 95),
    descricao: `${novo.descricao}\n\nA história completa: ${yt.linkVideo(v.youtube_video_id!)}\n\n#shorts #historiadobrasil #misterios`,
    tags: meta.tags,
    categoria: tp.seo.categoria_youtube,
    idioma: tp.idioma,
    sintetico: tp.qualidade.conteudo_sintetico,
  });
  await yt.publicar(acesso, id, quando, tp.qualidade.conteudo_sintetico);
  const [depois] = await yt.situacao(acesso, [id]);
  if (!depois?.status.publishAt) throw new Error(`Short novo ${id} enviado, mas sem data: confira no YouTube (o antigo continua agendado)`);
  await db.from("videos").update({ metadados: { ...meta, troca_short: undefined, shorts: meta.shorts!.map((s) => (s.n === n ? { ...novo, youtube_id: id, publicar_em: quando.toISOString() } : s)) } }).eq("id", v.id);
  await yt.excluir(acesso, atual.youtube_id);
  await db.storage.from("previas").remove([previa]);
  console.log(`TROCA feita: ${id} agendado para ${depois.status.publishAt}; o antigo saiu do canal`);
}
