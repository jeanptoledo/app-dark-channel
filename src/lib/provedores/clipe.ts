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
  const bruto = process.env.HIGGSFIELD_API_KEY?.trim();
  if (!bruto) throw new Error("Falta HIGGSFIELD_API_KEY.");
  let chave = bruto;
  let segredo = process.env.HIGGSFIELD_API_SECRET?.trim() ?? "";
  if (!segredo && bruto.includes(":")) [chave, segredo] = [bruto.slice(0, bruto.indexOf(":")), bruto.slice(bruto.indexOf(":") + 1)];
  const formas: Record<string, string>[] = [];
  if (segredo) {
    formas.push({ authorization: `Key ${chave}:${segredo}` });
    formas.push({ "hf-api-key": chave, "hf-secret": segredo });
    formas.push({ authorization: `Key ${segredo}:${chave}` }); // caso tenham sido cadastrados trocados
  }
  formas.push({ authorization: `Key ${bruto}` }, { authorization: `Bearer ${bruto}` });
  // Às vezes o texto completo "id:segredo" foi colado no campo do segredo.
  const s2 = process.env.HIGGSFIELD_API_SECRET?.trim();
  if (s2) formas.push({ authorization: `Key ${s2}` }, { authorization: `Bearer ${s2}` });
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
    if (r.status === 401 || r.status === 403) {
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
async function subirImagem(arquivo: string) {
  const u = await api<{ public_url: string; upload_url: string; upload_headers?: Record<string, string> }>("/files/generate-upload-url", {
    method: "POST",
    body: JSON.stringify({ content_type: "image/jpeg" }),
  });
  const r = await fetch(u.upload_url, { method: "PUT", headers: { "content-type": "image/jpeg", ...(u.upload_headers ?? {}) }, body: new Uint8Array(await fs.readFile(arquivo)) });
  if (!r.ok) throw new Error(`Higgsfield upload ${r.status}`);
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
