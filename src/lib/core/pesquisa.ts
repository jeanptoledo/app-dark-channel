import type { Fonte } from "./tipos";

/** `blocos` (opcional): o mesmo `texto` em partes, na ordem em que chegaram, para o cache reaproveitar as antigas. */
export type Material = { fontes: Fonte[]; texto: string; blocos?: string[] };

// A Wikimedia exige user-agent com contato (sem isso pode responder 403); o link do repositório serve de contato.
const UA = { "user-agent": "DarkStudioBot/1.0 (https://github.com/jeanptoledo/app-dark-channel) node-fetch", "api-user-agent": "DarkStudioBot/1.0" };
const dormir = (ms: number) => new Promise((ok) => setTimeout(ok, ms));
let ultimaChamada = 0;
/** Falhas de acesso à Wikipedia desde o início do processo (para distinguir "sem material" de "não consegui medir"). */
export const falhasWikipedia = { total: 0, ultima: "" };

async function api(params: Record<string, string>, idioma: string) {
  const url = new URL(`https://${idioma}.wikipedia.org/w/api.php`);
  for (const [k, v] of Object.entries({ format: "json", formatversion: "2", maxlag: "5", ...params })) url.searchParams.set(k, v);
  let erro = "";
  for (let n = 0; n < 4; n++) {
    // Espaça as chamadas: rajadas levam HTTP 429 e o material sai vazio.
    const espera = ultimaChamada + 300 - Date.now();
    if (espera > 0) await dormir(espera);
    ultimaChamada = Date.now();
    const r = await fetch(url, { headers: UA, signal: AbortSignal.timeout(30_000) }).catch((e) => e as Error);
    if (r instanceof Error) erro = `sem conexão (${r.message})`;
    else if (r.status === 429 || r.status >= 500) {
      erro = `HTTP ${r.status}`;
      const pedido = Number(r.headers.get("retry-after"));
      await dormir(Math.min(Number.isFinite(pedido) && pedido > 0 ? pedido * 1000 : 2000 * 2 ** n, 15_000));
      continue;
    } else if (!r.ok) erro = `HTTP ${r.status}`;
    else {
      const j = await r.json();
      if (j?.error?.code === "maxlag") { erro = "maxlag"; await dormir(3000); continue; }
      return j;
    }
    if (!/sem conexão/.test(erro)) break;
    await dormir(2000);
  }
  falhasWikipedia.total++;
  falhasWikipedia.ultima = erro;
  throw new Error(`Wikipedia: ${erro}`);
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
  const antes = falhasWikipedia.total;
  const m = await pesquisarAmpla(termos, idioma).catch(() => ({ fontes: [], texto: "" }));
  // Se não achou nada porque a Wikipedia recusou o acesso, a medição não vale (o comitê não deve descartar por isso).
  if (!m.texto && falhasWikipedia.total > antes) throw new Error(`não consegui medir: ${falhasWikipedia.ultima}`);
  return { artigos: m.fontes.map((f) => f.titulo.replace(/^Wikipedia: /, "")), caracteres: m.texto.length };
}
