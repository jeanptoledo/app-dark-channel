-- Clipes animados (Higgsfield) por vídeo: null = segue o template; true/false = escolha no painel.
alter table videos add column if not exists clipes boolean;
-- Brasil Enigmático: liga os clipes no template (3 por vídeo, gancho e clímax), se ainda não configurado.
update canais
  set template = jsonb_set(template, '{visual,clipes}', '{"ativo": true, "quantidade": 3, "modelo": "wan/v2.7/image-to-video", "segundos": 5, "resolucao": "1080p", "movimento": "subtle cinematic motion, slow camera push in, natural gentle movement, historical documentary, no text", "usd_por_clipe": 0.5}'::jsonb)
  where template_slug = 'brasil-enigmatico' and template #> '{visual,clipes}' is null;
