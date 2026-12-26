"""Builds all 14 store slides (iOS 6.9", EN and PL) from the prepared screens and the slide templates.

    python tools/build_slides.py [en|pl] [--scale 1.10] [--top 530]

source/screens/<lang>-NN-name.jpg   the screen of each slide: a real iPhone screenshot after clean_iphone.py (and, where noted in the
                                    README, truncate_card.py / small retouches), or a capture from capture-batch.js
tools/templates/<lang>/NN-name.jpg  background + caption of each slide (they still hold the old, smaller phone, which gets covered)
final/ios-6.9/<lang>/NN-name.jpg    the result, 1290 x 2796
"""
import os, subprocess, sys

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(HERE)
NAMES = ['01-scan', '02-recipes', '03-steps', '04-diets', '05-planner', '06-pantry', '07-modify']
args = sys.argv[1:]
extra = [a for i, a in enumerate(args) if a.startswith('--') or (i and args[i - 1].startswith('--'))]
langs = [a for a in args if a in ('en', 'pl')] or ['en', 'pl']
for lang in langs:
    os.makedirs(os.path.join(ROOT, 'final', 'ios-6.9', lang), exist_ok=True)
    for name in NAMES:
        cmd = [sys.executable, os.path.join(HERE, 'compose.py'), os.path.join(HERE, 'templates', lang, name + '.jpg'),
               os.path.join(ROOT, 'source', 'screens', f'{lang}-{name}.jpg'), os.path.join(ROOT, 'final', 'ios-6.9', lang, name + '.jpg')] + extra
        subprocess.run(cmd, check=True)
