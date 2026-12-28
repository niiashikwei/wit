// The Code tab's Map renderer (ARCH-11, ARCH-22; web/src/code/map.js): HEAD's files nested in their modules in
// path order, each a named link; small cells counted, not drawn; a canvas above SVG_MAX_NODES and in 2.5D; the legend
// by the Colour by, families counted and folded, the filter and selection; the table twin; every string escaped.
import assert from "node:assert/strict";
import { test } from "node:test";
import { CV_MAP_ROWS, CV_STAGES, cvAggSaid, cvMapFit, cvRenderMap, cvRenderSymbols } from "../web/src/code/map.js";
import { hxNodeId } from "../web/src/history/gestures.js";
import { HX_LIMITS, SVG_MAX_NODES } from "../web/src/history/lod.js";
import { SC_FORCED_HATCH, SC_XRAY, scHeight, scIso, scXray } from "../web/src/scene/canvas.js";
import { SC_RELEASE, SC_RENDERERS } from "../web/src/scene/stage.js";
import { scHeldOf } from "../web/src/scene/model.js";
import { hxKeyHint } from "../web/src/history/gestures.js";
import { PRODUCT_ORDER } from "../web/src/lens.js";

type Flag = { family: string; observed: boolean };
type File = { path: string; group: string; bytes: number; scanned: boolean; nloc: number | null; complexity: number | null; churn: number; coverage: number | null; who: string | null; flags: Flag[] };
const file = (path: string, group: string, bytes: number, more: Partial<File> = {}): File => ({ path, group, bytes, scanned: true, nloc: 100, complexity: 4, churn: 10, coverage: 0.9, who: null, flags: [], ...more });
const href = (focus: string, to: { only?: string | null; sel?: string } = {}) => `#code?focus=${encodeURIComponent(focus)}${to.only ? `&only=${to.only}` : ""}${to.sel ? `&sel=${encodeURIComponent(to.sel)}` : ""}`;
const opts = (more: Record<string, unknown> = {}) => ({ focus: "", colour: "flags", href, tableHref: "#code?details=1", label: "Files", ...more });
const cells = (html: string) => [...html.matchAll(/<a class="cv-node hx-cell[^"]*"[^>]*data-path="([^"]*)"/g)].map((m) => m[1]);
/** The stage host's data: renderer, camera, yaw, x-ray count and selection (null when left out). */
const stage = (html: string) => {
  const host = /<div id="code-stage" data-keep="code-stage"([^>]*)>/.exec(html)![1]!;
  const at = (k: string) => new RegExp(` data-${k}="([^"]*)"`).exec(host)?.[1] ?? null;
  return { renderer: at("renderer"), camera: at("camera"), d3: at("d3"), xray: at("xray"), sel: at("sel"), ...(at("agg") ? { agg: at("agg") } : {}) };
};
const unesc = (s: string) => s.replace(/&quot;/g, '"').replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&amp;/g, "&");
type Scene = { mode: string; yaw: number; sel: string | null; camera: { scale: number; x: number; y: number }; boxes: { key: string; kind: string; tone: string; dim?: boolean; z?: number; x: number; y: number; w: number; h: number; change?: string; pip?: boolean; touched?: boolean }[] };
/** The canvas's scene, as the page reads it: from the stage's model, by the key the canvas names. */
const scene = (html: string): Scene => scHeldOf(/<canvas class="hx-canvas"[^>]* data-scene-id="([^"]*)"/.exec(html)![1]!) as Scene;
/** The canvas's fallback list: each item's id, focus, position, the level's size and whether it is the active one. */
const fallback = (html: string) => [...html.matchAll(/<a class="hx-fbi[^"]*" href="[^"]*" data-focus="([^"]*)"[^>]*? id="([^"]*)"[^>]*aria-posinset="(\d+)" aria-setsize="(\d+)"( aria-selected="true")?/g)].map((m) => ({ focus: unesc(m[1]!), id: m[2]!, pos: Number(m[3]), size: Number(m[4]), selected: !!m[5] }));
const mods = (html: string) => [...html.matchAll(/<a class="cv-node hx-mod[^"]*"[^>]*data-focus="([^"]*)"[^>]*aria-label="([^"]*)"/g)].map((m) => [m[1], m[2]]);

// @req ARCH-11
test("the Map nests files in their modules in path order, loose files beside them; each file is a named link with its flags; the table twin lists them, each a link, with Show all as table", () => {
  const files = [
    file("Dockerfile", "", 3000, { scanned: false, nloc: null, complexity: null, coverage: null }),
    file("db/schema.sql", "db", 4000, { scanned: false, nloc: null, complexity: null, coverage: null }),
    file("src/a/x.ts", "src/a", 9000, { flags: [{ family: "cycles", observed: true }], who: "claude-code" }),
    file("src/a/y.ts", "src/a", 8000, { flags: [{ family: "solid", observed: false }] }),
    file("src/b/z.ts", "src/b", 7000),
  ];
  const map = { files, other: 2, capped: 0 };
  const before = structuredClone(map);
  const html = cvRenderMap(map, opts());
  assert.deepEqual(map, before, "never writes to its input");
  assert.match(html, /^<figure class="cv-fig cv-tree hx-map"><div id="code-stage" data-keep="code-stage" data-renderer="svg" data-camera="1_500_300"><div class="hx-bar">.*<div class="hx-stage"><div class="hx-tree" id="hx-tree" role="tree" tabindex="0" style="touch-action:pan-y" aria-label="Files" aria-describedby="hx-keys" aria-activedescendant="sc-n-[a-z0-9]+" data-focus="" data-items="8" data-flagged="3"><svg class="cv-svg hx-svg" viewBox="0 0 1000 600" role="none">/, "the tree says its items and how many are flagged (src/a, x.ts and y.ts), for the level's status line");
  assert.deepEqual(cells(html), ["Dockerfile", "db/schema.sql", "src/a/x.ts", "src/a/y.ts", "src/b/z.ts"]);
  assert.deepEqual(mods(html).map((m) => m[0]), ["db", "src/a", "src/b"]);
  assert.ok(html.indexOf('class="cv-node hx-mod"') < html.indexOf('class="cv-node hx-cell'), "module boxes are drawn under the files");
  assert.ok(html.includes('aria-label="src/a, module: 2 files, 2 flagged: single responsibility 1 (likely), import cycle 1 (observed)"'), "a module's name counts each family it holds (UX-23)");
  assert.ok(html.includes(`data-flags="cycles" data-sev="2" role="treeitem" id="${hxNodeId("src/a/x.ts")}" tabindex="-1" aria-level="1" aria-posinset="5" aria-setsize="8" aria-label="src/a/x.ts, file: Medium, 1 flag: import cycle (observed)"`));
  assert.ok(html.includes('class="cv-node hx-cell hx-none hx-act" href="#code?focus=Dockerfile"'), "not scanned: hatched (and the first item, active)");
  assert.match(html, /2 other files \(generated, lockfiles, assets and the like\) are not on the Map\./);
  // The legend: the families with counts, the rest folded, the filter links.
  assert.ok(html.includes('<li class="hx-fam" data-family="solid"><a href="#code?focus=&amp;only=solid">'));
  assert.ok(html.includes('data-family="cycles"') && !html.includes('data-family="hotspot"'));
  assert.match(html, /<p class="hx-fold meta">6 more kinds, none here<\/p>/, "History's test-first among them (2.13), and SOLID's L and I (2.14)");
  assert.ok(html.includes("<summary>How to read the map</summary>"));
  assert.ok(html.includes(">Not measured</li>"), "a hatched cell puts Not measured in the legend");
  // The table twin.
  const rows = [...html.matchAll(/<tr><th scope="row"><a href="([^"]*)" data-focus="([^"]*)">/g)].map((m) => [m[1], m[2]]);
  assert.deepEqual(rows.map((r) => r[1]), files.map((f) => f.path));
  assert.ok(html.includes("<td>Claude Code</td><td>import cycle (observed)</td>") && html.includes("<td>–</td><td>none</td>"));
  assert.match(html, /<a class="hx-all" href="#code\?details=1">Show all as table<\/a>/);
  assert.ok(!html.includes("Showing"), "under the cap, no count");
});

// @req ARCH-11
test("at a module, its own files are loose and labelled below it; a file too small to draw is counted in its module's name and label, or in a note when loose", () => {
  const files = [
    file("src/a/big.ts", "src/a", 1_000_000),
    file("src/a/tiny.ts", "src/a", 1, { flags: [{ family: "hotspot", observed: true }] }),
    file("src/a/c/deep.ts", "src/a/c", 900_000),
    file("src/a/c/dot.ts", "src/a/c", 1),
    file("src/a/c/speck.ts", "src/a/c", 1, { flags: [{ family: "cycles", observed: true }] }),
  ];
  const html = cvRenderMap({ files, other: 1, capped: 4 }, opts({ focus: "src/a" }));
  assert.deepEqual(cells(html), ["src/a/big.ts", "src/a/c/deep.ts"]);
  assert.deepEqual(mods(html), [["src/a/c", "src/a/c, module: 3 files, 1 flagged: import cycle 1 (observed), 2 too small to draw"]]);
  assert.match(html, /<text class="hx-ml"[^>]*>c \+2 too small \(1 flagged\)<\/text>/, "the module's label: below the focus, with what it hides, said as the files too small to draw, not the module's own count");
  assert.match(html, /1 more file is too small to draw \(1 flagged\); the table lists them\./);
  assert.match(html, /The last commit has more files than Wit reads \(5 read\)\. 1 other file /);
  assert.match(html, /<text class="hx-l"[^>]*>big\.ts<\/text>/, "a file's label is its name");
  const two = cvRenderMap({ files: [file("a.ts", "", 1), file("b.ts", "", 1), file("c.ts", "", 1_000_000)], other: 0, capped: 0 }, opts());
  assert.match(two, /2 more files are too small to draw \(0 flagged\)/);
});

// @req ARCH-11 ARCH-24
test("above SVG_MAX_NODES files the level is drawn on a canvas: every box in the scene in tree order, the tree a fallback list of at most 200 items around the active one with the SVG's ids and the level's size; with no files it says so", () => {
  const files = Array.from({ length: 450 }, (_, i) => file(`m${i % 3}/f${String(i).padStart(5, "0")}.ts`, `m${i % 3}`, 100, i === 7 ? { flags: [{ family: "cycles", observed: true }] } : {})).sort((a, b) => (a.path < b.path ? -1 : 1));
  files.push(file("tiny/a.ts", "tiny", 1));
  const html = cvRenderMap({ files, other: 0, capped: 0 }, opts({ svgMax: 400, sel: files[300]!.path, colour: "size" }));
  assert.equal(stage(html).renderer, "canvas");
  assert.ok(!html.includes("hx-svg") && !html.includes('class="cv-node'), "no SVG drawing");
  assert.match(html, /<div class="hx-tree" id="hx-tree" role="tree"[^>]*><canvas class="hx-canvas" id="hx-canvas" data-renderer="canvas" width="2000" height="1200" aria-hidden="true" data-scene-id="map-scene"><\/canvas>/, "the 2D canvas names its renderer as the stage does");
  const sc = scene(html);
  assert.deepEqual([sc.mode, sc.yaw, sc.sel], ["2d", 0, files[300]!.path]);
  const keys = sc.boxes.map((b) => b.key);
  assert.equal(keys.length, files.length + 4, "every file, the tiny one too, and the four modules");
  assert.deepEqual(keys.filter((k) => !k.includes("/")), ["m0", "m1", "m2", "tiny"]);
  assert.ok(sc.boxes.every((b) => b.kind === (b.key.includes("/") ? "file" : "module") && b.z === undefined));
  assert.equal(new Set(sc.boxes.filter((b) => b.kind === "file").map((b) => b.tone)).size, 1, "Colour by size: every file the same size, one tone");
  assert.ok(sc.boxes.filter((b) => b.kind === "module").every((b) => b.tone === ""));
  const list = fallback(html);
  assert.equal(list.length, 200, "at most 200");
  assert.ok(list.every((x) => x.size === keys.length && x.id === hxNodeId(x.focus)));
  const pos = list.map((x) => x.pos);
  assert.ok(pos.every((p, i) => i === 0 || p === pos[i - 1]! + 1), "a window of the level, in its order");
  const act = list.find((x) => x.focus === files[300]!.path)!;
  assert.ok(act.selected && act.pos === keys.indexOf(files[300]!.path) + 1 && act.pos - pos[0]! === 100, "the active item in the middle of it");
  assert.deepEqual(list.map((x) => x.focus), keys.slice(pos[0]! - 1, pos[0]! + 199), "the scene's order");
  assert.match(html, /aria-activedescendant="([^"]+)"/);
  assert.equal(/aria-activedescendant="([^"]+)"/.exec(html)![1], hxNodeId(files[300]!.path));
  // At the level's start and end the window stays full; a filter dims and names what it leaves out.
  assert.equal(fallback(cvRenderMap({ files, other: 0, capped: 0 }, opts({ svgMax: 400 })))[0]!.pos, 1);
  const end = fallback(cvRenderMap({ files, other: 0, capped: 0 }, opts({ svgMax: 400, sel: files.at(-1)!.path })));
  assert.deepEqual([end.length, end.at(-1)!.pos], [200, keys.length]);
  const only = cvRenderMap({ files, other: 0, capped: 0 }, opts({ svgMax: 400, only: "cycles", sel: files[7]!.path }));
  const dims = scene(only).boxes.filter((b) => b.dim).length;
  assert.equal(dims, files.length - 1, "every file but the one with a cycle");
  assert.match(only, /<a class="hx-fbi hx-dim" href="[^"]*" data-focus="[^"]*" data-path="[^"]*" role="treeitem"[^>]*aria-label="[^"]*filtered out/);
  assert.match(cvRenderMap({ files: [], other: 3, capped: 0 }, opts()), /<figure class="cv-fig cv-tree hx-map"><p class="meta">No files to draw/);
  assert.equal(cells(cvRenderMap({ files, other: 0, capped: 0 }, opts({ svgMax: Infinity }))).length, files.length - 1, "svgMax raises the limit (the bench times SVG past it): every file but the one too small to draw");
  assert.equal(stage(cvRenderMap({ files: files.slice(0, SVG_MAX_NODES) , other: 0, capped: 0 }, opts())).renderer, "svg", "up to SVG_MAX_NODES: SVG");
});

// @req ARCH-24
test("2.5D (d3=<yaw>): the level on a canvas as buildings as tall as their complexity on flat module plates, turned by the yaw; the 3D button pressed, ⟲ and ⟳ shown, the zoom at Fit and gone; x-ray counted; above d3Aggregate boxes, modules only", () => {
  const files = [file("src/a.ts", "src", 5000, { complexity: 30 }), file("src/b.ts", "src", 4000, { complexity: null }), file("c.ts", "", 3000)];
  const flat = cvRenderMap({ files, other: 0, capped: 0 }, opts({ zoom: "2_400_300" }));
  assert.deepEqual(stage(flat), { renderer: "svg", camera: "2_400_300", d3: null, xray: null, sel: null });
  assert.match(flat, /<button type="button" class="hx-3d" data-d3="toggle" aria-pressed="false">3D<\/button>/);
  assert.ok(!flat.includes("data-yaw"));
  const html = cvRenderMap({ files, other: 0, capped: 0 }, opts({ d3: "90", zoom: "2_400_300", sel: "src/b.ts" }));
  assert.deepEqual(stage(html), { renderer: "canvas", camera: "1_500_300", d3: "90", xray: String((scIso(scene(html), { w: 2000, h: 1200 }) as { alpha: number }[]).filter((b) => b.alpha === SC_XRAY).length), sel: "src/b.ts" });
  assert.match(html, /data-d3="toggle" aria-pressed="true">3D<\/button><button type="button" data-yaw="left" aria-label="Turn left">⟲<\/button><button type="button" data-yaw="right" aria-label="Turn right">⟳<\/button>/);
  assert.ok(!html.includes('class="hx-zoom"') && !html.includes("hx-mini"), "no zoom in 2.5D");
  const sc = scene(html);
  assert.deepEqual([sc.mode, sc.yaw, sc.camera], ["3d", 90, { scale: 1, x: 500, y: 300 }]);
  assert.deepEqual(sc.boxes.map((b) => [b.key, b.z]), [["c.ts", scHeight(4)], ["src", undefined], ["src/a.ts", scHeight(30)], ["src/b.ts", scHeight(null)]].sort((a, b) => sc.boxes.findIndex((x) => x.key === a[0]) - sc.boxes.findIndex((x) => x.key === b[0])));
  assert.match(html, /How to read the map<\/summary><p>[^<]*In 3D a building's height is its complexity/);
  // Above d3Aggregate files 2.5D shows modules, each as tall as its most complex file; a selected file's module is the active item.
  const many = Array.from({ length: HX_LIMITS.d3Aggregate + 1 }, (_, i) => file(`m${i % 2}/f${String(i).padStart(5, "0")}.ts`, `m${i % 2}`, 100, { complexity: i % 2 ? 50 : i === 0 ? null : 3 }));
  many.push(file("z.ts", "", 100, { complexity: null }));
  const agg = cvRenderMap({ files: many, other: 0, capped: 0 }, opts({ d3: "0", sel: "m1/f00001.ts" }));
  const ab = scene(agg).boxes;
  assert.deepEqual(ab.map((b) => [b.key, b.kind, b.z]), [["m0", "module", scHeight(3)], ["m1", "module", scHeight(50)], ["z.ts", "file", scHeight(null)]]);
  assert.match(agg, /Simplified 3D: showing modules/);
  assert.equal(/aria-activedescendant="([^"]+)"/.exec(agg)![1], hxNodeId("m1"));
  assert.equal(scene(agg).sel, "m1", "the scene rings and x-rays the active module, not the file it can't draw");
  assert.equal(stage(agg).xray, String(scXray(scene(agg), { w: 2000, h: 1200 })));
  const unmeasured = many.map((f) => (f.group === "m0" ? { ...f, complexity: null } : f));
  assert.equal(scene(cvRenderMap({ files: unmeasured, other: 0, capped: 0 }, opts({ d3: "0" }))).boxes.find((b) => b.key === "m0")!.z, scHeight(null), "a module with nothing measured: the lowest");
});

// @req ARCH-29 ARCH-24
test("History on the canvas (2D above SVG_MAX_NODES files, and 2.5D): each file's box carries its change's outline class, its pip when a flag is new and the last step's tick; above d3Aggregate files each module carries its files' marks, the stage says data-agg, and cvAggSaid words the active module for the status line", () => {
  const hist = [
    { ...file("src/a.ts", "src", 5000, { complexity: 30 }), change: "modified", flags: [{ family: "cycles", observed: true, new: true }], touched: true },
    { ...file("src/b.ts", "src", 4000), change: "removed" },
    { ...file("src/c.ts", "src", 3000), change: "later" },
    file("d.ts", "", 3000),
  ];
  const sc = scene(cvRenderMap({ files: hist, other: 0, capped: 0 }, opts({ d3: "0", hist: true })));
  const marks = (k: string) => { const b = sc.boxes.find((x) => x.key === k)!; return [b.change ?? null, !!b.pip, !!b.touched]; };
  assert.deepEqual([marks("src/a.ts"), marks("src/b.ts"), marks("src/c.ts"), marks("d.ts")], [["hx-chg", true, true], ["hx-gone", false, false], ["hx-later", false, false], [null, false, false]]);
  // 2D above SVG_MAX_NODES: the same marks on the canvas's boxes.
  const big = [...hist, ...Array.from({ length: SVG_MAX_NODES }, (_, i) => file(`m/f${i}.ts`, "m", 50))];
  const flat = cvRenderMap({ files: big, other: 0, capped: 0 }, opts({ hist: true }));
  assert.equal(stage(flat).renderer, "canvas");
  assert.equal(scene(flat).boxes.find((b) => b.key === "src/b.ts")!.change, "hx-gone");
  // The canvas's fallback list names them as the SVG's cells do: changed, removed, not yet added, the new flag and the step's tick.
  const listed = cvRenderMap({ files: big, other: 0, capped: 0 }, opts({ hist: true, sel: "src/a.ts" }));
  const fbi = (k: string) => new RegExp(`<a class="hx-fbi[^"]*"[^>]*data-path="${k.replace(/[./]/g, "\\$&")}"[^>]*aria-label="([^"]*)"`).exec(listed)?.[1] ?? "";
  assert.match(fbi("src/a.ts"), /changed in range.*1 new in range.*changed at this step/, fbi("src/a.ts"));
  assert.match(fbi("src/b.ts"), /removed in range/);
  assert.match(fbi("src/c.ts"), /not yet added/);
  const others = [...listed.matchAll(/<a class="hx-fbi[^"]*"[^>]*data-path="m\/[^"]*"[^>]*aria-label="([^"]*)"/g)].map((m) => m[1]!);
  assert.ok(others.length && others.every((n) => !/in range|not yet added|at this step/.test(n)), "a file with no change has none of those words");
  // Modules only: a module carries a change when any of its files changed, a pip when any flag is new, a tick when the step touched any.
  const many = [...hist, ...Array.from({ length: HX_LIMITS.d3Aggregate }, (_, i) => file(`m/f${i}.ts`, "m", 50))];
  const agg = cvRenderMap({ files: many, other: 0, capped: 0 }, opts({ d3: "0", sel: "src/a.ts", hist: true }));
  const mod = (k: string) => scene(agg).boxes.find((b) => b.key === k)!;
  assert.deepEqual([mod("src").change, !!mod("src").pip, !!mod("src").touched], ["hx-chg", true, true]);
  assert.deepEqual([mod("m").change ?? null, !!mod("m").pip, !!mod("m").touched], [null, false, false]);
  assert.equal(stage(agg).agg, "modules");
  assert.equal(stage(cvRenderMap({ files: hist, other: 0, capped: 0 }, opts({ d3: "0" }))).agg, undefined, "not aggregated: no data-agg");
  assert.equal(cvAggSaid("src/m3", "src/m3/f300.ts"), "Simplified 3D: showing modules. src/m3 is active, the module of src/m3/f300.ts; 3 again shows the file.");
});

// @req ARCH-43
test("3D where the browser has WebGL2 (caps.webgl2): the same scene, tree and x-ray count as the 2.5D canvas's, on a canvas of its own (each renderer's canvas is named by it, id hx-<renderer> and data-renderer, so a page never reuses a 2D canvas for WebGL2 and the shell finds its driver by name), with a 2D overlay for the strips after it; forced colours keep the 2.5D canvas", () => {
  const files = [file("src/a.ts", "src", 5000, { complexity: 30 }), file("src/b.ts", "src", 4000, { complexity: null }), file("c.ts", "", 3000)];
  const o = opts({ d3: "90", sel: "src/b.ts" });
  const canvas = cvRenderMap({ files, other: 0, capped: 0 }, o);
  const gl = cvRenderMap({ files, other: 0, capped: 0 }, { ...o, caps: { webgl2: true } });
  assert.deepEqual(stage(gl), { ...stage(canvas), renderer: "webgl2" });
  assert.deepEqual(scene(gl), scene(canvas), "one scene for both 3D renderers");
  assert.match(gl, /<canvas class="hx-canvas" id="hx-webgl2" data-renderer="webgl2" width="2000" height="1200" aria-hidden="true" data-scene-id="map-scene"><\/canvas><canvas class="hx-over" width="2000" height="1200" aria-hidden="true"><\/canvas><div class="hx-fb"/);
  assert.match(canvas, /<canvas class="hx-canvas" id="hx-canvas" data-renderer="canvas" width="2000" height="1200"/);
  assert.ok(!canvas.includes("hx-over"), "the 2.5D canvas writes its strips itself");
  assert.equal(gl.replace('<canvas class="hx-over" width="2000" height="1200" aria-hidden="true"></canvas>', "").replaceAll("webgl2", "canvas"), canvas, "nothing else differs: the tree, legend and table are the same");
  assert.equal(stage(cvRenderMap({ files, other: 0, capped: 0 }, { ...o, caps: { webgl2: true, forced: true } })).renderer, "canvas");
  assert.equal(stage(cvRenderMap({ files, other: 0, capped: 0 }, { ...opts(), caps: { webgl2: true } })).renderer, "svg", "2D is never WebGL2");
  // History's marks (ARCH-29: each file's change outline, a new flag's pip, the step's tick) are the 2.5D canvas's, so History's 3D stays on it.
  const hist = cvRenderMap({ files: files.map((f, i) => (i ? f : { ...f, change: "modified", touched: true })), other: 0, capped: 0 }, { ...o, hist: true, caps: { webgl2: true } });
  assert.equal(stage(hist).renderer, "canvas");
  assert.equal(scene(hist).boxes.find((b) => b.key === "src/a.ts")!.change, "hx-chg");
});

// @req ARCH-22
test("the legend follows the Colour by: each ramp in words, Who wrote it by product with one neutral; a filter keeps its family listed and marked, dims the rest; a selection is ringed; an unknown colour is Flags", () => {
  const files = [file("a.ts", "", 5000, { who: "codex" }), file("b.ts", "", 5000, { who: "nova", flags: [{ family: "complexity", observed: true }] }), file("c.ts", "", 5000)];
  const who = cvRenderMap({ files, other: 0, capped: 0 }, opts({ colour: "who" }));
  assert.match(who, /<h4 id="hx-lg-h">Legend · Colour by Who wrote it<\/h4>/);
  assert.match(who, /class="hx-w2"[^>]*\/><\/svg>Codex CLI<\/li><li>.*class="hx-wx"[^>]*\/><\/svg>Another AI product<\/li><li>.*class="hx-w0"[^>]*\/><\/svg>No AI mark<\/li>/);
  const plain = cvRenderMap({ files: [files[0]!], other: 0, capped: 0 }, opts({ colour: "who" }));
  assert.ok(!plain.includes("Another AI product"));
  const cx = cvRenderMap({ files, other: 0, capped: 0 }, opts({ colour: "complexity" }));
  assert.ok(cx.includes("Colour by Complexity") && cx.includes("Over 40</li>") && !cx.includes(">Not measured</li>"));
  const odd = cvRenderMap({ files, other: 0, capped: 0 }, opts({ colour: "pie" }));
  assert.ok(odd.includes("Colour by Flags") && odd.includes("Severe</li>"));
  const only = cvRenderMap({ files, other: 0, capped: 0 }, opts({ only: "cycles", sel: "a.ts" }));
  assert.ok(only.includes('<li class="hx-fam" data-family="cycles"><a href="#code?focus=" aria-current="true">'), "a filter with no files stays listed, to clear it");
  assert.ok(only.includes('<span class="hx-n">0</span>'));
  assert.ok(only.includes('class="cv-node hx-cell hx-s0 hx-dim hx-sel hx-act"') && only.includes('<rect class="hx-ring"'));
  assert.ok(only.includes("Faded: filtered out") && only.includes("Ringed: selected"));
  assert.match(only, /aria-label="a\.ts, file: no flags, filtered out: only import cycle shown, selected"/);
});

// @req ARCH-11 PKG-10
test("the Map escapes every string from the answer", () => {
  const bad = '<img src=x onerror=alert(1)>"';
  const html = cvRenderMap({ files: [file(`src/${bad}.ts`, `src/${bad}`, 100, { who: bad, flags: [{ family: bad, observed: true }] })], other: 0, capped: 0 }, opts({ label: bad }));
  assert.ok(!html.includes("<img"));
  assert.ok(html.includes("&lt;img src=x onerror=alert(1)&gt;&quot;"));
});

// @req ARCH-22
test("small cells: a cell too narrow for its name shows none, a long name keeps its end; a legend with every family folds none, one short says one more kind", () => {
  const many = Array.from({ length: 400 }, (_, i) => file(`f${String(i).padStart(3, "0")}.ts`, "", 100));
  const crowd = cvRenderMap({ files: many, other: 0, capped: 0 }, opts());
  assert.equal(cells(crowd).length, 400);
  assert.ok((crowd.match(/<text class="hx-l"/g) ?? []).length < 200, "most have no room for a name");
  const long = cvRenderMap({ files: [file("a-very-long-file-name-that-will-not-fit-anywhere-in-a-cell-of-this-size.ts", "", 100), file("b.ts", "", 900)], other: 0, capped: 0 }, opts());
  assert.match(long, /<text class="hx-l"[^>]*>…[a-z-]*size\.ts<\/text>/);
  // A cut name keeps whole words only, so what a cell shows is always words of its name (axe's label-content-name-mismatch).
  const shown = /<text class="hx-l"[^>]*>…([^<]*)<\/text>/.exec(long)![1]!;
  assert.match(shown, /^[^a-z0-9]/, `starts at a word's edge: ${shown}`);
  const word = cvRenderMap({ files: [file("Averyveryverylongnamewithoutanybreakatall", "", 100), file("b.ts", "", 900)], other: 0, capped: 0 }, opts());
  assert.ok(!/<text class="hx-l"[^>]*>…/.test(word), "a cut name with no word to keep shows none");
  assert.equal(cvMapFit("short.ts", 10), "short.ts");
  assert.equal(cvMapFit("abcdef-ghij.ts", 8), "…ghij.ts", "the cut falls at a word's start: the word kept whole");
  assert.equal(cvMapFit("abcdef-ghij.ts", 7), "….ts", "the cut falls in a word: from the next edge");
  assert.equal(cvMapFit("Dockerfile", 6), "", "no edge to cut at: no label");
  const families = ["solid", "solid-l", "solid-i", "coupling", "cycles", "complexity", "hotspot", "tdd"];
  const all = cvRenderMap({ files: families.map((family, i) => file(`${i}.ts`, "", 100, { flags: [{ family, observed: true }] })), other: 0, capped: 0 }, opts());
  assert.ok(!all.includes("hx-fold"));
  const four = cvRenderMap({ files: families.slice(1).map((family, i) => file(`${i}.ts`, "", 100, { flags: [{ family, observed: true }] })), other: 0, capped: 0 }, opts());
  assert.match(four, /<p class="hx-fold meta">1 more kind, none here<\/p>/);
});

/** Each tree item's focus, position and set size, in the Map's (Hilbert) order. */
const items = (html: string) => [...html.matchAll(/data-focus="([^"]*)"[^>]*role="treeitem" id="([^"]*)" tabindex="-1" aria-level="1" aria-posinset="(\d+)" aria-setsize="(\d+)"/g)].map((m) => ({ focus: m[1]!, id: m[2]!, pos: Number(m[3]), size: Number(m[4]) })).sort((a, b) => a.pos - b.pos);
const activeOf = (html: string) => /id="hx-tree"[^>]*aria-activedescendant="([^"]*)"/.exec(html)?.[1];

// @req UX-23 ARCH-23
test("the Map is one tree: one tab stop whose active item is aria-activedescendant; every module and file drawn is a treeitem out of the tab order, its id from its path, in the layout's order with its position and the level's size; a filter's items are counted as shown", () => {
  const files = [file("src/a/x.ts", "src/a", 9000, { flags: [{ family: "cycles", observed: true }] }), file("src/a/y.ts", "src/a", 8000), file("src/b/z.ts", "src/b", 7000), file("top.ts", "", 6000)];
  const html = cvRenderMap({ files, other: 0, capped: 0 }, opts({ level: "system" }));
  const it = items(html);
  assert.deepEqual(it.map((i) => i.focus).sort(), ["src/a", "src/a/x.ts", "src/a/y.ts", "src/b", "src/b/z.ts", "top.ts"]);
  assert.deepEqual(it.map((i) => i.pos), [1, 2, 3, 4, 5, 6]);
  assert.ok(it.every((i) => i.size === 6 && i.id === hxNodeId(i.focus)));
  assert.ok(it.findIndex((i) => i.focus === "src/a") < it.findIndex((i) => i.focus === "src/a/x.ts"), "a module comes before its files");
  assert.equal((html.match(/tabindex="0"/g) ?? []).length, 1, "one tab stop");
  assert.equal(activeOf(html), it[0]!.id, "none selected: the first item is active");
  assert.match(html, new RegExp(`id="${it[0]!.id}" tabindex="-1"[^>]*aria-selected="true"`));
  assert.equal((html.match(/aria-selected="true"/g) ?? []).length, 1);
  assert.match(html, /<span class="hx-level" data-level="0">L0 System<\/span>/);
  assert.ok(html.includes(`<p class="meta hx-hint" id="hx-keys">${hxKeyHint({ d3: true })}</p>`), "the hint is the key table's, 3D's keys too");
  assert.ok(!html.includes("hx-shown"), "no filter, no count");
  // A selection is the active item, ringed; a filter counts what it keeps.
  const sel = cvRenderMap({ files, other: 0, capped: 0 }, opts({ level: "system", sel: "src/b/z.ts", only: "cycles" }));
  assert.equal(activeOf(sel), hxNodeId("src/b/z.ts"));
  assert.match(sel, /class="cv-node hx-cell hx-s0 hx-dim hx-sel hx-act"[^>]*data-focus="src\/b\/z\.ts"/);
  assert.match(sel, /<p class="meta hx-shown" role="status">1 of 4 files shown<\/p>/);
  assert.equal(activeOf(cvRenderMap({ files, other: 0, capped: 0 }, opts({ sel: "gone.ts" }))), it[0]!.id, "a selection not drawn here: the first");
  assert.match(cvRenderMap({ files, other: 0, capped: 0 }, opts({ level: "module", focus: "src" })), /data-level="1">L1 Module</);
  assert.match(cvRenderMap({ files, other: 0, capped: 0 }, opts({ sel: "src/b" })), /class="cv-node hx-mod hx-sel hx-act"[^>]*data-focus="src\/b"[^>]*aria-label="src\/b, module: 1 file, 0 flagged, selected"/, "a module selected is ringed too");
});

// @req ARCH-23 UX-25
test("the zoom control (−, the scale, + and Fit) and the camera: the link's zoom= sets the drawn part of the box; above 1× a mini-map, hidden from assistive technology, shows the level and the part in view, and the tree takes one finger", () => {
  const files = [file("src/a/x.ts", "src/a", 9000), file("src/b/z.ts", "src/b", 7000)];
  const fit = cvRenderMap({ files, other: 0, capped: 0 }, opts());
  assert.match(fit, /<div class="hx-zoom" role="group" aria-label="Zoom"><button type="button" id="hx-zoom-out" data-zoom="out" aria-label="Zoom out">−<\/button><span class="hx-scale">100%<\/span><button type="button" id="hx-zoom-in" data-zoom="in" aria-label="Zoom in">\+<\/button><button type="button" id="hx-zoom-fit" data-zoom="fit">Fit<\/button><\/div>/);
  assert.ok(!fit.includes("hx-mini"));
  assert.match(fit, /<div class="hx-tree" id="hx-tree" role="tree" tabindex="0" style="touch-action:pan-y"/, "at 1× one finger scrolls the page");
  const zoomed = cvRenderMap({ files, other: 0, capped: 0 }, opts({ zoom: "2_250_150" }));
  assert.match(zoomed, /<div class="hx-tree" id="hx-tree" role="tree" tabindex="0" style="touch-action:none"/, "zoomed, the Map takes one finger");
  assert.match(zoomed, /viewBox="0 0 500 300" role="none"/);
  assert.match(zoomed, /<span class="hx-scale">200%<\/span>/);
  assert.match(zoomed, /<svg class="hx-mini" viewBox="0 0 1000 600" aria-hidden="true" focusable="false">(<rect class="hx-mm"[^>]*\/>)+<rect class="hx-view" x="0" y="0" width="500" height="300"\/><\/svg>/);
  assert.equal((zoomed.match(/class="hx-mm"/g) ?? []).length, 2, "the mini-map draws the level's modules");
});

/** A file's answer as wit_codebase gives it: Router.handle and Router.mount, a free function, one over cyclomatic 10. */
const fileAnswer = { path: "src/api/router.ts", functions: [
  { name: "Router.handle", owner: "Router", startLine: 2, cyclomatic: 2, cognitive: 1, nloc: 4, flags: [] },
  { name: "Router.mount", owner: "Router", startLine: 6, cyclomatic: 1, cognitive: 0, nloc: 3, flags: [] },
  { name: "toolFor", owner: null, startLine: 10, cyclomatic: 14, cognitive: 9, nloc: 30, flags: [{ family: "complexity", observed: true }] },
] };
const symOpts = (more: Record<string, unknown> = {}) => opts({ level: "file", focus: "src/api/router.ts", label: "router.ts", ...more });

// @req ARCH-23 UX-23
test("the symbol level: a file's functions and methods in source order, sized by code lines, each a treeitem named Owner.name and its kind; over cyclomatic 10 flagged; what a function has no figure for is not measured; a function's focus makes it active and ringed; a table twin lists them", () => {
  const before = structuredClone(fileAnswer);
  const html = cvRenderSymbols(fileAnswer, symOpts());
  assert.deepEqual(fileAnswer, before, "never writes to its input");
  const it = items(html);
  assert.deepEqual(it.map((i) => i.focus), ["src/api/router.ts#Router.handle", "src/api/router.ts#Router.mount", "src/api/router.ts#toolFor"]);
  assert.match(html, /data-level="2">L2 File</);
  assert.match(html, /data-items="3" data-flagged="1">/, "its items and how many are flagged (toolFor)");
  assert.match(html, /aria-label="Router\.handle, method: no flags"/);
  assert.match(html, /aria-label="toolFor, function: Low, 1 flag: complexity and change risk \(observed\)"/);
  assert.match(html, /<text class="hx-l"[^>]*>toolFor<\/text>/, "a symbol's label is its name");
  assert.equal(activeOf(html), it[0]!.id);
  assert.match(html, /<caption>router\.ts, as a table<\/caption>/);
  const rows = [...html.matchAll(/<tr><th scope="row"><a href="([^"]*)" data-focus="([^"]*)">([^<]*)<\/a>/g)].map((m) => [m[2], m[3]]);
  assert.deepEqual(rows, [["src/api/router.ts#Router.handle", "Router.handle"], ["src/api/router.ts#Router.mount", "Router.mount"], ["src/api/router.ts#toolFor", "toolFor"]]);
  const l3 = cvRenderSymbols(fileAnswer, symOpts({ level: "function", focus: "src/api/router.ts#Router.mount" }));
  assert.match(l3, /data-level="3">L3 Symbol</);
  assert.equal(activeOf(l3), hxNodeId("src/api/router.ts#Router.mount"));
  assert.match(l3, /class="cv-node hx-cell hx-s0 hx-sel hx-act"[^>]*data-focus="src\/api\/router\.ts#Router\.mount"/);
  // At L3 the keys move the selection (sel=) off the focused function, and the active item follows it.
  assert.equal(activeOf(cvRenderSymbols(fileAnswer, symOpts({ level: "function", focus: "src/api/router.ts#Router.mount", sel: "src/api/router.ts#toolFor" }))), hxNodeId("src/api/router.ts#toolFor"));
  const churn = cvRenderSymbols(fileAnswer, symOpts({ colour: "churn" }));
  assert.match(churn, /class="cv-node hx-cell hx-none[^"]*"[^>]*aria-label="Router\.handle, method: churn not measured, no flags"/);
  assert.match(cvRenderSymbols(fileAnswer, symOpts({ colour: "complexity" })), /aria-label="toolFor, function: complexity 14, 1 flag/);
  assert.match(cvRenderSymbols({ path: "a.ts", functions: [] }, symOpts()), /No functions to draw/);
  assert.match(cvRenderSymbols(fileAnswer, symOpts({ colour: "pie" })), /Colour by Flags/, "an unknown colour is Flags");
  const tiny = { path: "a.ts", functions: [{ name: "big", owner: null, startLine: 1, cyclomatic: 1, cognitive: 0, nloc: 100_000, flags: [] }, { name: "speck", owner: null, startLine: 9, cyclomatic: 1, cognitive: 0, nloc: 1, flags: [] }] };
  const t = cvRenderSymbols(tiny, symOpts({ focus: "a.ts" }));
  assert.deepEqual(items(t).map((i) => i.focus), ["a.ts#big"], "a function too small to draw is no item");
  assert.match(t, /Too small to draw: 1; the table lists them\./);
  assert.match(t, /data-focus="a\.ts#speck">speck</, "the table does");
  // A function's flags are the answer's (wit_codebase applies the server's limit), not a limit of the page's own.
  const flagged = cvRenderSymbols({ path: "a.ts", functions: [{ name: "f", owner: null, startLine: 1, cyclomatic: 2, cognitive: 0, nloc: 5, flags: [{ family: "complexity", observed: true }] }] }, symOpts({ focus: "a.ts" }));
  assert.match(flagged, /aria-label="f, function: Low, 1 flag: complexity and change risk \(observed\)"/);
  // The hint leaves out 3D's keys: the symbol level has no 3D.
  assert.ok(html.includes(`id="hx-keys">${hxKeyHint({ d3: false })}</p>`));
});

// @req ARCH-23
test("above 1× the symbol level's mini-map draws the whole level: a box for each function drawn, and the part in view", () => {
  const html = cvRenderSymbols(fileAnswer, symOpts({ zoom: "2_250_150" }));
  assert.equal((html.match(/class="hx-mm"/g) ?? []).length, items(html).length, "each function drawn");
  assert.match(html, /<rect class="hx-view" x="0" y="0" width="500" height="300"\/>/);
});

// @req UX-23 ARCH-23
test("two functions of one name in a file (a getter and its setter, overloads) are two items: the first keeps path#name, the next path#name@2, each its own id and place; both link to path#name, the next with itself selected, and each name says its line", () => {
  const twins = { path: "a.ts", functions: [
    { name: "A.v", owner: "A", startLine: 2, cyclomatic: 1, cognitive: 0, nloc: 20, flags: [] },
    { name: "A.v", owner: "A", startLine: 5, cyclomatic: 1, cognitive: 0, nloc: 20, flags: [] },
    { name: "B.v", owner: "B", startLine: 9, cyclomatic: 1, cognitive: 0, nloc: 20, flags: [] },
  ] };
  const html = cvRenderSymbols(twins, symOpts({ focus: "a.ts" }));
  const it = items(html);
  assert.deepEqual(it.map((i) => i.focus), ["a.ts#A.v", "a.ts#A.v@2", "a.ts#B.v"]);
  assert.equal(new Set(it.map((i) => i.id)).size, 3, "three ids");
  assert.match(html, /<a class="[^"]*" href="#code\?focus=a\.ts%23A\.v&amp;sel=a\.ts%23A\.v%402" data-focus="a\.ts#A\.v@2" data-link="a\.ts#A\.v"/);
  assert.match(html, /<a class="[^"]*" href="#code\?focus=a\.ts%23A\.v" data-focus="a\.ts#A\.v" data-path/);
  assert.match(html, /aria-label="A\.v \(line 2\), method: /);
  assert.match(html, /aria-label="A\.v \(line 5\), method: /);
  assert.match(html, /aria-label="B\.v, method: /, "a name used once keeps no line");
  // At A.v's own level with the second selected, the second is active.
  assert.equal(activeOf(cvRenderSymbols(twins, symOpts({ level: "function", focus: "a.ts#A.v", sel: "a.ts#A.v@2" }))), hxNodeId("a.ts#A.v@2"));
  assert.match(html, /<a href="#code\?focus=a\.ts%23A\.v&amp;sel=a\.ts%23A\.v%402" data-focus="a\.ts#A\.v@2">A\.v \(line 5\)<\/a>/, "the table twin links the same way");
});

// @req ARCH-24
test("each renderer the stage's table picks in this release has a stage builder of its own name, and the stage says that name", () => {
  for (const r of SC_RENDERERS.filter((x) => Number(x.from.split(".")[1]) <= Number(SC_RELEASE.split(".")[1]))) assert.equal(typeof (CV_STAGES as Record<string, unknown>)[r.renderer], "function", r.renderer);
});

// @req ARCH-22
test("under forced colours each Who wrote it class has a pattern of its own in the Map's defs: No AI mark plain, each product's slot and another product a hatch no other uses", () => {
  const html = cvRenderMap({ files: [file("a.ts", "", 100)], other: 0, capped: 0 }, opts({ colour: "who" }));
  const ids = ["hx-pw0", ...PRODUCT_ORDER.map((_, i) => `hx-pw${i + 1}`), "hx-pwx"];
  const pats = ids.map((id) => html.match(new RegExp(`<pattern id="${id}"[^>]*>.*?</pattern>`))?.[0] ?? "");
  for (const [i, p] of pats.entries()) assert.ok(p, `${ids[i]} is defined`);
  // Its look, without its id: angle, spacing and lines.
  const look = pats.map((p) => p.replace(/ id="[^"]*"| class="[^"]*"/g, ""));
  assert.equal(new Set(look).size, ids.length, "no two alike");
});

// @req ARCH-22
test("under forced colours every pattern in the Map's defs is drawn from SC_FORCED_HATCH, as the canvas hatches its class, so a change to the table changes both renderers", () => {
  const table = SC_FORCED_HATCH as unknown as Record<string, unknown>;
  const of = { ...Object.fromEntries([0, 1, 2, 3, 4].map((i) => [`hx-p${i}`, `hx-s${i}`])), ...Object.fromEntries([0, 1, 2, 3, 4, 5, 6, 7].map((i) => [`hx-pw${i}`, `hx-w${i}`])), "hx-pwx": "hx-wx", "hx-pn": "hx-none" };
  // A pattern's hatch, read back: [angle, spacing] and crossed for two lines; null with no line.
  const look = (html: string, id: string) => {
    const p = html.match(new RegExp(`<pattern id="${id}"[^>]*>.*?</pattern>`))![0];
    const lines = p.match(/<line /g)?.length ?? 0;
    if (!lines) return null;
    const h = [Number(/rotate\(([-\d.]+)\)/.exec(p)?.[1] ?? 0), Number(/ width="([\d.]+)"/.exec(p)![1])];
    return lines === 2 ? [...h, true] : h;
  };
  const render = () => cvRenderMap({ files: [file("a.ts", "", 100)], other: 0, capped: 0 }, opts({ colour: "who" }));
  const html = render();
  for (const [id, key] of Object.entries(of)) assert.deepEqual(look(html, id), table[key], id);
  const kept = { wx: table["hx-wx"], none: table["hx-none"] };
  try {
    table["hx-wx"] = [30, 7, true];
    table["hx-none"] = [60, 9];
    const changed = render();
    assert.deepEqual([look(changed, "hx-pwx"), look(changed, "hx-pn")], [[30, 7, true], [60, 9]], "the table changed: the SVG follows");
  } finally {
    table["hx-wx"] = kept.wx;
    table["hx-none"] = kept.none;
  }
});

// @req ARCH-24 PERF-8
test("the canvas's scene stays out of the HTML (PERF-8's step): it is held in the stage's model, so 20,000 files draw a figure of the fallback list and the table, not a box each", () => {
  const files = Array.from({ length: 20_000 }, (_, i) => file(`src/m${Math.floor(i / 100)}/f${i}.ts`, `src/m${Math.floor(i / 100)}`, 200 + (i % 900)));
  const html = cvRenderMap({ files, other: 0, capped: 0 }, opts());
  assert.equal(stage(html).renderer, "canvas");
  assert.ok(!html.includes("data-scene="), "no scene in an attribute");
  assert.equal(scene(html).boxes.length, files.length + 200, "every file and module in the scene");
  assert.ok(html.length < 200_000, `the figure is ${html.length} characters`);
});
