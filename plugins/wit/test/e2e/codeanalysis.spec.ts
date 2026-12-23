/**
 * Code › Tests' Code analysis section (CODE-10..CODE-12; Quality's until UI-34) in headless Chrome, in
 * every design in the registry: with wit_quality's `code` stubbed (the page's own fetch, so the real
 * server answers everything else), Code › Tests' details show the section with its four tiles, the
 * approximate badge and three tables, in light and dark, axe clean, with no other host asked; the
 * page's Why? controls stay the key numbers' 3–4; at 360 px nothing scrolls sideways; by keyboard the
 * page's link and ⌘K ("test pyramid") open the details at the section, and Tab reaches each tile's Why?
 * and each table with a visible focus indicator. Skips with a message when no Chrome is installed.
 *
 * Run: npm run build && npx playwright test codeanalysis
 * (WIT_UI_SHOTS=<dir> also saves the section in each design at 1440 and 360 px.)
 */
import assert from "node:assert/strict";
import { join } from "node:path";
import { PARADIGMS } from "../../web/src/paradigms/index.js";
import { CODE } from "../helpers/paradigmFixture.ts";
import { axe, media, offsite, ready, settle, shots, uiTest, watch, type Opened, type Page, type Suite } from "./fixtures.ts";

const test = uiTest("wit-code");
const IDS: string[] = (PARADIGMS as { id: string }[]).map((p) => p.id);

/** Opens a hash in a design with wit_quality's `code` replaced by the fixture's (scanned five minutes ago). */
async function open(S: Suite, hash: string, paradigm: string, opts: { width?: number; dark?: boolean } = {}): Promise<Opened> {
  const page = await S.browser.newPage();
  const watched = watch(page);
  await page.setViewportSize({ width: opts.width ?? 1440, height: 900 });
  await media(page, { dark: opts.dark });
  await page.addInitScript((code: unknown) => {
    const real = window.fetch.bind(window);
    window.fetch = async (input: RequestInfo | URL, init?: RequestInit) => {
      const r = await real(input, init);
      if (!String(input).startsWith("/api/wit_quality")) return r;
      const body = await r.json();
      body.code = { ...(code as object), scannedAt: Date.now() - 5 * 60_000 };
      return new Response(JSON.stringify(body), { status: r.status, headers: { "content-type": "application/json" } });
    };
  }, CODE);
  await page.goto(`${S.base}${hash}${hash.includes("?") ? "&" : "?"}paradigm=${paradigm}`, { waitUntil: "domcontentloaded" });
  await ready(page, "code", paradigm);
  return { page, ...watched };
}

/** Waits for the section to be filled from the stub and the page to settle. */
async function section(page: Page) {
  await page.waitForSelector('#v-code [data-tile="coverage"]', { state: "visible", timeout: 20_000 });
  await settle(page);
}

/** What is wrong with the section as shown: missing parts, hidden parts, extra Why? controls. */
async function sectionProblems(page: Page): Promise<string[]> {
  return page.evaluate(() => {
    const out: string[] = [];
    const vis = (el: Element | null) => !!el && (el as HTMLElement).checkVisibility({ checkVisibilityCSS: true } as never);
    const sec = document.getElementById("code-analysis");
    if (!vis(sec)) out.push("the section is not shown");
    for (const t of ["hotspots", "complexity", "pyramid", "coverage"]) if (!vis(document.querySelector(`#v-code [data-tile="${t}"]`))) out.push(`no ${t} tile`);
    if ([...document.querySelectorAll("#v-code .code-tbl")].filter(vis).length !== 3) out.push("not three tables");
    if (document.querySelector("#v-code .code-approx")?.textContent !== "approximate") out.push("no approximate badge");
    if (!sec?.textContent?.includes("estimated from a token-based scan")) out.push("no plain sentence on the estimate");
    if (!sec?.textContent?.includes("Scanned 5 min ago")) out.push("no scan time");
    if (document.querySelectorAll("#v-code [data-act=why]").length) out.push("the section has its own Why? controls");
    const whys = [...document.querySelectorAll("#sum-code [data-act=why]")].filter(vis).length;
    if (whys < 3 || whys > 4) out.push(`${whys} Why? controls on the page`);
    return out;
  });
}

for (const id of IDS) {
  // @req CODE-10 CODE-11 UX-9
  test(`${id}: Code › Tests' details show the Code analysis section, its four tiles, badge and tables, in light and dark, axe clean, asking no other host`, async ({ S }) => {
    const problems: string[] = [];
    for (const dark of [false, true]) {
      const at = `${id} ${dark ? "dark" : "light"}`;
      const { page, errors, requests } = await open(S, "#code?pic=tests&details=1", id, { dark });
      await section(page);
      for (const p of await sectionProblems(page)) problems.push(`${at}: ${p}`);
      for (const b of await axe(page)) problems.push(`${at}: ${b}`);
      for (const e of errors) problems.push(`${at}: console ${e}`);
      for (const u of offsite(S, requests)) problems.push(`${at}: network ${u}`);
      if (shots) { await page.$eval("#code-analysis", (s) => s.scrollIntoView()); await page.screenshot({ path: join(shots, `code-${id}${dark ? "-dark" : ""}.png`) }); }
      await page.close();
    }
    assert.deepEqual(problems, []);
  });

  // @req CODE-12 UX-4
  test(`${id} at 360 px: the section fits (no sideways scroll, every tile and table inside the window) and is axe clean`, async ({ S }) => {
    const { page, errors } = await open(S, "#code?pic=tests&details=1", id, { width: 360 });
    await section(page);
    const [sw, w] = (await page.evaluate(() => [document.documentElement.scrollWidth, window.innerWidth])) as [number, number];
    assert.ok(sw <= w, `page is ${sw}px wide in a ${w}px window`);
    const outside = await page.$$eval("#v-code .code-tile, #v-code .code-tbl, #v-code h2", (els) => els.filter((e) => { const r = e.getBoundingClientRect(); return r.left < 0 || r.right > window.innerWidth + 0.5; }).length);
    assert.equal(outside, 0, "parts of the section outside the window");
    assert.deepEqual(await sectionProblems(page), []);
    assert.deepEqual(await axe(page, ["#v-tests", "#v-changes"]), [], "the section at 360 px (Classic's other detail tables are the shell's own, checked elsewhere)");
    assert.deepEqual(errors, []);
    if (shots) { await page.$eval("#code-analysis", (s) => s.scrollIntoView()); await page.screenshot({ path: join(shots, `code-${id}-360.png`) }); }
    await page.close();
  });

  // @req CODE-12 UX-4
  test(`${id} by keyboard: the Code › Tests page's link and ⌘K open the details at the section; Tab reaches each Why? and table with a visible focus`, async ({ S }) => {
    const { page, errors } = await open(S, "#code?pic=tests", id);
    // The one line under the summary, reached and followed by keyboard.
    assert.ok(await page.$eval('#code-link-code a[data-act="code-jump"]', (a) => (a as HTMLElement).checkVisibility()), "the link to the section shows");
    await page.focus('#code-link-code a[data-act="code-jump"]');
    await page.keyboard.press("Enter");
    await page.waitForFunction(() => location.hash.includes("details=1") && document.activeElement?.id === "code-analysis", undefined, { timeout: 20_000 });
    await section(page);
    const top = await page.$eval("#code-analysis", (s) => s.getBoundingClientRect().top);
    assert.ok(top >= -1 && top < 900, `the section is in view (top ${top})`);
    // Tab from the section's start: every Why? and each table region is a stop, each showing focus.
    const want = await page.$$eval("#v-code summary, #v-code .code-tbl", (els) => els.length);
    assert.equal(want, 7, "four Why? and three tables");
    const seen = new Map<string, boolean>();
    for (let i = 0; i < 40 && seen.size < want; i++) {
      await page.keyboard.press("Tab");
      const s = await page.evaluate(() => {
        const a = document.activeElement as HTMLElement | null;
        if (!a?.closest("#v-code") || !a.matches("summary, .code-tbl")) return null;
        const shows = (c: CSSStyleDeclaration) => (c.outlineStyle !== "none" && parseFloat(c.outlineWidth) > 0) || c.boxShadow !== "none";
        return { key: a.matches("summary") ? `why:${a.closest("[data-tile]")?.getAttribute("data-tile")}` : `table:${a.getAttribute("aria-label")}`, ring: shows(getComputedStyle(a)) };
      });
      if (s) seen.set(s.key, s.ring);
    }
    assert.deepEqual([...seen.keys()].sort(), ["table:Hotspots", "table:Most complex functions", "table:Test pyramid layers", "why:complexity", "why:coverage", "why:hotspots", "why:pyramid"]);
    assert.deepEqual([...seen].filter(([, ring]) => !ring).map(([k]) => k), [], "each shows where the focus is");
    // A Why? opens by keyboard and leads to the glossary entry.
    await page.focus('#v-code [data-tile="hotspots"] summary');
    await page.keyboard.press("Enter");
    assert.equal(await page.$eval('#v-code [data-tile="hotspots"] details', (d) => (d as HTMLDetailsElement).open), true);
    assert.ok(await page.$eval('#v-code [data-tile="hotspots"] a[href="#glossary?metric=code.hotspots"]', (a) => (a as HTMLElement).checkVisibility()));
    // ⌘K from another view: "test pyramid" opens Code › Tests' details at the section (hotspots open the Map, their home since UI-34).
    await page.evaluate(() => { location.hash = "#flow"; });
    await ready(page, "flow", id);
    await page.keyboard.down("Control");
    await page.keyboard.press("k");
    await page.keyboard.up("Control");
    await page.waitForSelector("#pal:not([hidden])", { state: "attached" });
    await page.keyboard.type("test pyramid");
    // A design that answers questions lists "Ask: test pyramid" first: the arrows reach the intent.
    await page.waitForFunction(() => [...document.querySelectorAll("#pal li")].some((l) => l.textContent?.includes("Code › Tests › Code analysis")));
    for (let i = 0; i < 5 && !(await page.$eval("#pal li[aria-selected=true]", (l) => l.textContent?.includes("Code › Tests › Code analysis"))); i++) await page.keyboard.press("ArrowDown");
    await page.keyboard.press("Enter");
    await page.waitForFunction(() => location.hash.startsWith("#code") && location.hash.includes("pic=tests") && location.hash.includes("details=1") && document.activeElement?.id === "code-analysis", undefined, { timeout: 20_000 });
    assert.deepEqual(errors, []);
    await page.close();
  });
}
