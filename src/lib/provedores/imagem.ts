import fs from "node:fs/promises";
import { neuronsFlux2, neuronsFluxSchnell, PRECOS } from "../core/precos";
import { executar } from "../core/processo";
import type { Template } from "../core/template";
import type { Custo } from "../core/tipos";

export interface Imagem {
  /** Gera uma imagem JPEG para `prompt` em `destino`. A montagem recorta e anima depois. */
  gerar(prompt: string, destino: string, opcoes?: OpcoesImagem): Promise<Custo>;
}

/** Imagem candidata do acervo, com o que dá para saber dela sem abrir o arquivo. */
export type Candidata = { titulo: string; descricao: string; categorias: string; data: string };
/** Escolhe a candidata que mostra o assunto da cena (índice) ou -1 se nenhuma serve. */
export type Juiz = (candidatas: Candidata[]) => Promise<number>;
export type OpcoesImagem = { juiz?: Juiz };

/** Tamanho e passos do FLUX.2: 16:9 com lados múltiplos de 16. */
const FLUX2 = { largura: 1536, altura: 864, passos: 25 };

/** Junta a descrição da cena (que pode começar com a direção de arte do vídeo) com o estilo fixo do canal. */
export function promptCompleto(t: Template, cena: string) {
  const negativo = t.visual.negativo ? ` Avoid: ${t.visual.negativo}.` : "";
  return `${cena.trim()}. Style: ${t.visual.estilo.trim()}.${negativo}`;
}

/**
 * Cloudflare Workers AI com FLUX.1 [schnell] (licença Apache 2.0). Os primeiros 10 mil neurons por dia são grátis,
 * o que dá cerca de 170 imagens/dia. https://developers.cloudflare.com/workers-ai/models/flux-1-schnell/
 */
export function imagemCloudflare(t: Template, conta = process.env.CLOUDFLARE_ACCOUNT_ID, token = process.env.CLOUDFLARE_API_TOKEN): Imagem {
  if (!conta || !token) throw new Error("Faltam CLOUDFLARE_ACCOUNT_ID e CLOUDFLARE_API_TOKEN.");
  const passos = 4; // FLUX schnell foi feito para 4 passos; mais passos gastam a cota grátis sem ganho visível
  const flux2 = t.visual.modelo.includes("/flux-2-");
  return {
    async gerar(prompt, destino) {
      const texto = promptCompleto(t, prompt).slice(0, 2000);
      const form = new FormData();
      // FLUX.2: só aceita formulário e já desenha deitado (o schnell só faz quadrado, que a montagem recorta).
      if (flux2) for (const [k, v] of Object.entries({ prompt: texto, width: String(FLUX2.largura), height: String(FLUX2.altura), ...(t.visual.modelo.endsWith("-dev") ? { steps: String(FLUX2.passos) } : {}) })) form.append(k, v);
      const r = await fetch(`https://api.cloudflare.com/client/v4/accounts/${conta}/ai/run/${t.visual.modelo}`, {
        method: "POST",
        headers: { authorization: `Bearer ${token}`, ...(flux2 ? {} : { "content-type": "application/json" }) },
        body: flux2 ? form : JSON.stringify({ prompt: texto, steps: passos }),
      });
      const corpo = (await r.json().catch(() => null)) as { success?: boolean; result?: { image?: string }; errors?: unknown } | null;
      if (!r.ok || !corpo?.result?.image) throw new Error(`Cloudflare ${r.status}: ${JSON.stringify(corpo?.errors ?? corpo).slice(0, 300)}`);
      await fs.writeFile(destino, Buffer.from(corpo.result.image, "base64"));
      if (flux2) await fs.writeFile(`${destino}.recriacao`, t.visual.modelo);
      // Custo só acima da franquia diária grátis; aqui registramos o valor cheio para saber quanto custaria.
      const neurons = flux2 ? neuronsFlux2(t.visual.modelo, FLUX2.largura, FLUX2.altura, FLUX2.passos) : neuronsFluxSchnell(1024, 1024, passos);
      const usd = (neurons / 1000) * PRECOS.cloudflare.porMilNeurons;
      return { provedor: "cloudflare", item: t.visual.modelo, usd, quantidade: neurons, unidade: "neurons" };
    },
  };
}

/** Imagem de teste: um degradê aleatório, para testar a montagem sem gastar. */
export function imagemTeste(): Imagem {
  let semente = 1;
  return {
    async gerar(_prompt, destino) {
      await executar("ffmpeg", ["-y", "-loglevel", "error", "-f", "lavfi", "-i", `gradients=s=1024x1024:seed=${semente++}:n=3`, "-frames:v", "1", "-q:v", "3", destino]);
      return { provedor: "teste", item: "imagem", usd: 0 };
    },
  };
}

const PARADAS = new Set(
  "a an the of in on at to with and or for from by into over under near during its their his her as is are was were be cinematic documentary still photo photograph image style lighting light moody dramatic detailed highly scene view shot close up wide angle background foreground soft warm cold dark old very".split(" "),
);

/** Palavras-chave de busca a partir da descrição visual (em inglês) da cena. */
export function palavrasDeBusca(descricao: string) {
  return descricao
    .toLowerCase()
    .replace(/[^a-z0-9\s-]/g, " ")
    .split(/\s+/)
    .filter((p) => p.length > 2 && !PARADAS.has(p));
}

type InfoCommons = { title: string; imageinfo?: { thumburl?: string; url: string; width: number; extmetadata?: Record<string, { value: string }> }[] };
const UA = { "user-agent": "DarkStudioBot/1.0 (https://github.com/jeanptoledo/app-dark-channel) node-fetch", "api-user-agent": "DarkStudioBot/1.0" };
const limparHtml = (s = "") => s.replace(/<[^>]+>/g, "").replace(/\s+/g, " ").trim();

/**
 * Reserva grátis: fotos e gravuras do Wikimedia Commons. Primeiro só domínio público/CC0 (sem atribuição);
 * se não achar, aceita CC BY/BY-SA e grava o crédito em `destino.credito` para ir na descrição do vídeo.
 */
export function imagemWikimedia(modo: "descricao" | "termos" = "descricao"): Imagem {
  const usadas = new Set<string>();
  let ultimoStatus = "";
  // Uma busca por vez (o Commons recusa rajadas) e novas tentativas quando a busca está ocupada.
  let fila: Promise<unknown> = Promise.resolve();
  function buscar(termos: string) {
    const r = fila.then(() => buscarAgora(termos));
    fila = r.catch(() => undefined);
    return r;
  }
  // Proteção contra o limite do Commons (HTTP 429): intervalo mínimo entre buscas e, se o limite insistir,
  // pausa o acervo por alguns minutos (a IA desenha essas cenas) em vez de perder ~45 s por cena esperando.
  let ultimaBusca = 0;
  let limitadasSeguidas = 0;
  let pausaAte = 0;
  const dormir = (ms: number) => new Promise((ok) => setTimeout(ok, ms));
  async function buscarAgora(termos: string) {
    if (Date.now() < pausaAte) { ultimoStatus = "Commons em pausa (limite de acessos)"; return []; }
    const u = new URL("https://commons.wikimedia.org/w/api.php");
    u.search = new URLSearchParams({
      action: "query", format: "json", generator: "search", gsrnamespace: "6", gsrlimit: "12",
      gsrsearch: `${termos} filetype:bitmap`,
      prop: "imageinfo", iiprop: "url|size|extmetadata", iiurlwidth: "1920", maxlag: "5",
    }).toString();
    for (let n = 0; n < 3; n++) {
      const intervalo = ultimaBusca + 1200 - Date.now();
      if (intervalo > 0) await dormir(intervalo);
      ultimaBusca = Date.now();
      const r = await fetch(u, { headers: UA, signal: AbortSignal.timeout(30_000) }).catch(() => null);
      if (!r) { ultimoStatus = "sem conexão"; await dormir(2000); continue; }
      if (r.status === 429 || r.status >= 500) {
        ultimoStatus = `HTTP ${r.status}`;
        const pedido = Number(r.headers.get("retry-after"));
        await dormir(Math.min(Number.isFinite(pedido) && pedido > 0 ? pedido * 1000 : 3000 * (n + 1), 10_000));
        continue;
      }
      if (!r.ok) { ultimoStatus = `HTTP ${r.status}`; return []; }
      const j = (await r.json()) as { query?: { pages?: Record<string, InfoCommons & { index?: number }> }; error?: { code?: string; info?: string } };
      if (j.error) {
        ultimoStatus = `erro ${j.error.code}`;
        if (/busy|maxlag|ratelimit|toomany/i.test(j.error.code ?? "")) { await dormir(3000 * (n + 1)); continue; }
        return [];
      }
      ultimoStatus = "ok";
      limitadasSeguidas = 0;
      return Object.values(j.query?.pages ?? {}).sort((a, b) => (a.index ?? 0) - (b.index ?? 0));
    }
    if (/429|5\d\d|busy|maxlag|ratelimit|toomany/i.test(ultimoStatus) && ++limitadasSeguidas >= 2) {
      pausaAte = Date.now() + 3 * 60_000;
      limitadasSeguidas = 0;
      console.warn(`Commons limitando acessos (${ultimoStatus}): acervo em pausa por 3 min`);
    }
    return [];
  }
  const licenca = (p: InfoCommons) => p.imageinfo?.[0]?.extmetadata?.LicenseShortName?.value ?? "";
  const livre = (l: string) => /public domain|^pd|cc0|no restrictions/i.test(l);
  const comCredito = (l: string) => /^cc[ -]by(-sa)?\b/i.test(l) && !/-nc|-nd|\bnc\b|\bnd\b/i.test(l);

  return {
    async gerar(prompt, destino, opcoes) {
      // "termos": busca exata da história (nomes próprios, pode ter acento); "descricao": palavras-chave da descrição visual.
      let diagnostico = "";
      const palavras = modo === "termos" ? prompt.trim().split(/\s+/).filter(Boolean) : palavrasDeBusca(prompt);
      const tentativas =
        modo === "termos"
          ? [palavras, palavras.length > 3 ? palavras.slice(0, 3) : []]
          : [palavras.slice(0, 5), palavras.slice(0, 3), palavras.slice(0, 2), [palavras[0] ?? "history", "history"]];
      for (const ts of tentativas) {
        if (!ts.length) continue;
        const brutos = await buscar(ts.join(" "));
        const achados = brutos.filter((p) => p.imageinfo?.[0] && p.imageinfo[0].width >= 640 && !usadas.has(p.title));
        diagnostico = `${ultimoStatus}, ${brutos.length} resultados, licenças: ${[...new Set(brutos.map(licenca))].slice(0, 5).join(" | ") || "-"}`;
        const permitidos = [...achados.filter((p) => livre(licenca(p))), ...achados.filter((p) => comCredito(licenca(p)))].slice(0, 8);
        let escolhido = permitidos[0];
        if (opcoes?.juiz && permitidos.length) {
          // Confere se a imagem é mesmo do assunto (evita pássaros e flores numa história sobre ouro).
          const meta = (p: InfoCommons, k: string) => limparHtml(p.imageinfo?.[0]?.extmetadata?.[k]?.value).slice(0, 300);
          const k = await opcoes.juiz(
            permitidos.map((p) => ({
              titulo: p.title.replace(/^File:/, ""),
              descricao: meta(p, "ImageDescription"),
              categorias: meta(p, "Categories").replace(/\|/g, ", "),
              data: meta(p, "DateTimeOriginal"),
            })),
          );
          escolhido = permitidos[k];
          if (!escolhido) diagnostico += ", nenhuma relevante";
        }
        if (!escolhido) continue;
        const info = escolhido.imageinfo![0];
        const r = await fetch(info.thumburl ?? info.url, { headers: UA });
        if (!r.ok) continue;
        usadas.add(escolhido.title);
        const dados = Buffer.from(await r.arrayBuffer());
        if ((r.headers.get("content-type") ?? "").includes("jpeg")) await fs.writeFile(destino, dados);
        else {
          // PNG/TIFF/GIF: converte para JPEG.
          const bruto = `${destino}.orig`;
          await fs.writeFile(bruto, dados);
          await executar("ffmpeg", ["-y", "-loglevel", "error", "-i", bruto, "-frames:v", "1", "-q:v", "3", destino]);
          await fs.rm(bruto, { force: true });
        }
        await fs.writeFile(`${destino}.acervo`, escolhido.title);
        if (opcoes?.juiz) await fs.writeFile(`${destino}.juiz`, "aprovada");
        const l = licenca(escolhido);
        if (!livre(l)) {
          const autor = limparHtml(info.extmetadata?.Artist?.value) || "autor desconhecido";
          const pagina = `https://commons.wikimedia.org/wiki/${encodeURIComponent(escolhido.title.replace(/ /g, "_"))}`;
          await fs.writeFile(`${destino}.credito`, `${autor}, ${l}, ${pagina}`);
        }
        return { provedor: "wikimedia", item: "commons", usd: 0, quantidade: 1, unidade: "imagens" };
      }
      throw new Error(`Wikimedia: nenhuma imagem livre para "${palavras.slice(0, 5).join(" ")}" (${diagnostico})`);
    },
  };
}

/**
 * Segundo acervo: Openverse (catálogo aberto do WordPress/Creative Commons, junta Flickr, museus, agências e o
 * próprio Commons). Só licenças que permitem uso comercial (CC0, domínio público, CC BY, CC BY-SA); o crédito vai
 * em `destino.credito` para a descrição do vídeo. Sem cadastro, a API tem limite por dia: se recusar, pausa.
 */
export function imagemOpenverse(): Imagem {
  const usadas = new Set<string>();
  let pausado = false;
  let ultima = 0;
  const dormir = (ms: number) => new Promise((ok) => setTimeout(ok, ms));
  type Resultado = { id: string; title?: string; url: string; thumbnail?: string; creator?: string; license: string; license_version?: string; foreign_landing_url?: string; width?: number; height?: number; tags?: { name: string }[]; source?: string; provider?: string };
  async function buscar(termos: string): Promise<Resultado[]> {
    if (pausado) return [];
    const u = new URL("https://api.openverse.org/v1/images/");
    u.search = new URLSearchParams({ q: termos, license_type: "commercial", page_size: "12", mature: "false" }).toString();
    const espera = ultima + 3500 - Date.now();
    if (espera > 0) await dormir(espera);
    ultima = Date.now();
    const r = await fetch(u, { headers: UA, signal: AbortSignal.timeout(30_000) }).catch(() => null);
    if (!r) return [];
    if (r.status === 429 || r.status === 401) {
      pausado = true;
      console.warn(`Openverse recusou (HTTP ${r.status}): segundo acervo em pausa nesta rodada`);
      return [];
    }
    if (!r.ok) return [];
    const j = (await r.json()) as { results?: Resultado[] };
    return j.results ?? [];
  }
  const permitida = (l: string) => ["cc0", "pdm", "by", "by-sa"].includes(l.toLowerCase());
  return {
    async gerar(prompt, destino, opcoes) {
      const palavras = prompt.trim().split(/\s+/).filter(Boolean);
      for (const ts of [palavras, palavras.length > 3 ? palavras.slice(0, 3) : []]) {
        if (!ts.length) continue;
        const achados = (await buscar(ts.join(" "))).filter((x) => permitida(x.license) && (x.width ?? 0) >= 800 && !usadas.has(x.id)).slice(0, 8);
        if (!achados.length) continue;
        let escolhido: Resultado | undefined = achados[0];
        if (opcoes?.juiz) {
          const k = await opcoes.juiz(achados.map((x) => ({ titulo: x.title ?? "", descricao: (x.tags ?? []).map((t) => t.name).slice(0, 15).join(", "), categorias: `${x.source ?? x.provider ?? ""}`, data: "" })));
          escolhido = achados[k];
        }
        if (!escolhido) continue;
        let r = await fetch(escolhido.url, { headers: UA, signal: AbortSignal.timeout(60_000) }).catch(() => null);
        if (!r?.ok && escolhido.thumbnail) r = await fetch(escolhido.thumbnail, { headers: UA, signal: AbortSignal.timeout(60_000) }).catch(() => null);
        if (!r?.ok) continue;
        usadas.add(escolhido.id);
        const bruto = `${destino}.orig`;
        await fs.writeFile(bruto, Buffer.from(await r.arrayBuffer()));
        try {
          await executar("ffmpeg", ["-y", "-loglevel", "error", "-i", bruto, "-frames:v", "1", "-vf", "scale='min(2560,iw)':-2", "-q:v", "3", destino]);
        } finally {
          await fs.rm(bruto, { force: true });
        }
        await fs.writeFile(`${destino}.acervo`, `openverse:${escolhido.source ?? ""}:${escolhido.id}`);
        if (opcoes?.juiz) await fs.writeFile(`${destino}.juiz`, "aprovada");
        const l = escolhido.license.toLowerCase();
        if (l !== "cc0" && l !== "pdm") {
          const nome = `CC ${l.toUpperCase()}${escolhido.license_version ? ` ${escolhido.license_version}` : ""}`;
          await fs.writeFile(`${destino}.credito`, `${escolhido.creator || "autor desconhecido"}, ${nome}, ${escolhido.foreign_landing_url ?? escolhido.url}`);
        } else await fs.rm(`${destino}.credito`, { force: true });
        return { provedor: "openverse", item: escolhido.source ?? "openverse", usd: 0, quantidade: 1, unidade: "imagens" };
      }
      throw new Error(`Openverse: nada utilizável para "${palavras.join(" ")}"`);
    },
  };
}

/** Versão do conjunto de acervos: cenas que ficaram com IA numa versão anterior tentam de novo os acervos novos. */
export const ACERVOS_VERSAO = "commons+openverse";

/** Vários acervos em ordem: o primeiro que achar imagem relevante e com licença boa vence. */
export function imagemAcervos(lista: Imagem[]): Imagem {
  return {
    async gerar(prompt, destino, opcoes) {
      const erros: string[] = [];
      for (const a of lista) {
        try {
          return await a.gerar(prompt, destino, opcoes);
        } catch (e) {
          erros.push(e instanceof Error ? e.message.slice(0, 120) : String(e));
        }
      }
      throw new Error(erros.join(" | "));
    },
  };
}

/** Tenta o provedor principal; se a cota acabar (ou ele falhar), usa a reserva. Depois da 1ª falha de cota, vai direto à reserva. */
export function imagemComReserva(principal: Imagem, reserva: Imagem, aoTrocar: (motivo: string) => void = () => {}): Imagem {
  let semCota = false;
  return {
    async gerar(prompt, destino, opcoes) {
      for (let n = 0; !semCota && n < 4; n++) {
        try {
          return await principal.gerar(prompt, destino, opcoes);
        } catch (e) {
          const msg = e instanceof Error ? e.message : String(e);
          if (/daily free allocation|neurons/i.test(msg)) {
            semCota = true; // cota do dia acabou de verdade
            aoTrocar(msg);
          } else if (/429|rate limit|too many/i.test(msg) && n < 3) {
            await new Promise((ok) => setTimeout(ok, 5000 * 2 ** n)); // limite por minuto: espera e tenta de novo
          } else {
            console.warn("imagem principal falhou, usando reserva:", msg.slice(0, 200));
            break;
          }
        }
      }
      // A reserva (acervo) também passa pelo juiz de relevância, quando houver.
      return reserva.gerar(prompt, destino, opcoes);
    },
  };
}
