/**
 * Aplica as configurações do canal no YouTube (com OK do dono): descrição, palavras-chave, país, idioma,
 * trailer, marca d'água e playlists por tema. Uso: npx tsx scripts/aplicar-canal.ts tudo|texto
 */
import fs from "node:fs";
import { supabaseServico } from "../src/lib/core/banco";
import { accessToken } from "../src/lib/integracoes/youtube";

const modo = process.argv[2] ?? "texto";
const DESCRICAO = `Os mistérios que o Brasil esqueceu.

No Brasil Enigmático você conhece as histórias que ficaram fora dos livros: expedições que desapareceram na mata, cidades abandonadas, tesouros perdidos, lendas com origem real e casos históricos que até hoje não têm resposta.

Cada vídeo é contado como uma boa história, com fotos e documentos reais de época, mapas e ilustrações, e com as fontes listadas na descrição para você conferir.

Novos mistérios toda semana. Inscreva-se e ative o sininho para não perder a próxima história.

Temas: mistérios do Brasil, história do Brasil, lendas brasileiras, enigmas históricos, desaparecimentos, cidades perdidas, Brasil Colônia, Brasil Império, curiosidades históricas.`;
const PALAVRAS = ["mistérios do brasil", "história do brasil", "brasil enigmático", "enigmas históricos", "lendas brasileiras", "mistérios não resolvidos", "cidades perdidas", "desaparecimentos misteriosos", "história que não está nos livros", "curiosidades históricas", "brasil colônia", "brasil império", "tesouros perdidos", "documentário"];
export const PLAYLISTS = [
  { titulo: "Mistérios do Brasil Colônia", descricao: "Histórias e enigmas do Brasil entre 1500 e 1822: bandeirantes, ouro, missões e vilas esquecidas." },
  { titulo: "Mistérios do Brasil Império", descricao: "Casos curiosos e enigmas do Brasil imperial, de 1822 a 1889." },
  { titulo: "Mistérios da República", descricao: "Casos e enigmas do Brasil depois de 1889: eleições, revoltas e histórias que a República deixou para trás." },
  { titulo: "Expedições e desaparecimentos", descricao: "Expedições que sumiram na mata, viajantes que nunca voltaram e buscas sem resposta." },
  { titulo: "Lendas com origem real", descricao: "Lendas brasileiras e a história verdadeira por trás delas." },
  { titulo: "Tesouros e cidades perdidas", descricao: "Tesouros escondidos, cidades abandonadas e lugares que o tempo apagou." },
  { titulo: "Origens de ditados e mitos", descricao: "De onde vêm os ditados, expressões e crenças populares do Brasil, e o que os documentos dizem sobre a versão que todo mundo conta." },
  { titulo: "Impérios e fortunas que ruíram", descricao: "Empresas, negócios e fortunas do Brasil que chegaram ao topo e desapareceram, do Barão de Mauá às grandes marcas do século XX." },
];

const db = supabaseServico();
const { data: canais } = await db.from("canais").select("id, nome");
for (const c of canais ?? []) {
  const { data: s } = await db.from("canais_segredos").select("youtube_refresh_token").eq("canal_id", c.id).maybeSingle();
  if (!s?.youtube_refresh_token) continue;
  const acesso = await accessToken(s.youtube_refresh_token);
  const api = async (u: string, init: RequestInit = {}) => {
    const r = await fetch(`https://www.googleapis.com/youtube/v3/${u}`, { ...init, headers: { authorization: `Bearer ${acesso}`, "content-type": "application/json", ...(init.headers ?? {}) } });
    const t = await r.text();
    if (!r.ok) throw new Error(`${u.split("?")[0]} ${r.status}: ${t.slice(0, 300)}`);
    return t ? JSON.parse(t) : {};
  };
  const ch = (await api("channels?part=brandingSettings,contentDetails&mine=true")).items[0];
  if (modo !== "playlists") {
  const branding = ch.brandingSettings ?? {};
  const canal = { ...(branding.channel ?? {}), description: DESCRICAO, keywords: PALAVRAS.map((k) => (k.includes(" ") ? `"${k}"` : k)).join(" "), country: "BR", defaultLanguage: "pt" };
  if (modo === "tudo") {
    const up = ch.contentDetails.relatedPlaylists.uploads;
    const itens = (await api(`playlistItems?part=snippet,status&playlistId=${up}&maxResults=50`)).items ?? [];
    const publico = itens.find((v: any) => v.status.privacyStatus === "public"); // eslint-disable-line @typescript-eslint/no-explicit-any
    if (publico) canal.unsubscribedTrailer = publico.snippet.resourceId.videoId;
  }
  await api("channels?part=brandingSettings", { method: "PUT", body: JSON.stringify({ id: ch.id, brandingSettings: { ...branding, channel: canal } }) });
  console.log(`${c.nome}: descrição, palavras-chave, país e idioma aplicados${canal.unsubscribedTrailer ? ", trailer definido" : ""}.`);
  if (modo !== "tudo") continue;

  // Marca d'água: o vídeo inteiro, canto superior direito (vira botão de inscrição).
  const png = "marca/brasil-enigmatico/marca-dagua-150x150.png";
  if (fs.existsSync(png)) {
    const limite = "fronteira" + Date.now();
    const meta = JSON.stringify({ timing: { type: "offsetFromStart", offsetMs: "0" }, position: { type: "corner", cornerPosition: "topRight" } });
    const corpo = Buffer.concat([
      Buffer.from(`--${limite}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${meta}\r\n--${limite}\r\nContent-Type: image/png\r\n\r\n`),
      fs.readFileSync(png),
      Buffer.from(`\r\n--${limite}--`),
    ]);
    const r = await fetch(`https://www.googleapis.com/upload/youtube/v3/watermarks/set?channelId=${ch.id}&uploadType=multipart`, { method: "POST", headers: { authorization: `Bearer ${acesso}`, "content-type": `multipart/related; boundary=${limite}` }, body: corpo });
    console.log(`marca d'água: ${r.ok ? "aplicada" : `falhou ${r.status} ${(await r.text()).slice(0, 200)}`}`);
  }

  }

  const existentes = ((await api("playlists?part=snippet&mine=true&maxResults=50")).items ?? []).map((p: any) => p.snippet.title); // eslint-disable-line @typescript-eslint/no-explicit-any
  for (const p of PLAYLISTS) {
    if (existentes.includes(p.titulo)) continue;
    await api("playlists?part=snippet,status", { method: "POST", body: JSON.stringify({ snippet: { title: p.titulo, description: p.descricao, defaultLanguage: "pt" }, status: { privacyStatus: "public" } }) });
    console.log(`playlist criada: ${p.titulo}`);
  }
}
