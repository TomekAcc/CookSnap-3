"""Puts a screen (a real iPhone screenshot cleaned by clean_iphone.py, or a capture from capture.js / capture-batch.js) into a phone and
puts the phone on a store slide template (green background + caption), 1290 x 2796.

    python compose.py <template-slide.jpg> <screen.png> <out.jpg> [--scale 1.10] [--top 530]

The template only supplies the background and the caption; its own (old, smaller) phone is covered. The phone is drawn here: a navy
ring around the screen shape saved in frame-mask.png, Dynamic Island, home indicator and side buttons (generic shapes, no brand marks).
It is --scale times the size of the original phone, and its top edge sits at y = --top (the caption ends near y = 490), so it runs off the
bottom of the slide like a phone held in front of the page. Keep the templates in tools/templates/ (they have the old phone in them).
"""
import argparse
import os
import numpy as np
from PIL import Image, ImageDraw
from scipy import ndimage as ndi

ap = argparse.ArgumentParser()
ap.add_argument('template'); ap.add_argument('screen'); ap.add_argument('out')
ap.add_argument('--scale', type=float, default=1.10)
ap.add_argument('--top', type=float, default=530)
args = ap.parse_args()

HERE = os.path.dirname(os.path.abspath(__file__))
NAVY = (15, 23, 42)
FRAME = 19                                       # ring thickness in slide pixels of the ORIGINAL phone
SS = 2                                           # supersampling for smooth edges
tpl = Image.open(args.template).convert('RGB')
W, H = tpl.size
inner0 = np.asarray(Image.open(os.path.join(HERE, 'frame-mask.png')).convert('L')) > 127   # the screen shape of the ORIGINAL phone
assert inner0.shape == (H, W), 'frame-mask.png does not match the template size'
ys, xs = np.where(inner0)
x0, x1, y0, y1 = xs.min(), xs.max() + 1, ys.min(), ys.max() + 1
S = args.scale
ax = (x0 + x1) / 2.0                             # the phone is scaled about its horizontal centre and its top edge
ay = y0 - FRAME
X = lambda x: ax + (x - ax) * S
Y = lambda y: args.top + (y - ay) * S

# --- the screen shape and the ring, at SS x resolution, then reduced (soft edges)
m_img = Image.fromarray((inner0 * 255).astype(np.uint8), 'L').resize((W * SS, H * SS), Image.NEAREST)
a_ = 1.0 / S
coeffs = (a_, 0, (ax - ax * a_) * SS * 0 + (ax * SS - ax * SS * a_), 0, a_, (ay * SS - args.top * SS * a_))
inner = np.asarray(m_img.transform((W * SS, H * SS), Image.AFFINE, coeffs, resample=Image.BICUBIC)) > 127
dist = ndi.distance_transform_edt(~inner)
ring_a = np.clip(FRAME * S * SS + 0.5 - dist, 0, 1)
ring_a[inner] = 1.0                              # solid under the screen too (the screen is pasted over it)
to1x = lambda arr: Image.fromarray((arr * 255).astype(np.uint8), 'L').resize((W, H), Image.LANCZOS)
ring_alpha = to1x(ring_a)
inner_alpha = to1x(inner.astype(float))

# --- screen content, scaled to the screen width and pinned to its top
x0n, x1n = X(x0), X(x1)
y0n, y1n = Y(y0), Y(y1)
wn = int(round(x1n - x0n))
cap = Image.open(args.screen).convert('RGB')
cap = cap.resize((wn, int(round(cap.height * wn / cap.width))), Image.LANCZOS)
content = Image.new('RGB', (W, H), (245, 245, 247))
content.paste(cap, (int(round(x0n)), int(round(y0n))))

phone = Image.new('RGBA', (W, H), (0, 0, 0, 0))
phone.paste(Image.new('RGBA', (W, H), NAVY + (255,)), (0, 0), ring_alpha)
phone.paste(content.convert('RGBA'), (0, 0), inner_alpha)

# --- Dynamic Island, home indicator, side buttons
ov = Image.new('RGBA', (W * 3, H * 3), (0, 0, 0, 0))
d = ImageDraw.Draw(ov)
ppt = (x1n - x0n) / 430.0                        # slide pixels per phone point
cx = (x0n + x1n) / 2
box = lambda a, b, c, e, r, fill: d.rounded_rectangle((a * 3, b * 3, c * 3, e * 3), radius=r * 3, fill=fill)
box(cx - 63 * ppt, y0n + 11 * ppt, cx + 63 * ppt, y0n + 48 * ppt, 18.5 * ppt, (0, 0, 0, 255))        # Dynamic Island 126 x 37 pt
box(cx - 67 * ppt, y1n - 13 * ppt, cx + 67 * ppt, y1n - 8 * ppt, 2.5 * ppt, NAVY + (235,))           # home indicator 134 x 5 pt
xl, xr = x0n - FRAME * S, x1n + FRAME * S                                                            # outer edge of the ring
for a, b in ((1000, 1090), (1180, 1340), (1385, 1545)):                                              # action, volume up, volume down
    box(xl - 10 * S, Y(a), xl + 4 * S, Y(b), 5 * S, NAVY + (255,))
box(xr - 4 * S, Y(1250), xr + 10 * S, Y(1470), 5 * S, NAVY + (255,))                                 # power
ov = ov.resize((W, H), Image.LANCZOS)
phone = Image.alpha_composite(phone, ov)

# --- the old phone in the template must be completely covered
old = ndi.binary_dilation(inner0, iterations=FRAME + 12)
covered = np.asarray(phone)[:, :, 3] > 200
left = old & ~covered
assert left.sum() == 0, f'{left.sum()} pixels of the template phone are not covered; lower --top or raise --scale'

out = Image.alpha_composite(tpl.convert('RGBA'), phone).convert('RGB')
out.save(args.out, quality=93, subsampling=0)
print('phone', round(x0n), round(y0n), round(x1n), round(y1n), 'scale', S, 'top', args.top, '->', args.out)
