/**
 * The design bar (UX-11), in headless Chrome: a dark strip above the brand header and the view
 * tabs, first after the skip link in the DOM and the tab order, never a .btn, and the same (its
 * colours, type and size) in every design and both themes; its indicator slides, except under
 * reduced motion; at 360 px it is one row of icons that keep their names. Axe for the whole page in
 * every design and theme is also in paradigms.ui.ts. Skips with a message when no Chrome is installed.
 *
 * Run: npm run build && node --test --import ./plugins/wit/test/setup.ts --test-concurrency=1 plugins/wit/test/ui/designbar.ui.ts
 */
import assert from "node:assert/strict";
import { join } from "node:path";
import { test } from "node:test";
import { PARADIGMS } from "../../web/src/paradigms/index.js";
import { axe, openPage, settle, shots, skipWithoutChrome, uiSuite, type Page } from "../helpers/ui.ts";

const S = uiSuite("wit-designbar");
const skip = skipWithoutChrome("Design bar UI test");
const IDS: string[] = (PARADIGMS as { id: string }[]).map((p) => p.id);
const LABELS: string[] = (PARADIGMS as { label: string }[]).map((p) => p.label);

/** Forgets the saved design, so the next page opens as its link says. */
const forget = (page: Page) => page.evaluate(() => localStorage.setItem("wit-paradigm", "classic"));

/** The bar's look: the computed styles that make its identity, for the strip, a lens, the checked lens, a glyph and the indicator. */
const look = (page: Page) =>
  page.evaluate(() => {
    const pick = (el: Element | null, keys: string[]) => { const c = getComputedStyle(el!); return keys.map((k) => `${k}=${c.getPropertyValue(k)}`).join(";"); };
    const box = ["background-color", "color", "font-family", "font-size", "font-weight", "border-top-color", "border-top-left-radius", "padding-top", "padding-left"];
    const off = document.querySelector("#paradigms [aria-checked=false]");
    const on = document.querySelector("#paradigms [aria-checked=true]");
    return {
      strip: pick(document.querySelector(".dbar"), ["background-color", "color", "font-family", "border-bottom-color"]),
      lens: pick(off, [...box, "height"]),
      checked: pick(on, box),
      name: pick(on!.querySelector(".lens-n"), ["color", "font-family", "font-size", "font-weight"]),
      line: pick(off!.querySelector(".lens-d"), ["color", "font-size"]),
      glyph: pick(on!.querySelector(".lens-g"), ["color", "width", "height"]),
      ind: pick(document.querySelector(".lens-ind"), ["background-color", "height"]),
    };
  });

// @req UX-11 UX-1
test("the design bar sits above the brand header and the tabs in the DOM and the tab order, is not a .btn, and looks the same in every design and theme", { skip }, async () => {
  const problems: string[] = [];
  let first: unknown = null;
  for (const id of IDS) {
    for (const dark of [false, true]) {
      const at = `${id} ${dark ? "dark" : "light"}`;
      const { page, errors } = await openPage(S, "#overview", { paradigm: id, dark });
      const order = await page.evaluate(() => {
        const bar = document.getElementById("paradigm-pick")!;
        const before = (sel: string) => !!(bar.compareDocumentPosition(document.querySelector(sel)!) & Node.DOCUMENT_POSITION_FOLLOWING);
        // Nothing covers a lens: the element at each one's centre is the lens itself.
        const clear = [...document.querySelectorAll("#paradigms .lens")].every((b) => { const r = b.getBoundingClientRect(); return b.contains(document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2)); });
        return { header: before("header.top"), brand: before(".brand"), tabs: before("#tabbar"), main: before("#main"), top: bar.getBoundingClientRect().top, below: document.querySelector("header.top")!.getBoundingClientRect().top >= bar.getBoundingClientRect().bottom - 1, clear };
      });
      if (!order.header || !order.brand || !order.tabs || !order.main) problems.push(`${at}: not before the header, brand, tabs and main in the DOM ${JSON.stringify(order)}`);
      if (order.top !== 0 || !order.below || !order.clear) problems.push(`${at}: not the top strip on screen ${JSON.stringify(order)}`);
      if (await page.$("#paradigm-pick .btn, #paradigm-pick .seg, .scopebar #paradigms")) problems.push(`${at}: styled as a button, or still in the scope bar`);
      if ((await page.$$("#paradigms [role=radio]")).length !== IDS.length) problems.push(`${at}: not one lens per design`);
      // Tab order: the skip link, then the checked lens, then on past the bar (the other lenses are not tab stops).
      await page.evaluate(() => { (document.activeElement as HTMLElement | null)?.blur(); window.scrollTo(0, 0); });
      const stops: string[] = [];
      for (let i = 0; i < 3; i++) {
        await page.keyboard.press("Tab");
        stops.push(await page.evaluate(() => { const a = document.activeElement as HTMLElement; return a.classList.contains("skip") ? "skip" : a.closest("#paradigms") ? `lens:${a.dataset.paradigm}` : a.closest("#tabbar") ? "tab" : a.id || a.tagName; }));
      }
      if (stops[0] !== "skip" || stops[1] !== `lens:${id}` || stops[2]!.startsWith("lens")) problems.push(`${at}: tab order ${stops.join(" → ")}`);
      await page.keyboard.down("Shift");
      await page.keyboard.press("Tab");
      await page.keyboard.up("Shift");
      const ring = await page.evaluate(() => { const c = getComputedStyle(document.activeElement!); return [c.outlineStyle, c.outlineWidth]; });
      if (ring[0] === "none" || parseFloat(ring[1]!) < 2) problems.push(`${at}: the focused lens shows no ring (${ring})`);
      const l = await look(page);
      if (!first) first = l;
      else if (JSON.stringify(l) !== JSON.stringify(first)) problems.push(`${at}: looks different from classic light: ${JSON.stringify(l)} vs ${JSON.stringify(first)}`);
      for (const b of await axe(page)) problems.push(`${at}: ${b}`);
      if (shots) await page.screenshot({ path: join(shots, `designbar-${id}${dark ? "-dark" : ""}.png`), clip: { x: 0, y: 0, width: 1440, height: 160 } });
      for (const e of errors) problems.push(`${at}: console ${e}`);
      await forget(page);
      await page.close();
    }
  }
  assert.deepEqual(problems, []);
});

// @req UX-11 UI-13
test("the indicator slides under the chosen lens, and moves with no transition under reduced motion", { skip }, async () => {
  const ind = (page: Page) => page.evaluate(() => { const i = document.querySelector(".lens-ind")!; const on = document.querySelector("#paradigms [aria-checked=true]")!.getBoundingClientRect(); const r = i.getBoundingClientRect(); return { dur: getComputedStyle(i).transitionDuration, under: Math.abs(r.left - on.left) < 1 && Math.abs(r.width - on.width) < 1 }; });
  for (const motion of [true, false]) {
    const { page, errors } = await openPage(S, "#overview", { paradigm: "samsara", motion });
    assert.equal((await ind(page)).under, true, "under the checked lens on load");
    await page.$eval('#paradigms [data-paradigm="hybrid"]', (b) => (b as HTMLElement).click());
    await page.waitForFunction(() => document.documentElement.dataset.paradigm === "hybrid");
    await settle(page);
    const r = await ind(page);
    assert.equal(r.under, true, "under the new choice");
    assert.equal(r.dur === "0s", !motion, `transition ${r.dur} with motion ${motion ? "on" : "reduced"}`);
    assert.deepEqual(errors, []);
    await forget(page);
    await page.close();
  }
});

// @req UX-11 UI-13
test("at 360 px the bar is one row of icons, each keeping its name for screen readers, with no sideways scroll", { skip }, async () => {
  for (const id of IDS) {
    const { page, errors } = await openPage(S, "#overview", { width: 360, height: 780, paradigm: id });
    const r = await page.evaluate(() => {
      const tiles = [...document.querySelectorAll<HTMLElement>("#paradigms .lens")].map((b) => ({ r: b.getBoundingClientRect(), name: b.querySelector(".lens-n")!.textContent, shown: b.querySelector(".lens-t")!.getBoundingClientRect().width > 1, glyph: b.querySelector(".lens-g")!.getBoundingClientRect().width }));
      return { tops: new Set(tiles.map((t) => Math.round(t.r.top))).size, inside: tiles.every((t) => t.r.left >= 0 && t.r.right <= innerWidth), big: tiles.every((t) => t.r.width >= 44 && t.r.height >= 44), names: tiles.map((t) => t.name), text: tiles.some((t) => t.shown), glyphs: tiles.every((t) => t.glyph >= 20), sw: document.documentElement.scrollWidth };
    });
    assert.deepEqual(r, { tops: 1, inside: true, big: true, text: false, glyphs: true, sw: 360, names: LABELS }, id);
    assert.deepEqual(await axe(page, [".details"]), [], id);
    if (shots) await page.screenshot({ path: join(shots, `designbar-${id}-360.png`), clip: { x: 0, y: 0, width: 360, height: 120 } });
    assert.deepEqual(errors, []);
    await forget(page);
    await page.close();
  }
});

// @req UX-11 UX-1
test("a link that names the design before the # (/?paradigm=matrix#cost) beats the saved one, moves into the hash, and a later pick sticks", { skip }, async () => {
  const { page } = await openPage(S, "#cost", { paradigm: "samsara" });
  await page.goto(`${S.base}?paradigm=matrix#cost`, { waitUntil: "domcontentloaded" });
  await page.waitForFunction(() => document.documentElement.dataset.paradigm === "matrix", { timeout: 20_000 });
  const at = await page.evaluate(() => ({ search: location.search, hash: location.hash, saved: localStorage.getItem("wit-paradigm") }));
  assert.deepEqual(at, { search: "", hash: "#cost?paradigm=matrix", saved: "matrix" });
  await page.click('#paradigms [data-paradigm="classic"]');
  await page.waitForFunction(() => document.documentElement.dataset.paradigm === "classic", { timeout: 20_000 });
  assert.equal(await page.evaluate(() => location.hash), "#cost", "picking Classic is not undone by the old query");
  await forget(page);
  await page.close();
});
