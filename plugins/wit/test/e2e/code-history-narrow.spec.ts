/**
 * Narrow layouts (UX-28) in headless Chrome, on the releases seed: at 360 × 640 the stage stacks the
 * strip, the From/To pickers (the brush's thumbs give way to them under 480 px), the map at its minimum
 * height and the sheet's peek, with no sideways scroll and controls of 44 px; the side panel is a
 * non-modal bottom sheet under 720 px that opens to a peek on a selection, collapses on Esc with focus
 * back on the tree, and pushes one entry so Back closes it first, keeping the selection, range and
 * camera. At 768 × 1024 the panel stands beside the map at min(320 px, 40%). In every design.
 *
 * Run: npm run build && npx playwright test code-history-narrow
 */
import assert from "node:assert/strict";
import { PARADIGMS } from "../../web/src/paradigms/index.js";
import { releases } from "../sim/scenarios/releases.ts";
import { openPage, settle, uiTest, type Page } from "./fixtures.ts";
import { historyAt, seedScenario, timeOf } from "./history.ts";

const test = uiTest("wit-histnarrow", { extra: seedScenario(releases) });
const DESIGNS: string[] = (PARADIGMS as { id: string }[]).map((p) => p.id);
const HASH = "#code?from=v2.10.1&to=v2.11.1&focus=src";

/** Where the stage's parts are and how big: their top edges and sizes, the page's sideways overflow, and the smallest control. */
const layout = (page: Page) => page.evaluate(() => {
  const box = (sel: string) => {
    const e = document.querySelector<HTMLElement>(sel);
    const r = e?.getBoundingClientRect();
    return r && r.width && r.height ? { top: Math.round(r.top + scrollY), left: Math.round(r.left), w: Math.round(r.width), h: Math.round(r.height) } : null;
  };
  const controls = [...document.querySelectorAll<HTMLElement>("#code-stage .tl a, #code-stage .tl button, #code-stage .tl input, #hx-panel a, #hx-panel button")].filter((e) => e.getBoundingClientRect().width > 0);
  return {
    overflow: document.documentElement.scrollWidth - document.documentElement.clientWidth,
    strip: box("#code-stage .tl"),
    pick: box("#code-stage .tl-pick"),
    tree: box("#hx-tree"),
    panel: box("#hx-panel"),
    stage: box("#code-stage .hx-stage"),
    thumbs: !!box("#tl-a"),
    smallest: Math.min(...controls.map((e) => Math.min(e.getBoundingClientRect().width, e.getBoundingClientRect().height))),
  };
});

// @req UX-28
test("at 360 × 640: strip, pickers, map (at least max(240 px, 45vh) high) and the sheet's peek, top to bottom; no sideways scroll; the thumbs give way to the pickers; controls 44 px at least; in every design", async ({ S }) => {
  for (const id of DESIGNS) {
    const { page, errors } = await openPage(S, HASH, { width: 360, height: 640, paradigm: id });
    await historyAt(page);
    const l = await layout(page);
    assert.ok(l.overflow <= 0, `${id}: ${l.overflow} px sideways`);
    assert.ok(l.strip!.top < l.pick!.top && l.pick!.top < l.tree!.top && l.tree!.top < l.panel!.top, `${id}: ${JSON.stringify(l)}`);
    assert.ok(l.tree!.h >= Math.max(240, 0.45 * 640), `${id}: the map is ${l.tree!.h} px high`);
    assert.equal(l.thumbs, false, `${id}: under 480 px A and B move into the pickers`);
    assert.ok(l.smallest >= 44, `${id}: a control of ${l.smallest} px`);
    assert.equal((await timeOf(page)).sheet, "peek");
    assert.deepEqual(errors, []);
    await page.close();
  }
});

// @req UX-28
test("under 720 px the sheet is non-modal: a selection opens it, Esc collapses it with focus back on the tree, and Back closes it first, keeping the selection, the range and the camera; in every design", async ({ S }) => {
  for (const id of DESIGNS) {
    const { page, errors } = await openPage(S, `${HASH}&zoom=2_400_300`, { width: 360, height: 640, paradigm: id });
    await historyAt(page);
    await page.focus("#hx-tree");
    await page.keyboard.press("ArrowDown");
    await page.waitForFunction(() => location.hash.includes("sel="));
    await page.waitForFunction(() => document.querySelector("#code-stage")?.getAttribute("data-sheet") === "open");
    assert.ok(await page.isVisible("#hx-panel :is(.tl-sel, .hm-sel)"), `${id}: the sheet shows the selection (its flags once the Map at the playhead is read)`);
    await page.keyboard.press("Escape");
    await page.waitForFunction(() => document.querySelector("#code-stage")?.getAttribute("data-sheet") === "peek");
    assert.equal(await page.evaluate(() => document.activeElement?.id), "hx-tree", `${id}: focus back on the tree`);
    await page.keyboard.press("ArrowDown");
    await page.waitForFunction(() => document.querySelector("#code-stage")?.getAttribute("data-sheet") === "open");
    await settle(page);
    const open = await timeOf(page);
    await page.goBack();
    await page.waitForFunction(() => document.querySelector("#code-stage")?.getAttribute("data-sheet") === "peek");
    await settle(page);
    const after = await timeOf(page);
    assert.deepEqual([after.hash, after.from, after.to], [open.hash, open.from, open.to], `${id}: Back closed the sheet and kept the link (selection, range, camera)`);
    assert.equal(await page.getAttribute("#code-stage", "data-camera"), "2_400_300");
    assert.deepEqual(errors, []);
    await page.close();
  }
});

// @req UX-28
test("under 720 px the sheet's grip opens it as a history entry of its own (aria-expanded true) and a second press closes it through Back, the link kept and keyboard focus on the tree; in every design", async ({ S }) => {
  for (const id of DESIGNS) {
    const { page, errors } = await openPage(S, HASH, { width: 360, height: 640, paradigm: id });
    await historyAt(page);
    const before = await page.evaluate(() => ({ depth: history.length, hash: location.hash }));
    assert.equal(await page.getAttribute("#hx-panel .tl-grip", "aria-expanded"), "false");
    await page.click("#hx-panel .tl-grip");
    await page.waitForFunction(() => document.querySelector("#code-stage")?.getAttribute("data-sheet") === "open");
    assert.equal(await page.getAttribute("#hx-panel .tl-grip", "aria-expanded"), "true", `${id}: the grip says the sheet is open`);
    assert.deepEqual(await page.evaluate(() => ({ depth: history.length, sheet: history.state?.hxSheet ?? null, hash: location.hash })), { depth: before.depth + 1, sheet: 1, hash: before.hash }, `${id}: one entry on the same link`);
    await page.click("#hx-panel .tl-grip");
    await page.waitForFunction(() => document.querySelector("#code-stage")?.getAttribute("data-sheet") === "peek");
    await settle(page);
    assert.deepEqual(await page.evaluate(() => ({ sheet: history.state?.hxSheet ?? null, hash: location.hash, focus: document.activeElement?.id })), { sheet: null, hash: before.hash, focus: "hx-tree" }, `${id}: closed through Back, the link kept, focus on the tree`);
    assert.equal(await page.getAttribute("#hx-panel .tl-grip", "aria-expanded"), "false");
    assert.deepEqual(errors, []);
    await page.close();
  }
});

// @req UX-28
test("at 768 × 1024 the panel stands beside the map at min(320 px, 40%), with no sideways scroll; in every design", async ({ S }) => {
  for (const id of DESIGNS) {
    const { page, errors } = await openPage(S, HASH, { width: 768, height: 1024, paradigm: id });
    await historyAt(page);
    const l = await layout(page);
    assert.ok(l.overflow <= 0, `${id}: ${l.overflow} px sideways`);
    assert.ok(l.panel!.left > l.tree!.left && Math.abs(l.panel!.top - l.tree!.top) < l.tree!.h, `${id}: beside the map: ${JSON.stringify(l)}`);
    assert.ok(Math.abs(l.panel!.w - Math.min(320, 0.4 * l.stage!.w)) <= 2, `${id}: the panel is ${l.panel!.w} px of ${l.stage!.w}`);
    assert.equal((await timeOf(page)).sheet, "side");
    assert.deepEqual(errors, []);
    await page.close();
  }
});
