-- 20/12/2026: padrão de miniatura da marca Brasil Enigmático (moldura, fonte Anton, cores e 3 variações A/B).
-- Só acrescenta se o canal ainda não tem moldura configurada.
update canais
  set template = jsonb_set(
    template, '{capa}',
    coalesce(template -> 'capa', '{}'::jsonb) || jsonb_build_object(
      'moldura', 'marca/brasil-enigmatico/miniatura-moldura.png',
      'fonte', 'marca/fontes/Anton-Regular.ttf',
      'cor_texto', '#ECE3CF',
      'cor_destaque', '#E0B84A',
      'variacoes', 3,
      'texto_max_palavras', 4))
  where template_slug = 'brasil-enigmatico'
    and coalesce(template #>> '{capa,moldura}', '') = '';
