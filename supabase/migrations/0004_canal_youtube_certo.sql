-- 20/12/2026: fixa o canal do YouTube esperado do Brasil Enigmático (@BrasilEnigmatico).
-- Com isso o app recusa conectar, enviar ou publicar em outro canal. Não apaga nada.
update canais
  set template = jsonb_set(template, '{identidade,youtube_canal_id}', '"UCfhI0OXjQg-E_nk_r_WM5Gg"')
  where template_slug = 'brasil-enigmatico'
    and coalesce(template #>> '{identidade,youtube_canal_id}', '') = '';
