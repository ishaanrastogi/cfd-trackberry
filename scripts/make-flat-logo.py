# Builds the flat TRACKBERRY logo files (top bar and Settings > About) from the TRACKBERRY speedometer logo PNG (1536x1024).
# The glow is removed so the logo stays sharp at small sizes and works on light backgrounds.
# Usage: python3 scripts/make-flat-logo.py path/to/Trackberry_Speedometer_Logo.png public
import sys
import numpy as np
from PIL import Image

src, out = sys.argv[1], sys.argv[2]
PINK, WHITE, GREY = (255, 0, 80), (255, 255, 255), (112, 112, 112)
INK, INK_GREY = (13, 13, 15), (138, 141, 148)

art = Image.open(src).convert('RGBA')
flat = Image.new('RGBA', art.size, (0, 0, 0, 255))
flat.alpha_composite(art)
S = 2
px = np.asarray(flat.convert('RGB').resize((art.width * S, art.height * S), Image.LANCZOS)).astype(np.float32)
r, g = px[..., 0], px[..., 1]
yy, xx = np.mgrid[0:px.shape[0], 0:px.shape[1]]
pink = (r - g) > 0.5 * r
grey = ~pink & (yy < 464 * S) & (xx < 726 * S)  # the unlit part of the gauge
# How much of each pixel is solid logo; the glow is dimmer than the shapes and drops to 0.
solid = np.where(grey, g / 82, r / 255)
cover = np.clip((solid - 0.62) / 0.3, 0, 1)


def paint(white, unlit):
    rgb = np.empty(px.shape, np.uint8)
    rgb[:] = white
    rgb[grey] = unlit
    rgb[pink] = PINK
    return Image.fromarray(np.dstack([rgb, (cover * 255).astype(np.uint8)]), 'RGBA')


dark, light = paint(WHITE, GREY), paint(INK, INK_GREY)
box = dark.getchannel('A').point(lambda a: 255 if a > 40 else 0).getbbox()
print('logo box', [v / S for v in box])
w, h = box[2] - box[0], box[3] - box[1]
size = (960, round(960 * h / w))
print('logo size', size)
dark.crop(box).resize(size, Image.LANCZOS).save(f'{out}/trackberry-flat-dark.webp', quality=92, method=6)
light.crop(box).resize(size, Image.LANCZOS).save(f'{out}/trackberry-flat-light.webp', quality=92, method=6)
