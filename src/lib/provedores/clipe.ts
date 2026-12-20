import fs from "node:fs/promises";
import type { Template } from "../core/template";
import type { Custo } from "../core/tipos";

/**
 * Clipes animados (imagem → vídeo) pela API do Higgsfield. Docs: https://docs.higgsfield.ai
 * Chave: HIGGSFIELD_API_KEY (id da chave) e HIGGSFIELD_API_SECRET (segredo), ou HIGGSFIELD_API_KEY no formato "id:segredo".
 */
export interface Animador {
  animar(imagem: string, prompt: string, destino: string): Promise<Custo>;
}

const BASE = "https://api.higgsfield.ai";

/** Formas de autenticação aceitas pelo Higgsfield; a primeira que funcionar fica valendo. */
export function formasDeAutenticacao(): Record<string, string>[] {
  const k = process.env.HIGGSFIELD_API_KEY?.trim().replace(/^(Key|Bearer)\s+/i, "");
  if (!k) throw new Error("Falta HIGGSFIELD_API_KEY.");
  const s = process.env.HIGGSFIELD_API_SECRET?.trim().replace(/^(Key|Bearer)\s+/i, "") ?? "";
  const dividir = (v: string) => (v.includes(":") ? [v.slice(0, v.indexOf(":")), v.slice(v.indexOf(":") + 1)] : null);
  // Pares (id, segredo) possíveis: os dois campos, ou o texto completo "id:segredo" colado em qualquer um deles.
  const pares: [string, string][] = [];
  const add = (p: string[] | null) => { if (p && p[0] && p[1] && !pares.some((x) => x[0] === p[0] && x[1] === p[1])) pares.push([p[0], p[1]]); };
  add(dividir(s)); add(dividir(k));
  if (s && !s.includes(":") && !k.includes(":")) { add([k, s]); add([s, k]); }
  const formas: Record<string, string>[] = [];
  for (const [id, seg] of pares) formas.push({ authorization: `Key ${id}:${seg}` }, { "hf-api-key": id, "hf-secret": seg });
  for (const v of [k, s].filter(Boolean)) formas.push({ authorization: `Key ${v}` }, { authorization: `Bearer ${v}` });
  return formas;
}

let formaQueFunciona: Record<string, string> | null = null;

async function api<T>(caminho: string, init: RequestInit = {}): Promise<T> {
  const url = caminho.startsWith("http") ? caminho : `${BASE}${caminho}`;
  const formas = formaQueFunciona ? [formaQueFunciona] : formasDeAutenticacao();
  let ultimo = "";
  for (const forma of formas) {
    const r = await fetch(url, { ...init, headers: { ...forma, "content-type": "application/json", ...(init.headers ?? {}) } });
    const texto = await r.text();
    // 422 no cabeçalho = formato da chave não serve para essa forma; tenta a próxima.
    if (r.status === 401 || r.status === 403 || (r.status === 422 && texto.includes('"header"'))) {
      ultimo = `Higgsfield ${r.status}: ${texto.slice(0, 200)}`;
      continue;
    }
    if (!r.ok) throw new Error(`Higgsfield ${r.status}: ${texto.slice(0, 300)}`);
    formaQueFunciona = forma;
    return (texto ? JSON.parse(texto) : {}) as T;
  }
  throw new Error(ultimo || "Higgsfield: chave recusada");
}

/** Confere a chave sem gastar crédito (pede uma URL de upload). Devolve qual forma de autenticação funcionou. */
export async function conferirChave() {
  await api("/files/generate-upload-url", { method: "POST", body: JSON.stringify({ content_type: "image/jpeg" }) });
  return Object.keys(formaQueFunciona ?? {}).includes("hf-api-key") ? "cabeçalhos hf-api-key/hf-secret" : (formaQueFunciona?.authorization ?? "").split(" ")[0];
}

/** Sobe a imagem para o armazenamento do Higgsfield e devolve a URL pública. */
export async function subirImagem(arquivo: string) {
  const u = await api<{ public_url: string; upload_url: string; upload_headers?: Record<string, string> }>("/files/generate-upload-url", {
    method: "POST",
    body: JSON.stringify({ content_type: "image/jpeg" }),
  });
  // Só os cabeçalhos assinados (upload_headers). Mandar "content-type" junto com "Content-Type" duplica o valor
  // ("image/jpeg, image/jpeg"), a assinatura não bate e o armazenamento responde 403.
  const cabecalhos = u.upload_headers && Object.keys(u.upload_headers).length ? u.upload_headers : { "Content-Type": "image/jpeg" };
  const r = await fetch(u.upload_url, { method: "PUT", headers: cabecalhos, body: new Uint8Array(await fs.readFile(arquivo)) });
  if (!r.ok) throw new Error(`Higgsfield upload ${r.status}: ${(await r.text()).slice(0, 200)}`);
  return u.public_url;
}

const dormir = (ms: number) => new Promise((ok) => setTimeout(ok, ms));

export function animadorHiggsfield(t: Template): Animador {
  const c = t.visual.clipes;
  return {
    async animar(imagem, prompt, destino) {
      const imageUrl = await subirImagem(imagem);
      const pedido = await api<{ request_id: string; status_url?: string }>(`/${c.modelo}`, {
        method: "POST",
        headers: { "idempotency-key": `${destino.split("/").slice(-2).join("-")}-${Date.now()}` },
        body: JSON.stringify({
          image_url: imageUrl,
          prompt: `${prompt}. ${c.movimento}`,
          negative_prompt: "text, letters, watermark, distorted faces, morphing, fast motion",
          duration: c.segundos,
          resolution: c.resolucao,
        }),
      });
      const statusUrl = pedido.status_url ?? `${BASE}/requests/${pedido.request_id}/status`;
      const limite = Date.now() + 15 * 60_000;
      let espera = 3000;
      for (;;) {
        await dormir(espera);
        espera = Math.min(espera * 1.5, 15000);
        const s = await api<{ status: string; video?: { url?: string }; error?: string }>(statusUrl);
        if (s.status === "completed" && s.video?.url) {
          const v = await fetch(s.video.url);
          if (!v.ok) throw new Error(`Higgsfield download ${v.status}`);
          await fs.writeFile(destino, Buffer.from(await v.arrayBuffer()));
          return { provedor: "higgsfield", item: c.modelo, usd: c.usd_por_clipe, quantidade: c.segundos, unidade: "segundos de vídeo" };
        }
        if (["failed", "nsfw", "canceled"].includes(s.status)) throw new Error(`Higgsfield: ${s.status}${s.error ? ` (${s.error})` : ""}`);
        if (Date.now() > limite) throw new Error("Higgsfield: demorou mais de 15 minutos");
      }
    },
  };
}
