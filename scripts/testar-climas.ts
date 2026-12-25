/** Compõe cada clima de trilha passando pelas cinco emoções, para ouvir. Uso: npx tsx scripts/testar-climas.ts [pasta] [segundos] */
import fs from "node:fs/promises";
import path from "node:path";
import { NOMES_CLIMAS, NOMES_EMOCOES } from "../src/lib/core/climas";
import { comporTrilha } from "../src/lib/core/trilha";

const pasta = path.resolve(process.argv[2] ?? "saida/climas");
const fala = Number(process.argv[3] ?? 90);
await fs.mkdir(pasta, { recursive: true });
for (const clima of NOMES_CLIMAS) {
  const t = Date.now();
  await comporTrilha({ clima, semente: "teste", fala, final: 5, trechos: NOMES_EMOCOES.map((emocao, i) => ({ ini: (fala * i) / NOMES_EMOCOES.length, emocao })) }, path.join(pasta, `${clima}.mp3`));
  console.log(`${clima}: ${((Date.now() - t) / 1000).toFixed(1)} s para compor`);
}
