import fs from "node:fs/promises";
import { custoElevenLabs } from "../core/precos";
import { executar } from "../core/processo";
import type { Template } from "../core/template";
import type { Custo } from "../core/tipos";

export interface Voz {
  /** Grava `texto` em MP3 no caminho `destino`. */
  sintetizar(texto: string, destino: string): Promise<Custo>;
  /** Opcional: descobre o tempo de cada palavra num áudio já gravado (para legendas de vídeos antigos). Grava `${audio}.tempos.json`. */
  alinhar?(audio: string, texto: string): Promise<Custo>;
}

/** Nomes que a voz lê com a sílaba errada, em qualquer canal. Só muda o que é falado: a legenda usa o texto do roteiro. */
const PRONUNCIAS_GERAIS: Record<string, string> = { Varig: "Várig", Panair: "Panér", "La Saigne": "La Sénhe", "de Botton": "de Botom", Mappin: "Máppin", Blatgé: "Blatjê", Carruthers: "Carráders", Rothschild: "Rótchaild", "dele, May": "dele, Mêi", "com May": "com Mêi", Sizzano: "Sitsano", Giácomo: "Djácomo", Geremia: "Jeremia", Karsburg: "Cársburg", Mesilla: "Messilha", Mboymboy: "Imboimboí", Ursúa: "Urssúa", Potosí: "Potossí", Villandrando: "Vilhandrando", Barquisimeto: "Barquissimeto", "El Tocuyo": "El Tocúio", Guzmán: "Gusmán", Sambuceti: "Sambucéti", Zimpel: "Zímpel", Eddington: "Édinton", Greenwich: "Grénitch", Dyson: "Dáisson", Aloysius: "Aloíssius", Cortie: "Córti", Crommelin: "Crómelin", Davidson: "Dêividson", Kennefick: "Kénefik", Kitching: "Kítxin", Gallup: "Gálup", Cosette: "Cozéti", Mansur: "Mansúr", Sears: "Síers", Typhis: "Tífis" };

/** Troca palavras pela grafia que a voz pronuncia certo (ex.: "Tiradentes" → "Tira-dentes"). */
export function aplicarPronuncias(texto: string, pronuncias: Record<string, string>) {
  let t = texto;
  for (const [de, para] of Object.entries({ ...PRONUNCIAS_GERAIS, ...pronuncias })) t = t.replaceAll(de, para);
  return t;
}

/** ElevenLabs: a melhor voz em português hoje. https://elevenlabs.io/docs/api-reference/text-to-speech/convert */
export function vozElevenLabs(t: Template, vozId = t.voz.voz_id, apiKey = process.env.ELEVENLABS_API_KEY): Voz {
  if (!apiKey) throw new Error("Falta ELEVENLABS_API_KEY.");
  const modelo = t.voz.modelo ?? "eleven_multilingual_v2";
  return {
    async sintetizar(texto, destino) {
      const fala = aplicarPronuncias(texto, t.voz.pronuncias);
      // "with-timestamps": além do áudio, devolve o tempo de cada letra. Usamos para a legenda andar junto com a fala.
      const r = await fetch(`https://api.elevenlabs.io/v1/text-to-speech/${encodeURIComponent(vozId)}/with-timestamps?output_format=mp3_44100_128`, {
        method: "POST",
        headers: { "xi-api-key": apiKey, "content-type": "application/json" },
        body: JSON.stringify({
          text: fala,
          model_id: modelo,
          voice_settings: { stability: 0.5, similarity_boost: 0.75, speed: t.voz.velocidade },
        }),
      });
      if (!r.ok) throw new Error(`ElevenLabs ${r.status}: ${(await r.text()).slice(0, 300)}`);
      const j = (await r.json()) as { audio_base64: string; alignment?: Alinhamento | null };
      await fs.writeFile(destino, Buffer.from(j.audio_base64, "base64"));
      if (j.alignment?.characters?.length) await fs.writeFile(`${destino}.tempos.json`, JSON.stringify(temposDasPalavras(j.alignment)));
      return { provedor: "elevenlabs", item: modelo, usd: custoElevenLabs(modelo, fala.length), quantidade: fala.length, unidade: "caracteres" };
    },
    async alinhar(audio, texto) {
      const form = new FormData();
      form.append("file", new Blob([new Uint8Array(await fs.readFile(audio))], { type: "audio/mpeg" }), "cena.mp3");
      form.append("text", aplicarPronuncias(texto, t.voz.pronuncias));
      const r = await fetch("https://api.elevenlabs.io/v1/forced-alignment", { method: "POST", headers: { "xi-api-key": apiKey }, body: form });
      if (!r.ok) throw new Error(`ElevenLabs alinhamento ${r.status}: ${(await r.text()).slice(0, 200)}`);
      const j = (await r.json()) as { words?: { text: string; start: number; end: number }[] };
      const palavras = (j.words ?? []).filter((w) => w.text.trim()).map((w) => ({ ini: w.start, fim: w.end }));
      await fs.writeFile(`${audio}.tempos.json`, JSON.stringify(palavras));
      return { provedor: "elevenlabs", item: "alinhamento (legendas)", usd: 0, quantidade: palavras.length, unidade: "palavras" };
    },
  };
}

/**
 * Qualquer servidor no formato OpenAI /v1/audio/speech. Serve para o Kokoro-FastAPI rodando de graça no seu PC
 * (vozes pt-BR: pf_dora, pm_alex, pm_santa) ou para a própria OpenAI.
 */
export function vozOpenAICompativel(t: Template, vozId = t.voz.voz_id, baseUrl = process.env.TTS_OPENAI_BASE_URL, apiKey = process.env.TTS_OPENAI_API_KEY): Voz {
  if (!baseUrl) throw new Error("Falta TTS_OPENAI_BASE_URL (ex.: http://localhost:8880/v1 para o Kokoro).");
  return {
    async sintetizar(texto, destino) {
      const fala = aplicarPronuncias(texto, t.voz.pronuncias);
      const r = await fetch(`${baseUrl.replace(/\/$/, "")}/audio/speech`, {
        method: "POST",
        headers: { "content-type": "application/json", ...(apiKey ? { authorization: `Bearer ${apiKey}` } : {}) },
        body: JSON.stringify({ model: t.voz.modelo ?? "kokoro", voice: vozId, input: fala, response_format: "mp3", speed: t.voz.velocidade }),
      });
      if (!r.ok) throw new Error(`TTS ${r.status}: ${(await r.text()).slice(0, 300)}`);
      await fs.writeFile(destino, Buffer.from(await r.arrayBuffer()));
      return { provedor: "tts-local", item: t.voz.modelo ?? "kokoro", usd: 0, quantidade: texto.length, unidade: "caracteres" };
    },
  };
}

/** Voz de teste: silêncio com a duração que a fala teria (2,5 palavras por segundo). Para testar a montagem sem gastar. */
export function vozTeste(): Voz {
  return {
    async sintetizar(texto, destino) {
      const segundos = Math.max(2, texto.split(/\s+/).length / 2.5);
      // Tom de 440 Hz (audível) para os testes conseguirem conferir se a voz chega ao vídeo final.
      await executar("ffmpeg", ["-y", "-loglevel", "error", "-f", "lavfi", "-i", "sine=frequency=440:sample_rate=44100", "-af", "volume=0.3", "-ac", "1", "-t", segundos.toFixed(2), "-c:a", "libmp3lame", "-b:a", "96k", destino]);
      return { provedor: "teste", item: "voz", usd: 0 };
    },
  };
}

type Alinhamento = { characters: string[]; character_start_times_seconds: number[]; character_end_times_seconds: number[] };

/** Junta os tempos por letra em tempos por palavra: [{ ini, fim }] na ordem em que foram faladas. */
export function temposDasPalavras(a: Alinhamento) {
  const palavras: { ini: number; fim: number }[] = [];
  let atual: { ini: number; fim: number } | null = null;
  a.characters.forEach((ch, k) => {
    if (/\s/.test(ch)) {
      if (atual) palavras.push(atual);
      atual = null;
    } else if (!atual) atual = { ini: a.character_start_times_seconds[k], fim: a.character_end_times_seconds[k] };
    else atual.fim = a.character_end_times_seconds[k];
  });
  if (atual) palavras.push(atual);
  return palavras;
}
