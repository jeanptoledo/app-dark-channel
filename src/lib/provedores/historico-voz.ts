import { aplicarPronuncias } from "./voz";

export interface GravacaoGuardada { id: string; chave: string; quando: number }

const limpar = (s: string) => s.normalize("NFC").replace(/\s+/g, " ").trim();
/** O texto como foi mandado à voz (com as pronúncias trocadas), para achar a gravação no histórico. */
export const chaveDaFala = (narracao: string, pronuncias: Record<string, string>) => limpar(aplicarPronuncias(narracao, pronuncias));

/** Gravações que o ElevenLabs guarda na conta, da mais nova para a mais antiga. https://elevenlabs.io/docs/api-reference/history/list */
export async function historicoElevenLabs(apiKey = process.env.ELEVENLABS_API_KEY, desde = Date.now() - 20 * 86400e3): Promise<GravacaoGuardada[]> {
  if (!apiKey) throw new Error("Falta ELEVENLABS_API_KEY.");
  const itens: GravacaoGuardada[] = [];
  let depois = "";
  for (let pagina = 0; pagina < 20; pagina++) {
    const r = await fetch(`https://api.elevenlabs.io/v1/history?page_size=1000${depois ? `&start_after_history_item_id=${depois}` : ""}`, { headers: { "xi-api-key": apiKey } });
    if (!r.ok) throw new Error(`ElevenLabs histórico ${r.status}: ${(await r.text()).slice(0, 200)}`);
    const j = (await r.json()) as { history: { history_item_id: string; text?: string; date_unix: number }[]; has_more: boolean; last_history_item_id?: string };
    for (const h of j.history) if (h.text) itens.push({ id: h.history_item_id, chave: limpar(h.text), quando: h.date_unix * 1000 });
    if (!j.has_more || !j.last_history_item_id || (itens.at(-1)?.quando ?? 0) < desde) break;
    depois = j.last_history_item_id;
  }
  return itens;
}

/** Baixa a gravação guardada (não gasta crédito). */
export async function baixarGravacao(id: string, apiKey = process.env.ELEVENLABS_API_KEY) {
  const r = await fetch(`https://api.elevenlabs.io/v1/history/${encodeURIComponent(id)}/audio`, { headers: { "xi-api-key": apiKey ?? "" } });
  if (!r.ok) throw new Error(`ElevenLabs áudio ${r.status}`);
  return Buffer.from(await r.arrayBuffer());
}
