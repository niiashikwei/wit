// The WebGL2 3D city (ARCH-43): web/src/scene/city.js turns the 2.5D scene into scene/gl.js's boxes and drives them
// on an injected `gl` (the recording fake), with the animation frame, the clock and reduced motion injected too.
// The browser half (pixel probes, picking, context loss mid-turn, the fallbacks) is test/e2e/code-3d.spec.ts.
import assert from "node:assert/strict";
import { test } from "node:test";
import { SC_DIM, SC_XRAY, scIso, scPalette, scStrips } from "../web/src/scene/canvas.js";
import { CITY_GAP, CITY_PLATE, CITY_RING, CITY_RING_H, cityBoxes, cityDraw, cityRgb, cityStage } from "../web/src/scene/city.js";
import { CITY_TURN_MS, cityMatrix } from "../web/src/scene/project.js";
import { fakeGl } from "./helpers/fakeGl.ts";
import { makeDoc } from "./helpers/standinDom.ts";

const SIZE = { w: 200, h: 100 };
/** A palette whose every colour is a distinct hex: each token's own grey, the selection red, the ground white. */
const pal = { ...scPalette(() => ""), "hx-s0": "#101010", "hx-s2": "#202020", mod: "#303030", line: "#ffffff", sel: "#ff0000" };
const rgb = cityRgb;
type Box = { key: string; kind: string; x: number; y: number; w: number; h: number; tone?: string; z?: number; dim?: boolean };
const boxes: Box[] = [
  { key: "m", kind: "module", x: 0, y: 0, w: 1000, h: 600, tone: "" },
  { key: "m/a", kind: "file", x: 100, y: 100, w: 40, h: 20, tone: "hx-s2", z: 30 },
  { key: "m/b", kind: "file", x: 300, y: 300, w: 1, h: 8, tone: "hx-zz", z: 6, dim: true },
];
const scene = (more: Record<string, unknown> = {}) => ({ mode: "3d", yaw: 0, sel: null as string | null, boxes, ...more });

// @req ARCH-43
test("cityRgb reads the colours a 2D context normalises to (#rgb, #rrggbb, rgb() and rgba(), commas or spaces) as bytes; anything else is grey", () => {
  assert.deepEqual(cityRgb("#abc"), [0xaa, 0xbb, 0xcc]);
  assert.deepEqual(cityRgb("#A1b2C3"), [0xa1, 0xb2, 0xc3]);
  assert.deepEqual(cityRgb("rgb(1, 2, 3)"), [1, 2, 3]);
  assert.deepEqual(cityRgb("rgba(10, 20, 30, 0.5)"), [10, 20, 30]);
  assert.deepEqual(cityRgb("rgb(1 2 3 / 50%)"), [1, 2, 3]);
  assert.deepEqual(cityRgb(" #ffffff "), [255, 255, 255]);
  assert.deepEqual(cityRgb("rgb(300, -4, 2.6)"), [255, 0, 3], "clamped and rounded to a byte");
  for (const odd of ["oklch(0.5 0.1 200)", "", "#12", "red", "rgb(1, 2)"]) assert.deepEqual(cityRgb(odd), [136, 136, 136], odd);
});

// @req ARCH-43
test("the city's boxes are the 2.5D scene's: each scene box an ID (its place + 1) in its class's colour, a building inset from its neighbours and as tall as in 2.5D, a module a thin plate", () => {
  const c = cityBoxes(scene(), pal, rgb, SIZE);
  assert.deepEqual(c.keys, ["m", "m/a", "m/b"]);
  assert.equal(c.boxes.length, 3, "nothing selected: no ring");
  const [plate, a, b] = c.boxes;
  assert.deepEqual(plate, { id: 1, at: [0, 0, 0], size: [1000, CITY_PLATE, 600], rgb: [0x30, 0x30, 0x30] });
  assert.deepEqual(a, { id: 2, at: [100 + CITY_GAP, 0, 100 + CITY_GAP], size: [40 - 2 * CITY_GAP, 30, 20 - 2 * CITY_GAP], rgb: [0x20, 0x20, 0x20] });
  // A sliver keeps half its width; an unknown class is Low's; a filtered building fades toward the ground.
  const fade = (v: number, a: number) => Math.round(v * a + 255 * (1 - a));
  assert.deepEqual(b, { id: 3, at: [300.25, 0, 300.25], size: [0.5, 6, 7.5], rgb: [0x10, 0x10, 0x10].map((v) => fade(v, SC_DIM)) });
});

// @req ARCH-43 ARCH-24
test("the selection is drawn over what stands in front of it (top) with a ring in the selection colour on its roof, sharing its ID; buildings in front of it that cover it fade as 2.5D's x-ray does", () => {
  // A tall building in front of a short one (further along x and y is nearer): select the short one.
  const city = [
    { key: "back", kind: "file", x: 100, y: 100, w: 50, h: 50, tone: "hx-s0", z: 6 },
    { key: "front", kind: "file", x: 160, y: 160, w: 50, h: 50, tone: "hx-s0", z: 66 },
    { key: "aside", kind: "file", x: 900, y: 10, w: 50, h: 50, tone: "hx-s0", z: 66 },
  ];
  const s = { mode: "3d", yaw: 0, sel: "back", boxes: city };
  const iso = scIso(s, SIZE) as { key: string; alpha: number }[];
  assert.equal(iso.find((x) => x.key === "front")!.alpha, SC_XRAY, "2.5D fades the building in front");
  const c = cityBoxes(s, pal, rgb, SIZE);
  const [back, front, aside, ...ring] = c.boxes;
  assert.equal(back!.top, true);
  assert.equal(front!.top, undefined);
  assert.deepEqual(front!.rgb, [0x10, 0x10, 0x10].map((v) => Math.round(v * SC_XRAY + 255 * (1 - SC_XRAY))), "x-ray: faded toward the ground");
  assert.deepEqual(aside!.rgb, [0x10, 0x10, 0x10], "not in front of it: as it is");
  // The ring: four bars on the roof's edges, each the selection's ID and colour, drawn on top.
  const [x0, y0, w, h, z] = [100.5, 100.5, 49, 49, 6];
  assert.deepEqual(ring, [
    { id: 1, at: [x0, z, y0], size: [w, CITY_RING_H, CITY_RING], rgb: [255, 0, 0], top: true },
    { id: 1, at: [x0, z, y0 + h - CITY_RING], size: [w, CITY_RING_H, CITY_RING], rgb: [255, 0, 0], top: true },
    { id: 1, at: [x0, z, y0], size: [CITY_RING, CITY_RING_H, h], rgb: [255, 0, 0], top: true },
    { id: 1, at: [x0 + w - CITY_RING, z, y0], size: [CITY_RING, CITY_RING_H, h], rgb: [255, 0, 0], top: true },
  ]);
  // A selected module plate is ringed on its top; a narrow roof's ring is a quarter of it.
  const plate = cityBoxes({ mode: "3d", yaw: 0, sel: "m", boxes: [{ key: "m", kind: "module", x: 0, y: 0, w: 4, h: 600, tone: "" }] }, pal, rgb, SIZE).boxes;
  assert.deepEqual(plate[1], { id: 1, at: [0, CITY_PLATE, 0], size: [4, CITY_RING_H, 1], rgb: [255, 0, 0], top: true });
  assert.deepEqual(plate[3]!.size, [1, CITY_RING_H, 600]);
  assert.equal(plate[0]!.top, true);
});

/** A stage on the fake gl with a hand-run frame and clock. */
function rig(opts: { still?: boolean } = {}) {
  const f = fakeGl({ w: SIZE.w, h: SIZE.h });
  const frames: (() => void)[] = [];
  const clock = { t: 1000 };
  const turns: (number | null)[] = [];
  const stage = cityStage(f.gl, { frame: (cb: () => void) => frames.push(cb), now: () => clock.t, still: () => !!opts.still, onTurn: (y: number | null) => turns.push(y) })!;
  /** Runs the frames queued now, at `t` ms. */
  const run = (t: number) => {
    clock.t = t;
    for (const cb of frames.splice(0)) cb();
  };
  const drawn = () => f.calls.filter((c) => c[0] === "uniformMatrix4fv").map((c) => c[3] as Float32Array);
  return { f, frames, clock, turns, stage, run, drawn };
}
const at = (yaw: number) => cityMatrix(yaw, SIZE);

// @req ARCH-43
test("the stage draws the scene at once at its yaw the first time, uploads new boxes on every show, and with no context is none", () => {
  assert.equal(cityStage(null, { frame: () => {}, now: () => 0, still: () => false }), null, "no WebGL2: the page falls back to the 2.5D canvas");
  const r = rig();
  r.stage.show(scene({ yaw: 90 }), pal, rgb, SIZE);
  assert.deepEqual(r.drawn(), [at(90)]);
  assert.equal(r.f.calls.find((c) => c[0] === "drawArraysInstanced")![4], 3);
  assert.deepEqual([r.frames.length, r.turns], [0, []], "no turn to ease");
  // The same yaw again (a theme or a selection): the new boxes, drawn at once.
  r.f.calls.length = 0;
  r.stage.show(scene({ yaw: 90, sel: "m/a" }), pal, rgb, SIZE);
  assert.equal(r.f.calls.filter((c) => c[0] === "bufferData").length, 2, "the boxes went up again");
  assert.deepEqual(r.drawn(), [at(90)]);
  assert.equal(r.f.calls.find((c) => c[0] === "drawArraysInstanced")![4], 3 + 4, "with the selection's ring");
});

// @req ARCH-43
test("a new yaw eases over CITY_TURN_MS: the turn's start is said at once (t = 0), each frame draws the yaw its time gives and says it, and the end draws the link's yaw and says the turn is over", () => {
  const r = rig();
  r.stage.show(scene({ yaw: 0 }), pal, rgb, SIZE);
  r.f.calls.length = 0;
  r.stage.show(scene({ yaw: 90 }), pal, rgb, SIZE);
  assert.deepEqual(r.drawn(), [], "nothing drawn until a frame: the screen still shows yaw 0");
  assert.deepEqual(r.turns, [0], "t = 0 said");
  assert.equal(r.frames.length, 1);
  r.run(1000 + CITY_TURN_MS / 2);
  assert.deepEqual(r.drawn(), [at(45)]);
  assert.deepEqual(r.turns, [0, 45]);
  assert.equal(r.frames.length, 1, "another frame asked for");
  // A show for the same turn's end mid-turn leaves the turn to run, with its new boxes.
  r.stage.show(scene({ yaw: 90, sel: "m/a" }), pal, rgb, SIZE);
  assert.equal(r.frames.length, 1, "no second frame chain");
  r.run(1000 + CITY_TURN_MS);
  assert.deepEqual(r.drawn(), [at(45), at(90)]);
  assert.deepEqual(r.turns, [0, 45, null], "the turn is over");
  assert.equal(r.frames.length, 0);
  assert.equal(r.f.calls.filter((c) => c[0] === "drawArraysInstanced").at(-1)![4], 7, "the end drawn with the boxes shown last");
});

// @req ARCH-43
test("a turn asked for mid-turn starts from the yaw drawn, the short way; with reduced motion a turn is drawn at once and one under way ends", () => {
  const r = rig();
  r.stage.show(scene({ yaw: 0 }), pal, rgb, SIZE);
  r.stage.show(scene({ yaw: 90 }), pal, rgb, SIZE);
  r.run(1000 + CITY_TURN_MS / 2);
  r.clock.t = 2000;
  r.stage.show(scene({ yaw: 0 }), pal, rgb, SIZE);
  assert.deepEqual(r.turns, [0, 45, 45], "back from 45°");
  assert.equal(r.frames.length, 1, "still one frame chain");
  r.run(2000 + CITY_TURN_MS / 2);
  assert.deepEqual(r.drawn().at(-1), at(22.5));
  r.run(3000);
  assert.deepEqual(r.drawn().at(-1), at(0));
  assert.equal(r.turns.at(-1), null);

  const still = rig({ still: true });
  still.stage.show(scene({ yaw: 0 }), pal, rgb, SIZE);
  still.stage.show(scene({ yaw: 270 }), pal, rgb, SIZE);
  assert.deepEqual(still.drawn(), [at(0), at(270)], "reduced motion: at once");
  assert.deepEqual([still.frames.length, still.turns], [0, []]);

  // Motion reduced while a turn runs: the next show draws its yaw at once and the turn's queued frame does nothing.
  let reduced = false;
  const f = fakeGl({ w: SIZE.w, h: SIZE.h });
  const frames: (() => void)[] = [];
  const turns: (number | null)[] = [];
  const s = cityStage(f.gl, { frame: (cb: () => void) => frames.push(cb), now: () => 0, still: () => reduced, onTurn: (y: number | null) => turns.push(y) })!;
  s.show(scene({ yaw: 0 }), pal, rgb, SIZE);
  s.show(scene({ yaw: 90 }), pal, rgb, SIZE);
  reduced = true;
  s.show(scene({ yaw: 180 }), pal, rgb, SIZE);
  assert.deepEqual(turns, [0, null], "the turn under way ended");
  const n = f.calls.length;
  for (const cb of frames.splice(0)) cb();
  assert.equal(f.calls.length, n, "its queued frame draws nothing");
});

// @req ARCH-43
test("a pick is the key of the box whose ID the scene read back (a ring bar reads as its building), else null; dispose frees the scene and gives the context back", () => {
  const f = fakeGl({ w: SIZE.w, h: SIZE.h, pixel: [2, 0, 0, 255] });
  // No onTurn: a turn is not said.
  const s = cityStage(f.gl, { frame: () => {}, now: () => 0, still: () => false })!;
  assert.equal(s.pick(1, 1), null, "nothing drawn: nothing picked");
  s.show(scene({ yaw: 90 }), pal, rgb, SIZE);
  s.show(scene({ sel: "m/a" }), pal, rgb, SIZE);
  assert.equal(s.pick(10, 10), "m/a");
  f.state.pixel = [0, 0, 0, 0];
  assert.equal(s.pick(10, 10), null, "the ground");
  f.state.pixel = [9, 0, 0, 255];
  assert.equal(s.pick(10, 10), null, "an ID with no box");
  f.calls.length = 0;
  s.dispose();
  assert.ok(f.names().includes("deleteProgram"));
  assert.deepEqual(f.calls.at(-1), ["loseContext"], "the context is given back, not left for the collector");
  // A browser without WEBGL_lose_context: freed all the same, and a turn's frame queued before dispose draws nothing on the freed scene.
  const quiet = fakeGl({ lose: false });
  const frames: (() => void)[] = [];
  const q = cityStage(quiet.gl, { frame: (cb: () => void) => frames.push(cb), now: () => 0, still: () => false })!;
  q.show(scene({ yaw: 0 }), pal, rgb, SIZE);
  q.show(scene({ yaw: 90 }), pal, rgb, SIZE);
  q.dispose();
  assert.ok(quiet.names().includes("deleteProgram") && !quiet.names().includes("loseContext"));
  quiet.calls.length = 0;
  for (const cb of frames.splice(0)) cb();
  assert.deepEqual(quiet.calls, [], "the turn ended with the stage");
});

// @req ARCH-43 ARCH-22 PERF-8
test("cityDraw is the city as the page shows it, for the shell and bench:sim alike: the scene shown by the city and each module's family count strip written on the 2D overlay, as scStrips writes it", () => {
  const strip = ["S 2", "cycles 1"];
  const s = scene({ yaw: 90, boxes: [{ ...boxes[0]!, strip }, boxes[1]!, boxes[2]!] });
  const overlay = () => { const c = makeDoc().createElement("canvas"); [c.width, c.height] = [SIZE.w, SIZE.h]; return c.getContext("2d") as unknown as { calls: unknown[][] }; };
  const shown: unknown[][] = [];
  const city = { show: (...a: unknown[]) => shown.push(a) };
  const over = overlay();
  cityDraw(city, over, s, pal, rgb, SIZE);
  assert.deepEqual(shown, [[s, pal, rgb, SIZE]], "the city shows the scene");
  const want = overlay();
  scStrips(want, s, pal, SIZE);
  assert.ok(want.calls.some((c) => c[0] === "fillText"), "the scene has a strip to write");
  assert.deepEqual(over.calls, want.calls, "its strips on the overlay");
});
