// Shared SVG geometry for the paradigms (wheel, rings, globe): pure functions, exact numbers.
import assert from "node:assert/strict";
import { test } from "node:test";
import { arcPath, clamp, easeInOutCubic, lerp, orthographic, pathNum, polarToXY, ringSegment, segmentAngles, TAU } from "../web/src/paradigms/geometry.js";

const near = (a: number, b: number, eps = 1e-9) => assert.ok(Math.abs(a - b) < eps, `${a} ≈ ${b}`);

// @req UI-3
test("polar to x/y: angle 0 is 12 o'clock and angles run clockwise, as on a clock face", () => {
  near(TAU, Math.PI * 2);
  const top = polarToXY(50, 50, 10, 0);
  near(top.x, 50); near(top.y, 40);
  const right = polarToXY(50, 50, 10, TAU / 4);
  near(right.x, 60); near(right.y, 50);
  const bottom = polarToXY(0, 0, 2, TAU / 2);
  near(bottom.x, 0); near(bottom.y, 2);
  const left = polarToXY(0, 0, 1, (3 * TAU) / 4);
  near(left.x, -1); near(left.y, 0);
});

// @req UI-3
test("numbers in paths are rounded to two places with no -0, so SVG output is stable", () => {
  assert.deepEqual([2, -0.001, 1 / 3, 10.5, -0, 1e-12, -2.5, 99.999].map(pathNum), ["2", "0", "0.33", "10.5", "0", "0", "-2.5", "100"]);
});

// @req UI-3
test("arcs: a quarter is one small-arc sweep, more than half sets the large-arc flag, a full turn is two halves", () => {
  assert.equal(arcPath(0, 0, 10, 0, TAU / 4), "M0 -10 A10 10 0 0 1 10 0");
  assert.equal(arcPath(0, 0, 10, 0, (3 * TAU) / 4), "M0 -10 A10 10 0 1 1 -10 0");
  assert.equal(arcPath(0, 0, 10, 0, TAU), "M0 -10 A10 10 0 1 1 0 10 A10 10 0 1 1 0 -10");
  assert.equal(arcPath(0, 0, 10, TAU / 4, 0), "M10 0 A10 10 0 1 1 0 -10", "a reversed span runs clockwise the long way round");
  assert.equal(arcPath(0, 0, 10, 1, 1), "", "an empty span draws nothing");
});

// @req UI-3
test("ring segments: a closed annular sector, outer arc clockwise then inner arc back; a full ring is two circles", () => {
  assert.equal(ringSegment(0, 0, 5, 10, 0, TAU / 4), "M0 -10 A10 10 0 0 1 10 0 L5 0 A5 5 0 0 0 0 -5 Z");
  assert.equal(ringSegment(0, 0, 5, 10, 0, TAU), "M0 -10 A10 10 0 1 1 0 10 A10 10 0 1 1 0 -10 Z M0 -5 A5 5 0 1 0 0 5 A5 5 0 1 0 0 -5 Z");
  assert.equal(ringSegment(0, 0, 0, 10, 0, TAU / 2), "M0 -10 A10 10 0 0 1 0 10 L0 0 Z", "an inner radius of 0 is a pie slice");
  assert.equal(ringSegment(0, 0, 5, 10, 2, 2), "");
});

// @req UI-3
test("segment angles split a turn into n equal parts with an optional gap and start", () => {
  const four = segmentAngles(4);
  assert.equal(four.length, 4);
  near(four[1]!.a0, TAU / 4); near(four[1]!.a1, TAU / 2); near(four[1]!.mid, (3 * TAU) / 8);
  const gapped = segmentAngles(2, 0.1, TAU / 4);
  near(gapped[0]!.a0, TAU / 4 + 0.05); near(gapped[0]!.a1, TAU / 4 + TAU / 2 - 0.05);
  assert.deepEqual(segmentAngles(0), []);
  assert.deepEqual(segmentAngles(-3), []);
});

// @req UI-3
test("orthographic projection: the centre faces the viewer, the far side is hidden, north is up", () => {
  const c = orthographic(0, 0, 0, 0, 100, 200, 200);
  near(c.x, 200); near(c.y, 200); assert.equal(c.visible, true);
  const east = orthographic(90, 0, 0, 0, 100, 0, 0);
  near(east.x, 100); near(east.y, 0); assert.equal(east.visible, true, "the limb counts as visible");
  const north = orthographic(0, 45, 0, 0, 100, 0, 0);
  near(north.x, 0); near(north.y, -100 * Math.SQRT1_2);
  assert.equal(orthographic(180, 0, 0, 0, 100, 0, 0).visible, false);
  const tilted = orthographic(10, 50, 10, 50, 1, 0, 0);
  near(tilted.x, 0); near(tilted.y, 0); assert.equal(tilted.visible, true);
});

// @req UI-3
test("easing, interpolation and clamping for fly-to and spin (inputs outside 0..1 are clamped)", () => {
  assert.deepEqual([-1, 0, 0.25, 0.5, 0.75, 1, 2].map(easeInOutCubic), [0, 0, 0.0625, 0.5, 0.9375, 1, 1]);
  assert.equal(lerp(10, 20, 0.5), 15);
  assert.equal(lerp(10, 20, 0), 10);
  assert.deepEqual([clamp(-1, 0, 1), clamp(0.5, 0, 1), clamp(3, 0, 1)], [0, 0.5, 1]);
});
