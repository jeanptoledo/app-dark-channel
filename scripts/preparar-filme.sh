#!/usr/bin/env bash
# Corta um trecho de filmagem real e o transforma em quadros para uma cena (comum/filme.js). O som original não entra.
# uso: preparar-filme.sh ARQUIVO INICIO SEGUNDOS PASTA NOME [FPS]
# Antes: conferir a licença (precisa permitir monetizar) e anotar autor, ano e lugar para o crédito na tela.
set -euo pipefail
arq=$1; ini=$2; seg=$3; pasta=$4; nome=$5; fps=${6:-15}
mkdir -p "$pasta"
ffmpeg -y -loglevel error -ss "$ini" -t "$seg" -i "$arq" -an -vf "fps=$fps,scale=1280:720:force_original_aspect_ratio=increase,crop=1280:720" -c:v libwebp -quality 72 "$pasta/$nome-%03d.webp"
echo "$nome: $(ls "$pasta/$nome"-*.webp | wc -l) quadros, $(cat "$pasta/$nome"-*.webp | wc -c | awk '{printf "%.1f MB",$1/1048576}')"
