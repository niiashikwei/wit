/**
 * The WebGL2 3D city (ARCH-43) in headless Chrome under SwiftShader (the shared launch options), on the canvas
 * seed at the 3D aggregate limit (HX_LIMITS.d3Aggregate files: the most buildings 3D draws one by one). In 3D the
 * Map is drawn in WebGL2 (data-renderer=webgl2). Pixel probes come from the one pure projection the 2.5D canvas
 * also draws by (web/src/scene/project.js): the selected building, drawn over whatever stands in front of it,
 * shows its class's colour at its roof's centre at t = 0, 0.5 and 1 of a turn, where the projection puts it at the
 * yaw the stage says it drew (data-turn). A click picks the building under it by colour ID (IDs 255 and 256, the
 * first byte boundary; 65535 and 2^24 − 1 are the spike's, webgl-spike.spec.ts). A context lost mid-turn picks
 * nothing, then once restored shows the turn's end and picks again. The forced no-WebGL fixture and forced
 * colours give the 2.5D canvas (data-renderer=canvas). axe is clean in light and dark.
 *
 * Run: npm run build && npx playwright test code-3d
 */
import assert from "node:assert/strict";
import { readdirSync, rmSync } from "node:fs";
import { join } from "node:path";
import { HX_LIMITS } from "../../web/src/history/lod.js";
import { CITY_TURN_MS, cityAt } from "../../web/src/scene/project.js";
import { build } from "../sim/build/scenario.ts";
import { canvasSeed } from "../sim/scenarios/canvas.ts";
import { axe, openPage, settle, uiTest, type Opened, type Page } from "./fixtures.ts";
import { type SceneSeam, stageAt, stageOf } from "./stage.ts";

const FILES = HX_LIMITS.d3Aggregate;

/** The seed's own repository and files make way for the canvas seed's, at the 3D aggregate limit. */
function seedCity(root: string) {
  rmSync(join(root, ".git"), { recursive: true, force: true });
  for (const f of readdirSync(root)) if (/^f\d\.ts$/.test(f)) rmSync(join(root, f));
  build(canvasSeed(FILES), root);
}

// The page's clock runs on from NOW until a test pauses it to look inside a turn.
const test = uiTest("wit-code3d", { extra: seedCity }, "running");

type Box = { key: string; kind: string; x: number; y: number; w: number; h: number; z?: number };
type Seen = { boxes: Box[]; w: number; h: number; rect: { left: number; top: number; width: number; height: number } };

/** The stage's scene and canvas, scrolled into view: its boxes in ID order (ID = place + 1), its backing size and where it is on the page. */
const sceneOf = (page: Page): Promise<Seen> => page.evaluate(() => {
  const c = document.querySelector<HTMLCanvasElement>("#hx-tree canvas")!;
  c.scrollIntoView({ block: "center" });
  const r = c.getBoundingClientRect();
  // The scene is held in the stage's model by the id the canvas carries (PERF-8).
  return { boxes: ((new Function("return W")() as SceneSeam).scSceneOf(c) as { boxes: Box[] }).boxes, w: c.width, h: c.height, rect: { left: r.left, top: r.top, width: r.width, height: r.height } };
});

/** Where a building's roof centre is at a yaw, by the shared projection: in backing pixels (px, py) and on the page (x, y). */
function roof(s: Seen, b: Box, yaw: number) {
  const [px, py] = cityAt(yaw, { w: s.w, h: s.h })(b.x + b.w / 2, b.y + b.h / 2, b.z ?? 0) as [number, number];
  return { px, py, x: s.rect.left + (px * s.rect.width) / s.w, y: s.rect.top + (py * s.rect.height) / s.h };
}

/** A pixel of the WebGL2 canvas (backing pixels from the top left) as [r, g, b, a], read from what it last drew. */
const glPixel = (page: Page, x: number, y: number) => page.evaluate(([px, py]) => {
  const c = document.querySelector<HTMLCanvasElement>("#hx-tree canvas")!;
  const gl = c.getContext("webgl2")!;
  const out = new Uint8Array(4);
  gl.readPixels(Math.floor(px!), c.height - 1 - Math.floor(py!), 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, out);
  return [...out];
}, [x, y]);

/** A colour token as the page resolves it in the stage, [r, g, b]. */
const token = (page: Page, name: string) => page.evaluate((t) => {
  const p = document.createElement("i");
  document.querySelector("#hx-tree")!.append(p);
  p.style.color = `var(${t})`;
  const rgb = getComputedStyle(p).color.match(/[\d.]+/g)!.slice(0, 3).map(Number);
  p.remove();
  return rgb;
}, name);

const near = (a: number[], b: number[]) => b.every((v, i) => Math.abs(a[i]! - v) <= 1);
/** The link's sel=. */
const sel = (page: Page) => page.evaluate(() => new URLSearchParams(location.hash.split("?")[1]).get("sel"));

/** The building with ID `id` (a file), from the scene. */
function file(s: Seen, id: number) {
  const b = s.boxes[id - 1]!;
  assert.equal(b.kind, "file", `ID ${id} is a file's building`);
  return b;
}

/** Opens the Map in 3D at yaw 0 and waits for WebGL2 to draw it. */
async function city(S: Parameters<typeof openPage>[0], hash = "#code?d3=0", opts: Parameters<typeof openPage>[2] = {}): Promise<Opened> {
  const w = await openPage(S, hash, opts);
  await stageAt(w.page, "");
  assert.equal((await stageOf(w.page)).renderer, "webgl2", "3D draws in WebGL2 where the browser has it");
  return w;
}

/** Pauses the page's clock a second on, so animation frames run only when the test runs them. */
const pause = async (page: Page) => page.clock.pauseAt((await page.evaluate(() => Date.now())) + 1_000);
/** The yaw the stage says it drew mid-turn (data-turn), or null when no turn is under way. */
const turnOf = (page: Page) => page.evaluate(() => {
  const t = document.querySelector<HTMLElement>("#code-stage")?.dataset.turn;
  return t == null ? null : Number(t);
});
/** Waits, in real time, for `ok` to hold of a read (the page's clock may be paused, so no page-side polling). */
async function until<T>(read: () => Promise<T>, ok: (v: T) => boolean, what: string, ms = 30_000): Promise<T> {
  const end = Date.now() + ms;
  for (;;) {
    const v = await read();
    if (ok(v)) return v;
    if (Date.now() > end) throw new Error(`${what}: still ${JSON.stringify(v)} after ${ms} ms`);
    await new Promise((r) => setTimeout(r, 100));
  }
}

// @req ARCH-43
test("in 3D the Map is drawn in WebGL2 (data-renderer=webgl2): through a turn the selected building shows its class's colour at its roof's centre where the shared projection puts it, at t = 0, 0.5 and 1, and the corner is the clear ground", async ({ S }) => {
  const { page, errors } = await city(S, "#code?d3=0", { motion: true });
  const s0 = await sceneOf(page);
  const b = file(s0, 255);
  await page.evaluate((h) => { location.hash = h; }, `#code?d3=0&sel=${encodeURIComponent(b.key)}`);
  await page.waitForFunction((k) => document.querySelector<HTMLElement>("#code-stage")?.dataset.sel === k, b.key);
  await settle(page);
  const s = await sceneOf(page);
  const want = await token(page, "--cv-heat-0");
  await pause(page);
  assert.deepEqual(await glPixel(page, 1, 1), [0, 0, 0, 0], "the corner: nothing drawn");
  await page.focus("#hx-tree");
  await page.keyboard.press("e");
  await page.waitForFunction(() => /[?&]d3=90\b/.test(location.hash));
  // t = 0: the turn has begun and draws its start.
  assert.equal(await turnOf(page), 0, "t = 0: the stage drew yaw 0");
  let at = roof(s, b, 0);
  assert.ok(near(await glPixel(page, at.px, at.py), want), "t = 0: the roof's colour where the projection puts it");
  // t = 0.5: halfway through the turn, within a frame.
  await page.clock.runFor(CITY_TURN_MS / 2);
  const mid = await turnOf(page);
  assert.ok(mid != null && Math.abs(mid - 45) <= (90 * 17) / CITY_TURN_MS, `t = 0.5: drew yaw ${mid}, about 45°`);
  at = roof(s, b, mid!);
  assert.ok(near(await glPixel(page, at.px, at.py), want), `t = 0.5: the roof's colour at yaw ${mid}`);
  // t = 1: the turn's end, at the link's yaw.
  await page.clock.runFor(CITY_TURN_MS);
  assert.equal(await turnOf(page), null, "t = 1: the turn is over");
  at = roof(s, b, 90);
  assert.ok(near(await glPixel(page, at.px, at.py), want), "t = 1: the roof's colour at yaw 90");
  assert.equal((await stageOf(page)).renderer, "webgl2");
  assert.deepEqual(errors, []);
  await page.close();
});

// @req ARCH-43
test("a click picks the building under the pointer by its colour ID: IDs 255 and 256, either side of the first byte boundary, select their files", async ({ S }) => {
  const { page, errors } = await city(S);
  const s = await sceneOf(page);
  for (const id of [255, 256]) {
    const b = file(s, id);
    const at = roof(s, b, 0);
    await page.mouse.click(at.x, at.y);
    await page.waitForFunction((k) => document.querySelector<HTMLElement>("#code-stage")?.dataset.sel === k, b.key);
    assert.equal(await sel(page), b.key, `ID ${id}: its file is selected`);
    assert.equal((await stageOf(page)).renderer, "webgl2");
  }
  assert.deepEqual(errors, []);
  await page.close();
});

// @req ARCH-43
test("a WebGL2 context lost mid-turn picks nothing while lost; restored, it shows the turn's end and picks again", async ({ S }) => {
  const { page, errors } = await city(S, "#code?d3=0", { motion: true });
  const s0 = await sceneOf(page);
  const [a, b] = [file(s0, 255), file(s0, 256)];
  await page.evaluate((h) => { location.hash = h; }, `#code?d3=0&sel=${encodeURIComponent(a.key)}`);
  await page.waitForFunction((k) => document.querySelector<HTMLElement>("#code-stage")?.dataset.sel === k, a.key);
  await settle(page);
  const s = await sceneOf(page);
  const want = await token(page, "--cv-heat-0");
  await pause(page);
  await page.focus("#hx-tree");
  await page.keyboard.press("e");
  await page.waitForFunction(() => /[?&]d3=90\b/.test(location.hash));
  await page.clock.runFor(CITY_TURN_MS / 2);
  assert.ok((await turnOf(page)) != null, "mid-turn");
  await page.evaluate(() => {
    const gl = document.querySelector<HTMLCanvasElement>("#hx-tree canvas")!.getContext("webgl2")!;
    (window as unknown as { lose: WEBGL_lose_context }).lose = gl.getExtension("WEBGL_lose_context")!;
    (window as unknown as { lose: WEBGL_lose_context }).lose.loseContext();
  });
  await until(() => page.evaluate(() => document.querySelector<HTMLCanvasElement>("#hx-tree canvas")!.getContext("webgl2")!.isContextLost()), (v) => v, "the context is lost");
  // The turn runs out while lost; a click on another building picks nothing.
  await page.clock.runFor(CITY_TURN_MS);
  const other = roof(s, b, 90);
  await page.mouse.click(other.x, other.y);
  assert.equal(await sel(page), a.key, "lost: the click picked nothing");
  // Restore in a later task than the loss (Chrome ignores one asked for inside the loss's dispatch).
  await page.evaluate(() => (window as unknown as { lose: WEBGL_lose_context }).lose.restoreContext());
  const at = roof(s, a, 90);
  await until(() => glPixel(page, at.px, at.py), (px) => near(px, want), "restored: the turn's end is drawn");
  await page.mouse.click(other.x, other.y);
  await until(() => sel(page), (k) => k === b.key, "restored: the click picks again");
  assert.equal((await stageOf(page)).renderer, "webgl2");
  assert.deepEqual(errors, []);
  await page.close();
});

// @req ARCH-43
test("when the city's canvas leaves the page (back to 2D) the shell gives its WebGL2 context back (the browser keeps only a few)", async ({ S }) => {
  const { page, errors } = await city(S);
  await page.evaluate(() => { (window as any).__gl = document.querySelector<HTMLCanvasElement>("#hx-webgl2")!.getContext("webgl2"); });
  assert.equal(await page.evaluate(() => (window as any).__gl.isContextLost()), false, "the city's context, live");
  await page.evaluate(() => { location.hash = "#code"; });
  await until(() => stageOf(page).then((st) => st.renderer), (r) => r !== "webgl2", "2D");
  await until(() => page.evaluate(() => (window as any).__gl.isContextLost() as boolean), (lost) => lost, "the context given back");
  assert.deepEqual(errors, []);
  await page.close();
});

// @req ARCH-43
test("with no WebGL2 (the forced no-WebGL fixture) 3D falls back to the 2.5D canvas (data-renderer=canvas), drawn, and a click there selects the building the shared projection puts under it", async ({ S }) => {
  const { page, errors } = await openPage(S, "#code?d3=0", { webgl: false });
  await stageAt(page, "");
  assert.equal((await stageOf(page)).renderer, "canvas");
  const drawn = await page.evaluate(() => {
    const c = document.querySelector<HTMLCanvasElement>("#hx-tree canvas")!;
    return c.getContext("2d")!.getImageData(0, 0, c.width, c.height).data.some((v, i) => i % 4 === 3 && v > 0);
  });
  assert.ok(drawn, "the 2.5D canvas is drawn");
  const s = await sceneOf(page);
  const b = file(s, 255);
  const at = roof(s, b, 0);
  await page.mouse.click(at.x, at.y);
  await page.waitForFunction((k) => document.querySelector<HTMLElement>("#code-stage")?.dataset.sel === k, b.key);
  assert.deepEqual(errors, []);
  await page.close();
});

// @req ARCH-43
test("under forced colours 3D is the 2.5D canvas in the system's colours (data-renderer=canvas), and WebGL2 again when they end; axe clean", async ({ S }) => {
  const { page, errors } = await city(S);
  await page.emulateMedia({ forcedColors: "active" });
  await until(() => stageOf(page).then((st) => st.renderer), (r) => r === "canvas", "forced colours: the 2.5D canvas");
  await settle(page);
  assert.deepEqual(await axe(page, [], "#sum-code .hx-map"), []);
  await page.emulateMedia({ forcedColors: "none" });
  await until(() => stageOf(page).then((st) => st.renderer), (r) => r === "webgl2", "forced colours off: WebGL2 again");
  await settle(page);
  const s = await sceneOf(page);
  const b = file(s, 255);
  const at = roof(s, b, 0);
  await until(() => glPixel(page, at.px, at.py).then((px) => px[3]), (alpha) => alpha === 255, "WebGL2 draws the city again");
  assert.deepEqual(errors, []);
  await page.close();
});

// @req ARCH-43
test("the WebGL2 city reads the design's tokens and redraws in a new theme's; axe is clean in light and dark", async ({ S }) => {
  for (const dark of [false, true]) {
    const { page, errors } = await city(S, "#code?d3=0", { dark });
    const s = await sceneOf(page);
    const b = file(s, 255);
    await page.evaluate((h) => { location.hash = h; }, `#code?d3=0&sel=${encodeURIComponent(b.key)}`);
    await page.waitForFunction((k) => document.querySelector<HTMLElement>("#code-stage")?.dataset.sel === k, b.key);
    await settle(page);
    const at = roof(await sceneOf(page), b, 0);
    assert.ok(near(await glPixel(page, at.px, at.py), await token(page, "--cv-heat-0")), "the roof is the theme's --cv-heat-0");
    assert.deepEqual(await axe(page), [], `3D ${dark ? "dark" : "light"}`);
    await page.evaluate((d) => { document.documentElement.dataset.theme = d ? "light" : "dark"; }, dark);
    const want = await token(page, "--cv-heat-0");
    await until(() => glPixel(page, at.px, at.py), (px) => near(px, want), "redrawn in the other theme's --cv-heat-0");
    assert.equal((await stageOf(page)).renderer, "webgl2");
    assert.deepEqual(errors, []);
    await page.close();
  }
});
