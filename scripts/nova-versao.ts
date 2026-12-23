/**
 * Cria uma versão nova e completa de um vídeo (pesquisa, roteiro com o comitê, arte e produção) a partir da mesma pauta,
 * sem mexer na versão atual (que continua agendada/publicada até a nova ser aprovada).
 * Uso: npx tsx scripts/nova-versao.ts 9abb08f5
 */
import { supabaseServico } from "../src/lib/core/banco";
import { enfileirar } from "../src/lib/fluxo";

const prefixo = (process.argv[2] ?? "").trim();
const db = supabaseServico();
const { data: vs } = await db.from("videos").select("id, canal_id, ideia_id, titulo, voz").gte("id", `${prefixo}-0000-0000-0000-000000000000`).lte("id", `${prefixo}-ffff-ffff-ffff-ffffffffffff`).limit(1);
const v = vs?.[0];
if (!v) throw new Error("vídeo não encontrado");
const { data: novo, error } = await db
  .from("videos")
  .insert({ canal_id: v.canal_id, ideia_id: v.ideia_id, titulo: v.titulo, voz: v.voz, status: "pesquisando", nota_revisao: `Versão nova e completa do vídeo ${v.id.slice(0, 8)}, com as regras atuais de gancho, narrativa e recompensa.` })
  .select("id")
  .single();
if (error) throw new Error(error.message);
await enfileirar(db, "roteiro", { canal_id: v.canal_id, video_id: novo.id });
console.log(`versão nova de "${v.titulo}": ${novo.id} (na fila do roteiro)`);
