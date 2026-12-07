import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { handle } from "../src/index.js";
import { LEGAL_PAGES } from "../src/legal-pages.js";
import { makeEnv } from "./helpers.js";

const get = (path, env = makeEnv()) => handle(new Request(`https://proxy.test${path}`), env, {});

describe("legal pages", () => {
  for (const [path, needle] of [
    ["/privacy", /Privacy Policy/],
    ["/terms", /Terms of Service/],
    ["/disclaimer", /Health and Food Disclaimer/],
    ["/support", /cooksnap\.support@gmail\.com/],
    ["/pl/privacy", /Polityka prywatności/],
    ["/pl/terms", /Regulamin/],
    ["/pl/disclaimer", /Ostrzeżenia zdrowotne i żywnościowe/],
    ["/pl/support", /cooksnap\.support@gmail\.com/],
  ]) {
    it(`${path} is served as a page, with a strict policy and no secrets`, async () => {
      const res = await get(path);
      assert.equal(res.status, 200);
      assert.match(res.headers.get("Content-Type"), /text\/html/);
      assert.match(res.headers.get("Content-Security-Policy"), /default-src 'none'/);
      const body = await res.text();
      assert.match(body, needle);
      assert.ok(!body.includes("REAL-SECRET-KEY"));
    });
  }

  it("is only a GET page and does not answer for unknown names", async () => {
    assert.equal((await handle(new Request("https://proxy.test/privacy", { method: "POST" }), makeEnv(), {})).status, 404);
    assert.equal((await get("/constructor")).status, 404);
    assert.equal((await get("/toString")).status, 404);
  });

  it("generated pages carry no script and keep the policy table", () => {
    for (const html of Object.values(LEGAL_PAGES)) assert.ok(!/<script/i.test(html));
    assert.match(LEGAL_PAGES.privacy, /<table>/);
    assert.match(LEGAL_PAGES["pl/privacy"], /<table>/);
  });

  it("every page names the controller and has no placeholder or draft left", () => {
    for (const [name, html] of Object.entries(LEGAL_PAGES)) {
      assert.ok(!/\[[A-Z]{3,}[^\]]*\]/.test(html), `${name} has a placeholder`);
      assert.ok(!/DRAFT|Wersja robocza/.test(html), `${name} is marked as draft`);
      if (!name.endsWith("support")) assert.match(html, /Horacego Safrina 18, 91-177 Łódź/);
    }
  });

  it("the NIP is only in the contact section at the end; privacy pages show the address only there", () => {
    const heading = { terms: "Contact and company details", privacy: "Contact and company details", "pl/terms": "Dane kontaktowe i dane firmy", "pl/privacy": "Dane kontaktowe i dane firmy" };
    for (const [name, title] of Object.entries(heading)) {
      const html = LEGAL_PAGES[name];
      const at = html.lastIndexOf(`${title}</h2>`);
      assert.ok(at > 0, `${name} has no "${title}" section`);
      const before = html.slice(0, at), after = html.slice(at);
      assert.ok(!/9472021327/.test(before), `${name}: NIP before the contact section`);
      // (the withdrawal form's addressee in the terms is the one other place the address appears: the form must be usable on its own)
      if (name.endsWith("privacy")) assert.ok(!/Horacego Safrina/.test(before), `${name}: address before the contact section`);
      assert.match(after, /Horacego Safrina 18, 91-177 Łódź/);
      assert.match(after, /NIP 9472021327/);
      assert.match(after, /cooksnap\.support@gmail\.com/);
      assert.ok(!/\+48|531 ?904/.test(html), `${name} shows a phone number`);
      assert.ok(!/<h2[^>]*>/.test(after.slice(after.indexOf("</h2>"))), `${name}: the contact section is not the last section`);
    }
  });

  it("the Polish pages are Polish and link to each other, the English ones to theirs", () => {
    assert.match(LEGAL_PAGES["pl/terms"], /<html lang="pl">/);
    assert.match(LEGAL_PAGES["pl/terms"], /href="\/pl\/privacy"/);
    assert.match(LEGAL_PAGES.terms, /<html lang="en">/);
    assert.match(LEGAL_PAGES.terms, /href="\/pl\/terms"/);
  });
});
