// One browser session, many screenshots: generates a batch of recipes for the fridge on store slide 01 through the real app (the web build on
// :8081, the real proxy and AI), then shoots
//   list.png          the recipe list as on slide 02,
//   steps-<i>.png     every recipe opened and scrolled to its instructions (slide 03),
//   modify-<i>.png    every recipe that contains dairy, after "Make it dairy-free" was really applied (slide 07),
// and writes batch.json with the titles and the ingredient text, so a good batch can be picked by looking at it. Run it several times
// (each run is a fresh browser = fresh recipes) and keep the best one.
//
//   NODE_PATH=<dir with playwright> node capture-batch.js <en|pl> <out-dir> [fridge-photo.png]
//
// Needs `EXPO_PUBLIC_GEMINI_PROXY_URL=... npx expo start --web --port 8081` running. Like capture.js nothing in the app is changed or faked:
// the screen is put in its normal "just scanned" state by writing the app's own saved data. The status bar (9:41, signal, Wi-Fi, battery) is
// drawn on top because a browser has none.
const { chromium } = require('playwright');
const fs = require('fs');
const path = require('path');

const [lang, outDir, photoArg] = process.argv.slice(2);
if (!lang || !outDir) { console.error('usage: capture-batch.js <en|pl> <out-dir> [photo]'); process.exit(1); }
const photo = photoArg || path.resolve(__dirname, '../source/ai-fridge-argolink.png');
fs.mkdirSync(outDir, { recursive: true });

const K = JSON.parse(require('child_process').execFileSync('node', ['--input-type=module', '-e', `import('${path.resolve(__dirname, '../../../../src/i18n/translations/' + lang + '.js')}').then(m=>process.stdout.write(JSON.stringify(m.default)))`], { maxBuffer: 1 << 24, stdio: ['ignore', 'pipe', 'ignore'] }).toString());
// the status bar of capture.js, resized from its 430 x 54 pt box to the 402 x 62 pt of an iPhone 16 Pro
const STATUS_BAR = fs.readFileSync(path.join(__dirname, 'capture.js'), 'utf8').match(/const STATUS_BAR = `([\s\S]*?)`;/)[1].replace(/430px/g, '402px').replace(/height:54px/g, 'height:62px').replace(/padding-top:6px/g, 'padding-top:2px');

// The chips visible on slide 01 (the recipes must be explainable from what the photo's list shows).
const FRIDGE = {
  en: [['Eggs', '🥚'], ['Milk', '🥛'], ['Cheddar Cheese', '🧀'], ['Butter', '🧈'], ['Cherry Tomatoes', '🍅'], ['Red Bell Pepper', '🫑'], ['Yellow Bell Pepper', '🫑'], ['Spinach', '🥬'], ['Lemons', '🍋'], ['Strawberries', '🍓'], ['Carrots', '🥕'], ['Cucumber', '🥒'], ['Broccoli', '🥦'], ['Chicken Breast', '🍗']]
    .concat(process.env.PLANNER ? [['Green Olives', '🫒'], ['Pesto', '🌿'], ['Apples', '🍎'], ['Lettuce', '🥬']] : []),   // the planner slide says 18 fridge items, like slide 01
  pl: [['Jajka', '🥚'], ['Mleko', '🥛'], ['Ser żółty', '🧀'], ['Jogurt', '🥣'], ['Masło', '🧈'], ['Pomidorki koktajlowe', '🍅'], ['Czerwona papryka', '🫑'], ['Żółta papryka', '🫑'], ['Szpinak', '🥬'], ['Cytryny', '🍋'], ['Truskawki', '🍓'], ['Marchew', '🥕'], ['Ogórek', '🥒'], ['Brokuł', '🥦'], ['Pierś z kurczaka', '🍗'], ['Oliwki', '🫒']]
    .concat(process.env.PLANNER ? [['Pesto', '🌿'], ['Jabłka', '🍎'], ['Sałata', '🥬']] : []),   // the planner slide says 19 items, like PL slide 01
}[lang];
const PANTRY = {
  en: ['Pasta', 'Rice', 'Flour', 'Rolled oats', 'Sugar', 'Olive oil', 'Soy sauce', 'Honey', 'Tomato paste', 'Salt', 'Black pepper', 'Paprika', 'Oregano', 'Cinnamon', 'Mustard', 'Ketchup'],
  pl: ['Makaron', 'Ryż', 'Mąka', 'Płatki owsiane', 'Cukier', 'Oliwa z oliwek', 'Sos sojowy', 'Miód', 'Koncentrat pomidorowy', 'Sól', 'Czarny pieprz', 'Papryka słodka', 'Oregano', 'Cynamon', 'Musztarda', 'Ketchup'],
}[lang];
const PANTRY_META = [['Grains & Baking', '🍝'], ['Grains & Baking', '🍚'], ['Grains & Baking', '🌾'], ['Grains & Baking', '🥣'], ['Grains & Baking', '🍬'], ['Oils & Sauces', '🫒'], ['Oils & Sauces', '🍾'], ['Oils & Sauces', '🍯'], ['Oils & Sauces', '🍅'], ['Spices & Herbs', '🧂'], ['Spices & Herbs', '🧂'], ['Spices & Herbs', '🌶️'], ['Spices & Herbs', '🌿'], ['Spices & Herbs', '🍂'], ['Condiments', '🟡'], ['Condiments', '🍅']];
const items = FRIDGE.map(([name, emoji], i) => ({ id: `ing-${i}`, name, emoji, icon: emoji, source: 'scan' }));
const pantryItems = PANTRY.map((name, i) => ({ id: `p-${i}`, name, category: PANTRY_META[i][0], icon: PANTRY_META[i][1], emoji: PANTRY_META[i][1], inStock: i !== 15 }));
const MODIFY = { en: 'Make it dairy-free', pl: 'Zrób bez nabiału' }[lang];
const DAIRY = lang === 'pl' ? /mleko|mleka|ser |sera|masło|masła|śmietan|jogurt|twaróg|twarogu|parmezan|mozzarell/i : /milk|cheese|butter|cream|yogurt|yoghurt|parmesan|mozzarella/i;

(async () => {
  const browser = await chromium.launch();
  const ctx = await browser.newContext({ viewport: { width: 402, height: 874 }, deviceScaleFactor: 3, locale: lang === 'pl' ? 'pl-PL' : 'en-US', colorScheme: 'light' });
  const page = await ctx.newPage();
  const seed = {
    'cooksnap:onboardingComplete:v1': 'true', 'cooksnap:recipeLanguage:v1': lang, 'cooksnap:unitSystem:v1': lang === 'pl' ? 'metric' : 'us',
    'cooksnap:firstScanHintShown:v1': 'true', 'cooksnap:settingsDoneHintShown:v1': 'true', 'cooksnap:aiConsent:v1': 'true',
    'cooksnap:ingredients:v1': JSON.stringify(items), 'cooksnap:pantryItems:v1': JSON.stringify(pantryItems), 'cooksnap:isPro:v1': 'true',
    'cooksnap:fridgePhoto:v1': JSON.stringify('/__shot/fridge'),
  };
  await page.route('**/__shot/fridge', (r) => r.fulfill({ body: fs.readFileSync(photo), contentType: photo.endsWith('.png') ? 'image/png' : 'image/jpeg' }));
  await page.addInitScript((s) => { for (const [k, v] of Object.entries(s)) localStorage.setItem(k, v); }, seed);
  // the app picks the meal type from the hour of the day (breakfast in the morning); the slides show dinner recipes, so fix the clock at 18:30
  await page.clock.setFixedTime(new Date('2026-12-04T18:30:00'));
  const cdp = await ctx.newCDPSession(page);
  await cdp.send('Emulation.setSafeAreaInsetsOverride', { insets: { top: 62, bottom: 34 } }).catch(() => {});

  const scrollTo = (text, offset) => page.evaluate(([title, off]) => {
    const el = [...document.querySelectorAll('div')].find((d) => d.children.length === 0 && d.textContent.trim() === title);
    if (!el) return;
    let sc = el.parentElement;
    while (sc && !(sc.scrollHeight > sc.clientHeight + 50 && /(auto|scroll)/.test(getComputedStyle(sc).overflowY))) sc = sc.parentElement;
    if (sc) sc.scrollTop += el.getBoundingClientRect().top - off;
  }, [text, offset]);
  const scrollSheetTop = () => page.evaluate((title) => {
    const el = [...document.querySelectorAll('div')].find((d) => d.children.length === 0 && d.textContent.trim() === title);
    let sc = el && el.parentElement;
    while (sc && !(sc.scrollHeight > sc.clientHeight + 50 && /(auto|scroll)/.test(getComputedStyle(sc).overflowY))) sc = sc.parentElement;
    if (sc) sc.scrollTop = 0;
  }, K['recipeDetail.ingredientsTitle']);

  const pixelAt = async (x, y) => {   // the colour the app shows at one point (for the strip behind the status bar)
    const px = await page.screenshot({ clip: { x, y, width: 1, height: 1 }, type: 'png' });
    const png = require('zlib').inflateSync(Buffer.concat((() => { const out = []; let o = 8; while (o < px.length) { const len = px.readUInt32BE(o); const type = px.toString('ascii', o + 4, o + 8); if (type === 'IDAT') out.push(px.subarray(o + 8, o + 8 + len)); o += 12 + len; } return out; })()));
    return `rgb(${png[1]},${png[2]},${png[3]})`;
  };
  const shoot = async (file, sheet) => {
    const bg = sheet ? await pixelAt(200, 8) : '#F5F5F7';
    await page.evaluate((html) => { const old = document.getElementById('ios-status'); if (old) old.remove(); const d = document.createElement('div'); d.innerHTML = html; document.body.appendChild(d.firstElementChild); }, STATUS_BAR.replace('__BG__', `background:${bg};`));
    await page.waitForTimeout(400);
    await page.screenshot({ path: path.join(outDir, file) });
    // where every emoji sits (CSS px), so they can be replaced by the iPhone's own emoji (tools/patch_emoji.py)
    const boxes = await page.evaluate(() => {
      const out = []; const rx = /(\p{Extended_Pictographic}(\uFE0F|\u200D\p{Extended_Pictographic})*)/gu;
      const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
      while (walker.nextNode()) {
        const n = walker.currentNode; const t = n.textContent; let m; rx.lastIndex = 0;
        while ((m = rx.exec(t))) {
          const r = document.createRange(); r.setStart(n, m.index); r.setEnd(n, m.index + m[0].length);
          const b = r.getBoundingClientRect();
          if (b.width > 0 && b.y > 0 && b.y < 874) out.push({ ch: m[0], x: b.x, y: b.y, w: b.width, h: b.height, fs: parseFloat(getComputedStyle(n.parentElement).fontSize) });
        }
      }
      return out;
    });
    fs.writeFileSync(path.join(outDir, file.replace(/\.png$/, '.emoji.json')), JSON.stringify(boxes));
    await page.evaluate(() => { const old = document.getElementById('ios-status'); if (old) old.remove(); });
  };

  // PLANNER=1: only the Meal Planner sheet (Profile > Meal Planner > auto-fill the week), regenerated until the week suits the slide: 7 days planned,
  // at least 5 different dishes, at most one egg dish, every icon one we can show as the iPhone's own emoji. Shoots planner.png (+ .emoji.json).
  const OK_EMOJI = new Set(['🍝', '🍳', '🥗', '🍚', '🥣', '🥪', '🍗', '🥬', '🍅', '🫒', '🍋', '🌿', '🧀', '🫑', '🫘', '🟡', '🥜', '🥛', '🍞', '🌶️', '🧂', '🥚', '🥕', '🥦', '🍓', '🥒', '🧈',
    '🍲', '🥘', '🌯', '🍜', '🥞', '🌾', '🫙', '💧', '🍎']);   // + what tools/emoji_atlas/apple160 holds
  const EGG = /omelet|omlet|frittata|egg|jaj|scramble|jajecz/i;
  const readWeek = () => page.evaluate(() => {
    const lines = document.body.innerText.split('\n').map((l) => l.trim());
    const titles = []; lines.forEach((l, i) => { if (/^\d+\s*min$/i.test(l) && /kcal/i.test(lines[i + 1] || '') && i > 0) titles.push(lines[i - 1]); });
    return titles;
  });
  async function plannerRun() {
    await page.getByText(K['nav.scanner'], { exact: true }).last().waitFor({ timeout: 240000 });
    await page.waitForTimeout(2500);
    await page.getByText(new RegExp('^' + K['nav.profile'].split('').join('\u200c?') + '$')).last().click();
    await page.waitForTimeout(1500);
    await page.getByText(K['menu.mealPlanner'], { exact: true }).first().click();
    await page.waitForTimeout(1500);
    await page.getByText(K['mealPlanner.autoFillWeek'], { exact: true }).first().click();
    let week = [];
    const TRIES = Number(process.env.PLANNER_TRIES || 6);
    for (let t = 0; t < TRIES; t += 1) {
      await page.getByText(K['mealPlanner.regenerateWeek'], { exact: true }).first().waitFor({ timeout: 240000 });
      await page.waitForTimeout(4500);
      week = await readWeek();
      const boxes = await page.evaluate(() => { const out = []; const rx = /(\p{Extended_Pictographic}(\uFE0F|\u200D\p{Extended_Pictographic})*)/gu; const w = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT); while (w.nextNode()) { const n = w.currentNode; let m; rx.lastIndex = 0; while ((m = rx.exec(n.textContent))) { const r = document.createRange(); r.setStart(n, m.index); r.setEnd(n, m.index + m[0].length); const b = r.getBoundingClientRect(); if (b.width > 0 && b.y > 190 && b.y < 874 && b.x < 120) out.push({ ch: m[0], fs: parseFloat(getComputedStyle(n.parentElement).fontSize) }); } } return out; });
      const eggs = week.filter((x) => EGG.test(x)).length;
      const ok = week.length >= 7 && new Set(week).size >= 6 && !week.some((x) => /pepperoni|bacon|sausage|ham\b|salami/i.test(x)) && eggs <= Number(process.env.PLANNER_EGGS || 1) && boxes.every((b) => OK_EMOJI.has(b.ch));
      console.log('week', t + 1, week.join(' | '), '| eggs', eggs, '| icons', boxes.map((b) => b.ch).join(''));
      if (ok) break;
      if (t === TRIES - 1) { console.log('no good week this session'); process.exit(2); }
      await page.getByText(K['mealPlanner.regenerateWeek'], { exact: true }).first().click();
      await page.waitForTimeout(3000);
    }
    await shoot('planner.png', true);
    fs.writeFileSync(path.join(outDir, 'week.json'), JSON.stringify(week));
    console.log('saved planner', outDir);
  }
  await page.goto('http://localhost:8081/', { waitUntil: 'load' });
  if (process.env.PLANNER) { await plannerRun(); await browser.close(); return; }
  await page.getByText(K['nav.scanner'], { exact: true }).last().waitFor({ timeout: 240000 });
  await page.waitForTimeout(2500);
  const PREFIX = K['a11y.viewRecipeNamed'].replace('{title}', '');
  const readCards = () => page.evaluate((PREFIX) => [...document.querySelectorAll('[role="button"]')].filter((e) => (e.getAttribute('aria-label') || '') && e.getAttribute('aria-label').startsWith(PREFIX)).map((e) => ({
    label: e.getAttribute('aria-label'), title: e.getAttribute('aria-label').slice(PREFIX.length), emoji: ((e.innerText || '').match(/\p{Extended_Pictographic}/u) || [''])[0] })), PREFIX);
  await page.getByText(K['scanner.generateRecipes'], { exact: true }).first().click();
  await page.getByText(K['recipeFeed.title'], { exact: true }).first().waitFor({ timeout: 180000 });
  await page.waitForTimeout(6000);
  let cardInfo = await readCards();
  // WANT=1: keep regenerating (the app allows 7 more per day and device) until the list is good for the store slide: the four visible cards use
  // only icons we can show as the iPhone's own emoji, at least three different ones, and at most one egg dish in the batch
  const ALLOWED = ['🍝', '🍚', '🍳', '🥗', '🥣', '🥪'];
  const good = (c) => c.length >= 5 && c.slice(0, 4).every((x) => ALLOWED.includes(x.emoji)) && new Set(c.slice(0, 4).map((x) => x.emoji)).size >= 3
    && c.filter((x) => /omelet|omlet|frittata|egg|jaj|scramble|jajecz/i.test(x.title)).length <= 1 && !c.some((x) => /strawberry milk/i.test(x.title));
  if (process.env.WANT) {
    for (let t = 0; t < 7 && !good(cardInfo); t += 1) {
      console.log('try', t + 1, cardInfo.map((x) => x.emoji + x.title).join(' | '));
      await page.getByText(K['scanner.regenerateRecipes'], { exact: true }).first().click();
      await page.waitForTimeout(3000);
      await page.getByText(K['scanner.generateRecipes'], { exact: true }).first().waitFor({ state: 'detached', timeout: 1000 }).catch(() => {});
      for (let w = 0; w < 40; w += 1) {                                  // until the list differs from the last one
        await page.waitForTimeout(2000);
        const now = await readCards();
        if (now.length >= 5 && now.map((x) => x.title).join() !== cardInfo.map((x) => x.title).join()) { cardInfo = now; break; }
      }
      await page.waitForTimeout(6000);
      cardInfo = await readCards();
    }
    if (!good(cardInfo)) { console.log('no good list this session'); await browser.close(); process.exit(2); }
  }
  const labels = cardInfo.map((x) => x.label);

  const cards = labels;
  const titles = cardInfo.map((x) => x.title);
  console.log('batch:', cardInfo.map((x) => x.emoji + ' ' + x.title).join(' | '));
  await scrollTo(K['recipeFeed.title'], 58);
  await page.waitForTimeout(600);
  await shoot('list.png', false);

  const batch = { lang, titles, recipes: [] };
  for (let i = 0; i < cards.length; i += 1) {
    const rec = { i, title: titles[i] };
    await page.getByLabel(cards[i], { exact: true }).first().click();
    await page.waitForTimeout(2200);
    rec.text = await page.evaluate(() => document.body.innerText);
    await scrollTo(K['recipeDetail.instructionsTitle'], 148);   // the first step right under the sheet's header, so all steps fit above the button
    await page.waitForTimeout(500);
    await shoot(`steps-${i}.png`, true);
    if (DAIRY.test(rec.text.split(K['recipeDetail.instructionsTitle'])[0].slice(-1200))) {
      try {
        await scrollSheetTop();
        await page.waitForTimeout(400);
        await page.getByText(K['recipeDetail.modifyWithAI'], { exact: true }).first().click();
        await page.waitForTimeout(800);
        await page.getByPlaceholder(K['recipeDetail.modifyPlaceholder']).fill(MODIFY);
        await page.getByText(K['recipeDetail.apply'], { exact: true }).first().click();
        await page.getByText(K['recipeDetail.recipeUpdated'].replace(/^[^\p{L}]+/u, ''), { exact: false }).first().waitFor({ timeout: 90000 });   // the toast's leading sparkle is drawn separately
        await page.waitForTimeout(4500);   // let the toast and the panel animation settle
        await scrollSheetTop();
        await page.waitForTimeout(500);
        rec.modifiedText = await page.evaluate(() => document.body.innerText);
        await shoot(`modify-${i}.png`, true);
        rec.modified = true;
      } catch (e) { rec.modifyError = String(e.message).split('\n')[0]; }
    }
    batch.recipes.push(rec);
    await page.getByLabel(K['a11y.closeRecipeDetail'], { exact: true }).first().click().catch(() => {});
    await page.waitForTimeout(1200);
  }
  fs.writeFileSync(path.join(outDir, 'batch.json'), JSON.stringify(batch, null, 1));
  await browser.close();
  console.log('saved', outDir);
})().catch((e) => { console.error(e); process.exit(1); });
