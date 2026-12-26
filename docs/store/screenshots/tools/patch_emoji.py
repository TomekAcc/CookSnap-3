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

APPLE160 = os.path.join(ATLAS, 'apple160')   # 160 x 160 RGBA Apple emoji (Emojipedia, iOS 26.4; SOURCES.csv): used for emoji that are not in the crop atlas
def apple160(ch):
    name = '-'.join(f'{ord(c):x}' for c in ch if ord(c) != 0xFE0F) + '.png'
    path = os.path.join(APPLE160, name)
    return Image.open(path).convert('RGBA') if os.path.exists(path) else None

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
    big_img = None
    if ent is None:
        big_img = apple160(b['ch'])
        if big_img is None:
            missing.append(b['ch']); continue
        # the glyph of a 160 px Apple image is ~150 px wide; on the phone a font-size-40 icon is ~118 px and the size scales with the font
        scale = 0.79 * b['fs'] / 40.0
    bx0, by0 = int(b['x'] * SC), int(b['y'] * SC)
    bw, bh = int(b['w'] * SC), int(b['h'] * SC)
    pad = int(0.18 * max(bw, bh))
    x0, y0, x1, y1 = max(0, bx0 - pad), max(0, by0 - pad), min(W, bx0 + bw + pad), min(H, by0 + bh + pad)
    reg = a[y0:y1, x0:x1]
    ring = np.concatenate([reg[:4].reshape(-1, 3), reg[-4:].reshape(-1, 3), reg[:, :4].reshape(-1, 3), reg[:, -4:].reshape(-1, 3)])
    bg = np.median(ring, axis=0)
    diff = np.abs(reg - bg).sum(axis=2) > 45
    # the glyph = the changed pixels that do not touch the border of its box (the edge of an icon tile or a row line does touch it)
    from scipy import ndimage as ndi
    lab, nlab = ndi.label(ndi.binary_dilation(diff, iterations=2))
    glyph_mask = np.zeros_like(diff)
    for i in range(1, nlab + 1):
        comp = lab == i
        cy_, cx_ = np.where(comp)
        touches = cy_.min() <= 1 or cx_.min() <= 1 or cy_.max() >= comp.shape[0] - 2 or cx_.max() >= comp.shape[1] - 2
        if not touches and comp.sum() > 40:
            glyph_mask |= comp
    ys, xs = np.where(glyph_mask)
    if len(ys) and by0 + bh < LIMIT:                                   # (a glyph under the button cannot be measured: use its box)
        cy, cx = y0 + (ys.min() + ys.max() + 1) // 2, x0 + (xs.min() + xs.max() + 1) // 2
    else:
        cy, cx = by0 + bh // 2, bx0 + bw // 2
    gm_full = (y0, x0, glyph_mask)
    if by0 + bh >= LIMIT and ent is not None: bg = np.array(ent['bg'], dtype=float)         # background measured next to a button is wrong: a card icon's tint is the same on every device
    patch = big_img if big_img is not None else Image.open(os.path.join(ATLAS, ent['file'])).convert('RGB')
    if scale != 1.0:
        n = int(round(patch.width * scale)); patch = patch.resize((n, n), Image.LANCZOS)
    src = np.asarray(patch).astype(float)
    ph, pw = src.shape[:2]
    top, left = cy - ph // 2, cx - pw // 2
    if top < 0 or left < 0 or top + ph > H or left + pw > W: continue
    if big_img is not None:
        # RGBA glyph: lay it over the target's own background; first paint the old glyph's pixels (only those) with that background
        gy0, gx0, gmask = gm_full
        ys_, xs_ = np.where(ndi.binary_dilation(gmask, iterations=3))
        sel = (gy0 + ys_ < LIMIT)
        a[gy0 + ys_[sel], gx0 + xs_[sel]] = bg
        rgb, alp = src[..., :3], (src[..., 3:4] / 255.0)
    else:
        # a crop from a real screenshot: it has its own background (a tile, a chip, a row), so lay down only the glyph itself:
        # the changed pixels that do not touch the crop's border, holes filled (white rice on a white row stays opaque), edges feathered
        cbg = np.array(ent['bg'], dtype=float)
        d = np.abs(src - cbg).sum(axis=2)
        labc, nc = ndi.label(ndi.binary_dilation(d > 14, iterations=1))
        keep = np.zeros(d.shape, bool)
        for i in range(1, nc + 1):
            comp = labc == i
            yy, xx = np.where(comp)
            if yy.min() <= 0 or xx.min() <= 0 or yy.max() >= comp.shape[0] - 1 or xx.max() >= comp.shape[1] - 1: continue
            if comp.sum() > 30: keep |= comp
        filled = ndi.binary_fill_holes(keep)
        alpha = np.clip(np.maximum(ndi.gaussian_filter(filled.astype(float), 0.7), np.clip((d - 14) / 40.0, 0, 1) * keep), 0, 1)[..., None]
        rgb, alp = src, alpha
        # the old glyph's pixels were wiped above only for the 160 px images: wipe them here too
        gy0, gx0, gmask = gm_full
        ys_, xs_ = np.where(ndi.binary_dilation(gmask, iterations=3))
        sel = (gy0 + ys_ < LIMIT)
        a[gy0 + ys_[sel], gx0 + xs_[sel]] = bg
    rows = min(ph, max(0, LIMIT - top))                                # stop at the button's top edge
    if rows <= 0: continue
    dest = a[top:top + rows, left:left + pw]
    a[top:top + rows, left:left + pw] = np.clip(dest * (1 - alp[:rows]) + rgb[:rows] * alp[:rows], 0, 255)   # only the glyph is laid down; the tile, chip or row around it stays
    done += 1
Image.fromarray(a.astype(np.uint8)).save(out_path)
print(f'{os.path.basename(cap_path)}: {done} emoji replaced', ('| not in the atlas: ' + ' '.join(sorted(set(missing)))) if missing else '')
