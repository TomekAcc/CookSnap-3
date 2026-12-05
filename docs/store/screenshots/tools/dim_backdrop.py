"""Gives a sheet capture the dimmed backdrop the app shows behind a bottom sheet (when the web build's fade-in had not started yet).

    python dim_backdrop.py <in.png> <out.png> [r g b]

Everything outside the white sheet (the band with the status bar above it and the backdrop beside its rounded corners) is multiplied from the pale
page colour (245, 245, 247) to the dim colour (default 112, 116, 128, as in the captures where the fade had run), so black text such as the
clock keeps its anti-aliasing. The sheet (pure white) is untouched.
"""
import sys
import numpy as np
from PIL import Image

src, out = sys.argv[1:3]
dim = np.array([float(v) for v in sys.argv[3:6]] if len(sys.argv) >= 6 else [112, 116, 128])
PALE = np.array([245., 245., 247.])
a = np.asarray(Image.open(src).convert('RGB')).astype(float)
H, W, _ = a.shape
top = next(y for y in range(60, 800) if np.median(a[y, 100:W - 100].min(axis=1)) >= 253)       # first fully white row of the sheet
ratio = dim / PALE
res = a.copy()
res[:top] = a[:top] * ratio
# beside the rounded top corners: only pixels that are the pale page colour belong to the backdrop (the sheet is pure white)
corner = a[top:top + 90]
isback = (np.abs(corner - PALE).sum(axis=2) <= 8)
xs = np.arange(W)[None, :]
isback &= (xs < 80) | (xs > W - 80)                              # the corners are ~60 px wide; a button inside the sheet may be pale too
# only the backdrop pixels that connect to the band above the sheet (a pale button inside the sheet, like the close button, must stay as it is)
from scipy import ndimage as ndi
lab, n = ndi.label(isback)
touch = set(np.unique(lab[0][lab[0] > 0]).tolist()) | set(np.unique(lab[:3][lab[:3] > 0]).tolist())
isback = np.isin(lab, list(touch)) if touch else np.zeros_like(isback)
res[top:top + 90][isback] = dim
Image.fromarray(np.clip(res, 0, 255).astype(np.uint8)).save(out)
print('sheet top row', top)
