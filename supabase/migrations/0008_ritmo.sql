-- 20/12/2026: ritmo mais dinâmico no Brasil Enigmático (cenas de ~7 s, narração um pouco mais rápida).
-- Só troca valores que ainda estão no padrão antigo.
update canais set template = jsonb_set(template, '{formato,segundos_por_cena}', '7')
  where template_slug = 'brasil-enigmatico' and (template #>> '{formato,segundos_por_cena}')::numeric = 14;
update canais set template = jsonb_set(template, '{formato,palavras_por_minuto}', '155')
  where template_slug = 'brasil-enigmatico' and (template #>> '{formato,palavras_por_minuto}')::numeric = 145;
update canais set template = jsonb_set(template, '{voz,velocidade}', '1.08')
  where template_slug = 'brasil-enigmatico' and (template #>> '{voz,velocidade}')::numeric = 1;
