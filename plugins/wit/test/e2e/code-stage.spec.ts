/**
 * The Map's stage as an island (UX-22) and its 2.5D tilt (ARCH-24), in headless Chrome on the map scenario
 * (test/sim/scenarios/map.ts): with keyboard focus on the Map's tree, a live update (a transcript line, the
 * stream's `changed`) redraws the page around the stage while the stage stays where it is, its active item,
 * selection and camera unchanged, in 2D and in 2.5D; the 3D button tilts the same level onto a canvas, turned
 * in 90° steps by its buttons and q and e, kept in the link as d3=.
 *
 * Run: npm run build && npx playwright test code-stage
 */
import assert from "node:assert/strict";
import { readdirSync, rmSync } from "node:fs";
import { join } from "node:path";
import { build } from "../sim/build/scenario.ts";
import { mapTruth } from "../sim/scenarios/map.ts";
import { axe, openPage, settle, uiTest, type Suite } from "./fixtures.ts";
import { liveUpdateKeepsStage, markStage, sameStage, stageAt, stageOf } from "./stage.ts";

/** The seed's own repository and files make way for the scenario's (its sessions and settings stay). */
function seedMap(root: string) {
  rmSync(join(root, ".git"), { recursive: true, force: true });
  for (const f of readdirSync(root)) if (/^f\d\.ts$/.test(f)) rmSync(join(root, f));
  build(mapTruth, root);
}

// The page's clock runs on from NOW until a test pauses it for the nudge.
const test = uiTest("wit-codestage", { extra: seedMap }, "running");

/** Opens `hash`, selects an item from the keys with focus on the tree, then checks a live update keeps the stage (stage.ts). */
async function keepsThrough(S: Suite, hash: string, renderer: string, camera: string) {
  const w = await openPage(S, hash);
  await stageAt(w.page, "src");
  const st = await stageOf(w.page);
  assert.deepEqual([st.keep, st.renderer], ["code-stage", renderer]);
  await w.page.focus("#hx-tree");
  await w.page.keyboard.press("ArrowDown");
  await w.page.keyboard.press("ArrowDown");
  await w.page.waitForFunction(() => location.hash.includes("sel="));
  await settle(w.page);
  const sel = await stageOf(w.page);
  assert.equal(sel.camera, camera);
  assert.ok(sel.sel && sel.hash.includes(`sel=${encodeURIComponent(sel.sel)}`), "data-sel is the link's sel=");
  await liveUpdateKeepsStage(w, S);
  assert.deepEqual(w.errors, []);
  await w.page.close();
}

// @req UX-22
test("with focus on a Map treeitem, zoomed in 2D, a live update leaves the stage in place: activeElement, aria-activedescendant, data-sel and the camera unchanged", async ({ S }) => {
  await keepsThrough(S, "#code?focus=src&zoom=2_400_300", "svg", "2_400_300");
});

// @req UX-22 ARCH-24
test("with focus on a Map treeitem in 2.5D, a live update leaves the stage in place: activeElement, aria-activedescendant, data-sel and the camera unchanged", async ({ S }) => {
  await keepsThrough(S, "#code?focus=src&d3=90", "canvas", "1_500_300");
});

// @req UX-22
test("a change of the stage's own keys (sel, zoom, colour) redraws the summary in place without showing the view again: the stage and its tree stay the same elements and keep focus", async ({ S }) => {
  const { page, errors } = await openPage(S, "#code?focus=src");
  await stageAt(page, "src");
  await page.focus("#hx-tree");
  await markStage(page);
  // Showing the view again rewrites the tab's title; a stage-only change never does.
  await page.evaluate(() => {
    const w = window as unknown as { viewShown: number };
    w.viewShown = 0;
    new MutationObserver((rs) => { w.viewShown += rs.length; }).observe(document.getElementById("tab-title")!, { childList: true, characterData: true, subtree: true });
  });
  await page.keyboard.press("End");
  await page.waitForFunction(() => location.hash.includes("sel="));
  await page.keyboard.press("+");
  await page.waitForFunction(() => location.hash.includes("zoom="));
  await settle(page);
  assert.ok(await sameStage(page), "the same stage after sel= and zoom=");
  assert.ok((await stageOf(page)).held);
  await page.click('#sum-code .cv-colour a[data-colour="size"]');
  await page.waitForFunction(() => location.hash.includes("colour=size"));
  await settle(page);
  assert.ok(await sameStage(page), "the same stage after colour=");
  assert.equal(await page.evaluate(() => (window as unknown as { viewShown: number }).viewShown), 0, "the view was not shown again");
  assert.deepEqual(errors, []);
  await page.close();
});

// @req ARCH-24
test("2.5D: the 3D button tilts the same level onto a canvas; ⟳, ⟲, e and q turn it in 90° steps kept in the link as d3=; the tree keeps its items and focus, the selected building is in x-ray; 3 goes back to 2D; axe clean in light and dark", async ({ S }) => {
  for (const dark of [false, true]) {
    const { page, errors } = await openPage(S, "#code?focus=src", { dark });
    await stageAt(page, "src");
    const flat = await page.$$eval("#hx-tree [role=treeitem]", (es) => es.map((e) => e.id));
    await page.click('#sum-code [data-d3="toggle"]');
    await page.waitForFunction(() => /[?&]d3=0\b/.test(location.hash));
    await stageAt(page, "src");
    let st = await stageOf(page);
    assert.deepEqual([st.renderer, st.d3], ["canvas", "0"]);
    assert.equal(await page.getAttribute('#sum-code [data-d3="toggle"]', "aria-pressed"), "true");
    assert.deepEqual(await page.$$eval("#hx-tree [role=treeitem]", (es) => es.map((e) => e.id)).then((ids) => ids.sort()), [...flat].sort(), "the same items, the same ids");
    await page.click('#sum-code [data-yaw="right"]');
    await page.waitForFunction(() => /[?&]d3=90\b/.test(location.hash));
    await page.focus("#hx-tree");
    await page.keyboard.press("e");
    await page.waitForFunction(() => /[?&]d3=180\b/.test(location.hash));
    await page.keyboard.press("q");
    await page.waitForFunction(() => /[?&]d3=90\b/.test(location.hash));
    await page.click('#sum-code [data-yaw="left"]');
    await page.waitForFunction(() => /[?&]d3=0\b/.test(location.hash));
    await page.focus("#hx-tree");
    // 2.5D fits the level: + is no zoom there.
    await page.keyboard.press("+");
    await settle(page);
    assert.doesNotMatch(await page.evaluate(() => location.hash), /zoom=/, "no zoom in 2.5D");
    await page.keyboard.press("End");
    await page.waitForFunction(() => location.hash.includes("sel="));
    await settle(page);
    st = await stageOf(page);
    assert.ok(st.held, "the tree keeps keyboard focus");
    assert.match(await page.getAttribute("#code-stage", "data-xray") ?? "", /^\d+$/, "x-ray says how many buildings in front of the selection it faded");
    assert.deepEqual(await axe(page), [], `3D ${dark ? "dark" : "light"}`);
    await page.keyboard.press("3");
    await page.waitForFunction(() => !location.hash.includes("d3="));
    await stageAt(page, "src");
    st = await stageOf(page);
    assert.deepEqual([st.renderer, st.d3, st.held], ["svg", null, true], "3 again: 2D, focus kept");
    assert.deepEqual(errors, []);
    await page.close();
  }
});
