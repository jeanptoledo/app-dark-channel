/**
 * Põe o link que falta nos créditos da descrição e troca os endereços do Commons pela forma curta (?curid=), para caber no
 * limite do YouTube; com a folga, devolve as fontes que tinham saído. Só mexe na descrição de vídeo ainda não enviado: vídeo,
 * status e aprovação ficam iguais. Uso: relatorio conferir-canal:links:ID8[:aplicar] (sem :aplicar só mostra)
 */
import { supabaseServico } from "../src/lib/core/banco";

const UA = { "user-agent": "DarkStudioBot/1.0 (https://github.com/jeanptoledo/app-dark-channel) node-fetch" };
const LIMITE = 4950;
const [p = "", modo = ""] = (process.argv[2] ?? "").split(":");
if (!/^[0-9a-f]{8}$/.test(p)) throw new Error("Informe os 8 primeiros caracteres do id do vídeo");
type Pagina = { pageid?: number; title: string; imageinfo?: { extmetadata?: Record<string, { value: string }> }[] };
const db = supabaseServico();
const { data: vs, error: e1 } = await db.from("videos").select("id, status, youtube_video_id, metadados, roteiro, atualizado_em").gte("id", `${p}-0000-0000-0000-000000000000`).lte("id", `${p}-ffff-ffff-ffff-ffffffffffff`).limit(1);
if (e1) throw new Error(e1.message);
const v = vs?.[0];
if (!v || v.youtube_video_id || !["aguardando_ok", "publicando"].includes(v.status)) throw new Error(`vídeo não encontrado, em produção ou já enviado (${v?.status})`);
const m = v.metadados as { descricao: string; fontes?: { lista: string[] } };

const noTexto = [...m.descricao.matchAll(/commons\.wikimedia\.org\/wiki\/(File(?::|%3A)\S+)/g)].map((x) => decodeURIComponent(x[1]).replace(/_/g, " "));
const usados = (m.fontes?.lista ?? []).filter((x) => !/^(openverse|curada):/i.test(x)).map((x) => (/^File:/.test(x) ? x : `File:${x}`));
const paginas: Pagina[] = [];
const titulos = [...new Set([...noTexto, ...usados].map((x) => x.normalize("NFC")))];
for (let i = 0; i < titulos.length; i += 40) {
  const r = await fetch("https://commons.wikimedia.org/w/api.php", { method: "POST", headers: UA, body: new URLSearchParams({ action: "query", format: "json", prop: "imageinfo", iiprop: "extmetadata", iiextmetadatafilter: "LicenseShortName|Artist", titles: titulos.slice(i, i + 40).join("|") }) });
  if (!r.ok) throw new Error(`Commons ${r.status}`);
  paginas.push(...Object.values(((await r.json()) as { query?: { pages?: Record<string, Pagina> } }).query?.pages ?? {}).filter((x) => x.pageid));
}
const curto = (x: Pagina) => `https://commons.wikimedia.org/?curid=${x.pageid}`;
const porTitulo = new Map(paginas.map((x) => [x.title.normalize("NFC"), x]));
let d = m.descricao.replace(/https:\/\/commons\.wikimedia\.org\/wiki\/(File(?::|%3A)\S+)/g, (tudo, arq: string) => {
  const x = porTitulo.get(decodeURIComponent(arq).replace(/_/g, " ").normalize("NFC"));
  return x ? curto(x) : tudo;
});
const meta = (x: Pagina, k: string) => (x.imageinfo?.[0]?.extmetadata?.[k]?.value ?? "").replace(/<[^>]+>/g, "").replace(/\s+/g, " ").trim();
d = d.replace(/^(.+), (CC [^,:\n]+): Wikimedia Commons$/gm, (linha, autor: string, lic: string) => {
  const dele = paginas.filter((x) => meta(x, "Artist") === autor && meta(x, "LicenseShortName") === lic && !new RegExp(`curid=${x.pageid}\\b`).test(d));
  if (!dele.length) console.log(`LNK sem link: ${linha}`);
  for (const x of dele) console.log(`LNK novo link: ${x.title} (${autor})${usados.some((u) => u.normalize("NFC") === x.title.normalize("NFC")) ? "" : " fora da lista do vídeo"}`);
  return dele.length ? `${autor}, ${lic}: ${dele.map(curto).join(" ")}` : linha;
});
// Fontes que saíram para caber: voltam, na ordem do roteiro, enquanto houver espaço.
for (const f of ((v.roteiro as { fontes?: { titulo: string; url: string }[] } | null)?.fontes ?? [])) {
  const bloco = d.match(/Fontes:\n(?:- .*\n)+/)?.[0];
  if (!bloco || d.includes(f.url)) continue;
  const maior = d.replace(bloco, () => `${bloco}- ${f.titulo}: ${f.url}\n`);
  if (Buffer.byteLength(maior) <= LIMITE) d = maior;
}
if (Buffer.byteLength(d) > LIMITE) throw new Error(`não cabe: ${Buffer.byteLength(d)} bytes`);
console.log(`LNK ${Buffer.byteLength(m.descricao)} -> ${Buffer.byteLength(d)} bytes, status ${v.status}`);
for (const l of d.split("\n")) console.log(`LNK | ${l}`);
if (modo === "aplicar") {
  // atualizado_em igual: se o vídeo mudou no meio (aprovação, montagem), não grava por cima.
  const { data, error } = await db.from("videos").update({ metadados: { ...m, descricao: d } }).eq("id", v.id).eq("status", v.status).eq("atualizado_em", v.atualizado_em).select("id, status");
  if (error) throw new Error(error.message);
  console.log(data?.length ? `LNK gravado, status ${data[0].status}` : "LNK NÃO gravado: o vídeo mudou no meio, rode de novo");
}
