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

function autorizacao() {
  const chave = process.env.HIGGSFIELD_API_KEY?.trim();
  const segredo = process.env.HIGGSFIELD_API_SECRET?.trim();
  if (!chave) throw new Error("Falta HIGGSFIELD_API_KEY.");
  return `Key ${chave.includes(":") || !segredo ? chave : `${chave}:${segredo}`}`;
}

async function api<T>(caminho: string, init: RequestInit = {}): Promise<T> {
  const r = await fetch(caminho.startsWith("http") ? caminho : `${BASE}${caminho}`, {
    ...init,
    headers: { authorization: autorizacao(), "content-type": "application/json", ...(init.headers ?? {}) },
  });
  const texto = await r.text();
  if (!r.ok) throw new Error(`Higgsfield ${r.status}: ${texto.slice(0, 300)}`);
  return (texto ? JSON.parse(texto) : {}) as T;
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
