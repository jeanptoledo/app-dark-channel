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
