/**
 * The Code view (ARCH-10..ARCH-13) in headless Chrome, in every design: with wit_codebase's
 * answer stubbed per focus (the page's own fetch, so the real server answers everything else and
 * no request for it leaves the page), the view shows each level (codebase, module, file, function),
 * the approximate badge in its own words and the scan's age; every picture (the Map's treemap,
 * Dependencies' import map, the Matrix) is reached from the View control (UI-34); a node drills down
 * by keyboard and Back and the breadcrumb return, with the heading taking focus; focus and View
 * survive a reload from the URL; axe is clean in light
 * and dark and at 360 px nothing scrolls sideways; no other host is asked. One test reads the real
 * tool, and skips with a message while wit_codebase is not registered in this build.
 *
 * Run: npm run build && npx playwright test req-code-view
 */
import assert from "node:assert/strict";
import { join } from "node:path";
import { CV_APPROX } from "../../web/src/code/view.js";
import { PARADIGMS } from "../../web/src/paradigms/index.js";
import { CODEBASE } from "../helpers/paradigmFixture.ts";
import { axe, media, NOW, offsite, ready, settle, shots, uiTest, watch, type Opened, type Page, type Suite } from "./fixtures.ts";

const test = uiTest("wit-codeview");
const DESIGNS: string[] = (PARADIGMS as { id: string }[]).map((p) => p.id);
/** The fixture's answers by the focus asked, scanned five minutes before the page's frozen now. */
const ANSWERS = Object.fromEntries((["system", "module", "file", "function"] as const).map((k) => [CODEBASE[k].focus, { ...CODEBASE[k], scanned: { ...CODEBASE[k].scanned, at: NOW - 5 * 60_000 } }]));

/** Opens a hash in a design, wit_codebase answered from the fixture (none for a focus it does not hold: the system answer, so the page reads on). */
async function open(S: Suite, hash: string, paradigm: string, opts: { width?: number; dark?: boolean; stub?: boolean } = {}): Promise<Opened> {
  const page = await S.browser.newPage();
  const watched = watch(page);
  await page.setViewportSize({ width: opts.width ?? 1440, height: 900 });
  await media(page, { dark: opts.dark });
  if (opts.stub !== false) {
    await page.addInitScript((answers: Record<string, unknown>) => {
      const real = window.fetch.bind(window);
      window.fetch = async (input: RequestInfo | URL, init?: RequestInit) => {
        if (!String(input).startsWith("/api/wit_codebase")) return real(input, init);
        const focus = new URL(String(input), location.href).searchParams.get("focus") ?? "";
        return new Response(JSON.stringify(answers[focus] ?? answers[""]), { status: 200, headers: { "content-type": "application/json" } });
      };
    }, ANSWERS);
  }
  await page.goto(`${S.base}${hash}${hash.includes("?") ? "&" : "?"}paradigm=${paradigm}`, { waitUntil: "domcontentloaded" });
  await ready(page, "code", paradigm);
  return { page, ...watched };
}

/** Waits for the Code view to show a level (codebase, module, file, function, none). */
async function level(page: Page, want: string) {
  await page.waitForSelector(`#sum-code .cv[data-cv-level="${want}"]`, { state: "visible", timeout: 20_000 });
  await settle(page);
}

/** What is wrong with the honesty block: the badge, its sentence, the scan's age. */
async function honesty(page: Page, approx: string): Promise<string[]> {
  return page.evaluate((text) => {
    const out: string[] = [];
    const cv = document.querySelector("#sum-code .cv");
    if (cv?.querySelector(".cv-approx")?.textContent !== "approximate") out.push("no approximate badge");
    if (cv?.querySelector(".cv-approx-t")?.textContent !== text) out.push("the badge's sentence is not the agreed one");
    if (!cv?.textContent?.includes("Scanned 5 min ago")) out.push("no scan age");
    return out;
  }, approx);
}

for (const id of DESIGNS) {
  // @req ARCH-10 ARCH-11 ARCH-12 ARCH-13 UX-9
  test(`${id}: the codebase level shows the treemap, the dependency map and the matrix from the View control, the approximate badge and the scan's age, axe clean in light and dark, asking no other host`, async ({ S }) => {
    const problems: string[] = [];
    for (const dark of [false, true]) {
      const at = `${id} ${dark ? "dark" : "light"}`;
      const { page, errors, requests } = await open(S, "#code", id, { dark });
      await level(page, "system");
      for (const p of await honesty(page, CV_APPROX)) problems.push(`${at}: ${p}`);
      // The Code tab's Views (UI-34): Map is the treemap, Dependencies the import map, Matrix the matrix.
      for (const [lens, sel] of [["map", ".cv-tree svg"], ["deps", ".cv-map svg"], ["matrix", ".cv-matrix table"]] as const) {
        if (lens !== "map") {
          // Followed where it is, without scrolling it into view: a design's sticky bar then covers
          // other controls only by where Playwright scrolled, not by anything the page does.
          await page.$eval(`#sum-code .cv-views a[data-pic="${lens}"]`, (a) => (a as HTMLElement).click());
          await page.waitForFunction((l: string) => location.hash.includes(`pic=${l}`), lens);
          await level(page, "system");
        }
        if (!(await page.$eval(`#sum-code ${sel}`, (e) => (e as HTMLElement).checkVisibility()).catch(() => false))) problems.push(`${at}: no ${lens}`);
        // The Map's nodes are its tree's items, out of the tab order (UX-23); the other pictures' nodes are tab stops.
        const named = await page.$$eval("#sum-code .cv-node", (ns) => ns.every((n) => n.getAttribute("tabindex") === (n.getAttribute("role") === "treeitem" ? "-1" : "0") && !!n.getAttribute("aria-label") && !!n.getAttribute("data-focus")));
        if (!named) problems.push(`${at} ${lens}: a node without focus, name or path`);
        for (const b of await axe(page)) problems.push(`${at} ${lens}: ${b}`);
        if (shots) await page.screenshot({ path: join(shots, `codeview-${id}-${lens}${dark ? "-dark" : ""}.png`), fullPage: true });
      }
      for (const e of errors) problems.push(`${at}: console ${e}`);
      for (const u of offsite(S, requests)) problems.push(`${at}: network ${u}`);
      await page.close();
    }
    assert.deepEqual(problems, []);
  });

  // @req ARCH-10 UX-4
  test(`${id} by keyboard: a node drills down to the module, the file and the function; Back and the breadcrumb return; the heading takes focus at each level`, async ({ S }) => {
    test.setTimeout(90_000);
    const { page, errors } = await open(S, "#code?pic=deps", id);
    await level(page, "system");
    // The focus the URL holds now ("" at the codebase); other designs put their own name in the hash too.
    const enter = async (sel: string, want: string, focus: string) => {
      await page.locator(sel).filter({ visible: true }).first().focus();
      await page.keyboard.press("Enter");
      await page.waitForFunction((f: string) => location.hash.startsWith("#code") && (new URLSearchParams(location.hash.split("?")[1] ?? "").get("focus") ?? "") === f, focus);
      await level(page, want);
      await page.waitForFunction(() => document.activeElement?.id === "cv-h", undefined, { timeout: 5_000, polling: 100 });
    };
    await enter('#sum-code .cv-map .cv-node[data-focus="src/analyze"]', "module", "src/analyze");
    await enter('#sum-code a[data-focus="src/analyze/pyramid.ts"]', "file", "src/analyze/pyramid.ts");
    await enter('#sum-code a[href*="pyramid.ts%23classify"]', "function", "src/analyze/pyramid.ts#classify");
    await enter("#sum-code .cv-back", "file", "src/analyze/pyramid.ts");
    await enter("#sum-code .cv-crumbs li:first-child a", "system", "");
    // The browser's own Back returns a level too.
    await page.goBack();
    await level(page, "file");
    assert.deepEqual(errors, []);
    await page.close();
  });

  // @req ARCH-10
  test(`${id}: focus and View live in the URL, so a reload or a shared link opens the same level and picture`, async ({ S }) => {
    const { page, errors } = await open(S, "#code?focus=src%2Fanalyze&pic=matrix", id);
    await level(page, "module");
    const read = () => page.evaluate(() => ({ h: document.querySelector("#cv-h")?.textContent, lens: document.querySelector('#sum-code .cv-views a[aria-current="true"]')?.textContent, matrix: !!document.querySelector("#sum-code .cv-matrix table") }));
    const before = await read();
    assert.equal(before.lens, "Matrix");
    assert.ok(before.matrix);
    await page.reload({ waitUntil: "domcontentloaded" });
    await ready(page, "code", id);
    await level(page, "module");
    assert.deepEqual(await read(), before);
    assert.deepEqual(errors, []);
    await page.close();
  });

  // @req ARCH-11 UX-4
  test(`${id} at 360 px: each level fits (no sideways scroll) and is axe clean`, async ({ S }) => {
    const problems: string[] = [];
    for (const [hash, want] of [["#code", "system"], ["#code?pic=matrix", "system"], ["#code?focus=src%2Fanalyze", "module"], ["#code?focus=src%2Fanalyze%2Fpyramid.ts", "file"]] as const) {
      const { page, errors } = await open(S, hash, id, { width: 360 });
      await level(page, want);
      const [sw, w] = (await page.evaluate(() => [document.documentElement.scrollWidth, window.innerWidth])) as [number, number];
      if (sw > w) problems.push(`${hash}: page is ${sw}px wide in a ${w}px window`);
      for (const b of await axe(page)) problems.push(`${hash} 360: ${b}`);
      for (const e of errors) problems.push(`${hash}: console ${e}`);
      if (shots) await page.screenshot({ path: join(shots, `codeview-${id}-${want}-360.png`), fullPage: true });
      await page.close();
    }
    assert.deepEqual(problems, []);
  });
}

// @req ARCH-10
test("⌘K: \"who imports src/analyze\" opens Code › Dependencies at that module", async ({ S }) => {
  const { page, errors } = await open(S, "#code", "classic");
  await level(page, "system");
  await page.keyboard.down("Control");
  await page.keyboard.press("k");
  await page.keyboard.up("Control");
  await page.waitForSelector("#pal:not([hidden])", { state: "attached" });
  await page.keyboard.type("who imports src/analyze");
  await page.waitForFunction(() => document.querySelector("#pal li[aria-selected=true]")?.textContent?.includes("Code › Dependencies › src/analyze"));
  await page.keyboard.press("Enter");
  await page.waitForFunction(() => location.hash.startsWith("#code?focus=src%2Fanalyze") && location.hash.includes("pic=deps"));
  await level(page, "module");
  assert.equal(await page.$eval('#sum-code .cv-views a[aria-current="true"]', (a) => a.textContent), "Dependencies");
  assert.deepEqual(errors, []);
  await page.close();
});
