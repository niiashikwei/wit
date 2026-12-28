/**
 * The Map's canvas path (ARCH-24, UX-22, UX-23) in headless Chrome, on the canvas seed (test/sim/scenarios/canvas.ts):
 * HEAD has SVG_MAX_NODES + 1 code files, one more than SVG draws, so the system level is drawn on a canvas. Its tree
 * is a fallback list of at most 200 items with the SVG's ids; the keys move through the whole level; a click selects
 * the file under it; Enter into a module (drawn in SVG) then Backspace up to its folder (on the canvas again) keeps the tree focused
 * with the same active id; ⌘ or Ctrl and the wheel zoom about the point under the pointer; a theme or design change
 * redraws it in the new tokens; under forced colours it draws in the system's colours with a Highlight ring; a live update leaves the
 * stage in place; axe is clean in light and dark. (A legend filter's dimming on the canvas is the renderer's unit test.)
 *
 * Run: npm run build && npx playwright test code-canvas
 */
import assert from "node:assert/strict";
import { readdirSync, rmSync } from "node:fs";
import { join } from "node:path";
import { hxNodeId } from "../../web/src/history/gestures.js";
import { SVG_MAX_NODES } from "../../web/src/history/lod.js";
import { build } from "../sim/build/scenario.ts";
import { canvasSeed } from "../sim/scenarios/canvas.ts";
import { axe, openPage, settle, uiTest, type Page } from "./fixtures.ts";
import { liveUpdateKeepsStage, stageAt, stageOf, type SceneSeam } from "./stage.ts";

const FILES = SVG_MAX_NODES + 1;
const MODULES = Math.ceil(FILES / 100);

/** The seed's own repository and files make way for the canvas seed's. */
function seedCanvas(root: string) {
  rmSync(join(root, ".git"), { recursive: true, force: true });
  for (const f of readdirSync(root)) if (/^f\d\.ts$/.test(f)) rmSync(join(root, f));
  build(canvasSeed(FILES), root);
}

const test = uiTest("wit-codecanvas", { extra: seedCanvas }, "running");

/** The tree's items on the page and its active one: id, focus, position and the level's size. */
function items(page: Page) {
  return page.evaluate(() => {
    const t = document.querySelector<HTMLElement>("#hx-tree")!;
    const all = [...t.querySelectorAll<HTMLElement>('[role="treeitem"]')];
    const active = document.getElementById(t.getAttribute("aria-activedescendant") ?? "");
    return {
      n: all.length,
      ids: all.map((e) => [e.id, e.dataset.focus!] as const),
      size: [...new Set(all.map((e) => e.getAttribute("aria-setsize")))],
      ok: all.every((e) => e.tabIndex === -1 && e.getAttribute("aria-level") === "1" && !!e.getAttribute("aria-label")),
      active: active ? { id: active.id, focus: active.dataset.focus, pos: Number(active.getAttribute("aria-posinset")), inTree: t.contains(active) } : null,
      held: document.activeElement === t,
    };
  });
}

/** The middle of a file's box on the canvas, in the page's pixels (at Fit a layout unit is the canvas's width / 1000), and its path. */
const fileMiddle = (page: Page) => page.evaluate(() => {
  const c = document.querySelector<HTMLCanvasElement>("#hx-tree canvas")!;
  const files = ((new Function("return W")() as SceneSeam).scSceneOf(c) as { boxes: { key: string; kind: string; x: number; y: number; w: number; h: number }[] }).boxes.filter((b) => b.kind === "file");
  const f = files[Math.floor(files.length * 0.37)]!;
  const r = c.getBoundingClientRect();
  const k = r.width / 1000;
  return { key: f.key, x: r.left + (f.x + f.w / 2) * k, y: r.top + (f.y + f.h / 2) * k };
});

/** Whether the canvas has drawn something: a pixel that isn't blank. */
const drawn = (page: Page) => page.evaluate(() => {
  const c = document.querySelector<HTMLCanvasElement>("#hx-tree canvas")!;
  const d = c.getContext("2d")!.getImageData(0, 0, c.width, c.height).data;
  for (let i = 3; i < d.length; i += 4 * 97) if (d[i]) return true;
  return false;
});

// @req ARCH-24 ARCH-11
test("above SVG_MAX_NODES files the system level is drawn on a canvas (data-renderer=canvas) that reads the design's tokens; the tree's items are a fallback list of at most 200 with the SVG's ids and the level's size; axe clean in light and dark", async ({ S }) => {
  for (const dark of [false, true]) {
    const { page, errors } = await openPage(S, "#code", { dark });
    await stageAt(page, "");
    const st = await stageOf(page);
    assert.equal(st.renderer, "canvas");
    assert.ok(await drawn(page), "the canvas is drawn");
    const t = await items(page);
    assert.ok(t.n > 0 && t.n <= 200, `at most 200 items: ${t.n}`);
    assert.ok(t.ok);
    assert.deepEqual(t.size, [String(FILES + MODULES)], "each item says the whole level's size");
    for (const [id, focus] of t.ids) assert.equal(id, hxNodeId(focus), `${focus}: the SVG's id`);
    assert.ok(t.active?.inTree, "the active item is in the list");
    assert.deepEqual(await axe(page), [], `axe ${dark ? "dark" : "light"}`);
    assert.deepEqual(errors, []);
    await page.close();
  }
});

// @req UX-23 ARCH-24
test("on the canvas the keys move through the whole level, the list following the active item; a click selects the file under it and a second drills; Enter into a module drawn in SVG, then Backspace, keeps the tree focused with the same active id", async ({ S }) => {
  const { page, errors } = await openPage(S, "#code");
  await stageAt(page, "");
  await page.focus("#hx-tree");
  await page.keyboard.press("End");
  await page.waitForFunction(() => location.hash.includes("sel="));
  await settle(page);
  let t = await items(page);
  assert.equal(t.active?.pos, FILES + MODULES, "End: the level's last item");
  assert.ok(t.active?.inTree && t.held);
  await page.keyboard.press("Home");
  await page.waitForFunction(() => !location.hash.includes("sel=") || location.hash.includes("sel=src%2Fm0"));
  await settle(page);
  t = await items(page);
  assert.equal(t.active?.pos, 1);
  // A click on the canvas selects what is under it (the middle of a file's box, from its scene); a second click there drills.
  const at = await fileMiddle(page);
  await page.mouse.click(at.x, at.y);
  await page.waitForFunction(() => /sel=src%2Fm\d+%2Ff\d+\.ts/.test(location.hash));
  await settle(page);
  const picked = (await stageOf(page)).sel!;
  assert.equal(picked, at.key, "the file under the pointer");
  assert.equal((await items(page)).active?.focus, picked, "the clicked file is the active item");
  await page.mouse.click(at.x, at.y);
  await page.waitForFunction((p) => new URLSearchParams(location.hash.split("?")[1]).get("focus") === p, picked);
  await page.goBack();
  await stageAt(page, "");
  // Across the threshold: a module on the canvas, Enter to its level in SVG, Backspace back to the canvas.
  await page.goto(`${S.base}#code?sel=src%2Fm3`);
  await stageAt(page, "");
  await page.focus("#hx-tree");
  const from = await items(page);
  assert.equal(from.active?.focus, "src/m3");
  await page.keyboard.press("Enter");
  await stageAt(page, "src/m3");
  assert.equal((await stageOf(page)).renderer, "svg", "a module's 100 files are drawn in SVG");
  assert.ok((await items(page)).held);
  // Up from src/m3 is its folder, src: the same files in the same modules, on the canvas again.
  await page.keyboard.press("Backspace");
  await stageAt(page, "src");
  t = await items(page);
  assert.equal((await stageOf(page)).renderer, "canvas");
  assert.deepEqual([t.active?.id, t.held], [from.active!.id, true], "the same active id, the tree still focused");
  assert.deepEqual(errors, []);
  await page.close();
});

// @req UX-22 ARCH-24
test("on the canvas, with focus on a treeitem, a live update leaves activeElement, aria-activedescendant, data-sel and the camera unchanged", async ({ S }) => {
  const w = await openPage(S, "#code?zoom=2_500_300");
  await stageAt(w.page, "");
  await w.page.focus("#hx-tree");
  await w.page.keyboard.press("ArrowDown");
  await w.page.waitForFunction(() => location.hash.includes("sel="));
  await settle(w.page);
  assert.deepEqual([(await stageOf(w.page)).renderer, (await stageOf(w.page)).camera], ["canvas", "2_500_300"]);
  await liveUpdateKeepsStage(w, S);
  assert.deepEqual(w.errors, []);
  await w.page.close();
});

/** A canvas pixel (backing pixels) as [r, g, b, a]. */
const pixel = (page: Page, x: number, y: number) => page.evaluate(([px, py]) => [...document.querySelector<HTMLCanvasElement>("#hx-tree canvas")!.getContext("2d")!.getImageData(px!, py!, 1, 1).data], [x, y]);
/** The middle of a scene box in backing pixels, at Fit (a layout unit is two backing pixels). */
const boxPixel = (page: Page, key: string) => page.evaluate((k) => {
  const c = document.querySelector<HTMLCanvasElement>("#hx-tree canvas")!;
  const b = ((new Function("return W")() as SceneSeam).scSceneOf(c) as { boxes: { key: string; x: number; y: number; w: number; h: number }[] }).boxes.find((x) => x.key === k)!;
  const k2 = c.width / 1000;
  return { mid: [Math.round((b.x + b.w / 2) * k2), Math.round((b.y + b.h / 2) * k2)], ring: [Math.round((b.x + 2.5) * k2), Math.round((b.y + b.h / 2) * k2)] };
}, key);

// @req ARCH-24 UX-25
test("on the canvas ⌘ or Ctrl and the wheel zoom about the point under the pointer: the file there stays under it", async ({ S }) => {
  const { page, errors } = await openPage(S, "#code");
  await stageAt(page, "");
  await page.locator("#hx-tree canvas").scrollIntoViewIfNeeded();
  const at = await fileMiddle(page);
  await page.mouse.move(at.x, at.y);
  await page.keyboard.down("Control");
  await page.mouse.wheel(0, -200);
  await page.keyboard.up("Control");
  await page.waitForFunction(() => location.hash.includes("zoom="));
  await settle(page);
  // Where the file's middle is now, through the camera the link holds.
  const now = await page.evaluate((key) => {
    const c = document.querySelector<HTMLCanvasElement>("#hx-tree canvas")!;
    const b = ((new Function("return W")() as SceneSeam).scSceneOf(c) as { boxes: { key: string; x: number; y: number; w: number; h: number }[] }).boxes.find((x) => x.key === key)!;
    const [scale, cx, cy] = new URLSearchParams(location.hash.split("?")[1]).get("zoom")!.split("_").map(Number);
    const w = 1000 / scale!, h = 600 / scale!;
    const r = c.getBoundingClientRect();
    return { scale: scale!, x: r.left + ((b.x + b.w / 2 - (cx! - w / 2)) / w) * r.width, y: r.top + ((b.y + b.h / 2 - (cy! - h / 2)) / h) * r.height };
  }, at.key);
  assert.ok(now.scale > 1, `zoomed: ${now.scale}`);
  assert.ok(Math.abs(now.x - at.x) < 4 && Math.abs(now.y - at.y) < 4, `the point kept: (${at.x}, ${at.y}) → (${now.x}, ${now.y})`);
  assert.deepEqual(errors, []);
  await page.close();
});

// @req ARCH-24
test("a theme change redraws the canvas in the new theme's tokens", async ({ S }) => {
  const { page, errors } = await openPage(S, "#code");
  await stageAt(page, "");
  const { mid } = await boxPixel(page, "src/m3/f300.ts");
  const before = await pixel(page, mid[0]!, mid[1]!);
  const dark = await page.evaluate(() => matchMedia("(prefers-color-scheme: dark)").matches);
  await page.evaluate((d) => { document.documentElement.dataset.theme = d ? "light" : "dark"; }, dark);
  await page.waitForFunction(([x, y, was]) => {
    const d = document.querySelector<HTMLCanvasElement>("#hx-tree canvas")!.getContext("2d")!.getImageData(x as number, y as number, 1, 1).data;
    return [...d].join() !== (was as number[]).join();
  }, [mid[0], mid[1], before]);
  assert.deepEqual(errors, []);
  await page.close();
});

// @req ARCH-24
test("a canvas whose context the browser lost is drawn again when the browser restores it (Chrome drops a canvas's context under GPU pressure and gives it back blank)", async ({ S }) => {
  const { page, errors } = await openPage(S, "#code");
  await stageAt(page, "");
  await page.waitForFunction(() => {
    const c = document.querySelector<HTMLCanvasElement>("#hx-tree canvas")!;
    return c.getContext("2d")!.getImageData(0, 0, c.width, c.height).data.some((v, i) => i % 4 === 3 && v > 0);
  });
  // A restored context is blank: clear it, then say it was restored.
  await page.evaluate(() => {
    const c = document.querySelector<HTMLCanvasElement>("#hx-tree canvas")!;
    const ctx = c.getContext("2d")!;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, c.width, c.height);
    c.dispatchEvent(new Event("contextrestored"));
  });
  await page.waitForFunction(() => {
    const c = document.querySelector<HTMLCanvasElement>("#hx-tree canvas")!;
    return c.getContext("2d")!.getImageData(0, 0, c.width, c.height).data.some((v, i) => i % 4 === 3 && v > 0);
  }, undefined, { timeout: 5_000 });
  assert.deepEqual(errors, []);
  await page.close();
});

// @req ARCH-24
test("a design change redraws the canvas in the new design's tokens: a file's cell takes Samsara's --cv-heat-0", async ({ S }) => {
  const { page, errors } = await openPage(S, "#code", { paradigm: "classic" });
  await stageAt(page, "");
  /** A token as the canvas resolves it, in rgb. */
  const token = (t: string) => page.evaluate((name) => {
    const p = document.createElement("i");
    document.querySelector("#hx-tree")!.append(p);
    p.style.color = `var(${name})`;
    const rgb = getComputedStyle(p).color.match(/[\d.]+/g)!.slice(0, 3).map(Number);
    p.remove();
    return rgb;
  }, t);
  const { mid } = await boxPixel(page, "src/m3/f300.ts");
  const was = await token("--cv-heat-0");
  assert.deepEqual((await pixel(page, mid[0]!, mid[1]!)).slice(0, 3), was, "Classic: the cell is Classic's --cv-heat-0");
  await page.click('#paradigm-pick [data-paradigm="samsara"]');
  await page.waitForFunction(() => document.documentElement.dataset.paradigm === "samsara");
  await stageAt(page, "");
  const want = await token("--cv-heat-0");
  assert.notDeepEqual(want, was, "the designs' tokens differ");
  await page.waitForFunction(([x, y, w]) => {
    const d = document.querySelector<HTMLCanvasElement>("#hx-tree canvas")!.getContext("2d")!.getImageData(x as number, y as number, 1, 1).data;
    return [0, 1, 2].every((i) => Math.abs(d[i]! - (w as number[])[i]!) <= 1);
  }, [mid[0], mid[1], want]);
  assert.deepEqual(errors, []);
  await page.close();
});

// @req ARCH-24 ARCH-22
test("under forced colours the canvas draws in the system's colours: a file's cell is Canvas, as its legend swatch's pattern is, and the selection a Highlight ring; axe stays clean", async ({ S }) => {
  // The two squarest files, so the ring and the middle are apart whatever size SVG_MAX_NODES gives the seed.
  const first = await openPage(S, "#code");
  await stageAt(first.page, "");
  const [big, other] = await first.page.evaluate(() => ((new Function("return W")() as SceneSeam).scSceneOf(document.querySelector("#hx-tree canvas")) as { boxes: { key: string; kind: string; w: number; h: number }[] }).boxes.filter((b) => b.kind === "file").sort((a, b) => Math.min(b.w, b.h) - Math.min(a.w, a.h)).map((b) => b.key));
  await first.page.close();
  const { page, errors } = await openPage(S, `#code?sel=${encodeURIComponent(big!)}`);
  await stageAt(page, "");
  await page.emulateMedia({ forcedColors: "active" });
  const sys = await page.evaluate(() => {
    const p = document.createElement("i");
    p.style.forcedColorAdjust = "none";
    document.body.append(p);
    const read = (c: string) => { p.style.color = c; return getComputedStyle(p).color.match(/[\d.]+/g)!.map(Number); };
    const out = { canvas: read("Canvas"), highlight: read("Highlight") };
    p.remove();
    // A system colour may be translucent (Chrome's Highlight is): the ring is it over the cell's Canvas.
    const a = out.highlight[3] ?? 1;
    return { canvas: out.canvas, highlight: [0, 1, 2].map((i) => Math.round(a * out.highlight[i]! + (1 - a) * out.canvas[i]!)) };
  });
  const at = await boxPixel(page, big!);
  const near = (a: number[], b: number[]) => a.slice(0, 3).every((v, i) => Math.abs(v - b[i]!) <= 2);
  await page.waitForFunction(([x, y, want]) => {
    const d = document.querySelector<HTMLCanvasElement>("#hx-tree canvas")!.getContext("2d")!.getImageData(x as number, y as number, 1, 1).data;
    return [0, 1, 2].every((i) => Math.abs(d[i]! - (want as number[])[i]!) <= 2);
  }, [at.ring[0], at.ring[1], sys.highlight]);
  assert.ok(near(await pixel(page, at.ring[0]!, at.ring[1]!), sys.highlight), "the ring: Highlight");
  const plain = await boxPixel(page, other!);
  assert.ok(near(await pixel(page, plain.mid[0]!, plain.mid[1]!), sys.canvas), "a cell with no flags: Canvas");
  const swatch = await page.evaluate(() => getComputedStyle(document.querySelector("#sum-code .hx-legend .hx-ramp .hx-s0")!).fill);
  assert.match(swatch, /url\(/, "the swatch is its pattern, whose ground is Canvas");
  assert.deepEqual(await axe(page, [], "#sum-code .hx-map"), []);
  assert.deepEqual(errors, []);
  await page.close();
});
