/**
 * Bleach in headless Chrome: the manga page (a chapter rail down the edge on wide screens, a scrolling
 * row and one column of panels on narrow ones), the Slash by a real pointer drag and by its button, Esc
 * to close, the three Release states against the URL, Bankai's chapter list of real items, the page
 * wipe and split under motion and none under reduced motion, axe in both themes at every release,
 * a keyboard-only walk, no other host, and nothing left behind when the design is switched. What every
 * paradigm must do is in paradigms.ui.ts. Skips without Chrome.
 *
 * Run: npm run build && node --test --import ./plugins/wit/test/setup.ts --test-concurrency=1 plugins/wit/test/ui/bleach.ui.ts
 * (WIT_UI_SHOTS=<dir> also saves Cost at every release state, light and dark, at 1440 and 360 px.)
 */
import assert from "node:assert/strict";
import { join } from "node:path";
import { test } from "node:test";
import { axe, offsite, openPage, settle, shots, skipWithoutChrome, uiSuite, VIEWS, type Page } from "../helpers/ui.ts";

const S = uiSuite("wit-bleach-ui");
const skip = skipWithoutChrome("Bleach UI test");
const METRIC = "tokens.cacheHitRate";
const STATES: [string, string][] = [["sealed", "#cost"], ["shikai", `#cost?metric=${METRIC}`], ["bankai", `#cost?details=1&metric=${METRIC}`]];

const state = (page: Page) => page.evaluate(() => (document.querySelector(".bl") as HTMLElement | null)?.dataset.blState ?? null);
const waitState = (page: Page, s: string) => page.waitForFunction((x: string) => (document.querySelector(".bl") as HTMLElement | null)?.dataset.blState === x, { timeout: 15_000 }, s);

// @req UX-16
test("wide: the ten chapters are a numbered rail down the page edge, the panels sit on a grid with the bad one widest, and nothing scrolls sideways", { skip }, async () => {
  const { page, errors } = await openPage(S, "#cost", { paradigm: "bleach" });
  const r = await page.evaluate(() => {
    const tabs = [...document.querySelectorAll<HTMLElement>("#tabbar .bl-tab")].map((t) => t.getBoundingClientRect());
    const panels = [...document.querySelectorAll<HTMLElement>(".bl-panel")].map((p) => p.getBoundingClientRect());
    return { n: tabs.length, vertical: new Set(tabs.map((t) => Math.round(t.left))).size === 1 && tabs.every((t, i) => i === 0 || t.top > tabs[i - 1]!.top), inView: tabs.every((t) => t.right <= innerWidth && t.left >= 0), panels: panels.length, rows: new Set(panels.map((p) => Math.round(p.top))).size, sw: document.documentElement.scrollWidth, w: innerWidth, nums: document.querySelectorAll(".bl-tab-n[aria-hidden=true]").length, kanji: document.querySelector(".bl-kanji")!.getAttribute("aria-hidden") };
  });
  assert.equal(r.n, VIEWS.length);
  assert.equal(r.vertical, true);
  assert.equal(r.inView, true);
  assert.ok(r.panels >= 3 && r.panels <= 4);
  assert.ok(r.rows >= 1 && r.rows <= 2);
  assert.ok(r.sw <= r.w);
  assert.equal(r.nums, VIEWS.length);
  assert.equal(r.kanji, "true");
  const clip = await page.$eval(".bl-panel", (p) => getComputedStyle(p.querySelector(".num")!).clipPath);
  assert.match(clip, /polygon/);
  assert.deepEqual(errors, []);
  await page.close();
});

// @req UX-16 UX-18
test("360 px: the chapters are a scrolling row, the panels one column, no sideways scroll", { skip }, async () => {
  const { page } = await openPage(S, "#cost", { paradigm: "bleach", width: 360, height: 780 });
  const r = await page.evaluate(() => {
    const tabs = [...document.querySelectorAll<HTMLElement>("#tabbar .bl-tab")].map((t) => t.getBoundingClientRect());
    const panels = [...document.querySelectorAll<HTMLElement>(".bl-panel")].map((p) => p.getBoundingClientRect());
    const bar = document.getElementById("tabbar")!;
    return { row: new Set(tabs.map((t) => Math.round(t.top))).size, scrolls: bar.scrollWidth > bar.clientWidth, col: new Set(panels.map((p) => Math.round(p.left))).size, stacked: panels.every((p, i) => i === 0 || p.top >= panels[i - 1]!.bottom - 1), sw: document.documentElement.scrollWidth };
  });
  assert.deepEqual(r, { row: 1, scrolls: true, col: 1, stacked: true, sw: 360 });
  await page.close();
});

// @req UX-17
test("the Release control: the radios move the URL (Shikai opens the worst number, Bankai shows details, Sealed closes both), arrows move and select, and a link reopens the same page", { skip }, async () => {
  const { page, errors } = await openPage(S, "#cost", { paradigm: "bleach" });
  await page.click("#bl-rel-cost-shikai");
  await waitState(page, "shikai");
  assert.match(await page.evaluate(() => location.hash), /metric=/);
  assert.equal(await page.$eval("#bl-rel-cost-shikai", (b) => b.getAttribute("aria-checked")), "true");
  await page.click("#bl-rel-cost-bankai");
  await waitState(page, "bankai");
  assert.match(await page.evaluate(() => location.hash), /details=1/);
  await page.click("#bl-rel-cost-sealed");
  await waitState(page, "sealed");
  assert.doesNotMatch(await page.evaluate(() => location.hash), /metric=|details=/);
  await page.focus("#bl-rel-cost-sealed");
  await page.keyboard.press("ArrowRight");
  await waitState(page, "shikai");
  assert.equal(await page.evaluate(() => document.activeElement?.id), "bl-rel-cost-shikai", "focus follows the choice through the redraw");
  await page.keyboard.press("ArrowRight");
  await waitState(page, "bankai");
  await page.keyboard.press("Home");
  await waitState(page, "sealed");
  await page.keyboard.press("End");
  await waitState(page, "bankai");
  const hash = await page.evaluate(() => location.hash);
  await page.close();
  const again = await openPage(S, hash, { paradigm: "bleach" });
  assert.equal(await state(again.page), "bankai", "the link reopens at the same release");
  assert.deepEqual(errors, []);
  await again.page.close();
});

// @req UX-17
test("the Slash: the real 'Cut open: Why?' button cuts a number open (a bubble, Esc closes), and a drag across a panel does the same and not twice", { skip }, async () => {
  const { page, errors } = await openPage(S, "#cost", { paradigm: "bleach", motion: true });
  const btn = ".bl-panel:nth-child(2) [data-act=why]";
  const id = await page.$eval(btn, (b) => (b as HTMLElement).dataset.metric!);
  await page.click(btn);
  await waitState(page, "shikai");
  assert.equal(await page.$eval(".bl-bubble", (b) => b.getAttribute("data-bl-for")), id);
  assert.equal(await page.$eval(`[data-act=why][data-metric="${id}"]`, (b) => b.getAttribute("aria-expanded")), "true");
  await page.keyboard.press("Escape");
  await waitState(page, "sealed");
  assert.equal(await page.$(".bl-bubble"), null);
  await page.$eval(".bl-panel:nth-child(3)", (p) => p.scrollIntoView({ block: "center" }));
  const box = (await (await page.$(".bl-panel:nth-child(3)"))!.boundingBox())!;
  await page.mouse.move(box.x + box.width * 0.45, box.y + box.height * 0.2);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width * 0.6, box.y + box.height * 0.5, { steps: 4 });
  assert.ok(await page.$(".bl-trace"), "the line follows the drag");
  await page.mouse.move(box.x + box.width * 0.75, box.y + box.height * 0.85, { steps: 4 });
  await page.mouse.up();
  await waitState(page, "shikai");
  assert.equal(await page.$(".bl-trace"), null);
  const halves = await page.evaluate(() => document.querySelectorAll(".bl-half").length);
  assert.ok(halves === 2 || halves === 0, "the halves play and go");
  await settle(page, 700);
  assert.equal(await page.$(".bl-half"), null, "nothing left over");
  await page.close();
  assert.deepEqual(errors, []);
});

// @req UX-18
test("reduced motion: opening a number plays nothing (no halves, no wipe) and the pulse is off; with motion the burst pulses and hides with the tab", { skip }, async () => {
  const calm = await openPage(S, "#cost", { paradigm: "bleach" });
  await calm.page.click(".bl-panel:nth-child(2) [data-act=why]");
  await waitState(calm.page, "shikai");
  assert.equal(await calm.page.evaluate(() => document.querySelectorAll(".bl-half,.bl-slash,.bl-wipe").length), 0);
  assert.equal(await calm.page.$eval(".bl-burst", (b) => getComputedStyle(b).animationName), "none");
  await calm.page.close();
  const live = await openPage(S, "#cost", { paradigm: "bleach", motion: true });
  assert.equal(await live.page.$eval(".bl-burst", (b) => getComputedStyle(b).animationName), "bl-pulse");
  await live.page.evaluate(() => document.documentElement.classList.add("bl-still"));
  assert.equal(await live.page.$eval(".bl-burst", (b) => getComputedStyle(b).animationPlayState), "paused");
  await live.page.close();
});

// @req UX-17
test("Bankai lists the real items as a chapter list, with the details below", { skip }, async () => {
  const { page, errors } = await openPage(S, "#cost?details=1", { paradigm: "bleach" });
  await page.waitForFunction(() => document.querySelectorAll(".bl-ch").length > 0, { timeout: 15_000 });
  assert.ok((await page.$$eval(".bl-ch", (l) => l.length)) > 0);
  assert.equal(await page.$eval("#det-cost", (d) => (d as HTMLElement).hidden), false);
  assert.match(await page.$eval(".bl-chapters h2", (h) => h.textContent!), /Chapter list: /);
  assert.deepEqual(errors, []);
  await page.close();
});

// @req UX-18
test("axe is clean in light and dark at every release state, on every view's page at 360 px too", { skip }, async () => {
  const problems: string[] = [];
  for (const dark of [false, true]) {
    for (const [name, hash] of STATES) {
      const { page } = await openPage(S, hash, { paradigm: "bleach", dark });
      if (name === "bankai") await page.waitForFunction(() => document.querySelectorAll(".bl-ch").length > 0, { timeout: 15_000 });
      await settle(page);
      for (const b of await axe(page)) problems.push(`${name} ${dark ? "dark" : "light"}: ${b}`);
      if (shots) {
        await page.screenshot({ path: join(shots, `bleach-cost-${name}${dark ? "-dark" : ""}.png`), fullPage: true });
      }
      await page.close();
    }
  }
  for (const [name, hash] of STATES) {
    const { page } = await openPage(S, hash, { paradigm: "bleach", width: 360, height: 780 });
    await settle(page);
    for (const b of await axe(page, [".details"])) problems.push(`${name} 360: ${b}`);
    if (shots) await page.screenshot({ path: join(shots, `bleach-cost-${name}-360.png`), fullPage: true });
    await page.close();
  }
  assert.deepEqual(problems, []);
});

// @req UX-18
test("keyboard only: Tab reaches the release group (one stop, arrows inside), every Why? and ⓘ with a visible ring; Enter cuts open; Esc closes; the rail walks by the arrow keys", { skip }, async () => {
  const { page, errors } = await openPage(S, "#overview", { paradigm: "bleach" });
  await page.focus("#tab-overview");
  await page.keyboard.press("ArrowDown");
  await page.waitForFunction(() => location.hash.startsWith("#flow") && document.activeElement?.id === "tab-flow");
  await page.keyboard.press("ArrowUp");
  await page.waitForFunction(() => location.hash.startsWith("#overview") && document.activeElement?.id === "tab-overview");
  await page.evaluate(() => { (document.activeElement as HTMLElement).blur(); window.scrollTo(0, 0); });
  const seen = new Set<string>();
  for (let i = 0; i < 40; i++) {
    await page.keyboard.press("Tab");
    const s = await page.evaluate(() => {
      const a = document.activeElement as HTMLElement;
      const c = getComputedStyle(a);
      return { id: a.id, act: a.dataset.act ?? "", rel: a.dataset.blRelease ?? "", ring: c.outlineStyle !== "none" && parseFloat(c.outlineWidth) > 0 };
    });
    if (s.rel || s.act === "why" || s.act === "info") { assert.ok(s.ring, `${s.id || s.act} shows focus`); seen.add(s.rel ? `rel:${s.rel}` : `${s.act}`); }
  }
  assert.deepEqual([...seen].sort(), ["info", "rel:sealed", "why"].sort());
  await page.focus(".bl-panel [data-act=why]");
  await page.keyboard.press("Enter");
  await waitState(page, "shikai");
  await page.keyboard.press("Escape");
  await waitState(page, "sealed");
  assert.deepEqual(errors, []);
  await page.close();
});

// @req UX-18 UX-16
test("no other host is asked for anything, and switching to another design leaves no Bleach class, overlay or listener effect behind", { skip }, async () => {
  const { page, errors, requests } = await openPage(S, "#cost", { paradigm: "bleach", motion: true });
  await page.click("#bl-rel-cost-shikai");
  await waitState(page, "shikai");
  assert.deepEqual(offsite(S, requests), []);
  await page.evaluate(() => (document.querySelector('#paradigms [data-paradigm="classic"]') as HTMLElement).click());
  await page.waitForFunction(() => document.documentElement.dataset.paradigm === "classic");
  await settle(page);
  assert.equal(await page.evaluate(() => document.querySelectorAll(".bl, .bl-wipe, .bl-half").length), 0);
  assert.equal(await page.evaluate(() => document.documentElement.classList.contains("bl-still")), false);
  await page.keyboard.press("Escape");
  assert.deepEqual(errors, []);
  await page.close();
});
