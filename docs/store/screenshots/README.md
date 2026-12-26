# Store screenshots

Finished drafts with captions, in English and Polish, ready to upload once the app name is final.

| Folder | Size | For |
|---|---|---|
| `final/ios-6.9/en`, `final/ios-6.9/pl` | 1290 x 2796 | App Store, 6.9" iPhone (Apple scales it down for the smaller sizes) |
| `final/google/en`, `final/google/pl` | 1080 x 2160 (2:1) | Google Play phone screenshots |

Seven slides each, in this order: 01 scan, 02 recipes, 03 steps, 04 diets, 05 planner (PRO), 06 pantry, 07 Modify with AI (PRO).
iOS 6.9" slides 01-07 (EN, PL) come from real iPhone screenshots and the app's web build (see below); the Google Play set (1080 x 2160) still
uses the older captures and needs the same treatment.

Known limits and how the slides are made: see the sections below.

## How the slides are made now (`tools/`)

Three things go into a slide: a **screen** (`source/screens/<lang>-NN-name.jpg`, 1206 x 2622 = the proportions of a real iPhone 16 Pro screen,
never stretched), a **template** (`tools/templates/<lang>/NN-name.jpg`: green background + caption; it still contains an old, smaller phone, which
is covered) and `tools/compose.py`, which draws a realistic iPhone around the screen (proportions of an iPhone 16 Pro Max: thin black bezel, dark
titanium frame with a lighter rim, 55 pt screen corners, Dynamic Island, home indicator, side buttons) and puts it on the template, with the
caption moved up 70 px so the phone can start at y = 455. Rebuild all 14 slides with `python tools/build_slides.py [en|pl]` (Pillow, numpy, scipy).

Where each screen comes from:

| Slides | Source |
|---|---|
| EN 01, 04, 05, 06; PL 01-06 | Real iPhone 16 Pro screenshots in `source/iphone/` (Expo Go, PRO testing switch on for PRO screens), through `tools/clean_iphone.py <shot> <out> [top-rows]` (replaces the live status bar by a clean 9:41; nothing else changes). The Expo Go dev button (blue gear) was retouched out by hand where it showed. |
| EN 01, PL 01 | Also `tools/truncate_card.py <shot> <out>`: the "Detected Ingredients" card ends after the last chip row the floating button does not touch (real border and corners redrawn). |
| EN 02, 03, 05, 07; PL 07 | The app's web build with real AI through the proxy, `tools/capture-batch.js` (402 x 874 pt, the iPhone 16 Pro screen; with `PLANNER=1` the Meal Planner), then `tools/patch_emoji.py` (below). Sheets get `tools/clean_backdrop.py` (hides the page peeking above the sheet) and, if the fade-in had not run, `tools/dim_backdrop.py` (the dimmed backdrop the other slides show). |

**Emoji.** A browser on Linux draws emoji with the Noto font, which is not what the app shows on an iPhone. `capture-batch.js` records the position of every
emoji; `tools/patch_emoji.py <capture> <capture.emoji.json> <out> <list|sheet>` paints over each one with the same emoji cropped from a REAL iPhone
screenshot of the app (`tools/emoji_atlas/`, see `meta.json`); emoji that are not in those crops come from `tools/emoji_atlas/apple160/` (42 Apple emoji, 160 px PNG with alpha, from Emojipedia, iOS 26.4; `SOURCES.csv` lists each file's page; Apple's artwork, used only as it looks on an iPhone in screenshots of the app). Only the glyph is laid over the screen (never a whole square), so icon tiles and rows keep their shape. An emoji that is in neither set is reported and left as it is. Card icons: pasta, fried egg, salad, rice, bowl, sandwich; ingredient rows: chicken, lettuce, tomato, olive, lemon, spaghetti, herb,
cheese, pepper, bean, yellow circle, peanut, milk, bread, chilli, salt; chips: egg, milk, cheese, tomato, pepper, lemon, carrot, broccoli, lettuce,
strawberry, cucumber, butter. To add one: crop it from a real iPhone screenshot into the atlas and add it to `meta.json`.

`tools/capture-batch.js <en|pl> <out-dir>` (needs `EXPO_PUBLIC_GEMINI_PROXY_URL=https://cooksnap-proxy.cooksnap.workers.dev npx expo start --web --port 8081`)
seeds the app with the fridge of slide 01 (the chips visible there, the photo `source/ai-fridge-argolink.png`, a pantry) and PRO on, taps "Generate AI Recipes",
and shoots the list, every recipe at its instructions, and every recipe with dairy after "Make it dairy-free" was really applied. With `WANT=1` it keeps
pressing "Regenerate" (the app allows 8 generations a day and device, PRO) until the list suits the slide: four visible cards with at least three different
icons from the atlas, at most one egg dish, no "strawberry milk bowl". Nothing in the app is changed or faked; the clean 9:41 status bar is drawn on top.

Source photo for slide 01: `source/ai-fridge-argolink.png` (AI-generated; keep the prompt, date and the site's terms with it).

Known limits:
- The captions are drafts; check the PRO wording once real prices exist. If the app is renamed, the screens that show the "CookSnap" wordmark need recapturing.
- The Google Play set (`final/google/`) is still in the old style.
