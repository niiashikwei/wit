/**
 * Slice 7 of 2.16 (§6 "Links, migration and what every design keeps"), in the browser, on a project with
 * every source of data (test/sim/project.ts): someone upgrading sees one line naming the three moves, each a
 * link, in every design and on a phone, until Dismiss writes wit-merge-notice-216; an old #discover link has
 * its own words; the tab bar on a 360 px phone scrolls with an edge fade, keeps the selected tab in view
 * and reaches every tab; §6's phone targets are 44 px; every ⌘K question that opens Practices or Improvements
 * lands on its View; ⌘K's tools land on Practices › Tools naming the tool in the link, which opens its runs;
 * chart text is at least 11 px on screen and its fill reads against what is behind it.
 *
 * Run: npm run build && npx playwright test links-migration
 */
import assert from "node:assert/strict";
import { simulate } from "../sim/project.ts";
import { INTENTS } from "../../web/src/nav.js";
import { MERGE_NOTICE_216, openPage, ready, settle, uiTest, type Page } from "./fixtures.ts";

const test = uiTest("wit-links", { codex: true, extra: (r, t) => simulate(r, t, "small") });
const text = (page: Page, sel: string) => page.$eval(sel, (e) => (e as HTMLElement).innerText.replace(/\s+/g, " ").trim());

/** A page opened as someone upgrading to 2.16: a returning visitor (2.12's standing kept) with no 2.16 standing yet. */
async function upgrader(S: { browser: { newPage(): Promise<Page> }; base: string }, hash: string, opts: { width?: number; paradigm?: string } = {}) {
  const page = await S.browser.newPage();
  await page.setViewportSize({ width: opts.width ?? 1280, height: 860 });
  await page.addInitScript((k) => { if (!sessionStorage.getItem("e2e-upgrader")) { sessionStorage.setItem("e2e-upgrader", "1"); localStorage.removeItem(k); } }, MERGE_NOTICE_216);
  const link = opts.paradigm ? `${hash}${hash.includes("?") ? "&" : "?"}paradigm=${opts.paradigm}` : hash;
  await page.goto(S.base + link, { waitUntil: "domcontentloaded" });
  await ready(page, hash.replace(/^#/, "").split("?")[0] || "overview", opts.paradigm);
  return page;
}

// @req UX-24 UI-35 UI-13
test("someone upgrading sees one line naming the three moves, each a link, in every design and on a phone; Practices names its other Views; Dismiss writes wit-merge-notice-216 and the line is gone on the next page", async ({ S }) => {
  for (const [paradigm, width] of [["classic", 1280], ["samsara", 1280], ["matrix", 1280], ["classic", 360]] as const) {
    const page = await upgrader(S, "#overview", { paradigm, width });
    await page.waitForSelector(".merge-notice", { state: "visible", timeout: 20_000 });
    assert.match(await text(page, ".merge-notice"), /^Wit has seven tabs now: Setup is Practices › Tools, with the Timeline; Discover is Improvements › Next; Flow is Code › Delivery; what's running right now is on Overview\. Dismiss/, `${paradigm} ${width}`);
    assert.deepEqual(await page.$$eval(".merge-notice a", (l) => l.map((a) => a.getAttribute("href"))), ["#practices?pic=tools", "#improvements", "#code?pic=delivery", "#overview"], `${paradigm} ${width}`);
    assert.equal(await page.evaluate((k) => localStorage.getItem(k), MERGE_NOTICE_216), "owed", "the standing is saved as found");
    if (width === 360) {
      const b = await page.$eval(".merge-notice [data-act=merge-dismiss]", (e) => e.getBoundingClientRect().height);
      assert.ok(b >= 44, `Dismiss is a 44 px target on a phone (${b})`);
      assert.ok(await page.$eval(".merge-notice", (e) => e.scrollWidth <= e.clientWidth + 1), "the line wraps inside a phone's width");
    }
    await page.close();
  }
  // Followed to Practices, the line names Practices' other Views; Dismiss saves it, and the next page has none.
  const page = await upgrader(S, "#overview");
  await page.waitForSelector(".merge-notice a", { state: "visible", timeout: 20_000 });
  await page.click('.merge-notice a[href="#practices?pic=tools"]');
  await ready(page, "practices");
  // Each tab keeps its own page, so the line asked for is the one shown on Practices' page.
  const line = page.locator("#sum-practices .merge-notice:visible");
  await line.filter({ hasText: "the other Views are By practice, Products and Machine" }).waitFor({ timeout: 20_000 });
  await line.locator("[data-act=merge-dismiss]").click();
  await line.waitFor({ state: "detached" });
  assert.equal(await page.evaluate((k) => localStorage.getItem(k), MERGE_NOTICE_216), "1");
  // A fresh load of another page: the saved standing, not the page's memory, keeps the line away.
  await page.goto(`${S.base}#cost`, { waitUntil: "domcontentloaded" });
  await page.reload({ waitUntil: "domcontentloaded" });
  await ready(page, "cost");
  await settle(page);
  assert.equal(await page.locator(".merge-notice").count(), 0, "dismissed: gone on the next page");
  await page.close();
});

// @req UX-24 UI-35
test("an old #discover link lands on Improvements › Next with its own words, dismissed under wit-merge-notice-216", async ({ S }) => {
  const page = await S.browser.newPage();
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(String(e)));
  await page.goto(`${S.base}#discover`, { waitUntil: "domcontentloaded" });
  await page.waitForFunction(() => location.hash.startsWith("#improvements"), undefined, { timeout: 20_000 });
  await ready(page, "improvements");
  await page.waitForSelector(".merge-notice", { state: "visible", timeout: 20_000 });
  assert.match(await text(page, ".merge-notice"), /^You opened Discover; it's Improvements › Next now\./);
  assert.equal(await page.$eval(".merge-notice [data-act=merge-dismiss]", (b) => (b as HTMLElement).dataset.key), MERGE_NOTICE_216);
  assert.deepEqual(errors, []);
  await page.close();
});

// @req UI-13 UI-35
test("on a 360 px phone the tab bar scrolls sideways with an edge fade on the side with more, keeps the selected tab in view, and reaches every tab", async ({ S }) => {
  for (const paradigm of ["classic", "samsara", "matrix"]) {
    const { page, errors } = await openPage(S, "#improvements", { width: 360, height: 780, paradigm });
    const read = () => page.$eval("#tabbar", (n) => {
      const cs = getComputedStyle(n);
      const cur = n.querySelector('[aria-selected="true"]')!.getBoundingClientRect();
      const box = n.getBoundingClientRect();
      return { x: cs.overflowX, pad: cs.scrollPaddingInlineStart, over: n.scrollWidth > n.clientWidth, inView: cur.left >= box.left - 1 && cur.right <= box.right + 1, more: (n as HTMLElement).dataset.more, mask: String(cs.maskImage || (cs as unknown as Record<string, string>).webkitMaskImage) };
    });
    await settle(page);
    const r = await read();
    assert.equal(r.x, "auto", paradigm);
    assert.notEqual(r.pad, "auto", `${paradigm}: scroll-padding keeps the selected tab clear of the fade`);
    if (r.over) {
      assert.ok(r.inView, `${paradigm}: Improvements, near the end, is scrolled into view`);
      assert.ok(["left", "both", "right"].includes(r.more ?? ""), `${paradigm}: data-more ${r.more}`);
      assert.match(r.mask, /gradient/, `${paradigm}: an edge fade`);
      await page.$eval("#tabbar", (n) => { n.scrollLeft = 0; });
      await page.waitForFunction(() => ["right", "none"].includes((document.querySelector("#tabbar") as HTMLElement).dataset.more ?? ""), undefined, { timeout: 10_000 });
    }
    // Every tab is reachable: scrolled into the bar, it is on screen and its link works.
    const keys = await page.$$eval("#tabbar a", (l) => l.map((a) => (a as HTMLElement).dataset.view));
    assert.equal(keys.length, 7, `${paradigm}: seven tabs`);
    for (const key of keys) {
      const a = page.locator(`#tabbar a[data-view="${key}"]`);
      await a.scrollIntoViewIfNeeded();
      const box = (await a.boundingBox())!;
      assert.ok(box.x >= -1 && box.x + box.width <= 361, `${paradigm} ${key}: on screen (${box.x}, ${box.width})`);
    }
    await page.locator('#tabbar a[data-view="glossary"]').click();
    await page.waitForFunction(() => location.hash.startsWith("#glossary"), undefined, { timeout: 20_000 });
    assert.deepEqual(errors, [], paradigm);
    await page.close();
  }
});

// @req UI-35 UI-13
test("§6's phone targets are 44 px at 360 px: the cost chip, the briefing's #n links (8 px apart) and tab names, the View links and every switch", async ({ S }) => {
  const { page, errors } = await openPage(S, "#overview", { width: 360, height: 780 });
  await page.waitForSelector("#brief-index .brief-ref", { state: "attached", timeout: 30_000 });
  await settle(page);
  const small = await page.evaluate(() => {
    const out: string[] = [];
    const size = (sel: string, w: number, h: number) => { for (const e of document.querySelectorAll(sel)) { const r = e.getBoundingClientRect(); if (r.width && (r.height < h - 0.5 || r.width < w - 0.5)) out.push(`${sel} ${Math.round(r.width)}×${Math.round(r.height)}`); } };
    size(".wo", 0, 44);
    size("#brief-index .brief-ref", 44, 44);
    size("#brief-index .brief-tab", 0, 44);
    const refs = [...document.querySelectorAll("#brief-index .brief-refs")].map((r) => [...r.querySelectorAll(".brief-ref")].map((a) => a.getBoundingClientRect()));
    for (const row of refs) for (let i = 1; i < row.length; i++) if (row[i]!.top === row[i - 1]!.top && row[i]!.left - row[i - 1]!.right < 7.5) out.push(`#n gap ${Math.round(row[i]!.left - row[i - 1]!.right)}`);
    const chip = parseFloat(getComputedStyle(document.querySelector(".wo")!).fontSize);
    if (chip < 12.5) out.push(`chip text ${chip}px`);
    return out;
  });
  assert.deepEqual(small, []);
  await page.goto(`${S.base}#practices?pic=tools`, { waitUntil: "domcontentloaded" });
  await ready(page, "practices");
  await page.waitForSelector(".pr-sw", { state: "attached", timeout: 30_000 });
  const tools = await page.evaluate(() => {
    const out: string[] = [];
    for (const a of document.querySelectorAll('nav[aria-label="Practices views"] a')) { const r = a.getBoundingClientRect(); if (r.height < 43.5) out.push(`View link ${Math.round(r.height)}`); }
    // A switch's hit area (its ::before), 44×44 around the track: a point 21 px from its middle each way still hits it.
    for (const s of document.querySelectorAll(".pr-sw")) {
      if (!(s as HTMLElement).offsetParent) continue; // folded under "Show all n"
      s.scrollIntoView({ block: "center", behavior: "instant" });
      const r = s.getBoundingClientRect();
      const [x, y] = [r.left + r.width / 2, r.top + r.height / 2];
      for (const [dx, dy] of [[0, -21], [0, 21], [-21, 0], [21, 0]] as [number, number][]) {
        const hit = document.elementFromPoint(x + dx, y + dy);
        if (hit !== s) out.push(`switch ${s.getAttribute("aria-label")}: ${dx},${dy} hits ${hit ? `${hit.tagName.toLowerCase()}.${[...hit.classList].join(".")}` : "nothing"}`);
      }
    }
    return out;
  });
  assert.deepEqual(tools, []);
  assert.deepEqual(errors, []);
  await page.close();
});

/** The ⌘K questions that open Practices or Improvements, and the View each lands on. */
const AWAY = (INTENTS as { label: string; target: { view?: string; pic?: string; metric?: string } }[]).filter((i) => i.target.view === "practices" || i.target.view === "improvements");
// @req UI-10 UI-35
test("⌘K: every question that opens Practices or Improvements lands on its View, with its metric named", async ({ S }) => {
  assert.ok(AWAY.length >= 8, `${AWAY.length} questions`);
  assert.deepEqual(AWAY.find((i) => i.label === "Which hooks are slow?")!.target, { view: "practices", pic: "tools", metric: "hooks.p95" });
  const problems: string[] = [];
  for (const { label, target } of AWAY) {
    const { page, errors } = await openPage(S, "#cost");
    await page.keyboard.press("Control+k");
    await page.waitForSelector("#pal:not([hidden])", { state: "attached" });
    await page.fill("#pal-q", label);
    const hit = page.locator("#pal-res li[data-i]", { has: page.locator("b", { hasText: label }) }).first();
    await hit.waitFor();
    await hit.click();
    await page.waitForFunction((v) => location.hash.startsWith(`#${v}`), target.view, { timeout: 20_000 });
    await ready(page, target.view!);
    const got = await page.evaluate(() => { const q = new URLSearchParams(location.hash.split("?")[1] ?? ""); return { view: location.hash.slice(1).split("?")[0], pic: q.get("pic"), metric: q.get("metric"), cur: document.querySelector("nav.cv-lens a[aria-current=page]")?.getAttribute("data-pic") ?? null }; });
    const pic = target.pic ?? (target.view === "improvements" ? "next" : "cards");
    if (got.cur !== pic) problems.push(`${label}: the View nav says ${got.cur}, not ${pic}`);
    if ((target.metric ?? null) !== got.metric) problems.push(`${label}: metric ${got.metric}, not ${target.metric}`);
    if (errors.length) problems.push(`${label}: ${errors.join("; ")}`);
    await page.close();
  }
  assert.deepEqual(problems, []);
});

// @req UI-10 UI-29 UI-35
test("⌘K: a hook lands on Practices › Tools with item=hook:<name> in the link and its runs open, dropped from the link once closed; the link alone opens them too", async ({ S }) => {
  const { page, errors } = await openPage(S, "#overview");
  const inv = await page.evaluate(() => fetch("/api/wit_inventory").then((r) => r.json()));
  const hook: string = inv.hooks[0];
  assert.ok(hook, "the sim has a hook");
  await page.keyboard.press("Control+k");
  await page.waitForSelector("#pal:not([hidden])", { state: "attached" });
  await page.fill("#pal-q", hook);
  const hit = page.locator("#pal-res li[data-i]", { has: page.locator("b", { hasText: hook }) }).filter({ hasText: "hook" }).first();
  await hit.waitFor();
  await hit.click();
  await page.waitForFunction((h) => { const q = new URLSearchParams(location.hash.split("?")[1] ?? ""); return location.hash.startsWith("#practices?") && q.get("pic") === "tools" && q.get("item") === `hook:${h}`; }, hook, { timeout: 20_000 });
  await page.waitForSelector("#drawer:not([hidden]) #d-title", { timeout: 20_000 });
  assert.equal(await text(page, "#d-title"), hook);
  await page.click("#d-close");
  // Closed, its runs leave the link, so the page doesn't open them again.
  await page.waitForFunction(() => location.hash.startsWith("#practices") && !new URLSearchParams(location.hash.split("?")[1] ?? "").has("item"), undefined, { timeout: 10_000 });
  // The link alone, opened fresh.
  await page.goto(`${S.base}#practices?pic=tools&item=${encodeURIComponent(`hook:${hook}`)}`, { waitUntil: "domcontentloaded" });
  await page.waitForSelector("#drawer:not([hidden]) #d-title", { timeout: 30_000 });
  assert.equal(await text(page, "#d-title"), hook);
  assert.deepEqual(errors, []);
  await page.close();
});

/** Chart text drawn too small or too faint, under `root` (the page's main, or the item drawer): its size on screen (font size × the svg's scale) and its fill's contrast against what is behind it. */
async function chartText(page: Page, root = "#main"): Promise<string[]> {
  return page.evaluate((root) => {
    const rgb = (c: string) => { const m = c.match(/[\d.]+/g)?.map(Number) ?? []; return { r: m[0] ?? 0, g: m[1] ?? 0, b: m[2] ?? 0, a: m[3] ?? 1 }; };
    const lum = ({ r, g, b }: { r: number; g: number; b: number }) => { const f = (v: number) => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; }; return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b); };
    const behind = (e: Element) => { for (let n: Element | null = e; n; n = n.parentElement) { const c = rgb(getComputedStyle(n).backgroundColor); if (c.a > 0.5) return c; } return { r: 255, g: 255, b: 255, a: 1 }; };
    const out: string[] = [];
    for (const t of document.querySelectorAll<SVGTextElement>(`${root} svg text`)) {
      const svg = t.ownerSVGElement!;
      if (svg.closest('[aria-hidden="true"]') || !t.textContent!.trim() || !t.getClientRects().length) continue;
      const box = t.getBoundingClientRect();
      if (!box.width) continue;
      const cs = getComputedStyle(t);
      const px = parseFloat(cs.fontSize) * Math.abs(t.getScreenCTM()!.a);
      const where = `${svg.getAttribute("aria-label") ?? svg.getAttribute("class") ?? "svg"}: “${t.textContent!.trim().slice(0, 24)}”`;
      if (px < 10.95) out.push(`${where} ${px.toFixed(1)} px`);
      if (!/^rgb/.test(cs.fill)) continue;
      const f = rgb(cs.fill);
      const bg = behind(svg.parentElement!);
      const mix = { r: f.r * f.a + bg.r * (1 - f.a), g: f.g * f.a + bg.g * (1 - f.a), b: f.b * f.a + bg.b * (1 - f.a) };
      const [hi, lo] = [lum(mix), lum(bg)].sort((p, q) => q - p);
      const ratio = (hi! + 0.05) / (lo! + 0.05);
      if (ratio < 4.5) out.push(`${where} contrast ${ratio.toFixed(2)}`);
    }
    return [...new Set(out)];
  }, root);
}
// @req UI-35 UI-13
test("chart text is at least 11 px on screen and its fill reaches 4.5:1 against what is behind it, at 360 and 720 px, light and dark, the item drawer's histogram too; on a phone in Samsara and Matrix too", async ({ S }) => {
  const problems: string[] = [];
  let hook = "";
  for (const [width, dark, paradigm] of [[360, false, "classic"], [720, false, "classic"], [360, true, "classic"], [360, false, "samsara"], [360, false, "matrix"]] as const) {
    for (const hash of ["#cost", "#code?pic=delivery", "#code?pic=tests&details=1", "#practices", "#practices?pic=tools", "#practices?pic=machine", "#coach"]) {
      const { page } = await openPage(S, hash, { width, height: 900, dark, paradigm });
      await page.waitForTimeout(300);
      await settle(page);
      for (const p of await chartText(page)) problems.push(`${paradigm} ${width}${dark ? " dark" : ""} ${hash} ${p}`);
      // The item drawer (UI-29) over Practices › Tools: its histogram of run times is chart text too.
      if (hash === "#practices?pic=tools" && paradigm === "classic") {
        hook ||= (await page.evaluate(() => fetch("/api/wit_inventory").then((r) => r.json()))).hooks[0];
        await page.goto(`${S.base}#practices?pic=tools&item=${encodeURIComponent(`hook:${hook}`)}`, { waitUntil: "domcontentloaded" });
        await page.waitForSelector("#drawer:not([hidden]) svg text", { timeout: 30_000 });
        for (const p of await chartText(page, "#drawer")) problems.push(`${paradigm} ${width}${dark ? " dark" : ""} the drawer ${p}`);
        assert.ok(await page.$eval("#drawer", (d) => d.scrollWidth <= d.clientWidth + 1), `${width}: the histogram scrolls in its box, not the drawer`);
      }
      await page.close();
    }
  }
  assert.ok(hook, "the sim has a hook");
  assert.deepEqual(problems, []);
});
