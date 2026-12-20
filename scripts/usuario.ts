/**
 * Cria (ou recria a senha de) um login de admin do painel.
 * Uso: npm run usuario -- email@exemplo.com "Seu nome"
 */
import { randomBytes } from "node:crypto";
import { supabaseServico } from "../src/lib/core/banco";

const [email, nome = ""] = process.argv.slice(2);
if (!email) {
  console.log('Uso: npm run usuario -- email@exemplo.com "Seu nome"');
  process.exit(1);
}
const db = supabaseServico();
const senha = randomBytes(9).toString("base64url");
const { data: lista } = await db.auth.admin.listUsers({ perPage: 1000 });
let id = lista?.users.find((u) => u.email?.toLowerCase() === email.toLowerCase())?.id;
if (id) {
  const { error } = await db.auth.admin.updateUserById(id, { password: senha });
  if (error) throw error;
} else {
  const { data, error } = await db.auth.admin.createUser({ email, password: senha, email_confirm: true });
  if (error) throw error;
  id = data.user.id;
}
const { error } = await db.from("perfis").upsert({ id, nome, papel: "admin" });
if (error) throw error;
console.log(`Login pronto: ${email}\nSenha: ${senha}\n(guarde a senha; rode de novo para gerar outra)`);
