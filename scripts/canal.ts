/**
 * Cria um canal a partir de um template YAML.
 * Uso: npm run canal -- criar templates/historia-misterios.yaml "Enigmas do Tempo"
 *      npm run canal -- listar
 */
import { supabaseServico } from "../src/lib/core/banco";
import { lerTemplate } from "../src/lib/core/template";

const [comando, arquivo, nome] = process.argv.slice(2);
const db = supabaseServico();

if (comando === "criar" && arquivo && nome) {
  const t = lerTemplate(arquivo);
  const { data, error } = await db.from("canais").insert({ nome, template_slug: t.slug, template: t }).select("id").single();
  if (error) throw error;
  console.log(`Canal "${nome}" criado (${data.id}). Agora conecte o YouTube em /painel/canais.`);
} else if (comando === "listar") {
  const { data } = await db.from("canais").select("id, nome, template_slug, ativo, youtube_canal_nome");
  console.table(data);
} else {
  console.log('Uso: npm run canal -- criar <template.yaml> "Nome do canal"   |   npm run canal -- listar');
}
