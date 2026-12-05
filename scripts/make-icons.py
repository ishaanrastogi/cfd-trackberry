# Builds all app icons from the CFD CREW badge PNG (1024x1024, ring centred).
# Usage: python3 scripts/make-icons.py path/to/CFD_Logo.png public
import sys
from PIL import Image, ImageDraw
src, out = sys.argv[1], sys.argv[2]
im = Image.open(src).convert('RGBA')
W = im.size[0]; S = 4
mask = Image.new('L', (W*S, W*S), 0)
cx = cy = 511.5*S; r = 500.5*S
ImageDraw.Draw(mask).ellipse((cx-r, cy-r, cx+r, cy+r), fill=255)
mask = mask.resize((W, W), Image.LANCZOS)
im.putalpha(mask)
bbox = mask.getbbox(); im = im.crop(bbox)
def sized(n): return im.resize((n, n), Image.LANCZOS)
sized(192).save(f'{out}/icons/icon-192.png', optimize=True)
sized(512).save(f'{out}/icons/icon-512.png', optimize=True)
sized(256).save(f'{out}/logo.webp', quality=90)
sized(256).save(f'{out}/logo-256.png', optimize=True)
for n, name, pad in [(512, 'icons/icon-maskable-512.png', 0.80), (180, 'icons/apple-touch-icon.png', 0.88)]:
    bg = Image.new('RGBA', (n, n), (11, 11, 12, 255)); k = int(n*pad)
    bg.alpha_composite(sized(k), ((n-k)//2, (n-k)//2)); bg.convert('RGB').save(f'{out}/{name}', optimize=True)
sized(64).save(f'{out}/favicon.ico', sizes=[(16,16),(32,32),(48,48),(64,64)])
sized(32).save(f'{out}/favicon-32.png')
