/**
 * Mostra o que pesa na pasta de trabalho guardada no cache e separa em "reserva/" o que custou dinheiro ou não se refaz igual
 * (narração, tempos, imagens e desenhos), sem vídeos nem sons montados. Não apaga nada. Uso: npx tsx scripts/pasta-trabalho.ts
 */
import fs from "node:fs/promises";
import path from "node:path";

const tipos = new Map<string, { n: number; b: number }>();
const videos = new Map<string, number>();
let reserva = 0;
async function andar(dir: string, raiz: string) {
  for (const e of await fs.readdir(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) { await andar(p, raiz); continue; }
    const { size } = await fs.stat(p);
    const rel = path.relative("saida", p);
    const tipo = rel.replace(/^[0-9a-f-]{36}/, "VIDEO").replace(/\d+/g, "N").replace(/[0-9a-f]{10,}/g, "H").replace(/^(VIDEO\/[^/]+\/)[^/]*(\.\w+)$/, "$1*$2");
    const t = tipos.get(tipo) ?? { n: 0, b: 0 };
    tipos.set(tipo, { n: t.n + 1, b: t.b + size });
    videos.set(raiz, (videos.get(raiz) ?? 0) + size);
    if (!/\.(mp4|wav|orig|mov|webm)$/.test(e.name)) {
      reserva += size;
      await fs.mkdir(path.dirname(path.join("reserva", rel)), { recursive: true });
      await fs.copyFile(p, path.join("reserva", rel));
    }
  }
}
for (const e of await fs.readdir("saida", { withFileTypes: true })) if (e.isDirectory()) await andar(path.join("saida", e.name), e.name.slice(0, 8));
const mb = (b: number) => `${(b / 1024 ** 2).toFixed(0)} MB`;
for (const [k, v] of [...tipos].sort((a, b) => b[1].b - a[1].b).slice(0, 25)) console.log(`PASTA ${mb(v.b).padStart(8)} ${String(v.n).padStart(5)}  ${k}`);
for (const [k, v] of [...videos].sort((a, b) => b[1] - a[1])) console.log(`VIDEO ${mb(v).padStart(8)}  ${k}`);
console.log(`RESERVA ${mb(reserva)}`);
