/**
 * 2.15's phase-0 WebGL2 spike gate (ARCH-40): scene/gl.js in real WebGL2, in the installed Chrome under
 * SwiftShader (the shared launch options), on a bare page with nothing else. It FAILS, never skips, when
 * there is no Chrome or `getContext('webgl2')` is null: a skip would pass with nothing run. It passes on a
 * stated frame budget (main-thread ms per frame, as PERF-8's Frame time row), readPixels picking at the
 * byte boundaries 255, 256, 65535 and 2^24 − 1, and context loss and restore. If it fails, 3D stays at
 * 2.5D (the canvas tilt) and 2.15's WebGL work is dropped. The Node half is test/scene-gl.test.ts.
 *
 * Run: npx playwright test webgl-spike (it prints the measured numbers).
 */
import assert from "node:assert/strict";
import { test, type Page } from "@playwright/test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { bundle } from "../../build/inline.ts";
import { CHROME, NO_CHROME } from "./launch.ts";

/** scene/gl.js as the page bundle has it: a classic script defining W. */
const SCENE = bundle((f) => readFileSync(join(import.meta.dirname, "..", "..", "web", "src", f), "utf8"), ["scene/gl.js"]);
/**
 * The frame budget: drawing BOXES boxes (PERF-8's `limits` "3D aggregate": above it the 3D city draws
 * modules, not files) takes at most this much main-thread time a frame, at the 95th percentile of FRAMES
 * frames. The wall-clock frame under SwiftShader (the CPU drawing what a GPU would) is printed, not gated.
 */
const FRAME_BUDGET_MS = 4;
const BOXES = 3_000;
const FRAMES = 30;
/** A bigger city, drawn once for the record: the 20,000-file scope cap with no aggregation. */
const BIG = 20_000;
/** The IDs picking must read back exactly: each side of the first and second byte boundaries, and the last ID. */
const PICK_IDS = [255, 256, 65535, 2 ** 24 - 1];

test.beforeAll(() => {
  assert.ok(CHROME, `${NO_CHROME}: the WebGL2 spike gate fails rather than skips without a browser`);
});

/** A 400 × 300 canvas with scene/gl.js loaded (as window.W) and its WebGL2 context (window.gl), or a failure naming why. */
async function open(page: Page) {
  await page.setContent(`<canvas id="c" width="400" height="300"></canvas><script>${SCENE.replace(/<\/script/gi, "<\\/script")}; window.W = W;</script>`);
  const info = await page.evaluate(() => {
    const gl = (document.getElementById("c") as HTMLCanvasElement).getContext("webgl2", { antialias: false });
    if (!gl) return null;
    (window as unknown as { gl: WebGL2RenderingContext }).gl = gl;
    const dbg = gl.getExtension("WEBGL_debug_renderer_info");
    return { version: gl.getParameter(gl.VERSION) as string, renderer: dbg ? (gl.getParameter(dbg.UNMASKED_RENDERER_WEBGL) as string) : "unknown" };
  });
  assert.ok(info, "getContext('webgl2') is null: no WebGL2 here, so the 3D city stays at 2.5D");
  return info;
}

// @req ARCH-40
test("the browser tests have WebGL2, through SwiftShader", async ({ page }) => {
  const info = await open(page);
  console.log(`webgl-spike: ${info.version}; ${info.renderer}`);
  assert.match(info.version, /^WebGL 2\.0/);
  assert.match(info.renderer, /SwiftShader/, "the shared launch options pick Chrome's software GPU");
});

// @req ARCH-40
test(`${BOXES.toLocaleString("en")} boxes draw within the frame budget of main-thread time, and the frame shows them`, async ({ page }) => {
  await open(page);
  const r = await page.evaluate(async ({ n, big, frames }) => {
    const { W, gl } = window as unknown as { W: any; gl: WebGL2RenderingContext };
    const city = (count: number) => {
      const side = Math.ceil(Math.sqrt(count));
      const boxes = Array.from({ length: count }, (_, i) => ({ id: i + 1, at: [(i % side) * 1.2, 0, Math.floor(i / side) * 1.2], size: [1, 1 + (i % 7), 1], rgb: [40 + (i % 200), 90, 160] }));
      return { boxes, view: (yaw: number) => W.glViewMatrix({ center: [side * 0.6, 0, side * 0.6], span: side * 1.3, yaw, pitch: 0.9, aspect: 400 / 300 }) };
    };
    const centre = () => {
      const px = new Uint8Array(4);
      gl.readPixels(200, 150, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px);
      return [...px];
    };
    /** One frame drawn and read back: readPixels waits for the GPU (here SwiftShader) to finish it. */
    const synced = (scene: any, m: Float32Array) => {
      const t0 = performance.now();
      scene.draw(m);
      const px = centre();
      return { ms: performance.now() - t0, px };
    };
    const scene = W.glScene(gl, { clear: [1, 1, 1, 1] });
    const { boxes, view } = city(n);
    const u0 = performance.now();
    scene.setBoxes(boxes);
    const upload = performance.now() - u0;
    const times: number[] = [];
    const stamps: number[] = [];
    for (let f = 0; f < frames; f++) {
      stamps.push(await new Promise<number>((res) => requestAnimationFrame(res)));
      const t0 = performance.now();
      scene.draw(view(0.6 + f * 0.01));
      times.push(performance.now() - t0);
    }
    const one = synced(scene, view(0.6));
    const large = city(big);
    scene.setBoxes(large.boxes);
    const bigOne = synced(scene, large.view(0.6));
    const sorted = [...times].sort((a, b) => a - b);
    const gaps = stamps.slice(1).map((t, i) => t - stamps[i]!).sort((a, b) => a - b);
    return {
      upload, p50: sorted[Math.floor(frames / 2)]!, p95: sorted[Math.ceil(frames * 0.95) - 1]!, max: sorted.at(-1)!,
      interval: gaps[Math.floor(gaps.length / 2)]!, synced: one.ms, centre: one.px, bigSynced: bigOne.ms, bigCentre: bigOne.px,
    };
  }, { n: BOXES, big: BIG, frames: FRAMES });
  console.log(
    `webgl-spike: ${BOXES} boxes: upload ${r.upload.toFixed(1)} ms; draw main-thread p50 ${r.p50.toFixed(2)} ms, p95 ${r.p95.toFixed(2)} ms, max ${r.max.toFixed(2)} ms (budget ${FRAME_BUDGET_MS} ms); ` +
      `frame interval p50 ${r.interval.toFixed(0)} ms; one frame drawn and read back ${r.synced.toFixed(0)} ms. ${BIG} boxes: one frame drawn and read back ${r.bigSynced.toFixed(0)} ms`,
  );
  assert.notDeepEqual(r.centre, [255, 255, 255, 255], "the middle of the frame shows a box, not the clear colour");
  assert.notDeepEqual(r.bigCentre, [255, 255, 255, 255], "and so does the bigger city's");
  assert.ok(r.p95 <= FRAME_BUDGET_MS, `p95 ${r.p95.toFixed(2)} ms is over the ${FRAME_BUDGET_MS} ms budget`);
});

// @req ARCH-40
test("readPixels picking reads back IDs 255, 256, 65535 and 2^24 − 1 (and their neighbours) exactly, looking down and tilted, and the gaps as nothing", async ({ page }) => {
  await open(page);
  const r = await page.evaluate((ids) => {
    const { W, gl } = window as unknown as { W: any; gl: WebGL2RenderingContext };
    // A 2 × 2 grid of unit boxes with gaps between them, each beside a neighbour whose ID differs in the lowest bit.
    const boxes = ids.flatMap((id, i) => {
      const x = (i % 2) * 4, z = Math.floor(i / 2) * 4;
      return [{ id, at: [x, 0, z], size: [1, 1, 1], rgb: [200, 40, 40] }, { id: id ^ 1, at: [x + 2, 0, z], size: [1, 1, 1], rgb: [40, 40, 200] }];
    });
    const scene = W.glScene(gl);
    scene.setBoxes(boxes);
    const views = [{ yaw: 0, pitch: Math.PI / 2 }, { yaw: 0.4, pitch: 0.9 }];
    return views.map((v, i) => {
      const m = W.glViewMatrix({ center: [3.5, 0.5, 2.5], span: 10, ...v, aspect: 400 / 300 });
      scene.draw(m);
      const at = (p: number[]) => W.glProject(m, p, 400, 300);
      return {
        boxes: boxes.map((b) => scene.pick(...at([b.at[0]! + 0.5, 1, b.at[2]! + 0.5]))),
        // Looking down, the gaps between boxes; in either view, the canvas's corner.
        gaps: [...(i === 0 ? [[1.5, 1, 0.5], [3.5, 1, 2.5]].map((p) => scene.pick(...at(p))) : []), scene.pick(2, 2)],
      };
    });
  }, PICK_IDS);
  const want = PICK_IDS.flatMap((id) => [id, id ^ 1]);
  for (const [i, v] of r.entries()) {
    assert.deepEqual(v.boxes, want, `view ${i}: every box's top picks its own ID`);
    assert.deepEqual(v.gaps, i === 0 ? [0, 0, 0] : [0], `view ${i}: between and beyond the boxes is nothing`);
  }
});

// @req ARCH-40
test("after the context is lost the scene stops drawing and picking, and after it is restored it draws and picks again by itself", async ({ page }) => {
  await open(page);
  const r = await page.evaluate(async () => {
    const { W, gl } = window as unknown as { W: any; gl: WebGL2RenderingContext };
    const ext = gl.getExtension("WEBGL_lose_context")!;
    let restoredPixel: number[] = [];
    let restored!: () => void;
    const back = new Promise<void>((res) => { restored = res; });
    const scene = W.glScene(gl, {
      clear: [1, 1, 1, 1],
      onRestore: () => {
        // Read in the same task as the redraw: the canvas keeps no frame after it is shown.
        const px = new Uint8Array(4);
        gl.readPixels(200, 150, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px);
        restoredPixel = [...px];
        restored();
      },
    });
    scene.setBoxes([{ id: 65535, at: [-1, 0, -1], size: [2, 1, 2], rgb: [200, 40, 40] }]);
    const m = W.glViewMatrix({ center: [0, 1, 0], span: 6, yaw: 0, pitch: Math.PI / 2, aspect: 400 / 300 });
    scene.draw(m);
    const before = scene.pick(200, 150);
    const gone = new Promise((res) => gl.canvas.addEventListener("webglcontextlost", res, { once: true }));
    ext.loseContext();
    await gone;
    const whileLost = { lost: scene.lost(), drew: scene.draw(m), pick: scene.pick(200, 150), glLost: gl.isContextLost() };
    // Restore in a later task: this one is still inside the lost event's dispatch, before Chrome has
    // seen its preventDefault, and a restore asked for then is ignored.
    await new Promise((res) => setTimeout(res, 0));
    ext.restoreContext();
    const late = new Promise((_, rej) => setTimeout(() => rej(new Error("the context was not restored within 30 s")), 30_000));
    await Promise.race([back, late]);
    return { before, whileLost, after: { lost: scene.lost(), pick: scene.pick(200, 150), pixel: restoredPixel } };
  });
  assert.equal(r.before, 65535);
  assert.deepEqual(r.whileLost, { lost: true, drew: false, pick: 0, glLost: true });
  assert.equal(r.after.lost, false);
  assert.equal(r.after.pick, 65535, "picking works again on the rebuilt scene");
  assert.deepEqual(r.after.pixel, [200, 40, 40, 255], "the last frame is drawn again on restore: the box's top, in its colour");
});
