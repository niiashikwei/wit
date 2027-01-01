// The Code view's analysis as pure functions over plain rows (ARCH-5..ARCH-8): the module tree and its
// depth, the dependency graph (edges, cycles, fan-in and fan-out, hubs, orphans, external packages),
// layering rules and the ranked insights. No store here: architecture-store.test.ts covers `codebase`.
import assert from "node:assert/strict";
import { test } from "node:test";
import { DEFAULTS, normalise } from "../src/core/config.ts";
import { count } from "../src/core/count.ts";
import {
  aggregate,
  chooseDepth,
  collapse,
  cyclesOf,
  edgesOf,
  externalsOf,
  fanOf,
  fileGraph,
  hubsOf,
  cutOf,
  insightsOf,
  instability,
  isEntry,
  moduleOf,
  orderNodes,
  orphansOf,
  packageEntries,
  rankInsights,
  ruleBreaks,
  ruleIds,
  sccs,
  sourceRoot,
  type Facts,
  type FileRow,
  type ImportRow,
} from "../src/analyze/architecture.ts";

const file = (path: string, over: Partial<FileRow> = {}): FileRow => ({ path, language: "typescript", isTest: false, nloc: 10, functions: 1, maxCyclomatic: 2, ...over });
const imp = (path: string, target: string | null, over: Partial<ImportRow> = {}): ImportRow => ({ path, line: 1, spec: `./${target}`, kind: "static", target, external: false, ...over });
const noFacts = (): Facts => ({ churn: new Map(), coverage: new Map(), hotspots: new Set(), symbols: new Map() });

// ---------------------------------------------------------------- config

// @req ARCH-5 ARCH-7
test("wit.json's architecture: a positive whole depth and rules with both globs are kept; anything else falls back", () => {
  assert.deepEqual(DEFAULTS.architecture, { depth: null, rules: [] });
  assert.deepEqual(normalise({}).architecture, { depth: null, rules: [] });
  const c = normalise({ architecture: { depth: 2, rules: [{ from: "src/ui/**", mustNot: "src/db/**" }, { from: "a" }, { from: "", mustNot: "b" }, { from: "x", mustNot: 3 }, null, "r"] } });
  assert.deepEqual(c.architecture, { depth: 2, rules: [{ from: "src/ui/**", mustNot: "src/db/**" }] });
  for (const depth of [0, -1, 1.5, "2", 21]) assert.equal(normalise({ architecture: { depth } }).architecture.depth, null, String(depth));
  assert.deepEqual(normalise({ architecture: { rules: {} } }).architecture, { depth: null, rules: [] });
  assert.deepEqual(normalise({ architecture: [1] }).architecture, { depth: null, rules: [] });
  assert.deepEqual(normalise({ architecture: "deep" }).architecture, { depth: null, rules: [] });
  assert.notEqual(normalise({}).architecture, DEFAULTS.architecture, "a fresh object: changing one project's settings never changes the defaults");
});

// @req ARCH-7
test("a layering rule may carry an id, non-empty and at most 64 characters, which normalise keeps; an invalid id is dropped and the rule kept", () => {
  const rules = normalise({
    architecture: {
      rules: [
        { from: "src/ui/**", mustNot: "src/db/**", id: "ui-no-db" },
        { from: "a/**", mustNot: "b/**", id: "" },
        { from: "c/**", mustNot: "d/**", id: "x".repeat(65) },
        { from: "e/**", mustNot: "f/**", id: 7 },
        { from: "g/**", mustNot: "h/**", id: "x".repeat(64) },
      ],
    },
  }).architecture.rules;
  assert.deepEqual(rules, [
    { from: "src/ui/**", mustNot: "src/db/**", id: "ui-no-db" },
    { from: "a/**", mustNot: "b/**" },
    { from: "c/**", mustNot: "d/**" },
    { from: "e/**", mustNot: "f/**" },
    { from: "g/**", mustNot: "h/**", id: "x".repeat(64) },
  ]);
});

// @req ARCH-7
test("a rule's id is its own when set, else a hash of its normalised from and mustNot text, with an ordinal only among identical texts", () => {
  const ids = ruleIds([
    { from: "src/ui/**", mustNot: "src/db/**" },
    { from: " src/ui/** ", mustNot: "src/db/**" },
    { from: "src/ui/**", mustNot: "src/db/**", id: "named" },
    { from: "src/api/**", mustNot: "src/db/**" },
  ]);
  assert.equal(ids[2], "named");
  assert.match(ids[0]!, /^[0-9a-f]{16}$/);
  assert.equal(ids[1], `${ids[0]}#1`, "the same text once normalised: an ordinal tells them apart");
  assert.notEqual(ids[3], ids[0]);
  assert.match(ids[3]!, /^[0-9a-f]{16}$/);
  // The id depends on the text alone, never on the rules around it.
  assert.equal(ruleIds([{ from: "src/api/**", mustNot: "src/db/**" }])[0], ids[3]);
  assert.deepEqual(ruleIds([]), []);
});

// ---------------------------------------------------------------- ARCH-5: the module tree and its depth

// @req ARCH-5
test("the common source root is the deepest folder every file sits under", () => {
  assert.equal(sourceRoot(["src/a/x.ts", "src/b/y.ts"]), "src");
  assert.equal(sourceRoot(["plugins/wit/src/a.ts", "plugins/wit/test/a.test.ts"]), "plugins/wit");
  assert.equal(sourceRoot(["src/a/x.ts"]), "src/a");
  assert.equal(sourceRoot(["a.ts", "src/b.ts"]), "");
  assert.equal(sourceRoot(["srcx/a.ts", "src/b.ts"]), "", "whole folder names, never a shared prefix of letters");
  assert.equal(sourceRoot([]), "");
});

// @req ARCH-5
test("a file's module is its folder cut to the depth below the root; shallower files belong to their own folder", () => {
  assert.equal(moduleOf("src/a/b/x.ts", "src", 1), "src/a");
  assert.equal(moduleOf("src/a/b/x.ts", "src", 2), "src/a/b");
  assert.equal(moduleOf("src/a/b/x.ts", "src", 5), "src/a/b");
  assert.equal(moduleOf("src/x.ts", "src", 1), "src");
  assert.equal(moduleOf("a/b/x.ts", "", 1), "a");
  assert.equal(moduleOf("x.ts", "", 2), "");
});

// @req ARCH-5
test("the depth is the shallowest giving 4 to 15 modules, else the closest to that (shallower on a tie), unless set", () => {
  const five = ["a", "b", "c", "d", "e"].map((m) => `src/${m}/x.ts`);
  assert.equal(chooseDepth(five, "src", null), 1);
  const nested = ["a", "b"].flatMap((m) => ["x", "y", "z"].map((s) => `${m}/${s}/f.ts`));
  assert.equal(chooseDepth(nested, "", null), 2, "2 modules at depth 1, 6 at depth 2");
  const wide = Array.from({ length: 20 }, (_, i) => `m${i}/s/f.ts`);
  assert.equal(chooseDepth(wide, "", null), 1, "20 at either depth: the shallower");
  const two = ["a/x.ts", "b/x.ts", "b/c/x.ts"];
  assert.equal(chooseDepth(two, "", null), 2, "2 then 3 modules: 3 is closer to 4");
  assert.equal(chooseDepth(["x.ts", "y.ts"], "", null), 1, "a flat project: one module, depth 1");
  assert.equal(chooseDepth(five, "src", 3), 3, "architecture.depth wins");
});

// @req ARCH-5
test("modules sum their files' figures: files, nloc, functions, symbols, the highest cyclomatic, churn, coverage and hotspots", () => {
  const files = [
    file("src/a/x.ts", { nloc: 100, functions: 4, maxCyclomatic: 12 }),
    file("src/a/y.ts", { nloc: 50, functions: 2, maxCyclomatic: null }),
    file("src/a/x.test.ts", { isTest: true, nloc: 30, functions: 3, maxCyclomatic: 1 }),
    file("src/b/z.ts", { nloc: 5, functions: 0, maxCyclomatic: null }),
    file("README.md", { nloc: 0 }),
  ];
  const facts: Facts = {
    churn: new Map([["src/a/x.ts", 40], ["src/a/x.test.ts", 5]]),
    coverage: new Map([["src/a/x.ts", { lt: 100, lh: 80 }], ["src/a/y.ts", { lt: 100, lh: 40 }], ["src/a/x.test.ts", { lt: 0, lh: 0 }]]),
    hotspots: new Set(["src/a/x.ts"]),
    symbols: new Map([["src/a/x.ts", 3], ["src/a/y.ts", 1]]),
  };
  const nodes = aggregate(files, (p) => (p.startsWith("src/") ? p.split("/").slice(0, 2).join("/") : null), facts);
  assert.deepEqual([...nodes.keys()], ["src/a", "src/b"], "files outside the view are left out");
  assert.deepEqual(nodes.get("src/a"), {
    path: "src/a", name: "a", files: 3, nloc: 180, functions: 9, symbols: 4, maxCyclomatic: 12, churn: 45, coverage: 0.6, hotspots: 1,
    fanIn: 0, fanOut: 0, instability: null, children: [],
  });
  const b = nodes.get("src/b")!;
  assert.deepEqual([b.maxCyclomatic, b.coverage, b.churn, b.symbols, b.hotspots], [null, null, 0, 0, 0], "nothing measured: null, never 0");
  const root = aggregate([file("x.ts")], () => "", facts).get("")!;
  assert.equal(root.name, ".", "the root folder has a name to show");
});

// @req ARCH-5
test("nodes are ordered by the lens: size, complexity, churn, or the least covered first; unmeasured last", () => {
  const n = (path: string, nloc: number, maxCyclomatic: number | null, churn: number, coverage: number | null) =>
    ({ path, name: path, files: 1, nloc, functions: 0, symbols: 0, maxCyclomatic, churn, coverage, hotspots: 0, fanIn: 0, fanOut: 0, instability: null, children: [] });
  const nodes = [n("a", 10, null, 5, 0.9), n("b", 30, 4, 1, null), n("c", 20, 9, 9, 0.2), n("d", 20, 9, 9, 0.2)];
  const order = (lens?: "size" | "complexity" | "churn" | "coverage") => orderNodes(nodes, lens).map((x) => x.path);
  assert.deepEqual(order(), ["b", "c", "d", "a"], "size by default; ties by path");
  assert.deepEqual(order("size"), ["b", "c", "d", "a"]);
  assert.deepEqual(order("complexity"), ["c", "d", "b", "a"]);
  assert.deepEqual(order("churn"), ["c", "d", "a", "b"]);
  assert.deepEqual(order("coverage"), ["c", "d", "a", "b"]);
  assert.deepEqual(nodes.map((x) => x.path), ["a", "b", "c", "d"], "the input is left as it was");
});

// ---------------------------------------------------------------- ARCH-6: the graph

// @req ARCH-6
test("the file graph counts import statements per pair; external and unresolved imports are not edges", () => {
  const g = fileGraph([imp("a", "b"), imp("a", "b", { line: 2 }), imp("a", "c"), imp("a", "react", { external: true }), imp("a", null), imp("b", "a")]);
  assert.deepEqual([...g].map(([k, v]) => [k, [...v]]), [["a", [["b", 2], ["c", 1]]], ["b", [["a", 1]]]]);
  const known = fileGraph([imp("a", "b"), imp("a", "gone")], new Set(["a", "b"]));
  assert.deepEqual([...known.get("a")!.keys()], ["b"], "only files the scan knows");
});

// @req ARCH-6
test("collapsing to nodes sums weights, drops imports inside a node and outside the view, and keeps a self-import", () => {
  const g = fileGraph([imp("m/a", "n/b"), imp("m/c", "n/b"), imp("m/a", "m/c"), imp("m/a", "out/x"), imp("n/b", "n/b")]);
  const key = (p: string) => (p.startsWith("out/") ? null : p.split("/")[0]!);
  const c = collapse(g, key);
  assert.deepEqual([...c].map(([k, v]) => [k, [...v]]), [["m", [["n", 2]]], ["n", [["n", 1]]]]);
});

// @req ARCH-6
test("strongly connected components: Tarjan, every node once, iterative so a long chain can't overflow the stack", () => {
  const g = fileGraph([imp("a", "b"), imp("b", "c"), imp("c", "a"), imp("c", "d"), imp("d", "e"), imp("e", "d"), imp("f", "f")]);
  const comps = sccs(g).map((c) => [...c].sort());
  assert.deepEqual(comps.map((c) => c.join("")).sort(), ["abc", "de", "f"]);
  const chain = fileGraph(Array.from({ length: 50_000 }, (_, i) => imp(`n${i}`, `n${i + 1}`)));
  assert.equal(sccs(chain).length, 50_001);
});

// @req ARCH-6
test("cycles are components of more than one node, or a self-import, with their edges; biggest first", () => {
  const g = fileGraph([imp("a", "b"), imp("b", "c"), imp("c", "a"), imp("a", "c"), imp("c", "d"), imp("d", "e"), imp("e", "d"), imp("f", "f"), imp("g", "h")]);
  const cycles = cyclesOf(g);
  assert.deepEqual(cycles, [{ members: ["a", "b", "c"], edges: 4 }, { members: ["d", "e"], edges: 2 }, { members: ["f"], edges: 1 }]);
  assert.deepEqual(cyclesOf(fileGraph([imp("x", "y"), imp("y", "x"), imp("p", "q"), imp("q", "p")])).map((c) => c.members), [["p", "q"], ["x", "y"]], "same size: by name");
  const edges = edgesOf(g, cycles);
  assert.deepEqual(edges.find((e) => e.from === "c" && e.to === "d"), { from: "c", to: "d", weight: 1, cyclic: false });
  assert.deepEqual(edges.find((e) => e.from === "f"), { from: "f", to: "f", weight: 1, cyclic: true });
  assert.equal(edges.filter((e) => e.cyclic).length, 7);
  const heavy = edgesOf(fileGraph([imp("a", "b"), imp("x", "y"), imp("x", "y", { line: 2 })]), []);
  assert.deepEqual(heavy.map((e) => `${e.from}${e.to}${e.weight}`), ["xy2", "ab1"], "heaviest first, then by name");
});

// @req ARCH-6
test("fan-in and fan-out count distinct nodes, never a self-import; instability is fan-out ÷ (fan-in + fan-out)", () => {
  const g = fileGraph([imp("a", "b"), imp("a", "b", { line: 2 }), imp("a", "c"), imp("c", "b"), imp("b", "b")]);
  const f = fanOf(g);
  assert.deepEqual(f.get("a"), { fanIn: 0, fanOut: 2 });
  assert.deepEqual(f.get("b"), { fanIn: 2, fanOut: 0 });
  assert.deepEqual(f.get("c"), { fanIn: 1, fanOut: 1 });
  assert.deepEqual([instability(0, 2), instability(2, 0), instability(1, 3), instability(0, 0)], [1, 0, 0.75, null]);
});

// @req ARCH-6
test("hubs: files with fan-in and fan-out both at least 5, busiest first", () => {
  const rows: ImportRow[] = [];
  for (let i = 0; i < 5; i++) rows.push(imp(`in${i}`, "hub"), imp("hub", `out${i}`));
  for (let i = 0; i < 5; i++) rows.push(imp(`in${i}`, "alt"), imp("alt", `out${i}`));
  for (let i = 0; i < 6; i++) rows.push(imp(`in${i}`, "big"), imp("big", `out${i}`));
  for (let i = 0; i < 4; i++) rows.push(imp("near", `out${i}`), imp(`in${i}`, "near"));
  rows.push(imp("in4", "near"));
  assert.deepEqual(hubsOf(fileGraph(rows)), [{ path: "big", fanIn: 6, fanOut: 6 }, { path: "alt", fanIn: 5, fanOut: 5 }, { path: "hub", fanIn: 5, fanOut: 5 }], "ties by path");
});

// @req ARCH-6
test("entry points: main, index, cli, server, app or mod files, package entries, Go main packages, bin/ and scripts/", () => {
  const go = new Set(["cmd/tool"]);
  for (const p of ["src/main.ts", "src/index.js", "cli.py", "srv/server.go", "web/app.tsx", "src/mod.rs", "bin/run.ts", "tools/scripts/gen.ts", "cmd/tool/flags.go", "lib/entry.ts"])
    assert.ok(isEntry(p, new Set(["lib/entry.ts"]), go), p);
  for (const p of ["src/mainly.ts", "src/util.ts", "binary/x.ts", "cmd/other/flags.go", "cmd/tool/x.ts"]) assert.ok(!isEntry(p, new Set(), go), p);
});

// @req ARCH-6
test("package.json entries: main, bin (one or many) and exports at any depth, as repo paths", () => {
  assert.deepEqual(packageEntries({ main: "./dist/index.js", bin: { wit: "bin/wit.js", w: "./w.js" }, exports: { ".": { import: "./esm/a.js", require: ["./cjs/a.js", 3] }, "./x": "./x.js" } }),
    ["dist/index.js", "bin/wit.js", "w.js", "esm/a.js", "cjs/a.js", "x.js"]);
  assert.deepEqual(packageEntries({ bin: "./cli.js", exports: "./e.js" }), ["cli.js", "e.js"]);
  assert.deepEqual(packageEntries(null), []);
  assert.deepEqual(packageEntries([1]), []);
  assert.deepEqual(packageEntries({ main: 3, bin: null }), []);
});

// @req ARCH-6
test("orphans: source files nothing imports that are not entry points; a self-import doesn't count as being used", () => {
  const g = fileGraph([imp("src/index.ts", "src/a.ts"), imp("src/b.ts", "src/b.ts"), imp("src/c.ts", "src/a.ts")]);
  const files = ["src/index.ts", "src/a.ts", "src/b.ts", "src/c.ts", "src/d.ts", "scripts/x.ts", "cmd/main.go", "cmd/flags.go", "src/pkg.ts"];
  assert.deepEqual(orphansOf(files, g, ["src/pkg.ts"]), ["src/b.ts", "src/c.ts", "src/d.ts"]);
});

// @req ARCH-6
test("external packages with how many distinct files use each, most used first", () => {
  const rows = [imp("a", "react", { external: true }), imp("a", "react", { external: true, line: 2 }), imp("b", "react", { external: true }), imp("b", "zod", { external: true }), imp("a", "lodash", { external: true }), imp("a", "b")];
  assert.deepEqual(externalsOf(rows), [{ name: "react", files: 2 }, { name: "lodash", files: 1 }, { name: "zod", files: 1 }]);
});

// ---------------------------------------------------------------- ARCH-7: layering rules

// @req ARCH-7
test("rule breaks: every resolved import from a file matching `from` into one matching `mustNot`, naming the rule, files, line and specifier", () => {
  const rows = [
    imp("src/ui/page.ts", "src/db/q.ts", { line: 7, spec: "../db/q" }),
    imp("src/ui/a.ts", "src/db/q.ts", { line: 2, spec: "../db/q.js" }),
    imp("src/ui/page.ts", "src/api/x.ts", { line: 3 }),
    imp("src/ui/page.ts", "pg", { external: true, spec: "pg" }),
    imp("src/api/x.ts", "src/db/q.ts"),
  ];
  const rules = [{ from: "src/ui/**", mustNot: "src/db/**" }, { from: "src/ui/**", mustNot: "pg" }];
  assert.deepEqual(ruleBreaks(rows, rules), [
    { rule: "src/ui/** must not import src/db/**", from: "src/ui/a.ts", to: "src/db/q.ts", line: 2, spec: "../db/q.js" },
    { rule: "src/ui/** must not import src/db/**", from: "src/ui/page.ts", to: "src/db/q.ts", line: 7, spec: "../db/q" },
  ], "external packages aren't files: a rule names file globs");
  assert.deepEqual(ruleBreaks(rows, []), [], "no rules, no breaks: never a guess");
  const twice = ruleBreaks([imp("src/ui/a.ts", "src/db/q.ts", { line: 9 }), imp("src/ui/a.ts", "src/db/q.ts", { line: 3 })], [{ from: "src/ui/**", mustNot: "src/**" }, { from: "**/a.ts", mustNot: "src/db/**" }]);
  assert.deepEqual(twice.map((b) => `${b.line} ${b.rule}`), ["3 **/a.ts must not import src/db/**", "3 src/ui/** must not import src/**", "9 **/a.ts must not import src/db/**", "9 src/ui/** must not import src/**"], "by file, line, then rule");
});

// ---------------------------------------------------------------- ARCH-8: insights

// @req ARCH-8 UI-24
test("plural words for counts", () => {
  assert.deepEqual([count(1, "file"), count(2, "file"), count(0, "module"), count(1, "entry", "entries"), count(2, "entry", "entries")], ["1 file", "2 files", "0 modules", "1 entry", "2 entries"]);
});

// @req ARCH-8
test("insights are ranked bad, then needs-a-look, then information; within a kind by size; at most the cap", () => {
  const i = (severity: "bad" | "warn" | "info", size: number, focus: string) => ({ insight: { kind: "hub" as const, severity, title: focus, evidence: "", focus, metric: "arch.hubs" }, size });
  const ranked = rankInsights([i("info", 9, "a"), i("bad", 1, "b"), i("warn", 3, "c"), i("bad", 5, "d"), i("warn", 3, "b")]);
  assert.deepEqual(ranked.map((x) => `${x.severity}:${x.focus}`), ["bad:d", "bad:b", "warn:b", "warn:c", "info:a"]);
  assert.equal(rankInsights(Array.from({ length: 80 }, (_, k) => i("info", k, `f${k}`))).length, 50);
  assert.equal(rankInsights([i("info", 1, "a"), i("info", 2, "b")], 1)[0]!.focus, "b");
  const same = (title: string) => ({ insight: { ...i("warn", 1, "x").insight, title }, size: 1 });
  assert.deepEqual(rankInsights([same("b"), same("a")]).map((x) => x.title), ["a", "b"], "then by title");
});

// @req ARCH-8
test("insights: cycles and rule breaks are bad, untested hubs and hotspots in hubs need a look, hubs, orphans and top packages inform", () => {
  const out = insightsOf({
    cycles: [{ cycle: { members: ["src/a", "src/b"], edges: 3 } }, { cycle: { members: ["src/x.ts"], edges: 1 } }],
    breaks: [
      { rule: "ui must not import db", from: "src/ui/a.ts", to: "src/db/q.ts", line: 4, spec: "../db/q" },
      { rule: "ui must not import db", from: "src/ui/b.ts", to: "src/db/q.ts", line: 9, spec: "../db/q" },
      { rule: "api must not import ui", from: "src/api/c.ts", to: "src/ui/a.ts", line: 1, spec: "../ui/a" },
    ],
    hubs: [
      { path: "src/core.ts", fanIn: 9, fanOut: 6, coverage: 0.3, hotspot: 12.5 },
      { path: "src/store.ts", fanIn: 7, fanOut: 5, coverage: 0.9, hotspot: null },
      { path: "src/glue.ts", fanIn: 5, fanOut: 5, coverage: null, hotspot: null },
    ],
    orphans: [{ path: "src/old.ts", nloc: 40 }, { path: "src/tiny.ts", nloc: 2 }],
    externals: Array.from({ length: 7 }, (_, k) => ({ name: `pkg${k}`, files: 10 - k })),
  });
  assert.deepEqual(out.map((x) => [x.kind, x.severity, x.focus, x.metric]), [
    ["cycle", "bad", "src/a", "arch.cycles"],
    ["rule", "bad", "src/ui/a.ts", "arch.ruleBreaks"],
    ["rule", "bad", "src/api/c.ts", "arch.ruleBreaks"],
    ["cycle", "bad", "src/x.ts", "arch.cycles"],
    ["untested-hub", "warn", "src/core.ts", "arch.hubs"],
    ["hotspot-in-hub", "warn", "src/core.ts", "code.hotspots"],
    ["orphan", "info", "src/old.ts", "arch.orphans"],
    ["hub", "info", "src/store.ts", "arch.hubs"],
    ["external", "info", "pkg0", "arch.externals"],
    ["hub", "info", "src/glue.ts", "arch.hubs"],
    ["external", "info", "pkg1", "arch.externals"],
    ["external", "info", "pkg2", "arch.externals"],
    ["external", "info", "pkg3", "arch.externals"],
    ["external", "info", "pkg4", "arch.externals"],
    ["orphan", "info", "src/tiny.ts", "arch.orphans"],
  ], "the five most-used packages; a hub flagged as needing a look isn't repeated as information");
  const [cycle, rule, other, self, untested, hot, orphan, hub, ext] = out;
  assert.equal(cycle!.title, "a and b import one another");
  assert.equal(cycle!.evidence, "a and b in src import one another (3 links between them).");
  assert.equal(self!.title, "src/x.ts imports itself");
  assert.equal(rule!.title, "Rule broken 2 times: ui must not import db");
  assert.equal(rule!.evidence, "src/ui/a.ts imports ../db/q (line 4), reaching src/db/q.ts; and 1 more.");
  assert.equal(other!.evidence, "src/api/c.ts imports ../ui/a (line 1), reaching src/ui/a.ts.");
  assert.equal(untested!.title, "Hub with little test coverage: src/core.ts");
  assert.equal(untested!.evidence, "9 files import it and it imports 6; 30% of its lines are covered.");
  assert.equal(hot!.title, "Hotspot inside a hub: src/core.ts");
  assert.equal(hot!.evidence, "It changes often and has complex code (hotspot score 12.5), and 9 files import it.");
  assert.equal(hub!.title, "Hub: src/store.ts");
  assert.equal(hub!.evidence, "7 files import it and it imports 5.");
  assert.equal(orphan!.title, "Nothing imports src/old.ts");
  assert.equal(orphan!.evidence, "40 lines, not an entry point: unused, or loaded in a way the scan can't see.");
  assert.equal(ext!.title, "Most used package: pkg0");
  assert.equal(ext!.evidence, "10 files import it.");
  const long = insightsOf({ cycles: [{ cycle: { members: ["a", "b", "c", "d", "e", "f", "g"], edges: 7 } }], breaks: [], hubs: [], orphans: [], externals: [] });
  assert.equal(long[0]!.evidence, "a, b, c, d, e and 2 more import one another (7 links between them).", "a long cycle names its first five");
  assert.equal(insightsOf({ cycles: [{ cycle: { members: ["a", "b", "c"], edges: 3 } }], breaks: [], hubs: [], orphans: [], externals: [] })[0]!.evidence, "a, b and c import one another (3 links between them).");
  for (const x of out) assert.doesNotMatch(x.title + x.evidence, /[<>]/, "plain words, no markup");
});

// ---------------------------------------------------------------- ARCH-8: where to break a cycle, and why it matters

const only = (cycles: { cycle: { members: string[]; edges: number }; cut?: { from: string; to: string; imports: number; line: number | null } }[]) => insightsOf({ cycles, breaks: [], hubs: [], orphans: [], externals: [] });

// @req ARCH-8
test("a cycle's cut is its lightest edge: the fewest import statements, ties by from then to", () => {
  const rows = [imp("a", "b"), imp("a", "b"), imp("b", "c"), imp("b", "c"), imp("c", "a"), imp("c", "a"), imp("c", "a")];
  const g = fileGraph(rows);
  assert.deepEqual(cutOf(cyclesOf(g)[0]!, g, rows), { from: "a", to: "b", imports: 2, line: 1 }, "a>b and b>c both weigh 2: a first");
  const tie = fileGraph([imp("y", "x"), imp("x", "z"), imp("z", "y"), imp("x", "y")]);
  assert.deepEqual(cutOf(cyclesOf(tie)[0]!, tie, []), { from: "x", to: "y", imports: 1, line: null }, "same from: by to");
  const light = fileGraph([imp("p", "q"), imp("p", "q"), imp("q", "p")]);
  assert.deepEqual(cutOf(cyclesOf(light)[0]!, light, []).from, "q", "fewest imports first");
});

// @req ARCH-8
test("a cut's line is the first import of `to` in `from` from code_imports; folders (module level) have none", () => {
  const rows = [imp("src/a.ts", "src/b.ts", { line: 30 }), imp("src/a.ts", "src/b.ts", { line: 12 }), imp("src/a.ts", "src/b.ts", { line: 9, external: true }), imp("src/a.ts", "src/c.ts", { line: 2 }), imp("src/b.ts", "src/a.ts", { line: 4 }), imp("src/b.ts", "src/a.ts", { line: 5 }), imp("src/b.ts", "src/a.ts", { line: 6 })];
  const g = fileGraph(rows.filter((r) => !r.external));
  assert.deepEqual(cutOf(cyclesOf(g)[0]!, g, rows), { from: "src/a.ts", to: "src/b.ts", imports: 2, line: 12 }, "the lowest line importing that target, never an external one");
  const modules = collapse(g, (p) => (p === "src/a.ts" ? "src/x" : "src/y"));
  assert.deepEqual(cutOf(cyclesOf(modules)[0]!, modules, rows), { from: "src/x", to: "src/y", imports: 3, line: null });
});

// @req ARCH-8
test("a cycle's evidence says where to break it: once, twice or N times, with the line when there is one", () => {
  const cycle = { members: ["src/a.ts", "src/b.ts"], edges: 2 };
  const ev = (imports: number, line: number | null) => only([{ cycle, cut: { from: "src/b.ts", to: "src/a.ts", imports, line } }])[0]!.evidence;
  assert.equal(ev(1, 12), "a.ts and b.ts in src import one another (2 links between them). Break it at its lightest link: b.ts imports a.ts once (line 12).");
  assert.match(ev(2, 3), /b\.ts imports a\.ts twice \(line 3\)\.$/);
  assert.match(ev(5, null), /b\.ts imports a\.ts 5 times\.$/);
  assert.deepEqual(only([{ cycle, cut: { from: "src/b.ts", to: "src/a.ts", imports: 1, line: 12 } }])[0]!.cut, { from: "src/b.ts", to: "src/a.ts", imports: 1, line: 12 });
  assert.equal(only([{ cycle }])[0]!.cut, undefined, "no cut, no sentence");
});

// @req ARCH-8
test("a cycle names its members once, short: below the folder they share, which is named once", () => {
  const one = only([{ cycle: { members: ["plugins/wit/src/analyze/code/find.ts", "plugins/wit/src/analyze/code/languages.ts", "plugins/wit/src/analyze/code/measure.ts"], edges: 5 } }])[0]!;
  assert.equal(one.title, "find.ts, languages.ts and measure.ts import one another");
  assert.equal(one.evidence, "find.ts, languages.ts and measure.ts in plugins/wit/src/analyze/code import one another (5 links between them).");
  assert.deepEqual(one.members, [
    { path: "plugins/wit/src/analyze/code/find.ts", label: "find.ts" },
    { path: "plugins/wit/src/analyze/code/languages.ts", label: "languages.ts" },
    { path: "plugins/wit/src/analyze/code/measure.ts", label: "measure.ts" },
  ]);
  assert.equal(one.focus, "plugins/wit/src/analyze/code/find.ts");
  const mixed = only([{ cycle: { members: ["plugins/wit/src/analyze/code/find.ts", "plugins/wit/src/core/store.ts"], edges: 2 }, cut: { from: "plugins/wit/src/core/store.ts", to: "plugins/wit/src/analyze/code/find.ts", imports: 1, line: 7 } }])[0]!;
  assert.equal(mixed.title, "analyze/code/find.ts and core/store.ts import one another");
  assert.equal(mixed.evidence, "analyze/code/find.ts and core/store.ts in plugins/wit/src import one another (2 links between them). Break it at its lightest link: core/store.ts imports analyze/code/find.ts once (line 7).");
  const modules = only([{ cycle: { members: ["src/analyze", "src/core"], edges: 10 } }])[0]!;
  assert.equal(modules.title, "analyze and core import one another", "folders the same way");
  assert.deepEqual(modules.members!.map((m) => m.label), ["analyze", "core"]);
  const top = only([{ cycle: { members: ["src", "src/core"], edges: 2 } }])[0]!;
  assert.equal(top.evidence, "src and src/core import one another (2 links between them).", "nothing shared: full names, no folder");
  const four = only([{ cycle: { members: ["s/a.ts", "s/b.ts", "s/c.ts", "s/d.ts"], edges: 4 } }])[0]!;
  assert.equal(four.title, "a.ts, b.ts and 2 more import one another");
  assert.equal(four.evidence, "a.ts, b.ts, c.ts and d.ts in s import one another (4 links between them).");
  assert.equal(four.members!.length, 4);
});

// @req ARCH-8
test("a self-import keeps its own words, with the line when known", () => {
  const [self] = only([{ cycle: { members: ["src/x.ts"], edges: 1 }, cut: { from: "src/x.ts", to: "src/x.ts", imports: 1, line: 3 } }]);
  assert.deepEqual([self!.title, self!.evidence, self!.members], ["src/x.ts imports itself", "src/x.ts imports itself (line 3).", [{ path: "src/x.ts", label: "src/x.ts" }]]);
  assert.equal(only([{ cycle: { members: ["src/x"], edges: 1 }, cut: { from: "src/x", to: "src/x", imports: 1, line: null } }])[0]!.evidence, "src/x imports itself.");
});

// @req ARCH-8
test("more than three cycles: the first three as ranked, then one 'and N more' that points at the Import cycles section", () => {
  const cyc = (n: number, edges: number) => ({ cycle: { members: [`m${n}/a.ts`, `m${n}/b.ts`], edges } });
  const four = insightsOf({ cycles: [cyc(1, 2), cyc(2, 9), cyc(3, 5), cyc(4, 7)], breaks: [{ rule: "r", from: "z.ts", to: "y.ts", line: 1, spec: "./y" }], hubs: [], orphans: [{ path: "o.ts", nloc: 1 }], externals: [] });
  assert.deepEqual(four.map((i) => `${i.kind}:${i.severity}:${i.focus}`), ["cycle:bad:m2/a.ts", "cycle:bad:m4/a.ts", "cycle:bad:m3/a.ts", "more-cycles:info:m2/a.ts", "rule:bad:z.ts", "orphan:info:o.ts"]);
  const more = four[3]!;
  assert.deepEqual([more.title, more.anchor, more.metric, more.why], ["and 1 more import cycle", "cv-cyc-h", "arch.cycles", undefined]);
  assert.equal(insightsOf({ cycles: [1, 2, 3, 4, 5].map((n) => cyc(n, n)), breaks: [], hubs: [], orphans: [], externals: [] }).find((i) => i.kind === "more-cycles")!.title, "and 2 more import cycles");
  const three = only([cyc(1, 2), cyc(2, 9), cyc(3, 5)]);
  assert.deepEqual(three.map((i) => i.kind), ["cycle", "cycle", "cycle"], "three are all shown");
  assert.equal(insightsOf({ cycles: Array.from({ length: 60 }, (_, n) => cyc(n, 1)), breaks: [], hubs: [], orphans: Array.from({ length: 60 }, (_, n) => ({ path: `o${n}`, nloc: 1 })), externals: [] }).length, 50, "still at most the cap");
});

// @req ARCH-8
test("every insight says why it matters, one sentence per kind", () => {
  const out = insightsOf({
    cycles: [{ cycle: { members: ["a", "b"], edges: 2 } }],
    breaks: [{ rule: "r", from: "x", to: "y", line: 1, spec: "./y" }],
    hubs: [{ path: "h1", fanIn: 5, fanOut: 5, coverage: 0.1, hotspot: 3 }, { path: "h2", fanIn: 5, fanOut: 5, coverage: null, hotspot: null }],
    orphans: [{ path: "o", nloc: 1 }],
    externals: [{ name: "pkg", files: 3 }],
  });
  assert.deepEqual(Object.fromEntries(out.map((i) => [i.kind, i.why])), {
    cycle: "A change to any of them can break the others, and none can be tested or reused alone.",
    rule: "It crosses a boundary you set, so the layers stop being independent.",
    "untested-hub": "Many files depend on it, so an untested change here spreads.",
    "hotspot-in-hub": "It changes often, is complex and many files depend on it: the likeliest place for bugs.",
    hub: "Many files depend on it; changes here reach far.",
    orphan: "Unused code costs reading time; delete it if nothing loads it.",
    external: "The outside package most woven into the code; swapping it would touch these files.",
  });
});
