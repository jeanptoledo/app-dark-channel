#!/usr/bin/env bash
# Descobre como conectar no Postgres do Supabase a partir do que estiver nos segredos:
# - SUPABASE_DB_URL com a URI completa (postgresql://...), ou
# - só a senha do banco (em SUPABASE_DB_URL, SUPABASE_DB_PASSWORD ou DATABASE_PASSWORD): aí testa os poolers de cada região.
# Grava as variáveis PG* em $GITHUB_ENV (ou imprime "export ..." fora do Actions). Nunca mostra a senha.
set -euo pipefail

saida() { if [ -n "${GITHUB_ENV:-}" ]; then echo "$1=$2" >> "$GITHUB_ENV"; else echo "export $1='$2'"; fi; }

valor="${SUPABASE_DB_URL:-}"
if [[ "$valor" == postgres://* || "$valor" == postgresql://* ]]; then
  if psql "$valor" -tAc "select 1" >/dev/null 2>&1; then saida PGURI "$valor"; echo "Conectado pela URI."; exit 0; fi
  echo "A URI em SUPABASE_DB_URL não conectou (confira se trocou [YOUR-PASSWORD] pela senha)."; exit 1
fi

senha="${valor:-${SUPABASE_DB_PASSWORD:-${DATABASE_PASSWORD:-}}}"
if [ -z "$senha" ]; then echo "Nenhum segredo com a senha do banco (SUPABASE_DB_URL, SUPABASE_DB_PASSWORD ou DATABASE_PASSWORD)."; exit 1; fi
[ -n "${GITHUB_ENV:-}" ] && echo "::add-mask::$senha"

ref=$(echo "${NEXT_PUBLIC_SUPABASE_URL:?Falta NEXT_PUBLIC_SUPABASE_URL}" | sed -E 's#https?://([^.]+)\..*#\1#')
export PGUSER="postgres.$ref" PGPASSWORD="$senha" PGDATABASE=postgres PGPORT=5432 PGSSLMODE=require PGCONNECT_TIMEOUT=6
for regiao in sa-east-1 us-east-1 us-east-2 us-west-1 us-west-2 ca-central-1 eu-west-1 eu-west-2 eu-west-3 eu-central-1 eu-central-2 eu-north-1 ap-south-1 ap-southeast-1 ap-southeast-2 ap-northeast-1 ap-northeast-2; do
  for prefixo in aws-0 aws-1; do
    host="$prefixo-$regiao.pooler.supabase.com"
    if erro=$(PGHOST="$host" psql -tAc "select 1" 2>&1 >/dev/null); then
      echo "Conectado em $host"
      saida PGHOST "$host"; saida PGUSER "$PGUSER"; saida PGPASSWORD "$senha"; saida PGDATABASE postgres; saida PGPORT 5432; saida PGSSLMODE require
      exit 0
    fi
    if echo "$erro" | grep -qi "password authentication failed"; then echo "Achei o banco em $host, mas a senha está errada."; exit 1; fi
  done
done
echo "Não achei o banco em nenhuma região. Use a URI completa do botão Connect (aba Direct → Session pooler) em SUPABASE_DB_URL."
exit 1
