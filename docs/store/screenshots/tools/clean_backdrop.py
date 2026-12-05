"""Hides the page that peeks out above a bottom sheet in a web capture (text, buttons of the screen behind the dimmed backdrop).

    python clean_backdrop.py <in.png> <out.png>

A real iPhone dims the page behind a sheet but a long page can still show a line of text or a button above the sheet's top edge (under the
status bar). Everything dark or coloured in the band between the status bar and the sheet's top edge is painted with the backdrop colour; the
sheet itself (white) is left alone.
"""
import sys
import numpy as np
from PIL import Image

src, out = sys.argv[1:3]
a = np.asarray(Image.open(src).convert('RGB')).astype(int)
H, W, _ = a.shape
dim = np.median(a[140:170, 20:60].reshape(-1, 3), axis=0)           # backdrop colour beside the status bar (inside the band)
col = a[:, W // 2]
top = next(y for y in range(190, 700) if col[y].min() > 245 and a[y, W // 2 - 40:W // 2 + 40].min() > 240)   # first white row of the sheet
band = a[186:top + 70]
mask = band.min(axis=2) < 232                                       # not white
mask[top - 186 + 0:, :] &= False                                    # (the sheet's own rounded corners and handle are below this)
# below the first sheet row only the rounded corners show backdrop; keep them as they are
a[186:top + 70][mask] = dim
a[186:top] = dim                                                     # the whole band above the sheet's first row is plain backdrop
Image.fromarray(a.astype(np.uint8)).save(out)
print('sheet top at', top, '| backdrop', dim.astype(int).tolist())
