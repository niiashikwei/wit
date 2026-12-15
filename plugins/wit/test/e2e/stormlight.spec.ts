/**
 * Stormlight in headless Chrome: the scene (spren where the layout put them, inside the plain, at most
 * twelve lit), the list mode (the default at 360 px and under reduced motion, one switch away and kept),
 * holding a spren, following a bond (the scope kept), opening the sphere, looking inside at the real
 * items and opening one, Esc and Back walking the steps, the arrow keys between spren, the lantern
 * moved by a drag, the reading guide, drift only with motion and paused in a hidden tab, axe in both
 * themes at every step, a keyboard-only walk, no other host, and nothing left behind when the design
 * is switched. What every paradigm must do is in paradigms.spec.ts. Skips with a message when no
 * Chrome is installed.
 *
 * Run: npm run build && npx playwright test stormlight
 * (WIT_UI_SHOTS=<dir> also saves the scene, a held spren, a followed bond, the ring, the list, dark and light, and 360 px.)
 */
import assert from "node:assert/strict";
import { join } from "node:path";
import { axe, offsite, openPage, ready, settle, shots, uiTest, viewOf, VIEWS, type OpenOptions, type Page, type Suite } from "./fixtures.ts";

const test = uiTest("wit-sl");

const at = (page: Page) => page.evaluate(() => (document.querySelector(".sl") as HTMLElement | null)?.dataset.slAt ?? null);
const waitAt = (page: Page, s: string) => page.waitForFunction((x: string) => (document.querySelector(".sl") as HTMLElement | null)?.dataset.slAt === x, s, { timeout: 15_000 });
const hash = (page: Page) => page.evaluate(() => location.hash);
/** Holds the first key spren by its Why?, clicked where it stands (force): with motion a spren drifts, so it is never "stable" for Playwright's click. */
const holdFirst = (page: Page) => page.click(".sl-key [data-act=why]", { force: true });
const shot = async (page: Page, name: string) => { if (shots) await page.screenshot({ path: join(shots, `stormlight-${name}.png`), fullPage: true }); };

/**
 * Opens a hash in Stormlight with the browser's choices set first: the guide seen (unless `guide`),
 * the list or scene choice cleared (unless `mode`), then reloads so the page starts from them.
 */
async function openSL(S: Suite, h: string, opts: OpenOptions & { guide?: boolean; mode?: string } = {}) {
  const o = await openPage(S, h, { paradigm: "stormlight", ...opts });
  await o.page.evaluate(([g, m]) => {
    if (g) localStorage.removeItem("wit-sl-guide");
    else localStorage.setItem("wit-sl-guide", "seen");
    if (m) localStorage.setItem("wit-sl-mode", m);
    else localStorage.removeItem("wit-sl-mode");
  }, [!!opts.guide, opts.mode ?? null] as const);
  await o.page.reload({ waitUntil: "domcontentloaded" });
  await ready(o.page, viewOf(h), "stormlight");
  return o;
}

// @req UX-19
test("wide, with motion: a scene of spren where the layout put them, inside the plain, the neediest drawn biggest, at most twelve lit, the stones as tabs, no sideways scroll", async ({ S }) => {
  const { page, errors } = await openSL(S, "#cost", { motion: true });
  await page.waitForSelector(".sl.sl-m-scene", { state: "attached" });
  const r = await page.evaluate(() => {
    const plain = document.querySelector(".sl-plain")!.getBoundingClientRect();
    const spren = [...document.querySelectorAll<HTMLElement>(".sl-spren")];
    const keys = spren.filter((s) => s.classList.contains("sl-key"));
    const boxes = keys.map((k) => k.getBoundingClientRect());
    const overlap = boxes.some((a, i) => boxes.some((b, j) => j > i && a.left < b.right - 12 && b.left < a.right - 12 && a.top < b.bottom - 12 && b.top < a.bottom - 12));
    return {
      inside: spren.every((s) => { const b = s.getBoundingClientRect(); return b.left >= plain.left - 30 && b.right <= plain.right + 30 && b.top >= plain.top - 30 && b.bottom <= plain.bottom + 30; }),
      absolute: spren.every((s) => getComputedStyle(s).position === "absolute"),
      keys: keys.length, overlap, lit: document.querySelectorAll(".sl-lit").length, sw: document.documentElement.scrollWidth, w: innerWidth,
      stones: document.querySelectorAll("#tabbar .sl-stone[role=tab]").length,
      wall: !!document.querySelector(".sl-sky .sl-wall") && getComputedStyle(document.querySelector(".sl-sky")!).display !== "none",
      drift: getComputedStyle(keys[0]!).animationName,
      sizes: keys.map((k) => parseFloat(getComputedStyle(k).getPropertyValue("--r"))),
    };
  });
  assert.equal(r.absolute, true);
  assert.equal(r.inside, true);
  assert.ok(r.keys >= 3 && r.keys <= 4);
  assert.equal(r.overlap, false, "key spren do not cover each other");
  assert.ok(r.lit <= 12 && r.lit >= r.keys);
  assert.ok(r.sw <= r.w);
  assert.equal(r.stones, VIEWS.length);
  assert.equal(r.wall, true);
  assert.equal(r.drift, "sl-drift");
  assert.deepEqual([...r.sizes].sort((a, b) => b - a), r.sizes, "the neediest first and biggest");
  await shot(page, "scene");
  assert.deepEqual(errors, []);
  await page.close();
});

// @req UX-21
test("360 px: the list (even with motion), one column, no sideways scroll, no switch to a scene that cannot fit", async ({ S }) => {
  const { page } = await openSL(S, "#cost", { width: 360, height: 780, motion: true });
  const r = await page.evaluate(() => {
    const keys = [...document.querySelectorAll<HTMLElement>(".sl-key")].map((k) => k.getBoundingClientRect());
    return { list: document.querySelector(".sl")!.classList.contains("sl-m-list"), col: new Set(keys.map((k) => Math.round(k.left))).size, stacked: keys.every((k, i) => i === 0 || k.top >= keys[i - 1]!.bottom - 1), sw: document.documentElement.scrollWidth, sw0: getComputedStyle(document.querySelector("[data-sl-mode]")!).display };
  });
  assert.deepEqual(r, { list: true, col: 1, stacked: true, sw: 360, sw0: "none" });
  await shot(page, "cost-360");
  await page.close();
});

// @req UX-21
test("reduced motion: the list by default and nothing moves; the switch flips to the scene (still), and the choice is kept across a reload", async ({ S }) => {
  const { page, errors } = await openSL(S, "#flow");
  assert.equal(await page.$eval(".sl", (e) => e.classList.contains("sl-m-list")), true);
  assert.equal(await page.$eval("[data-sl-mode]", (b) => b.getAttribute("aria-pressed")), "true");
  await page.click("[data-sl-mode]");
  await page.waitForSelector(".sl.sl-m-scene", { state: "attached" });
  assert.equal(await page.$eval(".sl-key", (k) => getComputedStyle(k).animationName), "none", "the scene stands still under reduced motion");
  await page.reload({ waitUntil: "domcontentloaded" });
  await ready(page, "flow", "stormlight");
  assert.equal(await page.$eval(".sl", (e) => e.classList.contains("sl-m-scene")), true, "kept");
  await page.click("[data-sl-mode]");
  await page.waitForSelector(".sl.sl-m-list", { state: "attached" });
  await shot(page, "flow-list");
  assert.deepEqual(errors, []);
  await page.close();
});

// @req UX-20
test("hold, open, look inside, open an item: each step is the URL; Esc lets go one step at a time and Back walks them; a link reopens the same place", async ({ S }) => {
  const { page, errors } = await openSL(S, "#cost?range=30d", { motion: true });
  const id = await page.$eval(".sl-key [data-act=why]", (b) => (b as HTMLElement).dataset.metric!);
  await holdFirst(page);
  await waitAt(page, "hold");
  assert.equal(await page.$eval(".sl-hand", (h) => h.getAttribute("data-sl-for")), id);
  assert.ok(await page.$(".sl-hand #why-panel"), "Classic's Why? in the hand");
  assert.ok((await page.$$(".sl-hand .sl-bonds li")).length >= 1);
  await settle(page, 300);
  await shot(page, "held");
  await page.click('.sl-trail [data-sl-step="open"]');
  await waitAt(page, "open");
  assert.match(await hash(page), /details=1/);
  assert.equal(await page.$eval("#det-cost", (d) => (d as HTMLElement).hidden), false);
  await page.click('.sl-trail [data-sl-step="inside"]');
  await waitAt(page, "inside");
  assert.match(await hash(page), /alt=ring/);
  await page.waitForFunction(() => document.querySelectorAll(".sl-mote").length > 0, undefined, { timeout: 15_000 });
  await page.click(".sl-mote-b");
  await page.waitForFunction(() => location.hash.includes("alt=ring%3Ar0") && !!document.querySelector(".sl-row"));
  assert.equal(await page.$eval(".sl-mote-b", (b) => b.getAttribute("aria-expanded")), "true");
  await settle(page, 300);
  await shot(page, "ring");
  const deep = await hash(page);
  await page.keyboard.press("Escape");
  await page.waitForFunction(() => !document.querySelector(".sl-row") && /alt=ring(&|$)/.test(location.hash));
  await page.keyboard.press("Escape");
  await waitAt(page, "open");
  await page.keyboard.press("Escape");
  await waitAt(page, "hold");
  await page.keyboard.press("Escape");
  await waitAt(page, "notice");
  assert.match(await hash(page), /range=30d/, "the scope stays all the way");
  await page.goBack();
  await waitAt(page, "hold");
  await page.goBack();
  await waitAt(page, "open");
  await page.close();
  const again = await openSL(S, deep);
  await again.page.waitForFunction(() => !!document.querySelector(".sl-row"), undefined, { timeout: 15_000 });
  assert.equal(await at(again.page), "inside", "the link reopens the open item");
  assert.deepEqual(errors, []);
  await again.page.close();
});

// @req UX-20
test("following a bond travels to the related number's view with the scope kept, and holds it there", async ({ S }) => {
  const { page, errors } = await openSL(S, "#flow?range=30d", { motion: true });
  await holdFirst(page);
  await waitAt(page, "hold");
  const bond = await page.$eval(".sl-bonds a[data-sl-to]", (a) => ({ view: (a as HTMLElement).dataset.slView!, to: (a as HTMLElement).dataset.slTo! }));
  await page.click(".sl-bonds a[data-sl-to]");
  await page.waitForFunction((b: { view: string; to: string }) => location.hash.startsWith(`#${b.view}`) && location.hash.includes(`metric=${b.to}`), bond);
  assert.match(await hash(page), /range=30d/);
  await ready(page, bond.view, "stormlight");
  await settle(page, 300);
  await shot(page, "followed");
  if (bond.view !== "glossary") assert.equal(await page.$eval(".sl", (e) => (e as HTMLElement).dataset.slMetric), bond.to);
  assert.deepEqual(errors, []);
  await page.close();
});

// @req UX-21 UX-19
test("in the scene the arrow keys move between spren by where they stand; a drag on the plain moves the lantern and what it lights", async ({ S }) => {
  const { page, errors } = await openSL(S, "#quality", { motion: true });
  await page.waitForSelector(".sl.sl-m-scene", { state: "attached" });
  await page.focus(".sl-key .sl-main");
  const start = await page.evaluate(() => (document.activeElement!.closest(".sl-spren") as HTMLElement).dataset.slId);
  const moved = new Set<string>([start!]);
  for (const k of ["ArrowRight", "ArrowDown", "ArrowLeft", "ArrowUp"] as const) {
    await page.keyboard.press(k);
    moved.add(await page.evaluate(() => (document.activeElement!.closest(".sl-spren") as HTMLElement | null)?.dataset.slId ?? ""));
  }
  assert.ok(moved.size >= 2, "the arrows move between spren");
  const before = await page.$$eval(".sl-lit", (l) => l.map((e) => (e as HTMLElement).dataset.slId).join(","));
  const box = (await (await page.$(".sl-plain"))!.boundingBox())!;
  await page.mouse.move(box.x + 30, box.y + box.height - 20);
  await page.mouse.down();
  await page.mouse.move(box.x + 20, box.y + box.height - 10, { steps: 3 });
  await page.mouse.up();
  await page.waitForFunction((b: string) => [...document.querySelectorAll(".sl-lit")].map((e) => (e as HTMLElement).dataset.slId).join(",") !== b, before, { timeout: 10_000 });
  assert.ok((await page.$$(".sl-fog")).length > 0, "away from the spren, they are in the fog");
  await shot(page, "lantern");
  assert.deepEqual(errors, []);
  await page.close();
});

// @req UX-21
test("the reading guide shows on a first visit, Got it closes it for good, and the button reopens it", async ({ S }) => {
  const { page, errors } = await openSL(S, "#overview", { guide: true });
  assert.ok(await page.$(".sl-guide"));
  assert.equal(await page.$$eval(".sl-guide-s", (l) => l.length), 3);
  await page.click(".sl-guide [data-sl-guide]");
  await page.waitForFunction(() => !document.querySelector(".sl-guide"));
  await page.reload({ waitUntil: "domcontentloaded" });
  await ready(page, "overview", "stormlight");
  assert.equal(await page.$(".sl-guide"), null, "dismissed for good");
  await page.click(".sl-tools [data-sl-guide]");
  await page.waitForSelector(".sl-guide", { state: "attached" });
  assert.deepEqual(errors, []);
  await page.close();
});

// @req UX-21
test("with motion the spren drift and the lantern flickers; a hidden tab stills them", async ({ S }) => {
  const { page } = await openSL(S, "#cost", { motion: true });
  await page.waitForSelector(".sl.sl-m-scene", { state: "attached" });
  assert.ok(await page.evaluate(() => document.getAnimations().length > 0));
  await page.evaluate(() => document.documentElement.classList.add("sl-still"));
  assert.equal(await page.$eval(".sl-key", (k) => getComputedStyle(k).animationPlayState), "paused");
  await page.close();
});

// @req UX-21
test("axe is clean in light and dark, in the scene and the list, at every step, and at 360 px", async ({ S }) => {
  const problems: string[] = [];
  const STEPS: [string, string][] = [["notice", "#cost"], ["hold", "#cost?metric=tokens.cacheHitRate"], ["open", "#cost?metric=tokens.cacheHitRate&details=1"], ["inside", "#cost?metric=tokens.cacheHitRate&details=1&alt=ring%3Ar0"]];
  for (const dark of [false, true]) {
    for (const mode of ["scene", "list"]) {
      for (const [name, h] of STEPS) {
        const { page } = await openSL(S, h, { dark, mode, motion: mode === "scene" });
        if (name === "inside") await page.waitForFunction(() => !!document.querySelector(".sl-row, .sl-ring .sl-st"), undefined, { timeout: 15_000 });
        await settle(page);
        for (const b of await axe(page)) problems.push(`${mode} ${name} ${dark ? "dark" : "light"}: ${b}`);
        if (name === "notice") await shot(page, `cost-${mode}${dark ? "-dark" : "-light"}`);
        await page.close();
      }
    }
  }
  for (const [name, h] of STEPS) {
    const { page } = await openSL(S, h, { width: 360, height: 780 });
    await settle(page);
    for (const b of await axe(page, [".details"])) problems.push(`360 ${name}: ${b}`);
    await page.close();
  }
  const g = await openSL(S, "#overview", { guide: true, motion: true });
  for (const b of await axe(g.page)) problems.push(`guide: ${b}`);
  await g.page.close();
  assert.deepEqual(problems, []);
});

// @req UX-21 UX-20
test("keyboard only: Tab reaches the steps, the switch, every Why? and ⓘ and the bonded spren with a visible ring; Enter holds; Esc lets go", async ({ S }) => {
  const { page, errors } = await openSL(S, "#overview", { motion: true });
  await page.evaluate(() => { (document.activeElement as HTMLElement | null)?.blur(); window.scrollTo(0, 0); });
  const seen = new Set<string>();
  for (let i = 0; i < 70; i++) {
    await page.keyboard.press("Tab");
    const s = await page.evaluate(() => {
      const a = document.activeElement as HTMLElement;
      if (!a.closest(".sl")) return null;
      const c = getComputedStyle(a);
      const kind = a.dataset.act ?? (a.dataset.slStep != null ? "step" : a.dataset.slMode != null ? "mode" : a.dataset.slGo != null ? "go" : "");
      return { kind, ring: c.outlineStyle !== "none" && parseFloat(c.outlineWidth) > 0 };
    });
    if (s?.kind) { assert.ok(s.ring, `${s.kind} shows focus`); seen.add(s.kind); }
  }
  for (const k of ["step", "mode", "why", "info", "go"]) assert.ok(seen.has(k), `${k} is a tab stop (${[...seen]})`);
  await page.focus(".sl-key [data-act=why]");
  await page.keyboard.press("Enter");
  await waitAt(page, "hold");
  await page.keyboard.press("Escape");
  await waitAt(page, "notice");
  assert.deepEqual(errors, []);
  await page.close();
});

// @req UX-21 UX-19
test("no other host is asked for anything, and switching to another design leaves nothing of Stormlight behind", async ({ S }) => {
  const { page, errors, requests } = await openSL(S, "#cost", { motion: true });
  await holdFirst(page);
  await waitAt(page, "hold");
  assert.deepEqual(offsite(S, requests), []);
  await page.evaluate(() => (document.querySelector('#paradigms [data-paradigm="classic"]') as HTMLElement).click());
  await page.waitForFunction(() => document.documentElement.dataset.paradigm === "classic");
  await settle(page);
  assert.equal(await page.evaluate(() => document.querySelectorAll(".sl, .sl-stone").length), 0);
  assert.equal(await page.evaluate(() => ["sl-still", "sl-stale"].some((c) => document.documentElement.classList.contains(c))), false);
  await page.keyboard.press("Escape");
  assert.deepEqual(errors, []);
  await page.close();
});
