// The 3D city's one projection (ARCH-43): web/src/scene/project.js places the layout's boxes on screen for both 3D
// renderers. The 2.5D canvas draws by it (scIso's points are its points, rounded), the WebGL2 city's matrix is the
// same map, and the browser's pixel probes (test/e2e/code-3d.spec.ts) compute where a building is from it.
import assert from "node:assert/strict";
import { test } from "node:test";
import { HX_BOX } from "../web/src/history/layout.js";
import { scIso } from "../web/src/scene/canvas.js";
import { glProject } from "../web/src/scene/gl.js";
import { CITY_TALL, CITY_TURN_MS, cityAt, cityMatrix, cityTurn, cityTurnYaw } from "../web/src/scene/project.js";

const SIZE = { w: 2000, h: 1200 };
const close = (a: number[], b: number[], eps: number) => a.length === b.length && a.every((x, i) => Math.abs(x - b[i]!) <= eps);

// @req ARCH-43 ARCH-24
test("cityTurn turns a layout point about the box's middle: exactly in quarter turns (the 2.5D canvas's steps), by the angle in between", () => {
  const [cx, cy] = [HX_BOX.w / 2, HX_BOX.h / 2];
  assert.deepEqual(cityTurn(cx + 3, cy + 4, 0), [3, 4]);
  assert.deepEqual(cityTurn(cx + 3, cy + 4, 90), [-4, 3]);
  assert.deepEqual(cityTurn(cx + 3, cy + 4, 180), [-3, -4]);
  assert.deepEqual(cityTurn(cx + 3, cy + 4, 270), [4, -3]);
  assert.deepEqual(cityTurn(cx + 3, cy + 4, 360), [3, 4], "a whole turn is none");
  assert.deepEqual(cityTurn(cx + 3, cy + 4, -90), [4, -3], "a quarter back is three on");
  assert.ok(close(cityTurn(cx + 10, cy, 45), [10 * Math.SQRT1_2, 10 * Math.SQRT1_2], 1e-9), "45°: halfway to a quarter turn");
  assert.ok(Math.abs(Math.hypot(...cityTurn(cx + 3, cy + 4, 123)) - 5) < 1e-9, "a turn keeps the distance from the middle");
});

// @req ARCH-43 ARCH-24
test("the 2.5D canvas draws by the shared projection: at each quarter turn scIso's roof and sides are cityAt's points, rounded to the hundredth", () => {
  const boxes = [
    { key: "m", kind: "module", x: 10, y: 20, w: 400, h: 300 },
    { key: "a", kind: "file", x: 20, y: 40, w: 100, h: 80, z: 30 },
    { key: "b", kind: "file", x: 600, y: 350, w: 33.3, h: 21.7, z: 6 },
  ];
  for (const yaw of [0, 90, 180, 270]) {
    const iso = scIso({ mode: "3d", yaw, sel: null, boxes }, SIZE) as { key: string; roof: number[][] }[];
    const at = cityAt(yaw, SIZE);
    for (const b of boxes) {
      const roof = iso.find((x) => x.key === b.key)!.roof;
      const corners = [[b.x, b.y], [b.x + b.w, b.y], [b.x + b.w, b.y + b.h], [b.x, b.y + b.h]].map(([x, y]) => at(x!, y!, b.z ?? 0).map((v: number) => +v.toFixed(2)));
      // The roof is the corners in the turned order: the same four points.
      assert.deepEqual([...roof].map((p) => p.join()).sort(), corners.map((p) => p.join()).sort(), `${b.key} at ${yaw}°`);
    }
  }
});

// @req ARCH-43
test("cityAt fits the whole box, up to the tallest building, inside the canvas at any yaw, centred", () => {
  for (const yaw of [0, 30, 45, 90, 135, 200, 270]) {
    const at = cityAt(yaw, SIZE);
    const pts = [[0, 0], [HX_BOX.w, 0], [HX_BOX.w, HX_BOX.h], [0, HX_BOX.h]].flatMap(([x, y]) => [at(x!, y!, 0), at(x!, y!, CITY_TALL)]);
    const xs = pts.map((p) => p[0]!);
    const ys = pts.map((p) => p[1]!);
    assert.ok(Math.min(...xs) >= 8 - 1e-6 && Math.max(...xs) <= SIZE.w - 8 + 1e-6 && Math.min(...ys) >= 8 - 1e-6 && Math.max(...ys) <= SIZE.h - 8 + 1e-6, `inside the 8 px pad at ${yaw}°`);
    assert.ok(Math.abs(Math.min(...xs) + Math.max(...xs) - SIZE.w) < 1e-6 && Math.abs(Math.min(...ys) + Math.max(...ys) - SIZE.h) < 1e-6, `centred at ${yaw}°`);
  }
});

// @req ARCH-43
test("the WebGL2 city's matrix is the same map: a world point (layout x, height, layout y) lands where cityAt puts it, at quarter turns and between; nearer is shallower, all inside the depth range", () => {
  const pts = [[0, 0, 0], [1000, 0, 600], [123.4, 66, 456.7], [500, 10, 300], [999, 2, 1]];
  for (const yaw of [0, 90, 180, 270, 45, 12.5, 333]) {
    const m = cityMatrix(yaw, SIZE);
    assert.ok(m instanceof Float32Array && m.length === 16);
    const at = cityAt(yaw, SIZE);
    // The matrix is 32-bit floats, as GL takes it: within a hundredth of a pixel.
    for (const [x, y, z] of pts) assert.ok(close(glProject(m, [x!, z!, y!], SIZE.w, SIZE.h), at(x!, y!, z!), 0.01), `${x},${y},${z} at ${yaw}°`);
    const depth = (x: number, y: number, z: number) => m[2]! * x + m[6]! * z + m[10]! * y + m[14]!;
    for (const [x, y] of [[0, 0], [1000, 0], [1000, 600], [0, 600]]) for (const z of [0, CITY_TALL]) assert.ok(Math.abs(depth(x!, y!, z)) < 1, `${x},${y},${z} inside the depth range at ${yaw}°`);
    assert.ok(depth(500, 300, 20) < depth(500, 300, 0), `taller is nearer at ${yaw}°`);
  }
  // Looking down at the turned ground, the point that comes down the screen is the nearer: the canvas draws it later.
  const m = cityMatrix(0, SIZE);
  const depth = (x: number, y: number) => m[2]! * x + m[10]! * y + m[14]!;
  assert.ok(depth(600, 400) < depth(400, 200), "further along x and y (lower on screen) is nearer");
  assert.ok(Math.abs(depth(600, 200) - depth(400, 400)) < 1e-6, "a line across the screen is one depth");
});

// @req ARCH-43
test("a turn eases between quarter turns the short way round: halfway is 45° on, a turn through north wraps, and t = 1 is exactly the end", () => {
  assert.equal(CITY_TURN_MS, 400);
  assert.equal(cityTurnYaw(0, 90, 0), 0);
  assert.equal(cityTurnYaw(0, 90, 0.5), 45);
  assert.equal(cityTurnYaw(0, 90, 1), 90);
  assert.equal(cityTurnYaw(270, 0, 0.5), 315, "270 → 0 goes on through 315");
  assert.equal(cityTurnYaw(0, 270, 0.5), 315, "0 → 270 goes back through 315");
  assert.equal(cityTurnYaw(90, 0, 0.25), 67.5);
  assert.equal(cityTurnYaw(45.3, 180, 1), 180, "the end is the end, never a float off it");
  assert.equal(cityTurnYaw(0, 90, 2), 90, "past the end stays there");
  assert.equal(cityTurnYaw(10, 90, -1), 10, "before the start stays there");
});
