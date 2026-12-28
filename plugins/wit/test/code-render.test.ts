// The Code view's pure renderers (ARCH-11): a squarified treemap (area by nloc, colour by a chosen
// measure), a layered dependency map (cycles collapsed with Tarjan, layers by longest path, order in
// a layer by barycentre, cycle edges drawn apart) and a dependency matrix as a table. Each returns a
// string, escapes every string, never writes to its input, has an equal table or list, and its nodes
// are focusable links with names and data-focus paths.
import assert from "node:assert/strict";
import { test } from "node:test";
import { cvHeat, cvName, cvRenderTreemap, cvTreemapLayout } from "../web/src/code/treemap.js";
import { cvCrossings, cvLayered, cvRenderDepMap, cvTarjan } from "../web/src/code/depmap.js";
import { cvMatrixRows, cvRenderMatrix } from "../web/src/code/depmatrix.js";
import { renderCodeView } from "../web/src/code/view.js";
import { attr, tags } from "./helpers/htmlReach.ts";

const deepFreeze = <T>(o: T): T => { if (o && typeof o === "object") { for (const v of Object.values(o)) deepFreeze(v); Object.freeze(o); } return o; };
const node = (path: string, over: Record<string, unknown> = {}) => ({ path, name: path.split("/").pop() || path, files: 3, nloc: 100, functions: 10, symbols: 2, maxCyclomatic: 6, churn: 40, coverage: 0.8, hotspots: 0, fanIn: 1, fanOut: 1, instability: 0.5, children: [], ...over });
const edge = (from: string, to: string, weight = 1, cyclic = false) => ({ from, to, weight, cyclic });
const href = (f: string) => `#code?focus=${encodeURIComponent(f)}`;
const EVIL = '<img src=x onerror="alert(1)">&"';

// ---------- treemap ----------
const BOX = { w: 600, h: 400 };
const items = [6, 6, 4, 3, 2, 2, 1].map((v, i) => ({ id: `m${i}`, value: v }));

// @req ARCH-11
test("treemap layout: every area is proportional to its value, inside the box, with no overlaps", () => {
  const rects = cvTreemapLayout(items, BOX);
  assert.equal(rects.length, items.length);
  const total = items.reduce((s, i) => s + i.value, 0);
  for (const r of rects) {
    const want = (items.find((i) => i.id === r.id)!.value / total) * BOX.w * BOX.h;
    assert.ok(Math.abs(r.w * r.h - want) < 1e-6, `${r.id}: area ${r.w * r.h} ≈ ${want}`);
    assert.ok(r.x >= -1e-9 && r.y >= -1e-9 && r.x + r.w <= BOX.w + 1e-9 && r.y + r.h <= BOX.h + 1e-9, `${r.id} inside the box`);
  }
  for (const a of rects) for (const b of rects) {
    if (a === b) continue;
    const ox = Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x);
    const oy = Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y);
    assert.ok(ox <= 1e-6 || oy <= 1e-6, `${a.id} and ${b.id} do not overlap`);
  }
  const covered = rects.reduce((s, r) => s + r.w * r.h, 0);
  assert.ok(Math.abs(covered - BOX.w * BOX.h) < 1e-6, "the cells fill the box");
});

// @req ARCH-11
test("treemap layout is deterministic: ties keep id order whatever the input order, and empty or zero values give no cell", () => {
  const a = cvTreemapLayout([{ id: "b", value: 2 }, { id: "a", value: 2 }, { id: "c", value: 1 }], BOX);
  const b = cvTreemapLayout([{ id: "c", value: 1 }, { id: "a", value: 2 }, { id: "b", value: 2 }], BOX);
  assert.deepEqual(a, b);
  assert.deepEqual(a.map((r) => r.id), ["a", "b", "c"]);
  assert.deepEqual(cvTreemapLayout([], BOX), []);
  assert.deepEqual(cvTreemapLayout([{ id: "z", value: 0 }, { id: "n", value: Number.NaN }, { id: "q", value: -3 }], BOX), []);
  assert.deepEqual(cvTreemapLayout([{ id: "a", value: 1 }], { w: 0, h: 10 }), []);
  const input = deepFreeze(items.map((i) => ({ ...i })));
  assert.doesNotThrow(() => cvTreemapLayout(input, BOX), "never writes to its input");
});

// @req ARCH-11
test("treemap colour: five steps per measure (complexity, churn, coverage, size), none when not measured", () => {
  const ns = [node("a", { maxCyclomatic: 3, churn: 0, coverage: 0.95, nloc: 10 }), node("b", { maxCyclomatic: 12, churn: 50, coverage: 0.5, nloc: 50 }), node("c", { maxCyclomatic: 45, churn: 100, coverage: null, nloc: 100 }), node("d", { maxCyclomatic: null, churn: 25, coverage: 0.1, nloc: 0 })];
  assert.deepEqual(ns.map((n) => cvHeat("complexity", n, ns)), [0, 2, 4, null]);
  assert.deepEqual(ns.map((n) => cvHeat("churn", n, ns)), [0, 2, 4, 1]);
  assert.deepEqual(ns.map((n) => cvHeat("coverage", n, ns)), [0, 3, null, 4]);
  assert.deepEqual(ns.map((n) => cvHeat("size", n, ns)), [0, 2, 4, 0]);
  assert.deepEqual([6, 10.5, 25].map((c) => cvHeat("complexity", node("x", { maxCyclomatic: c }), [])), [1, 2, 3]);
  assert.deepEqual([0.85, 0.7].map((c) => cvHeat("coverage", node("x", { coverage: c }), [])), [1, 2]);
  const zero = [node("z", { churn: 0, nloc: 0 })];
  assert.equal(cvHeat("churn", zero[0], zero), 0, "no churn anywhere is the lowest step");
  assert.equal(cvHeat("size", zero[0], zero), 0);
  assert.equal(cvHeat("bogus" as any, ns[0], ns), cvHeat("complexity", ns[0], ns), "an unknown measure is complexity");
});

// @req ARCH-11
test("treemap render: an SVG of focusable links named in words with data-focus, every string escaped, and an equal table", () => {
  const ns = deepFreeze([node("src/core", { nloc: 300, maxCyclomatic: 22 }), node("src/web", { nloc: 100 }), node(EVIL, { name: EVIL, nloc: 50, coverage: null }), node("src/empty", { nloc: 0 })]);
  const html = cvRenderTreemap(ns, { measure: "complexity", href, label: "Modules by size" });
  assert.match(html, /^<figure class="cv-fig cv-tree"/);
  assert.ok(!html.includes("<img") && !html.includes('onerror="'), "escaped");
  const t = tags(html);
  const cells = t.filter((x) => x.name === "a" && attr(x, "class") === "cv-node");
  assert.equal(cells.length, 3, "zero-line modules have no cell");
  for (const c of cells) {
    assert.ok(attr(c, "href")!.startsWith("#code?focus="));
    assert.ok(attr(c, "data-focus"));
    assert.equal(attr(c, "tabindex"), "0");
    assert.ok((attr(c, "aria-label") ?? "").length > 5);
  }
  assert.ok(html.includes('aria-label="core: 300 lines, max complexity 22"'));
  assert.ok(html.includes("max complexity not measured") || html.includes("coverage not measured") || html.includes("max complexity 6"));
  assert.ok(html.includes('fill="var(--cv-heat-3)"'), "src/core is coloured by its complexity step");
  // The equal table: one row per module, the same figures, each a link.
  const table = html.slice(html.indexOf("<table"));
  for (const n of ns) assert.ok(table.includes(`data-focus="${n.path === EVIL ? "&lt;img src=x onerror=&quot;alert(1)&quot;&gt;&amp;&quot;" : n.path}"`), n.path);
  assert.ok(table.includes("<caption") && table.includes('scope="col"') && table.includes('scope="row"'));
  for (const m of ["churn", "coverage", "size"] as const) assert.ok(cvRenderTreemap(ns, { measure: m, href }).includes(`Colour: ${{ churn: "churn", coverage: "coverage", size: "size" }[m]}`), m);
  assert.ok(cvRenderTreemap([], { href }).includes("Nothing to draw"), "no modules says so");
  // One is one: a module of one file, one line or one churned line, and two of each.
  const counted = (over: Record<string, unknown>, measure: "size" | "churn") => cvRenderTreemap([node("one", { nloc: 1, ...over }), node("two", { nloc: 2, files: 2, churn: 2 })], { measure, href });
  assert.ok(counted({ files: 1 }, "size").includes('aria-label="one: 1 line, 1 file"') && counted({ files: 1 }, "size").includes('aria-label="two: 2 lines, 2 files"'));
  assert.ok(counted({ churn: 1 }, "churn").includes('aria-label="one: 1 line, churn 1 line"') && counted({ churn: 1 }, "churn").includes('aria-label="two: 2 lines, churn 2 lines"'));
  assert.ok(cvRenderTreemap(ns, { href }).includes('aria-label="Treemap'), "a default label");
  // A module with no complexity measured, one too small for a label, and the root's name.
  const small = cvRenderTreemap([node("big", { nloc: 10000 }), node("tiny", { nloc: 1, maxCyclomatic: null })], { href, box: { w: 300, h: 200 } });
  assert.ok(small.includes('aria-label="tiny: 1 line, max complexity not measured"') && small.includes('fill="var(--cv-heat-none)"'));
  assert.equal((small.match(/<text /g) ?? []).length, 1, "a cell too small for its name is named by its link only");
  assert.deepEqual([cvName({ path: "", name: "" }), cvName({ path: "src/x", name: "" }), cvName({ path: "src/x", name: "x" })], ["(root)", "src/x", "x"]);
});

// ---------- the layered dependency map ----------
// @req ARCH-11
test("Tarjan: strongly connected components, each member once, self-imports and singletons kept apart", () => {
  const nodes = ["a", "b", "c", "d", "e"];
  const comps = cvTarjan(nodes, [edge("a", "b"), edge("b", "c"), edge("c", "a"), edge("c", "d"), edge("e", "e"), edge("x", "a")]);
  const sorted = comps.map((c) => [...c].sort()).sort((p, q) => p[0]!.localeCompare(q[0]!));
  assert.deepEqual(sorted, [["a", "b", "c"], ["d"], ["e"]]);
  assert.deepEqual(cvTarjan([], []), []);
});

// @req ARCH-11
test("layered map: in an acyclic graph every edge points to a lower layer, layers come from the longest path", () => {
  const nodes = ["app", "ui", "core", "util", "db"];
  const edges = [edge("app", "ui"), edge("app", "core"), edge("ui", "core"), edge("core", "util"), edge("app", "util"), edge("db", "util")];
  const L = cvLayered(nodes, edges, { w: 800, h: 400 });
  const at = new Map(L.nodes.map((n) => [n.id, n]));
  for (const e of edges) assert.ok(at.get(e.from)!.layer < at.get(e.to)!.layer, `${e.from} above ${e.to}`);
  assert.equal(at.get("app")!.layer, 0);
  assert.equal(at.get("ui")!.layer, 1);
  assert.equal(at.get("core")!.layer, 2, "longest path app → ui → core");
  assert.equal(at.get("util")!.layer, 3);
  assert.equal(L.layers, 4);
  for (const n of L.nodes) assert.ok(n.x >= 0 && n.x <= 800 && n.y >= 0 && n.y <= 400, `${n.id} inside the box`);
  assert.ok(L.edges.every((e: any) => !e.cyclic));
  // Same layer: distinct x, ordered left to right.
  const byLayer = new Map<number, number[]>();
  for (const n of L.nodes) byLayer.set(n.layer, [...(byLayer.get(n.layer) ?? []), n.x]);
  for (const xs of byLayer.values()) assert.equal(new Set(xs).size, xs.length);
  assert.deepEqual(cvLayered(nodes, edges, { w: 800, h: 400 }), L, "deterministic");
});

// @req ARCH-11
test("layered map: a cycle is collapsed to one layer and its edges are marked cyclic and drawn apart", () => {
  const nodes = ["a", "b", "c", "d"];
  const edges = deepFreeze([edge("a", "b", 3), edge("b", "a", 1), edge("b", "c", 2), edge("c", "d"), edge("d", "d")]);
  const L = cvLayered(nodes, edges, { w: 600, h: 300 });
  const at = new Map(L.nodes.map((n) => [n.id, n]));
  assert.equal(at.get("a")!.layer, at.get("b")!.layer, "a and b share the cycle's layer");
  assert.ok(at.get("b")!.layer < at.get("c")!.layer);
  assert.deepEqual(at.get("a")!.cycle, ["a", "b"]);
  assert.equal(at.get("c")!.cycle, null);
  const cyc = L.edges.filter((e: any) => e.cyclic).map((e: any) => `${e.from}>${e.to}`).sort();
  assert.deepEqual(cyc, ["a>b", "b>a", "d>d"]);
  assert.ok(L.edges.every((e: any) => typeof e.d === "string" && e.d.startsWith("M")), "every edge has a path");
  assert.ok(L.edges.filter((e: any) => e.cyclic).every((e: any) => e.d.includes("Q") || e.d.includes("C")), "cycle edges curve apart");
});

// @req ARCH-11
test("layered map: barycentre sweeps take crossings out of a crossed two-layer graph, and edges to unknown nodes are left out", () => {
  // Top order a, b; bottom given as y, x, but a → x and b → y: one crossing until the sweeps reorder.
  const nodes = ["a", "b", "y", "x"];
  const edges = [edge("a", "x"), edge("b", "y"), edge("a", "ghost")];
  const L = cvLayered(nodes, edges, { w: 400, h: 200 });
  assert.equal(cvCrossings(L), 0);
  assert.equal(L.edges.length, 2);
  assert.equal(cvCrossings({ nodes: [{ id: "a", x: 0, layer: 0 }, { id: "b", x: 10, layer: 0 }, { id: "x", x: 10, layer: 1 }, { id: "y", x: 0, layer: 1 }], edges: [edge("a", "x"), edge("b", "y")] } as any), 1);
  const lone = cvLayered(["solo"], [], { w: 100, h: 100 });
  assert.deepEqual(lone.nodes.map((n) => [n.id, n.layer, n.x, n.y]), [["solo", 0, 50, 50]]);
  assert.deepEqual(cvLayered([], [], { w: 10, h: 10 }), { nodes: [], edges: [], layers: 0 });
});

// @req ARCH-11
test("dependency map render: focusable named links with data-focus, cycle edges labelled apart, every string escaped, and an equal list", () => {
  const ns = deepFreeze([node("src/a"), node("src/b"), node("src/c"), node(EVIL, { name: EVIL })]);
  const es = deepFreeze([edge("src/a", "src/b", 4), edge("src/b", "src/a", 2, true), edge("src/b", "src/c", 1), edge(EVIL, "src/c", 1)]);
  const html = cvRenderDepMap(ns, es, { href, label: "Modules and their imports" });
  assert.match(html, /^<figure class="cv-fig cv-map"/);
  assert.ok(!html.includes("<img"));
  const links = tags(html).filter((x) => x.name === "a" && (attr(x, "class") ?? "").split(" ").includes("cv-node"));
  assert.equal(links.length, 4);
  for (const l of links) assert.ok(attr(l, "data-focus") && attr(l, "tabindex") === "0" && attr(l, "aria-label"));
  assert.ok(html.includes('aria-label="a: imports b (4); imported by b; in an import cycle with b"'));
  assert.ok(html.includes('class="cv-edge cv-cyc"') && html.includes("cycle ×2"), "a cycle edge is drawn apart and labelled with its imports");
  assert.ok(html.includes('marker-end="url(#cv-arrow)"'), "arrows point at what is imported");
  const list = html.slice(html.indexOf("<ul"));
  assert.ok(list.includes("imports <a") && list.includes("Import cycle"), "the equal list names each node's imports and cycles");
  assert.ok(cvRenderDepMap([], [], { href }).includes("Nothing to draw"));
  assert.ok(cvRenderDepMap([node("solo")], [], { href }).includes("imports nothing"), "a node without imports says so");
  assert.ok(cvRenderDepMap(ns, es, { href }).includes('aria-label="Dependency map'));
  const self = cvRenderDepMap([node("loop")], [edge("loop", "loop", 2, true)], { href, box: { w: 300, h: 150 } });
  assert.ok(self.includes('viewBox="0 0 300 150"') && self.includes("imports itself") && self.includes("Import cycle: imports itself"), "a self-import is a cycle of one");
});

// ---------- the dependency matrix ----------
// @req ARCH-11
test("dependency matrix: rows import columns, weights by import statements, totals, cycles marked, as an accessible table", () => {
  const ns = deepFreeze([node("src/a"), node("src/b"), node(EVIL, { name: EVIL })]);
  const es = deepFreeze([edge("src/a", "src/b", 4), edge("src/b", "src/a", 2, true), edge(EVIL, "src/a", 1), edge("src/a", "nowhere", 9)]);
  const m = cvMatrixRows(ns, es);
  assert.deepEqual(m.ids, ["src/a", "src/b", EVIL]);
  assert.deepEqual(m.rows.map((r: any) => r.cells.map((c: any) => c.weight)), [[0, 4, 0], [2, 0, 0], [1, 0, 0]]);
  assert.equal(m.rows[0]!.cells[1]!.cyclic, true, "a pair in a cycle is marked both ways");
  assert.equal(m.rows[1]!.cells[0]!.cyclic, true);
  assert.equal(m.rows[2]!.cells[0]!.cyclic, false, "one way only is no cycle");
  assert.equal(cvMatrixRows(ns, [edge("src/a", "src/b", 1, true)]).rows[0]!.cells[1]!.cyclic, true, "an edge the analysis marked cyclic stays marked");
  assert.deepEqual(m.rows.map((r: any) => r.out), [4, 2, 1]);
  const html = cvRenderMatrix(ns, es, { href });
  assert.match(html, /^<div class="cv-matrix ltbl"><table/);
  assert.ok(html.includes("<caption>") && html.includes('scope="col"') && html.includes('scope="row"'));
  assert.ok(!html.includes("<img"));
  assert.ok(html.includes('aria-label="a imports b: 4 statements, in a cycle"'));
  assert.ok(html.includes('data-focus="src/b"'));
  assert.ok(cvRenderMatrix([], [], { href }).includes("Nothing to draw"));
});

// @req ARCH-11
test("the renderers are in the page bundle after the modules they use and before the designs, and evaluate in its one scope", async () => {
  const { bundle, MODULES } = await import("../build/inline.ts");
  const { readFileSync } = await import("node:fs");
  const { join } = await import("node:path");
  const code = ["scene/svg.js", "history/layout.js", "history/lod.js", "history/legend.js", "scene/stage.js", "scene/project.js", "scene/canvas.js", "scene/gl.js", "scene/city.js", "code/treemap.js", "code/map.js", "code/depmap.js", "code/depmatrix.js", "code/view.js"];
  for (const f of code) assert.ok(MODULES.includes(f), f);
  assert.ok(code.every((f, i) => i === 0 || MODULES.indexOf(f) > MODULES.indexOf(code[i - 1]!)), "each after what it imports");
  assert.ok(MODULES.indexOf("scene/svg.js") > MODULES.indexOf("lens.js") && MODULES.indexOf("code/treemap.js") > MODULES.indexOf("charts.js") && MODULES.indexOf("code/view.js") < MODULES.indexOf("paradigms/geometry.js"));
  const W = new Function(`${bundle((f: string) => readFileSync(join(import.meta.dirname, "..", "web", "src", f), "utf8"))}; return W;`)();
  assert.equal(typeof W.cvRenderDepMap, "function");
  assert.equal(typeof W.cvRenderMap, "function");
  assert.equal(typeof W.cityStage, "function", "the WebGL2 city is in the page (ARCH-43)");
  assert.ok(W.renderCodeView({ level: "system", focus: "", depth: 1, scanned: { files: 1, skipped: 0, at: 1, pending: 0 }, approximate: true, notes: [], key: { modules: 0, cycles: 0, ruleBreaks: 0, hotspots: 0 }, modules: [], edges: [], cycles: [], ruleBreaks: [], insights: [], external: [] }, { focus: "", lens: null, href: () => "#code", now: 2 }).includes('data-cv-level="system"'));
});

// ---------- insights ----------

/** A system answer holding only these insights. */
const withInsights = (insights: unknown[]) => ({ level: "system", focus: "", depth: 1, scanned: { files: 1, skipped: 0, at: 1, pending: 0 }, approximate: true, notes: [], key: { modules: 0, cycles: 0, ruleBreaks: 0, hotspots: 0 }, modules: [], edges: [], cycles: [], ruleBreaks: [], insights, external: [] });
/** The insight list items of a rendered view. */
const insightItems = (html: string) => [...html.matchAll(/<li class="cv-i [^"]*">([\s\S]*?)<\/li>/g)].map((m) => m[1]!);

// @req ARCH-8
test("insights: the pill and title, then the evidence with every member and the cut's ends as links, then why it matters", () => {
  const cycle = {
    kind: "cycle", severity: "bad", title: "find.ts, languages.ts and measure.ts import one another", focus: "s/find.ts", metric: "arch.cycles",
    evidence: "find.ts, languages.ts and measure.ts in s import one another (5 links between them). Break it at its lightest link: languages.ts imports find.ts once (line 12).",
    members: [{ path: "s/find.ts", label: "find.ts" }, { path: "s/languages.ts", label: "languages.ts" }, { path: "s/measure.ts", label: "measure.ts" }],
    cut: { from: "s/languages.ts", to: "s/find.ts", imports: 1, line: 12 },
    why: "A change to any of them can break the others, and none can be tested or reused alone.",
  };
  const answer = deepFreeze(withInsights([cycle]));
  const [li] = insightItems(renderCodeView(answer, { focus: "", lens: null, href, now: 2 }));
  assert.ok(li, "one item");
  const a = tags(li!).filter((t) => t.name === "a").map((t) => attr(t, "data-focus"));
  assert.deepEqual(a, ["s/find.ts", "s/find.ts", "s/languages.ts", "s/measure.ts", "s/languages.ts", "s/find.ts"], "the title, each member once, then the cut's from and to");
  assert.ok(li!.indexOf(">find.ts, languages.ts and measure.ts import one another</a>") < li!.indexOf('<span class="meta">'), "title first");
  assert.ok(li!.includes(`<span class="meta"><a href="${href("s/find.ts")}" data-focus="s/find.ts">find.ts</a>, <a href="${href("s/languages.ts")}" data-focus="s/languages.ts">languages.ts</a> and <a href="${href("s/measure.ts")}" data-focus="s/measure.ts">measure.ts</a> in s import one another (5 links between them). Break it at its lightest link: <a href="${href("s/languages.ts")}" data-focus="s/languages.ts">languages.ts</a> imports <a href="${href("s/find.ts")}" data-focus="s/find.ts">find.ts</a> once (line 12).</span>`), li);
  assert.ok(li!.endsWith('<span class="cv-why">A change to any of them can break the others, and none can be tested or reused alone.</span>'), "why last");
});

// @req ARCH-8
test("insights: a plain one keeps its evidence as text, every string is escaped, and 'and N more' links to the Import cycles heading", () => {
  const evil = { kind: "cycle", severity: "bad", title: EVIL, focus: EVIL, metric: "arch.cycles", evidence: `${EVIL} and b.ts import one another.`, members: [{ path: EVIL, label: EVIL }, { path: "b.ts", label: "b.ts" }], why: EVIL };
  const plain = { kind: "hub", severity: "info", title: "Hub: h.ts", focus: "h.ts", metric: "arch.hubs", evidence: "7 files import it & it imports 5." };
  const more = { kind: "more-cycles", severity: "info", title: "and 2 more import cycles", focus: "s/find.ts", metric: "arch.cycles", evidence: "Every cycle is listed under Import cycles.", anchor: "cv-cyc-h" };
  const html = renderCodeView(deepFreeze(withInsights([evil, plain, more])), { focus: "", lens: null, href, now: 2 });
  assert.ok(!html.includes("<img") && !html.includes('onerror="'), "escaped");
  const [e, p, m] = insightItems(html);
  assert.equal(tags(e!).filter((t) => t.name === "a").length, 3, "the title and both members");
  assert.ok(e!.includes('<span class="cv-why">&lt;img'));
  assert.ok(p!.endsWith('<span class="meta">7 files import it &amp; it imports 5.</span>'), "no members, no why: text as before");
  assert.ok(m!.includes('<a href="#cv-cyc-h">and 2 more import cycles</a>'), m);
  assert.ok(!m!.includes("data-focus"), "a jump within the page, not a level");
});

// @req ARCH-8
test("insights: a self-import links its one member; a member named only in the cut, or a cut whose names are missing, is never linked twice or wrongly", () => {
  const render = (i: Record<string, unknown>) => insightItems(renderCodeView(deepFreeze(withInsights([{ kind: "cycle", severity: "bad", title: "t", focus: "f", metric: "arch.cycles", ...i }])), { focus: "", lens: null, href, now: 2 }))[0]!;
  const focuses = (li: string) => tags(li).filter((t) => t.name === "a").map((t) => attr(t, "data-focus")).slice(1);
  assert.deepEqual(focuses(render({ evidence: "s/x.ts imports itself (line 3).", members: [{ path: "s/x.ts", label: "s/x.ts" }], cut: { from: "s/x.ts", to: "s/x.ts", imports: 1, line: 3 } })), ["s/x.ts"], "a self-import: its name once");
  const six = ["a", "b", "c", "d", "e", "f"].map((n) => ({ path: `s/${n}.ts`, label: `${n}.ts` }));
  const long = render({ evidence: "a.ts, b.ts, c.ts, d.ts, e.ts and 1 more in s import one another (6 links between them). Break it at its lightest link: f.ts imports a.ts once (line 2).", members: six, cut: { from: "s/f.ts", to: "s/a.ts", imports: 1, line: 2 } });
  assert.deepEqual(focuses(long), ["s/a.ts", "s/b.ts", "s/c.ts", "s/d.ts", "s/e.ts", "s/f.ts", "s/a.ts"], "the unnamed sixth only as the cut's from");
  assert.deepEqual(focuses(render({ evidence: "x.ts and y.ts import one another.", members: [{ path: "x.ts", label: "x.ts" }, { path: "y.ts", label: "y.ts" }], cut: { from: "p/q.ts", to: "p/r.ts", imports: 1, line: null } })), ["x.ts", "y.ts"], "a cut not in the words links nothing");
  assert.deepEqual(focuses(render({ evidence: "Break it at its lightest link: p/q.ts imports p/r.ts once.", cut: { from: "p/q.ts", to: "p/r.ts", imports: 1, line: null } })), ["p/q.ts", "p/r.ts"], "no members: the cut's paths as written");
});
