-- Dark Studio: canais, pautas, vídeos, fila de tarefas e custos.
-- Rodar: node scripts/sql.cjs supabase/migrations/0001_inicial.sql

-- ---------------------------------------------------------------- Quem acessa o painel
create table if not exists perfis (
  id uuid primary key references auth.users (id) on delete cascade,
  nome text not null default '',
  papel text not null default 'admin' check (papel in ('admin')),
  criado_em timestamptz not null default now()
);

create or replace function eh_admin() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from perfis where id = auth.uid() and papel = 'admin');
$$;

-- ---------------------------------------------------------------- Canais (um por template)
create table if not exists canais (
  id uuid primary key default gen_random_uuid(),
  nome text not null,
  template_slug text not null,
  template jsonb not null,           -- cópia validada do YAML; editar aqui muda o canal
  youtube_canal_id text,
  youtube_canal_nome text,
  ativo boolean not null default true,
  criado_em timestamptz not null default now()
);

-- Token do YouTube fica numa tabela sem nenhuma regra de acesso: só o servidor (chave secreta) lê.
create table if not exists canais_segredos (
  canal_id uuid primary key references canais (id) on delete cascade,
  youtube_refresh_token text,
  atualizado_em timestamptz not null default now()
);

-- ---------------------------------------------------------------- Pautas
create table if not exists ideias (
  id uuid primary key default gen_random_uuid(),
  canal_id uuid not null references canais (id) on delete cascade,
  titulo text not null,
  pergunta_central text not null default '',
  resumo text not null default '',
  termos_de_busca text[] not null default '{}',
  pontuacao int not null default 5,
  motivo text not null default '',
  status text not null default 'nova' check (status in ('nova', 'aprovada', 'descartada')),
  criado_em timestamptz not null default now()
);
create index if not exists ideias_canal_status on ideias (canal_id, status);

-- ---------------------------------------------------------------- Vídeos
create table if not exists videos (
  id uuid primary key default gen_random_uuid(),
  canal_id uuid not null references canais (id) on delete cascade,
  ideia_id uuid references ideias (id) on delete set null,
  titulo text not null,
  status text not null default 'pesquisando' check (status in (
    'pesquisando',          -- worker escrevendo o roteiro
    'aguardando_roteiro',   -- você aprova o roteiro
    'produzindo',           -- voz, imagens, montagem, upload privado
    'aguardando_ok',        -- você assiste no YouTube (privado) e dá o OK final
    'publicando',
    'agendado',
    'publicado',
    'rejeitado',
    'erro'
  )),
  roteiro jsonb,
  checagem jsonb,
  versao_roteiro int not null default 0,
  nota_revisao text,
  metadados jsonb,
  capa_caminho text,
  duracao_seg numeric,
  youtube_video_id text,
  publicar_em timestamptz,
  erro text,
  criado_em timestamptz not null default now(),
  atualizado_em timestamptz not null default now()
);
create index if not exists videos_canal_status on videos (canal_id, status);

create or replace function tocar_atualizado_em() returns trigger language plpgsql as $$
begin new.atualizado_em = now(); return new; end $$;
drop trigger if exists videos_atualizado on videos;
create trigger videos_atualizado before update on videos for each row execute function tocar_atualizado_em();

-- ---------------------------------------------------------------- Custos de API
create table if not exists custos (
  id bigint generated always as identity primary key,
  canal_id uuid references canais (id) on delete cascade,
  video_id uuid references videos (id) on delete set null,
  provedor text not null,
  item text not null,
  usd numeric(12, 6) not null default 0,
  criado_em timestamptz not null default now()
);
create index if not exists custos_video on custos (video_id);

-- ---------------------------------------------------------------- Fila de tarefas do worker
create table if not exists tarefas (
  id bigint generated always as identity primary key,
  tipo text not null check (tipo in ('gerar_ideias', 'roteiro', 'producao', 'publicar')),
  canal_id uuid references canais (id) on delete cascade,
  video_id uuid references videos (id) on delete cascade,
  status text not null default 'pendente' check (status in ('pendente', 'rodando', 'feita', 'falhou')),
  tentativas int not null default 0,
  max_tentativas int not null default 3,
  executar_apos timestamptz not null default now(),
  travada_ate timestamptz,
  erro text,
  criado_em timestamptz not null default now(),
  atualizado_em timestamptz not null default now()
);
create index if not exists tarefas_fila on tarefas (status, executar_apos);

/** O worker pega uma tarefa por vez. Tarefa "rodando" cujo prazo venceu (worker caiu) volta para a fila. */
create or replace function pegar_tarefa(trava_minutos int default 90) returns setof tarefas
language sql security definer set search_path = public as $$
  update tarefas set status = 'rodando', tentativas = tentativas + 1,
         travada_ate = now() + make_interval(mins => trava_minutos), atualizado_em = now()
  where id = (
    select id from tarefas
    where (status = 'pendente' and executar_apos <= now())
       or (status = 'rodando' and travada_ate < now())
    order by executar_apos, id
    for update skip locked
    limit 1
  )
  returning *;
$$;
revoke execute on function pegar_tarefa(int) from public, anon, authenticated;

-- ---------------------------------------------------------------- Regras de acesso (RLS)
alter table perfis enable row level security;
alter table canais enable row level security;
alter table canais_segredos enable row level security;
alter table ideias enable row level security;
alter table videos enable row level security;
alter table custos enable row level security;
alter table tarefas enable row level security;

drop policy if exists "perfil próprio" on perfis;
create policy "perfil próprio" on perfis for select using (id = auth.uid());

do $$
declare t text;
begin
  foreach t in array array['canais', 'ideias', 'videos', 'custos', 'tarefas'] loop
    execute format('drop policy if exists "admin lê" on %I', t);
    execute format('create policy "admin lê" on %I for select using (eh_admin())', t);
  end loop;
end $$;
-- Escritas passam pelo servidor (ações do painel e worker), que confere o login antes.

-- ---------------------------------------------------------------- Capas (Storage privado)
insert into storage.buckets (id, name, public) values ('capas', 'capas', false) on conflict (id) do nothing;
