/**
 * Matrix's six levels in headless Chrome: going through all of them by mouse wheel, by keyboard, by
 * the pills, gauge and breadcrumb, and by URL (a shared link reopens at the same place); the real items
 * on the Wire for Cost and Code › Tests, walked and selected by keyboard; the Construct's projects; the rain
 * behind the page (running, still under reduced motion, paused in a hidden tab); the numbers' decode
 * (once on arrival, never on a live re-render); the dissolve between levels; a stale `earth` design is
 * Classic; axe in light and dark at every level; 360 px at every level; no console error and no other
 * host. What every paradigm must do is in paradigms.spec.ts. Skips without Chrome.
 *
 * Run: npm run build && npx playwright test matrix
 * (WIT_UI_SHOTS=<dir> also saves Cost at every level, light and dark, at 1440 and 360 px.)
 */
import assert from "node:assert/strict";
import { join } from "node:path";
import { axe, media, offsite, settle, shots, uiTest, watch, type Opened, type OpenOptions, type Page, type Suite } from "./fixtures.ts";

// The page's clock runs on from NOW: the wheel's zoom locks for a moment between levels, by the clock.
const test = uiTest("wit-matrix-ui", { otherProject: true }, "running");
const LEVELS = ["Construct", "Mainframe", "Operator", "Source", "Code", "Wire"];
/** Cost at each level, by link. */
const COST_AT = ["#cost?alt=l0", "#cost?alt=l1", "#cost", "#cost?metric=tokens.cacheHitRate", "#cost?details=1", "#cost?details=1&alt=l5"];

/** The level the page shows now (or -1 while it has no Matrix scene). */
const levelNow = (page: Page) => page.evaluate(() => Number(document.querySelector(".mx-scene[data-mx-level]")?.getAttribute("data-mx-level") ?? -1));
/** Waits for the scene to be at `level` (and its view, when given), then for the page to settle. */
async function at(page: Page, level: number, view?: string) {
  await page.waitForFunction(([l, v]) => {
    const sc = document.querySelector(".mx-scene[data-mx-level]");
    return sc?.getAttribute("data-mx-level") === String(l) && (!v || sc.getAttribute("data-mx-view") === v) && !sc.querySelector(".mx-acquire");
  }, [level, view ?? null] as const, { timeout: 15_000 });
  await settle(page);
}

/** Opens a link in Matrix at whatever level it names and waits for that level. Collects console errors and requests. */
async function open(S: Suite, hash: string, level: number, opts: OpenOptions = {}): Promise<Opened> {
  const page = await S.browser.newPage();
  const watched = watch(page);
  await page.setViewportSize({ width: opts.width ?? 1440, height: opts.height ?? 900 });
  await media(page, opts);
  await page.goto(`${S.base}${hash}${hash.includes("?") ? "&" : "?"}paradigm=matrix`, { waitUntil: "domcontentloaded" });
  await at(page, level, hash.replace(/^#/, "").split("?")[0]);
  return { page, ...watched };
}

/** The centre of an element in page coordinates. */
const centre = (page: Page, sel: string) => page.$eval(sel, (e) => { const r = e.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; });
/** Wheels over `sel` until the scene reaches `level`: the zoom builds up within a level, then goes. */
async function wheelTo(page: Page, sel: string, dy: number, level: number) {
  for (let i = 0; i < 30; i++) {
    const p = await centre(page, sel);
    await page.mouse.move(p.x, p.y);
    await page.mouse.wheel(0, dy);
    const ok = await page.waitForFunction((l: number) => document.querySelector(".mx-scene")?.getAttribute("data-mx-level") === String(l), level, { timeout: 250 }).then(() => true, () => false);
    if (ok) return at(page, level);
  }
  throw new Error(`the wheel never reached level ${level}; at ${await levelNow(page)}`);
}

// @req UX-12 UX-4 UI-13
test("matrix by mouse wheel: up from the Operator to the Construct, then down over the project, the Cost terminal, a signal, to the Code and the Wire", async ({ S }) => {
  const { page, errors, requests } = await open(S, "#cost", 2);
  const p = await centre(page, ".mx-stage");
  await page.mouse.move(p.x + 200, p.y);
  await page.mouse.wheel(0, -100);
  await page.waitForFunction(() => /scale\(1\.2/.test((document.querySelector(".mx-layer") as HTMLElement).style.transform));
  assert.equal(await levelNow(page), 2, "one notch zooms, it does not go");
  await wheelTo(page, ".mx-stage", 200, 2);
  await wheelTo(page, ".mx-stage", 240, 1);
  assert.match(await page.evaluate(() => location.hash), /alt=l1/);
  await wheelTo(page, ".mx-stage", 240, 0);
  assert.match(await page.evaluate(() => location.hash), /alt=l0/);
  await wheelTo(page, ".mx-node.mx-here .mx-node-b", -240, 1);
  await wheelTo(page, '.mx-term[data-mx-focus="cost"] .mx-term-b', -240, 2);
  assert.equal(await page.evaluate(() => location.hash.includes("alt=")), false, "the Operator is the shell's own state");
  await wheelTo(page, '.mx-sig[data-mx-focus="cost.perTask"] .mx-head', -240, 3);
  assert.match(await page.evaluate(() => location.hash), /metric=cost\.perTask/, "the Source of the signal under the pointer");
  await wheelTo(page, ".mx-stage", -240, 4);
  assert.match(await page.evaluate(() => location.hash), /details=1/);
  assert.equal(await page.$eval("#det-cost", (d) => (d as HTMLElement).hidden), false, "the Code is Classic's details");
  await wheelTo(page, ".mx-stage", -240, 5);
  assert.match(await page.evaluate(() => location.hash), /alt=l5/);
  await page.waitForSelector("#sum-cost .mx-items tbody tr", { state: "attached" });
  assert.equal(await page.$eval("#det-cost", (d) => getComputedStyle(d).display), "none", "the Wire shows its items, not the Code's tables");
  const p5 = await centre(page, ".mx-stage");
  await page.mouse.move(p5.x, p5.y);
  for (let i = 0; i < 6; i++) await page.mouse.wheel(0, -300);
  await settle(page);
  assert.equal(await levelNow(page), 5, "the Wire is the deepest");
  assert.deepEqual(offsite(S, requests), []);
  assert.deepEqual(errors, []);
  await page.close();
});

// @req UX-12 UX-4 UI-13
test("matrix by keyboard: Escape up to the Construct and Enter back down through every level, the picture keeping the focus; + and −; the arrows pan; each level announced", async ({ S }) => {
  const { page, errors } = await open(S, "#cost", 2);
  await page.focus("#mx-stage");
  const key = async (k: string, level: number) => {
    await page.keyboard.press(k);
    await at(page, level);
    assert.equal(await page.evaluate(() => document.activeElement?.id), "mx-stage", `${k} → ${LEVELS[level]}: the picture keeps the focus`);
    assert.equal(await page.$eval("#mx-announce", (e) => e.textContent?.split(",")[0]), `Depth: ${LEVELS[level]}`);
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
  await page.keyboard.press("ArrowLeft");
  await page.waitForFunction(() => /translate\(48px/.test((document.querySelector(".mx-layer") as HTMLElement).style.transform));
  assert.equal(await page.$eval(".mx-scene", (s) => document.getElementById(s.getAttribute("aria-labelledby")!)?.textContent?.startsWith("Depth: Source, Cost, Cache hit rate")), true);
  assert.equal(await page.$eval('.mx-rung-b[aria-current="step"]', (b) => b.getAttribute("data-mx-to")), "3");
  assert.deepEqual(errors, []);
  await page.close();
});

// @req UX-12 UI-13
test("matrix by buttons: the blue pill goes up and back to the summary, the red pill walks every level down, the gauge and breadcrumb go straight there, the Mainframe's terminals and the pan pad work", async ({ S }) => {
  const { page, errors } = await open(S, "#cost", 2);
  const press = async (sel: string, level: number) => {
    await page.$eval(sel, (b) => (b as HTMLElement).click());
    await at(page, level);
  };
  await press("#mx-blue", 1);
  await press("#mx-blue", 0);
  assert.equal(await page.$eval("#mx-blue", (b) => (b as HTMLButtonElement).disabled), true, "nothing above the Construct");
  assert.match(await page.$eval("#mx-blue", (b) => b.textContent!), /Already at the Construct/);
  for (const l of [1, 2, 3, 4, 5]) await press("#mx-red", l);
  assert.equal(await page.$eval("#mx-red", (b) => (b as HTMLButtonElement).disabled), true, "nothing below the Wire");
  assert.deepEqual(await page.$$eval(".mx-crumbs li", (ls) => ls.map((l) => l.textContent)), ["Construct", (await page.$eval(".mx-crumbs li:nth-child(2)", (l) => l.textContent))!, "Cost", "Cache hit rate", "Code", "Wire"]);
  await press("#mx-blue", 2);
  assert.equal(await page.evaluate(() => /metric=|details=|alt=/.test(location.hash)), false, "the blue pill from the Wire: straight back to the summary");
  await press('.mx-rung-b[data-mx-to="1"]', 1);
  // A view whose panel comes before Cost's: at() reads the first scene in the page.
  await press('.mx-go[data-mx-focus="overview"]', 2);
  assert.match(await page.evaluate(() => location.hash), /^#overview/, "a terminal goes into that view");
  await press('.mx-rung-b[data-mx-to="4"]', 4);
  await press('.mx-crumb[data-mx-to="0"]', 0);
  await press('.mx-rung-b[data-mx-to="2"]', 2);
  await page.$eval("#mx-pan-r", (b) => (b as HTMLElement).click());
  await page.waitForFunction(() => /translate\(-48px/.test((document.querySelector(".mx-layer") as HTMLElement).style.transform));
  assert.deepEqual(errors, []);
  await page.close();
});

// @req UX-12 UX-15 UI-13
test("matrix by URL: every level opens from a link, survives a reload, and a bad alt is the Operator", async ({ S }) => {
  for (const [level, hash] of COST_AT.entries()) {
    const { page, errors } = await open(S, hash, level);
    assert.equal(await page.$eval(".mx-status", (s) => s.firstChild?.textContent?.split(",")[0]), `Depth: ${LEVELS[level]}`, hash);
    await page.reload({ waitUntil: "domcontentloaded" });
    await at(page, level, "cost");
    assert.deepEqual(errors, [], hash);
    await page.close();
  }
  const bad = await open(S, "#cost?alt=l9", 2);
  assert.equal(await bad.page.$$eval("#sum-cost [data-act=why]", (b) => b.length), 4);
  await bad.page.close();
  const row = await open(S, "#cost?details=1&alt=l5:r1", 5);
  await row.page.waitForSelector('#mx-row-1[aria-pressed="true"]', { state: "attached" });
  assert.match(await row.page.$eval(".mx-row-card h3", (h) => h.textContent!), /^Row 2 of /, "the selected row reopens");
  await row.page.close();
});

// @req UX-1 UX-12 UI-11
test("a design that never shipped (`earth`), by link or saved, opens Classic", async ({ S }) => {
  const page = await S.browser.newPage();
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(String(e)));
  await page.goto(`${S.base}#cost?paradigm=earth`, { waitUntil: "domcontentloaded" });
  await page.waitForFunction(() => !!document.querySelector("#sum-cost [data-act=why]"));
  assert.equal(await page.evaluate(() => document.documentElement.dataset.paradigm), "classic", "a stale link");
  await page.evaluate(() => localStorage.setItem("wit-paradigm", "earth"));
  await page.goto(`${S.base}#coach`, { waitUntil: "domcontentloaded" });
  await page.reload({ waitUntil: "domcontentloaded" });
  await page.waitForFunction(() => !!document.querySelector("#sum-coach [data-act=why]"));
  assert.equal(await page.evaluate(() => document.documentElement.dataset.paradigm), "classic", "a stale saved choice");
  await page.evaluate(() => localStorage.removeItem("wit-paradigm"));
  assert.deepEqual(errors, []);
  await page.close();
});

// @req UX-12 UX-14 UI-13 UI-14
test("matrix Wire: the real items for Cost (tasks) and Code › Tests, a log walked by arrow keys, Enter selects a row into the URL; Code › Tests says plainly when it has none", async ({ S }) => {
  const { page, errors, requests } = await open(S, "#cost?details=1&alt=l5", 5);
  await page.waitForSelector("#sum-cost .mx-items tbody tr", { state: "attached" });
  assert.equal(await page.$eval("#mx-sh", (h) => h.textContent), "Tasks");
  assert.deepEqual(await page.$$eval("#sum-cost .mx-items th", (t) => t.map((x) => x.textContent)), ["When", "Category", "Prompt", "Cost", "Time"]);
  const prompts = await page.$$eval("#sum-cost .mx-items tbody tr td:nth-child(3)", (t) => t.map((x) => x.textContent));
  assert.ok(prompts.includes("add a feature to the parser"), prompts.join(", "));
  assert.ok(requests.some((u) => u.includes("/api/wit_tasks")), "read from Wit's own server");
  assert.equal(await page.$$eval("#sum-cost .mx-row[tabindex='0']", (b) => b.length), 1);
  await page.focus("#mx-row-0");
  await page.keyboard.press("ArrowDown");
  assert.equal(await page.evaluate(() => document.activeElement?.id), "mx-row-1");
  await page.keyboard.press("Enter");
  await page.waitForFunction(() => location.hash.includes("alt=l5%3Ar1") || location.hash.includes("alt=l5:r1"));
  await page.waitForSelector('#mx-row-1[aria-pressed="true"]', { state: "attached" });
  assert.match(await page.$eval(".mx-row-card", (c) => c.textContent!), /Row 2 of [^]*Prompt/);
  assert.deepEqual(await axe(page), [], "the Wire with a row selected");
  await page.close();
  const q = await open(S, "#code?pic=tests&details=1&alt=l5", 5);
  await q.page.waitForFunction(() => !document.querySelector("#sum-code .mx-wire[aria-busy]"));
  const msg = await q.page.$eval("#sum-code .mx-wire", (s) => s.textContent!);
  assert.match(msg, /Failing and flaky tests/);
  assert.ok((await q.page.$("#sum-code .mx-items")) || /Nothing here in this range/.test(msg), msg);
  assert.ok(!/can't reach/.test(msg));
  assert.deepEqual([...errors, ...q.errors], []);
  await q.page.close();
});

// @req UX-12 UI-13
test("matrix Construct: every project the shell lists is a terminal with its health; choosing another switches project and goes to its Mainframe", async ({ S }) => {
  const { page, errors } = await open(S, "#cost?alt=l0", 0);
  await page.waitForFunction(() => document.querySelectorAll(".mx-construct .mx-node").length === 2);
  assert.equal(await page.$$eval(".mx-proj", (l) => l.length), 2);
  assert.match(await page.$eval(".mx-proj.mx-here", (l) => l.textContent!), /You are here/);
  const other = await page.$eval(".mx-proj:not(.mx-here) .mx-go", (b) => b.getAttribute("data-mx-project")!);
  await page.$eval(".mx-proj:not(.mx-here) .mx-go", (b) => (b as HTMLElement).click());
  await at(page, 1);
  await page.waitForFunction((root) => document.getElementById("proj-switch")?.getAttribute("title") === root, other);
  // The same one way as the switcher: a toast names it.
  await page.waitForFunction((name) => document.getElementById("toast")?.textContent === `Now showing ${name}.`, other.split("/").pop());
  assert.ok(await page.evaluate((o: string) => decodeURIComponent(location.hash).includes(`project=${o}`), other));
  assert.deepEqual(errors, []);
  await page.close();
});

/** Animations running in the page now. */
const running = (page: Page) => page.evaluate(() => document.getAnimations().filter((a) => a.playState === "running" && a.effect?.getComputedTiming().iterations !== Infinity).length);

// @req UX-12 UX-7 UI-13
test("matrix motion: a change of level dissolves (the old picture out, a glyph curtain, the new one in); the live re-render at the same level does not; reduced motion jumps", async ({ S }) => {
  const moving = await open(S, "#cost", 2, { motion: true });
  // What the page holds from the moment level 3 is drawn, read at every DOM change and frame (not once
  // afterwards, which on a loaded machine can land after the dissolve has ended).
  await moving.page.evaluate(() => {
    const w = window as any;
    w.dissolve = { ghosts: 0, curtains: 0, running: 0 };
    const look = () => {
      if (document.querySelector(".mx-scene")?.getAttribute("data-mx-level") !== "3") return;
      const d = w.dissolve;
      d.ghosts = Math.max(d.ghosts, document.querySelectorAll(".mx-ghost").length);
      d.curtains = Math.max(d.curtains, document.querySelectorAll(".mx-curtain").length);
      d.running = Math.max(d.running, document.getAnimations().filter((a) => a.playState === "running" && a.effect?.getComputedTiming().iterations !== Infinity).length);
    };
    new MutationObserver(look).observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ["data-mx-level", "class"] });
    const frame = () => { look(); requestAnimationFrame(frame); };
    requestAnimationFrame(frame);
  });
  await moving.page.$eval("#mx-red", (b) => (b as HTMLElement).click());
  await moving.page.waitForFunction(() => document.querySelector(".mx-scene")?.getAttribute("data-mx-level") === "3");
  await settle(moving.page);
  const dissolve = await moving.page.evaluate(() => (window as any).dissolve as { ghosts: number; curtains: number; running: number });
  assert.equal(dissolve.ghosts, 1, "the old picture dissolves over the new one");
  assert.equal(dissolve.curtains, 1, "with a curtain of glyphs");
  assert.ok(dissolve.running >= 3, "the dissolve is animated");
  assert.equal((await moving.page.$$(".mx-ghost, .mx-curtain")).length, 0, "and both are gone when it is done");
  await moving.page.evaluate(() => {
    (window as any).ghosts = 0;
    new MutationObserver((rs) => { for (const r of rs) for (const n of r.addedNodes) if ((n as Element).classList?.contains("mx-ghost")) (window as any).ghosts++; }).observe(document.body, { childList: true, subtree: true });
  });
  await moving.page.$eval('#ranges [data-r="30d"]', (b) => (b as HTMLElement).click());
  await moving.page.waitForFunction(() => location.hash.includes("range=30d") && !!document.querySelector('.mx-scene[data-mx-level="3"] #why-panel'));
  await settle(moving.page);
  assert.equal(await moving.page.evaluate(() => (window as any).ghosts), 0, "the same level redrawn does not dissolve");
  await moving.page.close();
  const still = await open(S, "#cost", 2);
  // A live redraw landing on the click can swallow it: press again only while the level has not moved.
  const level = () => still.page.evaluate(() => document.querySelector(".mx-scene[data-mx-level]")?.getAttribute("data-mx-level"));
  for (let i = 0; i < 3 && (await level()) === "2"; i++) {
    await still.page.locator("#mx-red").click();
    await still.page.waitForFunction(() => document.querySelector(".mx-scene[data-mx-level]")?.getAttribute("data-mx-level") !== "2", undefined, { timeout: 5000 }).catch(() => {});
  }
  await at(still.page, 3);
  assert.equal((await still.page.$$(".mx-ghost, .mx-curtain")).length, 0, "reduced motion: no dissolve");
  assert.equal(await running(still.page), 0, "nothing moves");
  assert.deepEqual([...moving.errors, ...still.errors], []);
  await still.page.close();
});

// @req UX-12 UX-7
test("matrix decode: the Operator's numbers decode from glyphs when they arrive, the real value staying each button's name; a live re-render does not decode again; reduced motion never decodes", async ({ S }) => {
  const page = await S.browser.newPage();
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(String(e)));
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.emulateMedia({ reducedMotion: "no-preference" });
  await page.addInitScript(() => {
    (window as any).decs = 0;
    new MutationObserver((rs) => { for (const r of rs) for (const n of r.addedNodes) if ((n as Element).classList?.contains("mx-dec")) (window as any).decs++; }).observe(document, { childList: true, subtree: true });
  });
  await page.goto(`${S.base}#cost?paradigm=matrix`, { waitUntil: "domcontentloaded" });
  await page.waitForFunction(() => (window as any).decs >= 4, undefined, { timeout: 15_000 });
  const names = await page.$$eval("#sum-cost .mx-pm .num-main", (bs) => bs.map((b) => (b as HTMLElement).innerText));
  for (const n of names) assert.doesNotMatch(n, /[ｱ-ﾝ]/, "the overlay is not part of the button's text");
  await page.waitForFunction(() => !document.querySelector(".mx-dec") && !document.querySelector(".mx-decoding"));
  const before = await page.evaluate(() => (window as any).decs);
  await page.$eval('#ranges [data-r="30d"]', (b) => (b as HTMLElement).click());
  await page.waitForFunction(() => location.hash.includes("range=30d"));
  await at(page, 2, "cost");
  assert.equal(await page.evaluate(() => (window as any).decs), before, "a live re-render at the Operator: no decode");
  assert.deepEqual(errors, []);
  await page.close();
  const still = await open(S, "#cost", 2);
  assert.equal(await still.page.$$eval(".mx-dec", (d) => d.length), 0, "reduced motion: no decode");
  await still.page.close();
});

// @req UX-7 UI-13
test("matrix rain: a canvas behind the page, aria-hidden, with no other host; running with motion, paused in a hidden tab, still under reduced motion; gone in another design", async ({ S }) => {
  const moving = await open(S, "#overview", 2, { motion: true });
  const rain = () => moving.page.$eval("#mx-rain", (c) => ({ state: c.getAttribute("data-mx-rain"), hidden: c.getAttribute("aria-hidden"), z: getComputedStyle(c).zIndex, pos: getComputedStyle(c).position, pe: getComputedStyle(c).pointerEvents }));
  assert.deepEqual(await rain(), { state: "running", hidden: "true", z: "-1", pos: "fixed", pe: "none" });
  await moving.page.evaluate(() => { Object.defineProperty(document, "hidden", { configurable: true, get: () => true }); document.dispatchEvent(new Event("visibilitychange")); });
  assert.equal((await rain()).state, "paused", "a hidden tab: paused");
  await moving.page.evaluate(() => { Object.defineProperty(document, "hidden", { configurable: true, get: () => false }); document.dispatchEvent(new Event("visibilitychange")); });
  assert.equal((await rain()).state, "running");
  await moving.page.$eval('.lens[data-paradigm="classic"]', (b) => (b as HTMLElement).click());
  await moving.page.waitForFunction(() => document.documentElement.dataset.paradigm === "classic");
  assert.equal(await moving.page.$("#mx-rain"), null, "another design: no rain");
  assert.deepEqual(offsite(S, moving.requests), []);
  assert.deepEqual(moving.errors, []);
  await moving.page.close();
  const still = await open(S, "#overview", 2);
  assert.equal(await still.page.$eval("#mx-rain", (c) => c.getAttribute("data-mx-rain")), "paused", "reduced motion: a still frame");
  await still.page.close();
});

// @req UX-12 UX-4 UI-13
test("matrix: every level of Cost is axe clean in light and dark, with no console error and no other host", async ({ S }) => {
  const problems: string[] = [];
  for (const dark of [false, true]) {
    for (const [level, hash] of COST_AT.entries()) {
      const { page, errors, requests } = await open(S, hash, level, { dark });
      if (level === 5) await page.waitForSelector("#sum-cost .mx-items", { state: "attached" });
      const at2 = `${LEVELS[level]} ${dark ? "dark" : "light"}`;
      for (const b of await axe(page)) problems.push(`${at2}: ${b}`);
      for (const e of errors) problems.push(`${at2}: console ${e}`);
      for (const u of offsite(S, requests)) problems.push(`${at2}: network ${u}`);
      if (shots) await page.screenshot({ path: join(shots, `matrix-cost-l${level}-${LEVELS[level]!.toLowerCase()}-${dark ? "dark" : "light"}-1440.png`), fullPage: true });
      await page.close();
    }
  }
  assert.deepEqual(problems, []);
});

// @req UX-12 UX-4 UI-13
test("matrix at 360 px: every level stacks (picture band, pills and gauge as buttons, panels), nothing scrolls sideways, axe clean in light and dark", async ({ S }) => {
  const problems: string[] = [];
  for (const dark of [false, true]) {
    for (const [level, hash] of COST_AT.entries()) {
      const { page, errors } = await open(S, hash, level, { width: 360, height: 780, dark });
      if (level === 5) await page.waitForSelector("#sum-cost .mx-items", { state: "attached" });
      const at2 = `${LEVELS[level]} ${dark ? "dark" : "light"} 360`;
      const [sw, w] = (await page.evaluate(() => [document.documentElement.scrollWidth, window.innerWidth])) as [number, number];
      if (sw > w) problems.push(`${at2}: page is ${sw}px wide`);
      const out = await page.$$eval("#sum-cost .mx-loc, #sum-cost .mx-ctl, #sum-cost .mx-pill, #sum-cost .mx-rung-b, #sum-cost .mx-panel", (els) => els.filter((e) => { const r = e.getBoundingClientRect(); return r.left < -0.5 || r.right > window.innerWidth + 0.5; }).length);
      if (out) problems.push(`${at2}: ${out} parts outside the screen`);
      const rungs = await page.$$eval("#sum-cost .mx-rung-b", (bs) => bs.filter((b) => (b as HTMLElement).checkVisibility() && b.getBoundingClientRect().height >= 24).length);
      if (rungs !== 6) problems.push(`${at2}: ${rungs} gauge buttons`);
      const pills = await page.$$eval("#sum-cost .mx-pill", (bs) => bs.filter((b) => (b as HTMLElement).checkVisibility() && b.getBoundingClientRect().height >= 24).length);
      if (pills !== 2) problems.push(`${at2}: ${pills} pills`);
      for (const b of await axe(page)) problems.push(`${at2}: ${b}`);
      for (const e of errors) problems.push(`${at2}: console ${e}`);
      if (shots) await page.screenshot({ path: join(shots, `matrix-cost-l${level}-${LEVELS[level]!.toLowerCase()}-${dark ? "dark" : "light"}-360.png`), fullPage: true });
      await page.close();
    }
  }
  assert.deepEqual(problems, []);
});
