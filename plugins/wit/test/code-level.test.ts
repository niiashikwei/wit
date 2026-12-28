// The Code tab (ARCH-10, ARCH-12, ARCH-13, UI-34): its tab between Overview and Cost, its levels and View
// kept in the URL (focus=, pic=, colour=), every node and insight a link to the next level with Back
// and a breadcrumb, ⌘K's code questions, the Code analysis section's link to it, its honesty (the
// approximate badge, the scan's age, skipped and pending files, no scan yet), its place in the shared
// view model and in every design.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { definition, DEFINITIONS } from "../src/core/definitions.ts";
import { codeCtx, codeIntents, INTENTS, keyNumbers, keyNumbersFor, parseHash, renderSummary, search, searchIndex, summaryParts, toHash, VIEWS, whyPanel } from "../web/src/nav.js";
import { COLOURS, PICS } from "../web/src/code/pics.js";
import { CV_APPROX, codeViewModel, cvFocusOf, cvKey, cvLevelOf, cvParent, cvStateOf, cvTrail, cvViews, renderCodeDetails, renderCodeView } from "../web/src/code/view.js";
import { cssFor, PARADIGMS, presentView } from "../web/src/paradigms/index.js";
import { DETAIL_SECTIONS, detailSections, viewModel } from "../web/src/paradigms/model.js";
import { cvFramed } from "../web/src/paradigms/shared.js";
import { CV_MEASURES } from "../web/src/code/treemap.js";
import { CODE_MEASURES } from "../src/surfaces/api.ts";
import { ITEM_SOURCES, itemsOf } from "../web/src/paradigms/items.js";
import { renderCodeAnalysis } from "../web/src/views.js";
import { esc } from "../web/src/format.js";
import { hxNodeId } from "../web/src/history/gestures.js";
import { CODE, CODEBASE, DATA, DEFS, NOW } from "./helpers/paradigmFixture.ts";
import { attr, tags } from "./helpers/htmlReach.ts";

const has = (html: string, ...parts: string[]) => { for (const p of parts) assert.ok(html.includes(p), `expected ${JSON.stringify(p)} in output`); };
const lacks = (html: string, ...parts: string[]) => { for (const p of parts) assert.ok(!html.includes(p), `did not expect ${JSON.stringify(p)} in output`); };
const deepFreeze = <T>(o: T): T => { if (o && typeof o === "object") { for (const v of Object.values(o)) deepFreeze(v); Object.freeze(o); } return o; };
/** A Code link at a focus, in a View and a Map colour (none: the Map, by complexity). */
const href = (focus: string, to: { pic?: string | null; colour?: string | null } = {}) => toHash({ view: "code", focus, pic: to.pic ?? null, colour: to.colour ?? null });
/** The page's Code context at a focus, View and colour; its links keep the View and colour unless told otherwise. */
const ctx = (focus = "", pic: string | null = null, colour: string | null = null) => ({ focus, pic, colour, href: (f: string, to: any = {}) => href(f, { pic: to.pic ?? pic, colour: to.colour ?? colour }), tablesHref: toHash({ view: "code", focus, pic, colour, details: true }), now: NOW });
/** Every in-page link's target in a fragment, and its data-focus. */
const links = (html: string) => tags(html).filter((t) => t.name === "a").map((t) => ({ href: attr(t, "href"), focus: attr(t, "data-focus") }));

// @req ARCH-10 UI-34
test("the Code tab sits between Overview and Cost (Flow is its Delivery View) and reads wit_codebase (and Tests' tools), with the Map's four key numbers from the registry", () => {
  const keys = VIEWS.map((v: any) => v.key);
  assert.equal(keys.indexOf("code"), keys.indexOf("overview") + 1);
  assert.equal(keys.indexOf("cost"), keys.indexOf("code") + 1);
  const v = VIEWS.find((x: any) => x.key === "code") as any;
  assert.equal(v.label, "Code");
  assert.ok(v.question.endsWith("?"));
  assert.deepEqual(PICS.code.find((p: any) => p.key === "map")!.tools, ["wit_codebase", "wit_dora", "wit_quality"], "its metrics scorecard shows the DORA four too; its churn hotspots are wit_quality's");
  assert.deepEqual(keyNumbersFor("code", "map").map((k: any) => k.id), ["code.hotspots", "arch.cycles", "arch.ruleBreaks", "code.changeRisk"]);
  for (const id of ["arch.modules", "arch.cycles", "arch.ruleBreaks", "code.changeRisk"]) assert.equal(definition(id)?.view, "code", id);
  const nums = keyNumbers("code", DATA, DEFS);
  assert.deepEqual(nums.map((n: any) => [n.value, n.status]), [[2, "warn"], [1, "bad"], [1, "bad"], [null, "unknown"]]);
  assert.deepEqual(keyNumbers("code", { wit_codebase: CODEBASE.none }, DEFS).map((n: any) => n.value), [null, null, null, null], "no scan: nothing counted, never zeros");
  assert.deepEqual([cvKey(undefined, "modules"), cvKey(CODEBASE.none, "modules"), cvKey(CODEBASE.system, "cycles")], [null, null, 1]);
});

// @req ARCH-10 UI-34
test("focus, View and colour are kept in the URL on the Code tab only: they round-trip, defaults and bad values are left out", () => {
  const s = parseHash("#code?focus=src%2Fanalyze%2Fpyramid.ts%23classify&colour=churn&range=30d");
  assert.deepEqual([s.view, s.focus, s.pic, s.colour, s.range], ["code", "src/analyze/pyramid.ts#classify", "map", "churn", "30d"]);
  assert.deepEqual(parseHash(toHash(s)), s, "round trip");
  const m = parseHash("#code?focus=src%2Fa&pic=matrix");
  assert.deepEqual(parseHash(toHash(m)), m, "round trip in another View");
  assert.equal(toHash({ view: "code", focus: "src/a", pic: "matrix" }), "#code?focus=src%2Fa&pic=matrix");
  assert.equal(toHash({ view: "code", focus: null, pic: null }), "#code");
  assert.equal(toHash({ view: "cost", focus: "src/a", pic: "matrix", colour: "churn" }), "#cost", "not written outside the Code tab");
  assert.deepEqual([parseHash("#cost?focus=src").focus, parseHash("#cost?pic=matrix").pic, parseHash("#cost?colour=churn").colour], [null, null, null], "nor read");
  assert.deepEqual([parseHash("#code?focus=../etc").focus, parseHash("#code?focus=a%00b").focus, parseHash(`#code?focus=${"a".repeat(401)}`).focus], [null, null, null]);
  assert.deepEqual([parseHash("#code?pic=pie").pic, parseHash("#code?colour=pie").colour], ["map", "flags"], "an unknown View or colour is the default");
  assert.equal(parseHash("#code?focus=.%2Fsrc%2F").focus, "src", "a focus is normalised");
  assert.deepEqual([cvFocusOf(""), cvFocusOf(undefined), cvFocusOf("/")], [null, null, null]);
  // The View control names the same Views, in the same order, as nav.js's list; the colours are the Map's.
  const views = cvViews(ctx("src/a", "deps"));
  assert.deepEqual([...views.matchAll(/data-pic="(\w+)"[^>]*>([^<]+)</g)].map((x) => [x[1], x[2]]), PICS.code.map((p: any) => [p.key, p.label]));
  has(views, '<nav class="cv-lens cv-views" aria-label="View">', `<a href="${esc(href("src/a", { pic: "deps" }))}" data-pic="deps" aria-current="page">Dependencies</a>`, `<a href="${esc(href("src/a", { pic: "tests" }))}" data-pic="tests">Tests</a>`);
  assert.ok(cvViews({ ...ctx(), pic: undefined }).includes('data-pic="map" aria-current="page"'), "no View is the Map");
  assert.deepEqual(COLOURS, ["flags", "complexity", "churn", "coverage", "size", "who"]);
});

// @req UX-23 ARCH-23
test("the Map's selection (sel=) and camera (zoom=) live in the link on the Code tab only: they round-trip, a bad value is none or Fit; a link to another level drops both, one to the same level keeps them unless it names its own", () => {
  const s = parseHash("#code?focus=src&sel=src%2Fapi&zoom=2_400_250");
  assert.deepEqual([s.focus, s.sel, s.zoom], ["src", "src/api", "2_400_250"]);
  assert.deepEqual(parseHash(toHash(s)), s, "round trip");
  assert.equal(toHash(s), "#code?focus=src&sel=src%2Fapi&zoom=2_400_250");
  assert.deepEqual([parseHash("#code?sel=..%2Fetc").sel, parseHash("#code?zoom=big").zoom, parseHash("#code?zoom=1_500_300").zoom, parseHash("#code?zoom=50_0_0").zoom], [null, null, null, "8_63_38"], "none, Fit (left out) or clamped");
  assert.deepEqual([parseHash("#cost?sel=src").sel, parseHash("#cost?zoom=2_400_250").zoom], [null, null], "not read off the Code tab");
  assert.equal(toHash({ view: "cost", sel: "src", zoom: "2_400_250" }), "#cost", "nor written");
  const c = codeCtx({ focus: "src", sel: "src/api", zoom: "2_400_250" });
  assert.equal(c.href("src/api"), "#code?focus=src%2Fapi", "a drill opens the level at Fit with nothing selected");
  assert.equal(c.href("", { sel: "src" }), "#code?sel=src", "going up names the item you came from");
  assert.equal(c.href("src", { colour: "churn" }), "#code?focus=src&colour=churn&sel=src%2Fapi&zoom=2_400_250", "a colour keeps the camera and the selection");
  assert.equal(c.href("src", { sel: "src/ui" }), "#code?focus=src&sel=src%2Fui&zoom=2_400_250");
  assert.equal(c.href("src", { zoom: null }), "#code?focus=src&sel=src%2Fapi");
  assert.deepEqual([c.sel, c.zoom], ["src/api", "2_400_250"]);
});

// @req ARCH-10
test("a focus says its level, its parent and its breadcrumb", () => {
  // File or folder is the answer's to say (ARCH-9): the page knows only the system and a function.
  assert.deepEqual(["", "src", "src/analyze/pyramid.ts", "src/a.b/Makefile", "src/analyze/pyramid.ts#classify", "samples/C#/x.cs"].map(cvLevelOf), ["system", null, null, null, "function", null]);
  assert.deepEqual(["", "src", "src/analyze/pyramid.ts", "src/analyze/pyramid.ts#classify"].map((f) => cvParent(f)), [null, "", "src/analyze", "src/analyze/pyramid.ts"]);
  assert.deepEqual(cvTrail("src/analyze/pyramid.ts#classify"), [{ label: "Codebase", focus: "" }, { label: "src", focus: "src" }, { label: "analyze", focus: "src/analyze" }, { label: "pyramid.ts", focus: "src/analyze/pyramid.ts" }, { label: "classify", focus: "src/analyze/pyramid.ts#classify" }]);
  assert.deepEqual(cvTrail(""), [{ label: "Codebase", focus: "" }]);
});

// @req ARCH-10 ARCH-11 UI-34
test("the system level: the View control, insights first, each a link to its level; then the picture of the page's View, cycles and rule breaks", () => {
  const a = deepFreeze(structuredClone(CODEBASE.system));
  const html = renderCodeView(a, ctx());
  has(html, 'data-cv-level="system"', '<h2 id="cv-h" tabindex="-1">The codebase</h2>', 'aria-label="Code path"', '<span aria-current="location">Codebase</span>');
  lacks(html, "cv-back", "<b>x</b>");
  const order = ["cv-ins-h", "cv-pic-h", "cv-cyc-h", "cv-brk-h"].map((id) => html.indexOf(`id="${id}"`));
  assert.ok(order.every((i, k) => i > 0 && (k === 0 || i > order[k - 1]!)), `insights first: ${order}`);
  has(html, "What to look at first", ">analyze and core import each other</a>", "Bad", "Needs a look", "Information");
  const l = links(html);
  for (const i of a.insights) assert.ok(l.some((x) => x.focus === i.focus && x.href === href(i.focus)), `insight ${i.title} opens ${i.focus}`);
  for (const m of a.modules) assert.ok(l.some((x) => x.focus === esc(m.path)), `module ${m.path} opens its level`);
  // The Map: HEAD's files coloured by Flags, with its colours; the View control above the level.
  has(html, '<a href="#code" data-pic="map" aria-current="page">Map</a>', `href="${href("", { pic: "deps" })}"`, `href="${href("", { pic: "matrix" })}"`, `href="${href("", { pic: "tests" })}"`, 'class="cv-fig cv-tree hx-map"', '<h3 id="cv-pic-h">Files</h3>', '<nav class="cv-lens cv-colour" aria-label="Colour by"><a href="#code" data-colour="flags" aria-current="true">Flags</a><a href="#code?colour=complexity" data-colour="complexity">Complexity</a>', 'data-colour="who">Who wrote it</a>', 'aria-label="Modules: files by size"', '<a class="hx-all" href="#code?details=1">Show all as table</a>');
  // With no commit to size, the Map is the modules' treemap by code lines.
  const old = renderCodeView({ ...a, map: null }, ctx("", null, "flags"));
  has(old, 'class="cv-fig cv-tree"', '<h3 id="cv-pic-h">Modules</h3>', "max complexity 23");
  lacks(old, "hx-map");
  has(renderCodeView({ ...a, map: null }, ctx("", null, "churn")), "churn 120 lines");
  assert.ok(html.indexOf('class="cv-lens cv-views"') < html.indexOf('id="cv-h"'), "the View control heads the page");
  has(renderCodeView(a, ctx("", "deps")), 'class="cv-fig cv-map"', '<a href="#code?pic=deps" data-pic="deps" aria-current="page">Dependencies</a>');
  lacks(renderCodeView(a, ctx("", "deps")), "cv-colour", "cv-tree");
  has(html, "Import cycles", "Rule breaks", "src/core/store.ts:14", "<code>../analyze/pyramid.ts</code>");
  const tree = renderCodeView(a, ctx("", null, "coverage"));
  has(tree, 'class="cv-fig cv-tree hx-map"', '<a href="#code?colour=coverage" data-colour="coverage" aria-current="true">Coverage</a>', `href="${esc(href("src/analyze", { colour: "coverage" }))}"`, "coverage 62%");
  assert.ok(renderCodeView(a, ctx("", null, "pie")).includes('data-colour="flags" aria-current="true"'), "an unknown colour is Flags");
  const matrix = renderCodeView(a, ctx("", "matrix"));
  has(matrix, 'class="cv-matrix ltbl"', "Modules, as a table");
  assert.ok(renderCodeView({ ...a, insights: [], cycles: [], ruleBreaks: [] }, ctx()).includes("Nothing stands out") && renderCodeView({ ...a, cycles: [], ruleBreaks: [] }, ctx()).includes("No import cycles."));
  has(renderCodeView({ ...a, ruleBreaks: [] }, ctx()), "No rule breaks", "architecture.rules");
  has(renderCodeView({ ...a, insights: [{ ...a.insights[0], severity: "odd" }] }, ctx()), "Information");
  has(renderCodeView({ ...a, level: "galaxy" }, ctx()), '<h2 id="cv-h" tabindex="-1">The codebase</h2>', "What to look at first");
});

// @req ARCH-10
test("the module level: Back and a breadcrumb, its figures and instability, parts as a picture, dependencies in and out across its edge", () => {
  const html = renderCodeView(CODEBASE.module, ctx("src/analyze"));
  has(html, 'data-cv-level="module"', '<div class="eyebrow">Module</div>', '<h2 id="cv-h" tabindex="-1">src/analyze</h2>');
  has(html, `<a class="cv-back" href="${href("src")}" data-focus="src"><span aria-hidden="true">←</span> Back to src</a>`, `<a href="${href("")}" data-focus="">Codebase</a>`, '<span aria-current="location">analyze</span>');
  has(html, "<dt>Files</dt><dd>6</dd>", "<dt>Code lines</dt><dd>1.6k</dd>", "<dt>Highest complexity</dt><dd>23</dd>", "<dt>Hotspots</dt><dd>2</dd>", "<dt>Coverage</dt><dd>73%</dd>", "<dt>Instability</dt><dd>0.33 (1 out, 2 in)</dd>");
  has(html, "Parts", 'data-focus="src/analyze/pyramid.ts"', "It imports", "Imported by", `${href("src/core")}`, `${href("src/surfaces")}`, "9 imports", "12 imports");
  has(html, "What to look at here", "No rule breaks");
  const lone = renderCodeView({ ...CODEBASE.module, edges: [], modules: [{ ...CODEBASE.module.modules[0], maxCyclomatic: null, coverage: null }] }, ctx("src/analyze"));
  has(lone, "<dt>Instability</dt><dd>– (no imports across its edge)</dd>", "<dt>Highest complexity</dt><dd>–</dd>", "<dt>Coverage</dt><dd>–</dd>", "Nothing outside it.");
  has(renderCodeView({ ...CODEBASE.module, focus: "lib" }, ctx("lib")), "Back to the codebase");
  const tie = renderCodeView({ ...CODEBASE.module, edges: [{ from: "src/b", to: "src/analyze/code", weight: 2, cyclic: false }, { from: "src/a", to: "src/analyze/code", weight: 2, cyclic: false }] }, ctx("src/analyze"));
  assert.ok(tie.indexOf('data-focus="src/a"') < tie.indexOf('data-focus="src/b"'), "equal imports in path order");
});

// @req ARCH-10
test("the file level: imports and importers with lines, symbols, functions that open their level, churn, coverage, hotspot, Claude's reads and edits", () => {
  const html = renderCodeView(CODEBASE.file, ctx("src/analyze/pyramid.ts"));
  has(html, 'data-cv-level="file"', "Back to analyze", "<dt>Language</dt><dd>typescript</dd>", "<dt>Churn</dt><dd>420 lines</dd>", "<dt>Coverage</dt><dd>62%</dd>", "<dt>Hotspot</dt><dd>yes: changes often and holds complex code</dd>", "<dt>Claude read it</dt><dd>14 times</dd>", "<dt>Claude edited it</dt><dd>3 times</dd>");
  has(html, "<code>./code/scan.ts</code>", `href="${href("src/analyze/code/scan.ts")}"`, "package <code>node:fs</code>", `href="${href("src/surfaces/api.ts")}"`, '<td class="num">22</td>');
  has(html, "<code>Layer</code>", "<td>interface</td>", "<td>no</td>", `href="${href("src/analyze/pyramid.ts#classify")}"`, '<td class="num">31</td>');
  const bare = renderCodeView({ ...CODEBASE.file, file: { ...CODEBASE.file.file, language: null, coverage: null, hotspot: false, imports: [], importers: [], symbols: [], functions: [], claude: { reads: 1, edits: 0 } } }, ctx("src/analyze/pyramid.ts", "deps"));
  has(bare, "not recognised", "<dt>Coverage</dt><dd>not measured</dd>", "<dt>Hotspot</dt><dd>no</dd>", "1 time", "It imports nothing.", "Nothing imports it.", "No type-like symbols declared.", "No functions found.");
  has(renderCodeView({ ...CODEBASE.file, file: undefined }, ctx("src/analyze/pyramid.ts")), "This file is not in the scan.");
});

// @req ARCH-23 ARCH-43
test("on the Map, a file (L2) draws its functions and methods as the symbol level, with the Colour by, in place of the functions table; a function (L3) draws its file's with itself active; Dependencies and Matrix keep the table; the page's selection and camera reach the Map", () => {
  const ids = (html: string) => [...html.matchAll(/role="treeitem" id="[^"]*"[^>]*/g)].length;
  const l2 = renderCodeView(CODEBASE.file, ctx("src/analyze/pyramid.ts"));
  has(l2, 'id="hx-tree"', 'data-level="2">L2 File<', 'data-focus="src/analyze/pyramid.ts#classify"', '<nav class="cv-lens cv-colour" aria-label="Colour by">', '<h3 id="cv-pic-h">Functions</h3>');
  assert.equal(ids(l2), 2);
  lacks(l2, "Functions in this file");
  const deps = renderCodeView(CODEBASE.file, ctx("src/analyze/pyramid.ts", "deps"));
  has(deps, "Functions in this file");
  lacks(deps, 'id="hx-tree"');
  const l3 = renderCodeView(CODEBASE.function, ctx("src/analyze/pyramid.ts#classify"));
  has(l3, 'data-level="3">L3 Symbol<', `aria-activedescendant="${hxNodeId("src/analyze/pyramid.ts#classify")}"`, "<dt>Cyclomatic complexity</dt><dd>23</dd>");
  lacks(renderCodeView(CODEBASE.function, ctx("src/analyze/pyramid.ts#classify", "matrix")), 'id="hx-tree"');
  lacks(renderCodeView({ ...CODEBASE.function, file: undefined }, ctx("src/analyze/pyramid.ts#classify")), 'id="hx-tree"');
  const sys = renderCodeView(CODEBASE.system, { ...ctx(), sel: "src/core", zoom: "2_500_300" });
  has(sys, 'data-level="0">L0 System<', `aria-activedescendant="${hxNodeId("src/core")}"`, '<span class="hx-scale">200%</span>');
  has(renderCodeView(CODEBASE.module, ctx("src/analyze")), 'data-level="1">L1 Module<');
  // 2.5D (ARCH-24) reaches the Map from the link; the symbol level has none.
  has(renderCodeView(CODEBASE.system, { ...ctx(), d3: "90" }), 'data-renderer="canvas"', 'data-d3="90"');
  // WebGL2 where the page says the browser has it (ARCH-43).
  has(renderCodeView(CODEBASE.system, { ...ctx(), d3: "90", caps: { webgl2: true } }), 'data-renderer="webgl2"', 'id="hx-webgl2"', 'class="hx-over"');
  lacks(l2, 'data-d3="toggle"');
});

// @req ARCH-10
test("the function level: its figures and a link to its file; Back returns to the file", () => {
  const html = renderCodeView(CODEBASE.function, ctx("src/analyze/pyramid.ts#classify"));
  has(html, 'data-cv-level="function"', '<h2 id="cv-h" tabindex="-1">classify</h2>', "Back to pyramid.ts", "<dt>Lines</dt><dd>212–300</dd>", "<dt>Parameters</dt><dd>2</dd>", "<dt>Cyclomatic complexity</dt><dd>23</dd>", "<dt>Deepest nesting</dt><dd>4</dd>", `href="${href("src/analyze/pyramid.ts")}"`);
  has(renderCodeView({ ...CODEBASE.function, fn: undefined }, ctx("src/analyze/pyramid.ts#classify")), "This function is not in the scan.");
  // The heading is the symbol as parseFocus splits it: after the first # past the last /, a method as Owner.name.
  const cs = renderCodeView({ ...CODEBASE.function, focus: "samples/C#/Main.cs#Program.Main" }, ctx("samples/C#/Main.cs#Program.Main"));
  has(cs, '<h2 id="cv-h" tabindex="-1">Program.Main</h2>', "Back to Main.cs");
});

// @req ARCH-13
test("honesty: the approximate badge in its exact words, the scan's age, files skipped, Still scanning while files are pending, the answer's notes", () => {
  assert.equal(CV_APPROX, "imports read from tokens; dynamic loading, reflection and dependency injection aren't seen");
  const html = renderCodeView(CODEBASE.system, ctx());
  has(html, `<span class="tag cv-approx">approximate</span> <span class="cv-approx-t">${CV_APPROX}</span>`, "Scanned 5 min ago · 180 files · 4 skipped");
  lacks(html, "Still scanning");
  const busy = renderCodeView({ ...CODEBASE.system, scanned: { files: 1, skipped: 0, at: null, pending: 1 }, notes: ["Unknown focus: nothing at src/nope."] }, ctx());
  has(busy, "Scan time not recorded · 1 file", 'role="status">Still scanning: 1 file pending.', "Unknown focus: nothing at src/nope.");
  lacks(busy, "skipped");
  for (const level of ["module", "file", "function"]) has(renderCodeView(CODEBASE[level], ctx(CODEBASE[level].focus)), CV_APPROX);
});

// @req ARCH-13
test("no scan yet: it says so and how to get one, with the scan still pending; an answer for another focus says it is reading the new one", () => {
  const html = renderCodeView(CODEBASE.none, ctx());
  has(html, 'data-cv-level="none"', "No code scan yet", "Open this view again in a moment", "git repository", "Still scanning: 12 files pending.", "approximate");
  lacks(html, "cv-map", "cv-ins");
  const reading = renderCodeView(CODEBASE.system, ctx("src/core"));
  has(reading, 'data-cv-level="reading"', 'aria-busy="true">Reading src/core…', "Back to src");
  has(renderCodeView(CODEBASE.module, ctx("")), "Reading the codebase…");
  assert.equal(renderCodeView({ ...CODEBASE.module, focus: "./src/analyze/" }, ctx("src/analyze")).includes("Reading"), false, "paths compare normalised");
});

// @req ARCH-10
test("the details: external packages, every module and every import as tables; loading and no scan say so", () => {
  const html = renderCodeDetails(CODEBASE.system, ctx());
  has(html, 'id="code-tables"', "<code>node:fs</code>", '<td class="num">40</td>', "Every module shown", `href="${href("src/analyze")}"`, "<td>yes</td>", "Module depth 1");
  // Show all as table opens here: every file on the Map, no cap, no second Show all.
  has(html, "<h3>Files</h3>", "<caption>Every file on the Map, as a table</caption>");
  assert.equal((html.match(/<tr><th scope="row"><a /g) ?? []).length, CODEBASE.system.map.files.length + CODEBASE.system.modules.length);
  lacks(html, "hx-all");
  lacks(renderCodeDetails({ ...CODEBASE.system, map: null }, ctx()), "<h3>Files</h3>");
  has(renderCodeDetails(undefined, ctx()), "Reading the code map…");
  has(renderCodeDetails(null, ctx()), "No code scan yet.");
  has(renderCodeDetails(CODEBASE.none, ctx()), "No code scan yet.");
  has(renderCodeDetails({ ...CODEBASE.system, external: [], modules: [], edges: [] }, ctx()), "No external packages imported.", "No modules at this level.", "No imports between them.");
  for (const pic of ["map", "deps", "matrix"]) assert.deepEqual(detailSections("code", pic), [{ key: "codetables", label: "Packages and tables" }, { key: "churn", label: "Churn hotspots" }], pic);
});

// @req ARCH-10 UI-34
test("Classic's Code tab: headline, the Map's four key numbers, Why? with each one's driver, and the level under them with links that keep the page's scope", () => {
  const scope = { view: "code", range: "30d", project: "/p", paradigm: "matrix" };
  const s = { focus: "src/analyze", scope, discover: { now: NOW } };
  const p = summaryParts("code", { wit_codebase: CODEBASE.module }, DEFS, s);
  has(p.extra!, 'data-cv-level="module"', `href="${esc(toHash({ ...scope, focus: "src" }))}"`, "Scanned 5 min ago");
  assert.match(p.headline, /^The code: import cycles needs attention at 1/);
  const html = renderSummary("code", DATA, DEFS, {});
  for (const id of keyNumbersFor("code", "map").map((k: any) => k.id)) has(html, `data-act="why" data-metric="${id}"`);
  has(html, 'data-cv-level="system"', 'class="cv-fig cv-tree hx-map"');
  const risky = { ...CODEBASE.system, metrics: { changeRisk: { share: 0.5, risky: 1, measured: 2, worst: [{ path: "src/hub.ts", score: 81.2, fn: "route", line: 14 }] } } };
  has(whyPanel("code", "code.changeRisk", { wit_codebase: risky }, DEFS), "src/hub.ts:14", "route", "CRAP 81.2");
  has(whyPanel("code", "arch.cycles", DATA, DEFS), "src/analyze → src/core");
  has(whyPanel("code", "arch.ruleBreaks", DATA, DEFS), "src/core/store.ts:14");
  has(whyPanel("code", "code.hotspots", DATA, DEFS), "analyze");
  has(whyPanel("code", "arch.cycles", { wit_codebase: { ...CODEBASE.system, cycles: [], ruleBreaks: [] } }, DEFS), "No import cycles.");
  has(whyPanel("code", "arch.ruleBreaks", { wit_codebase: { ...CODEBASE.system, ruleBreaks: [] } }, DEFS), "No rule breaks.");
  has(whyPanel("code", "arch.cycles", {}, DEFS), "No code scan yet");
  assert.match(summaryParts("code", { wit_codebase: CODEBASE.none }, DEFS, {}).headline, /^No code scan yet/);
  has(summaryParts("code", { wit_codebase: CODEBASE.system }, DEFS, {}).extra!, 'href="#code?pic=matrix"', "Scanned");
  // Tests: the View control over what the Quality tab showed (its details, below), no level picture.
  const tests = summaryParts("code", DATA, DEFS, { pic: "tests" });
  has(tests.extra!, '<a href="#code?pic=tests" data-pic="tests" aria-current="page">Tests</a>');
  lacks(tests.extra!, "data-cv-level");
  assert.match(tests.headline, /^Testing: /);
});

// @req ARCH-10
test("⌘K: who imports X, dependencies of X and hotspots in X open X's level; cycles opens the system with its Why?", () => {
  const t = (q: string) => codeIntents(q).map((r: any) => [r.label, r.target]);
  assert.deepEqual(t("who imports src/core/store.ts?"), [["Who imports src/core/store.ts?", { view: "code", pic: "deps", focus: "src/core/store.ts" }]]);
  assert.deepEqual(t("What uses `src/core`"), [["Who imports src/core?", { view: "code", pic: "deps", focus: "src/core" }]]);
  assert.deepEqual(t("dependencies of ./src/analyze/"), [["Dependencies of src/analyze", { view: "code", pic: "deps", focus: "src/analyze" }]]);
  assert.deepEqual(t("what does src/a.ts import"), [["Dependencies of src/a.ts", { view: "code", pic: "deps", focus: "src/a.ts" }]]);
  assert.deepEqual(t("hotspots in 'web/src'"), [["Hotspots in web/src", { view: "code", pic: "map", focus: "web/src", metric: "code.hotspots" }]]);
  assert.deepEqual(t("cycles in src/core"), [["Import cycles in src/core", { view: "code", pic: "map", focus: "src/core", metric: "arch.cycles" }]]);
  for (const q of ["", "who imports", "who imports ../x", "how fast do we ship", "hotspots"]) assert.deepEqual(codeIntents(q), [], q);
  for (const r of codeIntents("who imports src/x.ts")) { assert.equal(r.kind, "intent"); assert.equal(r.hint, "Code › Dependencies › src/x.ts", "the hint names the View it opens"); }
  assert.equal(codeIntents("cycles in src/x")[0]!.hint, "Code › Map › src/x");
  const top = search(searchIndex(DEFS), "cycles")[0] as any;
  assert.deepEqual(top.target, { view: "code", pic: "map", metric: "arch.cycles" });
  assert.equal(top.hint, "Code › Map › Import cycles");
  assert.ok(INTENTS.some((i: any) => i.target.view === "code" && i.target.pic === "deps" && !i.target.metric), "the dependency map itself is findable");
  assert.deepEqual((search(searchIndex(DEFS), "hotspots")[0] as any).target, { view: "code", pic: "map", metric: "code.hotspots" }, "plain hotspots opens the Map at its Why?");
  assert.equal((searchIndex(DEFS, [], [{ label: "x", terms: "x", target: { view: "code", focus: "src/y" } }]).find((e: any) => e.label === "x") as any).hint, "Code › Map › src/y");
});

// @req ARCH-10 UI-34
test("Code › Tests' Code analysis section links to the Map, keeping the page's scope", () => {
  const html = renderCodeAnalysis(CODE, { defs: DEFS, now: NOW, scope: { view: "code", pic: "tests", range: "30d", details: true, metric: "code.hotspots" } });
  has(html, '<p class="code-open"><a href="#code?range=30d">Open the Map</a>');
  has(renderCodeAnalysis(CODE, { defs: DEFS, now: NOW }), '<a href="#code">Open the Map</a>');
  lacks(renderCodeAnalysis(undefined, {}), "Open the Map");
});

// @req ARCH-12
test("the shared view model holds the Code view in plain values; no answer is null", () => {
  const m = viewModel("code", { wit_codebase: CODEBASE.module }, { defs: DEFS, focus: "src/analyze", pic: "matrix", colour: "churn" }) as any;
  assert.equal(m.code.level, "module");
  assert.deepEqual([m.pic, m.code.pic, m.code.colour], ["matrix", "matrix", "churn"]);
  assert.deepEqual([(codeViewModel(CODEBASE.module, {}) as any).pic, (codeViewModel(CODEBASE.module, { colour: "pie" }) as any).colour], ["map", "flags"]);
  assert.equal(m.code.parent, "src");
  assert.equal(m.code.approximate, CV_APPROX);
  assert.deepEqual(m.code.trail.map((t: any) => t.focus), ["", "src", "src/analyze"]);
  assert.deepEqual(m.code.nodes.map((n: any) => n.path), ["src/analyze/code", "src/analyze/pyramid.ts", "src/analyze/dora.ts"]);
  assert.equal(m.code.insights[0].metric, "arch.cycles");
  assert.equal(viewModel("code", {}, { defs: DEFS }).code, null, "loading");
  assert.equal(viewModel("cost", DATA, { defs: DEFS }).code, undefined, "only the Code tab has it");
  assert.deepEqual([(codeViewModel(CODEBASE.none, {}) as any).level, (codeViewModel(CODEBASE.system, { focus: "src" }) as any).level, codeViewModel(undefined)], ["none", "reading", null]);
});

// @req ARCH-12 ARCH-11
test("every design frames the shared Code view in its own wrapper and tokens, with no graph code of its own", () => {
  const SRC = join(import.meta.dirname, "..", "web", "src", "paradigms");
  for (const p of PARADIGMS as any[]) {
    const s = { focus: "src/analyze", discover: { now: NOW } };
    const data = { ...DATA, wit_codebase: CODEBASE.module };
    const shared = summaryParts("code", data, DEFS, s).extra;
    const out = presentView(p, "code", data, DEFS, s);
    assert.ok(out.includes(shared), `${p.id}: the shared renderers' output, byte for byte`);
    if (p.id === "classic") continue;
    has(out, `<div class="cv-frame cv-frame-${p.id}" data-cv-design="${p.id}" data-cv-level="module">`);
    const css = cssFor(p);
    has(css, `:root[data-paradigm="${p.id}"] .cv-frame{`, "--cv-node:", "--cv-edge:", "--cv-cycle:", "--cv-heat-4:");
    // The picked picture in the lens switch, in the design's own node pair (its link colour would not reach AA on the ink).
    has(css, `:root[data-paradigm="${p.id}"] .cv-frame .cv-lens a[aria-current]{background:var(--cv-node-ink);color:var(--cv-node)}`);
    const src = readFileSync(join(SRC, `${p.id}.js`), "utf8");
    assert.doesNotMatch(src, /cvLayered|cvTreemapLayout|cvTarjan|squarify/, `${p.id} draws no graph of its own`);
    for (const v of ["coach", "cost"]) assert.ok(!presentView(p, v, DATA, DEFS, {}).includes("cv-frame"), `${p.id} ${v}: no code frame`);
  }
  const m = { view: "code", extraHtml: "<p>x</p>", code: null };
  assert.equal(cvFramed("samsara", m), '<div class="cv-frame cv-frame-samsara" data-cv-design="samsara" data-cv-level="none"><p>x</p></div>');
  assert.equal(cvFramed("samsara", { ...m, extraHtml: "" }), "");
  assert.equal(cvFramed("samsara", { ...m, view: "cost" }), "<p>x</p>");
});

// @req ARCH-10 UX-14
test("the Code view's items: insights, modules, cycles and rule breaks, each row leading to its level", () => {
  const rows = (kind: string, a: any) => itemsOf((ITEM_SOURCES as any)[kind], a, NOW).rows;
  const ins = rows("code-insights", { insights: [{ ...CODEBASE.system.insights[0], severity: "odd" }] });
  assert.deepEqual(ins[0].cells, ["analyze and core import each other", "10 imports in a cycle of 2 modules", "Information"]);
  assert.equal(ins[0].href, "#code?focus=src%2Fanalyze");
  const root = rows("code-modules", { modules: [{ ...CODEBASE.system.modules[0], path: "", name: "" }] });
  assert.deepEqual([root[0].cells[0], root[0].href], ["(root)", "#code"]);
  assert.deepEqual(rows("code-cycles", CODEBASE.system)[0].cells, ["src/analyze › src/core", "10 imports"]);
  assert.deepEqual(rows("code-breaks", CODEBASE.system)[0].cells, ["src/core/** mustNot src/analyze/**", "src/core/store.ts:14", "../analyze/pyramid.ts"]);
});

// @req ARCH-10 ARCH-12 ARCH-13
test("one rule for what the view shows: still reading another focus, no scan yet, or the answer's level; the page and the designs' model agree", () => {
  const cases: [any, string, string][] = [[CODEBASE.system, "", "system"], [CODEBASE.system, "src/core", "reading"], [CODEBASE.none, "", "none"], [CODEBASE.module, "./src/analyze/", "module"]];
  for (const [a, focus, want] of cases) {
    assert.equal(cvStateOf(a, focus), want, `${a.level} at ${focus}`);
    assert.equal((codeViewModel(a, { focus }) as any).level, want);
    assert.ok(renderCodeView(a, codeCtx({ focus, discover: { now: NOW } })).includes(`data-cv-level="${want}"`));
  }
});

// @req ARCH-10 ARCH-11 UI-34
test("the page and the tool name the same measures: the treemap's colours, the Map's colour links and wit_codebase's lens", () => {
  assert.deepEqual(Object.keys(CV_MEASURES), [...CODE_MEASURES], "treemap colours = the tool's lenses");
  assert.deepEqual(COLOURS.filter((c: string) => c !== "flags" && c !== "who").sort(), [...CODE_MEASURES].sort(), "the Map's measures = the tool's lenses; Flags and Who wrote it read the map's own fields");
  const tree = renderCodeView(CODEBASE.system, ctx());
  assert.deepEqual([...tree.matchAll(/data-colour="(\w+)"/g)].map((x) => x[1]), COLOURS);
});

// @req ARCH-17
test("the system level shows the metrics scorecard right after its insights, from the codebase's metrics and wit_dora, with links to Code › Delivery in the page's scope; other levels don't", () => {
  const metrics = { complexity: 0.04, cognitive: 0.02, nesting: 0, maintainability: 55.2, duplication: { share: 0.01, lines: 40, copies: [] }, size: { nloc: 4000, files: 30, functions: 200 }, coverageLines: 0.9, coverageBranches: 0.8, churnPerWeek: 100, instability: 0.5, hotspots: 1, cycles: 2,
    coupling: { median: 2, share: 0.07 }, testedness: 9.5,
    changeRisk: { share: 0.5, risky: 1, measured: 2, worst: [{ path: "src/hub.ts", score: 81.2, fn: "route", line: 14 }, { path: "src/u.ts", score: 2, fn: "u", line: 1 }] },
    cohesion: { share: 0.4, classes: 2, worst: [{ path: "src/store.ts", name: "Store", line: 3, methods: 5, share: 0.1 }] } };
  const dora = { deploys: 3, frequency: { perWeek: 3, band: "high" }, leadTime: { p50: 3_600_000, band: "elite" }, failureRate: { rate: 0, band: "elite" }, restore: { p50: null, band: null } };
  const c = codeCtx({ scope: { project: "/p", range: "30d" }, discover: { now: NOW } });
  assert.equal(c.deliveryHref, toHash({ project: "/p", range: "30d", view: "code", pic: "delivery" }));
  const html = renderCodeView(deepFreeze({ ...structuredClone(CODEBASE.system), metrics }), { ...c, dora, defs: DEFINITIONS });
  const order = ["cv-ins-h", "cv-met-h", "cv-pic-h"].map((id) => html.indexOf(`id="${id}"`));
  assert.ok(order.every((i, k) => i > 0 && (k === 0 || i > order[k - 1]!)), `insights, then metrics, then the picture: ${order}`);
  assert.equal((html.match(/<th scope="row">/g) ?? []).length, 23 + CODEBASE.system.map.files.length, "the scorecard's 23 rows, and the Map's table of files");
  has(html, "55.2", "Maintainability index", `href="${esc(c.deliveryHref)}">See delivery</a>`);
  assert.ok(html.indexOf('id="cv-dup-h"') > html.indexOf('id="cv-cyc-h"'), "the duplicated copies after the cycles");
  // After the copies: the riskiest files to change (only those at 30 or more), then the least cohesive classes.
  const risk = html.indexOf('id="cv-risk-h"'), coh = html.indexOf('id="cv-coh-h"');
  assert.ok(risk > html.indexOf('id="cv-dup-h"') && coh > risk, `copies, then change risk, then cohesion: ${risk} ${coh}`);
  has(html, "Riskiest files to change", ">src/hub.ts</a> line 14 <code>route</code>", "CRAP 81.2", "Least cohesive classes", ">src/store.ts</a> line 3 <code>Store</code>", "10% of 5 methods' pairs connected");
  lacks(html, ">src/u.ts</a>");
  // Nothing risky or no class to measure: each list says why.
  const calm = renderCodeView(deepFreeze({ ...structuredClone(CODEBASE.system), metrics: { ...metrics, changeRisk: { ...metrics.changeRisk, worst: [] }, cohesion: { ...metrics.cohesion, worst: [] } } }), { ...c, dora, defs: DEFINITIONS });
  has(calm, "No file scores 30 or more.", "No class with two or more methods.");
  // The data comes through the view's summary like every other view's.
  const sum = summaryParts("code", { ...DATA, wit_codebase: { ...structuredClone(CODEBASE.system), metrics }, wit_dora: dora }, DEFS, { scope: {}, discover: { now: NOW } });
  assert.ok(JSON.stringify(sum).includes("cv-met-h"));
  lacks(renderCodeView(deepFreeze(structuredClone(CODEBASE.module)), ctx("src/analyze")), "cv-met-h");
});

// @req ARCH-8
test("a file in import cycles lists them, so an insight's link to every cycle has somewhere to go", () => {
  const a = { ...structuredClone(CODEBASE.file), cycles: [{ members: [CODEBASE.file.focus, "src/x.ts"], edges: 2 }] };
  const html = renderCodeView(deepFreeze(a), ctx(CODEBASE.file.focus));
  has(html, 'id="cv-cyc-h"', ">src/x.ts</a>");
});

// @req ARCH-17 ARCH-10
test("the DORA answer can come before the code scan's: until it does, the view says it is reading, never an error", () => {
  assert.equal(cvStateOf(undefined, ""), "reading");
  const html = renderCodeView(undefined, { ...ctx(), dora: { deploys: 0 }, defs: DEFINITIONS });
  has(html, 'data-cv-level="reading"', "Reading the codebase…");
  const sum = summaryParts("code", { wit_dora: { deploys: 0 } }, DEFS, { scope: {}, discover: { now: NOW } });
  assert.ok(JSON.stringify(sum).includes("Reading the codebase"));
});
