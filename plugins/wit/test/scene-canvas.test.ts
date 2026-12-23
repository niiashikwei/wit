// The Map's canvas (ARCH-24; web/src/scene/canvas.js), drawn on a recording 2D context: in 2D each box in its
// Colour by's token from the design's CSS, filtered ones faded, unmeasured ones hatched, the selection ringed, the
// camera applied, and a point read back to the box under it; in 2.5D the same boxes as buildings whose height is
// complexity, turned in 90° steps, drawn back to front, those in front of the selection faded to 25% (x-ray), and a
// point read back to the building in front.
import assert from "node:assert/strict";
import { test } from "node:test";
import { readFileSync } from "node:fs";
import { SC_DIM, SC_FORCED_HATCH, SC_HATCH, SC_TOKENS, SC_WHO_HATCH, SC_XRAY, scDraw, scForcedPalette, scHeight, scHit, scIso as isoOf, scPalette, scPoint, scXray } from "../web/src/scene/canvas.js";
import { HX_FIT } from "../web/src/history/gestures.js";
import { ctx2d, makeDoc } from "./helpers/standinDom.ts";

type Box = { key: string; kind: string; x: number; y: number; w: number; h: number; tone: string; dim?: boolean; z?: number; strip?: string[] };
const SIZE = { w: 1000, h: 600 };
const pal = scPalette((t: string) => `c(${t})`);
const boxes: Box[] = [
  { key: "src", kind: "module", x: 0, y: 0, w: 600, h: 600, tone: "" },
  { key: "src/a.ts", kind: "file", x: 10, y: 20, w: 280, h: 570, tone: "hx-s2", z: scHeight(12) },
  { key: "src/b.ts", kind: "file", x: 300, y: 20, w: 290, h: 570, tone: "hx-none", z: scHeight(null) },
  { key: "c.ts", kind: "file", x: 610, y: 0, w: 390, h: 600, tone: "hx-w1", dim: true, z: scHeight(45) },
];
const scene = (more: Record<string, unknown> = {}) => ({ mode: "2d", yaw: 0, camera: HX_FIT, sel: null, boxes, ...more });
function canvas(w = SIZE.w, h = SIZE.h) {
  const c = makeDoc().createElement("canvas");
  c.width = w;
  c.height = h;
  return c.getContext("2d");
}
type Pt = [number, number];
type Iso = { key: string; kind: string; roof: Pt[]; sides: Pt[][]; depth: number; alpha: number };
/** scIso, typed. */
const scIso = (s: object, size: { w: number; h: number }) => isoOf(s, size) as Iso[];
const calls = (ctx: { calls: unknown[][] }, name: string) => ctx.calls.filter((c) => c[0] === name);

// @req ARCH-24
test("the palette: each class and part reads its CSS token, as the SVG's CSS colours them", () => {
  assert.equal(pal["hx-s0"], "c(--cv-heat-0)");
  assert.equal(pal["hx-s4"], "c(--cv-heat-4)");
  assert.equal(pal["hx-w1"], "c(--s1)");
  assert.equal(pal["hx-w0"], "c(--cv-heat-none)");
  assert.equal(pal.sel, "c(--new)");
  assert.deepEqual(Object.keys(pal), Object.keys(SC_TOKENS));
  assert.equal(scPalette(() => "  ")["hx-s0"], "#888888", "a token the page lacks: grey");
});

// @req ARCH-24 ARCH-11
test("2D: each box filled with its class's token in the camera's view; filtered faded; not measured hatched; the selection ringed", () => {
  const ctx = canvas();
  const out = scDraw(ctx, scene({ sel: "src/a.ts" }), pal, SIZE);
  assert.deepEqual(out, { xray: 0 });
  assert.deepEqual(calls(ctx, "setTransform")[0], ["setTransform", 1, 0, 0, 1, 0, 0], "Fit: one unit a pixel at 1000 px");
  const fills = ctx.calls.filter((c: unknown[]) => c[0] === "fillStyle=").map((c: unknown[]) => c[1]);
  for (const t of ["c(--cv-node)", "c(--cv-heat-2)", "c(--cv-heat-none)", "c(--s1)"]) assert.ok(fills.includes(t), t);
  assert.deepEqual(calls(ctx, "fillRect").slice(0, 4).map((c) => c.slice(1)), [[0, 0, 600, 600], [10, 20, 280, 570], [300, 20, 290, 570], [610, 0, 390, 600]], "modules under files, in order");
  assert.ok(ctx.calls.some((c: unknown[]) => c[0] === "globalAlpha=" && c[1] === SC_DIM), "filtered: faded");
  assert.ok(calls(ctx, "clip").length >= 1 && calls(ctx, "lineTo").length > 10, "not measured: hatched");
  const ring = ctx.calls.findIndex((c: unknown[]) => c[0] === "strokeStyle=" && c[1] === "c(--new)");
  assert.ok(ring > 0 && ctx.calls.slice(ring).some((c: unknown[]) => c[0] === "strokeRect" && c[1] === 12.5), "the selection ringed, inset");
  const zoomed = canvas();
  scDraw(zoomed, scene({ camera: { scale: 2, x: 250, y: 150 } }), pal, SIZE);
  assert.deepEqual(calls(zoomed, "setTransform")[0], ["setTransform", 2, 0, 0, 2, 0, 0], "2×, the top left quarter");
  const odd = canvas();
  scDraw(odd, scene({ boxes: [{ key: "x", kind: "file", x: 0, y: 0, w: 4, h: 4, tone: "hx-nope" }] }), pal, SIZE);
  assert.ok(odd.calls.some((c: unknown[]) => c[0] === "fillStyle=" && c[1] === pal["hx-s0"]), "an unknown class: the calmest");
  const half = canvas(500, 300);
  scDraw(half, scene(), pal, { w: 500, h: 300 });
  assert.deepEqual(calls(half, "setTransform")[0], ["setTransform", 0.5, 0, 0, 0.5, 0, 0], "the canvas's size scales it");
});

// @req ARCH-24 UX-25
test("2D: a point is read back to the file under it, else its module, else nothing; through the camera", () => {
  assert.equal(scHit(scene(), 100, 300, SIZE), "src/a.ts");
  assert.equal(scHit(scene(), 5, 5, SIZE), "src", "the module's pad");
  assert.equal(scHit(scene(), 700, 300, SIZE), "c.ts");
  assert.equal(scHit(scene({ boxes: boxes.slice(0, 1) }), 700, 300, SIZE), null);
  assert.equal(scHit(scene({ camera: { scale: 2, x: 250, y: 150 } }), 800, 400, SIZE), "src/b.ts", "(800, 400) px at 2× is (400, 200) in the box");
});

// @req ARCH-24 UX-25
test("2D: one camera transform reads a point on the canvas, as a share of its width and height, to the layout's box; so the page's wheel and touch (code-canvas.spec.ts) and scHit read a point alike", () => {
  assert.deepEqual(scPoint(HX_FIT, 0.1, 0.5), { x: 100, y: 300 }, "Fit: the whole box");
  assert.deepEqual(scPoint({ scale: 2, x: 250, y: 150 }, 0.8, 0.5), { x: 400, y: 150 }, "2×, centred at (250, 150): the top left quarter");
});

// @req ARCH-24 ARCH-22
test("the family count strip on the canvas: in 2D a module's leading segments that fit its header, right-aligned in its ink; in 2.5D on its roof when it fits; none for a file or a module without one", () => {
  const strip = ["S 2", "cycles 1"];
  const withStrip = (more: Partial<Box> & { strip?: string[] } = {}) => scene({ boxes: [{ ...boxes[0]!, strip, ...more }, boxes[1]!] });
  const texts = (ctx: { calls: unknown[][] }) => calls(ctx, "fillText").map((c) => c[1]);
  const flat = canvas();
  scDraw(flat, withStrip(), pal, SIZE);
  assert.deepEqual(texts(flat), ["S 2 · cycles 1"]);
  assert.ok(flat.calls.some((c: unknown[]) => c[0] === "fillStyle=" && c[1] === pal.ink), "in the module's ink");
  assert.ok(flat.calls.some((c: unknown[]) => c[0] === "textAlign=" && c[1] === "right"));
  const at = calls(flat, "fillText")[0]!;
  assert.deepEqual([at[2], at[3]], [600 - 5, 13], "the header's right end, on the label's line");
  const narrow = canvas();
  scDraw(narrow, withStrip({ w: 120 }), pal, SIZE);
  assert.deepEqual(texts(narrow), ["S 2"], "the leading whole segments that fit beside the name's least room");
  const none = canvas();
  scDraw(none, withStrip({ w: 60 }), pal, SIZE);
  assert.deepEqual(texts(none), []);
  const plain = canvas();
  scDraw(plain, scene(), pal, SIZE);
  assert.deepEqual(texts(plain), [], "no strip, no text");
  const city = canvas();
  scDraw(city, { ...withStrip(), mode: "3d" }, pal, SIZE);
  assert.deepEqual(texts(city), ["S 2 · cycles 1"], "on the roof");
  const tiny = canvas();
  scDraw(tiny, { ...withStrip({ w: 30, h: 30 }), mode: "3d" }, pal, SIZE);
  assert.deepEqual(texts(tiny), [], "a roof too small for it");
  assert.equal(scForcedPalette({ canvas: "#000001", text: "#ffff01", highlight: "#00ff01" }).ink, "#ffff01", "forced colours: CanvasText");
});

// @req ARCH-24
test("2.5D shades a building's two sides by overlaying black at 18% and 32% of its alpha, never through the context's filter, which a city of buildings is too slow to raster", () => {
  const ctx = canvas();
  scDraw(ctx, scene({ mode: "3d", boxes: [boxes[1]!] }), pal, SIZE);
  assert.deepEqual(ctx.calls.filter((c: unknown[]) => c[0] === "filter=").map((c: unknown[]) => c[1]).filter((f: unknown) => f !== "none"), [], "no filter");
  const alphas = ctx.calls.filter((c: unknown[]) => c[0] === "globalAlpha=").map((c: unknown[]) => c[1]);
  assert.ok(alphas.includes(0.18) && alphas.includes(0.32), `the sides' shade: ${alphas}`);
  assert.ok(ctx.calls.some((c: unknown[]) => c[0] === "fillStyle=" && c[1] === "#000000"), "in black");
  const faded = canvas();
  scDraw(faded, scene({ mode: "3d", boxes: [{ ...boxes[1]!, dim: true }] }), pal, SIZE);
  const fa = faded.calls.filter((c: unknown[]) => c[0] === "globalAlpha=").map((c: unknown[]) => c[1]);
  assert.ok(fa.includes(+(0.18 * SC_DIM).toFixed(4)), "a faded building's shade fades with it");
});

// @req ARCH-24
test("2.5D: buildings as tall as their complexity (fixed: 2 unmeasured, 6 to 66), the modules flat; drawn back to front; each yaw a different view of the same boxes", () => {
  assert.deepEqual([scHeight(null), scHeight(0), scHeight(20), scHeight(40), scHeight(400)], [2, 6, 36, 66, 66]);
  const iso = scIso(scene({ mode: "3d" }), SIZE);
  assert.deepEqual(iso.map((b) => b.key).sort(), boxes.map((b) => b.key).sort());
  const depth = iso.map((b) => b.depth);
  assert.ok(depth.every((d, i) => i === 0 || d >= depth[i - 1]!), "back to front");
  assert.equal(iso[0]!.key, "src", "the module plate first");
  for (const b of iso) for (const [x, y] of [...b.roof, ...b.sides.flat()]) assert.ok(x >= 0 && x <= SIZE.w && y >= 0 && y <= SIZE.h, `${b.key} in the canvas`);
  const roofs = [0, 90, 180, 270].map((yaw) => JSON.stringify(scIso(scene({ mode: "3d", yaw }), SIZE).find((b) => b.key === "c.ts")!.roof));
  assert.equal(new Set(roofs).size, 4, "four yaws, four views");
  assert.deepEqual(scIso(scene({ mode: "3d", yaw: 450 }), SIZE), scIso(scene({ mode: "3d", yaw: 90 }), SIZE), "a yaw in 90° steps");
  const ctx = canvas();
  scDraw(ctx, scene({ mode: "3d" }), pal, SIZE);
  assert.equal(calls(ctx, "closePath").length, boxes.length * 3, "a roof and two sides each");
  assert.deepEqual(calls(ctx, "setTransform")[0], ["setTransform", 1, 0, 0, 1, 0, 0]);
});

// @req ARCH-24
test("2.5D x-ray: buildings in front of the selection that cover it fade to 25%, and the draw says how many; none with nothing selected", () => {
  const all = scIso(scene({ mode: "3d", yaw: 0 }), SIZE);
  const sel = all.find((b) => b.key === "src/a.ts")!;
  const front = all.filter((b) => b.depth > sel.depth && b.kind !== "module");
  const ctx = canvas();
  const out = scDraw(ctx, scene({ mode: "3d", sel: "src/a.ts" }), pal, SIZE);
  const faded = scIso(scene({ mode: "3d", sel: "src/a.ts" }), SIZE).filter((b) => b.alpha === SC_XRAY).map((b) => b.key);
  assert.equal(out.xray, faded.length);
  assert.equal(scXray(scene({ mode: "3d", sel: "src/a.ts" }), SIZE), out.xray, "counted without drawing, as the stage's data-xray is");
  assert.ok(faded.every((k) => front.some((b) => b.key === k)), "only buildings in front");
  assert.ok(ctx.calls.some((c: unknown[]) => c[0] === "globalAlpha=" && c[1] === SC_XRAY) === faded.length > 0);
  assert.ok(faded.includes("src/b.ts"), "b.ts stands in front of a.ts and covers it");
  // Turned half round, a.ts stands in front of the rest: nothing to fade.
  assert.equal(scIso(scene({ mode: "3d", yaw: 180, sel: "src/a.ts" }), SIZE).filter((b) => b.alpha === SC_XRAY).length, 0);
  assert.equal(scDraw(canvas(), scene({ mode: "3d" }), pal, SIZE).xray, 0);
  assert.ok(scIso(scene({ mode: "3d", sel: "c.ts" }), SIZE).find((b) => b.key === "c.ts")!.alpha === SC_DIM, "a filtered building stays faded even selected");
});

// @req ARCH-24 UX-25
test("2.5D: a point is read back to the building in front at it: its roof or a side; nothing off the buildings", () => {
  const iso = scIso(scene({ mode: "3d", yaw: 90 }), SIZE);
  for (const b of iso.filter((x) => x.kind === "file")) {
    const [x, y] = b.roof.reduce(([sx, sy], [px, py]) => [sx + px / 4, sy + py / 4], [0, 0]);
    const hit = scHit(scene({ mode: "3d", yaw: 90 }), x, y, SIZE);
    // Its roof's middle is its own unless a nearer building covers it.
    const nearer = iso.filter((o) => o.depth > b.depth);
    assert.ok(hit === b.key || nearer.some((o) => o.key === hit), `${b.key}: ${hit}`);
  }
  assert.equal(scHit(scene({ mode: "3d", yaw: 90 }), 1, 1, SIZE), null);
});

// @req ARCH-24 ARCH-22
test("the canvas's tokens and fade are the SVG's own: each class's fill, the hatch's line, the cell's edge, the ring and the module's base read the token shell.html's Map rules use, and the filter's opacity is .hx-dim's", () => {
  const css = readFileSync(new URL("../web/src/shell.html", import.meta.url), "utf8");
  for (const [cls, token] of Object.entries(SC_TOKENS).filter(([k]) => k.startsWith("hx-") && k !== "hx-none")) assert.ok(css.includes(`.hx-map .hx-cell.${cls}>rect,.hx-sw rect.${cls}{fill:var(${token})}`), `${cls}: ${token}`);
  assert.ok(css.includes(`.hx-pbg{fill:var(${SC_TOKENS["hx-none"]})}.hx-pln{stroke:var(${SC_TOKENS.edge});`), "not measured: the hatch's ground and line");
  assert.ok(css.includes(`.hx-map .hx-cell>rect,.hx-sw rect{stroke:var(${SC_TOKENS.line});`), "a cell's edge");
  assert.ok(css.includes(`.hx-map a.hx-cell>rect.hx-ring,.hx-sw rect.hx-sel{fill:none;stroke:var(${SC_TOKENS.sel});`), "the ring");
  assert.ok(css.includes(`.hx-map .hx-mod .hx-mbox{fill:color-mix(in srgb,var(${SC_TOKENS.mod}),var(${SC_TOKENS.edge}) 10%);stroke:var(${SC_TOKENS.edge});`), "a module: its base token, its edge");
  assert.equal(Number(/\.hx-dim\{opacity:([\d.]+)\}/.exec(css)![1]), SC_DIM);
  // A module's name and its family count strip: the canvas's ink is their fill, in the name's weight and size; under forced colours CanvasText, the forced palette's text.
  for (const cls of ["hx-ml", "hx-strip"]) assert.ok(css.includes(`.${cls}{fill:var(${SC_TOKENS.ink});font:600 11px var(--mono);`), `${cls}: the module's ink and the name's font`);
  assert.ok(css.includes(".hx-l,.hx-ml,.hx-strip{fill:CanvasText"), "under forced colours the strip is CanvasText, as a label is");
});

// @req ARCH-24 ARCH-22
test("under forced colours the canvas draws as the SVG does: every fill Canvas, every line CanvasText, each severity and Who wrote it class the hatch of its SVG pattern (none plain), and the selection a 3 px Highlight ring", () => {
  const sys = { canvas: "#000001", text: "#ffff01", highlight: "#00ff01" };
  const fp = scForcedPalette(sys) as Record<string, unknown>;
  const hatchOf = SC_FORCED_HATCH as Record<string, unknown>;
  assert.ok(Object.keys(SC_TOKENS).every((k) => k in fp));
  assert.deepEqual([fp["hx-s3"], fp["mod"], fp["edge"], fp["line"], fp["sel"], fp["forced"]], [sys.canvas, sys.canvas, sys.text, sys.text, sys.highlight, true]);
  // The hatch table is the SVG patterns': a severity's spacing, a product slot's angle and spacing.
  assert.deepEqual(hatchOf["hx-s0"], null);
  assert.deepEqual(hatchOf["hx-s4"], [45, SC_HATCH[4]]);
  assert.deepEqual(hatchOf["hx-w2"], SC_WHO_HATCH[1]);
  assert.equal(hatchOf["hx-w0"], null);
  const lines = (tone: string) => {
    const ctx = canvas();
    scDraw(ctx, scene({ boxes: [{ key: "a", kind: "file", x: 100, y: 100, w: 200, h: 200, tone }] }), fp as never, SIZE);
    return calls(ctx, "lineTo").length;
  };
  assert.equal(lines("hx-s0"), 0, "no flags: plain");
  assert.ok(lines("hx-s1") > 0 && lines("hx-s4") > lines("hx-s1") * 2, "denser is worse");
  assert.ok(lines("hx-wx") > lines("hx-w0") && lines("hx-w0") === 0, "another product cross-hatched, No AI mark plain");
  assert.ok(lines("hx-none") > 0, "not measured: hatched");
  const ctx = canvas();
  scDraw(ctx, scene({ sel: "src/a.ts" }), fp as never, SIZE);
  const ring = ctx.calls.findIndex((c: unknown[]) => c[0] === "strokeStyle=" && c[1] === sys.highlight);
  assert.ok(ring > 0 && ctx.calls.slice(ring).some((c: unknown[]) => c[0] === "lineWidth=" && c[1] === 3), "a 3 px Highlight ring");
  // Unforced, a severity is a fill, never a hatch.
  const plain = canvas();
  scDraw(plain, scene({ boxes: [{ key: "a", kind: "file", x: 100, y: 100, w: 200, h: 200, tone: "hx-s4" }] }), pal, SIZE);
  assert.equal(calls(plain, "lineTo").length, 0);
});
