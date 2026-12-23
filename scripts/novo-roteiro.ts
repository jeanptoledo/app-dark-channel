/**
 * Pede uma nova versão do roteiro com uma nota do que mudar (igual ao botão "Pedir nova versão" do painel).
 * Só vale se o vídeo ainda estiver esperando aprovação do roteiro. Não aprova nada.
 * Uso: npx tsx scripts/novo-roteiro.ts 5467c5f3 "Mais foco no passeio à loja"
 */
import { supabaseServico } from "../src/lib/core/banco";
import { pedirNovoRoteiro } from "../src/lib/fluxo";

const [prefixo = "", nota = ""] = process.argv.slice(2);
if (!/^[0-9a-f]{8}$/.test(prefixo) || !nota.trim()) throw new Error("Informe os 8 primeiros caracteres do id do vídeo e a nota");
const db = supabaseServico();
const { data, error } = await db.from("videos").select("id, titulo, status").gte("id", `${prefixo}-0000-0000-0000-000000000000`).lte("id", `${prefixo}-ffff-ffff-ffff-ffffffffffff`);
if (error) throw new Error(error.message);
if (data?.length !== 1) throw new Error(`Esperava 1 vídeo com ${prefixo}, achei ${data?.length ?? 0}`);
const ok = await pedirNovoRoteiro(data[0].id, nota, db);
console.log(ok ? `nova versão na fila: ${data[0].titulo}` : `nada feito (status ${data[0].status}): ${data[0].titulo}`);
