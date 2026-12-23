import fs from "node:fs/promises";
import { executar } from "../core/processo";

/**
 * Pesquisa de imagens do TEMA inteiro (não cena a cena), como faria um pesquisador:
 * 1) as imagens dos artigos da Wikipédia usados no roteiro (pt e en);
 * 2) as categorias do Commons dessas imagens (onde costumam estar as fotos de campo, mapas e documentos);
 * 3) buscas no Commons com os nomes do assunto.
 * Só ficam licenças que permitem monetizar (domínio público, CC0, CC BY, CC BY-SA), com autor e página para o crédito.
 */
export type ItemAcervo = {
  arquivo: string;
  descricao: string;
  categorias: string;
  data: string;
  licenca: string;
  autor: string;
  pagina: string;
  url: string;
  largura: number;
};

const UA = { "user-agent": "DarkStudioBot/1.0 (https://github.com/jeanptoledo/app-dark-channel) node-fetch", "api-user-agent": "DarkStudioBot/1.0" };
const limpar = (s = "") => s.replace(/<[^>]+>/g, "").replace(/\s+/g, " ").trim();
const dormir = (ms: number) => new Promise((ok) => setTimeout(ok, ms));
const livre = (l: string) => /public domain|^pd|cc0|no restrictions/i.test(l);
const comCredito = (l: string) => /^cc[ -]by(-sa)?\b/i.test(l) && !/-nc|-nd|\bnc\b|\bnd\b/i.test(l);
// Categorias de manutenção do Commons, que não dizem nada do assunto.
const CATEGORIA_INUTIL = /cc-by|cc-zero|pd-|public domain|license|files? (from|by|with|uploaded)|uploaded|self-published|taken with|media (needing|missing)|pages? with|images? (from|with|by)|quality|featured|valued|unidentified|translat|wikidata|location|coordinates|ogg|svg|jpe?g|gfdl|flickr|panoramio|robot|bot |checked|reviewed|all media/i;

let ultima = 0;
async function api(base: string, params: Record<string, string>): Promise<unknown> {
  const u = new URL(base);
  u.search = new URLSearchParams({ format: "json", maxlag: "5", ...params }).toString();
  for (let n = 0; n < 4; n++) {
    const espera = ultima + 1200 - Date.now();
    if (espera > 0) await dormir(espera);
    ultima = Date.now();
    const r = await fetch(u, { headers: UA, signal: AbortSignal.timeout(30_000) }).catch(() => null);
    if (!r || r.status === 429 || r.status >= 500) {
      await dormir(4000 * (n + 1));
      continue;
    }
    if (!r.ok) return null;
    const j = (await r.json()) as { error?: { code?: string } };
    if (j.error && /maxlag|busy|ratelimit/i.test(j.error.code ?? "")) {
      await dormir(4000 * (n + 1));
      continue;
    }
    return j;
  }
  return null;
}

const COMMONS = "https://commons.wikimedia.org/w/api.php";

/** Arquivos (File:...) usados num artigo da Wikipédia. */
async function imagensDoArtigo(url: string): Promise<string[]> {
  const m = url.match(/https?:\/\/([a-z]+)\.(?:m\.)?wikipedia\.org\/wiki\/([^#?]+)/);
  if (!m) return [];
  const j = (await api(`https://${m[1]}.wikipedia.org/w/api.php`, { action: "query", prop: "images", titles: decodeURIComponent(m[2]).replace(/_/g, " "), imlimit: "60" })) as {
    query?: { pages?: Record<string, { images?: { title: string }[] }> };
  } | null;
  // No artigo o prefixo vem traduzido (Ficheiro:, Arquivo:, File:): o Commons aceita "File:".
  return Object.values(j?.query?.pages ?? {})
    .flatMap((p) => p.images ?? [])
    .map((x) => `File:${x.title.replace(/^[^:]+:/, "")}`)
    .filter((t) => /\.(jpe?g|png|tiff?|webp)$/i.test(t));
}

async function buscarNoCommons(termos: string): Promise<string[]> {
  const j = (await api(COMMONS, { action: "query", list: "search", srnamespace: "6", srlimit: "25", srsearch: `${termos} filetype:bitmap` })) as {
    query?: { search?: { title: string }[] };
  } | null;
  return (j?.query?.search ?? []).map((x) => x.title);
}

async function categoriasDe(arquivos: string[]): Promise<string[]> {
  const contagem = new Map<string, number>();
  for (let k = 0; k < arquivos.length; k += 50) {
    const j = (await api(COMMONS, { action: "query", prop: "categories", clshow: "!hidden", cllimit: "max", titles: arquivos.slice(k, k + 50).join("|") })) as {
      query?: { pages?: Record<string, { categories?: { title: string }[] }> };
    } | null;
    for (const p of Object.values(j?.query?.pages ?? {}))
      for (const c of p.categories ?? []) if (!CATEGORIA_INUTIL.test(c.title)) contagem.set(c.title, (contagem.get(c.title) ?? 0) + 1);
  }
  return [...contagem.entries()].sort((a, b) => b[1] - a[1]).map(([c]) => c);
}

async function arquivosDaCategoria(cat: string): Promise<string[]> {
  const j = (await api(COMMONS, { action: "query", list: "categorymembers", cmtitle: cat, cmtype: "file", cmlimit: "40" })) as {
    query?: { categorymembers?: { title: string }[] };
  } | null;
  return (j?.query?.categorymembers ?? []).map((x) => x.title).filter((t) => /\.(jpe?g|png|tiff?|webp)$/i.test(t));
}

async function detalhes(arquivos: string[]): Promise<ItemAcervo[]> {
  const itens: ItemAcervo[] = [];
  for (let k = 0; k < arquivos.length; k += 50) {
    const j = (await api(COMMONS, {
      action: "query", prop: "imageinfo", iiprop: "url|size|extmetadata", iiurlwidth: "1920", titles: arquivos.slice(k, k + 50).join("|"),
    })) as { query?: { pages?: Record<string, { title: string; imageinfo?: { thumburl?: string; url: string; width: number; extmetadata?: Record<string, { value: string }> }[] }> } } | null;
    for (const p of Object.values(j?.query?.pages ?? {})) {
      const info = p.imageinfo?.[0];
      if (!info || info.width < 640) continue;
      const meta = (x: string) => limpar(info.extmetadata?.[x]?.value);
      const licenca = meta("LicenseShortName");
      if (!livre(licenca) && !comCredito(licenca)) continue;
      itens.push({
        arquivo: p.title,
        descricao: meta("ImageDescription").slice(0, 280),
        categorias: meta("Categories").replace(/\|/g, ", ").slice(0, 220),
        data: meta("DateTimeOriginal").slice(0, 40),
        licenca,
        autor: meta("Artist").slice(0, 120) || "autor desconhecido",
        pagina: `https://commons.wikimedia.org/wiki/${encodeURIComponent(p.title.replace(/ /g, "_"))}`,
        url: info.thumburl ?? info.url,
        largura: info.width,
      });
    }
  }
  return itens;
}

async function subcategorias(cat: string): Promise<string[]> {
  const j = (await api(COMMONS, { action: "query", list: "categorymembers", cmtitle: cat, cmtype: "subcat", cmlimit: "15" })) as {
    query?: { categorymembers?: { title: string }[] };
  } | null;
  return (j?.query?.categorymembers ?? []).map((x) => x.title);
}

const VAZIAS = new Set("para pela pelo como entre sobre depois antes onde quando quem porque essa esse isso esta este muito mais menos gigantes grande grandes floresta escondeu historia história the and with from that".split(" "));
/** Palavras que dizem o assunto (nomes próprios e termos do tema), para pôr as categorias certas primeiro. */
export function palavrasDoAssunto(textos: string[]) {
  const norm = (x: string) => x.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
  const conta = new Map<string, number>();
  for (const t of textos) for (const w of new Set(norm(t).split(/[^a-z0-9]+/))) if (w.length >= 4 && !VAZIAS.has(w)) conta.set(w, (conta.get(w) ?? 0) + 1);
  return [...conta.entries()].sort((a, b) => b[1] - a[1]).slice(0, 12).map(([w]) => w);
}

/** Monta o acervo do tema: até ~`limite` imagens com licença boa, das fontes do roteiro, das categorias e das buscas. */
export async function pesquisarAcervoDoTema(urlsFontes: string[], buscas: string[], limite = 300, assunto: string[] = []) {
  const vistos = new Set<string>();
  const ordem: string[] = [];
  const add = (xs: string[]) => { for (const x of xs) if (!vistos.has(x)) { vistos.add(x); ordem.push(x); } };
  const origem = { artigos: 0, categorias: 0, buscas: 0 };
  for (const u of urlsFontes.filter((x) => /wikipedia\.org/.test(x)).slice(0, 8)) {
    const a = await imagensDoArtigo(u);
    origem.artigos += a.length;
    add(a);
  }
  const dosArtigos = [...ordem];
  // Categorias do próprio assunto primeiro (ex.: "Acre geoglyphs" antes de "Geoglyphs in Chile"), com subcategorias.
  const norm = (x: string) => x.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
  const pontos = (c: string) => assunto.filter((w) => norm(c).includes(w.slice(0, 5))).length;
  const todas = dosArtigos.length ? await categoriasDe(dosArtigos.slice(0, 100)) : [];
  const ordenadas = todas.map((c, k) => ({ c, k, p: pontos(c) })).sort((a, b) => b.p - a.p || a.k - b.k);
  const cats: string[] = [];
  for (const { c, p } of ordenadas.slice(0, 12)) {
    cats.push(c);
    if (p > 0 && cats.length < 18) for (const sc of (await subcategorias(c)).slice(0, 6)) if (!cats.includes(sc)) cats.push(sc);
  }
  for (const c of cats.slice(0, 20)) {
    const a = await arquivosDaCategoria(c);
    origem.categorias += a.length;
    add(a);
  }
  for (const b of buscas.slice(0, 10)) {
    const a = await buscarNoCommons(b);
    origem.buscas += a.length;
    add(a);
  }
  const itens = await detalhes(ordem.slice(0, limite * 2));
  return { itens: itens.slice(0, limite), categorias: cats, origem };
}

/** Baixa uma imagem do acervo do tema para `destino` (JPEG), com as marcas de acervo, juiz e crédito. */
export async function baixarItemAcervo(item: ItemAcervo, destino: string) {
  for (let n = 0; n < 3; n++) {
    const r = await fetch(item.url, { headers: UA, signal: AbortSignal.timeout(60_000) }).catch(() => null);
    if (r?.status === 429) { await dormir(5000 * (n + 1)); continue; }
    if (!r?.ok) throw new Error(`download ${r?.status ?? "sem conexão"}`);
    const bruto = `${destino}.orig`;
    await fs.writeFile(bruto, Buffer.from(await r.arrayBuffer()));
    try {
      await executar("ffmpeg", ["-y", "-loglevel", "error", "-i", bruto, "-frames:v", "1", "-q:v", "3", destino]);
    } finally {
      await fs.rm(bruto, { force: true });
    }
    await fs.writeFile(`${destino}.acervo`, item.arquivo);
    await fs.writeFile(`${destino}.juiz`, "aprovada");
    if (livre(item.licenca)) await fs.rm(`${destino}.credito`, { force: true });
    else await fs.writeFile(`${destino}.credito`, `${item.autor}, ${item.licenca}, ${item.pagina}`);
    return;
  }
  throw new Error("download recusado (429)");
}
