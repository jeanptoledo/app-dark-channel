/**
 * Adia o roteiro ou a produção pendente de um vídeo (ex.: esperar a próxima rodada do worker, que já usa o código novo).
 * Não mexe em envio ao YouTube nem em tarefa que já começou.
 * Uso: npx tsx scripts/adiar-tarefa.ts ae6de44a 40
 */
import { supabaseServico } from "../src/lib/core/banco";

const [prefixo = "", min = ""] = process.argv.slice(2);
const minutos = Number(min);
if (!/^[0-9a-f]{8}$/.test(prefixo) || !(minutos > 0 && minutos <= 1440)) throw new Error("Informe os 8 primeiros caracteres do id do vídeo e os minutos (até 1440)");
const { data, error } = await supabaseServico()
  .from("tarefas")
  .update({ executar_apos: new Date(Date.now() + minutos * 60_000).toISOString() })
  .gte("video_id", `${prefixo}-0000-0000-0000-000000000000`)
  .lte("video_id", `${prefixo}-ffff-ffff-ffff-ffffffffffff`)
  .eq("status", "pendente")
  .in("tipo", ["roteiro", "producao"])
  .select("id, tipo, executar_apos");
if (error) throw new Error(error.message);
console.log(data?.length ? data.map((t) => `adiada: tarefa ${t.id} ${t.tipo} para ${t.executar_apos}`).join("\n") : "nenhuma tarefa pendente (já começou ou não existe)");
