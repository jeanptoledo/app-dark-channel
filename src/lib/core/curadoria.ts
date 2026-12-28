import fs from "node:fs/promises";
import path from "node:path";
import { z } from "zod";
import { executar } from "./processo";

/**
 * Imagens reais escolhidas a dedo para um vídeo (templates/acervos/<8 primeiros do id>.json): figuras de artigos com licença
 * livre, NASA, Commons. Entram no lugar do que a cena tinha. Uma foto pode servir a várias cenas, cada uma com um recorte.
 */
const CuradoriaSchema = z.object({
  imagens: z.array(
    z.object({
      nome: z.string().describe("Nome curto e único"),
      url: z.string().describe('Endereço https, "commons:Arquivo.jpg" ou "arquivo:caminho/no/repositorio.jpg"'),
      credito: z.string().describe("Autor, licença e página, como sai na descrição"),
      usos: z.array(z.object({ cena: z.number().int().min(1), recorte: z.tuple([z.number(), z.number(), z.number(), z.number()]).optional().describe("x, y, largura e altura, de 0 a 1"), parada: z.boolean().optional().describe("Sem movimento de câmera: desenho com textos, que o zoom cortaria") })),
    }),
  ),
});
export type Curadoria = z.infer<typeof CuradoriaSchema>;

export async function lerCuradoria(videoId: string): Promise<Curadoria | undefined> {
  const texto = await fs.readFile(path.join("templates", "acervos", `${videoId.slice(0, 8)}.json`), "utf8").catch(() => null);
  return texto ? CuradoriaSchema.parse(JSON.parse(texto)) : undefined;
}

const UA = { "user-agent": "DarkStudioBot/1.0 (https://github.com/jeanptoledo/app-dark-channel) node-fetch" };

/** "openverse:fonte:id" (como fica em .acervo) → endereço da imagem. */
async function enderecoOpenverse(origem: string) {
  const r = await fetch(`https://api.openverse.org/v1/images/${origem.split(":").pop()}/`, { headers: UA, signal: AbortSignal.timeout(60_000) });
  const { url } = r.ok ? ((await r.json()) as { url?: string }) : {};
  if (!url) throw new Error(`openverse ${r.status}`);
  return url;
}

/** Logotipo em PNG transparente: sem isto, o que está escondido na transparência aparece como manchas brancas. O fundo fica preto. */
const SEM_TRANSPARENCIA = "format=rgba,premultiply=inplace=1,format=yuvj420p";

async function baixar(url: string, destino: string) {
  if (await fs.stat(destino).then((s) => s.size > 0, () => false)) return;
  if (url.startsWith("arquivo:")) return void (await fs.copyFile(url.slice(8), destino));
  const u = url.startsWith("openverse:") ? await enderecoOpenverse(url) : url.startsWith("commons:") ? `https://commons.wikimedia.org/wiki/Special:FilePath/${encodeURIComponent(url.slice(8))}?width=2560` : url;
  for (let n = 0; n < 4; n++) {
    const r = await fetch(u, { headers: UA, signal: AbortSignal.timeout(60_000) }).catch(() => null);
    if (r?.ok) return void (await fs.writeFile(destino, Buffer.from(await r.arrayBuffer())));
    if (r && r.status !== 429 && r.status < 500) throw new Error(`download ${r.status}`);
    await new Promise((ok) => setTimeout(ok, 4000 * (n + 1)));
  }
  throw new Error("download recusado");
}

/**
 * De onde veio a imagem de cada cena de um vídeo já aprovado (templates/originais/<8 primeiros do id>.json), para remontar igual
 * quando a pasta de trabalho se perde: "commons:Arquivo.jpg", "openverse:fonte:id", "arquivo:caminho", ou "coberta" (a cena é um desenho e a imagem não aparece).
 */
const OriginaisSchema = z.object({ cenas: z.record(z.string(), z.string()) });
export type Originais = z.infer<typeof OriginaisSchema>;

export async function lerOriginais(videoId: string): Promise<Originais | undefined> {
  const texto = await fs.readFile(path.join("templates", "originais", `${videoId.slice(0, 8)}.json`), "utf8").catch(() => null);
  return texto ? OriginaisSchema.parse(JSON.parse(texto)) : undefined;
}

/** Traz de volta as imagens que faltam. Falha se alguma cena ficar sem: não pode sair uma versão diferente da aprovada. */
export async function aplicarOriginais(o: Originais, pasta: string, cenas: number) {
  const existe = (f: string) => fs.stat(f).then((s) => s.size > 0, () => false);
  const arquivo = (i: number) => path.join(pasta, `cena-${String(i).padStart(3, "0")}.jpg`);
  const cobertas: number[] = [], faltam: number[] = [];
  let trazidas = 0;
  for (let i = 0; i < cenas; i++) {
    const f = arquivo(i), origem = o.cenas[String(i + 1)];
    if (await existe(f)) continue;
    if (origem === "coberta") { cobertas.push(i); continue; }
    if (!origem) { faltam.push(i + 1); continue; }
    await baixar(origem, `${f}.orig`);
    await executar("ffmpeg", ["-y", "-loglevel", "error", "-i", `${f}.orig`, "-frames:v", "1", "-vf", SEM_TRANSPARENCIA, "-q:v", "2", f]);
    await fs.rm(`${f}.orig`, { force: true });
    if (/^(commons|openverse):/.test(origem)) {
      await fs.writeFile(`${f}.acervo`, origem.replace(/^commons:/, "File:"));
      await fs.writeFile(`${f}.juiz`, "aprovada");
    } else await fs.writeFile(`${f}.recriacao`, "original");
    trazidas++;
  }
  if (faltam.length) throw new Error(`remontagem: sem a origem da imagem das cenas ${faltam.join(", ")}`);
  for (const i of cobertas) {
    let vizinha = "";
    for (let d = 1; d < cenas && !vizinha; d++) for (const j of [i - d, i + d]) if (!vizinha && j >= 0 && j < cenas && !cobertas.includes(j)) vizinha = arquivo(j);
    await fs.copyFile(vizinha, arquivo(i));
  }
  return trazidas;
}

/** Põe as imagens curadas nas cenas (com as marcas de acervo, juiz e crédito). Devolve quantas cenas têm imagem curada. */
export async function aplicarCuradoria(c: Curadoria, pasta: string, cenas: number) {
  const dir = path.join(pasta, "curadas");
  await fs.mkdir(dir, { recursive: true });
  let feitas = 0;
  for (const im of c.imagens) {
    const original = path.join(dir, `${im.nome.replace(/[^a-z0-9-]/gi, "_")}.orig`);
    try {
      await baixar(im.url, original);
    } catch (e) {
      console.warn(`imagem curada "${im.nome}": ${e instanceof Error ? e.message : e} (as cenas ficam como estavam)`);
      continue;
    }
    for (const { cena, recorte, parada } of im.usos) {
      if (cena > cenas) continue;
      const num = String(cena - 1).padStart(3, "0");
      const f = path.join(pasta, `cena-${num}.jpg`);
      const chave = `curada:${im.nome}${recorte ? ` ${recorte.join(",")}` : ""}`;
      if ((await fs.readFile(`${f}.acervo`, "utf8").catch(() => "")) !== chave) {
        const novo = `${f}.curada.jpg`;
        const [x, y, w, h] = recorte ?? [0, 0, 1, 1];
        await executar("ffmpeg", ["-y", "-loglevel", "error", "-i", original, "-frames:v", "1", "-vf", `crop=iw*${w}:ih*${h}:iw*${x}:ih*${y},${SEM_TRANSPARENCIA}`, "-q:v", "2", novo]);
        await fs.rename(novo, f);
        await fs.writeFile(`${f}.acervo`, chave);
        await fs.writeFile(`${f}.juiz`, "aprovada");
        await fs.writeFile(`${f}.credito`, im.credito);
        // O clipe animado da imagem anterior não vale mais.
        await fs.rm(path.join(pasta, `animado-${num}.mp4`), { force: true });
      }
      if (parada) await fs.writeFile(`${f}.parada`, "");
      else await fs.rm(`${f}.parada`, { force: true });
      feitas++;
    }
  }
  return feitas;
}
