#!/usr/bin/env bash
# Regenerates PNG/ICO icons from the SVG sources using headless Chrome (or ImageMagick fallback).
set -euo pipefail
cd "$(dirname "$0")/.."
render() { # svg size out
  local svg="$1" size="$2" out="$3"
  if command -v google-chrome >/dev/null; then
    local html; html="$(mktemp --suffix=.html)"
    printf '<html><body style="margin:0;background:transparent"><img src="file://%s" width="%s" height="%s"></body></html>' "$PWD/$svg" "$size" "$size" > "$html"
    google-chrome --headless=new --disable-gpu --hide-scrollbars --default-background-color=00000000 --window-size="$size,$size" --screenshot="$out" "file://$html" >/dev/null 2>&1
    rm -f "$html"
  else
    convert -background none -density 384 "$svg" -resize "${size}x${size}" "$out"
  fi
}
render public/favicon.svg 192 public/icons/icon-192.png
render public/favicon.svg 512 public/icons/icon-512.png
render public/icons/icon-maskable.svg 512 public/icons/icon-maskable-512.png
render public/icons/icon-maskable.svg 180 public/icons/apple-touch-icon.png
render public/favicon.svg 32 /tmp/hct-fav32.png
render public/favicon.svg 16 /tmp/hct-fav16.png
convert /tmp/hct-fav16.png /tmp/hct-fav32.png public/favicon.ico
echo "Icons generated."
