"""Rebuilds assets/fonts/ from the @expo-google-fonts/plus-jakarta-sans package, with the font's standard ligatures off.

Why: Plus Jakarta Sans draws "fi" as one joined glyph whose i has no dot, so "Modyfikuj" looked misprinted. React Native's
fontVariant: ["no-common-ligatures"] is accepted but does nothing on iOS (New Architecture), so the font itself is changed.
Nothing else in it is touched. The font is under the SIL Open Font License with no reserved name, which allows this.

Run by hand after updating the package:  pip install fonttools && python3 scripts/build-fonts.py
"""
from pathlib import Path
from fontTools.ttLib import TTFont

ROOT = Path(__file__).resolve().parent.parent
SOURCE = ROOT / "node_modules/@expo-google-fonts/plus-jakarta-sans"
TARGET = ROOT / "assets/fonts"

for weight in ("400Regular", "500Medium", "600SemiBold", "700Bold", "800ExtraBold"):
    name = f"PlusJakartaSans_{weight}.ttf"
    font = TTFont(SOURCE / weight / name, recalcTimestamp=False)
    for record in font["GSUB"].table.FeatureList.FeatureRecord:
        if record.FeatureTag == "liga":
            record.Feature.LookupListIndex = []
            record.Feature.LookupCount = 0
    font.save(TARGET / name)
    print("wrote", TARGET / name)
