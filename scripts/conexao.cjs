// Conexão direta ao Postgres do Supabase para os scripts (migrações, seed, testes de acesso).
// TLS com verificação do certificado: baixe o certificado raiz do Supabase em
// Project Settings > Database > SSL Configuration > "Download certificate" e salve em supabase/prod-ca-2021.crt
// (ou aponte DATABASE_CA no .env). Sem ele a conexão é recusada, para a senha não ir a um servidor falso.
const fs = require("fs");
const { Client } = require("pg");

function lerEnv() {
  const e = {};
  for (const l of fs.readFileSync(".env", "utf8").split(/\r?\n/)) {
    const m = l.match(/^\s*(\w+)\s*=\s*(.*)$/);
    if (m) { let v = m[2].trim(); if (/^(['"]).*\1$/.test(v)) v = v.slice(1, -1); e[m[1]] = v; }
  }
  return e;
}

function conectar() {
  const e = lerEnv();
  const caminhoCa = e.DATABASE_CA ?? "supabase/prod-ca-2021.crt";
  if (!fs.existsSync(caminhoCa)) {
    throw new Error(`Falta o certificado do Supabase em ${caminhoCa} (Project Settings > Database > SSL Configuration > Download certificate).`);
  }
  const host = e.DATABASE_HOST ?? "aws-0-us-east-1.pooler.supabase.com";
  return new Client({
    host,
    port: 5432,
    user: `postgres.${new URL(e.NEXT_PUBLIC_SUPABASE_URL).hostname.split(".")[0]}`,
    password: e.DATABASE_PASSWORD,
    database: "postgres",
    ssl: { ca: fs.readFileSync(caminhoCa, "utf8"), rejectUnauthorized: true, servername: host },
  });
}

module.exports = { conectar };
