/**
 * Every paradigm in the registry (Classic, Samsara, Matrix), in headless Chrome, by
 * the same checks: every view in light and dark at the answer level and with a "Why?" and the
 * details open passes axe, shows 3–4 key numbers and every tab, logs no console error and asks no
 * host but Wit's own; at 360 px nothing scrolls sideways; by keyboard the arrows walk the tabs and
 * Tab reaches every Why? and ⓘ with a visible focus indicator. A new paradigm in the registry is
 * checked here with no new code. What only one paradigm does (Samsara's wheel, Matrix's depth) is
 * tested in its own spec. Skips with a message when no Chrome is installed.
 *
 * Run: npm run build && npx playwright test paradigms
 * (WIT_UI_SHOTS=<dir> also saves a screenshot of each view at 1440 and 360 px.)
 */
import assert from "node:assert/strict";
import { join } from "node:path";
import { PARADIGMS } from "../../web/src/paradigms/index.js";
import { axe, offsite, openPage, ready, settle, shots, uiTest, VIEWS, type Page } from "./fixtures.ts";

const test = uiTest("wit-paradigms");
const IDS: string[] = (PARADIGMS as { id: string }[]).map((p) => p.id);
/** Pages whose details hold charts and tables wide enough to scroll sideways at 360 px: a Why? panel's chart, Practices' timeline, usage chart and trends among them. */
const SCROLL_PAGES = ["improvements?details=1", "cost?details=1&metric=tokens.cacheHitRate", "code?details=1", "practices?details=1"];
/** Rows that scroll sideways but hold their own tab stops (the View nav, the tab bar, Code's lens and View rows, the palette's results). */
const OWN_STOPS = ".views, .tabs-in, .cv-views, .cv-lens, #pal-res";
/** Every box on the page that scrolls sideways (found by its computed style, not by the watcher's list) and what is wrong with it: each must be a named region in the tab order, and one the watcher marked must say it scrolls sideways and still need to. */
const sidewaysProblems = (page: Page) => page.evaluate((own: string) => {
  const out: string[] = [];
  for (const b of document.body.querySelectorAll<HTMLElement>("*")) {
    const over = /auto|scroll/.test(getComputedStyle(b).overflowX) && b.scrollWidth > b.clientWidth && !b.matches(own);
    const marked = b.hasAttribute("data-sx");
    const name = b.getAttribute("aria-label") ?? "";
    const at = `${b.tagName.toLowerCase()}.${[...b.classList].join(".")} "${name}"`;
    if (marked && !over) out.push(`${at} is a tab stop but fits`);
    if (!over) continue;
    if (b.getAttribute("tabindex") !== "0") out.push(`${at} scrolls sideways with no tab stop`);
    else if (b.getAttribute("role") !== "region" || !name.trim() || /^(Chart|Table),/.test(name) || (marked && !name.endsWith(", scrolls sideways"))) out.push(`${at} is not a named region`);
  }
  return out;
}, OWN_STOPS);

/** What a paradigm adds to the per-view check at 1440 px: problems found, or none. */
const AT_VIEW: Record<string, (page: Page, v: string, whys: number) => Promise<string[]>> = {
  samsara: async (page, v) => {
    const out: string[] = [];
    if (!(await page.$eval(`#sum-${v} .sam-wheel`, (e) => (e as HTMLElement).checkVisibility()))) out.push("no wheel at 1440 px");
    const hub = await page.$eval(`#sum-${v} .sam-hub-l`, (e) => e.textContent);
    if (hub !== (await page.$eval(`#tab-${v}`, (e) => e.textContent))) out.push(`the hub reads ${hub}`);
    const over = await page.$eval("#tabbar", (t) => t.scrollWidth - t.clientWidth);
    if (over > 0) out.push(`the tabs scroll by ${over}px at 1440 px`);
    return out;
  },
  matrix: async (page, v, whys) => {
    const sigs = await page.$$eval(`#sum-${v} .mx-signal .mx-sig`, (els) => els.length);
    return sigs === whys ? [] : [`${sigs} signal columns for ${whys} cards`];
  },
};

/** What a paradigm adds to the per-view check at 360 px. */
const NARROW: Record<string, (page: Page, v: string) => Promise<string[]>> = {
  samsara: async (page, v) => {
    const out: string[] = [];
    if (await page.$eval(`#sum-${v} .sam-wheel`, (e) => (e as HTMLElement).checkVisibility())) out.push("the wheel shows at 360 px");
    const list = await page.$$eval(`#sum-${v} .sam-realms a[data-sam-go]`, (as) => as.filter((a) => (a as HTMLElement).checkVisibility()).length);
    // Every view, Code › Delivery in the realm Flow had (FLOW-14) and Practices › Tools, a realm of its own beside By practice (2.16).
    if (list !== VIEWS.length + 2) out.push(`${list} realm links in the list`);
    return out;
  },
  matrix: async (page, v) => {
    const out = await page.$$eval(`#sum-${v} .mx-loc, #sum-${v} .mx-ctl, #sum-${v} .mx-pm`, (els) => els.filter((e) => { const r = e.getBoundingClientRect(); return r.left < 0 || r.right > window.innerWidth; }).length);
    return out ? [`${out} parts outside the screen`] : [];
  },
};

/** Clicks the first visible match in the page (a fresh lookup: live updates re-render, so a handle can go stale). */
const clickVisible = (page: Page, sel: string) =>
  page.evaluate((s: string) => {
    const el = [...document.querySelectorAll<HTMLElement>(s)].find((e) => e.checkVisibility() && !(e as HTMLButtonElement).disabled);
    el?.click();
    return !!el;
  }, sel);

for (const id of IDS) {
  // @req UX-4 UX-2 UX-9 UI-8 UI-9 UI-13
  test(`${id}: every view in light and dark, at the answer and with Why? and details open, is axe clean with 3–4 key numbers, every tab, no console error and no other host`, async ({ S }) => {
    const problems: string[] = [];
    for (const v of VIEWS) {
      for (const dark of [false, true]) {
        const at = `${v} ${dark ? "dark" : "light"}`;
        const { page, errors, requests } = await openPage(S, `#${v}`, { dark, paradigm: id });
        if ((await page.$eval(`#tab-${v}`, (a) => a.getAttribute("aria-selected"))) !== "true") problems.push(`${at}: tab not selected`);
        const tabs = await page.$$eval("#tabbar a[role=tab]", (as) => as.filter((a) => (a as HTMLElement).checkVisibility()).length);
        if (tabs !== VIEWS.length) problems.push(`${at}: ${tabs} visible tabs`);
        if (v !== "glossary") {
          const whys = await page.$$eval(`#sum-${v} [data-act=why]`, (els) => els.filter((e) => (e as HTMLElement).checkVisibility({ checkVisibilityCSS: true } as never)).length);
          if (whys < 3 || whys > 4) problems.push(`${at}: ${whys} visible key numbers`);
          if ((await page.$eval(`#det-${v}`, (d) => (d as HTMLElement).hidden)) !== (v !== "practices")) problems.push(`${at}: details ${v === "practices" ? "hidden" : "shown"} by default`);
          for (const p of (await AT_VIEW[id]?.(page, v, whys)) ?? []) problems.push(`${at}: ${p}`);
        }
        for (const b of await axe(page)) problems.push(`${at} (answer): ${b}`);
        if (shots) await page.screenshot({ path: join(shots, `${id}-${v}${dark ? "-dark" : ""}.png`), fullPage: true });
        if (v !== "glossary") {
          // A "Why?" open, then (where a view has the control) details too: every chart and table is checked.
          await clickVisible(page, `#sum-${v} [data-act=why]`);
          await page.waitForFunction(() => location.hash.includes("metric=") && !!document.querySelector("#why-panel"));
          if (v !== "practices") {
            await clickVisible(page, `#sum-${v} [data-act=details][aria-expanded=false]`);
            await page.waitForFunction((x: string) => !(document.getElementById(`det-${x}`) as HTMLElement).hidden && location.hash.includes("details=1"), v);
          }
          await settle(page);
          for (const b of await axe(page)) problems.push(`${at} (why and details): ${b}`);
          if (shots && !dark) await page.screenshot({ path: join(shots, `${id}-${v}-deep.png`), fullPage: true });
        }
        for (const e of errors) problems.push(`${at}: console ${e}`);
        for (const u of offsite(S, requests)) problems.push(`${at}: network ${u}`);
        await page.close();
      }
    }
    assert.deepEqual(problems, []);
  });

  // @req UX-4 UI-13
  test(`${id} at 360 px: no sideways scroll on any view with its details open, axe clean, no console error`, async ({ S }) => {
    const problems: string[] = [];
    for (const v of VIEWS) {
      const { page, errors } = await openPage(S, `#${v}${v === "glossary" || v === "practices" ? "" : "?details=1"}`, { width: 360, height: 780, paradigm: id });
      const [sw, w] = (await page.evaluate(() => [document.documentElement.scrollWidth, window.innerWidth])) as [number, number];
      if (sw > w) problems.push(`${v}: page is ${sw}px wide in a ${w}px window`);
      if (v !== "glossary") for (const p of (await NARROW[id]?.(page, v)) ?? []) problems.push(`${v}: ${p}`);
      for (const b of await axe(page)) problems.push(`${v} 360: ${b}`);
      for (const e of errors) problems.push(`${v}: console ${e}`);
      if (shots) await page.screenshot({ path: join(shots, `${id}-${v}-360.png`), fullPage: true });
      await page.close();
    }
    assert.deepEqual(problems, []);
  });

  // @req UI-13 UX-4
  test(`${id} at 360 px: every chart and table wider than its box is a named tab stop the arrows scroll, and no tab stop once it fits`, async ({ S }) => {
    const problems: string[] = [];
    let shown: { page: Page; v: string } | null = null;
    for (const v of SCROLL_PAGES) {
      const { page, errors } = await openPage(S, `#${v}`, { width: 360, height: 780, paradigm: id });
      await settle(page);
      // Until a page has shown one, give its wide boxes time to arrive (the data can come after settle under load).
      if (!shown) await page.waitForSelector("[data-sx]", { timeout: 5_000 }).catch(() => null);
      // Wait until nothing is wrong (a live re-render can be mid-way), then list what still is.
      await page.waitForFunction((own: string) => [...document.body.querySelectorAll<HTMLElement>("*")].every((b) => b.matches(own) || !/auto|scroll/.test(getComputedStyle(b).overflowX) || b.scrollWidth <= b.clientWidth || b.hasAttribute("tabindex")), OWN_STOPS, { timeout: 10_000 }).catch(() => null);
      for (const p of await sidewaysProblems(page)) problems.push(`${v}: ${p}`);
      for (const e of errors) problems.push(`${v}: console ${e}`);
      if (!shown && (await page.$("[data-sx]"))) shown = { page, v };
      else await page.close();
    }
    assert.deepEqual(problems, []);
    assert.ok(shown, "no chart or table scrolls sideways at 360 px in any of these views");
    const { page, v } = shown;
    // From the box's section, Tab reaches the box with a visible focus ring, and the arrows scroll it
    // (tried again if a live re-render draws the box afresh under the keyboard).
    let scrolled = false;
    for (let attempt = 0; attempt < 3 && !scrolled; attempt++) {
      await page.evaluate(() => { const sec = document.querySelector("[data-sx]")!.closest("section") ?? document.body; sec.tabIndex = -1; sec.focus(); });
      let ring = false;
      for (let i = 0; i < 40 && !ring; i++) {
        await page.keyboard.press("Tab");
        ring = await page.evaluate(() => { const a = document.activeElement as HTMLElement; if (!a?.hasAttribute("data-sx")) return false; const c = getComputedStyle(a); return c.outlineStyle === "solid" && c.outlineWidth === "2px" && c.outlineOffset === "-2px"; });
      }
      assert.ok(ring, `${v}: Tab from the section never reached a box that scrolls sideways with the shell's focus ring (2px solid, drawn inside)`);
      await page.keyboard.press("ArrowRight");
      await page.keyboard.press("ArrowRight");
      scrolled = await page.waitForFunction(() => { const a = document.activeElement as HTMLElement; return a.hasAttribute("data-sx") && a.scrollLeft > 0; }, null, { timeout: 5_000 }).then(() => true, () => false);
    }
    assert.ok(scrolled, `${v}: the arrows never scrolled the focused box`);
    const box = await page.evaluateHandle(() => document.activeElement as HTMLElement);
    // Wide enough for it to fit, it is no tab stop and reads as drawn; narrow again, a tab stop again.
    await page.setViewportSize({ width: 1440, height: 900 });
    // (A design that draws the view afresh at 1440 px lets the old box go: then only the page is read.)
    await page.waitForFunction((b) => !document.querySelector("[data-sx]") && (!b.isConnected || (!b.hasAttribute("tabindex") && !/scrolls sideways/.test(b.getAttribute("aria-label") ?? ""))), box);
    await page.setViewportSize({ width: 360, height: 780 });
    await page.waitForFunction(() => !!document.querySelector("[data-sx][tabindex='0'][role=region]"));
    await page.close();
  });

  // @req UX-4 UI-13 UI-8
  test(`${id} by keyboard: the arrows walk every tab and wrap; Tab reaches every Why? and ⓘ with a visible focus indicator`, async ({ S }) => {
    const { page, errors } = await openPage(S, "#overview", { paradigm: id });
    await page.focus("#tab-overview");
    for (let i = 1; i <= VIEWS.length; i++) {
      const next = VIEWS[i % VIEWS.length]!;
      await page.keyboard.press("ArrowRight");
      await page.waitForFunction((v: string) => location.hash.startsWith(`#${v}`) && document.activeElement?.id === `tab-${v}`, next);
    }
    await ready(page, "overview", id);
    const want = await page.$$eval("#sum-overview [data-act=why], #sum-overview [data-act=info]", (els) => els.filter((e) => (e as HTMLElement).checkVisibility()).map((e) => `${(e as HTMLElement).dataset.act}:${(e as HTMLElement).dataset.metric}`));
    assert.ok(want.length >= 6, `${want.length} Why? and ⓘ controls`);
    await page.evaluate(() => { (document.activeElement as HTMLElement | null)?.blur(); window.scrollTo(0, 0); });
    const reached = new Map<string, boolean>();
    for (let i = 0; i < 200 && reached.size < want.length; i++) {
      await page.keyboard.press("Tab");
      const s = await page.evaluate(() => {
        const a = document.activeElement as HTMLElement | null;
        if (!a?.closest("#sum-overview") || !a.dataset.act) return null;
        const shows = (c: CSSStyleDeclaration) => (c.outlineStyle !== "none" && parseFloat(c.outlineWidth) > 0) || c.boxShadow !== "none";
        return { key: `${a.dataset.act}:${a.dataset.metric}`, ring: shows(getComputedStyle(a)) || shows(getComputedStyle(a, "::after")) };
      });
      if (s && want.includes(s.key)) reached.set(s.key, s.ring);
    }
    assert.deepEqual([...reached.keys()].sort(), [...want].sort(), "every Why? and ⓘ is a tab stop");
    assert.deepEqual([...reached].filter(([, ring]) => !ring).map(([k]) => k), [], "each shows where the focus is");
    assert.deepEqual(errors, []);
    await page.close();
  });
}
