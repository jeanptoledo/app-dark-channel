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
const PRONUNCIAS_GERAIS: Record<string, string> = { Eschwege: "Éxvegue", Luccock: "Lâcok", Grammont: "Gramôn", Melgarejo: "Melgarérro", Villarrica: "Vijarríca", Benítez: "Benítes", Hernandarias: "Ernandárias", "Ruy Díaz": "Rui Dias", Marabraz: "Marabráz", Varig: "Várig", Panair: "Panér", "La Saigne": "La Sénhe", "de Botton": "de Botom", Mappin: "Máppin", Blatgé: "Blatjê", Carruthers: "Carráders", Rothschild: "Rótchaild", "dele, May": "dele, Mêi", "com May": "com Mêi", Sizzano: "Sitsano", Giácomo: "Djácomo", Geremia: "Jeremia", Karsburg: "Cársburg", Mesilla: "Messilha", Mboymboy: "Imboimboí", Ursúa: "Urssúa", Potosí: "Potossí", Villandrando: "Vilhandrando", Barquisimeto: "Barquissimeto", "El Tocuyo": "El Tocúio", Guzmán: "Gusmán", Sambuceti: "Sambucéti", Zimpel: "Zímpel", Eddington: "Édinton", Greenwich: "Grénitch", Dyson: "Dáisson", Aloysius: "Aloíssius", Cortie: "Córti", Crommelin: "Crómelin", Davidson: "Dêividson", Kennefick: "Kénefik", Kitching: "Kítxin", Gallup: "Gálup", Cosette: "Cozéti", Mansur: "Mansúr", Sears: "Síers", Typhis: "Tífis", Vereker: "Véreker", "Moira Stewart": "Móira Stíuart", "Ann Gray": "Énn Grei", "William Gray": "Uíliam Grei", Thornton: "Tórnton", Peabiru: "Peabirú", Tarabuco: "Tarabúco", payaguás: "paiaguás", argentum: "arguêntum", "Terra Argentea": "Terra Arguêntea", Belmont: "Bélmont" };

/** Troca palavras pela grafia que a voz pronuncia certo (ex.: "Tiradentes" → "Tira-dentes"). */
export function aplicarPronuncias(texto: string, pronuncias: Record<string, string>) {
  let t = texto;
  for (const [de, para] of Object.entries({ ...PRONUNCIAS_GERAIS, ...pronuncias })) t = t.replaceAll(de, para);
  return t;
}

/** Acima disto a voz mudou no meio da fala. Medido em 28/12/2026: 135 falas boas ficaram até 1,52; a ruim do Raposo deu 1,78. */
const SALTO_MAXIMO = 1.65;

/** Quanto o trecho mais alto da fala (1,5 s, sem contar o começo, que é naturalmente mais forte) passa do volume normal dela. */
export async function saltoDeVoz(arquivo: string) {
  const cru = `${arquivo}.raw`;
  await executar("ffmpeg", ["-y", "-loglevel", "error", "-i", arquivo, "-ac", "1", "-ar", "8000", "-f", "s16le", cru]);
  const b = await fs.readFile(cru);
  await fs.rm(cru, { force: true });
  const pcm = new Int16Array(b.buffer, b.byteOffset, Math.floor(b.length / 2));
  const passos: number[] = []; // energia de cada 0,1 s
  for (let i = 0; i + 800 <= pcm.length; i += 800) passos.push(pcm.subarray(i, i + 800).reduce((a, x) => a + x * x, 0) / 800);
  const janelas: number[] = [];
  for (let i = 0; i + 15 <= passos.length; i += 5) janelas.push(Math.sqrt(passos.slice(i, i + 15).reduce((a, x) => a + x, 0) / 15));
  if (janelas.length <= 6) return 1;
  const mediana = [...janelas].sort((a, b) => a - b)[Math.floor(janelas.length / 2)];
  return mediana ? Math.max(...janelas.slice(4)) / mediana : 1;
}

/** Acima disto a fala inteira saiu mais alta que as outras. Em 28/12/2026 a do Raposo (cena 15) deu 1,9 e as boas ficaram até 1,4. */
export const FALA_ALTA = 1.45;

/** Volume médio da fala, sem contar os silêncios. */
export async function volumeDaFala(arquivo: string) {
  const cru = `${arquivo}.vol.raw`;
  await executar("ffmpeg", ["-y", "-loglevel", "error", "-i", arquivo, "-ac", "1", "-ar", "8000", "-f", "s16le", cru]);
  const b = await fs.readFile(cru);
  await fs.rm(cru, { force: true });
  const pcm = new Int16Array(b.buffer, b.byteOffset, Math.floor(b.length / 2));
  const passos: number[] = [];
  for (let i = 0; i + 800 <= pcm.length; i += 800) passos.push(pcm.subarray(i, i + 800).reduce((a, x) => a + x * x, 0) / 800);
  const comVoz = passos.filter((x) => x > 400 ** 2);
  return comVoz.length ? Math.sqrt(comVoz.reduce((a, x) => a + x, 0) / comVoz.length) : 0;
}

/** ElevenLabs: a melhor voz em português hoje. https://elevenlabs.io/docs/api-reference/text-to-speech/convert */
export function vozElevenLabs(t: Template, vozId = t.voz.voz_id, apiKey = process.env.ELEVENLABS_API_KEY): Voz {
  if (!apiKey) throw new Error("Falta ELEVENLABS_API_KEY.");
  const chave = apiKey;
  const modelo = t.voz.modelo ?? "eleven_multilingual_v2";
  return {
    async sintetizar(texto, destino) {
      const custo = await gravar(texto, destino);
      // Às vezes a voz muda no meio da fala (fica mais alta e mais grave): grava de novo e fica com a tomada mais regular.
      let melhor = await saltoDeVoz(destino);
      for (let n = 0; n < 2 && melhor > SALTO_MAXIMO; n++) {
        const outra = `${destino}.outra.mp3`;
        const c = await gravar(texto, outra);
        custo.usd += c.usd;
        custo.quantidade = (custo.quantidade ?? 0) + (c.quantidade ?? 0);
        const salto = await saltoDeVoz(outra);
        console.warn(`voz irregular (${melhor.toFixed(2)}), gravada de novo: ${salto.toFixed(2)}`);
        if (salto < melhor) {
          melhor = salto;
          for (const x of ["", ".tempos.json"]) await fs.copyFile(`${outra}${x}`, `${destino}${x}`).catch(() => undefined);
        }
        for (const x of ["", ".tempos.json"]) await fs.rm(`${outra}${x}`, { force: true });
      }
      return custo;
    },
    alinhar,
  };
  async function gravar(texto: string, destino: string): Promise<Custo> {
      const fala = aplicarPronuncias(texto, t.voz.pronuncias);
      // "with-timestamps": além do áudio, devolve o tempo de cada letra. Usamos para a legenda andar junto com a fala.
      const r = await fetch(`https://api.elevenlabs.io/v1/text-to-speech/${encodeURIComponent(vozId)}/with-timestamps?output_format=mp3_44100_128`, {
        method: "POST",
        headers: { "xi-api-key": chave, "content-type": "application/json" },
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
  }
  async function alinhar(audio: string, texto: string): Promise<Custo> {
      const form = new FormData();
      form.append("file", new Blob([new Uint8Array(await fs.readFile(audio))], { type: "audio/mpeg" }), "cena.mp3");
      form.append("text", aplicarPronuncias(texto, t.voz.pronuncias));
      const r = await fetch("https://api.elevenlabs.io/v1/forced-alignment", { method: "POST", headers: { "xi-api-key": chave }, body: form });
      if (!r.ok) throw new Error(`ElevenLabs alinhamento ${r.status}: ${(await r.text()).slice(0, 200)}`);
      const j = (await r.json()) as { words?: { text: string; start: number; end: number }[] };
      const palavras = (j.words ?? []).filter((w) => w.text.trim()).map((w) => ({ ini: w.start, fim: w.end }));
      await fs.writeFile(`${audio}.tempos.json`, JSON.stringify(palavras));
      return { provedor: "elevenlabs", item: "alinhamento (legendas)", usd: 0, quantidade: palavras.length, unidade: "palavras" };
  }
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
