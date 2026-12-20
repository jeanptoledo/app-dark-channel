-- Progresso da produção para a barra do painel: { etapa, pct, inicio, atualizado }.
alter table videos add column if not exists progresso jsonb;
