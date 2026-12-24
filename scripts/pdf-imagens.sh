#!/usr/bin/env bash
# Extrai as fotos de um PDF de artigo (licença livre) e mostra no log: lista, folha de contato (B64) ou uma imagem inteira.
# Uso: scripts/pdf-imagens.sh URL [número da imagem]
set -euo pipefail
d=$(mktemp -d); cd "$d"
which pdfimages > /dev/null && which ffmpeg > /dev/null || { sudo apt-get update -qq; sudo apt-get install -y -qq poppler-utils ffmpeg > /dev/null; }
curl -sSfL -A "Mozilla/5.0 (compatible; DarkStudioBot/1.0)" -o a.pdf "$1"
pdfimages -png a.pdf im
k=0; mkdir g
for f in im-*.png; do
  t=$(ffprobe -v error -select_streams v:0 -show_entries stream=width,height -of csv=p=0 "$f"); w=${t%,*}; h=${t#*,}
  [ "$w" -ge 500 ] && [ "$h" -ge 350 ] || continue
  k=$((k+1)); echo "FI $k $f $t"
  if [ -n "${2:-}" ]; then
    [ "$k" = "$2" ] && ffmpeg -y -loglevel error -i "$f" -vf "scale='min(1920,iw)':-2,format=yuvj420p" -q:v 3 um.jpg && base64 -w 3000 um.jpg | sed 's/^/B64 /'
  else
    ffmpeg -y -loglevel error -i "$f" -vf "scale=400:300:force_original_aspect_ratio=decrease,pad=400:300:(ow-iw)/2:(oh-ih)/2:gray,drawtext=text='$k':x=5:y=5:fontsize=26:fontcolor=yellow:box=1:boxcolor=black,format=rgb24" "$(printf 'g/%03d.png' "$k")"
  fi
done
if [ -z "${2:-}" ] && [ "$k" -gt 0 ]; then
  ffmpeg -y -loglevel error -i g/%03d.png -vf "tile=6x$(( (k+5)/6 ))" -frames:v 1 -q:v 5 folha.jpg
  base64 -w 3000 folha.jpg | sed 's/^/B64 /'
fi
