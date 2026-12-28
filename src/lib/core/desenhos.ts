import fs from "node:fs/promises";
import path from "node:path";
import { z } from "zod";

/**
 * Desenhos com imagens reais feitos para um vídeo (templates/desenhos/<8 primeiros do id>/desenhos.json): páginas HTML com
 * quadro(t), as imagens que elas usam, falas já gravadas e créditos. Valem mais que o desenho guardado no banco.
 */
const DesenhosSchema = z.object({
  abertura: z
    .object({
      cenas: z.number().int().min(1).describe("Quantas cenas do começo ela cobre; a última já é a 1ª do capítulo 1"),
      html: z.string(),
      legenda: z.string().describe("Legenda pronta (.ass) da abertura inteira"),
      silencio: z.tuple([z.number(), z.number()]).optional().describe("Trecho sem música nem voz, em segundos"),
    })
    .optional(),
  cenas: z.record(z.string(), z.object({ html: z.string(), cenas: z.number().int().min(1).describe("Quantas cenas seguidas o desenho cobre") })).default({}).describe("Cena (a partir de 1) e o desenho dela"),
  falas: z.record(z.string(), z.string()).default({}).describe("Cena (a partir de 1) e a narração já gravada; os tempos ficam em <nome>.tempos.json"),
  creditos: z.array(z.string()).default([]).describe("Obras que pedem crédito na descrição"),
  segredo: z.number().int().min(2).optional().describe("Cena (a partir de 1) em que a resposta começa: dela em diante, nada vai para Shorts, título, capa ou descrição"),
});
export type Desenhos = z.infer<typeof DesenhosSchema> & { pasta: string };

export async function lerDesenhos(videoId: string): Promise<Desenhos | undefined> {
  const pasta = path.resolve("templates", "desenhos", videoId.slice(0, 8));
  const texto = await fs.readFile(path.join(pasta, "desenhos.json"), "utf8").catch(() => null);
  return texto ? { ...DesenhosSchema.parse(JSON.parse(texto)), pasta } : undefined;
}

const num = (i: number) => String(i).padStart(3, "0");

/** Põe na pasta de trabalho as narrações já gravadas (o áudio antigo da cena sai). */
export async function aplicarFalas(d: Desenhos, pasta: string) {
  for (const [cena, arquivo] of Object.entries(d.falas)) {
    const destino = path.join(pasta, `cena-${num(Number(cena) - 1)}.mp3`);
    const nova = await fs.readFile(path.join(d.pasta, arquivo));
    const atual = await fs.readFile(destino).catch(() => null);
    if (atual?.equals(nova)) continue;
    await fs.writeFile(destino, nova);
    await fs.copyFile(path.join(d.pasta, arquivo.replace(/\.\w+$/, ".tempos.json")), `${destino}.tempos.json`);
    await fs.rm(destino.replace(/\.mp3$/, "-pausa.wav"), { force: true });
  }
}

/**
 * Cenas que mudaram de lugar no roteiro: os arquivos da pasta (imagem, narração, clipe animado) têm o número da cena no
 * nome e acompanham. `ordem[nova posição]` = posição antiga, ou -1 numa cena nova. Só acontece uma vez por ordem.
 */
export async function moverCenas(pasta: string, ordem: number[]) {
  const marca = path.join(pasta, "ordem-das-cenas.json");
  const chave = JSON.stringify(ordem);
  if ((await fs.readFile(marca, "utf8").catch(() => "")) === chave) return false;
  const nomes = (await fs.readdir(pasta)).filter((f) => /^(cena|animado)-\d{3}[.-]/.test(f));
  const tmp = path.join(pasta, "movendo");
  await fs.rm(tmp, { recursive: true, force: true });
  await fs.mkdir(tmp);
  const mudam = ordem.map((de, para) => ({ de, para })).filter((x) => x.de !== x.para);
  for (const { de, para } of mudam) for (const f of nomes.filter((f) => de >= 0 && f.includes(`-${num(de)}`))) await fs.copyFile(path.join(pasta, f), path.join(tmp, f.replace(`-${num(de)}`, `-${num(para)}`)));
  for (const { de, para } of mudam) {
    // A cena nova é coberta por um desenho: guarda a imagem que estava ali, só para a pasta continuar completa.
    if (de < 0) for (const f of nomes.filter((f) => f.startsWith(`cena-${num(para)}.jpg`))) await fs.copyFile(path.join(pasta, f), path.join(tmp, f));
    for (const f of nomes.filter((f) => f.includes(`-${num(para)}`))) await fs.rm(path.join(pasta, f), { force: true });
  }
  for (const f of await fs.readdir(tmp)) await fs.rename(path.join(tmp, f), path.join(pasta, f));
  await fs.rm(tmp, { recursive: true });
  // Buscas e escolhas da pesquisa de imagens também são por posição.
  const mover = <T>(lista: T[], vazio: T) => lista.map((x, i) => (i < ordem.length ? (ordem[i] >= 0 ? lista[ordem[i]] : vazio) : x));
  for (const [arquivo, campo] of [["buscas.json", ""], ["acervo-tema.json", "atribuicoes"]] as const) {
    const f = path.join(pasta, arquivo);
    const j = await fs.readFile(f, "utf8").then(JSON.parse, () => null);
    if (!j) continue;
    await fs.writeFile(f, JSON.stringify(campo ? { ...j, [campo]: mover(j[campo] as number[], -1) } : mover(j as string[], "")));
  }
  await fs.writeFile(marca, chave);
  return true;
}
