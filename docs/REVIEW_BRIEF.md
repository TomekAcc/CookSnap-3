# CookSnap — review brief (state as of 2026-12-05)

Purpose: give a reviewer (a person or another Claude chat with GitHub access) everything needed to judge
the current state of the app and its App Store launch preparation. Repo: `TomekAcc/CookSnap-3`,
branch `claude/expo-tunnel-startup-e7hbgr` (latest commit at time of writing: see `git log`).

## 1. The product in one paragraph
CookSnap (Expo SDK 58 / React Native 0.88, bundle id `com.tomekacc.cooksnap`) lets a person photograph their
fridge or pantry, detects the ingredients with Google Gemini, and generates recipes, a weekly meal planner
and a shopping list from what they actually have. Free tier plus CookSnap Pro (RevenueCat):
`cooksnap_pro_annual` 29.99 USD with a 7-day trial, `cooksnap_pro_monthly` 5.99 USD. 31 UI languages.
Gemini is reached only through a Cloudflare Worker proxy (`proxy/`), never with a key inside the app
(`scripts/check-bundle-secrets.js` verifies that on every publish).

## 2. What was done in this stretch of work
App behaviour
- Scan speed: vision model order is now `gemini-3.5-flash-lite` first (about 2 s), `gemini-3.7-flash` as fallback
  (it took 6-19 s and made scanning feel stuck). `src/services/geminiClient.js`.
- "Modify with AI" now knows what the user has at home (fridge + in-stock pantry) and avoids ingredients they do
  not have. `src/services/geminiRecipes.js`, `src/context/RecipesContext.jsx`.
- Polish (and Czech, Slovak, Russian, Ukrainian, Croatian) ingredient lines get a grammar pass
  (`fixIngredientCasesWithGemini`, "2 jajka" / "5 jaj" style), never throws, falls back to the original text.
- Meal planner subtitle uses correct plural forms (`translateCount`, new keys in all 31 translation files):
  "3 produkty", "16 produktów", "22 produkty".
- New app icon (emerald background, gold scan line, no outline). Sources in `assets/source/`.

Backend / config
- Proxy limits raised and deployed by the owner: `GLOBAL_DAILY_LIMIT` 2000 -> 10000, `GLOBAL_DAILY_UNITS`
  4,000,000 -> 12,000,000 (about 270 generations a day, roughly 170 USD/month worst case), per-device limits
  unchanged (150 requests, 800,000 units). `proxy/wrangler.toml`, `docs/PRICING.md`.
- `eas.json`: `submit.production.ios.ascAppId` set, so TestFlight submits work non-interactively.

Store material (`docs/store/screenshots/`)
- 7 App Store slides in English and 7 in Polish, 1290 x 2796, in `final/ios-6.9/<lang>/`.
  Real iPhone screenshots or web-build captures are placed in a realistic iPhone frame, with Apple emoji,
  a clean 9:41 status bar and dinner-style recipes that match the fridge on slide 01.
- The pipeline is documented in `docs/store/screenshots/README.md` and is reproducible with the scripts in `tools/`.
- Known gap: the Google Play set (`final/google/`) is still in the old style.

## 3. Verification status
- Unit tests: 453 app tests and 70 proxy tests pass; eslint clean (last full run 2026-12-07).
- Preview OTA (EAS Update, branch `preview`) carries all fixes, including the planner plural fix.
- iOS build 7 (1.0.0, with the planner plural fix) was built and submitted to TestFlight on 2026-12-07:
  https://expo.dev/accounts/tomekacc/projects/cook-ai/builds/405b2c07-36a5-48d4-bb9c-be5320fab270
  Build 7 is now the build selected on the App Store version 1.0 page (swapped from build 6 on 2026-12-07).
- Build 7 was made with the `production` profile (commit 2db524a, 2026-12-05). The EAS `production` environment has
  `EXPO_PUBLIC_LEGAL_LIVE=1` (set 9 November 2026, never changed since), so the legal links are shown in the app
  (Settings > About and under the PRO button). The environment also holds `EXPO_PUBLIC_GEMINI_PROXY_URL` and
  `EXPO_PUBLIC_REVENUECAT_IOS_KEY`.
- Legal pages: company address and NIP are in a closing "Contact and company details" section of the terms and privacy
  pages (EN and PL); "Last updated" is 7 December 2026; the proxy with the rebuilt pages is deployed and the live
  `/terms`, `/privacy`, `/pl/terms` and `/pl/privacy` were checked.
- Production OTA has NOT been published and must not be without the owner's explicit approval.

## 4. Open items
Resolved (owner's App Store Connect screenshots, 2026-12-07): Business page shows the corrected name
"Tomasz Białasiewicz" (name correction case 30000008906015 closed); Free Apps and Paid Apps agreements Active; bank
account (Bank Millennium) Active; tax forms (W-8BEN and certificate of foreign status) Active; Digital Services Act
(trader verification, case 30000007033494) and DAC7 Active (DAC7 answered "No": no personal services).

On the 1.0 version page the owner reports, 2026-12-07, that the screenshots, description, App Privacy answers, age rating
and subscriptions (`cooksnap_pro_annual`, `cooksnap_pro_monthly`) have been checked and are complete. The assistant saw
only the screenshots of review notes, contact details, copyright, version and the build; the rest is the owner's
confirmation. Release mode on the page was "Automatically release" (manual is recommended for a first release).

Remaining:
- Owner: final look at the version page, then "Submit for Review" (always the owner's click).
- Owner to-dos: Google AI Studio budget alert and shortest log retention; check Data Privacy Framework status of
  Google and RevenueCat; keep copies of the DPAs; record the provenance of the AI-generated fridge photo used in
  slide 01; accountant for VAT; optional lawyer review of the legal pages.
- Known product flaw, deferred until after launch: when the AI returns too few planner meals, the planner is padded
  with generic template dishes ("Eggs Skillet Bowl", "Quick Milk Stir-Fry", ...).
- Not yet done: store listings in languages beyond EN and PL; Google Play screenshots in the new style.

## 5. Constraints the assistant works under
- Production `eas update` only on explicit approval. Never enters Apple passwords or 2FA. Does not touch
  agreements, bank, tax, trader status or the submit-for-review button.
- The owner is new to the App Store process; explanations should be short, plain Polish, one step at a time.

## 6. Prompt to paste into the reviewing chat

```
Jesteś doświadczonym recenzentem wydań aplikacji mobilnych na iOS (App Store Review Guidelines, prywatność,
płatności, jakość UX). Przejrzyj projekt CookSnap i oceń, czy jest gotowy do wysłania do App Store.

Repozytorium: TomekAcc/CookSnap-3, gałąź claude/expo-tunnel-startup-e7hbgr.
Zacznij od pliku docs/REVIEW_BRIEF.md (stan prac), potem docs/PRD.md, docs/ROADMAP.md, .claude/rules/*.md,
docs/store/screenshots/README.md.

Sprawdź i oceń:
1. Zgodność z App Store Review Guidelines: subskrypcje (cena, 7-dniowy trial, przywracanie zakupów, linki do
   regulaminu i polityki prywatności w aplikacji), 5.1.1 (zgoda i zakres danych), 5.1.2 (dane wysyłane do
   zewnętrznej AI: czy aplikacja jasno o tym informuje), 4.2 (minimalna funkcjonalność), 2.3 (zrzuty ekranu
   i opis zgodne z tym, co aplikacja naprawdę robi; zwróć uwagę, że zrzuty zawierają emoji Apple i zdjęcie
   lodówki wygenerowane przez AI).
2. Odpowiedzi do App Privacy (nutrition labels), klasyfikację wiekową i uwagi dla recenzenta.
3. Bezpieczeństwo: brak kluczy w paczce, proxy Cloudflare (limity, nadużycia), co może pójść źle przy
   10000 zapytań dziennie i kosztach do ok. 170 USD miesięcznie.
4. Jakość kodu i testy w zmianach z ostatnich commitów (git log), zwłaszcza src/services/geminiClient.js,
   src/services/geminiRecipes.js, src/components/MealPlannerModal.jsx i pliki tłumaczeń.
5. Zrzuty ekranu w docs/store/screenshots/final/ios-6.9/en i pl: czytelność, spójność, ewentualne ryzyko
   odrzucenia (wprowadzające w błąd treści, cudze znaki towarowe).
6. Rzeczy, których brakuje przed wysłaniem do recenzji.

Odpowiedz po polsku, prostym językiem, bo właściciel dopiero poznaje proces App Store. Format:
- Werdykt na początku: gotowe / prawie gotowe / niegotowe.
- Lista problemów od najważniejszych, każdy z krótkim wyjaśnieniem i konkretną poprawką.
- Lista rzeczy, które właściciel musi zrobić sam, w kolejności, jedna rzecz na punkt.
Niczego nie publikuj, nie zmieniaj ustawień App Store Connect i nie wpisuj żadnych haseł ani kodów 2FA.
```
