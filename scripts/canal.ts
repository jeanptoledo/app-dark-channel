/**
 * Cria um canal a partir de um template YAML.
 * Uso: npm run canal -- criar templates/historia-misterios.yaml "Enigmas do Tempo"
 *      npm run canal -- visual templates/brasil-enigmatico.yaml   (pelo relatório: conferir-canal:visual)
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
} else if (comando === "visual" && arquivo) {
  // Leva para os canais desse template só o jeito de criar imagens (modelo, estilo e o que evitar) do YAML.
  const { slug, visual } = lerTemplate(arquivo);
  const { data } = await db.from("canais").select("id, nome, template").eq("template_slug", slug);
  for (const c of data ?? []) {
    const t = c.template as { visual: object };
    const { error } = await db.from("canais").update({ template: { ...t, visual: { ...t.visual, modelo: visual.modelo, estilo: visual.estilo, negativo: visual.negativo } } }).eq("id", c.id);
    if (error) throw error;
    console.log(`${c.nome}: imagens com ${visual.modelo}`);
  }
} else if (comando === "regras" && arquivo) {
  // Regras de abertura de 2/1/2027: troca só os itens antigos que ainda estão iguais no canal; o que foi editado no painel fica.
  const novo = lerTemplate(arquivo);
  const { data } = await db.from("canais").select("id, nome, template").eq("template_slug", novo.slug);
  for (const c of data ?? []) {
    const t = c.template as { identidade: { regras_de_estilo: string[] }; formato: { estrutura: string[] } };
    const regras_de_estilo = t.identidade.regras_de_estilo.map((x) => (x.startsWith("Abrir com uma cena concreta (lugar, data, pessoa)") ? novo.identidade.regras_de_estilo[0] : x));
    const estrutura = t.formato.estrutura.map((x) => (x.startsWith("Gancho (20 a 30 s)") ? novo.formato.estrutura[0] : x));
    const { error } = await db.from("canais").update({ template: { ...t, identidade: { ...t.identidade, regras_de_estilo }, formato: { ...t.formato, estrutura } } }).eq("id", c.id);
    if (error) throw error;
    console.log(`${c.nome}: ${regras_de_estilo[0]} | ${estrutura[0]}`);
  }
} else if (comando === "listar") {
  const { data } = await db.from("canais").select("id, nome, template_slug, ativo, youtube_canal_nome");
  console.table(data);
} else {
  console.log('Uso: npm run canal -- criar <template.yaml> "Nome do canal"   |   npm run canal -- listar');
}
