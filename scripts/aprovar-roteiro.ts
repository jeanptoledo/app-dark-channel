/** Manda gravar e montar um vídeo cujo roteiro espera aprovação. O vídeo pronto continua esperando o OK do dono. Uso: npx tsx scripts/aprovar-roteiro.ts 14dec2c7 */
import { supabaseServico } from "../src/lib/core/banco";
import { aprovarRoteiro } from "../src/lib/fluxo";

const id = process.argv[2] ?? "";
if (!/^[0-9a-f]{8}/.test(id)) throw new Error("Informe o começo do id do vídeo");
const db = supabaseServico();
const { data, error } = await db.from("videos").select("id, titulo, checagem").eq("status", "aguardando_roteiro");
if (error) throw new Error(error.message);
const achados = (data ?? []).filter((v) => v.id.startsWith(id));
if (achados.length !== 1) throw new Error(`${id}: ${achados.length} roteiros esperando aprovação`);
console.log(`APROVADO ${(await aprovarRoteiro(achados[0].id, db)) ? "sim" : "não"}: ${achados[0].titulo}`);
