/** Compõe um trecho de cada clima de trilha para ouvir. Uso: npx tsx scripts/testar-climas.ts [pasta] [segundos] */
import fs from "node:fs/promises";
import path from "node:path";
import { NOMES_CLIMAS } from "../src/lib/core/climas";
import { comporTrilha } from "../src/lib/core/trilha";

const pasta = path.resolve(process.argv[2] ?? "saida/climas");
const fala = Number(process.argv[3] ?? 45);
await fs.mkdir(pasta, { recursive: true });
for (const clima of NOMES_CLIMAS) {
  const t = Date.now();
  await comporTrilha({ clima, semente: "teste", fala, final: 5, capitulos: [fala * 0.2, fala * 0.6] }, path.join(pasta, `${clima}.mp3`));
  console.log(`${clima}: ${((Date.now() - t) / 1000).toFixed(1)} s para compor`);
}
