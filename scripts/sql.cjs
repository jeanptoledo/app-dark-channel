// Roda SQL no banco do Supabase (migrações, seed, consultas). Usa DATABASE_PASSWORD do .env.
// Uso: node scripts/sql.cjs supabase/migrations/0001_inicial.sql   |   node scripts/sql.cjs -c "select ..."
// Executa numa transação, com a senha do .env (não imprime a senha). Conexão em scripts/conexao.cjs.
const fs = require("fs");
const { conectar } = require("./conexao.cjs");
const sql = process.argv[2] === "-c" ? process.argv[3] : fs.readFileSync(process.argv[2], "utf8");
(async () => {
  const c = conectar();
  await c.connect();
  try {
    await c.query("begin");
    const r = await c.query(sql);
    await c.query("commit");
    for (const x of [].concat(r)) if (x.rows?.length) console.table(x.rows);
    console.log("OK");
  } catch (err) { await c.query("rollback"); console.log("ERRO:", err.message, err.position ? "pos " + err.position : ""); process.exitCode = 1; }
  await c.end();
})();
