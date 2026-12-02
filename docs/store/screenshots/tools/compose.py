"""Puts a screen (a real iPhone screenshot cleaned by clean_iphone.py, or a capture from capture-batch.js) into an iPhone-shaped phone
and puts the phone on a store slide template (green background + caption), 1290 x 2796.

    python compose.py <template-slide.jpg> <screen.png|jpg> <out.jpg> [--screen-width 1060] [--top 455] [--shift 70]

The screen must have the proportions of a real iPhone 16 Pro screen (1206 x 2622); nothing is stretched. The phone is drawn here with the
proportions of a real iPhone 16 Pro Max: a thin black bezel, a dark titanium frame with a lighter edge, a screen corner radius of 55 pt
(on a 402 pt wide screen), the Dynamic Island (126 x 37 pt, 11 pt from the top) and the side buttons (generic shapes, no brand marks).
The Dynamic Island and the home indicator are drawn here (an iOS screenshot has neither).

The template supplies the background and the caption only. Its caption is moved up by --shift pixels to make room, and its own old
phone (still in the template) is covered by the new one, which is checked. Keep the templates in tools/templates/.
"""
import argparse
import os
import numpy as np
from PIL import Image, ImageDraw
from scipy import ndimage as ndi

ap = argparse.ArgumentParser()
ap.add_argument('template'); ap.add_argument('screen'); ap.add_argument('out')
ap.add_argument('--screen-width', type=float, default=1060)   # width of the screen on the slide, in slide pixels
ap.add_argument('--top', type=float, default=455)             # y of the phone's top edge
ap.add_argument('--shift', type=int, default=70)              # how far the template's caption moves up
args = ap.parse_args()

HERE = os.path.dirname(os.path.abspath(__file__))
SS = 3                                                         # supersampling for smooth edges
tpl = Image.open(args.template).convert('RGB')
W, H = tpl.size

# --- the template: caption moved up; the old phone's mask moves with it
if args.shift:
    shifted = tpl.copy()
    shifted.paste(tpl.crop((0, args.shift, W, H)), (0, 0))
    tpl = shifted
old_inner = np.asarray(Image.open(os.path.join(HERE, 'frame-mask.png')).convert('L')) > 127
assert old_inner.shape == (H, W), 'frame-mask.png does not match the template size'
old_inner = np.roll(old_inner, -args.shift, axis=0)
old_inner[H - args.shift:] = False

# --- geometry of the new phone (all in slide pixels)
Ws = args.screen_width
ppt = Ws / 402.0                                               # slide pixels per phone point
Hs = Ws * 2622 / 1206.0                                        # screen height at the real screen proportions
BEZEL, FRAME = 7.5 * ppt, 3.2 * ppt                            # black bezel and titanium frame, measured on a real iPhone 16 Pro Max
R = 55 * ppt                                                   # screen corner radius
x0 = (W - Ws) / 2.0
y0 = args.top + BEZEL + FRAME
x1, y1 = x0 + Ws, y0 + Hs

screen = Image.open(args.screen).convert('RGB')
ratio = screen.height / screen.width
assert abs(ratio / (2622 / 1206.0) - 1) < 0.02, f'screen is {screen.width} x {screen.height}; it must have the proportions of 1206 x 2622'
screen = screen.resize((int(round(Ws)), int(round(Hs))), Image.LANCZOS)

big = lambda v: v * SS
def rrect(draw, box, radius, fill):
    draw.rounded_rectangle([big(v) for v in box], radius=big(radius), fill=fill)

# --- body at supersampled resolution: frame (with a lighter outer edge), bezel, then the screen's mask
body = Image.new('RGBA', (W * SS, H * SS), (0, 0, 0, 0))
d = ImageDraw.Draw(body)
ox0, oy0, ox1, oy1 = x0 - BEZEL - FRAME, y0 - BEZEL - FRAME, x1 + BEZEL + FRAME, y1 + BEZEL + FRAME
EDGE = 1.6 * ppt                                               # the bright rim of the titanium frame
rrect(d, (ox0, oy0, ox1, oy1), R + BEZEL + FRAME, (104, 106, 112, 255))
rrect(d, (ox0 + EDGE, oy0 + EDGE, ox1 - EDGE, oy1 - EDGE), R + BEZEL + FRAME - EDGE, (40, 42, 46, 255))
rrect(d, (x0 - BEZEL, y0 - BEZEL, x1 + BEZEL, y1 + BEZEL), R + BEZEL, (0, 0, 0, 255))
# side buttons: left = action button, volume up, volume down; right = power (they sit behind the frame's outer edge)
def button(left, ya, yb):
    bx = ox0 - 3.2 * ppt if left else ox1 - 0.4 * ppt
    rrect(d, (bx, oy0 + ya * (oy1 - oy0), bx + 3.6 * ppt, oy0 + yb * (oy1 - oy0)), 1.6 * ppt, (62, 64, 69, 255))
button(True, 0.115, 0.145); button(True, 0.175, 0.235); button(True, 0.255, 0.315); button(False, 0.205, 0.300)
# redraw the frame over the buttons' inner ends so they look attached
rrect(d, (ox0, oy0, ox1, oy1), R + BEZEL + FRAME, (104, 106, 112, 255))
rrect(d, (ox0 + EDGE, oy0 + EDGE, ox1 - EDGE, oy1 - EDGE), R + BEZEL + FRAME - EDGE, (40, 42, 46, 255))
rrect(d, (x0 - BEZEL, y0 - BEZEL, x1 + BEZEL, y1 + BEZEL), R + BEZEL, (0, 0, 0, 255))
body = body.resize((W, H), Image.LANCZOS)

mask = Image.new('L', (W * SS, H * SS), 0)
rrect(ImageDraw.Draw(mask), (x0, y0, x1, y1), R, 255)
mask = mask.resize((W, H), Image.LANCZOS)

content = Image.new('RGB', (W, H), (245, 245, 247))
content.paste(screen, (int(round(x0)), int(round(y0))))
phone = body.copy()
phone.paste(content.convert('RGBA'), (0, 0), mask)

# --- Dynamic Island and home indicator (iOS screenshots contain neither)
ov = Image.new('RGBA', (W * SS, H * SS), (0, 0, 0, 0))
cx = (x0 + x1) / 2
rrect(ImageDraw.Draw(ov), (cx - 63 * ppt, y0 + 11 * ppt, cx + 63 * ppt, y0 + 48 * ppt), 18.5 * ppt, (0, 0, 0, 255))
rrect(ImageDraw.Draw(ov), (cx - 67 * ppt, y1 - 13 * ppt, cx + 67 * ppt, y1 - 8 * ppt), 2.5 * ppt, (0, 0, 0, 235))
phone = Image.alpha_composite(phone, ov.resize((W, H), Image.LANCZOS))

# --- the old phone in the template must be completely covered
covered = np.asarray(phone)[:, :, 3] > 200
left = ndi.binary_dilation(old_inner, iterations=40) & ~covered
assert left.sum() == 0, f'{left.sum()} pixels of the template phone are not covered; make the phone wider or move it up'

out = Image.alpha_composite(tpl.convert('RGBA'), phone).convert('RGB')
out.save(args.out, quality=93, subsampling=0)
print('phone x', round(ox0), round(ox1), 'y', round(oy0), round(oy1), 'screen', round(Ws), 'x', round(Hs), '->', args.out)
