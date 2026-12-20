-- 20/12/2026: imagens de IA do Brasil Enigmático em estilo de pintura histórica (as reais vêm do acervo).
-- Só troca se o estilo ainda for o original (não apaga edições feitas no painel).
update canais
  set template = jsonb_set(template, '{visual,estilo}', to_jsonb('oil painting in the style of 19th century Brazilian historical painters, visible brush strokes, aged canvas texture, deep forest greens and old gold tones, dramatic chiaroscuro light, historical atmosphere, highly detailed, no text, no watermark'::text))
  where template_slug = 'brasil-enigmatico'
    and template #>> '{visual,estilo}' like 'cinematic documentary still, Brazilian landscapes%';
