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

The slides are built from three things: a **screen** per slide (`source/screens/<lang>-NN-name.jpg`), a **template** per slide with the green
background and the caption (`tools/templates/<lang>/NN-name.jpg`; they still contain an old, smaller phone, which is covered), and
`tools/compose.py`, which draws the phone (navy ring, Dynamic Island, home indicator, side buttons) around the screen and puts it on the
template. The phone is 10% bigger than in the first version and its top edge sits at y = 530 (just below the caption), so it runs off the bottom of
the slide. Rebuild all 14 slides with `python tools/build_slides.py [en|pl] [--scale 1.10] [--top 530]` (needs Pillow, numpy, scipy).

Where each screen comes from:

| Slides | Source |
|---|---|
| EN 01, 04, 05, 06; PL 01-06 | Real iPhone 16 Pro screenshots in `source/iphone/` (Expo Go; PRO testing switch on for the PRO screens), run through `tools/clean_iphone.py <shot> <out> [top-rows]` (clean 9:41 status bar, proportions fitted to the frame). The Expo Go dev button (blue gear) was retouched out by hand where it showed: patches copied from a clean area of the same screen, or mirrored from the other side of a symmetric card. |
| EN 01, PL 01 | Additionally `tools/truncate_card.py <shot> <out>`: the "Detected Ingredients" card ends after its last chip row that the floating "Generate AI Recipes" button does not touch, with the card's real bottom border and corners redrawn, so no chip is cut off by the button. |
| EN 02, 03, 07; PL 07 | The app's web build, real AI through the proxy, run with `tools/capture-batch.js` (see below). They show one batch of recipes, so the slides tell one story: 02 the list, 03 "Tomato Pepper Salad" opened at its instructions, 07 "Creamy Chicken Pasta" after "Make it dairy-free" was really applied. PL 07 is "Wegańskie risotto z brokułami" after "Zrób bez nabiału". |

`tools/capture-batch.js <en|pl> <out-dir>` starts a browser on the web build (`EXPO_PUBLIC_GEMINI_PROXY_URL=https://cooksnap-proxy.cooksnap.workers.dev npx expo
start --web --port 8081`), seeds the app with the fridge shown on slide 01 (the chips visible there, the photo `source/ai-fridge-argolink.png`, a pantry) and
PRO on, taps "Generate AI Recipes", and shoots the list, every recipe opened at its instructions, and every recipe with dairy after the AI really
changed it. Run it several times and pick the best batch (the EN slides are batch no. 6 of 6: one egg dish, pasta, rice, salad, bake). Nothing in
the app is changed or faked; a browser has no status bar, so a clean 9:41 one is drawn on top. The web build draws toggles as a Material switch, which
`capture.js` restyles as the iPhone's; the older single-screen tool `tools/capture.js` is kept for reference (it predates the "photo must be scanned" rule
and needs a fridge photo passed as the last argument).

Source photo for slide 01: `source/ai-fridge-argolink.png` (AI-generated; keep the prompt, date and the site's terms with it).

Known limits:
- EN 05 (planner) is an older real screenshot whose week contains three egg dishes; recapture it on the phone if that matters.
- The captions are drafts; check the PRO wording once real prices exist. If the app is renamed, the screens that show the "CookSnap" wordmark need recapturing.
- The Google Play set (`final/google/`) is still in the old style.
