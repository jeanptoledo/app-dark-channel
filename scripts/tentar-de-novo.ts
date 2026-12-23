/** Devolve à fila vídeos que deram erro (o mesmo que o botão "Tentar de novo"). Uso: npx tsx scripts/tentar-de-novo.ts ID[,ID...] (prefixo de 8 letras serve) */
import { supabaseServico } from "../src/lib/core/banco";
import { tentarDeNovo } from "../src/lib/fluxo";
const db = supabaseServico();
const { data } = await db.from("videos").select("id, titulo").eq("status", "erro");
for (const pedido of (process.argv[2] ?? "").split(",").map((x) => x.trim()).filter(Boolean)) {
  const v = (data ?? []).find((x) => x.id.startsWith(pedido));
  if (!v) { console.log(pedido, ": não achei vídeo com erro"); continue; }
  console.log(v.id.slice(0, 8), v.titulo, (await tentarDeNovo(v.id, db)) ? ": voltou para a fila" : ": não consegui");
}
