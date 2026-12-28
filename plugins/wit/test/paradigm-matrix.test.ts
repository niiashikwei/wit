// Matrix: follow the code down six levels (Construct, Mainframe, Operator, Source, Code, Wire), green
// on black. The zoom maths (levels, thresholds, the anchored zoom, clamps and pan limits, the alt
// encoding), each level's rendering (the Operator is where parity holds; the Wire lists the real items,
// escaped), the breadcrumb, the depth gauge and the red and blue pills, the digital rain (a seeded,
// deterministic generator, paused under reduced motion and in a hidden tab), the numbers' decode (once
// on arrival, never on a live re-render), the palette's contrast, and the page wiring (mount) on a
// small stand-in DOM built from Matrix's own html.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { beforeEach, test } from "node:test";
import { VIEWS } from "../web/src/nav.js";
import { cssFor, presentView } from "../web/src/paradigms/index.js";
import { viewModel } from "../web/src/paradigms/model.js";
import {
  MATRIX_DECODE,
  MATRIX_DEFAULT,
  MATRIX_GLYPHS,
  MATRIX_K,
  MATRIX_KANA,
  MATRIX_LEVELS,
  MATRIX_LOCK_MS,
  MATRIX_MARK,
  MATRIX_RAIN,
  MATRIX_SLACK,
  matrixAltFor,
  matrixAnomalies,
  matrixBands,
  matrixBreadcrumb,
  matrixCamKey,
  matrixCamOf,
  matrixCamRest,
  matrixClampCam,
  matrixCodeMap,
  matrixConstructPanel,
  matrixDecodeAt,
  matrixDecodeRun,
  matrixDissolve,
  matrixGauge,
  matrixGlyph,
  matrixHash,
  matrixHealth,
  matrixLevelAt,
  matrixLevelOf,
  matrixCountWord,
  matrixMainframePanel,
  matrixMount,
  matrixNodePlace,
  matrixPan,
  matrixPanLimit,
  matrixParadigm,
  matrixParseAlt,
  matrixPatchTo,
  matrixPills,
  matrixProjectsFrom,
  matrixRainDraw,
  matrixRainInit,
  matrixRainStart,
  matrixRainStep,
  matrixRandom,
  matrixRange,
  matrixRemember,
  matrixReset,
  matrixScale,
  matrixSignal,
  matrixSourceFacts,
  matrixStatusText,
  matrixStepPatch,
  matrixTrace,
  matrixTransform,
  matrixWheel,
  matrixWireEntry,
  matrixWireForget,
  matrixWireMap,
  matrixWireTable,
  matrixWorld,
  matrixWorst,
  matrixZoomAt,
} from "../web/src/paradigms/matrix.js";
import { DATA, DEFS, SUMMARY_VIEWS, states } from "./helpers/paradigmFixture.ts";
import { attr, tags } from "./helpers/htmlReach.ts";

const P = matrixParadigm as any;
const SRC = readFileSync(join(import.meta.dirname, "..", "web", "src", "paradigms", "matrix.js"), "utf8");
const base = (view: string) => states(view)[0]!.s;
const model = (view: string, s: Record<string, any> = {}, data: any = DATA) => viewModel(view, data, { ...base(view), ...s, defs: DEFS }) as any;
const render = (view: string, s: Record<string, any> = {}, data: any = DATA) => presentView(P, view, data, DEFS, { ...base(view), ...s });
const count = (s: string, re: RegExp) => (s.match(re) ?? []).length;
const ITEMS = { title: "Tasks", columns: ["When", "Prompt", "Cost"], rows: [{ id: "a", cells: ["1/2 10:00", "fix the <b>parser</b>", "$0.40"], href: "#cost?session=s1&details=1", why: "ran on Opus" }, { id: "b", cells: ["1/2 11:00", "add tests", "$0.10"] }], more: 3 };
beforeEach(() => matrixReset());

// ---------- identity and the shared bundle scope ----------

// @req UX-1 UX-5
test("matrix: the Matrix paradigm keeps its id, label and blurb, and every top-level name in its file starts with matrix", () => {
  assert.equal(P.id, "matrix");
  assert.equal(P.label, "Matrix");
  assert.equal(P.blurb, "Follow the code down: green on black, six levels from the Construct to the wire, real items at the bottom.");
  assert.equal(P.mount, matrixMount, "Matrix wires the page while it is shown");
  const tops = [...SRC.matchAll(/^(?:export\s+)?(?:const|let|function\*?|class)\s+([\w$]+)/gm)].map((m) => m[1]!);
  assert.ok(tops.length > 5);
  for (const n of tops) assert.match(n, /^(matrix|MATRIX_)/, `${n}: one shared bundle scope, so every name carries the matrix prefix`);
});

// ---------- the six levels and the URL ----------

// @req UX-12
test("six levels in order, Construct to Wire; the Operator is the default; the Glossary stops at its Operator", () => {
  assert.deepEqual(MATRIX_LEVELS.map((l) => l.label), ["Construct", "Mainframe", "Operator", "Source", "Code", "Wire"]);
  assert.equal(MATRIX_DEFAULT, 2);
  for (const [n, l] of MATRIX_LEVELS.entries()) assert.ok(l.hint && l.depth === `0${n}`, l.key);
  assert.deepEqual(matrixRange("cost"), { min: 0, max: 5 });
  assert.deepEqual(matrixRange("glossary"), { min: 0, max: 2 });
  assert.deepEqual([-1, 0, 0.99, 1, 2.5, 4.999, 5, 7].map(matrixLevelAt), [0, 0, 0, 1, 2, 4, 5, 5]);
});

// @req UX-12 UX-15
test("alt: Matrix keeps the Construct, the Mainframe and the Wire (with a selected row) in the URL; bad alts are ignored, never thrown on", () => {
  assert.deepEqual(matrixParseAlt("l0"), { level: 0, focus: null });
  assert.deepEqual(matrixParseAlt("l1"), { level: 1, focus: null });
  assert.deepEqual(matrixParseAlt("l5"), { level: 5, focus: null });
  assert.deepEqual(matrixParseAlt("l5:r12"), { level: 5, focus: 12 });
  assert.deepEqual(matrixParseAlt("l3:cost.estimated"), { level: 3, focus: "cost.estimated" }, "a Source's focus is a metric");
  assert.deepEqual(matrixParseAlt("l5:zz"), { level: 5, focus: null }, "a bad row is dropped, the level kept");
  assert.deepEqual(matrixParseAlt("l1:cost"), { level: 1, focus: null });
  for (const bad of [null, undefined, "", "l6", "L9", "x5", "l5:", "l5:r1:2", "l5 r1", "<l5>", "l5:" + "r".repeat(60)]) assert.equal(matrixParseAlt(bad as any), null, String(bad));
  assert.equal(matrixAltFor(0), "l0");
  assert.equal(matrixAltFor(1), "l1");
  assert.equal(matrixAltFor(5), "l5");
  assert.equal(matrixAltFor(5, 3), "l5:r3");
  for (const n of [2, 3, 4]) assert.equal(matrixAltFor(n), null, "the shell's metric and details say these");
  for (const bad of [-1, 1.5, 1000, "2" as any]) assert.equal(matrixAltFor(5, bad), "l5", String(bad));
  for (const a of ["l0", "l1", "l5", "l5:r0", "l5:r999"]) {
    const p = matrixParseAlt(a)!;
    assert.equal(matrixAltFor(p.level, p.focus as any), a);
    assert.match(a, /^[a-z0-9][\w.:,-]{0,59}$/i);
  }
});

// @req UX-12 UX-7
test("the level a page state is at: Matrix's alt for 0, 1 and 5, else details (Code), an open Why? (Source) or the Operator", () => {
  const m = (metric: string | null) => ({ why: { metric } });
  assert.equal(matrixLevelOf("cost", {}, m(null)), 2);
  assert.equal(matrixLevelOf("cost", { metric: "cost.estimated" }, m("cost.estimated")), 3);
  assert.equal(matrixLevelOf("cost", { metric: "not.a.metric" }, m(null)), 2, "a metric with no Why? stays on the Operator");
  assert.equal(matrixLevelOf("cost", { details: true }, m(null)), 4);
  assert.equal(matrixLevelOf("cost", { details: true, metric: "x" }, m("x")), 4);
  assert.equal(matrixLevelOf("cost", { alt: "l0", details: true }, m(null)), 0);
  assert.equal(matrixLevelOf("cost", { alt: "l1" }, m(null)), 1);
  assert.equal(matrixLevelOf("cost", { alt: "l5:r2" }, m(null)), 5);
  for (const a of ["l2", "l3:cost.estimated", "l4", "bogus"]) assert.equal(matrixLevelOf("cost", { alt: a }, m(null)), 2, `${a}: the shell's state decides`);
  assert.equal(matrixLevelOf("glossary", { alt: "l5", details: true }, m(null)), 2, "the Glossary has no deeper level");
  assert.equal(matrixLevelOf("glossary", { alt: "l1" }, m(null)), 1);
  assert.equal(matrixLevelOf("cost", undefined, undefined), 2);
});

// @req UX-12
test("going to a level is one URL change: the Construct and the Mainframe clear the Why? and details; the Source opens the key number that most needs a look", () => {
  const s = { view: "cost", metric: null, first: "tokens.cacheHitRate" };
  assert.deepEqual(matrixPatchTo(0, s), { alt: "l0", metric: null, details: false });
  assert.deepEqual(matrixPatchTo(1, s), { alt: "l1", metric: null, details: false });
  assert.deepEqual(matrixPatchTo(2, s), { view: "cost", alt: null, metric: null, details: false });
  assert.deepEqual(matrixPatchTo(3, s), { view: "cost", alt: null, metric: "tokens.cacheHitRate", details: false });
  assert.deepEqual(matrixPatchTo(3, { ...s, metric: "cost.perTask" }), { view: "cost", alt: null, metric: "cost.perTask", details: false }, "an open Why? stays open");
  assert.equal(matrixPatchTo(3, { view: "cost" }), null, "no key number to open");
  assert.deepEqual(matrixPatchTo(4, s), { view: "cost", alt: null, details: true });
  assert.deepEqual(matrixPatchTo(5, s), { view: "cost", alt: "l5", details: true });
  assert.deepEqual(matrixPatchTo(5, { ...s, row: 4 }), { view: "cost", alt: "l5:r4", details: true });
  for (const t of [-1, 6, Number.NaN]) assert.equal(matrixPatchTo(t, s), null, String(t));
  assert.equal(matrixPatchTo(3, { ...s, view: "glossary" }), null, "the Glossary stops at its Operator");
});

// @req UX-12
test("one step in or out: towards the terminal chosen on the Mainframe or the signal under the pointer; out of the Code with no Why? lands on the Operator", () => {
  const s = (level: number, more: Record<string, any> = {}) => ({ view: "cost", level, metric: null, first: "tokens.cacheHitRate", focus: null, ...more });
  assert.deepEqual(matrixStepPatch(1, s(0)), { alt: "l1", metric: null, details: false });
  assert.deepEqual(matrixStepPatch(1, s(1)), { view: "cost", alt: null, metric: null, details: false });
  assert.deepEqual(matrixStepPatch(1, s(1, { focus: "coach" })), { view: "coach", alt: null, metric: null, details: false });
  assert.deepEqual(matrixStepPatch(1, s(2)), { view: "cost", alt: null, metric: "tokens.cacheHitRate", details: false });
  assert.deepEqual(matrixStepPatch(1, s(2, { focus: "cost.perTask" })), { view: "cost", alt: null, metric: "cost.perTask", details: false });
  assert.deepEqual(matrixStepPatch(1, s(3, { metric: "cost.perTask" })), { view: "cost", alt: null, details: true });
  assert.deepEqual(matrixStepPatch(1, s(4)), { view: "cost", alt: "l5", details: true });
  assert.equal(matrixStepPatch(1, s(5)), null, "the Wire is the deepest");
  assert.deepEqual(matrixStepPatch(-1, s(5)), { view: "cost", alt: null, details: true });
  assert.deepEqual(matrixStepPatch(-1, s(4)), { alt: null, details: false });
  assert.deepEqual(matrixStepPatch(-1, s(3)), { view: "cost", alt: null, metric: null, details: false });
  assert.deepEqual(matrixStepPatch(-1, s(2)), { alt: "l1", metric: null, details: false });
  assert.deepEqual(matrixStepPatch(-1, s(1)), { alt: "l0", metric: null, details: false });
  assert.equal(matrixStepPatch(-1, s(0)), null, "the Construct is the outermost");
  assert.equal(matrixStepPatch(1, { ...s(2), view: "glossary" }), null);
});

// ---------- the camera ----------

// @req UX-12
test("zoom maths: the scale across a level, a zoom anchored under the pointer, the pan limits and their clamps", () => {
  assert.equal(matrixScale(0), 1);
  assert.equal(matrixScale(1), MATRIX_K);
  assert.equal(matrixScale(-3), 1, "clamped");
  assert.equal(matrixScale(9), MATRIX_K);
  assert.ok(Math.abs(matrixScale(0.5) - Math.sqrt(MATRIX_K)) < 1e-12);
  const cam = { f: 0.2, x: 30, y: -10, lock: 0 };
  const a = { x: 120, y: 80 };
  const z = matrixZoomAt(cam, 0.7, a);
  const q0 = { x: (a.x - cam.x) / matrixScale(cam.f), y: (a.y - cam.y) / matrixScale(cam.f) };
  const q1 = { x: (a.x - z.x) / matrixScale(z.f), y: (a.y - z.y) / matrixScale(z.f) };
  assert.ok(Math.abs(q0.x - q1.x) < 1e-9 && Math.abs(q0.y - q1.y) < 1e-9, "the anchor does not move");
  assert.equal(matrixZoomAt(cam, 0.2, a).x, 30, "no change of scale, no move");
  assert.deepEqual(matrixZoomAt(matrixCamRest(), 0.5, { x: 0, y: 0 }), { f: 0.5, x: 0, y: 0, lock: 0 }, "about the centre: no pan");
  assert.equal(matrixZoomAt(cam, 4, a).f, 1, "f is held to the level");
  assert.equal(matrixPanLimit(1, 800), 800 * MATRIX_SLACK);
  assert.equal(matrixPanLimit(2, 800), 400 + 800 * MATRIX_SLACK);
  assert.equal(matrixPanLimit(0.5, 800), 800 * MATRIX_SLACK, "never negative");
  const far = matrixClampCam({ f: 0, x: 999, y: -999, lock: 0 }, 800, 400);
  assert.deepEqual([far.x, far.y], [64, -32]);
  assert.deepEqual(matrixPan(matrixCamRest(), 10, -5, 800, 400), { f: 0, x: 10, y: -5, lock: 0 });
  assert.deepEqual(matrixPan(matrixCamRest(), 900, 900, 800, 400), { f: 0, x: 64, y: 32, lock: 0 });
  assert.equal(matrixTransform({ f: 1, x: 1.234, y: -0, lock: 0 }), "translate(1.23px,0px) scale(2.5)");
});

// @req UX-12
test("the wheel: zooms within a level about the pointer; past its end it goes one level and locks, so a flick never skips two; ends hold", () => {
  const st = (level: number) => ({ level, min: 0, max: 5, w: 800, h: 400, anchor: { x: 100, y: 0 } });
  const r = matrixWheel(matrixCamRest(), { dy: -100 }, 1000, st(2));
  assert.equal(r.fly, 0);
  assert.ok(Math.abs(r.cam.f - 0.25) < 1e-12, "a notch of 100 px is a quarter of a level");
  assert.ok(r.cam.x < 0, "zooming in towards a point right of centre moves the picture left under it");
  assert.ok(matrixWheel(matrixCamRest(), { dy: -50, pinch: true }, 1000, st(2)).cam.f > 0.5, "a pinch is stronger");
  assert.ok(Math.abs(matrixWheel(matrixCamRest(), { dy: -3, lines: true }, 1000, st(2)).cam.f - 0.12) < 1e-12, "line-mode wheels count lines");
  const deep = matrixWheel({ f: 0.9, x: 5, y: 5, lock: 0 }, { dy: -100 }, 1000, st(2));
  assert.deepEqual(deep, { cam: { f: 0, x: 0, y: 0, lock: 1000 + MATRIX_LOCK_MS }, fly: 1 });
  assert.deepEqual(matrixWheel(deep.cam, { dy: -100 }, 1200, st(3)), { cam: deep.cam, fly: 0 }, "locked: ignored");
  assert.equal(matrixWheel(deep.cam, { dy: -100 }, 1000 + MATRIX_LOCK_MS, st(3)).fly, 0, "unlocked again");
  assert.equal(matrixWheel({ f: 0.1, x: 0, y: 0, lock: 0 }, { dy: 100 }, 1, st(2)).cam.f, 0);
  assert.equal(matrixWheel({ f: 0, x: 0, y: 0, lock: 0 }, { dy: 100 }, 1, st(2)).fly, -1);
  assert.deepEqual(matrixWheel(matrixCamRest(), { dy: 100 }, 1, st(0)), { cam: { f: 0, x: 0, y: 0, lock: 0 }, fly: 0 });
  const wire = matrixWheel({ f: 0.95, x: 0, y: 0, lock: 0 }, { dy: -200 }, 1, st(5));
  assert.equal(wire.fly, 0);
  assert.equal(wire.cam.f, 1);
  assert.deepEqual(matrixWheel(matrixCamRest(), { dy: 0 }, 1, st(2)).cam, matrixCamRest(), "no delta, no change");
});

// @req UX-12
test("each place keeps its own camera (view, level, focus), so a live re-render keeps the zoom and never replays a transition", () => {
  assert.equal(matrixCamKey("cost", 3, "cost.estimated"), "cost|3|cost.estimated");
  assert.equal(matrixCamKey("cost", 2, null), "cost|2|");
  assert.deepEqual(matrixCamOf("cost|2|"), matrixCamRest());
  matrixWorld.cams.set("cost|2|", { f: 0.5, x: 12, y: 0, lock: 0 });
  const html = render("cost");
  assert.ok(html.includes(`<div class="mx-layer" style="transform:${matrixTransform({ f: 0.5, x: 12, y: 0, lock: 0 })}">`), "the Operator draws at its kept zoom");
  assert.equal(html, render("cost"), "the same on every re-render");
  assert.ok(render("cost", { alt: "l1" }).includes('style="transform:translate(0px,0px) scale(1)"'), "another level starts at rest");
});

// ---------- the rain: our own glyphs, a seeded generator ----------

// @req UX-7
test("glyphs are our own katakana-and-digit set; the generator is seeded and deterministic", () => {
  assert.ok(MATRIX_KANA.length >= 40);
  for (const c of MATRIX_KANA) assert.ok(c.codePointAt(0)! >= 0xff66 && c.codePointAt(0)! <= 0xff9d, `${c}: half-width katakana`);
  assert.equal(MATRIX_GLYPHS, `${MATRIX_KANA}0123456789`);
  const a = matrixRandom(42);
  const b = matrixRandom(42);
  const xs = Array.from({ length: 50 }, () => a());
  assert.deepEqual(Array.from({ length: 50 }, () => b()), xs, "same seed, same sequence");
  for (const x of xs) assert.ok(x >= 0 && x < 1);
  assert.notDeepEqual(Array.from({ length: 5 }, matrixRandom(43)), xs.slice(0, 5), "another seed, another sequence");
  const r = matrixRandom(1);
  for (let i = 0; i < 200; i++) assert.ok(MATRIX_GLYPHS.includes(matrixGlyph(r)));
  for (let i = 0; i < 50; i++) assert.ok(MATRIX_KANA.includes(matrixGlyph(r, MATRIX_KANA)));
  assert.equal(matrixHash("cost|2"), matrixHash("cost|2"));
  assert.notEqual(matrixHash("cost|2"), matrixHash("cost|3"));
  assert.ok(Number.isInteger(matrixHash("")) && matrixHash("") >= 0);
});

// @req UX-7
test("rain: columns of drops with trails, stepped by the same seed to the same frames; a drop past the bottom starts again above", () => {
  const s1 = matrixRainInit(8, 20, matrixRandom(7));
  const s2 = matrixRainInit(8, 20, matrixRandom(7));
  assert.deepEqual(s1, s2);
  assert.equal(s1.cols.length, 8);
  assert.equal(s1.rows, 20);
  for (const c of s1.cols) {
    assert.equal(c.glyphs.length, 20);
    assert.ok(c.len >= 6 && c.len < 20 && (c.speed === 1 || c.speed === 2), JSON.stringify(c));
    assert.ok(c.y < 20);
  }
  const r1 = matrixRandom(9);
  const r2 = matrixRandom(9);
  for (let i = 0; i < 80; i++) { matrixRainStep(s1, r1); matrixRainStep(s2, r2); }
  assert.deepEqual(s1, s2, "deterministic");
  // A drop that has fallen past the bottom with its trail starts again above the top.
  const one = { rows: 4, cols: [{ y: 30, len: 6, speed: 1, glyphs: ["a", "b", "c", "d"] }] };
  matrixRainStep(one, matrixRandom(3));
  assert.ok(one.cols[0]!.y < 0, `restarted at ${one.cols[0]!.y}`);
  // A head on screen gets a fresh glyph.
  const two = { rows: 4, cols: [{ y: 0, len: 6, speed: 1, glyphs: ["a", "b", "c", "d"] }] };
  matrixRainStep(two, () => 0.5);
  assert.equal(two.cols[0]!.y, 1);
  assert.ok(MATRIX_GLYPHS.includes(two.cols[0]!.glyphs[1]!));
  // Now and then a glyph in a trail flips.
  const three = { rows: 4, cols: [{ y: -9, len: 2, speed: 1, glyphs: ["a", "b", "c", "d"] }] };
  matrixRainStep(three, () => 0.001);
  assert.equal(three.cols[0]!.glyphs[0], MATRIX_GLYPHS[0]);
});

/** A canvas 2D context that records what is drawn. */
function fakeCtx() {
  const calls: any[] = [];
  return { calls, globalAlpha: 1, fillStyle: "", font: "", textBaseline: "", clearRect: (...a: any[]) => calls.push(["clear", ...a]), fillText(t: string, x: number, y: number) { calls.push(["text", t, x, y, this.globalAlpha]); } };
}

// @req UX-7 UI-13
test("rain draw: low contrast (a bright head, a fading trail), only the cells on screen, in the colour given", () => {
  const g = fakeCtx();
  const st = { rows: 5, cols: [{ y: 2, len: 4, speed: 1, glyphs: ["a", "b", "c", "d", "e"] }, { y: -3, len: 2, speed: 1, glyphs: ["f", "g", "h", "i", "j"] }] };
  matrixRainDraw(g, st, 10, "#123456");
  assert.deepEqual(g.calls[0], ["clear", 0, 0, 20, 50]);
  assert.equal(g.fillStyle, "#123456");
  assert.match(g.font, /^6px ui-monospace/);
  const texts = g.calls.filter((c) => c[0] === "text");
  assert.deepEqual(texts.map((c) => [c[1], c[2], c[3]]), [["c", 0, 20], ["b", 0, 10], ["a", 0, 0]], "the head and the trail above it, nothing off screen");
  assert.equal(texts[0][4], MATRIX_RAIN.head);
  assert.ok(texts[1][4] < MATRIX_RAIN.head && texts[2][4] < texts[1][4], "the trail fades");
  assert.equal(g.globalAlpha, 1, "left as it was found");
  assert.ok(MATRIX_RAIN.head <= 0.3, "low contrast");
});

/** A document and window for the rain: a canvas with a recording context, listeners, frames and a hidden flag. */
function rainEnv({ reduce = false, ctx = true, colour = "#00ff00" } = {}) {
  const listeners: Record<string, Function[]> = {};
  const frames: Function[] = [];
  const cancelled: number[] = [];
  const g = fakeCtx();
  const body: any = { kids: [] as any[], appendChild(c: any) { this.kids.push(c); c.parent = this; } };
  const canvas: any = { attrs: {} as Record<string, string>, width: 0, height: 0, setAttribute(k: string, v: string) { this.attrs[k] = v; }, getAttribute(k: string) { return this.attrs[k]; }, remove() { body.kids = body.kids.filter((k: any) => k !== this); }, getContext: ctx ? () => g : undefined };
  const on = (k: string, f: Function) => (listeners[k] ??= []).push(f);
  const off = (k: string, f: Function) => { listeners[k] = (listeners[k] ?? []).filter((x) => x !== f); };
  const doc: any = { hidden: false, body, documentElement: {}, createElement: () => canvas, addEventListener: on, removeEventListener: off };
  const win: any = { innerWidth: 100, innerHeight: 60, reduce, matchMedia: () => ({ matches: win.reduce }), getComputedStyle: () => ({ getPropertyValue: () => colour }), requestAnimationFrame: (f: Function) => { frames.push(f); return frames.length; }, cancelAnimationFrame: (n: number) => cancelled.push(n), addEventListener: on, removeEventListener: off };
  const fire = (k: string) => { for (const f of listeners[k] ?? []) f(); };
  return { doc, win, g, canvas, body, frames, cancelled, listeners, fire };
}

// @req UX-7 UI-13
test("rain on the page: a canvas behind it, aria-hidden, sized to the window; it runs, pauses in a hidden tab and resumes; stop removes it all", () => {
  const e = rainEnv();
  const rain = matrixRainStart(e.doc, e.win, 5);
  assert.deepEqual(e.body.kids, [e.canvas]);
  assert.equal(e.canvas.attrs["aria-hidden"], "true");
  assert.equal(e.canvas.id, "mx-rain");
  assert.equal(e.canvas.className, "mx-rain");
  assert.deepEqual([e.canvas.width, e.canvas.height], [100, 60]);
  assert.equal(e.canvas.attrs["data-mx-rain"], "running");
  assert.ok(e.g.calls.some((c) => c[0] === "text"), "a first frame is drawn at once");
  assert.equal(e.g.fillStyle, "#00ff00", "in the theme's rain colour");
  // Frames: a step only every MATRIX_RAIN.ms.
  const n0 = e.g.calls.length;
  e.frames.shift()!(1000);
  const n1 = e.g.calls.length;
  assert.ok(n1 > n0, "a step is drawn");
  e.frames.shift()!(1000 + MATRIX_RAIN.ms / 2);
  assert.equal(e.g.calls.length, n1, "too soon: nothing drawn");
  assert.equal(e.frames.length, 1, "but the next frame is asked for");
  // Hidden: paused (the pending frame cancelled); visible again: running.
  e.doc.hidden = true;
  e.fire("visibilitychange");
  assert.equal(e.cancelled.length, 1);
  assert.equal(e.canvas.attrs["data-mx-rain"], "paused");
  e.fire("visibilitychange");
  assert.equal(e.cancelled.length, 1, "already paused: nothing to cancel");
  e.doc.hidden = false;
  e.fire("visibilitychange");
  assert.equal(e.canvas.attrs["data-mx-rain"], "running");
  // A resize draws again at the new size.
  e.win.innerWidth = 200;
  e.fire("resize");
  assert.equal(e.canvas.width, 200);
  rain.stop();
  assert.deepEqual(e.body.kids, []);
  assert.equal(e.cancelled.length, 2, "the pending frame cancelled");
  assert.equal(Object.values(e.listeners).flat().length, 0);
  rain.stop();
  assert.equal(e.cancelled.length, 2, "stopping twice is harmless");
});

// @req UX-7 UI-13
test("rain under reduced motion: one still frame, paused, never animated; no canvas context: no rain at all; a missing colour falls back", () => {
  const e = rainEnv({ reduce: true, colour: "" });
  const rain = matrixRainStart(e.doc, e.win);
  assert.equal(e.frames.length, 0, "no animation frame asked for");
  assert.equal(e.canvas.attrs["data-mx-rain"], "paused");
  assert.ok(e.g.calls.some((c) => c[0] === "text"), "a still frame");
  assert.match(e.g.fillStyle, /^#[0-9a-f]{6}$/i, "a fallback colour");
  e.doc.hidden = true;
  e.fire("visibilitychange");
  assert.equal(e.cancelled.length, 0);
  rain.stop();
  const bare = rainEnv({ ctx: false });
  const none = matrixRainStart(bare.doc, bare.win);
  assert.deepEqual(bare.body.kids, [], "no canvas without a 2D context");
  assert.equal(Object.values(bare.listeners).flat().length, 0);
  none.stop();
});

// ---------- the decode: numbers resolve from glyphs to digits ----------

// @req UX-7
test("decode: every digit is a glyph at the start, resolved left to right as it goes, the number itself at the end; the rest of the text stays", () => {
  const r = matrixRandom(3);
  const t0 = matrixDecodeAt("$12.40", 0, r);
  assert.equal(t0[0], "$");
  assert.equal(t0[3], ".");
  for (const i of [1, 2, 4, 5]) assert.ok(MATRIX_KANA.includes(t0[i]!), `${t0}: ${i} is a glyph`);
  assert.equal(matrixDecodeAt("$12.40", 1, r), "$12.40");
  const mid = matrixDecodeAt("1234", 0.5, r);
  assert.equal(mid.slice(0, 2), "12", "the first half resolved");
  assert.ok(MATRIX_KANA.includes(mid[3]!), "the last not yet");
  assert.equal(matrixDecodeAt("No data", 0, r), "No data", "no digits: nothing to decode");
  assert.equal(matrixDecodeAt("", 0.3, r), "");
  assert.equal(matrixDecodeAt(42 as any, 1, r), "42");
  assert.ok(MATRIX_DECODE.steps >= 6 && MATRIX_DECODE.ms > 0);
});

// ---------- the chrome: breadcrumb, gauge, pills, status ----------

// @req UX-12 UI-13
test("the breadcrumb: Construct › Project › View › Metric › Code › Wire up to here, each level above a button that goes back", () => {
  const m = model("cost", { metric: "tokens.cacheHitRate", details: true });
  const b = matrixBreadcrumb("cost", 5, m, { defs: DEFS });
  assert.match(b, /^<nav class="mx-crumbs" aria-label="Depth path"><ol>/);
  const parts = [...b.matchAll(/<li>(?:<button[^>]*data-mx-to="(\d)">([^<]*)<\/button>|<span aria-current="location">([^<]*)<\/span>)<\/li>/g)].map((x) => x[2] ?? `[${x[3]}]`);
  assert.deepEqual(parts, ["Construct", "This project", "Cost", "Cache hit rate", "Code", "[Wire]"]);
  assert.deepEqual([...b.matchAll(/data-mx-to="(\d)"/g)].map((x) => x[1]), ["0", "1", "2", "3", "4"]);
  assert.equal(count(matrixBreadcrumb("cost", 0, m, {}), /<li>/g), 1);
  assert.match(matrixBreadcrumb("cost", 2, model("cost"), {}), /<span aria-current="location">Cost<\/span>/);
  assert.match(matrixBreadcrumb("cost", 4, model("cost", { details: true }), {}), /data-mx-to="3">Source</, "no Why? open: the level is named");
  assert.match(matrixBreadcrumb("cost", 3, model("cost", { metric: "cost.byBranch" }), { defs: DEFS }), /data-mx-to="2">Cost<\/button><\/li><li><span aria-current="location">Cost by branch</, "a Why? that is not a key number is named from the registry");
  assert.match(matrixBreadcrumb("cost", 3, { keyNumbers: [], why: { metric: "x.y" } }, {}), /aria-current="location">x\.y</, "or by its id");
  assert.match(matrixBreadcrumb("nowhere", 2, null, {}), /aria-current="location">nowhere</);
  matrixWorld.projects = [{ root: "/a", name: "alpha", sessions: 3, current: true }];
  assert.match(matrixBreadcrumb("cost", 1, model("cost"), {}), /data-mx-to="0">Construct<\/button><\/li><li><span aria-current="location">alpha</);
  matrixWorld.projects = [{ root: "/a", name: "alpha", sessions: 3, current: false }];
  assert.match(matrixBreadcrumb("cost", 1, model("cost"), {}), /aria-current="location">This project</, "none marked open: this project");
  assert.match(render("cost", { alt: "l1" }), /Mainframe · This project/);
});

// @req UX-12 UI-13
test("the depth gauge: six rungs, each a button that goes there, this one marked; the marker shows the zoom within the level; the Glossary's deeper rungs are off", () => {
  const r = matrixGauge("cost", 3, 0.5);
  assert.match(r, /<p class="mx-gauge-h" id="mx-gauge-h-cost">Depth<\/p><ol aria-labelledby="mx-gauge-h-cost">/);
  assert.equal(count(r, /<button type="button" class="mx-rung-b"/g), 6);
  for (const [n, l] of MATRIX_LEVELS.entries()) assert.match(r, new RegExp(`data-mx-to="${n}"[^>]*><span class="mx-rung-l">${l.label}</span><span class="sr">: ${l.hint}</span><span class="mx-rung-e" aria-hidden="true">${l.depth}</span>`), `${l.label}: its name starts with what it shows`);
  assert.match(r, /data-mx-to="3" aria-current="step"/);
  assert.equal(count(r, /aria-current/g), 1);
  assert.match(r, /style="--mx-at:58\.33%"/, "(3 + 0.5) of 6 levels");
  assert.match(matrixGauge("cost", 5, 1), /--mx-at:100%/);
  assert.match(matrixGauge("cost", 0, -1), /--mx-at:0%/);
  const g = matrixGauge("glossary", 2, 0);
  assert.equal(count(g, / disabled>/g), 3);
  assert.match(g, /data-mx-to="5" disabled><span class="mx-rung-l">Wire<\/span><span class="sr">: The items \(not here\)<\/span>/);
});

// @req UX-12 UI-13
test("the pills: blue goes back (to the Operator's summary from below it, up one level above it), red goes deeper; each says where in its own text; a disabled end says why; a pan pad of four", () => {
  const pill = (h: string, id: string) => h.match(new RegExp(`<button type="button" class="mx-pill [^"]*" id="${id}"[^]*?</button>`))![0];
  const op = matrixPills("cost", 2);
  assert.match(op, /^<div class="mx-pills" role="group" aria-label="Choose your depth"><button[^>]*id="mx-blue"/, "blue first, then red");
  assert.equal(pill(op, "mx-red"), '<button type="button" class="mx-pill mx-red" id="mx-red" data-mx-step="1"><span class="mx-pill-i" aria-hidden="true"></span><span class="mx-pill-t">Red pill</span><span class="mx-pill-s">Deeper: Source</span></button>');
  assert.equal(pill(op, "mx-blue"), '<button type="button" class="mx-pill mx-blue" id="mx-blue" data-mx-to="1"><span class="mx-pill-i" aria-hidden="true"></span><span class="mx-pill-t">Blue pill</span><span class="mx-pill-s">Up: Mainframe</span></button>');
  assert.match(pill(matrixPills("cost", 4), "mx-blue"), /data-mx-to="2">[^]*Back to: Operator summary</);
  assert.match(pill(matrixPills("cost", 3), "mx-blue"), /data-mx-to="2">[^]*Back to: Operator summary</);
  assert.match(pill(matrixPills("cost", 1), "mx-blue"), /data-mx-to="0">[^]*Up: Construct</);
  assert.match(pill(matrixPills("cost", 5), "mx-red"), /data-mx-step="1" disabled>[^]*Already at the Wire</);
  assert.match(pill(matrixPills("cost", 0), "mx-blue"), /id="mx-blue" disabled>[^]*Already at the Construct</);
  assert.match(pill(matrixPills("glossary", 2), "mx-red"), /disabled>[^]*The Glossary goes no deeper</);
  for (const h of [op, matrixPills("cost", 0), matrixPills("cost", 5)]) assert.ok(!/aria-label="[^"]*pill/i.test(h), "the visible words are the name");
  for (const [d, t] of [["u", "Pan up"], ["l", "Pan left"], ["r", "Pan right"], ["d", "Pan down"]]) assert.match(op, new RegExp(`id="mx-pan-${d}" data-mx-pan="${d}" aria-label="${t}"`));
  assert.match(op, /role="group" aria-label="Pan"/);
});

// @req UX-12 UI-13
test("the status line reads the depth in words, and the scene is a region labelled by it", () => {
  assert.equal(matrixStatusText("cost", 0, null), "Depth: Construct, every project");
  assert.equal(matrixStatusText("cost", 1, null), "Depth: Mainframe, this project");
  assert.equal(matrixStatusText("cost", 2, model("cost")), "Depth: Operator, Cost");
  assert.equal(matrixStatusText("cost", 3, model("cost", { metric: "cost.perTask" })), "Depth: Source, Cost, Cost per task");
  assert.equal(matrixStatusText("cost", 3, model("cost", { metric: "cost.byBranch" })), "Depth: Source, Cost, cost.byBranch");
  assert.equal(matrixStatusText("cost", 3, model("cost")), "Depth: Source, Cost");
  assert.equal(matrixStatusText("odd", 5, null), "Depth: Wire, odd");
  const html = render("cost");
  assert.match(html, /^<section class="mx-scene mx-l2" data-mx-view="cost" data-mx-level="2" data-mx-cam="cost\|2\|" data-mx-first="tokens.cacheHitRate" aria-labelledby="mx-status-cost">/);
  assert.match(html, /<p class="mx-status" id="mx-status-cost">Depth: Operator, Cost<span class="mx-eye" aria-hidden="true"> · depth 02<\/span><\/p>/);
  assert.match(html, /<div class="mx-stage" id="mx-stage" tabindex="0" role="group" aria-roledescription="terminal" aria-label="Operator terminal\. \+ and − go deeper or up, arrows pan, Enter goes deeper, Escape goes up\.">/);
  assert.match(html, /<p class="mx-hint" aria-hidden="true">/);
});

// ---------- the Operator (default; where parity holds) ----------

// @req UX-2 UX-12 UI-9
test("Operator: the headline over the signal, the key numbers as numbered cards (each carrying its value for the decode), the tally, coach line, notes and the details control", () => {
  const html = render("overview");
  const m = model("overview");
  assert.ok(html.includes('<p class="headline">'), "headline");
  assert.match(html, /<p class="coach-line"><a href="#coach">You named files in 9 of 10 prompts.<\/a><\/p>/);
  assert.equal(count(html, /class="mx-pm"/g), 4);
  for (const [i, k] of m.keyNumbers.entries()) assert.match(html, new RegExp(`<li class="mx-pm" data-mx-display="[^"]*"><span class="mx-badge mx-b-${k.verdict}" aria-hidden="true">${i + 1}</span><div class="num s-${k.verdict}`), k.id);
  assert.match(html, /<ol class="mx-pms" aria-label="Signals: the key numbers">/);
  assert.match(html, /<div class="mx-notes">/);
  assert.match(html, /class="btn mx-descend" data-act="details" aria-expanded="false" aria-controls="det-overview">Read the code · Show details</);
  assert.ok(!render("practices", { pic: "tools" }).includes("mx-notes"), "no empty notes");
  assert.ok(!render("practices").includes("mx-descend"), "Practices has no details toggle");
  assert.match(render("code", { pic: "delivery", product: "codex" }), /<div class="mx-loc">[^]*lens-note[^]*class="headline"/, "the lens note sits with the headline");
  assert.match(render("code", { pic: "tests" }), /<p class="mx-tally">4 signals · 1 bad · 3 need a look<\/p>/);
  assert.match(render("overview"), /<p class="mx-tally">4 signals · 1 bad · 2 need a look<\/p>/, "the briefing's key numbers (OVER-1)");
  assert.match(render("practices", { pic: "tools" }), /<p class="mx-tally">4 signals<\/p>/, "Practices › Tools, where Setup was (2.16)");
  assert.match(html, /class="mx-viewport mx-vp-operator"/);
  assert.match(html, /<div class="mx-ctl"><div class="mx-pills"/);
});

// @req UX-2 UI-13
test("the signal is decoration with a text equivalent: aria-hidden, one numbered column per card, its length how much it needs a look, naming its metric for the pointer", () => {
  for (const v of SUMMARY_VIEWS) {
    const m = model(v);
    const g = matrixSignal(v, m);
    assert.match(g, /^<svg class="mx-signal" viewBox="0 0 640 360" aria-hidden="true" focusable="false">/, v);
    assert.equal(count(g, /<g class="mx-sig /g), m.keyNumbers.length, v);
    for (const [i, k] of m.keyNumbers.entries()) assert.match(g, new RegExp(`<g class="mx-sig mx-p-${k.verdict}[^"]*" data-mx-focus="${k.id}"[^>]*>[^]*?>${i + 1}</text>`), `${v} column ${i + 1}`);
    assert.ok(!/data-act|tabindex|<a /.test(g), `${v}: nothing in the picture is a control`);
    assert.equal(g, matrixSignal(v, m), `${v}: the same picture every time (seeded)`);
  }
  assert.match(matrixSignal("code", model("code", { pic: "delivery", metric: "dora.leadTime" })), /<g class="mx-sig mx-p-good mx-open"/, "an open signal is lit");
  const g = matrixSignal("code", model("code", { pic: "tests" }));
  const len = (verdict: string) => (g.match(new RegExp(`<g class="mx-sig mx-p-${verdict}"[^>]*><text class="mx-col mx-sig-col"[^>]*>([^<]*)<`)) ?? [])[1]!.length;
  assert.ok(len("bad") > len("warn"), "a bad number's column is longer");
  assert.equal(matrixSignal("x", { keyNumbers: [{ id: "a", verdict: "good" }] }).match(/<g class="mx-sig /g)!.length, 1, "one alone sits in the middle");
});

// @req UX-2 UI-13 UX-7
test("Operator extras: the trace (each key number as a terminal line, glyph and word, then what next) and the anomalies (the view's actions, status in words)", () => {
  const t = matrixTrace("code", model("code", { pic: "tests" }));
  assert.match(t, /^<section class="mx-trace" aria-labelledby="mx-trace-code"><h2 id="mx-trace-code">Trace<\/h2><ol class="mx-lines">/);
  const m = model("code", { pic: "tests" });
  assert.equal(count(t, /<li class="mx-line mx-p-/g), m.keyNumbers.length);
  for (const k of m.keyNumbers) assert.ok(t.includes(`<span class="mx-lw"><span aria-hidden="true">${MATRIX_MARK[k.verdict as keyof typeof MATRIX_MARK]}</span> ${k.verdict === "bad" ? "Bad" : k.verdict === "warn" ? "Needs a look" : k.verdict === "good" ? "Good" : "Not judged"}</span>`), k.id);
  assert.match(t, /<li class="mx-line mx-next"><span class="mx-ln" aria-hidden="true">&gt;<\/span><span class="mx-lk">Next<\/span>/);
  assert.match(matrixTrace("coach", model("coach")), /Run x on Haiku/);
  assert.match(matrixTrace("improvements", { ...model("improvements"), actions: [] }), /Read the code for the full detail\./);
  assert.equal(matrixTrace("x", { keyNumbers: [], actions: [] }), "");
  assert.deepEqual(Object.keys(MATRIX_MARK).sort(), ["bad", "good", "unknown", "warn"]);
  assert.equal(new Set(Object.values(MATRIX_MARK)).size, 4, "a different glyph for each band: never colour alone");
  const pm = matrixAnomalies("cost", model("cost"));
  assert.match(pm, /<section class="mx-flags" aria-labelledby="mx-flags-cost"><h2 id="mx-flags-cost">Anomalies<\/h2>/);
  assert.match(pm, /Suggested[^]*on Estimated cost/);
  for (const [v, more] of [["overview", {}], ["improvements", {}], ["code", { pic: "delivery" }]] as const) assert.equal(matrixAnomalies(v, model(v, more)), "", v);
  const odd = { ...model("cost"), actions: [{ id: "z", what: "Do <b>it</b>", status: "weird", impact: "<i>", metric: "nope" }, { id: "y", what: "w", status: "worked", impact: "i" }, { id: "x", what: "w", status: "didnt", impact: "i" }, { id: "v", what: "w", status: "measuring", impact: "i" }] };
  const h = matrixAnomalies("cost", odd);
  assert.ok(h.includes("Do &lt;b&gt;it&lt;/b&gt;") && h.includes("&lt;i&gt;") && h.includes(">weird<") && h.includes("on nope"));
  assert.match(h, /<li class="mx-flag mx-f-worked"><span class="mx-flag-g" aria-hidden="true">✓<\/span>[^]*Worked/);
  assert.match(h, /mx-f-didnt"><span class="mx-flag-g" aria-hidden="true">✕<\/span>[^]*Didn't help/);
  assert.match(h, /mx-f-measuring"><span class="mx-flag-g" aria-hidden="true">◆<\/span>[^]*Measuring/);
  assert.ok(render("coach").includes("mx-trace") && render("cost").includes("mx-trace"));
});

// ---------- the Source ----------

// @req UX-12 UX-2 UI-9
test("Source: one metric opened (value, verdict in glyph and word, trend, definition, formula, bands, how sure) beside its Why?, the neighbouring numbers kept as controls", () => {
  const html = render("cost", { metric: "tokens.cacheHitRate" });
  assert.match(html, /^<section class="mx-scene mx-l3" data-mx-view="cost" data-mx-level="3" data-mx-cam="cost\|3\|tokens\.cacheHitRate"/);
  assert.match(html, /<svg class="mx-source-map"[^>]*aria-hidden="true"/);
  assert.match(html, /<h2 id="mx-fh">Cache hit rate<\/h2>/);
  assert.match(html, /<b class="mx-big">45%<\/b> <span class="mx-verdict mx-v-bad"><span aria-hidden="true">✕<\/span> Bad<\/span>/);
  assert.match(html, /<dt>Bands<\/dt><dd>Good at least /);
  assert.match(html, /<div class="mx-why"><section class="why" id="why-panel"/, "Classic's Why? with its chart, Close and Compare");
  assert.match(html, /<ol class="mx-pms mx-pms-s" aria-label="Nearby: the view's key numbers">/);
  assert.equal(count(html, /data-act="why"/g), 4, "every key number stays a control");
  assert.match(html, /data-act="details" aria-expanded="false"[^>]*>Read the code · Show details</);
  assert.match(html, /<g class="mx-core mx-p-bad">/);
  assert.equal(count(html, /<g class="mx-near /g), 3, "the neighbours on the picture");
  const other = render("cost", { metric: "cost.byBranch" });
  assert.match(other, /mx-l3/);
  assert.match(other, /Not a key number of this view/);
  assert.match(other, /<g class="mx-core mx-p-unknown">/);
});

// @req UX-12 UI-14
test("Source facts and bands word every case: elite bands, two bands, none; no data; flat, rising and falling trends; a missing definition", () => {
  assert.match(matrixBands({ bands: { elite: 1, high: 2, medium: 3 }, direction: "lower", unit: "hours" }), /^Elite at most 1 h, high at most 2 h, medium at most 3 h; anything else is low\.$/);
  assert.match(matrixBands({ bands: { good: 0.8, ok: 0.5 }, direction: "higher", unit: "percent" }), /^Good at least 80%, worth a look at least 50%; anything else needs attention\.$/);
  assert.match(matrixBands(null), /no bands/);
  const m = { keyNumbers: [
    { id: "a", label: "A", display: "–", value: null, verdict: "unknown", trend: null },
    { id: "b", label: "B", display: "3", value: 3, verdict: "good", trend: { dir: "up", pct: 0.2 } },
    { id: "c", label: "C", display: "4", value: 4, verdict: "warn", trend: { dir: "down", pct: -0.5 } },
    { id: "d", label: "D", display: "5", value: 5, verdict: "unknown", trend: { dir: "flat", pct: 0 } },
  ] };
  const def = { name: "A <name>", definition: "d", formula: "f", direction: "neutral" };
  const a = matrixSourceFacts(m, def, "a");
  assert.match(a, /No trend: too few points/);
  assert.match(a, /No data yet in this range/);
  assert.match(a, /○<\/span> Read in context/);
  assert.match(a, /\(read in context\)/);
  assert.match(a, /A &lt;name&gt;/);
  assert.match(matrixSourceFacts(m, { ...def, direction: "higher" }, "b"), /Rising 20% over the range[^]*\(higher is better\)[^]*Measured from this range's data/);
  assert.match(matrixSourceFacts(m, def, "c"), /Falling 50% over the range/);
  assert.match(matrixSourceFacts(m, def, "c"), /▲<\/span> Needs a look/);
  assert.match(matrixSourceFacts(m, def, "d"), /<dd>Flat over the range<\/dd>/);
  const none = matrixSourceFacts(m, null, "zz");
  assert.match(none, /<h2 id="mx-fh">zz<\/h2>/);
  assert.match(none, /Its definition is still loading/);
  assert.match(none, /<code>–<\/code>/);
  assert.match(none, /<b class="mx-big">–<\/b> <span class="mx-verdict mx-v-unknown"><span aria-hidden="true">○<\/span> Not a key number of this view/);
});

// ---------- the Code ----------

// @req UX-12 UX-2 UI-9
test("Code: the details' sections as code blocks (each a button to it), the key numbers and the open Why? kept, back up and down to the Wire", () => {
  const html = render("cost", { details: true });
  assert.match(html, /mx-scene mx-l4/);
  assert.match(html, /<svg class="mx-code-map"[^>]*aria-hidden="true"/);
  for (const [k, l] of [["tokens", "Tokens and tasks"], ["ai", "AI effectiveness"], ["costprod", "Cost by product"]]) {
    assert.ok(html.includes(`data-mx-jump="v-${k}"><span class="mx-go-n" aria-hidden="true">`), k);
    assert.ok(html.includes(`<text class="mx-block-l"`) && html.includes(l), l);
  }
  assert.match(html, /<h2 id="mx-dh-cost">The code: Cost's series and tables<\/h2>/);
  assert.match(html, /data-act="details" aria-expanded="true"[^>]*>Back to the Operator · Hide details</);
  assert.match(html, /data-mx-to="5">Down to the Wire · the items</);
  assert.equal(count(html, /data-act="why"/g), 4);
  assert.ok(!html.includes('id="why-panel"'), "no Why? open, none shown");
  const withWhy = render("cost", { details: true, metric: "cost.perTask" });
  assert.match(withWhy, /Back to the Source · Hide details/);
  assert.match(withWhy, /<div class="mx-why"><section class="why" id="why-panel"/);
  assert.equal(matrixCodeMap({ details: { sections: [] } }).includes("mx-block"), false, "no sections, no blocks");
});

// ---------- the Wire: the real items ----------

// @req UX-12 UX-14
test("Wire items: read once per view, metric and scope through ctx.items; loading until they come, then drawn again; an error says so plainly", async () => {
  const calls: any[] = [];
  let redraws = 0;
  matrixWorld.page = { state: () => ({ range: "7d", project: "/p" }), rerender: () => { redraws++; } } as any;
  const load = (v: string, m: string | null) => { calls.push([v, m]); return Promise.resolve(ITEMS); };
  const e = matrixWireEntry("cost", null, load);
  assert.deepEqual(e, { status: "loading" });
  assert.equal(matrixWireEntry("cost", null, load), e, "one read, however often it is drawn");
  await new Promise((r) => setTimeout(r, 0));
  assert.deepEqual(calls, [["cost", null]]);
  assert.equal(e.status, "ok");
  assert.equal((e as any).list, ITEMS);
  assert.equal(redraws, 1);
  const bad = matrixWireEntry("code", "ci.criticalPath", () => Promise.reject(new Error("Wit isn't connected yet.")));
  await new Promise((r) => setTimeout(r, 0));
  assert.deepEqual(bad, { status: "error", error: "Wit isn't connected yet." });
  const odd = matrixWireEntry("code", null, () => Promise.reject("offline"));
  await new Promise((r) => setTimeout(r, 0));
  assert.equal((odd as any).error, "offline");
  const thrown = matrixWireEntry("setup", null, () => { throw new Error("boom"); });
  await new Promise((r) => setTimeout(r, 0));
  assert.equal((thrown as any).error, "boom", "a loader that throws is an error, not a crash");
  assert.deepEqual(matrixWireEntry("coach", null, undefined), { status: "error", error: "Wit isn't connected." }, "no loader: not connected");
  matrixWorld.page = { state: () => ({ range: "30d", project: "/p" }), rerender: () => {} } as any;
  matrixWireEntry("cost", null, load);
  matrixWireForget();
  matrixWireEntry("cost", null, load);
  await new Promise((r) => setTimeout(r, 0));
  assert.equal(calls.length, 3);
  matrixWorld.page = null;
  matrixWireEntry("improvements", null, load);
  await new Promise((r) => setTimeout(r, 0));
});

// @req UX-12 UI-14 UI-13
test("Wire table: title, count, columns and rows as a log, every cell escaped; one tab stop and a button per row; the selected row's card; more; empty, loading and error states", () => {
  const ok = matrixWireTable("cost", { status: "ok", list: ITEMS } as any);
  assert.match(ok, /<h2 id="mx-sh">Tasks<\/h2><p class="meta">2 items, 3 more\./);
  assert.match(ok, /<caption class="sr">Tasks<\/caption><thead><tr><th scope="col">When<\/th><th scope="col">Prompt<\/th><th scope="col">Cost<\/th><\/tr><\/thead>/);
  assert.ok(ok.includes("<td>fix the &lt;b&gt;parser&lt;/b&gt;</td>") && !ok.includes("<b>parser"), "cells are plain text, escaped");
  assert.match(ok, /<button type="button" class="mx-row" id="mx-row-0" data-mx-row="0" aria-pressed="false" tabindex="0">1\/2 10:00<\/button>/);
  assert.match(ok, /id="mx-row-1" data-mx-row="1" aria-pressed="false" tabindex="-1"/);
  assert.match(ok, /and 3 more not listed here/);
  assert.ok(!ok.includes("mx-row-card"));
  const sel = matrixWireTable("cost", { status: "ok", list: ITEMS } as any, 0);
  assert.match(sel, /<tr class="mx-tr mx-sel" aria-selected="true">/);
  assert.match(sel, /id="mx-row-0" data-mx-row="0" aria-pressed="true" tabindex="0"/);
  assert.match(sel, /<h3 id="mx-rh">Row 1 of 2<\/h3>[^]*<dt>Prompt<\/dt><dd>fix the &lt;b&gt;parser&lt;\/b&gt;<\/dd>[^]*<dt>Why it is here<\/dt><dd>ran on Opus<\/dd>[^]*<a class="btn mx-open-row" href="#cost\?session=s1&amp;details=1">Open it in its view<\/a>/);
  const plain = matrixWireTable("cost", { status: "ok", list: ITEMS } as any, 1);
  assert.match(plain, /id="mx-row-1" data-mx-row="1" aria-pressed="true" tabindex="0"/);
  assert.ok(!plain.includes("Why it is here") && !plain.includes("mx-open-row"), "no why, no link");
  assert.ok(!matrixWireTable("cost", { status: "ok", list: ITEMS } as any, 9).includes("mx-row-card"), "a row that is not there selects nothing");
  const one = matrixWireTable("cost", { status: "ok", list: { ...ITEMS, rows: [{ id: "x", cells: [] }], more: 0 } } as any, 0);
  assert.match(one, /1 item\. /);
  assert.ok(!one.includes("more not listed"));
  assert.match(one, /data-mx-row="0" aria-pressed="true" tabindex="0"><\/button><\/td><\/tr>/, "a row with no cells");
  assert.match(one, /<dt>When<\/dt><dd><\/dd>/);
  const evil = matrixWireTable("cost", { status: "ok", list: { title: "<img src=x>", columns: ['"><svg onload=1>'], rows: [{ id: "1", cells: ["<script>x</script>"], href: '"><b>', why: "<i>" }], more: 0 } } as any, 0);
  assert.ok(!/<img|<svg onload|<script|"><b>|<i>/.test(evil), evil);
  assert.match(matrixWireTable("cost", { status: "ok", list: { ...ITEMS, rows: [], more: 0 } } as any), /<h2 id="mx-sh">Tasks<\/h2><p class="mx-st-msg" role="status">Nothing here in this range: no tasks to list\.<\/p>/);
  assert.match(matrixWireTable("cost", { status: "ok", list: { title: "", columns: [], rows: [], more: 0 } } as any), /The wire<\/h2>[^]*no items to list/);
  const loading = matrixWireTable("cost", { status: "loading" } as any);
  assert.match(loading, /aria-busy="true"[^]*role="status">Reading the items behind these numbers…/);
  const err = matrixWireTable("cost", { status: "error", error: "Wit <isn't> connected" } as any);
  assert.match(err, /can't reach it \(an exported snapshot, or Wit isn't running\)/);
  assert.match(err, /Wit &lt;isn't&gt; connected/);
  assert.match(err, /<button type="button" class="btn" id="mx-retry" data-mx-retry="cost">Try again<\/button>/);
});

// @req UX-12 UX-14
test("Wire level in a page: the log picture and the table at alt=l5, the row from alt=l5:r1, and the items read afresh on each visit", async () => {
  const calls: string[] = [];
  const items = (v: string, m: string | null) => { calls.push(`${v}:${m}`); return Promise.resolve(ITEMS); };
  const first = render("cost", { alt: "l5", details: true, items });
  assert.match(first, /mx-scene mx-l5" data-mx-view="cost" data-mx-level="5" data-mx-cam="cost\|5\|"/);
  assert.match(first, /<svg class="mx-wire-map"/);
  assert.match(first, /Reading the items/);
  assert.match(first, /The items behind the numbers/);
  await new Promise((r) => setTimeout(r, 0));
  const ready = render("cost", { alt: "l5:r1", details: true, items, metric: "cost.perTask" });
  assert.match(ready, /data-mx-cam="cost\|5\|1"/);
  await new Promise((r) => setTimeout(r, 0));
  assert.equal(calls.length, 2, "a metric picks its own list");
  const again = render("cost", { alt: "l5:r1", details: true, items, metric: "cost.perTask" });
  assert.match(again, /Tasks: 2 items/);
  assert.match(again, /<h3 id="mx-rh">Row 2 of 2<\/h3>/);
  assert.equal(calls.length, 2, "a live re-render reads nothing again");
  render("cost", { details: true, items });
  render("cost", { alt: "l5", details: true, items, metric: "cost.perTask" });
  await new Promise((r) => setTimeout(r, 0));
  assert.equal(calls.length, 3, "leaving the Wire and coming back reads afresh");
  assert.match(render("cost", { alt: "l5", details: true }), /can't reach it/, "no ctx.items: not connected");
  const single = () => Promise.resolve({ ...ITEMS, rows: [ITEMS.rows[0]], more: 0 });
  render("code", { pic: "delivery", alt: "l5", details: true, items: single });
  await new Promise((r) => setTimeout(r, 0));
  assert.match(render("code", { pic: "delivery", alt: "l5", details: true, items: single }), /Tasks: 1 item</);
  assert.match(matrixWireMap(30), /^<svg class="mx-wire-map"/);
  assert.equal(count(matrixWireMap(30), /class="mx-wl"/g), 12, "at most a dozen lines");
  assert.equal(count(matrixWireMap(0), /class="mx-wl"/g), 0);
});

// ---------- the Construct and the Mainframe ----------

// @req UX-12
test("Construct: the shell's projects as nodes (name, sessions, which is open), the open one's health from the views read so far, the rest not read here", () => {
  const list = [{ root: "/w/alpha", sessions: 12 }, { root: "/w/beta", sessions: 1 }, { root: "/w/gamma" }];
  assert.deepEqual(matrixProjectsFrom(list, "/w/alpha"), [
    { root: "/w/alpha", name: "alpha", sessions: 12, current: true },
    { root: "/w/beta", name: "beta", sessions: 1, current: false },
    { root: "/w/gamma", name: "gamma", sessions: null, current: false },
  ]);
  assert.deepEqual(matrixProjectsFrom(undefined, null), []);
  // The open project is listed even with no transcripts yet, first.
  assert.deepEqual(matrixProjectsFrom([{ root: "/w/beta", sessions: 1 }], "/w/new"), [{ root: "/w/new", name: "new", sessions: null, current: true }, { root: "/w/beta", name: "beta", sessions: 1, current: false }]);
  matrixWorld.projects = matrixProjectsFrom(list, "/w/alpha");
  let p = matrixConstructPanel();
  assert.match(p, /<h2 id="mx-ph">Projects on this machine<\/h2>/);
  assert.match(p, /<button type="button" class="mx-go" data-mx-to="1" data-mx-project="\/w\/alpha" aria-current="true"><span class="mx-go-t">alpha<\/span><span class="mx-go-s">You are here · 12 sessions · Health not judged yet: visit its views<\/span>/);
  assert.match(p, /data-mx-project="\/w\/beta"><span class="mx-go-t">beta<\/span><span class="mx-go-s">1 session · Health not read from here: enter it to read it/);
  assert.match(p, /gamma<\/span><span class="mx-go-s">Health not read/);
  assert.ok(!p.includes("Only this project"), "several projects: no note");
  matrixRemember("cost", model("cost"));
  matrixRemember("code", model("code", { pic: "delivery" }));
  assert.deepEqual(matrixHealth(), { good: 2, judged: 5, regions: 2 });
  p = matrixConstructPanel();
  assert.match(p, /2 of 5 judged numbers good, across 2 views read/);
  matrixWorld.memo.clear();
  matrixRemember("code", model("code", { pic: "delivery" }));
  assert.match(matrixConstructPanel(), /2 of 3 judged numbers good, across 1 view read/);
  const html = render("cost", { alt: "l0" });
  assert.match(html, /mx-scene mx-l0" data-mx-view="cost" data-mx-level="0"/);
  assert.match(html, /<svg class="mx-construct"[^>]*aria-hidden="true"/);
  assert.equal(count(html, /<g class="mx-node/g), 3);
  assert.match(html, /<g class="mx-node mx-here" data-mx-project="\/w\/alpha">[^]*?<rect class="mx-cell mx-on"/);
  assert.match(html, /data-mx-project="\/w\/beta">[^]*?<rect class="mx-cells-none"/);
  assert.match(html, /3 projects on this machine/);
  assert.ok(!html.includes('class="details"'));
});

// @req UX-12
test("Construct with only this project: one node, a plain note, and the Construct even before the view's numbers load", () => {
  const p = matrixConstructPanel();
  assert.match(p, /<button type="button" class="mx-go" data-mx-to="1" aria-current="true"><span class="mx-go-t">This project<\/span>/);
  assert.match(p, /Only this project is listed here/);
  const loading = render("cost", { alt: "l0" }, {});
  assert.match(loading, /mx-l0/);
  assert.match(loading, /1 project on this machine/);
  assert.ok(!loading.includes("mx-acquire"), "the Construct needs no numbers");
  matrixWorld.projects = Array.from({ length: 15 }, (_, i) => ({ root: `/p${i}`, name: `p${i}`, sessions: i, current: i === 0 }));
  assert.equal(count(render("cost", { alt: "l0" }), /<g class="mx-node/g), 12, "at most a dozen nodes in the picture");
  assert.equal(count(matrixConstructPanel(), /<li class="mx-card mx-proj/g), 15, "every one in the list");
  assert.deepEqual(matrixNodePlace(0, 1), { x: 320, y: 236 });
  assert.ok(matrixNodePlace(1, 2).y > matrixNodePlace(0, 2).y, "alternately nearer");
  assert.ok(matrixNodePlace(0, 12).x >= 40 && matrixNodePlace(11, 12).x <= 600, "inside the picture");
});

// @req UX-12 UX-7
test("Mainframe: every view as a grid of terminals, a signal bar per step of how much each needs a look, each a button with glyph, word and headline (or its question)", () => {
  matrixRemember("coach", model("coach"));
  const html = render("cost", { alt: "l1" });
  assert.match(html, /mx-scene mx-l1/);
  assert.match(html, /<svg class="mx-mainframe"[^>]*aria-hidden="true"/);
  assert.equal(count(html, /<g class="mx-term /g), VIEWS.length);
  assert.match(html, /viewBox="0 0 800 440"/, "two rows of terminals for ten views, the picture as tall as they need");
  assert.match(html, /Seven views, seven terminals/, "Setup is a Practices View and Flow a Code View now (2.16)");
  assert.match(matrixMainframePanel("cost", model("cost")), /<h2 id="mx-ch">The project's seven views<\/h2>/, "the list's heading counts them too");
  assert.match(html, /<g class="mx-term mx-t-bad mx-here" data-mx-focus="cost">/, "the open view, live");
  assert.match(html, /<g class="mx-term mx-t-bad" data-mx-focus="coach">/, "a view read before");
  assert.match(html, /<g class="mx-term mx-t-unknown mx-unread" data-mx-focus="code">/, "not read yet");
  assert.equal(count(html, /<rect class="mx-bar"/g), 4 + 4 + (VIEWS.length - 2) * 1, "a bar per step of how much it needs a look");
  const panel = matrixMainframePanel("cost", model("cost"));
  assert.match(panel, /<button type="button" class="mx-go" data-mx-to="2" data-mx-focus="cost" aria-current="true"><span class="mx-go-t"><span class="mx-mark" aria-hidden="true">✕<\/span>Cost <span class="mx-go-v">Bad<\/span><\/span><span class="mx-go-s">Spend: cache hit rate/);
  assert.match(panel, /data-mx-focus="code"><span class="mx-go-t"><span class="mx-mark" aria-hidden="true">○<\/span>Code <span class="mx-go-v">Not read yet<\/span><\/span><span class="mx-go-s">How is the code put together, is it tested, and where is it tangled\?<\/span>/);
  // The Code terminal stands for the tab: each View is remembered under its own key, the worst one shown.
  const tests = model("code", { pic: "tests" });
  const calm = { ...model("code"), keyNumbers: model("code").keyNumbers.map((k: any) => ({ ...k, verdict: "good" })) };
  matrixRemember("code", calm);
  assert.ok(matrixWorld.memo.has("|code:map") && !matrixWorld.memo.has("|code"), "kept under code:map");
  assert.match(matrixMainframePanel("cost", model("cost")), /Code <span class="mx-go-v">Good<\/span>/, "the Map alone");
  matrixRemember("code", tests);
  assert.ok(matrixWorld.memo.has("|code:tests"));
  const esc = (x: string) => x.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  assert.match(matrixMainframePanel("cost", model("cost")), new RegExp(`Code <span class="mx-go-v">Bad</span></span><span class="mx-go-s">${esc(tests.headline)}</span>`), "Tests' bad signal outranks the Map's good ones");
  // Setup's terminal is Practices' now (2.16): its Tools View is remembered under its own key, as Code's are.
  matrixRemember("practices", model("practices", { pic: "tools" }));
  assert.ok(matrixWorld.memo.has("|practices:tools"));
  assert.doesNotMatch(matrixMainframePanel("cost", model("cost")), /Practices <span class="mx-go-v">Not read yet/, "a Practices View read stands for the tab");
  matrixWorld.memo.clear();
  assert.match(matrixMainframePanel("cost", model("cost", {}, {})), /Cost <span class="mx-go-v">Not read yet/, "the open view still loading");
  assert.equal(matrixWorst([]), "unknown");
  assert.equal(matrixWorst([{ verdict: "good" }, { verdict: "warn" }, { verdict: "unknown" }]), "warn");
});

// ---------- the frame, loading and the Glossary ----------

// @req UX-2 UI-13
test("the frame: a numbers level still loading shows the decoding overlay over Classic's skeleton; the Glossary is Classic's; every view at every state renders", () => {
  assert.equal(P.present("cost", model("cost", {}, {}), {}), null);
  assert.equal(P.present("glossary", viewModel("glossary", DATA, { defs: DEFS }), {}), null);
  const loading = presentView(P, "cost", {}, DEFS, {});
  assert.match(loading, /^<section class="mx-scene mx-l2" data-mx-view="cost" data-mx-level="2" data-mx-cam="cost\|2\|" aria-labelledby="mx-status-cost">/, "no first key number while loading");
  assert.match(loading, /<div class="mx-acquire" aria-hidden="true">[^]*Decoding the signal…[^]*skel/);
  assert.match(P.frame("glossary", "<p>x</p>", { view: "glossary" }, { loading: false, keyNumbers: [], why: { metric: null } }), /mx-l2" data-mx-view="glossary"[^]*<p>x<\/p>/);
  for (const v of SUMMARY_VIEWS) for (const { s, data } of states(v)) for (const alt of [null, "l0", "l1", "l5"]) assert.match(presentView(P, v, data, DEFS, { ...s, alt }), /^<section class="mx-scene mx-l[0-5]" data-mx-view=/, `${v} ${alt}`);
});

// @req UX-12 UX-9 PRIV-5
test("no level asks another host for anything, and every picture at every level is aria-hidden with its text beside it", () => {
  const fetches = /\b(?:src|srcset)\s*=|<(?:link|script|iframe|img|image)\b|@import|url\(\s*["']?(?!#)/i;
  matrixWorld.projects = [{ root: "/a", name: "a", sessions: 1, current: true }, { root: "/b", name: "b", sessions: 2, current: false }];
  for (const [s, picture] of [[{ alt: "l0" }, "mx-construct"], [{ alt: "l1" }, "mx-mainframe"], [{}, "mx-signal"], [{ metric: "cost.perTask" }, "mx-source-map"], [{ details: true }, "mx-code-map"], [{ alt: "l5", details: true }, "mx-wire-map"]] as const) {
    const html = render("cost", s);
    assert.ok(!fetches.test(html), JSON.stringify(s));
    for (const t of tags(html).filter((x) => x.name === "svg")) assert.ok(t.hidden, `${picture}: every svg is a picture`);
    assert.ok(html.includes(`<svg class="${picture}"`), picture);
    assert.match(html, /<div class="mx-panels">/);
  }
});

// ---------- the wiring: mount, on a stand-in DOM built from Matrix's own html ----------

type El = any;
const VOIDS = new Set(["path", "circle", "rect", "line", "ellipse", "stop", "br", "input", "img"]);
function makeDoc() {
  const listeners: Record<string, Function[]> = {};
  const anims: { el: El; kf: any[]; opt: any; ret: any }[] = [];
  const doc: any = { activeElement: null, listeners, anims };
  const camel = (s: string) => s.replace(/-([a-z])/g, (_, c) => c.toUpperCase());
  const mk = (tag: string, attrs: Record<string, string> = {}): El => {
    const el: El = {
      tagName: tag.toUpperCase(), attrs: { ...attrs }, children: [] as El[], parent: null, text: "",
      style: { transform: "", transformOrigin: "", props: {} as Record<string, string>, setProperty(k: string, v: string) { this.props[k] = v; } },
      get id() { return this.attrs.id ?? ""; }, set id(v: string) { this.attrs.id = v; },
      get className() { return this.attrs.class ?? ""; }, set className(v: string) { this.attrs.class = v; },
      get dataset() { return Object.fromEntries(Object.entries(this.attrs as Record<string, string>).filter(([k]) => k.startsWith("data-")).map(([k, v]) => [camel(k.slice(5)), v])); },
      get tabIndex() { return Number(this.attrs.tabindex ?? -1); }, set tabIndex(v: number) { this.attrs.tabindex = String(v); },
      get hidden() { return "hidden" in this.attrs; },
      get firstChild() { return { textContent: this.text }; },
      get textContent() { return this.text; }, set textContent(v: string) { this.text = v; },
      get options() { return this.children.filter((c: El) => c.tagName === "OPTION").map((c: El) => ({ value: c.attrs.value, textContent: c.text, selected: "selected" in c.attrs })); },
      get value() { return this.attrs.value ?? this.options.find((o: any) => o.selected)?.value; }, set value(v: string) { this.attrs.value = v; },
      classList: null as any,
      setAttribute(k: string, v: string) { this.attrs[k] = v; },
      getAttribute(k: string) { return this.attrs[k] ?? null; },
      matches(sel: string) { return sel.split(",").some((s) => matchOne(this, s.trim())); },
      closest(sel: string) { let e: El = this; while (e) { if (e.matches?.(sel)) return e; e = e.parent; } return null; },
      querySelectorAll(sel: string) { const out: El[] = []; const walk = (e: El) => { for (const c of e.children) { if (c.matches(sel)) out.push(c); walk(c); } }; walk(this); return out; },
      querySelector(sel: string) { return this.querySelectorAll(sel)[0] ?? null; },
      appendChild(c: El) { c.parent?.children.splice(c.parent.children.indexOf(c), 1); c.parent = this; this.children.push(c); doc.mutated = true; return c; },
      remove() { if (this.parent) { this.parent.children.splice(this.parent.children.indexOf(this), 1); this.parent = null; } },
      getBoundingClientRect: () => ({ left: 0, top: 0, width: 800, height: 400 }),
      animate(kf: any[], opt: any) { const ret: any = { onfinish: null }; anims.push({ el, kf, opt, ret }); return ret; },
      focus() { doc.activeElement = el; },
      scrollIntoView(o: any) { doc.scrolled = [el.id, o]; },
      dispatchEvent(e: any) { doc.dispatched = [el.id, e.type]; },
    };
    el.classList = { add: (c: string) => { const s = new Set(el.className.split(" ").filter(Boolean)); s.add(c); el.className = [...s].join(" "); }, remove: (c: string) => { el.className = el.className.split(" ").filter((x: string) => x && x !== c).join(" "); }, contains: (c: string) => el.className.split(" ").includes(c) };
    return el;
  };
  const matchOne = (el: El, sel: string) => {
    const m = /^([a-z]+)?((?:[.#][\w-]+|\[[\w-]+(?:="[^"]*")?\])*)$/i.exec(sel);
    if (!m) throw new Error(`selector ${sel}`);
    if (m[1] && el.tagName !== m[1].toUpperCase()) return false;
    for (const [, kind, name, val] of m[2]!.matchAll(/([.#[])([\w-]+)(?:="([^"]*)")?\]?/g)) {
      if (kind === "." && !el.className.split(" ").includes(name)) return false;
      if (kind === "#" && el.id !== name) return false;
      if (kind === "[" && (!(name! in el.attrs) || (val !== undefined && el.attrs[name!] !== val))) return false;
    }
    return true;
  };
  const parse = (html: string, into: El) => {
    let cur = into;
    for (const m of html.matchAll(/<(\/?)([a-zA-Z][\w-]*)((?:"[^"]*"|[^">])*)>|([^<]+)/g)) {
      if (m[4]) { cur.text += m[4]; continue; }
      if (m[1]) { cur = cur.parent ?? into; continue; }
      const attrs: Record<string, string> = {};
      for (const a of m[3]!.matchAll(/([\w-:]+)(?:="([^"]*)")?/g)) attrs[a[1]!] = (a[2] ?? "").replace(/&quot;/g, '"').replace(/&amp;/g, "&");
      const el = mk(m[2]!, attrs);
      el.parent = cur;
      cur.children.push(el);
      if (!VOIDS.has(m[2]!.toLowerCase()) && !m[3]!.trimEnd().endsWith("/")) cur = el;
    }
  };
  doc.body = mk("body");
  doc.documentElement = mk("html");
  const main = mk("main", { id: "main" });
  doc.body.appendChild(main);
  doc.main = main;
  doc.createElement = (t: string) => mk(t);
  doc.getElementById = (id: string) => doc.body.querySelector(`#${id}`);
  doc.querySelector = (s: string) => doc.body.querySelector(s);
  doc.querySelectorAll = (s: string) => doc.body.querySelectorAll(s);
  doc.addEventListener = (k: string, f: Function) => (listeners[k] ??= []).push(f);
  doc.removeEventListener = (k: string, f: Function) => { listeners[k] = (listeners[k] ?? []).filter((g) => g !== f); };
  doc.fire = (k: string, e: any) => { for (const f of listeners[k] ?? []) f(e); };
  doc.show = (html: string) => { main.children = []; parse(html, main); };
  doc.add = (html: string) => parse(html, doc.body);
  doc.find = (sel: string) => doc.body.querySelector(sel);
  doc.live = () => Object.values(listeners).reduce((n, fs) => n + fs.length, 0);
  return doc;
}
function makeWin(reduce = false) {
  const observers: { cb: Function; target: any; on: boolean }[] = [];
  const timers: Function[] = [];
  const win: any = {
    observers, timers, reduce,
    matchMedia: () => ({ matches: win.reduce }),
    Event: class { type: string; constructor(t: string) { this.type = t; } },
    MutationObserver: class { cb: Function; rec: any; constructor(cb: Function) { this.cb = cb; this.rec = { cb, target: null, on: false }; observers.push(this.rec); } observe(t: any) { this.rec.target = t; this.rec.on = true; } disconnect() { this.rec.on = false; } },
    setTimeout: (f: Function) => { timers.push(f); return timers.length; },
    mutate: () => { for (const o of observers) if (o.on) o.cb([]); },
  };
  return win;
}
function makePage(st: Record<string, any>) {
  const gos: any[] = [];
  let rerenders = 0;
  const sets: string[] = [];
  const proj: { list: { root: string; sessions?: number }[]; current: string | null } = { list: [], current: null };
  const page = { gos, sets, proj, get rerenders() { return rerenders; }, st, state: () => st, go: (p: any) => { gos.push(p); Object.assign(st, p); }, rerender: () => { rerenders++; }, items: () => Promise.resolve(ITEMS), projects: () => proj, setProject: (root: string) => { sets.push(root); proj.current = root; } };
  return page;
}
const draw = (doc: any, win: any, view: string, s: Record<string, any>) => { doc.show(render(view, s)); win.mutate(); };
const ev = (target: any, more: Record<string, any> = {}) => ({ target, clientX: 600, clientY: 200, button: 0, detail: 1, deltaY: 0, deltaMode: 0, ctrlKey: false, metaKey: false, altKey: false, preventDefault() { this.prevented = true; }, stopPropagation() {}, ...more }) as any;

// @req UX-12 UX-4 UI-13
test("mount: an announcer and its listeners while Matrix is shown; reading the shell's projects; disposing removes every listener, observer and the announcer", () => {
  const doc = makeDoc();
  const win = makeWin();
  const page = makePage({ view: "cost" });
  Object.assign(page.proj, { list: [{ root: "/w/a", sessions: 2 }, { root: "/w/b", sessions: 1 }], current: "/w/a" });
  draw(doc, win, "cost", { alt: "l0" });
  const dispose = matrixMount(doc, win, page as any);
  assert.equal(matrixWorld.page, page);
  assert.deepEqual(matrixWorld.projects.map((p) => p.name), ["a", "b"]);
  assert.equal(page.rerenders, 1, "at the Construct, the nodes are drawn again with the projects");
  const say = doc.getElementById("mx-announce");
  assert.equal(say.getAttribute("role"), "status");
  assert.equal(say.className, "sr");
  assert.equal(doc.live(), 8, "no canvas context here: no rain listeners");
  assert.equal(win.observers.filter((o: any) => o.on).length, 1, "the page: the shell's projects are read each time it draws");
  draw(doc, win, "cost", {});
  assert.equal(page.rerenders, 1, "same projects: no redraw");
  page.proj.current = "/w/b";
  win.mutate();
  assert.equal(page.rerenders, 2, "another project open: drawn again at any level");
  assert.equal(matrixWorld.projects.find((x: any) => x.current)?.name, "b");
  dispose();
  assert.equal(doc.live(), 0);
  assert.equal(win.observers.filter((o: any) => o.on).length, 0);
  assert.equal(doc.getElementById("mx-announce"), null);
  assert.equal(matrixWorld.page, null);
});

// @req UX-12 UX-4 UX-7
test("mount starts the rain behind the page and stops it on dispose", () => {
  const doc = makeDoc();
  const win = makeWin(true);
  const g = fakeCtx();
  const mk = doc.createElement;
  doc.createElement = (t: string) => { const el = mk(t); if (t === "canvas") el.getContext = () => g; return el; };
  Object.assign(win, { innerWidth: 40, innerHeight: 40, getComputedStyle: () => ({ getPropertyValue: () => "#0f0" }), requestAnimationFrame: () => 1, cancelAnimationFrame: () => {}, addEventListener: () => {}, removeEventListener: () => {} });
  const dispose = matrixMount(doc, win, makePage({}) as any);
  assert.ok(doc.getElementById("mx-rain"), "the canvas is in the page");
  assert.equal(doc.getElementById("mx-rain").getAttribute("data-mx-rain"), "paused", "reduced motion: still");
  dispose();
  assert.equal(doc.getElementById("mx-rain"), null);
});

// @req UX-12 UX-4
test("mount with no projects listed or #main: the body is watched, no nodes", () => {
  const doc = makeDoc();
  doc.main.attrs.id = "elsewhere";
  const win = makeWin();
  const dispose = matrixMount(doc, win, makePage({}) as any);
  assert.deepEqual(matrixWorld.projects, []);
  assert.equal(win.observers[0].target, doc.body);
  win.mutate();
  dispose();
});

// @req UX-12 UI-13
test("mount: every button goes by the URL (the pills, gauge, breadcrumb, a terminal, a project), pans the picture, jumps to a section, selects a row and retries", () => {
  const doc = makeDoc();
  const win = makeWin(true);
  const page = makePage({ view: "cost", metric: null, alt: null });
  Object.assign(page.proj, { list: [{ root: "/w/a" }, { root: "/w/b" }], current: "/w/a" });
  const dispose = matrixMount(doc, win, page as any);
  draw(doc, win, "cost", {});
  const click = (sel: string, more = {}) => doc.fire("click", ev(doc.find(sel), more));
  click("#mx-red");
  assert.deepEqual(page.gos.pop(), { view: "cost", alt: null, metric: "tokens.cacheHitRate", details: false }, "the red pill opens the number that most needs a look");
  click("#mx-blue");
  assert.deepEqual(page.gos.pop(), { alt: "l1", metric: null, details: false });
  click('.mx-rung-b[data-mx-to="5"]');
  assert.deepEqual(page.gos.pop(), { view: "cost", alt: "l5", details: true });
  click('.mx-rung-b[data-mx-to="2"]');
  assert.deepEqual(page.gos.pop(), { view: "cost", alt: null, metric: null, details: false });
  click('g[data-mx-focus="cost.perTask"]');
  assert.deepEqual(page.gos.pop(), { view: "cost", alt: null, metric: "cost.perTask", details: false });
  click("#mx-pan-r");
  assert.equal(matrixCamOf("cost|2|").x, -48);
  assert.equal(doc.find(".mx-layer").style.transform, "translate(-48px,0px) scale(1)");
  assert.equal(doc.find(".mx-gauge-at").style.props["--mx-at"], "33.33%");
  click("#mx-pan-u");
  assert.equal(matrixCamOf("cost|2|").y, 32, "held to the pan limit");
  const before = page.gos.length;
  click(".mx-loc");
  doc.fire("click", ev(doc.body));
  doc.fire("click", ev({ closest: () => null }));
  assert.equal(page.gos.length, before);
  // Below the Operator the blue pill goes straight back to the summary.
  draw(doc, win, "cost", { details: true, metric: "cost.perTask" });
  click("#mx-blue");
  assert.deepEqual(page.gos.pop(), { view: "cost", alt: null, metric: null, details: false });
  page.st.metric = null;
  // Mainframe: a terminal's button goes into it.
  page.st.alt = "l1";
  draw(doc, win, "cost", { alt: "l1" });
  click('.mx-go[data-mx-focus="coach"]');
  assert.deepEqual(page.gos.pop(), { view: "coach", alt: null, metric: null, details: false });
  click('g[data-mx-focus="code"]');
  assert.deepEqual(page.gos.pop(), { view: "code", alt: null, metric: null, details: false }, "a terminal in the picture");
  click('.mx-crumb[data-mx-to="0"]');
  assert.deepEqual(page.gos.pop(), { alt: "l0", metric: null, details: false });
  // Construct: another project switches the shell's project first, then goes in.
  draw(doc, win, "cost", { alt: "l0" });
  click('.mx-go[data-mx-project="/w/b"]');
  assert.deepEqual(page.sets, ["/w/b"]);
  assert.deepEqual(page.gos.pop(), { alt: "l1", metric: null, details: false });
  page.sets.length = 0;
  page.proj.current = "/w/a";
  click('.mx-go[data-mx-project="/w/a"]');
  assert.deepEqual(page.sets, [], "the open project: no switch");
  click('g[data-mx-project="/w/b"]');
  assert.deepEqual(page.sets, ["/w/b"], "a node in the picture too");
  // Source: a neighbouring node opens that metric instead.
  page.st.alt = null;
  draw(doc, win, "cost", { metric: "tokens.cacheHitRate" });
  click('g[data-mx-focus="cost.perTask"]');
  assert.deepEqual(page.gos.pop(), { view: "cost", alt: null, metric: "cost.perTask", details: false });
  // Code: a section button scrolls to it.
  draw(doc, win, "cost", { details: true });
  doc.add('<div id="v-ai"></div>');
  click('[data-mx-jump="v-ai"]');
  assert.deepEqual(doc.scrolled, ["v-ai", { block: "start", behavior: "auto" }], "reduced motion: no smooth scroll");
  win.reduce = false;
  click('[data-mx-jump="v-ai"]');
  assert.equal(doc.scrolled[1].behavior, "smooth");
  click('[data-mx-jump="v-tokens"]');
  // Wire: selecting a row keeps it in the URL; again deselects; Try again forgets the items and redraws.
  page.st.alt = "l5";
  draw(doc, win, "cost", { alt: "l5", details: true });
  matrixWorld.wire.set("x", { status: "ok" } as any);
  const r0 = page.rerenders;
  click("#mx-retry");
  assert.equal(matrixWorld.wire.size, 0);
  assert.equal(page.rerenders, r0 + 1);
  doc.show(matrixWireTable("cost", { status: "ok", list: ITEMS } as any).replace("<section", '<section class="mx-scene" data-mx-view="cost" data-mx-level="5" data-mx-cam="cost|5|"><div').replace(/<\/section>$/, "</div></section>"));
  click('[data-mx-row="1"]');
  assert.deepEqual(page.gos.pop(), { alt: "l5:r1" });
  click('[data-mx-row="1"]');
  assert.deepEqual(page.gos.pop(), { alt: "l5" }, "the selected row again: deselected");
  page.st.alt = null;
  draw(doc, win, "glossary", {});
  dispose();
});

// @req UX-12 UI-13
test("mount: the wheel zooms within a level about the pointer and past its end goes deeper (towards the signal under it); a pinch is a wheel with ctrl; ends hold", () => {
  const doc = makeDoc();
  const win = makeWin(true);
  const page = makePage({ view: "cost", metric: null, alt: null });
  const dispose = matrixMount(doc, win, page as any);
  draw(doc, win, "cost", {});
  const stage = doc.find(".mx-stage");
  const wheel = (target: any, dy: number, more = {}) => { const e = ev(target, { deltaY: dy, ...more }); doc.fire("wheel", e); return e; };
  const e1 = wheel(stage, -100);
  assert.ok(e1.prevented, "the page does not scroll under the picture");
  const cam = matrixCamOf("cost|2|");
  assert.ok(Math.abs(cam.f - 0.25) < 1e-9);
  assert.ok(cam.x < 0, "anchored right of centre");
  assert.match(doc.find(".mx-layer").style.transform, /scale\(1\.26\)/);
  assert.ok(!wheel(doc.find(".mx-panels"), -100).prevented);
  assert.ok(!wheel(doc.body, -100).prevented);
  wheel(doc.find('g[data-mx-focus="cost.perTask"]'), -400);
  assert.deepEqual(page.gos.pop(), { view: "cost", alt: null, metric: "cost.perTask", details: false });
  assert.ok(matrixCamOf("cost|2|").lock > Date.now(), "a flick does not skip two levels");
  assert.equal(matrixCamOf("cost|2|").f, 0);
  matrixWorld.cams.clear();
  page.st.metric = null;
  wheel(stage, -40, { ctrlKey: true, deltaMode: 1 });
  assert.deepEqual(page.gos.pop(), { view: "cost", alt: null, metric: "tokens.cacheHitRate", details: false });
  matrixWorld.cams.clear();
  wheel(doc.find('g[data-mx-focus="cost.perTask"]'), 100);
  assert.deepEqual(page.gos.pop(), { alt: "l1", metric: null, details: false });
  matrixWorld.cams.clear();
  draw(doc, win, "cost", { alt: "l0" });
  const n = page.gos.length;
  wheel(doc.find(".mx-stage"), 300);
  draw(doc, win, "cost", { alt: "l5", details: true });
  wheel(doc.find(".mx-stage"), -900);
  wheel(doc.find(".mx-stage"), -900);
  assert.equal(page.gos.length, n);
  dispose();
});

// @req UX-12 UI-13
test("mount: dragging pans the picture within its limits and the click that ends a drag is swallowed; a short drag is a click; double-click goes in at the pointer", () => {
  const doc = makeDoc();
  const win = makeWin(true);
  const page = makePage({ view: "cost", metric: null, alt: null });
  const dispose = matrixMount(doc, win, page as any);
  draw(doc, win, "cost", {});
  const stage = doc.find(".mx-stage");
  doc.fire("pointerdown", ev(doc.find(".mx-loc")));
  doc.fire("pointerdown", ev(stage, { button: 2 }));
  doc.fire("pointerdown", ev(doc.body));
  doc.fire("pointermove", ev(stage, { clientX: 700 }));
  doc.fire("pointerup", ev(stage));
  assert.deepEqual(matrixCamOf("cost|2|"), matrixCamRest(), "not on the picture, not the main button, no drag: nothing");
  doc.fire("pointerdown", ev(stage, { clientX: 600, clientY: 200 }));
  doc.fire("pointermove", ev(stage, { clientX: 602, clientY: 201 }));
  assert.deepEqual(matrixCamOf("cost|2|"), matrixCamRest(), "under 5 px is not a drag yet");
  doc.fire("pointermove", ev(stage, { clientX: 630, clientY: 190 }));
  assert.deepEqual([matrixCamOf("cost|2|").x, matrixCamOf("cost|2|").y], [30, -10]);
  assert.ok(doc.find(".mx-scene").classList.contains("mx-dragging"));
  doc.fire("pointermove", ev(stage, { clientX: 2000, clientY: 200 }));
  assert.equal(matrixCamOf("cost|2|").x, 64, "held to the limit");
  doc.fire("pointerup", ev(stage));
  assert.ok(!doc.find(".mx-scene").classList.contains("mx-dragging"));
  const swallowed = ev(doc.find('g[data-mx-focus="cost.perTask"]'));
  doc.fire("click", swallowed);
  assert.ok(swallowed.prevented);
  assert.equal(page.gos.length, 0, "the click that ends a drag does not go anywhere");
  win.timers.shift()();
  doc.fire("pointerdown", ev(stage));
  doc.fire("pointercancel", ev(stage));
  doc.fire("click", ev(doc.find('g[data-mx-focus="cost.perTask"]')));
  assert.equal(page.gos.length, 1);
  page.gos.length = 0;
  page.st.metric = null;
  doc.fire("dblclick", ev(stage));
  assert.deepEqual(page.gos.pop(), { view: "cost", alt: null, metric: "tokens.cacheHitRate", details: false });
  doc.fire("dblclick", ev(doc.find(".mx-loc")));
  doc.fire("dblclick", ev(doc.body));
  assert.equal(page.gos.length, 0, "not on the picture");
  matrixWorld.cams.set("cost|2|", { ...matrixCamRest(), lock: Date.now() + 10_000 });
  doc.fire("dblclick", ev(stage));
  assert.equal(page.gos.length, 0, "just gone: locked");
  Object.assign(page.proj, { list: [{ root: "/w/a" }, { root: "/w/b" }], current: "/w/a" });
  matrixWorld.projects = matrixProjectsFrom(page.proj.list, "/w/a");
  draw(doc, win, "cost", { alt: "l0" });
  doc.fire("dblclick", ev(doc.find('g[data-mx-project="/w/b"]')));
  assert.deepEqual(page.sets, ["/w/b"]);
  dispose();
});

// @req UX-12 UI-13 UX-4
test("mount by keyboard: + − Enter and the arrows on the focused picture; Esc and Backspace go up from anywhere in the scene; arrows walk the Wire's rows", () => {
  const doc = makeDoc();
  const win = makeWin(true);
  doc.add('<div id="pop-wrap" hidden></div>');
  const page = makePage({ view: "cost", metric: null, alt: null });
  const dispose = matrixMount(doc, win, page as any);
  draw(doc, win, "cost", {});
  const stage = doc.find(".mx-stage");
  const key = (target: any, k: string, more = {}) => { const e = ev(target, { key: k, ...more }); doc.fire("keydown", e); return e; };
  assert.ok(key(stage, "Enter").prevented);
  assert.deepEqual(page.gos.pop(), { view: "cost", alt: null, metric: "tokens.cacheHitRate", details: false });
  key(stage, "+");
  key(stage, "=");
  assert.equal(page.gos.length, 2);
  key(stage, "-");
  key(stage, "_");
  assert.deepEqual(page.gos.splice(0), [...Array(2).fill({ view: "cost", alt: null, metric: "tokens.cacheHitRate", details: false }), ...Array(2).fill({ alt: "l1", metric: null, details: false })]);
  assert.ok(key(stage, "ArrowLeft").prevented);
  assert.equal(matrixCamOf("cost|2|").x, 48);
  key(stage, "ArrowDown");
  assert.equal(matrixCamOf("cost|2|").y, -32);
  assert.ok(key(doc.find('button[data-act="why"]'), "Escape").prevented);
  assert.deepEqual(page.gos.pop(), { alt: "l1", metric: null, details: false });
  key(stage, "Backspace");
  assert.equal(page.gos.length, 1);
  page.gos.length = 0;
  key(stage, "x");
  key(stage, "+", { ctrlKey: true });
  key(stage, "Escape", { metaKey: true });
  key(stage, "Escape", { altKey: true });
  key({ ...stage, tagName: "INPUT", closest: (s: string) => stage.closest(s) }, "Escape");
  key(doc.body, "Escape");
  key(doc.find('button[data-act="why"]'), "+");
  key(doc.find('button[data-act="why"]'), "ArrowLeft");
  doc.getElementById("pop-wrap").attrs = { id: "pop-wrap" };
  key(stage, "Escape");
  assert.equal(page.gos.length, 0);
  doc.getElementById("pop-wrap").attrs.hidden = "";
  draw(doc, win, "cost", { alt: "l0" });
  assert.ok(!key(doc.find(".mx-stage"), "Escape").prevented);
  assert.ok(!key(doc.find(".mx-stage"), "-").prevented);
  doc.show(matrixWireTable("cost", { status: "ok", list: { ...ITEMS, rows: [...ITEMS.rows, { id: "c", cells: ["x"] }] } } as any));
  const rows = doc.body.querySelectorAll("[data-mx-row]");
  assert.ok(key(rows[0], "ArrowDown").prevented);
  assert.equal(doc.activeElement, rows[1]);
  assert.deepEqual(rows.map((r: any) => r.tabIndex), [-1, 0, -1]);
  key(rows[1], "End");
  assert.equal(doc.activeElement, rows[2]);
  key(rows[2], "ArrowDown");
  assert.equal(doc.activeElement, rows[2], "held at the end");
  key(rows[2], "Home");
  assert.equal(doc.activeElement, rows[0]);
  key(rows[0], "ArrowUp");
  assert.equal(doc.activeElement, rows[0]);
  assert.ok(!key(rows[0], "PageDown").prevented);
  dispose();
});

// @req UX-12 UX-7 UI-13
test("mount: a change of level is announced and dissolves from the point you chose (in grows, out shrinks, a curtain of glyphs between); the same level redrawn does nothing; reduced motion jumps", () => {
  const doc = makeDoc();
  const win = makeWin(false);
  const page = makePage({ view: "cost", metric: null, alt: null });
  const dispose = matrixMount(doc, win, page as any);
  draw(doc, win, "cost", { metric: "cost.perTask" });
  assert.equal(doc.anims.length, 0, "the first draw does not move");
  assert.equal(doc.getElementById("mx-announce").text, "");
  draw(doc, win, "cost", { metric: "cost.perTask" });
  assert.equal(doc.anims.length, 0, "a live re-render at the same level does not move");
  doc.fire("click", ev(doc.find('g[data-mx-focus="tokens.cacheHitRate"]')));
  draw(doc, win, "cost", { metric: "tokens.cacheHitRate" });
  assert.equal(doc.anims.length, 0, "a neighbour at the same level: no transition");
  doc.fire("click", ev(doc.find("#mx-red")));
  draw(doc, win, "cost", { metric: "tokens.cacheHitRate", details: true });
  assert.equal(doc.getElementById("mx-announce").text, "Depth: Code, Cost");
  const [ghost, incoming, curtain, panels] = doc.anims;
  assert.ok(ghost.el.classList.contains("mx-ghost"));
  assert.equal(ghost.el.getAttribute("aria-hidden"), "true");
  assert.equal(ghost.el.parent, doc.find(".mx-stage"), "the old picture dissolves inside the new stage");
  assert.equal(ghost.el.style.transformOrigin, "50% 50%", "a button: about the centre");
  assert.match(ghost.kf[1].transform, /scale\(2\.4\)$/, "going in, the old picture grows");
  assert.equal(ghost.kf[1].opacity, 0);
  assert.match(ghost.kf[1].filter, /blur/);
  assert.match(incoming.kf[0].transform, /scale\(0\.5\)$/, "and the new one comes up from small");
  assert.equal(incoming.el, doc.find(".mx-layer"));
  assert.ok(curtain.el.classList.contains("mx-curtain"));
  assert.equal(curtain.el.getAttribute("aria-hidden"), "true");
  assert.ok([...curtain.el.text].every((c: string) => MATRIX_GLYPHS.includes(c)) && curtain.el.text.length > 50, "a curtain of our glyphs");
  assert.equal(panels.opt.delay, 160);
  ghost.ret.onfinish();
  curtain.ret.onfinish();
  assert.equal(ghost.el.parent, null, "the ghost goes when it has dissolved");
  assert.equal(curtain.el.parent, null, "and the curtain");
  // Out (the browser's back button: no pending anchor): shrinks about the centre.
  doc.anims.length = 0;
  draw(doc, win, "cost", { metric: "tokens.cacheHitRate" });
  assert.match(doc.anims[0].kf[1].transform, /scale\(0\.45\)$/);
  assert.match(doc.anims[1].kf[0].transform, /scale\(2\)$/);
  // In from a point on the picture: anchored there.
  doc.anims.length = 0;
  doc.fire("wheel", ev(doc.find(".mx-stage"), { deltaY: -900 }));
  draw(doc, win, "cost", { metric: "tokens.cacheHitRate", details: true });
  assert.equal(doc.anims[0].el.style.transformOrigin, "75% 50%");
  matrixWorld.cams.clear();
  // Keyboard: focus lost in the redraw goes back to the picture.
  doc.anims.length = 0;
  doc.activeElement = doc.body;
  doc.fire("keydown", ev(doc.find(".mx-stage"), { key: "Escape" }));
  draw(doc, win, "cost", { metric: "tokens.cacheHitRate" });
  assert.equal(doc.activeElement, doc.find(".mx-stage"));
  doc.activeElement = null;
  doc.fire("keydown", ev(doc.find(".mx-stage"), { key: "Enter" }));
  draw(doc, win, "cost", { metric: "tokens.cacheHitRate", details: true });
  assert.equal(doc.activeElement, doc.find(".mx-stage"), "no focus at all: the picture");
  doc.fire("keydown", ev(doc.find(".mx-stage"), { key: "Escape" }));
  const kept = doc.find("#mx-red");
  doc.activeElement = kept;
  draw(doc, win, "cost", { metric: "tokens.cacheHitRate" });
  assert.ok(doc.activeElement === kept, "focus kept by the shell is left alone");
  // Reduced motion: a jump, still announced.
  win.reduce = true;
  doc.anims.length = 0;
  draw(doc, win, "cost", { details: true });
  assert.equal(doc.anims.length, 0);
  assert.equal(doc.getElementById("mx-announce").text, "Depth: Code, Cost");
  doc.show("<p>x</p>");
  win.mutate();
  dispose();
});

// @req UX-12 UX-7
test("mount: the Operator's numbers decode from glyphs once when they arrive (first draw, or coming back to it), never on a live re-render, never while loading, never under reduced motion", () => {
  const doc = makeDoc();
  const win = makeWin(false);
  const page = makePage({ view: "cost", metric: null, alt: null });
  const dispose = matrixMount(doc, win, page as any);
  doc.show(presentView(P, "cost", {}, DEFS, {}));
  win.mutate();
  assert.equal(doc.body.querySelectorAll(".mx-dec").length, 0, "still loading: nothing to decode");
  draw(doc, win, "cost", {});
  const sc = doc.find(".mx-scene");
  const decs = doc.body.querySelectorAll(".mx-dec");
  assert.equal(decs.length, 4, "the numbers arrived: one overlay each");
  assert.ok(sc.classList.contains("mx-decoding"));
  for (const d of decs) {
    assert.equal(d.getAttribute("aria-hidden"), "true", "the overlay is decoration: the real value stays the name");
    assert.ok(d.parent.classList.contains("num-val"));
  }
  const vals = model("cost").keyNumbers.map((k: any) => k.display);
  assert.deepEqual(decs.map((d: any) => d.text.length), vals.map((v: string) => [...v].length));
  // Step it through: each frame resolves more, the last removes the overlays.
  for (let i = 1; i < MATRIX_DECODE.steps; i++) win.timers.shift()();
  assert.deepEqual(decs.map((d: any) => d.text), vals.map((v: string) => matrixDecodeAt(v, (MATRIX_DECODE.steps - 1) / MATRIX_DECODE.steps, () => 0)), "nearly there");
  win.timers.shift()();
  assert.equal(doc.body.querySelectorAll(".mx-dec").length, 0);
  assert.ok(!sc.classList.contains("mx-decoding"));
  assert.equal(win.timers.length, 0, "done");
  // A live re-render at the Operator: no decode.
  draw(doc, win, "cost", {});
  assert.equal(doc.body.querySelectorAll(".mx-dec").length, 0);
  // Down to the Source and back: the numbers arrive again.
  draw(doc, win, "cost", { metric: "cost.perTask" });
  assert.equal(doc.body.querySelectorAll(".mx-dec").length, 0, "only the Operator decodes");
  draw(doc, win, "cost", {});
  assert.equal(doc.body.querySelectorAll(".mx-dec").length, 4);
  win.timers.length = 0;
  // Reduced motion: never.
  win.reduce = true;
  draw(doc, win, "coach", {});
  assert.equal(doc.body.querySelectorAll(".mx-dec").length, 0);
  dispose();
  // No cards: nothing to decode.
  const d2 = makeDoc();
  d2.show('<section class="mx-scene"></section>');
  assert.equal(matrixDecodeRun(d2, makeWin(), d2.find(".mx-scene"), 1), 0);
});

// @req UX-12 UX-7
test("the dissolve: without a stage box it still anchors; without panels it dissolves the picture alone", () => {
  const doc = makeDoc();
  doc.show(render("cost", {}).replace(/<div class="mx-panels">[^]*$/, "</section>"));
  const sc = doc.find(".mx-scene");
  const stage = sc.querySelector(".mx-stage");
  stage.getBoundingClientRect = () => ({ left: 0, top: 0, width: 0, height: 0 });
  const old = doc.find(".mx-layer");
  old.style.transform = "";
  const layer = { style: { transform: "translate(0px,0px) scale(1)", transformOrigin: "" }, animate: (kf: any) => { doc.anims.push({ kf }); return {}; } };
  matrixDissolve(doc, sc, layer, old, { anchor: { x: 10, y: -10 }, dir: 1 });
  assert.equal(layer.style.transformOrigin, "1050% -950%");
  assert.equal(doc.anims[0].kf[0].transform, "none");
  assert.equal(doc.anims.length, 3, "no panels to rise");
});

// ---------- navigation ----------

// @req UI-13 UX-4 UI-8
test("nav: terminal tabs, one per view with an aria-hidden index and its label, nothing else in the tablist", () => {
  const nav = P.nav(VIEWS, { view: "cost" });
  const t = tags(nav);
  assert.equal(t.filter((x) => x.name === "a").length, VIEWS.length);
  for (const [i, v] of (VIEWS as any[]).entries()) assert.ok(nav.includes(`<a href="#${v.key}" role="tab" id="tab-${v.key}" data-view="${v.key}" aria-controls="panel-${v.key}" class="mx-tab"><span class="mx-tab-n" aria-hidden="true">${String(i).padStart(2, "0")}</span><span class="mx-tab-l">${v.label}</span></a>`), v.key);
  assert.ok(!nav.replace(/<a [^]*?<\/a>/g, "").trim());
  for (const x of t.filter((x) => x.name === "span" && attr(x, "class") === "mx-tab-n")) assert.equal(attr(x, "aria-hidden"), "true");
});

// ---------- tokens and CSS ----------

const lum = (hex: string) => {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r! + 0.7152 * g! + 0.0722 * b!;
};
const contrast = (a: string, b: string) => {
  const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p);
  return (x! + 0.05) / (y! + 0.05);
};
/** fg drawn at opacity a over bg, as a hex colour. */
const blend = (fg: string, bg: string, a: number) => `#${[1, 3, 5].map((i) => Math.round(parseInt(fg.slice(i, i + 2), 16) * a + parseInt(bg.slice(i, i + 2), 16) * (1 - a)).toString(16).padStart(2, "0")).join("")}`;

// @req UI-13 UX-4 UX-7
test("tokens: dark is phosphor green on black, light the inverted pale terminal; every text colour passes AA on its surfaces, the rain's brightest glyph included", () => {
  const { light, dark } = P.tokens;
  assert.deepEqual(Object.keys(light).sort(), Object.keys(dark).sort());
  assert.ok(lum(dark["--bg"]) < 0.01 && lum(light["--bg"]) > 0.7, "black, and pale");
  for (const t of [light, dark]) {
    const [r, g, b] = [1, 3, 5].map((i) => parseInt(t["--new"].slice(i, i + 2), 16));
    assert.ok(g! > r! && g! > b!, "the accent is green");
    for (const f of ["--display", "--body", "--mono"]) assert.match(t[f], /^ui-monospace,/, `${f}: a monospace system stack, no web font`);
  }
  for (const [mode, t] of [["light", light], ["dark", dark]] as const) {
    for (const fg of ["--ink", "--ink-2", "--muted", "--ok", "--part", "--miss", "--run", "--new"]) for (const bg of ["--bg", "--surface", "--mx-card", "--code-bg", "--mx-screen"]) assert.ok(contrast(t[fg], t[bg]) >= 4.5, `${mode} ${fg} on ${bg}: ${contrast(t[fg], t[bg]).toFixed(2)}`);
    assert.ok(contrast(t["--new"], t["--new-bg"]) >= 4.5, `${mode} links on the hover wash`);
    assert.ok(contrast(t["--mx-hi"], t["--mx-screen"]) >= 7, `${mode} the bright focus line`);
    assert.ok(contrast(t["--mx-hud-ink"], t["--mx-hud"]) >= 4.5, `${mode} status`);
    assert.ok(contrast(t["--mx-rail-ink"], t["--mx-rail"]) >= 4.5, `${mode} tabs`);
    assert.ok(contrast(t["--mx-rail-on"], t["--mx-rail-on-bg"]) >= 4.5, `${mode} the open tab`);
    assert.ok(contrast(t["--mx-map-ink"], t["--mx-screen"]) >= 4.5, `${mode} picture labels`);
    for (const [b, ink] of [["--mx-p-good", "--mx-p-ink"], ["--mx-p-bad", "--mx-p-ink"], ["--mx-p-unknown", "--mx-p-ink"], ["--mx-p-warn", "--mx-p-ink-warn"]]) assert.ok(contrast(t[ink!], t[b!]) >= 4.5, `${mode} ${b}`);
    for (const [fg, bg] of [["--ok", "--ok-bg"], ["--part", "--part-bg"], ["--miss", "--miss-bg"], ["--mx-red-ink", "--mx-red-bg"], ["--mx-blue-ink", "--mx-blue-bg"]]) assert.ok(contrast(t[fg!], t[bg!]) >= 4.5, `${mode} ${fg} on ${bg}`);
    // The rain sits behind the page: its brightest glyph over the page must leave every text colour readable.
    const rain = blend(t["--mx-rain"], t["--bg"], MATRIX_RAIN.head);
    for (const fg of ["--ink", "--muted", "--new"]) assert.ok(contrast(t[fg], rain) >= 4.5, `${mode} ${fg} over the rain: ${contrast(t[fg], rain).toFixed(2)}`);
  }
});

// @req UX-7 UX-5 UI-13 UX-12
test("css: every rule scoped to matrix, keyframes mx-named, reduced motion stops every animation, a stacked 360 px layout, Classic's details hidden off the numbers levels, the rain at the edges", () => {
  const css: string = P.css;
  const rules = css.replace(/@keyframes[^{]+\{(?:[^{}]*\{[^{}]*\})*[^{}]*\}/g, "").replace(/@media[^{]+\{/g, "").replace(/\}\s*\}/g, "}");
  for (const [, sel] of rules.matchAll(/([^{}]+)\{[^{}]*\}/g)) for (const s of sel!.split(",")) assert.ok(s.trim().startsWith(':root[data-paradigm="matrix"]'), `unscoped: ${s.trim()}`);
  for (const [, name] of css.matchAll(/@keyframes\s+([\w-]+)/g)) assert.match(name!, /^mx-/);
  const reduce = css.match(/@media \(prefers-reduced-motion: ?reduce\)\{([^]*?)\}\}/);
  assert.match(reduce![1]!, /animation:none!important/);
  assert.match(reduce![1]!, /transition:none!important/);
  assert.match(css, /@media \(max-width:900px\)\{[^]*\.mx-gauge ol\{flex-direction:row/, "narrow: the gauge is a row of buttons");
  assert.match(css, /@media \(max-width:640px\)/);
  assert.match(css, /\.viewpanel:has\(\.mx-l0\) \.details,[^{]*\.viewpanel:has\(\.mx-l1\) \.details,[^{]*\.viewpanel:has\(\.mx-l5\) \.details\{display:none\}/);
  assert.match(css, /\.mx-viewport\{[^}]*touch-action:none/, "the picture takes the pinch, not the page");
  assert.match(css, /#mx-rain\{[^}]*position:fixed[^}]*pointer-events:none[^}]*mask-image:/, "the rain is behind the page, out of the way, faded out of the reading column");
  assert.match(css, /@media \(max-height:359px\)\{[^}]*#mx-rain\{display:none\}/, "no rain on a short screen");
  assert.match(css, /\.mx-decoding \.num-val\{[^}]*color:transparent/);
  assert.doesNotThrow(() => cssFor(P));
  assert.ok(!/@import|https?:\/\/|url\((?!#)|@font-face/.test(css.replace(/url\(#[^)]*\)/g, "")), "no network, no web fonts");
});

// @req UI-14
test("untrusted strings stay text: a poisoned headline, key number, coach line, action, project name and Wire cell are escaped at every level", () => {
  const bad = '<img src=x onerror=alert(1)>"';
  const m = model("cost");
  const poisoned = { ...m, headline: bad, coachLine: bad, keyNumbers: m.keyNumbers.map((k: any) => ({ ...k, label: bad, display: bad })), actions: m.actions.map((a: any) => ({ ...a, what: bad, impact: bad })) };
  matrixWorld.projects = [{ root: bad, name: bad, sessions: 1, current: true }];
  matrixWorld.wire.set("||||||cost|", { status: "ok", list: { title: bad, columns: [bad], rows: [{ id: "1", cells: [bad], href: bad, why: bad }], more: 0 } } as any);
  for (const alt of [null, "l0", "l1", "l5:r0"]) {
    const html = P.present("cost", poisoned, { view: "cost", alt, defs: DEFS, metric: null, details: alt === "l5:r0" });
    assert.ok(!html.includes("<img"), `${alt}: ${html.slice(0, 120)}`);
  }
  for (const html of [matrixTrace("coach", poisoned), matrixAnomalies("cost", poisoned), matrixMainframePanel("cost", poisoned)]) assert.ok(!html.includes("<img"));
});

// @req UX-12 UI-35
test("Matrix's count word comes from the number of views: 2.16's seven tabs read Seven, and any count from one to twenty has its word", () => {
  assert.equal(matrixCountWord(VIEWS.length), "Seven");
  assert.deepEqual([1, 6, 7, 10, 11, 12, 13, 20].map(matrixCountWord), ["One", "Six", "Seven", "Ten", "Eleven", "Twelve", "Thirteen", "Twenty"]);
  assert.equal(matrixCountWord(21), "21", "past twenty, the figure");
  assert.equal(MATRIX_LEVELS[1]!.hint, "The seven views", "the gauge's Mainframe hint counts them too");
});
