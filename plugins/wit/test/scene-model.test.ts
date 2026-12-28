// The stage's model (ARCH-24, UX-22; web/src/scene/model.js): what the page keeps of the Map out of its HTML, a
// canvas's scene and the Map's last drawing, each under the key its element names.
import assert from "node:assert/strict";
import { test } from "node:test";
import { SC_MAP_FIGURE, SC_MAP_SCENE, scHeldOf, scHold, scSceneOf } from "../web/src/scene/model.js";

// @req ARCH-24
test("the model holds a value under a key and gives the key back; a later value takes the key's place (the page shows one Map); a key nothing was held under holds nothing", () => {
  const first = { n: 0 };
  assert.equal(scHold("k", first), "k");
  assert.equal(scHeldOf("k"), first, "the value itself, never a copy");
  const second = { n: 1 };
  scHold("k", second);
  assert.equal(scHeldOf("k"), second);
  assert.equal(scHeldOf("nope"), null);
  assert.equal(scHeldOf(null), null);
  assert.notEqual(SC_MAP_SCENE, SC_MAP_FIGURE, "the scene and the figure each have their own");
});

// @req ARCH-24
test("a canvas's scene is read from the model by the key the element names (data-scene-id); an element with none, or none at all, is null", () => {
  const scene = { mode: "2d", boxes: [] };
  scHold(SC_MAP_SCENE, scene);
  const el = (v: string | null) => ({ getAttribute: (k: string) => (k === "data-scene-id" ? v : null) });
  assert.equal(scSceneOf(el(SC_MAP_SCENE)), scene);
  assert.equal(scSceneOf(el(null)), null);
  assert.equal(scSceneOf(null), null);
});
