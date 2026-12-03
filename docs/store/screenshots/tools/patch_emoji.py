"""Replaces the emoji in a capture of the app's web build with the iPhone's own (Apple) emoji.

    python patch_emoji.py <capture.png> <capture.emoji.json> <out.png> <list|sheet>

A browser on Linux draws emoji with the Noto font, which looks different from what the app shows on an iPhone. capture-batch.js records where
every emoji sits (CSS px); this script finds each one's glyph in the capture, paints over it with a crop of the same emoji from a REAL iPhone
screenshot of the app (tools/emoji_atlas/, see meta.json; crops include their flat background, which is the same colour as the target's) and
leaves everything else untouched. An emoji that is not in the atlas is reported and left as it is, so pick recipes whose emoji are covered.

mode `list`:  the recipe list: only the big icons (font size 40) above the "Regenerate" button (y < 700) are real.
mode `sheet`: a recipe sheet: the big icon in its header (x < 40) and the small ones in the ingredient rows below the header (y >= 190); the list behind the sheet is not.
"""
import json
import os
import sys
import numpy as np
from PIL import Image

cap_path, json_path, out_path, mode = sys.argv[1:5]
HERE = os.path.dirname(os.path.abspath(__file__))
ATLAS = os.path.join(HERE, 'emoji_atlas')
meta = json.load(open(os.path.join(ATLAS, 'meta.json')))
by_char = {}
for key, m in meta.items():
    if '|' in key:
        by_char.setdefault(m['ch'], {}).setdefault(m['kind'], []).append(m)

img = Image.open(cap_path).convert('RGB')
a = np.asarray(img).astype(int)
H, W, _ = a.shape
SC = W / 402.0                                   # capture px per CSS px (3)
boxes = json.load(open(json_path))
FS_ROW = 19.0

def pick(ch, kind, fs=None):
    """The atlas entry for ch and the scale that makes it fit the target kind (card = font size 40, row = 19)."""
    e = by_char.get(ch, {})
    if kind == 'card' and 'card' in e: return e['card'][0], 1.0
    if kind == 'row':
        if 'row' in e: return e['row'][0], 1.0
        if 'chip' in e: return e['chip'][0], 1.0                    # the chip emoji are drawn at the same size as the row ones
        if 'card' in e: return e['card'][0], (fs or FS_ROW) / 40.0
    if kind == 'card' and 'row' in e: return e['row'][0], 40.0 / FS_ROW
    return None, 1.0

# the floating green button (and the sheet's "Save" button) hides what is below its top edge: nothing may be pasted over it
GREEN = np.array([4, 120, 87])
col = a[:, 300]
btn = [y for y in range(1400, H) if np.abs(col[y] - GREEN).sum() < 14]
LIMIT = btn[0] if btn else H

done, missing = 0, []
for b in boxes:
    kind = 'card' if b['fs'] >= 30 else 'row'
    if mode == 'list' and not (kind == 'card' and b['y'] < 740): continue
    if mode == 'sheet' and kind == 'card' and b['x'] >= 40: continue
    if mode == 'sheet' and kind == 'row' and b['y'] < 190: continue       # ingredient rows scrolled up under the sheet's header are hidden
    ent, scale = pick(b['ch'], kind, b['fs'])
    if ent is None:
        missing.append(b['ch']); continue
    bx0, by0 = int(b['x'] * SC), int(b['y'] * SC)
    bw, bh = int(b['w'] * SC), int(b['h'] * SC)
    pad = int(0.18 * max(bw, bh))
    x0, y0, x1, y1 = max(0, bx0 - pad), max(0, by0 - pad), min(W, bx0 + bw + pad), min(H, by0 + bh + pad)
    reg = a[y0:y1, x0:x1]
    ring = np.concatenate([reg[:4].reshape(-1, 3), reg[-4:].reshape(-1, 3), reg[:, :4].reshape(-1, 3), reg[:, -4:].reshape(-1, 3)])
    bg = np.median(ring, axis=0)
    diff = np.abs(reg - bg).sum(axis=2) > 45
    ys, xs = np.where(diff)
    if len(ys) and by0 + bh < LIMIT:                                   # (a glyph under the button cannot be measured: use its box)
        cy, cx = y0 + (ys.min() + ys.max() + 1) // 2, x0 + (xs.min() + xs.max() + 1) // 2
    else:
        cy, cx = by0 + bh // 2, bx0 + bw // 2
    if by0 + bh >= LIMIT: bg = np.array(ent['bg'], dtype=float)         # background measured next to a button is wrong: a card icon's tint is the same on every device
    patch = Image.open(os.path.join(ATLAS, ent['file'])).convert('RGB')
    if scale != 1.0:
        n = int(round(patch.width * scale)); patch = patch.resize((n, n), Image.LANCZOS)
    src = np.asarray(patch).astype(int)
    ph, pw = src.shape[:2]
    top, left = cy - ph // 2, cx - pw // 2
    if top < 0 or left < 0 or top + ph > H or left + pw > W: continue
    if ent['kind'] == 'chip':
        # a crop from a chip (tinted background): key the background out, then lay the glyph on the target's own background
        alpha = np.clip(np.abs(src - np.array(ent['bg'])).sum(axis=2) / 36.0, 0, 1)[..., None]
        p = src * alpha + bg * (1 - alpha)
    else:
        p = src + (bg - np.array(ent['bg']))                          # same flat background as the target
    p = np.clip(p, 0, 255)
    rows = min(ph, max(0, LIMIT - top))                                # stop at the button's top edge
    if rows <= 0: continue
    a[top:top + rows, left:left + pw] = p[:rows]
    done += 1
Image.fromarray(a.astype(np.uint8)).save(out_path)
print(f'{os.path.basename(cap_path)}: {done} emoji replaced', ('| not in the atlas: ' + ' '.join(sorted(set(missing)))) if missing else '')
