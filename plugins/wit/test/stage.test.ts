// The Map's stage as an island (UX-22; web/src/scene/stage.js): keepMorph puts a redrawn page in place around the
// stage, which stays the same element with its tree and keyboard focus, patched where it changed; a link change of
// the stage's own keys alone redraws in place; the designs' observers ignore the stage; one table picks the renderer.
import assert from "node:assert/strict";
import { matrixMount } from "../web/src/paradigms/matrix.js";
import { samMount } from "../web/src/paradigms/samsara.js";
import { test } from "node:test";
import { keepMorph, rendererFor, SC_RELEASE, SC_RENDERERS, SC_STAGE_KEYS, scMorph, scOutside, scStageOnly, scYaw } from "../web/src/scene/stage.js";
import { SVG_MAX_NODES } from "../web/src/history/lod.js";
import { makeDoc, makePage, makeWin } from "./helpers/standinDom.ts";

/** A summary as the Code tab draws it: a headline, the stage (its tree with items and a scale) and a table under it. */
const page = (o: { head?: string; act?: string; scale?: string; cells?: string[]; rows?: number; mini?: boolean } = {}) =>
  `<div class="sum"><p class="headline">${o.head ?? "Code"}</p><section class="cv"><figure class="hx-map">` +
  `<div id="code-stage" data-keep="code-stage" data-sel="${o.act ?? "a"}"><div class="hx-bar"><span class="hx-scale">${o.scale ?? "100%"}</span></div>` +
  `<div class="hx-stage"><div id="hx-tree" role="tree" tabindex="0" aria-activedescendant="sc-n-${o.act ?? "a"}"><svg>${(o.cells ?? ["a", "b"]).map((c) => `<a id="sc-n-${c}" role="treeitem"><rect width="1"/></a>`).join("")}</svg></div>${o.mini ? '<svg class="hx-mini"></svg>' : ""}</div></div>` +
  `<table><tbody>${"<tr><td>row</td></tr>".repeat(o.rows ?? 1)}</tbody></table></figure></section></div>`;

function mount(html: string) {
  const doc = makeDoc();
  doc.show(html);
  const tpl = () => doc.createElement("template");
  return { doc, main: doc.main, draw: (next: string) => { const t = tpl(); t.innerHTML = next; return keepMorph(doc.main, t, "[data-keep]"); } };
}

// @req UX-22
test("keepMorph: the page around the stage is drawn again, the stage and its tree stay the same elements with keyboard focus, patched where they changed", () => {
  const { doc, main, draw } = mount(page());
  const host = main.querySelector("#code-stage");
  const tree = main.querySelector("#hx-tree");
  const headline = main.querySelector(".headline");
  tree.focus();
  assert.equal(draw(page({ head: "Code, again", rows: 3, act: "b", scale: "200%", cells: ["a", "b", "c"], mini: true })), true);
  assert.equal(main.querySelector("#code-stage"), host, "the same stage");
  assert.equal(main.querySelector("#hx-tree"), tree, "the same tree");
  assert.equal(doc.activeElement, tree, "focus never moved");
  assert.notEqual(main.querySelector(".headline"), headline, "the rest is drawn again, as innerHTML would");
  assert.equal(main.querySelector(".headline").text, "Code, again");
  assert.equal(main.querySelectorAll("tr").length, 3);
  assert.deepEqual([host.getAttribute("data-sel"), tree.getAttribute("aria-activedescendant"), main.querySelector(".hx-scale").text], ["b", "sc-n-b", "200%"], "the stage's own figures patched");
  assert.deepEqual(main.querySelectorAll(`[role="treeitem"]`).map((e: { id: string }) => e.id), ["sc-n-a", "sc-n-b", "sc-n-c"]);
  assert.ok(main.querySelector(".hx-mini"), "a new part of the stage added");
  assert.equal(main.innerHTML, mount(page({ head: "Code, again", rows: 3, act: "b", scale: "200%", cells: ["a", "b", "c"], mini: true })).main.innerHTML, "the same markup as drawing it afresh");
  // Back: the mini-map and an item removed; a kept item stays the same element.
  const a = main.querySelector("#sc-n-a");
  draw(page());
  assert.equal(main.querySelector("#sc-n-a"), a);
  assert.ok(!main.querySelector(".hx-mini") && !main.querySelector("#sc-n-c"));
  assert.equal(main.querySelector("#hx-tree"), tree);
});

// @req UX-22
test("keepMorph: drawing the same page again writes nothing inside the stage; with no stage on either side, or another one, the page is simply replaced", () => {
  const { doc, main, draw } = mount(page());
  const host = main.querySelector("#code-stage");
  const before = doc.writes;
  const t = doc.createElement("template");
  t.innerHTML = page();
  const tplWrites = doc.writes;
  scMorph(host, t.content.querySelector("#code-stage"));
  assert.equal(doc.writes, tplWrites, "an unchanged stage: not one write");
  assert.ok(tplWrites >= before);
  assert.equal(draw("<p>Tests</p>"), false, "no stage in the new page");
  assert.equal(main.innerHTML, "<p>Tests</p>");
  assert.equal(draw(page()), false, "no stage in the old page");
  const other = page().replace('id="code-stage"', 'id="other-stage"');
  const kept = main.querySelector("#code-stage");
  assert.equal(draw(other), false, "another stage");
  assert.notEqual(main.querySelector("[data-keep]"), kept);
  // A path of other elements to the stage: drawn afresh.
  draw(page());
  assert.equal(draw(page().replace('<section class="cv">', '<article class="cv">').replace("</section>", "</article>")), false);
});

// @req UX-22
test("scMorph: matches children by id, else by place and tag; a node whose text changed takes the new markup; attributes that went are removed", () => {
  const doc = makeDoc();
  doc.show('<div id="x" class="a" data-old="1"><b id="k">1</b><i>t</i><u>u</u></div>');
  const x = doc.main.querySelector("#x");
  const k = x.querySelector("#k");
  const t = doc.createElement("template");
  t.innerHTML = '<div id="x" class="b"><i>t2</i><b id="k">1</b><s>s</s></div>';
  scMorph(x, t.content.querySelector("#x"));
  assert.equal(x.querySelector("#k"), k, "kept by id, moved into place");
  assert.equal(doc.main.innerHTML, '<div id="x" class="b"><i>t2</i><b id="k">1</b><s>s</s></div>');
  doc.show('<p>one</p>');
  const p = doc.main.querySelector("p");
  t.innerHTML = '<p><b>two</b></p>';
  scMorph(p, t.content.querySelector("p"));
  assert.equal(p.innerHTML, "<b>two</b>", "own text differs: the new markup");
});

// @req UX-22
test("a link change of only the stage's own keys (sel, zoom, colour, d3, the playhead at) on the Code tab's Map is the stage's; anything else, another View or another tab is not", () => {
  const at = { view: "code", focus: "src", pic: null, colour: null, sel: null, zoom: null, d3: null, range: "7d" };
  assert.deepEqual(SC_STAGE_KEYS, ["sel", "zoom", "colour", "d3", "at"]);
  for (const k of SC_STAGE_KEYS) assert.equal(scStageOnly(at, { ...at, [k]: "1" }), true, k);
  assert.equal(scStageOnly(at, { ...at, sel: "a", zoom: "2_1_1", colour: "size", d3: "90" }), true);
  assert.equal(scStageOnly(at, at), false, "nothing changed");
  assert.equal(scStageOnly(at, { ...at, focus: "src/a" }), false);
  assert.equal(scStageOnly(at, { ...at, sel: "a", range: "30d" }), false);
  assert.equal(scStageOnly(at, { ...at, pic: "tests", sel: "a" }), false);
  assert.equal(scStageOnly({ ...at, view: "flow" }, { ...at, sel: "a" }), false);
  assert.equal(scStageOnly(at, { ...at, view: "flow", sel: "a" }), false);
});

// @req UX-22
test("a design's observer acts on records outside the stage only: records all inside [data-keep] are the stage's", () => {
  const doc = makeDoc();
  doc.show('<div id="code-stage" data-keep="code-stage"><span id="in">1</span></div><p id="out">2</p>');
  const inside = doc.main.querySelector("#in");
  const out = doc.main.querySelector("#out");
  assert.equal(scOutside([{ target: inside }]), false);
  assert.equal(scOutside([{ target: inside }, { target: out }]), true);
  assert.equal(scOutside([{ target: { nodeType: 3, parentElement: inside } }]), false, "a text node inside");
  assert.equal(scOutside(undefined), true, "no records given: act");
  assert.equal(scOutside([]), true, "an empty list (a stand-in's nudge): act");
});

// @req ARCH-24 ARCH-11 ARCH-43
test("rendererFor: SVG up to SVG_MAX_NODES boxes, a canvas above it and for 2.5D; from 2.15 WebGL2 for 3D where the browser has it, unless forced colours; yaw kept in 90° steps", () => {
  assert.equal(SC_RELEASE, "2.15");
  assert.deepEqual(rendererFor({ mode: "2d", boxes: SVG_MAX_NODES }), { renderer: "svg", yaw: 0 });
  assert.deepEqual(rendererFor({ mode: "2d", boxes: SVG_MAX_NODES + 1 }), { renderer: "canvas", yaw: 0 });
  assert.deepEqual(rendererFor({ mode: "3d", boxes: 3, yaw: 100 }), { renderer: "canvas", yaw: 90 }, "no WebGL2: the 2.5D canvas");
  assert.deepEqual(rendererFor({ mode: "3d", boxes: 3, caps: { webgl2: true } }, "2.12"), { renderer: "canvas", yaw: 0 }, "2.12 has no WebGL2");
  assert.deepEqual(rendererFor({ mode: "3d", boxes: 3, caps: { webgl2: true } }), { renderer: "webgl2", yaw: 0 });
  assert.deepEqual(rendererFor({ mode: "3d", boxes: 3_000, caps: { webgl2: true }, yaw: 270 }), { renderer: "webgl2", yaw: 270 });
  assert.deepEqual(rendererFor({ mode: "3d", boxes: 3, caps: { webgl2: true, forced: true } }), { renderer: "canvas", yaw: 0 }, "forced colours: the canvas's system colours and hatches");
  assert.deepEqual(rendererFor({ mode: "2d", boxes: SVG_MAX_NODES + 1, caps: { webgl2: true } }), { renderer: "canvas", yaw: 0 }, "2D never draws in WebGL2");
  assert.deepEqual(rendererFor({ mode: "2d", boxes: 11, caps: { svgMax: 10 } }), { renderer: "canvas", yaw: 0 });
  assert.deepEqual(rendererFor({}), { renderer: "svg", yaw: 0 });
  assert.deepEqual(SC_RENDERERS.map((r) => r.renderer), ["webgl2", "canvas", "svg"]);
  assert.deepEqual([scYaw(0), scYaw(-90), scYaw(270), scYaw(360), scYaw(44), scYaw(46), scYaw("x")], [0, 270, 270, 0, 0, 90, 0]);
});

// @req UX-22
test("every design's observer of the page skips changes inside the stage: mounted on a stand-in page, records all inside the stage do nothing, a record outside it does the design's work", () => {
  for (const [name, mount] of [["matrix", matrixMount], ["samsara", samMount]] as const) {
    const real = makeDoc();
    real.show('<div id="code-stage" data-keep="code-stage"><svg><a id="in"></a></svg></div><p id="out">2</p>');
    // The design's work reads the page: count what it reads of the document while its observer runs.
    let reads = 0;
    let counting = false;
    const doc = new Proxy(real, { get: (t, k) => { if (counting) reads++; const v = Reflect.get(t, k); return typeof v === "function" ? v.bind(t) : v; } });
    const hears: Record<string, ((e: object) => void)[]> = {};
    const win = Object.assign(makeWin(), {
      getComputedStyle: () => ({ getPropertyValue: () => "" }), location: { hash: "" },
      addEventListener: (k: string, f: (e: object) => void) => { (hears[k] ??= []).push(f); }, removeEventListener: () => {}, requestAnimationFrame: () => 0, cancelAnimationFrame: () => {},
    });
    mount(doc as never, win, Object.assign(makePage({}), { projects: () => ({ list: [], current: null }), setProject: () => {} }) as never);
    // Samsara's observer turns its wheels: a view change starts a turn.
    win.location.hash = "#flow";
    for (const f of hears.hashchange ?? []) f({});
    const observer = win.observers.find((o: { on: boolean }) => o.on);
    assert.ok(observer, `${name} observes the page`);
    const run = (target: unknown) => {
      reads = 0;
      counting = true;
      observer.cb([{ target }]);
      counting = false;
      return reads;
    };
    assert.equal(run(real.main.querySelector("#in")), 0, `${name}: a change inside the stage is skipped`);
    assert.equal(run({ nodeType: 3, parentElement: real.main.querySelector("#in") }), 0, `${name}: a text change inside it too`);
    assert.ok(run(real.main.querySelector("#out")) > 0, `${name}: a change outside it does the design's work`);
  }
});
