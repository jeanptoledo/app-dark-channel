import type { Fonte } from "./tipos";

export type Material = { fontes: Fonte[]; texto: string };

const UA = { "user-agent": "DarkStudio/0.1 (gerador de roteiros documentais; uso de baixo volume)" };

async function api(params: Record<string, string>, idioma: string) {
  const url = new URL(`https://${idioma}.wikipedia.org/w/api.php`);
  for (const [k, v] of Object.entries({ format: "json", formatversion: "2", ...params })) url.searchParams.set(k, v);
  const r = await fetch(url, { headers: UA });
  if (!r.ok) throw new Error(`Wikipedia ${r.status}`);
  return r.json();
}

/**
 * Pesquisa os termos na Wikipedia e junta os textos dos artigos. O roteiro só pode citar fontes daqui,
 * e a checagem de fatos compara o roteiro com este material.
 */
export async function pesquisarWikipedia(termos: string[], idioma = "pt", maxArtigos = 4, maxCaracteres = 9000): Promise<Material> {
  const titulos = new Set<string>();
  for (const termo of termos) {
    const r = await api({ action: "query", list: "search", srsearch: termo, srlimit: "2" }, idioma).catch(() => null);
    for (const item of r?.query?.search ?? []) titulos.add(item.title);
    if (titulos.size >= maxArtigos) break;
  }
  const fontes: Fonte[] = [];
  const partes: string[] = [];
  for (const titulo of [...titulos].slice(0, maxArtigos)) {
    const r = await api({ action: "query", prop: "extracts", explaintext: "1", titles: titulo, redirects: "1" }, idioma).catch(() => null);
    const pagina = r?.query?.pages?.[0];
    if (!pagina?.extract) continue;
    const url = `https://${idioma}.wikipedia.org/wiki/${encodeURIComponent(pagina.title.replaceAll(" ", "_"))}`;
    fontes.push({ titulo: `Wikipedia: ${pagina.title}`, url });
    partes.push(`### ${pagina.title}\nFonte: ${url}\n\n${String(pagina.extract).slice(0, maxCaracteres)}`);
  }
  return { fontes, texto: partes.join("\n\n") };
}

/**
 * Pesquisa para o roteiro: Wikipedia no idioma do canal (mais texto por artigo) e, quando não é inglês,
 * também a Wikipedia em inglês, que costuma ter artigos mais completos sobre história do Brasil colonial.
 */
export async function pesquisarAmpla(termos: string[], idioma = "pt"): Promise<Material> {
  const principal = await pesquisarWikipedia(termos, idioma, 4, 16000);
  if (idioma === "en") return principal;
  const extra = await pesquisarWikipedia(termos, "en", 2, 12000).catch(() => ({ fontes: [], texto: "" }));
  const novas = extra.fontes.filter((f) => !principal.fontes.some((p) => p.url === f.url));
  if (!novas.length) return principal;
  return { fontes: [...principal.fontes, ...novas], texto: `${principal.texto}\n\n(Fontes em inglês: use os fatos, narre em português.)\n\n${extra.texto}` };
}

/** Quanto material uma pauta tem: artigos achados e caracteres de texto (para o comitê de pautas). */
export async function medirMaterial(termos: string[], idioma = "pt") {
  const m = await pesquisarAmpla(termos, idioma).catch(() => ({ fontes: [], texto: "" }));
  return { artigos: m.fontes.map((f) => f.titulo.replace(/^Wikipedia: /, "")), caracteres: m.texto.length };
}
