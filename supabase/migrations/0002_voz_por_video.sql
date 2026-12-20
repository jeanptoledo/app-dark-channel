-- Voz do narrador escolhida por vídeo (nome cadastrado em template.voz.vozes). Vazio = voz padrão do canal.
alter table videos add column if not exists voz text;
