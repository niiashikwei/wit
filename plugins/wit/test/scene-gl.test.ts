// The WebGL2 3D city's core (ARCH-40, 2.15's phase-0 spike): scene/gl.js with its `gl` injected. Here
// it draws into a recording fake that keeps every call, so what reaches the GPU is checked in Node; the
// browser half (real WebGL2 under SwiftShader: frame budget, readPixels picking, context loss) is
// test/e2e/webgl-spike.spec.ts.
import assert from "node:assert/strict";
import { test } from "node:test";
import {
  GL_CUBE, GL_PICK_MAX, glColourId, glIdColour, glInstances, glProject, glScene, glViewMatrix,
} from "../web/src/scene/gl.js";
import { fakeGl } from "./helpers/fakeGl.ts";

const box = (id: number, x = 0, rgb = [10, 20, 30]) => ({ id, at: [x, 0, 0], size: [1, 2, 3], rgb });

// @req ARCH-40
test("a box's pick colour is its ID as three bytes, low byte first, and reads back to the same ID at every byte boundary up to 2^24 − 1", () => {
  assert.equal(GL_PICK_MAX, 2 ** 24 - 1);
  assert.deepEqual(glIdColour(1), [1, 0, 0]);
  assert.deepEqual(glIdColour(255), [255, 0, 0]);
  assert.deepEqual(glIdColour(256), [0, 1, 0]);
  assert.deepEqual(glIdColour(65535), [255, 255, 0]);
  assert.deepEqual(glIdColour(65536), [0, 0, 1]);
  assert.deepEqual(glIdColour(GL_PICK_MAX), [255, 255, 255]);
  for (const id of [1, 255, 256, 65535, 65536, GL_PICK_MAX]) assert.equal(glColourId(glIdColour(id)), id);
  assert.equal(glColourId([0, 0, 0, 0]), 0, "the cleared background is no box");
  assert.equal(glColourId([1, 0, 0, 255]), 1, "the alpha byte is not part of the ID");
  // 0 is the background's, and an ID must fit in three bytes.
  for (const bad of [0, -1, GL_PICK_MAX + 1, 1.5, NaN]) assert.throws(() => glIdColour(bad), RangeError, String(bad));
});

// @req ARCH-40
test("one unit cube of 36 vertices, each with a face shade: the top brightest, the bottom darkest, the same for all six vertices of a face", () => {
  assert.ok(GL_CUBE instanceof Float32Array);
  assert.equal(GL_CUBE.length, 36 * 4);
  const verts = [...Array(36)].map((_, i) => [...GL_CUBE.slice(i * 4, i * 4 + 4)]);
  for (const v of verts) for (const c of v.slice(0, 3)) assert.ok(c === 0 || c === 1);
  const faces = [...Array(6)].map((_, f) => verts.slice(f * 6, f * 6 + 6));
  for (const f of faces) assert.equal(new Set(f.map((v) => v[3])).size, 1, "one shade per face");
  const top = faces.find((f) => f.every((v) => v[1] === 1))!;
  const bottom = faces.find((f) => f.every((v) => v[1] === 0))!;
  assert.equal(top[0]![3], 1);
  assert.equal(Math.min(...verts.map((v) => v[3]!)), bottom[0]![3]);
  // Each face covers its square: its six vertices use its four corners.
  for (const f of faces) assert.equal(new Set(f.map((v) => v.slice(0, 3).join())).size, 4);
});

// @req ARCH-40
test("boxes become two per-instance arrays: place and size as floats, colour and pick ID as bytes", () => {
  const d = glInstances([{ id: 256, at: [1, 2, 3], size: [4, 5, 6], rgb: [7, 8, 9] }, box(GL_PICK_MAX)]);
  assert.equal(d.n, 2);
  assert.ok(d.geom instanceof Float32Array && d.bytes instanceof Uint8Array);
  assert.deepEqual([...d.geom], [1, 2, 3, 4, 5, 6, 0, 0, 0, 1, 2, 3]);
  assert.deepEqual([...d.bytes], [7, 8, 9, 255, 0, 1, 0, 255, 10, 20, 30, 255, 255, 255, 255, 255]);
  assert.deepEqual(glInstances([]), { n: 0, geom: new Float32Array(0), bytes: new Uint8Array(0) });
  assert.throws(() => glInstances([box(0)]), RangeError, "a box needs an ID the picker can tell from the background");
});

// @req ARCH-40
test("the view matrix is an orthographic tilt about a centre: the centre lands mid-screen, yaw turns, pitch 90° looks straight down, and nearer is shallower", () => {
  const W = 400, H = 200;
  // The matrix is 32-bit floats, as GL takes it: within a thousandth of a pixel.
  const near = (a: number[], b: number[]) => a.every((x, i) => Math.abs(x - b[i]!) < 1e-3);
  const front = glViewMatrix({ center: [10, 0, 10], span: 20, yaw: 0, pitch: 0, aspect: 2 });
  assert.ok(front instanceof Float32Array && front.length === 16);
  assert.ok(near(glProject(front, [10, 0, 10], W, H), [200, 100]), "the centre is mid-screen");
  // span is the world height on screen; aspect widens x to match.
  assert.ok(near(glProject(front, [10, 10, 10], W, H), [200, 0]), "half a span up is the top edge");
  assert.ok(near(glProject(front, [30, 0, 10], W, H), [400, 100]), "a span right is the right edge at aspect 2");
  const down = glViewMatrix({ center: [0, 0, 0], span: 10, yaw: 0, pitch: Math.PI / 2, aspect: 1 });
  assert.ok(near(glProject(down, [0, 7, 0], 100, 100), [50, 50]), "looking down, height does not move a point on screen");
  assert.ok(near(glProject(down, [5, 0, 0], 100, 100), [100, 50]));
  assert.ok(near(glProject(down, [0, 0, -5], 100, 100), [50, 0]), "looking down, far z is the top edge");
  const turned = glViewMatrix({ center: [0, 0, 0], span: 10, yaw: Math.PI / 2, pitch: 0, aspect: 1 });
  assert.ok(near(glProject(turned, [0, 0, 5], 100, 100), [100, 50]), "a quarter turn brings +z to the right");
  // Depth: towards the camera (+z at no yaw or pitch) is smaller, inside [-1, 1] within half a span.
  const depth = (p: number[]) => front[2]! * p[0]! + front[6]! * p[1]! + front[10]! * p[2]! + front[14]!;
  assert.ok(depth([10, 0, 15]) < depth([10, 0, 10]) && depth([10, 0, 10]) < depth([10, 0, 5]));
  assert.ok(Math.abs(depth([10, 0, 20])) <= 1 && Math.abs(depth([10, 0, 0])) <= 1);
});

// @req ARCH-40
test("a scene builds one program and one vertex array, uploads the boxes once, and draws them all in one instanced call with depth and its clear colour", () => {
  const f = fakeGl();
  const scene = glScene(f.gl, { clear: [0.1, 0.2, 0.3, 1] });
  assert.deepEqual(f.names().filter((n) => n.startsWith("create")), ["createShader", "createShader", "createProgram", "createVertexArray", "createBuffer", "createBuffer", "createBuffer"]);
  const sources = f.calls.filter((c) => c[0] === "shaderSource").map((c) => c[2] as string);
  assert.ok(sources.every((s) => s.startsWith("#version 300 es")), "GLSL ES 3.00: WebGL2");
  assert.match(sources[0]!, /flat out vec4/, "the colour is not interpolated, so a pick ID arrives exact");
  // Per-instance attributes advance once per box.
  assert.deepEqual(f.calls.filter((c) => c[0] === "vertexAttribDivisor").map((c) => c.slice(1)), [[1, 1], [2, 1], [3, 1], [4, 1]]);
  assert.deepEqual(f.calls.filter((c) => c[0] === "vertexAttribPointer").map((c) => c.slice(1)), [
    [0, 4, "FLOAT", false, 16, 0], [1, 3, "FLOAT", false, 24, 0], [2, 3, "FLOAT", false, 24, 12], [3, 4, "UNSIGNED_BYTE", true, 8, 0], [4, 4, "UNSIGNED_BYTE", true, 8, 4],
  ]);
  assert.ok(f.calls.some((c) => c[0] === "bufferData" && c[2] === GL_CUBE), "the cube goes up once");

  f.calls.length = 0;
  scene.setBoxes([box(1), box(2, 3)]);
  const uploads = f.calls.filter((c) => c[0] === "bufferData");
  assert.equal(uploads.length, 2);
  assert.equal((uploads[0]![2] as Float32Array).length, 12);
  assert.equal((uploads[1]![2] as Uint8Array).length, 16);

  f.calls.length = 0;
  const m = glViewMatrix({ center: [0, 0, 0], span: 10, yaw: 0, pitch: 1, aspect: 2 });
  assert.equal(scene.draw(m), true);
  assert.deepEqual(f.calls, [
    ["bindFramebuffer", "FRAMEBUFFER", null],
    ["viewport", 0, 0, 200, 100],
    ["enable", "DEPTH_TEST"],
    ["clearColor", 0.1, 0.2, 0.3, 1],
    ["clear", 0x4100],
    ["useProgram", "Program#3"],
    ["uniformMatrix4fv", "loc:u_m", false, m],
    ["uniform1i", "loc:u_pick", 0],
    ["bindVertexArray", "VertexArray#4"],
    ["drawArraysInstanced", "TRIANGLES", 0, 36, 2],
    ["bindVertexArray", null],
  ]);
});

// @req ARCH-40
test("picking draws the ID colours into an offscreen target the canvas's size, reads the one pixel under the point (y from the top), and returns its box or 0", () => {
  const f = fakeGl({ pixel: [0, 1, 0, 255] });
  const scene = glScene(f.gl);
  scene.setBoxes([box(256)]);
  assert.equal(scene.pick(5, 5), 0, "nothing drawn yet: nothing to pick");
  const m = glViewMatrix({ center: [0, 0, 0], span: 10, yaw: 0, pitch: 1, aspect: 2 });
  scene.draw(m);
  f.calls.length = 0;
  assert.equal(scene.pick(20.7, 10.2), 256, "a point inside a pixel picks that pixel");
  const n = f.names();
  assert.deepEqual(n.filter((x) => x.startsWith("create")), ["createFramebuffer", "createRenderbuffer", "createRenderbuffer"]);
  assert.deepEqual(f.calls.filter((c) => c[0] === "renderbufferStorage").map((c) => c.slice(2)), [["RGBA8", 200, 100], ["DEPTH_COMPONENT24", 200, 100]]);
  assert.deepEqual(f.calls.filter((c) => c[0] === "framebufferRenderbuffer").map((c) => c[2]), ["COLOR_ATTACHMENT0", "DEPTH_ATTACHMENT"]);
  assert.deepEqual(f.calls.find((c) => c[0] === "clearColor"), ["clearColor", 0, 0, 0, 0], "the background reads as 0");
  assert.deepEqual(f.calls.find((c) => c[0] === "uniform1i"), ["uniform1i", "loc:u_pick", 1]);
  assert.deepEqual(f.calls.find((c) => c[0] === "readPixels")!.slice(1, 6), [20, 89, 1, 1, "RGBA"]);
  assert.deepEqual(f.calls.at(-1), ["bindFramebuffer", "FRAMEBUFFER", null], "the canvas is the target again after");
  assert.ok(n.indexOf("bindFramebuffer") < n.indexOf("drawArraysInstanced"));

  // The same size reuses the target; a new size replaces it.
  f.calls.length = 0;
  scene.pick(1, 1);
  assert.ok(!f.names().some((x) => x.startsWith("create")));
  f.state.w = 300;
  f.calls.length = 0;
  scene.pick(1, 1);
  assert.deepEqual(f.names().filter((x) => x.startsWith("delete")), ["deleteFramebuffer", "deleteRenderbuffer", "deleteRenderbuffer"]);
  assert.deepEqual(f.calls.filter((c) => c[0] === "renderbufferStorage").map((c) => c[3]), [300, 300]);

  // Outside the canvas there is nothing to pick, and nothing is read.
  f.calls.length = 0;
  for (const [x, y] of [[-1, 0], [0, -0.5], [300, 0], [0, 100], [NaN, 0]]) assert.equal(scene.pick(x!, y!), 0, `${x},${y}`);
  assert.deepEqual(f.calls, []);
});

// @req ARCH-40
test("on context loss the scene keeps the loss (so it can be restored), stops drawing and picking, and on restore rebuilds, re-uploads and redraws the last frame", () => {
  const f = fakeGl({ pixel: [3, 0, 0, 255] });
  let restores = 0;
  const scene = glScene(f.gl, { onRestore: () => { restores++; } });
  scene.setBoxes([box(1), box(2), box(3)]);
  const m = glViewMatrix({ center: [0, 0, 0], span: 10, yaw: 0, pitch: 1, aspect: 2 });
  scene.draw(m);
  scene.pick(0, 0);
  assert.equal(scene.lost(), false);

  f.state.lost = true;
  assert.equal(f.fire("webglcontextlost"), true, "preventDefault, or the browser never restores it");
  assert.equal(scene.lost(), true);
  f.calls.length = 0;
  assert.equal(scene.draw(m), false);
  assert.equal(scene.pick(0, 0), 0);
  scene.setBoxes([box(1), box(2), box(3), box(4)]);
  assert.deepEqual(f.calls, [], "nothing reaches a lost context");

  f.state.lost = false;
  f.fire("webglcontextrestored");
  assert.equal(scene.lost(), false);
  assert.equal(restores, 1);
  const n = f.names();
  assert.ok(n.includes("createProgram") && n.includes("createVertexArray"), "the program and vertex array are made again");
  assert.ok(!n.some((x) => x.startsWith("delete") && x !== "deleteShader"), "the old handles died with the context: nothing to delete but the new, linked shaders");
  assert.equal(f.calls.filter((c) => c[0] === "bufferData").length, 3, "the cube and the boxes set while lost");
  assert.deepEqual(f.calls.at(-2), ["drawArraysInstanced", "TRIANGLES", 0, 36, 4], "the last frame is drawn again");
  // The pick target is made again on the next pick.
  f.calls.length = 0;
  assert.equal(scene.pick(0, 0), 3);
  assert.ok(f.names().includes("createFramebuffer"));

  // The browser can also report the loss before isContextLost says so, and restore with nothing drawn yet.
  const g = fakeGl();
  const quiet = glScene(g.gl);
  g.fire("webglcontextlost");
  assert.equal(quiet.lost(), true);
  g.calls.length = 0;
  g.fire("webglcontextrestored");
  assert.ok(!g.names().includes("drawArraysInstanced"), "no frame to redraw");
});

// @req ARCH-40
test("a draw while the context is lost but before the event arrives does nothing, and lost() already says it is gone", () => {
  const f = fakeGl();
  const scene = glScene(f.gl);
  scene.setBoxes([box(1)]);
  f.state.lost = true;
  f.calls.length = 0;
  assert.equal(scene.draw(glViewMatrix({ center: [0, 0, 0], span: 1, yaw: 0, pitch: 0, aspect: 1 })), false);
  assert.equal(scene.pick(0, 0), 0);
  assert.equal(scene.lost(), true, "lost() agrees with draw and pick refusing");
  assert.deepEqual(f.calls, []);
});

// @req ARCH-40
test("a shader that does not compile or a program that does not link throws with GL's log", () => {
  assert.throws(() => glScene(fakeGl({ compiles: false }).gl), /scene\/gl: ERROR: 0:1: bad shader/);
  assert.throws(() => glScene(fakeGl({ links: false }).gl), /scene\/gl: link failed/);
});

// @req ARCH-40
test("dispose frees what the scene made and stops listening, and a disposed or lost scene frees nothing twice", () => {
  const f = fakeGl();
  const scene = glScene(f.gl);
  scene.draw(glViewMatrix({ center: [0, 0, 0], span: 1, yaw: 0, pitch: 0, aspect: 1 }));
  scene.pick(0, 0);
  f.calls.length = 0;
  scene.dispose();
  assert.deepEqual(f.names().sort(), ["deleteBuffer", "deleteBuffer", "deleteBuffer", "deleteFramebuffer", "deleteProgram", "deleteRenderbuffer", "deleteRenderbuffer", "deleteVertexArray"]);
  assert.equal(f.listeners.size, 0);
  f.calls.length = 0;
  scene.dispose();
  assert.deepEqual(f.calls, []);

  // Disposed without ever picking: no pick target to free.
  const h = fakeGl();
  glScene(h.gl).dispose();
  assert.ok(!h.names().includes("deleteFramebuffer"));

  const g = fakeGl();
  const lost = glScene(g.gl);
  g.fire("webglcontextlost");
  g.calls.length = 0;
  lost.dispose();
  assert.deepEqual(g.calls, [], "a lost context's handles are already gone");
  assert.equal(g.listeners.size, 0);
});

// @req ARCH-43
test("a box marked top is drawn over the boxes in front of it: its colour's alpha byte is 0 (255 otherwise), and the vertex shader moves such a box's depth to the front while keeping its own faces' order", () => {
  const d = glInstances([{ ...box(1), top: true }, box(2)]);
  assert.deepEqual([d.bytes[3], d.bytes[11]], [0, 255]);
  const f = fakeGl();
  glScene(f.gl);
  const vs = f.calls.find((c) => c[0] === "shaderSource")![2] as string;
  assert.match(vs, /if \(a_rgb\.a < 0\.5\) gl_Position\.z = gl_Position\.z \* 0\.001 - 0\.999;/);
  assert.match(vs, /v_c = u_pick \? a_id : vec4\(a_rgb\.rgb \* a_pos\.w, 1\.0\);/, "the alpha byte never reaches the colour: a top box is drawn opaque");
});
