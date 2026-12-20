-- Consumo detalhado de cada API (tokens, caracteres, neurons, unidades de quota).
alter table custos add column if not exists tokens_entrada integer;
alter table custos add column if not exists tokens_saida integer;
alter table custos add column if not exists quantidade numeric(14, 2);
alter table custos add column if not exists unidade text;
