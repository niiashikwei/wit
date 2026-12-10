/**
 * Google Earth's semantic zoom in headless Chrome: flying through all six levels by mouse wheel, by
 * keyboard, by the on-screen buttons and by URL (a shared link reopens at the same place); the real
 * items at street level for Cost and Quality, walked and selected by keyboard; the planet's projects;
 * reduced motion jumps; axe in light and dark at every level; 360 px at every level; no console error
 * and no other host. What every paradigm must do is in paradigms.ui.ts. Skips without Chrome.
 *
 * Run: npm run build && node --test --import ./plugins/wit/test/setup.ts --test-concurrency=1 plugins/wit/test/ui/earth.ui.ts
 * (WIT_UI_SHOTS=<dir> also saves Cost at every level, light and dark, at 1440 and 360 px.)
 */
import assert from "node:assert/strict";
import { join } from "node:path";
import { test } from "node:test";
import { axe, offsite, settle, shots, skipWithoutChrome, uiSuite, type Opened, type OpenOptions, type Page } from "../helpers/ui.ts";

const S = uiSuite("wit-earth-ui", { otherProject: true });
const skip = skipWithoutChrome("Earth UI test");
const LEVELS = ["Planet", "Continent", "Region", "City", "District", "Street"];
/** Cost at each level, by link. */
const COST_AT = ["#cost?alt=l0", "#cost?alt=l1", "#cost", "#cost?metric=tokens.cacheHitRate", "#cost?details=1", "#cost?details=1&alt=l5"];

/** The level the page shows now (or -1 while it has no Earth scene). */
const levelNow = (page: Page) => page.evaluate(() => Number(document.querySelector(".earth-scene[data-earth-level]")?.getAttribute("data-earth-level") ?? -1));
/** Waits for the scene to be at `level` (and its view, when given), then for the page to settle. */
async function at(page: Page, level: number, view?: string) {
  await page.waitForFunction((l: number, v: string | null) => {
    const sc = document.querySelector(".earth-scene[data-earth-level]");
    return sc?.getAttribute("data-earth-level") === String(l) && (!v || sc.getAttribute("data-earth-view") === v) && !sc.querySelector(".earth-acquire");
  }, { timeout: 15_000 }, level, view ?? null);
  await settle(page);
}

/** Opens a link in Google Earth at whatever level it names and waits for that level. Collects console errors and requests. */
async function open(hash: string, level: number, opts: OpenOptions = {}): Promise<Opened> {
  const page = await S.browser.newPage();
  const errors: string[] = [];
  const requests: string[] = [];
  page.on("console", (m) => { if (m.type() === "error") errors.push(m.text()); });
  page.on("pageerror", (e) => errors.push(String(e)));
  page.on("request", (r) => requests.push(r.url()));
  await page.setViewport({ width: opts.width ?? 1440, height: opts.height ?? 900 });
  await page.emulateMediaFeatures([{ name: "prefers-color-scheme", value: opts.dark ? "dark" : "light" }, { name: "prefers-reduced-motion", value: opts.motion ? "no-preference" : "reduce" }]);
  await page.goto(`${S.base}${hash}${hash.includes("?") ? "&" : "?"}paradigm=earth`, { waitUntil: "domcontentloaded" });
  await at(page, level, hash.replace(/^#/, "").split("?")[0]);
  return { page, errors, requests };
}

/** The centre of the map (or of a mark on it) in page coordinates. */
const centre = (page: Page, sel: string) => page.$eval(sel, (e) => { const r = e.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; });
/** Wheels over `sel` until the scene reaches `level`: the zoom builds up within a level, then flies. */
async function wheelTo(page: Page, sel: string, dy: number, level: number) {
  for (let i = 0; i < 30; i++) {
    const p = await centre(page, sel);
    await page.mouse.move(p.x, p.y);
    await page.mouse.wheel({ deltaY: dy });
    const ok = await page.waitForFunction((l: number) => document.querySelector(".earth-scene")?.getAttribute("data-earth-level") === String(l), { timeout: 250 }, level).then(() => true, () => false);
    if (ok) return at(page, level);
  }
  throw new Error(`the wheel never reached level ${level}; at ${await levelNow(page)}`);
}

// @req UX-12 UX-4 UI-13
test("earth by mouse wheel: out from the region to the planet, then in over the project, the Cost region, a pin, to the district and the street", { skip }, async () => {
  const { page, errors, requests } = await open("#cost", 2);
  // Within a level the map zooms about the pointer before it flies.
  const p = await centre(page, ".earth-stage");
  await page.mouse.move(p.x + 200, p.y);
  await page.mouse.wheel({ deltaY: -100 });
  await page.waitForFunction(() => /scale\(1\.2/.test((document.querySelector(".earth-layer") as HTMLElement).style.transform));
  assert.equal(await levelNow(page), 2, "one notch zooms, it does not fly");
  await wheelTo(page, ".earth-stage", 200, 2);
  await wheelTo(page, ".earth-stage", 240, 1);
  assert.match(await page.evaluate(() => location.hash), /alt=l1/);
  await wheelTo(page, ".earth-stage", 240, 0);
  assert.match(await page.evaluate(() => location.hash), /alt=l0/);
  // In: over this project's place, over the Cost region, over the pin that most needs a look.
  await wheelTo(page, ".earth-place.earth-here", -240, 1);
  await wheelTo(page, '.earth-region[data-earth-focus="cost"] .earth-terrain', -240, 2);
  assert.equal(await page.evaluate(() => location.hash.includes("alt=")), false, "the region is the shell's own state");
  await wheelTo(page, '.earth-pin[data-earth-focus="cost.perTask"] .earth-head', -240, 3);
  assert.match(await page.evaluate(() => location.hash), /metric=cost\.perTask/, "the city of the pin under the pointer");
  await wheelTo(page, ".earth-stage", -240, 4);
  assert.match(await page.evaluate(() => location.hash), /details=1/);
  assert.equal(await page.$eval("#det-cost", (d) => (d as HTMLElement).hidden), false, "the district is Classic's details");
  await wheelTo(page, ".earth-stage", -240, 5);
  assert.match(await page.evaluate(() => location.hash), /alt=l5/);
  await page.waitForSelector("#sum-cost .earth-items tbody tr");
  assert.equal(await page.$eval("#det-cost", (d) => getComputedStyle(d).display), "none", "the street shows its items, not the district's tables");
  // The street is the deepest: more wheel holds.
  const p5 = await centre(page, ".earth-stage");
  await page.mouse.move(p5.x, p5.y);
  for (let i = 0; i < 6; i++) await page.mouse.wheel({ deltaY: -300 });
  await settle(page);
  assert.equal(await levelNow(page), 5);
  assert.deepEqual(offsite(S, requests), []);
  assert.deepEqual(errors, []);
  await page.close();
});

// @req UX-12 UX-4 UI-13
test("earth by keyboard: Escape out to the planet and Enter back in through every level, the map keeping the focus; + and −; the arrows pan; each level announced", { skip }, async () => {
  const { page, errors } = await open("#cost", 2);
  await page.focus("#earth-stage");
  const key = async (k: string, level: number) => {
    await page.keyboard.press(k as Parameters<Page["keyboard"]["press"]>[0]);
    await at(page, level);
    assert.equal(await page.evaluate(() => document.activeElement?.id), "earth-stage", `${k} → ${LEVELS[level]}: the map keeps the focus`);
    assert.equal(await page.$eval("#earth-announce", (e) => e.textContent?.split(",")[0]), `Altitude: ${LEVELS[level]}`);
  };
  await key("Escape", 1);
  await key("Backspace", 0);
  await key("Enter", 1);
  await key("Enter", 2);
  await key("Enter", 3);
  assert.match(await page.evaluate(() => location.hash), /metric=tokens\.cacheHitRate/, "Enter opens the number that most needs a look");
  await key("+", 4);
  await key("Enter", 5);
  await key("-", 4);
  await key("Escape", 3);
  // Arrows pan the focused map.
  await page.keyboard.press("ArrowLeft");
  await page.waitForFunction(() => /translate\(48px/.test((document.querySelector(".earth-layer") as HTMLElement).style.transform));
  // The scene is a labelled region with its status, the ruler marks this level.
  assert.equal(await page.$eval(".earth-scene", (s) => document.getElementById(s.getAttribute("aria-labelledby")!)?.textContent?.startsWith("Altitude: City, Cost, Cache hit rate")), true);
  assert.equal(await page.$eval('.earth-rung-b[aria-current="step"]', (b) => b.getAttribute("data-earth-to")), "3");
  assert.deepEqual(errors, []);
  await page.close();
});

// @req UX-12 UI-13
test("earth by buttons: − and + walk every level, the ruler and the breadcrumb fly straight there, the continent's regions and the pan pad work", { skip }, async () => {
  const { page, errors } = await open("#cost", 2);
  const press = async (sel: string, level: number) => {
    await page.$eval(sel, (b) => (b as HTMLElement).click());
    await at(page, level);
  };
  await press("#earth-zout", 1);
  await press("#earth-zout", 0);
  assert.equal(await page.$eval("#earth-zout", (b) => (b as HTMLButtonElement).disabled), true, "nothing above the planet");
  for (const l of [1, 2, 3, 4, 5]) await press("#earth-zin", l);
  assert.equal(await page.$eval("#earth-zin", (b) => (b as HTMLButtonElement).disabled), true, "nothing below the street");
  assert.deepEqual(await page.$$eval(".earth-crumbs li", (ls) => ls.map((l) => l.textContent)), ["Planet", (await page.$eval(".earth-crumbs li:nth-child(2)", (l) => l.textContent))!, "Cost", "Cache hit rate", "District", "Street"]);
  await press('.earth-crumb[data-earth-to="1"]', 1);
  await press('.earth-go[data-earth-focus="flow"]', 2);
  assert.match(await page.evaluate(() => location.hash), /^#flow/, "a region flies into that view");
  await press('.earth-rung-b[data-earth-to="4"]', 4);
  await press('.earth-rung-b[data-earth-to="0"]', 0);
  await press('.earth-rung-b[data-earth-to="2"]', 2);
  await page.$eval("#earth-pan-r", (b) => (b as HTMLElement).click());
  await page.waitForFunction(() => /translate\(-48px/.test((document.querySelector(".earth-layer") as HTMLElement).style.transform));
  assert.deepEqual(errors, []);
  await page.close();
});

// @req UX-12 UX-15 UI-13
test("earth by URL: every level opens from a link, survives a reload, and a bad alt is the region", { skip }, async () => {
  for (const [level, hash] of COST_AT.entries()) {
    const { page, errors } = await open(hash, level);
    assert.equal(await page.$eval(".earth-status", (s) => s.firstChild?.textContent?.split(",")[0]), `Altitude: ${LEVELS[level]}`, hash);
    await page.reload({ waitUntil: "domcontentloaded" });
    await at(page, level, "cost");
    assert.deepEqual(errors, [], hash);
    await page.close();
  }
  const bad = await open("#cost?alt=l9", 2);
  assert.equal(await bad.page.$$eval("#sum-cost [data-act=why]", (b) => b.length), 4);
  await bad.page.close();
  const row = await open("#cost?details=1&alt=l5:r1", 5);
  await row.page.waitForSelector('#earth-row-1[aria-pressed="true"]');
  assert.match(await row.page.$eval(".earth-row-card h3", (h) => h.textContent!), /^Row 2 of /, "the selected row reopens");
  await row.page.close();
});

// @req UX-12 UX-14 UI-13 UI-14
test("earth street: the real items for Cost (tasks) and Quality, a table walked by arrow keys, Enter selects a row into the URL; Quality says plainly when it has none", { skip }, async () => {
  const { page, errors, requests } = await open("#cost?details=1&alt=l5", 5);
  await page.waitForSelector("#sum-cost .earth-items tbody tr");
  assert.equal(await page.$eval("#earth-sh", (h) => h.textContent), "Tasks");
  assert.deepEqual(await page.$$eval("#sum-cost .earth-items th", (t) => t.map((x) => x.textContent)), ["When", "Category", "Prompt", "Cost", "Time"]);
  const prompts = await page.$$eval("#sum-cost .earth-items tbody tr td:nth-child(3)", (t) => t.map((x) => x.textContent));
  assert.ok(prompts.includes("add a feature to the parser"), prompts.join(", "));
  assert.ok(requests.some((u) => u.includes("/api/wit_tasks")), "read from Wit's own server");
  // One tab stop; the arrows walk the rows; Enter selects.
  assert.equal(await page.$$eval("#sum-cost .earth-row[tabindex='0']", (b) => b.length), 1);
  await page.focus("#earth-row-0");
  await page.keyboard.press("ArrowDown");
  assert.equal(await page.evaluate(() => document.activeElement?.id), "earth-row-1");
  await page.keyboard.press("Enter");
  await page.waitForFunction(() => location.hash.includes("alt=l5%3Ar1") || location.hash.includes("alt=l5:r1"));
  await page.waitForSelector('#earth-row-1[aria-pressed="true"]');
  assert.match(await page.$eval(".earth-row-card", (c) => c.textContent!), /Row 2 of [^]*Prompt/);
  assert.deepEqual(await axe(page), [], "the street with a row selected");
  await page.close();
  // Quality: its failing and flaky tests (none in the seeded project: it says so).
  const q = await open("#quality?details=1&alt=l5", 5);
  await q.page.waitForFunction(() => !document.querySelector("#sum-quality .earth-street[aria-busy]"));
  const msg = await q.page.$eval("#sum-quality .earth-street", (s) => s.textContent!);
  assert.match(msg, /Failing and flaky tests/);
  assert.ok((await q.page.$("#sum-quality .earth-items")) || /Nothing here in this range/.test(msg), msg);
  assert.ok(!/can't reach/.test(msg));
  assert.deepEqual([...errors, ...q.errors], []);
  await q.page.close();
});

// @req UX-12 UI-13
test("earth planet: every project the shell lists is a place with a health ring; choosing another switches project and flies to its continent", { skip }, async () => {
  const { page, errors } = await open("#cost?alt=l0", 0);
  await page.waitForFunction(() => document.querySelectorAll(".earth-planet .earth-place").length === 2);
  assert.equal(await page.$$eval(".earth-proj", (l) => l.length), 2);
  assert.match(await page.$eval('.earth-proj.earth-here', (l) => l.textContent!), /You are here/);
  const other = await page.$eval(".earth-proj:not(.earth-here) .earth-go", (b) => b.getAttribute("data-earth-project")!);
  await page.$eval(".earth-proj:not(.earth-here) .earth-go", (b) => (b as HTMLElement).click());
  await at(page, 1);
  assert.equal(await page.$eval("#project", (s) => (s as HTMLSelectElement).value), other, "the shell's picker switched");
  assert.ok(await page.evaluate((o: string) => decodeURIComponent(location.hash).includes(`project=${o}`), other));
  assert.deepEqual(errors, []);
  await page.close();
});

/** Animations running in the page now. */
const running = (page: Page) => page.evaluate(() => document.getAnimations().filter((a) => a.playState === "running").length);

// @req UX-12 UX-7 UI-13
test("earth motion: a change of level flies (the old map out, the new one in); the live re-render at the same level does not; reduced motion jumps", { skip }, async () => {
  const moving = await open("#cost", 2, { motion: true });
  await moving.page.$eval("#earth-zin", (b) => (b as HTMLElement).click());
  await moving.page.waitForFunction(() => document.querySelector(".earth-scene")?.getAttribute("data-earth-level") === "3");
  assert.ok((await moving.page.$$(".earth-ghost")).length === 1, "the old map flies out over the new one");
  assert.ok((await running(moving.page)) >= 2, "the fly is animated");
  await settle(moving.page);
  assert.equal((await moving.page.$$(".earth-ghost")).length, 0, "and is gone when it has flown");
  // A redraw at the same level (a new range reads the data again): no fly.
  await moving.page.evaluate(() => {
    (window as any).ghosts = 0;
    new MutationObserver((rs) => { for (const r of rs) for (const n of r.addedNodes) if ((n as Element).classList?.contains("earth-ghost")) (window as any).ghosts++; }).observe(document.body, { childList: true, subtree: true });
  });
  await moving.page.$eval('#ranges [data-r="30d"]', (b) => (b as HTMLElement).click());
  await moving.page.waitForFunction(() => location.hash.includes("range=30d") && !!document.querySelector('.earth-scene[data-earth-level="3"] #why-panel'));
  await settle(moving.page);
  assert.equal(await moving.page.evaluate(() => (window as any).ghosts), 0, "the same level redrawn does not fly");
  await moving.page.close();
  const still = await open("#cost", 2);
  await still.page.$eval("#earth-zin", (b) => (b as HTMLElement).click());
  await at(still.page, 3);
  assert.equal((await still.page.$$(".earth-ghost")).length, 0, "reduced motion: no fly");
  assert.equal(await running(still.page), 0, "nothing moves");
  assert.deepEqual([...moving.errors, ...still.errors], []);
  await still.page.close();
});

// @req UX-12 UX-4 UI-13
test("earth: every level of Cost is axe clean in light and dark, with no console error and no other host", { skip }, async () => {
  const problems: string[] = [];
  for (const dark of [false, true]) {
    for (const [level, hash] of COST_AT.entries()) {
      const { page, errors, requests } = await open(hash, level, { dark });
      if (level === 5) await page.waitForSelector("#sum-cost .earth-items");
      const at2 = `${LEVELS[level]} ${dark ? "dark" : "light"}`;
      for (const b of await axe(page)) problems.push(`${at2}: ${b}`);
      for (const e of errors) problems.push(`${at2}: console ${e}`);
      for (const u of offsite(S, requests)) problems.push(`${at2}: network ${u}`);
      if (shots) await page.screenshot({ path: join(shots, `earth-cost-l${level}-${LEVELS[level]!.toLowerCase()}-${dark ? "dark" : "light"}-1440.png`), fullPage: true });
      await page.close();
    }
  }
  assert.deepEqual(problems, []);
});

// @req UX-12 UX-4 UI-13
test("earth at 360 px: every level stacks (map band, controls as buttons, panels), nothing scrolls sideways, axe clean in light and dark", { skip }, async () => {
  const problems: string[] = [];
  for (const dark of [false, true]) {
    for (const [level, hash] of COST_AT.entries()) {
      const { page, errors } = await open(hash, level, { width: 360, height: 780, dark });
      if (level === 5) await page.waitForSelector("#sum-cost .earth-items");
      const at2 = `${LEVELS[level]} ${dark ? "dark" : "light"} 360`;
      const [sw, w] = (await page.evaluate(() => [document.documentElement.scrollWidth, window.innerWidth])) as [number, number];
      if (sw > w) problems.push(`${at2}: page is ${sw}px wide`);
      const out = await page.$$eval("#sum-cost .earth-loc, #sum-cost .earth-ctl, #sum-cost .earth-zoom, #sum-cost .earth-rung-b, #sum-cost .earth-panel", (els) => els.filter((e) => { const r = e.getBoundingClientRect(); return r.left < -0.5 || r.right > window.innerWidth + 0.5; }).length);
      if (out) problems.push(`${at2}: ${out} parts outside the screen`);
      const rungs = await page.$$eval("#sum-cost .earth-rung-b", (bs) => bs.filter((b) => (b as HTMLElement).checkVisibility() && b.getBoundingClientRect().height >= 24).length);
      if (rungs !== 6) problems.push(`${at2}: ${rungs} ruler buttons`);
      for (const b of await axe(page, level === 4 ? [".details"] : [])) problems.push(`${at2}: ${b}`);
      for (const e of errors) problems.push(`${at2}: console ${e}`);
      if (shots) await page.screenshot({ path: join(shots, `earth-cost-l${level}-${LEVELS[level]!.toLowerCase()}-${dark ? "dark" : "light"}-360.png`), fullPage: true });
      await page.close();
    }
  }
  assert.deepEqual(problems, []);
});
