/**
 * Configuração inicial, rodada pelo workflow "configurar" do GitHub Actions (ou localmente):
 * cria o login de admin e, se pedido, o primeiro canal. A senha provisória vai para o resumo da execução
 * (só quem tem acesso ao repositório vê). Troque-a depois em Painel > Conta.
 * Uso: npx tsx scripts/configurar.ts email@exemplo.com "Seu nome" ["Nome do canal"] [templates/arquivo.yaml]
 */
import { randomBytes } from "node:crypto";
import fs from "node:fs";
import { supabaseServico } from "../src/lib/core/banco";
import { lerTemplate } from "../src/lib/core/template";

const [email, nome = "", canal = "", arquivo = "templates/historia-misterios.yaml", atualizar = ""] = process.argv.slice(2);
if (!email) throw new Error("Informe o e-mail.");
const db = supabaseServico();
const resumo: string[] = ["## Configuração do Dark Studio", ""];

const { data: lista, error: erroLista } = await db.auth.admin.listUsers({ perPage: 1000 });
if (erroLista) throw erroLista;
let id = lista.users.find((u) => u.email?.toLowerCase() === email.toLowerCase())?.id;
if (id) {
  resumo.push(`- Login ${email} já existia: senha mantida.`);
} else {
  const senha = randomBytes(9).toString("base64url");
  const { data, error } = await db.auth.admin.createUser({ email, password: senha, email_confirm: true });
  if (error) throw error;
  id = data.user.id;
  resumo.push(`- Login criado: **${email}**`, `- Senha provisória: \`${senha}\` (troque em Painel > Conta e apague esta execução)`);
}
const { error: erroPerfil } = await db.from("perfis").upsert({ id, nome, papel: "admin" });
if (erroPerfil) throw erroPerfil;

if (canal) {
  const { data: existe } = await db.from("canais").select("id").eq("nome", canal).maybeSingle();
  if (existe && atualizar === "true") {
    const t = lerTemplate(arquivo);
    const { error } = await db.from("canais").update({ template: t, template_slug: t.slug }).eq("id", existe.id);
    if (error) throw error;
    resumo.push(`- Canal "${canal}": template atualizado a partir de ${arquivo} (edições feitas no painel foram substituídas).`);
  } else if (existe) resumo.push(`- Canal "${canal}" já existia (template mantido).`);
  else {
    const t = lerTemplate(arquivo);
    const { error } = await db.from("canais").insert({ nome: canal, template_slug: t.slug, template: t });
    if (error) throw error;
    resumo.push(`- Canal "${canal}" criado com o template ${t.slug}. Conecte o YouTube em Painel > Canais.`);
  }
}

const texto = resumo.join("\n");
if (process.env.GITHUB_STEP_SUMMARY) fs.appendFileSync(process.env.GITHUB_STEP_SUMMARY, `${texto}\n`);
else console.log(texto);
console.log("Configuração concluída.");
