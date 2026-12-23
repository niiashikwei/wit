// The Map's gestures (UX-23, UX-25, ARCH-23): history/gestures.js is a pure reducer from the page's events (a
// click, a key, a wheel, a pinch, a pan, the zoom control) to what the Map does (select, drill, go up, move the
// camera, or leave the event to the browser), with the camera's clamp, its link form and its touch rule; and the
// tree's stable item ids. Recorded sequences are replayed through it.
import assert from "node:assert/strict";
import { test } from "node:test";
import { HX_BOX } from "../web/src/history/layout.js";
import { HX_FIT, HX_KEY_TABLE, HX_ZOOM, hxCameraOf, hxGesture, hxItems, hxKeyHint, hxNodeId, hxTouchAction, hxViewBox, hxZoomParam } from "../web/src/history/gestures.js";

/** A level of five items in Hilbert order, the third filtered out. */
const ITEMS = ["a", "b", "c", "d", "e"].map((k) => ({ focus: `src/${k}.ts`, skip: k === "c" }));
const ctx = { items: ITEMS };
type Camera = { scale: number; x: number; y: number };
/** A state at the level src (whose parent is the system): the active and selected item, the camera and 2.5D's yaw. */
const st = (active: string | null = null, camera: Camera = HX_FIT, more: Record<string, unknown> = {}) => ({ active, sel: active, focus: "src", parent: "", camera, d3: null, ...more });
/** Replays events from a state: the acts in order and the state at the end. */
function replay(start: ReturnType<typeof st>, events: object[]) {
  let s = start;
  const acts: (object | null)[] = [];
  for (const e of events) {
    const r = hxGesture(s, e, ctx);
    acts.push(r.act);
    s = r.st;
  }
  return { acts, st: s };
}

// @req UX-25
test("a click on a node that isn't active selects it; on the active node it drills; ⌘, Ctrl, Shift or a middle click are left to the browser (a new tab); a double tap is nothing of its own", () => {
  const r = replay(st(), [{ type: "click", item: "src/b.ts" }, { type: "click", item: "src/b.ts" }]);
  assert.deepEqual(r.acts, [{ select: "src/b.ts" }, { drill: { focus: "src/b.ts", sel: null } }]);
  assert.equal(r.st.active, "src/b.ts");
  // With nothing selected the first item is active, but a click on it selects it first (UX-25).
  const first = { ...st("src/a.ts"), sel: null };
  assert.deepEqual(replay(first, [{ type: "click", item: "src/a.ts" }, { type: "click", item: "src/a.ts" }]).acts, [{ select: "src/a.ts" }, { drill: { focus: "src/a.ts", sel: null } }]);
  // A click on the selected item that is the level's own focus (L3's function) drills nowhere.
  assert.equal(hxGesture(st("src/b.ts", HX_FIT, { focus: "src/b.ts" }), { type: "click", item: "src/b.ts" }, ctx).act, null);
  for (const mod of [{ meta: true }, { ctrl: true }, { shift: true }, { button: 1 }]) {
    const n = hxGesture(st("src/a.ts"), { type: "click", item: "src/b.ts", ...mod }, ctx);
    assert.deepEqual(n, { st: st("src/a.ts"), act: { native: true } }, JSON.stringify(mod));
  }
  // Two taps are two clicks: select, then drill, nothing else.
  assert.deepEqual(replay(st(), [{ type: "click", item: "src/d.ts" }, { type: "click", item: "src/d.ts" }]).acts, [{ select: "src/d.ts" }, { drill: { focus: "src/d.ts", sel: null } }]);
  assert.deepEqual(hxGesture(st(), { type: "click", item: null }, ctx).act, null, "a click off the nodes");
  assert.deepEqual(hxGesture(st(), { type: "hover", item: "src/a.ts" }, ctx), { st: st(), act: null }, "an event it doesn't know is the browser's");
});

// @req UX-23
test("the tree's keys: Down, Up, Home and End move in Hilbert order and skip what a filter leaves out; Right or Enter drill, Left or Backspace go up; with no active item the first is; no type-ahead, and a key with ⌘, Ctrl or Alt is the browser's", () => {
  const keys = (start: string | null, ...ks: string[]) => replay(st(start), ks.map((key) => ({ type: "key", key }))).acts;
  assert.deepEqual(keys("src/a.ts", "ArrowDown", "ArrowDown", "ArrowDown", "ArrowDown"), [{ select: "src/b.ts" }, { select: "src/d.ts" }, { select: "src/e.ts" }, null], "c is skipped; the end stays put");
  assert.deepEqual(keys("src/e.ts", "ArrowUp", "ArrowUp", "ArrowUp", "ArrowUp"), [{ select: "src/d.ts" }, { select: "src/b.ts" }, { select: "src/a.ts" }, null]);
  assert.deepEqual(keys("src/b.ts", "End", "Home", "Home"), [{ select: "src/e.ts" }, { select: "src/a.ts" }, null]);
  assert.deepEqual(keys(null, "ArrowDown"), [{ select: "src/a.ts" }], "none active: the first is, and Down moves from before it");
  assert.deepEqual(keys(null, "Enter"), [{ drill: { focus: "src/a.ts", sel: null } }], "none active: Enter drills the first");
  assert.deepEqual(keys("src/d.ts", "ArrowRight", "Enter", "ArrowLeft", "Backspace"), [{ drill: { focus: "src/d.ts", sel: null } }, { drill: { focus: "src/d.ts", sel: null } }, { up: { focus: null, sel: "src" } }, { up: { focus: null, sel: "src" } }], "up from src is the system, with src active");
  // Up from a folder deeper down is its parent; at the system there is no up; Enter on the level's own focus (L3) is nothing.
  assert.deepEqual(hxGesture(st("src/a.ts", HX_FIT, { focus: "src/api", parent: "src" }), { type: "key", key: "Backspace" }, ctx).act, { up: { focus: "src", sel: "src/api" } });
  assert.equal(hxGesture(st("src/a.ts", HX_FIT, { focus: null, parent: null }), { type: "key", key: "Backspace" }, ctx).act, null, "Backspace at L0");
  assert.equal(hxGesture(st("src/a.ts", HX_FIT, { focus: "src/a.ts" }), { type: "key", key: "Enter" }, ctx).act, null, "Enter on L3's focused symbol");
  // An item whose link differs from its key (a second function of the same name) drills to its link with itself selected.
  const twin = { items: [{ focus: "f.ts#A.v", skip: false }, { focus: "f.ts#A.v@2", link: "f.ts#A.v", skip: false }] };
  assert.deepEqual(hxGesture(st("f.ts#A.v@2", HX_FIT, { focus: "f.ts" }), { type: "key", key: "Enter" }, twin).act, { drill: { focus: "f.ts#A.v", sel: "f.ts#A.v@2" } });
  assert.equal(hxGesture(st("f.ts#A.v@2", HX_FIT, { focus: "f.ts#A.v" }), { type: "key", key: "Enter" }, twin).act, null, "at its own L3, nothing");
  assert.deepEqual(keys("src/a.ts", "x", "Tab", " "), [null, null, null], "no type-ahead; Tab leaves the tree");
  for (const mod of ["meta", "ctrl", "alt"]) assert.equal(hxGesture(st("src/a.ts"), { type: "key", key: "ArrowDown", [mod]: true }, ctx).act, null, mod);
  // An active item no longer drawn (a filter, a new level): moves start from the first.
  assert.deepEqual(keys("src/c.ts", "ArrowDown"), [{ select: "src/a.ts" }]);
  assert.deepEqual(hxGesture(st(), { type: "key", key: "ArrowDown" }, { items: [] }).act, null, "an empty level");
  assert.deepEqual(hxGesture(st(), { type: "key", key: "Enter" }, { items: [] }).act, null);
});

// @req UX-25 ARCH-23
test("only ⌘ or Ctrl with the wheel, a pinch, + and − or the zoom control zoom; a plain wheel is the page's; zoom keeps the point under the pointer, stays within 1× and 8× and inside the box; Fit returns to 1×", () => {
  assert.equal(hxGesture(st(), { type: "wheel", deltaY: 120 }, ctx).act, null, "a plain wheel scrolls the page");
  const at = { x: 250, y: 150 };
  const z = hxGesture(st(), { type: "wheel", deltaY: -200, ctrl: true, at }, ctx);
  assert.ok(z.st.camera.scale > 1 && z.st.camera.scale < 2, `in: ${z.st.camera.scale}`);
  assert.deepEqual(z.act, { camera: z.st.camera, prevent: true });
  // The point under the pointer stays where it was on the page.
  const before = hxViewBox(HX_FIT), after = hxViewBox(z.st.camera);
  assert.ok(Math.abs((at.x - before.x) / before.w - (at.x - after.x) / after.w) < 1e-9 && Math.abs((at.y - before.y) / before.h - (at.y - after.y) / after.h) < 1e-9, "anchored at the pointer");
  assert.equal(hxGesture(st(), { type: "wheel", deltaY: -200, meta: true }, ctx).st.camera.scale, z.st.camera.scale, "⌘ the same, about the middle without a point");
  assert.equal(hxGesture(st(), { type: "wheel", deltaY: 300, ctrl: true }, ctx).st.camera.scale, 1, "never below 1×");
  assert.equal(hxGesture(st(null, { scale: 7.9, x: 500, y: 300 }), { type: "pinch", ratio: 3 }, ctx).st.camera.scale, HX_ZOOM.max, "never above 8×");
  const p = hxGesture(st(), { type: "pinch", ratio: 2, at: { x: 0, y: 0 } }, ctx);
  assert.deepEqual(p.st.camera, { scale: 2, x: 250, y: 150 }, "a pinch at the corner keeps the corner");
  // The control and the keys step by 2×; Fit is 1×.
  const r = replay(st(), [{ type: "zoom", to: "in" }, { type: "key", key: "+" }, { type: "key", key: "=" }, { type: "zoom", to: "in" }, { type: "key", key: "-" }, { type: "zoom", to: "out" }, { type: "zoom", to: "fit" }]);
  assert.deepEqual(r.acts.map((a: any) => a?.camera?.scale), [2, 4, 8, 8, 4, 2, 1]);
  assert.deepEqual(r.st.camera, HX_FIT);
  assert.deepEqual(hxGesture(st(), { type: "zoom", to: "sideways" }, ctx).act, null);
  // 2.5D has no camera of its own: it fits the level, so nothing zooms or pans there (ARCH-24).
  const tilted = st(null, { scale: 2, x: 500, y: 300 }, { d3: "90" });
  for (const ev of [{ type: "key", key: "+" }, { type: "zoom", to: "fit" }, { type: "wheel", deltaY: -200, ctrl: true }, { type: "pinch", ratio: 2 }, { type: "pan", dx: 10, dy: 0 }, { type: "centre", at: { x: 10, y: 10 } }]) assert.equal(hxGesture(tilted, ev, ctx).act, null, JSON.stringify(ev));
});

// @req UX-25 ARCH-23
test("touch as the page hears it, in the box's units: a pointer that moves with another down pinches by the ratio of their distances about their middle; alone it pans", () => {
  const cam = { scale: 2, x: 500, y: 300 };
  const pinch = hxGesture(st(null, cam), { type: "touch", from: { x: 400, y: 300 }, to: { x: 300, y: 300 }, other: { x: 500, y: 300 } }, ctx);
  assert.deepEqual(pinch.act, hxGesture(st(null, cam), { type: "pinch", ratio: 2, at: { x: 400, y: 300 } }, ctx).act, "the distance doubled: 2×, about the middle");
  const pan = hxGesture(st(null, cam), { type: "touch", from: { x: 400, y: 300 }, to: { x: 420, y: 290 }, other: null }, ctx);
  assert.deepEqual(pan.act, hxGesture(st(null, cam), { type: "pan", dx: 20, dy: -10 }, ctx).act);
  assert.equal(hxGesture(st(), { type: "touch", from: { x: 400, y: 300 }, to: { x: 420, y: 290 }, other: null }, ctx).act, null, "at 1× one finger is the page's");
});

// @req ARCH-23
test("the mini-map centres the view on the point pressed, kept in the box; at 1× (no mini-map) it is nothing", () => {
  const cam = { scale: 2, x: 500, y: 300 };
  assert.deepEqual(hxGesture(st(null, cam), { type: "centre", at: { x: 300, y: 200 } }, ctx).act, { camera: { scale: 2, x: 300, y: 200 }, prevent: true });
  assert.deepEqual(hxGesture(st(null, cam), { type: "centre", at: { x: 0, y: 0 } }, ctx).act, { camera: { scale: 2, x: 250, y: 150 }, prevent: true }, "clamped");
  assert.equal(hxGesture(st(), { type: "centre", at: { x: 300, y: 200 } }, ctx).act, null);
});

// @req UX-23
test("the level's items in the tree's order: a canvas's are its scene's boxes (a filtered one skipped), an SVG's the drawn items by their position", () => {
  const scene = { boxes: [{ key: "src/m0", kind: "module" }, { key: "src/m0/f.ts", kind: "file", dim: true }] };
  assert.deepEqual(hxItems(scene, null), [{ focus: "src/m0", skip: false }, { focus: "src/m0/f.ts", skip: true }]);
  const nodes = [{ focus: "b", skip: false, pos: 2 }, { focus: "a", skip: true, pos: 1, link: "x" }];
  assert.deepEqual(hxItems(null, nodes), [{ focus: "a", skip: true, link: "x" }, { focus: "b", skip: false }]);
});

// @req UX-23
test("the tree's keys come from one table, and the hint under the Map is built from it: every key is named in its words; 2.5D's are left out where there is no 3D", () => {
  const name = (k: string) => ({ ArrowUp: "Up", ArrowDown: "Down", ArrowLeft: "Left", ArrowRight: "Right", "-": "−" })[k] ?? k;
  for (const row of HX_KEY_TABLE) for (const k of Object.keys(row.keys)) assert.ok(row.words.includes(name(k)), `${k} in "${row.words}"`);
  const all = hxKeyHint({ d3: true });
  for (const row of HX_KEY_TABLE) assert.ok(all.includes(row.words), row.words);
  assert.match(all, /⌘ or Ctrl/);
  const flat = hxKeyHint({ d3: false });
  for (const row of HX_KEY_TABLE) assert.equal(flat.includes(row.words), !row.d3, row.words);
  // The reducer reads the same table: each key there does what its row says.
  for (const row of HX_KEY_TABLE) for (const k of Object.keys(row.keys)) assert.notEqual(hxGesture(st("src/b.ts", { scale: 2, x: 500, y: 300 }, { d3: row.d3 ? "0" : null }), { type: "key", key: k }, ctx).act, null, k);
});

// @req UX-25 ARCH-23
test("one finger pans only when zoomed, and never past the box's edge; at 1× it is the page's (touch-action pan-y), above it the Map's (none)", () => {
  assert.equal(hxGesture(st(), { type: "pan", dx: 50, dy: 0 }, ctx).act, null, "at 1× the page scrolls");
  assert.equal(hxTouchAction(HX_FIT), "pan-y");
  const cam = { scale: 2, x: 500, y: 300 };
  assert.equal(hxTouchAction(cam), "none");
  const moved = hxGesture(st(null, cam), { type: "pan", dx: 100, dy: -50 }, ctx);
  assert.deepEqual(moved.st.camera, { scale: 2, x: 400, y: 350 }, "the map follows the finger");
  assert.deepEqual(hxGesture(st(null, cam), { type: "pan", dx: 10_000, dy: 10_000 }, ctx).st.camera, { scale: 2, x: 250, y: 150 }, "clamped to the box");
  assert.deepEqual(hxViewBox({ scale: 2, x: 250, y: 150 }), { x: 0, y: 0, w: 500, h: 300 });
  assert.deepEqual(hxViewBox(HX_FIT), { x: 0, y: 0, w: HX_BOX.w, h: HX_BOX.h });
});

// @req ARCH-23
test("the camera in the link: zoom= is scale_x_y, left out at 1×; a bad or out-of-range value is Fit or clamped", () => {
  assert.equal(hxZoomParam(HX_FIT), null);
  assert.equal(hxZoomParam({ scale: 2.456, x: 400.4, y: 250.6 }), "2.46_400_251");
  assert.deepEqual(hxCameraOf("2.46_400_251"), { scale: 2.46, x: 400, y: 251 });
  assert.deepEqual(hxCameraOf(hxZoomParam({ scale: 3, x: 500, y: 300 })), { scale: 3, x: 500, y: 300 }, "round trip");
  for (const bad of [null, undefined, "", "2", "a_b_c", "2_1_", "-2_1_1", "1e3_1_1"]) assert.deepEqual(hxCameraOf(bad), HX_FIT, String(bad));
  assert.deepEqual(hxCameraOf("50_0_0"), { scale: 8, x: 62.5, y: 37.5 }, "clamped to 8× and the box");
  assert.deepEqual(hxCameraOf("0.5_9_9"), HX_FIT, "under 1× is Fit");
});

// @req UX-23
test("each node's id is stable for its path: the same path the same id, two paths two ids, safe in a selector", () => {
  const paths = ["src", "src/a.ts", "src/a.ts#Reader.read", "src/a.ts#Writer.read", "samples/C#/Main.cs", "a b/ü.ts", ""];
  const ids = paths.map(hxNodeId);
  assert.deepEqual(paths.map(hxNodeId), ids, "stable");
  assert.equal(new Set(ids).size, paths.length, "distinct");
  for (const id of ids) assert.match(id, /^sc-n-[a-z0-9]+$/);
});

// @req ARCH-24
test("2.5D's gestures: 3 and the 3D button toggle it (at yaw 0); in 3D, q and ⟲ turn left, e and ⟳ right, 90° at a time; in 2D q and e are nothing; with ⌘ or Ctrl they are the browser's", () => {
  const flat = st("src/a.ts");
  const tilted = st("src/a.ts", HX_FIT, { d3: "270" });
  assert.deepEqual(hxGesture(flat, { type: "key", key: "3" }, ctx).act, { d3: "0" });
  assert.deepEqual(hxGesture(tilted, { type: "key", key: "3" }, ctx).act, { d3: null });
  assert.deepEqual(hxGesture(flat, { type: "d3" }, ctx).act, { d3: "0" });
  assert.deepEqual(hxGesture(tilted, { type: "d3" }, ctx).act, { d3: null });
  assert.deepEqual(hxGesture(tilted, { type: "key", key: "e" }, ctx).act, { d3: "0" }, "270 + 90 turns round to 0");
  assert.deepEqual(hxGesture(tilted, { type: "key", key: "q" }, ctx).act, { d3: "180" });
  assert.deepEqual(hxGesture(tilted, { type: "yaw", dir: "right" }, ctx).act, { d3: "0" });
  assert.deepEqual(hxGesture({ ...tilted, d3: "0" }, { type: "yaw", dir: "left" }, ctx).act, { d3: "270" });
  assert.equal(hxGesture(flat, { type: "key", key: "e" }, ctx).act, null);
  assert.equal(hxGesture(flat, { type: "yaw", dir: "left" }, ctx).act, null);
  assert.equal(hxGesture(tilted, { type: "key", key: "q", meta: true }, ctx).act, null);
  assert.equal(hxGesture(flat, { type: "key", key: "3", ctrl: true }, ctx).act, null);
});
