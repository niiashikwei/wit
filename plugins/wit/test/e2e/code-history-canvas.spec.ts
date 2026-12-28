/**
 * History on the Map's canvas path (ARCH-29, ARCH-24, UX-22, UX-23) in headless Chrome, on the canvas seed through
 * time (test/sim/scenarios/canvas.ts): SVG_MAX_NODES + 2 files at v1.0.0, f300 changed at c1, a cycle between f301 and
 * f302 at c2, f400 deleted at v1.1.0. The range's union is two more files than SVG draws, so its system level is drawn
 * on a canvas at every playhead: the canvas's boxes carry each file's change and the new flag's pip; the keys move
 * through the whole level; a click selects and a second drills, the range kept; a legend filter dims the rest; a live
 * update leaves the stage in place; Enter into a module (SVG) and Backspace back up (the canvas) keeps the tree focused
 * with the same active id; and 2.5D above 3,000 files shows modules, with the selected file's module active, said
 * once in the status region, and 3 again gives the file back. axe is clean in light and dark at every level of it.
 *
 * Run: npm run build && npx playwright test code-history-canvas
 */
import assert from "node:assert/strict";
import { cvAggSaid } from "../../web/src/code/map.js";
import { hxNodeId } from "../../web/src/history/gestures.js";
import { SVG_MAX_NODES } from "../../web/src/history/lod.js";
import { canvasHistorySeed } from "../sim/scenarios/canvas.ts";
import { axe, openPage, settle, uiTest, type Page } from "./fixtures.ts";
import { SHAS, seedScenario } from "./history.ts";
import { liveUpdateKeepsStage, stageAt, stageOf, type SceneSeam } from "./stage.ts";

const FILES = SVG_MAX_NODES + 2;
const SEED = canvasHistorySeed(FILES);
const test = uiTest("wit-hxcanvas", { extra: seedScenario(SEED) }, "running");
const sha12 = (id: string) => SHAS.get(SEED.name)![id]!.slice(0, 12);
const RANGE = "#code?from=v1.0.0&to=v1.1.0";
const MODULES = Math.ceil(FILES / 100);

/**
 * The stage in History at a focus, drawn on the canvas with the Map at the playhead read (the canvas's scene carries a
 * change). The first wait is long: the server fills History over 6,000 files a commit before the range can be read.
 */
async function canvasAt(page: Page, focus: string) {
  await page.waitForFunction(() => {
    const host = document.querySelector("#code-stage");
    return host?.getAttribute("data-time") === "history" && !host.hasAttribute("data-reading") && !!host.querySelector("#tl-b[role=slider]");
  }, null, { timeout: 240_000 });
  await stageAt(page, focus);
  await page.waitForFunction(() => document.querySelector("#code-stage")?.getAttribute("data-renderer") === "canvas" && /"change":/.test(JSON.stringify((new Function("return W")() as SceneSeam).scSceneOf(document.querySelector("#hx-tree canvas")) ?? "")), null, { timeout: 60_000 });
  await settle(page);
}

/** The canvas scene's boxes: each one's change, pip and dimming, by key. */
const boxes = (page: Page) =>
  page.evaluate(() => {
    const scene = (new Function("return W")() as SceneSeam).scSceneOf(document.querySelector("#hx-tree canvas")) as { boxes: { key: string; kind: string; change?: string; pip?: boolean; dim?: boolean; x: number; y: number; w: number; h: number }[] };
    return Object.fromEntries(scene.boxes.map((b) => [b.key, { kind: b.kind, change: b.change ?? null, pip: !!b.pip, dim: !!b.dim }]));
  });

/** The tree's active item and whether the tree holds keyboard focus. */
const active = (page: Page) =>
  page.evaluate(() => {
    const t = document.querySelector<HTMLElement>("#hx-tree")!;
    const a = document.getElementById(t.getAttribute("aria-activedescendant") ?? "");
    return { id: a?.id ?? null, focus: a?.dataset.focus ?? null, pos: Number(a?.getAttribute("aria-posinset")), size: a?.getAttribute("aria-setsize") ?? null, inTree: !!a && t.contains(a), held: document.activeElement === t };
  });

/** The middle of a file's box on the canvas, in the page's pixels (at Fit a layout unit is the canvas's width / 1000). */
const middleOf = (page: Page, key: string) => page.evaluate((k) => {
  const c = document.querySelector<HTMLCanvasElement>("#hx-tree canvas")!;
  const b = ((new Function("return W")() as SceneSeam).scSceneOf(c) as { boxes: { key: string; x: number; y: number; w: number; h: number }[] }).boxes.find((x) => x.key === k)!;
  const r = c.getBoundingClientRect();
  const u = r.width / 1000;
  return { x: r.left + (b.x + b.w / 2) * u, y: r.top + (b.y + b.h / 2) * u };
}, key);
const q = (page: Page) => page.evaluate(() => Object.fromEntries(new URLSearchParams(location.hash.split("?")[1])));

// @req ARCH-29 ARCH-24
test("in History the canvas draws the range's union at the playhead: f300 changed at c1, the cycle's pip on f301 and f302 at c2, f400 there until it is deleted and a ghost after; the keys move through the whole level", async ({ S }) => {
  const { page, errors } = await openPage(S, `${RANGE}&at=${sha12("c2")}`);
  await canvasAt(page, "");
  const at2 = await boxes(page);
  assert.equal(Object.values(at2).filter((b) => b.kind === "file").length, FILES, "every file of the union, one box each");
  assert.deepEqual([at2["src/m3/f300.ts"]!.change, at2["src/m3/f300.ts"]!.pip], ["hx-chg", true], "changed in c1 with no test: git's test-first proxy is new there");
  assert.deepEqual([at2["src/m0/f1.ts"]!.change, at2["src/m0/f1.ts"]!.pip], [null, false], "f1 never changes");
  assert.deepEqual([at2["src/m3/f301.ts"]!.change, at2["src/m3/f301.ts"]!.pip], ["hx-chg", true], "the cycle came in c2: its pip");
  assert.equal(at2["src/m4/f400.ts"]!.change, null, "f400 is still there at c2");
  await page.goto(`${S.base}${RANGE}&at=${sha12("c3")}`);
  await canvasAt(page, "");
  assert.equal((await boxes(page))["src/m4/f400.ts"]!.change, "hx-gone", "at B, f400 deleted: a ghost in its place");
  // The keys move through the whole level, the fallback list following the active item.
  await page.focus("#hx-tree");
  await page.keyboard.press("End");
  await page.waitForFunction(() => location.hash.includes("sel="));
  await settle(page);
  let a = await active(page);
  assert.deepEqual([a.pos, a.size, a.inTree, a.held], [FILES + MODULES, String(FILES + MODULES), true, true], "End: the level's last item");
  await page.keyboard.press("Home");
  await page.waitForFunction(() => location.hash.includes("sel=src%2Fm0"));
  await settle(page);
  a = await active(page);
  assert.deepEqual([a.pos, a.held], [1, true]);
  assert.deepEqual(errors, []);
  await page.close();
});

// @req ARCH-29 UX-22
test("a step draws the Map's figure alone (PERF-8's step): → on the playhead at c1 steps to c2 and the canvas draws the cycle's pip on f301, with the Code view's HTML drawn no time and the scene never in the page", async ({ S }) => {
  const { page, errors } = await openPage(S, `${RANGE}&at=${sha12("c1")}`);
  await canvasAt(page, "");
  assert.equal((await boxes(page))["src/m3/f301.ts"]!.pip, false, "c1: no cycle yet");
  assert.equal(await page.evaluate(() => document.querySelector("#sum-code")!.innerHTML.includes("data-scene=")), false, "the scene is the stage's model's, not the page's");
  // Every draw of the Code view goes through the page's presentView: counted from here.
  await page.evaluate(() => {
    const W = new Function("return W")() as { presentView: (...a: unknown[]) => string };
    (window as unknown as { __views: number }).__views = 0;
    const present = W.presentView;
    W.presentView = (...a: unknown[]) => { (window as unknown as { __views: number }).__views++; return present(...a); };
  });
  await page.focus("#tl-at");
  await page.keyboard.press("ArrowRight");
  // The step's frame drawn, then its playhead replaced in the link (at=, 250 ms later), drawn again.
  await page.waitForFunction(() => /"key":"src\/m3\/f301\.ts"[^}]*"pip":true/.test(JSON.stringify((new Function("return W")() as SceneSeam).scSceneOf(document.querySelector("#hx-tree canvas")) ?? "")), null, { timeout: 30_000 });
  await page.waitForFunction((s) => location.hash.includes(`at=${s}`) && document.querySelector("#code-stage")?.getAttribute("data-at") === s, sha12("c2"), { timeout: 30_000 });
  await settle(page);
  assert.equal(await page.evaluate(() => (window as unknown as { __views: number }).__views), 0, "the Code view was not drawn again");
  assert.deepEqual([(await boxes(page))["src/m3/f301.ts"]!.pip, await page.evaluate(() => document.activeElement?.id)], [true, "tl-at"], "the step drawn, keyboard focus kept on the playhead");
  assert.equal(await page.evaluate(() => document.querySelector("#sum-code")!.innerHTML.includes("data-scene=")), false);
  assert.deepEqual(errors, []);
  await page.close();
});

// @req ARCH-29 UX-23 UX-22 ARCH-24
test("in History on the canvas, the range kept throughout: Enter into src/m3 (SVG) and Backspace up to src (the canvas) keep the tree focused with the same active id; with focus on a treeitem a live update leaves the stage unchanged; a click selects the file under it and a second drills into it; a legend filter dims every other file", async ({ S }) => {
  const w = await openPage(S, `${RANGE}&at=${sha12("c2")}&sel=src%2Fm3`);
  const { page, errors } = w;
  await canvasAt(page, "");
  // Across the threshold and back.
  await page.focus("#hx-tree");
  const from = await active(page);
  assert.equal(from.focus, "src/m3");
  await page.keyboard.press("Enter");
  await stageAt(page, "src/m3");
  assert.equal((await stageOf(page)).renderer, "svg", "a module's 100 files are drawn in SVG");
  assert.ok((await active(page)).held);
  await page.keyboard.press("Backspace");
  await canvasAt(page, "src");
  const back = await active(page);
  assert.deepEqual([back.id, back.held], [hxNodeId("src/m3"), true], "the same active id, the tree still focused");
  assert.equal(back.id, from.id);
  assert.deepEqual([(await q(page)).from, (await q(page)).to], ["v1.0.0", "v1.1.0"]);
  // A click selects, a second drills.
  await page.goto(`${S.base}${RANGE}&at=${sha12("c2")}`);
  await canvasAt(page, "");
  await page.locator("#hx-tree canvas").scrollIntoViewIfNeeded();
  const at = await middleOf(page, "src/m3/f301.ts");
  await page.mouse.click(at.x, at.y);
  await page.waitForFunction(() => location.hash.includes("sel=src%2Fm3%2Ff301.ts"));
  await settle(page);
  assert.equal((await active(page)).focus, "src/m3/f301.ts", "the clicked file is the active item");
  assert.deepEqual([(await q(page)).from, (await q(page)).to, (await q(page)).at], ["v1.0.0", "v1.1.0", sha12("c2")]);
  await page.mouse.click(at.x, at.y);
  await page.waitForFunction(() => new URLSearchParams(location.hash.split("?")[1]).get("focus") === "src/m3/f301.ts");
  assert.deepEqual([(await q(page)).from, (await q(page)).to], ["v1.0.0", "v1.1.0"], "drilled, still in the range");
  // The legend's cycles row: only=cycles, every file without a cycle dimmed on the canvas.
  await page.goto(`${S.base}${RANGE}&at=${sha12("c2")}`);
  await canvasAt(page, "");
  await page.click('.hx-map .hx-legend [data-family="cycles"] a');
  await page.waitForFunction(() => location.hash.includes("only=cycles"));
  await page.waitForFunction(() => /"dim":true/.test(JSON.stringify((new Function("return W")() as SceneSeam).scSceneOf(document.querySelector("#hx-tree canvas")) ?? "")));
  await settle(page);
  const only = await boxes(page);
  assert.deepEqual([only["src/m3/f301.ts"]!.dim, only["src/m3/f302.ts"]!.dim, only["src/m3/f300.ts"]!.dim, only["src/m0/f1.ts"]!.dim], [false, false, true, true]);
  // Last, as it pauses the page's clock: a live update, with focus on the tree and an item selected, on the canvas.
  await page.focus("#hx-tree");
  await page.keyboard.press("ArrowDown");
  await page.waitForFunction(() => location.hash.includes("sel="), null, { timeout: 20_000 });
  await settle(page);
  assert.equal((await stageOf(page)).renderer, "canvas");
  await liveUpdateKeepsStage(w, S);
  assert.deepEqual(errors, []);
  await page.close();
});

// @req ARCH-29 ARCH-24
test("axe is clean on History's canvas path in light and dark at every level: the system and src on the canvas, src/m3 and a file in SVG", async ({ S }) => {
  for (const dark of [false, true]) {
    const { page, errors } = await openPage(S, `${RANGE}&at=${sha12("c2")}`, { dark });
    for (const [focus, renderer] of [["", "canvas"], ["src", "canvas"], ["src/m3", "svg"], ["src/m3/f301.ts", null]] as const) {
      if (focus) await page.goto(`${S.base}${RANGE}&at=${sha12("c2")}&focus=${encodeURIComponent(focus)}`);
      if (renderer === "canvas") await canvasAt(page, focus);
      else if (renderer) await stageAt(page, focus);
      else {
        // A file with no functions draws no tree: its level's heading names it.
        await page.waitForFunction((f) => document.querySelector("#sum-code #cv-h")?.textContent?.includes(f.slice(f.lastIndexOf("/") + 1)), focus, { timeout: 20_000 });
        await settle(page);
      }
      if (renderer) assert.equal((await stageOf(page)).renderer, renderer, focus);
      assert.deepEqual(await axe(page), [], `axe ${dark ? "dark" : "light"} at ${focus || "the system"}`);
    }
    assert.deepEqual(errors, []);
    await page.close();
  }
});

// @req ARCH-24 ARCH-29 UX-26
test("2.5D above 3,000 files shows modules: with a file selected its module is the active item, the status region says so once, each module's roof carries its files' change and pip; 3 again gives the file back", async ({ S }) => {
  const { page, errors } = await openPage(S, `${RANGE}&at=${sha12("c2")}&sel=src%2Fm3%2Ff301.ts`);
  await canvasAt(page, "");
  await page.focus("#hx-tree");
  await page.keyboard.press("3");
  await page.waitForFunction(() => document.querySelector("#code-stage")?.getAttribute("data-agg") === "modules", null, { timeout: 30_000 });
  await settle(page);
  const st = await stageOf(page);
  assert.deepEqual([st.renderer, st.sel], ["canvas", "src/m3/f301.ts"], "the selection stays the file in the link");
  assert.deepEqual([(await active(page)).id, (await active(page)).held], [hxNodeId("src/m3"), true], "its module is the active item");
  assert.equal(await page.textContent("#hx-status"), cvAggSaid("src/m3", "src/m3/f301.ts"));
  const city = await boxes(page);
  assert.deepEqual([city["src/m3"]!.change, city["src/m3"]!.pip], ["hx-chg", true], "src/m3: f300 changed, f301's cycle new");
  assert.deepEqual([city["src/m0"]!.change, city["src/m0"]!.pip], [null, false]);
  assert.equal(city["src/m3/f301.ts"], undefined, "no file drawn one by one");
  await page.keyboard.press("3");
  await page.waitForFunction(() => !document.querySelector("#code-stage")?.hasAttribute("data-agg"));
  await canvasAt(page, "");
  assert.deepEqual([(await active(page)).id, (await active(page)).held], [hxNodeId("src/m3/f301.ts"), true], "3 again: the file is active again");
  assert.deepEqual(errors, []);
  await page.close();
});
