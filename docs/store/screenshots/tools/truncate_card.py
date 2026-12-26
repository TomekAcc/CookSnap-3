"""Ends the "Detected Ingredients" card of a real scan screenshot (1206 x 2622, iPhone 16 Pro) after its last chip row that is not
touched by the floating "Generate AI Recipes" button, so no chip is cut off by the button.

    python truncate_card.py <screenshot.png> <out.png>

On a phone the card goes on behind the button and the user scrolls. For a store slide that looks like a mistake, so here the card ends
cleanly: its bottom border and rounded corners are drawn like the real ones (white fill, 3 px #F0F0F0 border, radius 48 px), the page
background shows below it, and the button is put back on top. Nothing else on the screen changes.
"""
import sys
import numpy as np
from PIL import Image, ImageDraw
from scipy import ndimage as ndi

src, out = sys.argv[1:3]
a = np.asarray(Image.open(src).convert('RGB')).astype(float)
H, W, _ = a.shape
assert (W, H) == (1206, 2622), 'expected a 1206 x 2622 iPhone screenshot'
BG = np.array([245, 245, 247.]); CHIP = np.array([245, 248, 251.]); GREEN = np.array([4, 120, 87.]); BORDER = np.array([240, 240, 240.])
CARD_X0, CARD_X1, RADIUS, BORDER_W = 60, 1146, 48, 3        # outer edges of the card in this screenshot (x1 exclusive)
NAV_TOP = 2326

# --- the floating button (solid green rounded bar just above the tab bar)
near = (np.abs(a - GREEN).sum(axis=2) < 10)
near[:2000] = False; near[NAV_TOP - 20:] = False
ys, xs = np.where(near)
btn_top, btn_bot = ys.min(), ys.max()

# --- chip rows: a column through the right part of the left-hand chips (no label there) is chip-coloured over each row's full height
col = a[:, 520]   # right of the label, left of the x button
rows, inrun = [], False
for y in range(940, btn_top):
    chip = np.abs(col[y] - CHIP).sum() < 12
    if chip and not inrun: start, inrun = y, True
    if not chip and inrun: rows.append((start, y - 1)); inrun = False
if inrun: rows.append((start, btn_top))
rows = [r for r in rows if r[1] - r[0] > 60]
complete = [r for r in rows if r[1] < btn_top - 40]          # rows the button does not touch
last = complete[-1][1] + 4                                    # + the chip's 3 px bottom border
yb = last + 44                                                # outer bottom edge of the new card
print('chip rows', rows, '-> card ends at', yb, '(button', btn_top, btn_bot, ')')

# --- the button's own pixels: a flat green bar (no shadow); the label letters are holes in the green and are filled
near = (np.abs(a - GREEN).sum(axis=2) < 30)
box = np.zeros((H, W), bool); box[btn_top - 4:btn_bot + 5, CARD_X0 - 4:CARD_X1 + 4] = True
core0 = ndi.binary_fill_holes(near & box)
inner = ndi.binary_erosion(core0, iterations=2)                 # copied as it is
ring = ndi.binary_dilation(core0, iterations=2) & ~inner        # 2 px of anti-aliased edge: mix of green and what was behind
x_idx = np.arange(W)[None, :]
bg_r = np.where((x_idx > CARD_X0) & (x_idx < CARD_X1 - 1), 255.0, 245.0)     # behind the edge: white card or the page margin
ring_alpha = np.clip((bg_r - a[:, :, 0]) / (bg_r - GREEN[0]), 0, 1)
# only a pixel whose green channel agrees with a white/green mix is an edge pixel; dark text or chip pixels beside the button are not
ring_alpha[np.abs((bg_r - (bg_r - GREEN[1]) * ring_alpha) - a[:, :, 1]) > 14] = 0

res = a.copy()
res[last + 1:yb + 2, CARD_X0:CARD_X1] = 255                   # inside the card: the top of the next chip row must not show
res[yb + 1:NAV_TOP] = BG                                       # page background below the card
# --- bottom edge of the card: outside the rounded shape = page, border = grey, inside = the original pixels
SS = 4
y0 = yb - 80
h = yb + 2 - y0
def shape(inset):
    img = Image.new('L', (W * SS, h * SS), 0)
    d = ImageDraw.Draw(img)
    d.rounded_rectangle((( CARD_X0 + inset) * SS, (-400 + inset) * SS, (CARD_X1 - inset) * SS - 1, (yb + 1 - y0 - inset) * SS - 1), radius=(RADIUS - inset) * SS, fill=255)
    return np.asarray(img.resize((W, h), Image.LANCZOS)).astype(float) / 255
m_outer, m_inner = shape(0), shape(BORDER_W)
band = res[y0:yb + 2]
res[y0:yb + 2] = (band * m_inner[..., None] + BORDER * (m_outer - m_inner)[..., None] + BG * (1 - m_outer)[..., None])
# --- put the button back on top of the new background
res = np.where(inner[..., None], a, res)
mix = GREEN * ring_alpha[..., None] + res * (1 - ring_alpha[..., None])
res = np.where(ring[..., None], mix, res)
Image.fromarray(np.clip(res, 0, 255).astype(np.uint8)).save(out)
print('saved', out)
