// `codebase` over the store (ARCH-5..ARCH-9): reads code_files, code_functions, code_imports,
// code_symbols, git churn, the newest coverage report and Claude's tool calls, and answers wit_codebase
// for the system, a module, a file and a function, with an empty level and a note for an unknown focus.
import assert from "node:assert/strict";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { DatabaseSync } from "node:sqlite";
import { test } from "node:test";
import { codebase, codebaseForMcp, type CodebaseOptions, type CodebaseScope } from "../src/analyze/architecture.ts";
import { entityLevel, MAP_KINDS, mapEntity, orderEntities } from "../src/analyze/code/map-entities.ts";
import { nowGraphFacts } from "../src/analyze/code/now-graph.ts";
import { entityGraphs } from "../src/analyze/history/graph.ts";
import type { MapEntity } from "../src/analyze/codebaseTypes.ts";
import { openStore, setMeta } from "../src/core/store.ts";

const DAY = 86_400_000;
const NOW = 1_800_000_000_000;
const FROM = NOW - 30 * DAY;

/** A store with scanned files, their imports and symbols, churn, coverage and Claude's reads and edits. */
class Seed {
  db: DatabaseSync = openStore(":memory:");
  root = mkdtempSync(join(tmpdir(), "wit-arch-"));
  n = 0;
  file(path: string, nloc = 10, cyc: number[] = [2], opts: { test?: boolean; skipped?: string } = {}) {
    const max = cyc.length ? Math.max(...cyc) : null;
    this.db
      .prepare("insert into code_files (path, blob, language, is_test, nloc, functions, max_cyclomatic, skipped, scanned_at) values (?, 'b', 'typescript', ?, ?, ?, ?, ?, ?)")
      .run(path, opts.test ? 1 : 0, nloc, cyc.length, max, opts.skipped ?? null, NOW - DAY);
    const names = ["route", "small", "third"];
    for (const [i, c] of cyc.entries())
      this.db.prepare("insert into code_functions (path, idx, name, start_line, end_line, nloc, params, cyclomatic, cognitive, nesting) values (?, ?, ?, ?, ?, 5, 2, ?, ?, 1)").run(path, i, names[i]!, 10 * i + 5, 10 * i + 9, c, c + 1);
    return this;
  }
  imp(path: string, target: string | null, line = 1, opts: { external?: boolean; spec?: string } = {}) {
    this.db.prepare("insert into code_imports (path, line, spec, kind, target, external) values (?, ?, ?, 'static', ?, ?)").run(path, line, opts.spec ?? `./${target}`, target, opts.external ? 1 : 0);
    return this;
  }
  symbol(path: string, line: number, name: string, kind: string, exported: boolean) {
    this.db.prepare("insert into code_symbols (path, line, name, kind, exported) values (?, ?, ?, ?, ?)").run(path, line, name, kind, exported ? 1 : 0);
    return this;
  }
  commit(at: number, files: Record<string, number>) {
    const sha = `c${++this.n}`;
    this.db.prepare("insert into commits (sha, at, authored_at) values (?, ?, ?)").run(sha, at, at);
    for (const [p, a] of Object.entries(files)) this.db.prepare("insert into commit_files (sha, path, added, deleted) values (?, ?, ?, 0)").run(sha, p, a);
    return this;
  }
  coverage(files: Record<string, [total: number, hit: number]>) {
    this.db.prepare("insert into test_reports (path, hash, at, kind) values ('lcov.info', 'abcdef0123456789', ?, 'lcov')").run(NOW - DAY);
    for (const [f, [t, h]] of Object.entries(files)) this.db.prepare("insert into coverage_files (report, file, lines_total, lines_hit, at) values ('lcov.info@abcdef012345', ?, ?, ?, ?)").run(f, t, h, NOW - DAY);
    return this;
  }
  tool(name: string, trigger: string, at = NOW - DAY) {
    this.db.prepare("insert into runs (id, kind, name, session, started_at, outcome, trigger) values (?, 'tool', ?, 's', ?, 'ok', ?)").run(`r${++this.n}`, name, at, trigger);
    return this;
  }
  scanned(pending = 0) {
    setMeta(this.db, "code.scan", JSON.stringify({ at: NOW - DAY, pending, listed: 1 }));
    return this;
  }
  run(scope: CodebaseScope = {}, opts: Partial<CodebaseOptions> = {}) {
    return codebase(this.db, this.root, scope, { from: FROM, now: NOW, ...opts });
  }
}

/**
 * src/core/hub.ts is a hub (imported by five source files, importing the five in src/util) and a
 * hotspot with little coverage; src/a and src/b import each other; src/c/c1.ts and c2.ts form a file
 * cycle inside one module; c2 breaks the rule "src/c/** must not import src/util/**".
 */
function repo() {
  const s = new Seed();
  s.file("src/index.ts").file("src/pkg.ts").file("src/old.ts", 40);
  s.file("src/core/hub.ts", 50, [14, 2]);
  for (const f of ["src/a/a1.ts", "src/a/a2.ts", "src/b/b1.ts", "src/b/b2.ts", "src/c/c1.ts", "src/c/c2.ts"]) s.file(f);
  for (let i = 1; i <= 5; i++) s.file(`src/util/u${i}.ts`, 5, [1]).imp("src/core/hub.ts", `src/util/u${i}.ts`, i);
  s.file("test/hub.test.ts", 30, [1], { test: true }).file("src/big.ts", 0, [], { skipped: "large" });
  for (const f of ["src/index.ts", "src/a/a1.ts", "src/b/b1.ts", "src/c/c1.ts", "src/c/c2.ts", "test/hub.test.ts"]) s.imp(f, "src/core/hub.ts", 1, { spec: "../core/hub" });
  s.imp("test/hub.test.ts", "src/core/hub.ts", 3, { spec: "../src/core/hub" });
  s.imp("src/a/a1.ts", "src/a/a2.ts", 2).imp("src/a/a1.ts", "src/b/b2.ts", 3).imp("src/b/b2.ts", "src/a/a2.ts", 1);
  s.imp("src/c/c1.ts", "src/c/c2.ts", 2).imp("src/c/c2.ts", "src/c/c1.ts", 2).imp("src/c/c2.ts", "src/util/u1.ts", 3, { spec: "../util/u1" });
  s.imp("src/a/a1.ts", "react", 4, { external: true, spec: "react" }).imp("src/b/b1.ts", "react", 2, { external: true, spec: "react" }).imp("test/hub.test.ts", "node:assert", 2, { external: true, spec: "node:assert" });
  s.imp("src/a/a1.ts", null, 9, { spec: "./gone" }).imp("src/a/a1.ts", "src/nowhere.ts", 8);
  s.symbol("src/core/hub.ts", 3, "Store", "class", true).symbol("src/core/hub.ts", 1, "Opt", "type", false).symbol("src/a/a1.ts", 1, "A", "interface", true);
  s.commit(NOW - 2 * DAY, { "src/core/hub.ts": 100, "src/a/a1.ts": 3, "test/hub.test.ts": 7, "src/gen.pb.go": 900 }).commit(NOW - 60 * DAY, { "src/core/hub.ts": 1000 });
  s.coverage({ "src/core/hub.ts": [100, 30], "src/util/u1.ts": [10, 10], "src/util/u2.ts": [10, 0] });
  writeFileSync(join(s.root, "package.json"), JSON.stringify({ main: "./src/pkg.ts" }));
  return s.scanned();
}

const RULES = { depth: null, rules: [{ from: "src/c/**", mustNot: "src/util/**" }] };

// @req ARCH-17
test("the whole codebase carries the metrics scorecard's values; a folder, a file and a function don't", () => {
  const s = repo();
  const m = s.run().metrics!;
  assert.deepEqual(m.size, { nloc: 195, files: 15, functions: 16 }, "source files only: the test and the skipped file left out");
  assert.equal(m.complexity, 1 / 16, "hub.ts's route (14) is the one over 10");
  assert.equal(m.coverageBranches, null, "the report measured no branches");
  assert.equal(m.coverageLines, 40 / 120);
  assert.equal(m.hotspots, s.run().key.hotspots);
  assert.equal(m.cycles, s.run().key.cycles);
  assert.equal(m.churnPerWeek, Math.round(((100 + 3) / (30 / 7)) * 10) / 10, "source lines changed in the range, a week");
  // Links among source files (the test's import of hub.ts left out): hub 10, c2 4, a1 and c1 3, a2, b2 and u1 2,
  // index, b1 and u2–u5 1, pkg and old 0. The middle of the 15 is 1, of the 14 others.
  assert.deepEqual(m.coupling, { median: 1, share: 1 / 14 });
  // hub.ts 30% covered with a complexity 14 route: 14² × 0.7³ + 14 = 81.2; u2 uncovered (1 + 1); u1 covered (1).
  assert.deepEqual(m.changeRisk.worst.map((w) => [w.path, w.score]), [["src/core/hub.ts", 81.2], ["src/util/u2.ts", 2], ["src/util/u1.ts", 1]]);
  assert.equal(m.changeRisk.risky, 1);
  assert.equal(s.run({ focus: "src/a" }).metrics, undefined);
  assert.equal(s.run({ focus: "src/a/a1.ts" }).metrics, undefined);
});

// @req ARCH-9 ARCH-13
test("an empty store answers an empty system with the scan's state and notes, never an error", () => {
  const a = new Seed().run();
  assert.deepEqual({ ...a, notes: [] }, {
    level: "system", focus: "", depth: 1, scanned: { files: 0, skipped: 0, at: null, pending: 0 }, approximate: true, notes: [],
    key: { modules: 0, cycles: 0, ruleBreaks: 0, hotspots: 0, hubs: 0, orphans: 0, designBreaks: 0 }, modules: [], edges: [], cycles: [], ruleBreaks: [], insights: [], external: [],
    metrics: {
      complexity: null, cognitive: null, nesting: null, maintainability: null, duplication: { share: null, lines: 0, copies: [] },
      size: { nloc: 0, files: 0, functions: 0 }, coverageLines: null, coverageBranches: null, churnPerWeek: 0, instability: null, hotspots: 0, cycles: 0,
      coupling: { median: null, share: null }, changeRisk: { share: null, risky: 0, measured: 0, worst: [] },
      cohesion: { share: null, classes: 0, worst: [] }, testedness: null,
    },
    entities: [],
    graphs: { roles: { nodes: [], edges: [], bands: [] } },
  });
  assert.match(a.notes[0]!, /dynamic loading, reflection and dependency injection aren't seen/);
  assert.ok(a.notes.some((n) => /not been scanned/.test(n)));
  const pending = new Seed().scanned(7).run();
  assert.deepEqual(pending.scanned, { files: 0, skipped: 0, at: NOW - DAY, pending: 7 });
  assert.ok(pending.notes.some((n) => /7 files are still to scan/.test(n)));
});

// @req ARCH-5 ARCH-6 ARCH-9
test("the system: modules at the chosen depth with their figures, edges weighted by imports, module cycles and instability", () => {
  const a = repo().run({}, { architecture: RULES, generated: (p) => p.endsWith(".pb.go") });
  assert.equal(a.level, "system");
  assert.equal(a.depth, 2, "src and test at depth 1; seven modules at depth 2");
  assert.deepEqual(a.scanned, { files: 16, skipped: 1, at: NOW - DAY, pending: 0 });
  assert.deepEqual(a.modules.map((m) => m.path), ["src", "src/core", "test", "src/util", "src/a", "src/b", "src/c"], "largest first, ties by path");
  const core = a.modules.find((m) => m.path === "src/core")!;
  assert.deepEqual(core, {
    path: "src/core", name: "core", files: 1, nloc: 50, functions: 2, symbols: 2, maxCyclomatic: 14, churn: 100, coverage: 0.3, hotspots: 1,
    fanIn: 5, fanOut: 1, instability: 1 / 6, children: [],
  });
  const src = a.modules.find((m) => m.path === "src")!;
  assert.deepEqual([src.files, src.nloc, src.fanIn, src.fanOut, src.instability], [3, 60, 0, 1, 1], "the skipped file is left out");
  const util = a.modules.find((m) => m.path === "src/util")!;
  assert.deepEqual([util.coverage, util.instability, util.churn], [0.5, 0, 0]);
  assert.equal(a.modules.find((m) => m.path === "test")!.churn, 7, "tests count in the totals");
  assert.equal(a.modules.find((m) => m.path === "src/a")!.churn, 3);
  assert.deepEqual(a.edges.slice(0, 2), [{ from: "src/core", to: "src/util", weight: 5, cyclic: false }, { from: "src/c", to: "src/core", weight: 2, cyclic: false }]);
  assert.deepEqual(a.edges.filter((e) => e.cyclic).map((e) => `${e.from}>${e.to}`), ["src/a>src/b", "src/b>src/a"]);
  assert.equal(a.edges.length, 9, "imports inside a module, to unknown files and unresolved ones are not edges");
  assert.deepEqual(a.cycles, [{ members: ["src/a", "src/b"], edges: 2 }]);
  assert.deepEqual(a.key, { modules: 7, cycles: 1, ruleBreaks: 1, hotspots: 1, hubs: 1, orphans: 3, designBreaks: 0 });
  assert.deepEqual(a.ruleBreaks, [{ rule: "src/c/** must not import src/util/**", from: "src/c/c2.ts", to: "src/util/u1.ts", line: 3, spec: "../util/u1" }]);
  assert.deepEqual(a.external, [{ name: "react", files: 2 }, { name: "node:assert", files: 1 }]);
});

// @req ARCH-6
test("a file that runs itself (a main symbol) is an entry point, never an orphan, and the marker is not counted as a symbol", () => {
  const plain = repo().run({}, { architecture: RULES });
  const s = repo();
  s.symbol("src/old.ts", 9, "main", "main", false);
  const a = s.run({}, { architecture: RULES });
  assert.ok(plain.insights.some((i) => i.focus === "src/old.ts" && i.kind === "orphan"));
  assert.ok(!a.insights.some((i) => i.focus === "src/old.ts"), "src/old.ts runs itself");
  assert.deepEqual(a.modules.map((m) => [m.path, m.symbols]), plain.modules.map((m) => [m.path, m.symbols]));
});

// @req ARCH-6 ARCH-8 ARCH-9
test("the system's insights: module and file cycles and rule breaks, the untested hotspot hub, orphans (not entry points or tests) and packages", () => {
  const a = repo().run({}, { architecture: RULES });
  assert.deepEqual(a.insights.map((i) => `${i.kind}:${i.focus}`), [
    "cycle:src/a", "cycle:src/c/c1.ts", "rule:src/c/c2.ts",
    "hotspot-in-hub:src/core/hub.ts", "untested-hub:src/core/hub.ts",
    "orphan:src/old.ts", "orphan:src/a/a1.ts", "orphan:src/b/b1.ts", "external:react", "external:node:assert",
  ], "index.ts is an entry, pkg.ts is package.json's main, the test file is never an orphan");
  assert.equal(a.insights[0]!.title, "a and b import one another");
  assert.deepEqual(a.insights[0]!.cut, { from: "src/a", to: "src/b", imports: 1, line: null }, "between modules: no line");
  assert.equal(a.insights[1]!.title, "c1.ts and c2.ts import one another");
  assert.equal(a.insights[1]!.evidence, "c1.ts and c2.ts in src/c import one another (2 links between them). Break it at its lightest link: c1.ts imports c2.ts once (line 2).");
  for (const i of a.insights) assert.ok(i.metric.startsWith("arch.") || i.metric === "code.hotspots", i.metric);
});

// @req ARCH-6 DEF-3
test("the key counts every hub and orphan in scope, a hub that is a hotspot too, however the insights rank or tag them", () => {
  const a = repo().run({}, { architecture: RULES });
  // hub.ts is the one hub (fan-in 5, fan-out 5), and a hotspot, so its insight is tagged code.hotspots; three orphans.
  assert.ok(a.insights.some((i) => i.focus === "src/core/hub.ts" && i.metric === "code.hotspots"));
  assert.deepEqual([a.key.hubs, a.key.orphans], [1, 3]);
  const c = repo().run({ focus: "src/c" });
  assert.deepEqual([c.key.hubs, c.key.orphans], [0, 0], "only what is inside the focus");
  const old = repo().run({ focus: "src/old.ts" });
  assert.deepEqual([old.key.hubs, old.key.orphans], [0, 1]);
});

// @req ARCH-5
test("the depth: wit.json's architecture.depth, or the depth asked for, over the chosen one", () => {
  const s = repo();
  assert.equal(s.run({}, { architecture: { depth: 1, rules: [] } }).modules.length, 2);
  assert.deepEqual(s.run({ depth: 1 }, { architecture: { depth: 2, rules: [] } }).modules.map((m) => m.path), ["src", "test"]);
  assert.equal(s.run({}).key.ruleBreaks, 0, "no rules, no breaks");
});

// @req ARCH-5 ARCH-9
test("the lens orders the modules", () => {
  const s = repo();
  assert.equal(s.run({ lens: "complexity" }).modules[0]!.path, "src/core");
  assert.equal(s.run({ lens: "churn" }).modules[0]!.path, "src/core");
  assert.equal(s.run({ lens: "coverage" }).modules[0]!.path, "src/core", "the least covered first");
});

// @req ARCH-8
test("a hub that is no hotspot in the range, and well enough covered, is information", () => {
  const a = repo().run({ focus: "src/core/hub.ts" }, { from: NOW - DAY });
  assert.deepEqual(a.insights.map((i) => `${i.kind}:${i.severity}`), ["untested-hub:warn"]);
  const s = repo();
  s.db.prepare("update coverage_files set lines_hit = 90 where file = 'src/core/hub.ts'").run();
  assert.deepEqual(s.run({ focus: "src/core/hub.ts" }, { from: NOW - DAY }).insights.map((i) => `${i.kind}:${i.severity}`), ["hub:info"]);
});

// @req ARCH-8 ARCH-9
test("a module: its folders and files as parts, the edges and cycles between them, and what is inside it", () => {
  const s = repo();
  const c = s.run({ focus: "src/c" }, { architecture: RULES });
  assert.equal(c.level, "module", "a folder is a module");
  assert.deepEqual(c.modules.map((m) => [m.path, m.name, m.files]), [["src/c/c1.ts", "c1.ts", 1], ["src/c/c2.ts", "c2.ts", 1]]);
  assert.deepEqual(c.edges.map((e) => `${e.from}>${e.to}:${e.cyclic}`), ["src/c/c1.ts>src/c/c2.ts:true", "src/c/c2.ts>src/c/c1.ts:true"]);
  assert.deepEqual(c.cycles, [{ members: ["src/c/c1.ts", "src/c/c2.ts"], edges: 2 }]);
  assert.deepEqual(c.insights.map((i) => `${i.kind}:${i.focus}`), ["cycle:src/c/c1.ts", "rule:src/c/c2.ts"], "the file cycle once, not again as a cycle between parts");
  assert.equal(c.insights[0]!.title, "c1.ts and c2.ts import one another");
  assert.deepEqual(c.insights[0]!.cut, { from: "src/c/c1.ts", to: "src/c/c2.ts", imports: 1, line: 2 });
  assert.deepEqual([c.key.ruleBreaks, c.key.hotspots, c.external.length], [1, 0, 0]);
  const top = s.run({ focus: "src" });
  assert.deepEqual(top.modules.map((m) => m.path).sort(), ["src/a", "src/b", "src/c", "src/core", "src/index.ts", "src/old.ts", "src/pkg.ts", "src/util"]);
  assert.deepEqual(top.cycles, [{ members: ["src/a", "src/b"], edges: 2 }]);
  assert.ok(top.insights.some((i) => i.kind === "untested-hub"));
  assert.ok(!top.external.some((e) => e.name === "node:assert"), "only what is inside the module");
  const all = s.run({ level: "module" });
  assert.deepEqual(all.modules.map((m) => m.path).sort(), ["src", "test"], "the root's own parts");
});

// @req ARCH-8 ARCH-9
test("a file: imports and importers with lines, symbols, functions, churn, coverage, the hotspot flag and Claude's reads and edits", () => {
  const s = repo();
  s.tool("Read", join(s.root, "src/core/hub.ts")).tool("Read", join(s.root, "src/core/hub.ts")).tool("Edit", join(s.root, "src/core/hub.ts"));
  s.tool("Write", "/elsewhere/.claude/worktrees/w/src/core/hub.ts").tool("Read", join(s.root, "src/core/hub.ts"), NOW - 90 * DAY);
  s.tool("Read", join(s.root, "src/core/hub.tsx")).tool("Bash", `cat ${join(s.root, "src/core/hub.ts")}`).tool("Read", join(s.root, "x/src/core/hub.ts.bak"));
  const f = s.run({ focus: "src/core/hub.ts" }, { architecture: RULES });
  assert.equal(f.level, "file");
  assert.deepEqual([f.modules, f.edges, f.cycles, f.key], [[], [], [], { modules: 0, cycles: 0, ruleBreaks: 0, hotspots: 1, hubs: 1, orphans: 0, designBreaks: 0 }]);
  assert.deepEqual(f.insights.map((i) => i.kind), ["hotspot-in-hub", "untested-hub"]);
  const d = f.file!;
  assert.deepEqual([d.path, d.language, d.nloc, d.churn, d.coverage, d.hotspot], ["src/core/hub.ts", "typescript", 50, 100, 0.3, true]);
  assert.deepEqual(d.imports.map((i) => [i.target, i.line, i.external]), [1, 2, 3, 4, 5].map((i) => [`src/util/u${i}.ts`, i, false]));
  assert.deepEqual(d.importers, [
    { path: "src/a/a1.ts", line: 1 }, { path: "src/b/b1.ts", line: 1 }, { path: "src/c/c1.ts", line: 1 }, { path: "src/c/c2.ts", line: 1 },
    { path: "src/index.ts", line: 1 }, { path: "test/hub.test.ts", line: 1 }, { path: "test/hub.test.ts", line: 3 },
  ]);
  assert.deepEqual(d.symbols, [{ name: "Opt", kind: "type", line: 1, exported: false }, { name: "Store", kind: "class", line: 3, exported: true }]);
  // Each function carries its flags by the server's limit (over cyclomatic CYCLOMATIC_LIMIT), so the Map's symbol level needs no limit of its own.
  assert.deepEqual(d.functions, [{ name: "route", owner: null, startLine: 5, cyclomatic: 14, cognitive: 15, nloc: 5, flags: [{ family: "complexity", observed: true }], role: null }, { name: "small", owner: null, startLine: 15, cyclomatic: 2, cognitive: 3, nloc: 5, flags: [], role: null }]);
  assert.deepEqual(d.claude, { reads: 2, edits: 2 }, "in the range, this file in any checkout; never a longer name, Bash or an older read");
  const a1 = s.run({ focus: "src/a/a1.ts" }).file!;
  assert.deepEqual(a1.imports.map((i) => [i.target, i.external]), [["src/core/hub.ts", false], ["src/a/a2.ts", false], ["src/b/b2.ts", false], ["react", true], ["src/nowhere.ts", false]], "as written, unresolved ones left out");
  assert.deepEqual([a1.coverage, a1.hotspot, a1.importers, a1.claude], [null, false, [], { reads: 0, edits: 0 }]);
  const c1 = s.run({ level: "file", focus: "src/c/c1.ts" });
  assert.deepEqual(c1.cycles, [{ members: ["src/c/c1.ts", "src/c/c2.ts"], edges: 2 }], "the file's own cycles");
  assert.deepEqual(c1.insights.find((i) => i.kind === "cycle")!.cut, { from: "src/c/c1.ts", to: "src/c/c2.ts", imports: 1, line: 2 }, "a file's cycle has its cut too");
  assert.equal(c1.file!.churn, 0);
});

// @req ARCH-9
test("a function: its figures, by path#name", () => {
  const fn = repo().run({ focus: "src/core/hub.ts#small" });
  assert.equal(fn.level, "function");
  assert.deepEqual(fn.fn, { path: "src/core/hub.ts", name: "small", owner: null, startLine: 15, endLine: 19, nloc: 5, params: 2, cyclomatic: 2, cognitive: 3, nesting: 1 });
  assert.deepEqual([fn.modules, fn.insights, fn.key.modules], [[], [], 0]);
});

/** src/two.ts: Reader.read (line 2), Writer.read (line 6) and a free function free (line 9); samples/C#/Main.cs: Program.Main. */
function owned() {
  const s = repo();
  const fn = (path: string, idx: number, name: string, line: number, owner: string | null) => {
    s.db.prepare("insert into code_functions (path, idx, name, start_line, end_line, nloc, params, cyclomatic, cognitive, nesting) values (?, ?, ?, ?, ?, 1, 0, ?, 1, 0)").run(path, idx, name, line, line + 1, idx + 1);
    if (owner) s.db.prepare("insert into code_function_owners (path, idx, owner) values (?, ?, ?)").run(path, idx, owner);
  };
  s.file("src/two.ts", 10, []).file("samples/C#/Main.cs", 5, []);
  fn("src/two.ts", 0, "read", 2, "Reader");
  fn("src/two.ts", 1, "read", 6, "Writer");
  fn("src/two.ts", 2, "free", 9, null);
  fn("samples/C#/Main.cs", 0, "Main", 3, "Program");
  return s;
}

// @req ARCH-9 ARCH-23
test("a method by path#Owner.name: two classes' same-named methods are told apart, and path#name keeps finding the first", () => {
  const s = owned();
  const line = (focus: string) => s.run({ focus }).fn?.startLine ?? null;
  assert.deepEqual(["src/two.ts#Reader.read", "src/two.ts#Writer.read", "src/two.ts#read", "src/two.ts#free"].map(line), [2, 6, 2, 9]);
  assert.equal(s.run({ focus: "src/two.ts#Writer.read" }).level, "function");
  assert.deepEqual([s.run({ focus: "src/two.ts#Writer.read" }).fn!.owner, s.run({ focus: "src/two.ts#read" }).fn!.owner, s.run({ focus: "src/two.ts#free" }).fn!.owner], ["Writer", "Reader", null]);
  assert.deepEqual(s.run({ focus: "src/two.ts" }).file!.functions.map((f) => [f.name, f.owner]), [["Reader.read", "Reader"], ["Writer.read", "Writer"], ["free", null]], "the file lists methods as Owner.name");
  // The symbol level (ARCH-23) draws the method's file: a function's answer carries its file too.
  assert.deepEqual(s.run({ focus: "src/two.ts#Writer.read" }).file!.functions.map((f) => f.name), ["Reader.read", "Writer.read", "free"], "the function's file, as the file level has it");
  for (const focus of ["src/two.ts#Other.read", "src/two.ts#Reader.free", "src/two.ts#", "src/two.ts#Reader."]) {
    const a = s.run({ focus });
    assert.deepEqual([a.level, a.fn], ["function", undefined], focus);
    assert.ok(a.notes.some((n) => n.includes(`Nothing called ${focus} in the scan`)), focus);
  }
});

// @req ARCH-9
test("whether a focus is a file or a folder comes from the scanned files, not its name: a # in a folder's name is no function", () => {
  const s = owned();
  assert.deepEqual(["samples/C#/Main.cs", "samples/C#", "samples", "src/two.ts"].map((focus) => s.run({ focus }).level), ["file", "module", "module", "file"]);
  assert.equal(s.run({ focus: "samples/C#/Main.cs" }).file!.path, "samples/C#/Main.cs");
  assert.equal(s.run({ focus: "samples/C#/Main.cs#Program.Main" }).fn?.startLine, 3);
});

// @req ARCH-9
test("an unknown focus answers an empty level and a note, never an error; the system level ignores a focus", () => {
  const s = repo();
  for (const [scope, level] of [[{ focus: "src/nope" }, "module"], [{ focus: "src/core/hub.ts#nope" }, "function"], [{ level: "file", focus: "src/c" }, "file"], [{ level: "module", focus: "src/core/hub.ts" }, "module"], [{ level: "function", focus: "src/core/hub.ts" }, "function"], [{ focus: "../x" }, "module"], [{ level: "function", focus: "../x" }, "function"]] as const) {
    const a = s.run(scope);
    assert.equal(a.level, level);
    assert.equal(a.focus, scope.focus);
    assert.deepEqual([a.modules, a.edges, a.insights, a.external, a.file, a.fn], [[], [], [], [], undefined, undefined]);
    assert.ok(a.notes.some((n) => n.includes(`Nothing called ${scope.focus} in the scan`)), JSON.stringify(scope));
  }
  const sys = s.run({ level: "system", focus: "src/c" });
  assert.deepEqual([sys.level, sys.focus, sys.modules.length], ["system", "", 7]);
});

// @req ARCH-6
test("package.json that can't be read leaves only the named entry points", () => {
  const s = repo();
  writeFileSync(join(s.root, "package.json"), "{ not json");
  assert.ok(s.run().insights.some((i) => i.kind === "orphan" && i.focus === "src/pkg.ts"));
});

/** HEAD's tree as the ls-tree read gives it (collect/headtree.ts: in path order), for the Map. */
const tree = (files: Record<string, number>, other = 3) => () => ({ files: Object.entries(files).sort(([a], [b]) => (a < b ? -1 : 1)).map(([path, bytes]) => ({ path, bytes })), other, capped: 0 });
/** repo() with a large file that grew in the range, an AI product's commit and HEAD's tree: every scanned file, an SQL schema the scan doesn't read and a Dockerfile. */
function mapped() {
  const s = repo();
  s.file("src/core/large.ts", 450, [3]).commit(NOW - DAY, { "src/core/large.ts": 20 });
  s.db.prepare("insert into commits (sha, at, authored_at, ai, products) values ('ai1', ?, ?, 1, 'codex,claude-code')").run(NOW - DAY / 2, NOW - DAY / 2);
  s.db.prepare("insert into commit_files (sha, path, added, deleted) values ('ai1', 'src/a/a1.ts', 4, 0), ('ai1', 'src/core/hub.ts', 2, 0)").run();
  const files = Object.fromEntries((s.db.prepare("select path from code_files where skipped is null").all() as { path: string }[]).map((r, i) => [r.path, 100 + i]));
  return { s, tree: tree({ ...files, "src/big.ts": 5000, "db/schema.sql": 64, Dockerfile: 40 }) };
}

// @req ARCH-11 ARCH-22
test("the Map's files at the system: HEAD's tree in path order, each in its module with its bytes, figures, who wrote it last and its flags by family, observed or likely", () => {
  const { s, tree: t } = mapped();
  const a = s.run({}, { architecture: RULES, tree: t });
  const m = a.map!;
  assert.deepEqual([m.other, m.capped], [3, 0]);
  assert.deepEqual(m.files.map((f) => f.path), t()!.files.map((f) => f.path), "the tree's path order");
  const by = Object.fromEntries(m.files.map((f) => [f.path, f]));
  assert.equal(Object.keys(by).length, 20);
  assert.deepEqual([by["src/index.ts"]!.group, by["src/c/c1.ts"]!.group, by["test/hub.test.ts"]!.group, by["db/schema.sql"]!.group, by.Dockerfile!.group], ["src", "src/c", "test", "db", ""], "the system's modules, or the top folder");
  assert.deepEqual(by["src/core/hub.ts"], {
    path: "src/core/hub.ts", group: "src/core", bytes: by["src/core/hub.ts"]!.bytes, scanned: true, nloc: 50, complexity: 14, churn: 102, coverage: 0.3, who: "codex",
    flags: [{ family: "complexity", observed: true }, { family: "hotspot", observed: true }],
  }, "a hotspot whose route is over 10 and risky to change");
  assert.deepEqual([by["src/c/c1.ts"]!.flags, by["src/c/c2.ts"]!.flags], [[{ family: "cycles", observed: true }], [{ family: "coupling", observed: true }, { family: "cycles", observed: true }]], "a file cycle; c2 breaks the rule");
  assert.deepEqual(by["src/core/large.ts"]!.flags, [{ family: "solid", observed: false }], "400 lines and more, grown in the range: likely");
  assert.deepEqual([by["src/a/a1.ts"]!.who, by["src/index.ts"]!.who], ["codex", null], "the newest commit's first product; none with no AI mark");
  assert.deepEqual(by["db/schema.sql"], { path: "db/schema.sql", group: "db", bytes: 64, scanned: false, nloc: null, complexity: null, churn: 0, coverage: null, who: null, flags: [] }, "not scanned: no figures, no flags");
  assert.deepEqual([by["src/big.ts"]!.scanned, by["test/hub.test.ts"]!.flags], [false, []], "a file the scan skipped is not measured; a test file is never single-responsibility flagged");
  assert.equal(by["src/util/u2.ts"]!.coverage, 0);
  const plain = repo().run({}, { tree: tree({ "src/c/c2.ts": 10 }) }).map!;
  assert.deepEqual(plain.files[0]!.flags, [{ family: "cycles", observed: true }], "no rules: no coupling flag");
});

// @req ARCH-11
test("the Map's files at a module are the files under it, in its parts; a file or function has none; no HEAD (no commit, no git) answers null; no tree asked, no map", () => {
  const { s, tree: t } = mapped();
  const c = s.run({ focus: "src/c" }, { tree: t }).map!;
  assert.deepEqual(c.files.map((f) => [f.path, f.group]), [["src/c/c1.ts", "src/c"], ["src/c/c2.ts", "src/c"]]);
  const top = s.run({ focus: "src" }, { tree: t }).map!;
  assert.deepEqual([top.files.find((f) => f.path === "src/index.ts")!.group, top.files.find((f) => f.path === "src/core/hub.ts")!.group], ["src", "src/core"], "a file right in the folder is in the folder's own group");
  assert.equal(s.run({ focus: "src/c/c1.ts" }, { tree: t }).map, undefined);
  assert.equal(s.run({ focus: "src/core/hub.ts#route" }, { tree: t }).map, undefined);
  const nested = new Seed().file("src/a/x.ts").file("src/b/y.ts").scanned();
  assert.deepEqual(nested.run({}, { tree: tree({ "src/a/x.ts": 1, "db/s.sql": 2, Dockerfile: 3 }) }).map!.files.map((f) => [f.path, f.group]), [["Dockerfile", ""], ["db/s.sql", "db"], ["src/a/x.ts", "src/a"]], "outside the source root: the top folder, or none");
  assert.equal(s.run({}, { tree: () => null }).map, null);
  assert.equal(s.run().map, undefined);
});

// @req ARCH-22
test("each family's rule at its edges: single responsibility needs a source file of 400 lines or more that grew (added lines) in the range; complexity is over cyclomatic 10 or a CRAP score of 30 or more; who wrote it skips merge commits", () => {
  const s = new Seed();
  s.file("src/edge.ts", 400).file("src/stale.ts", 450).file("src/cut.ts", 450).file("test/big.test.ts", 450, [1], { test: true });
  s.file("src/risky.ts", 10, [6]).file("src/ten.ts", 10, [10]);
  s.commit(NOW - 2 * DAY, { "src/edge.ts": 5, "test/big.test.ts": 9, "src/cut.ts": 0 }).commit(NOW - 60 * DAY, { "src/stale.ts": 50 });
  s.db.prepare("update commit_files set deleted = 30 where path = 'src/cut.ts'").run();
  s.db.prepare("update commits set ai = 1, products = 'codex' where sha = 'c1'").run();
  s.db.prepare("insert into commits (sha, at, authored_at, ai, is_merge, products) values ('m1', ?, ?, 1, 1, 'gemini-cli')").run(NOW - DAY, NOW - DAY);
  s.db.prepare("insert into commit_files (sha, path, added, deleted) values ('m1', 'src/edge.ts', 5, 0)").run();
  s.coverage({ "src/risky.ts": [10, 0], "src/ten.ts": [10, 10] });
  const files = ["src/cut.ts", "src/edge.ts", "src/risky.ts", "src/stale.ts", "src/ten.ts", "test/big.test.ts"];
  const by = Object.fromEntries(s.scanned().run({}, { tree: tree(Object.fromEntries(files.map((f) => [f, 10]))) }).map!.files.map((f) => [f.path, f]));
  assert.deepEqual(by["src/edge.ts"]!.flags, [{ family: "solid", observed: false }], "exactly 400 lines, grown: likely");
  assert.deepEqual([by["src/stale.ts"]!.flags, by["src/cut.ts"]!.flags, by["test/big.test.ts"]!.flags], [[], [], []], "not grown in the range, only lines deleted, or a test: no flag");
  assert.deepEqual(by["src/risky.ts"]!.flags, [{ family: "complexity", observed: true }], "cyclomatic 6 and uncovered: CRAP 42");
  assert.deepEqual(by["src/ten.ts"]!.flags, [], "cyclomatic exactly 10 and covered: CRAP 10");
  assert.equal(by["src/edge.ts"]!.who, "codex", "the newer merge commit is not who wrote it");
});

// @req ARCH-31 ARCH-22
test("Now's mutes on the Map (read once, when the Map is drawn): a family the mutes say is muted on a file carries muted, unless the file has a function flagged by change risk alone, which no mute names", () => {
  const s = new Seed();
  s.file("src/over.ts", 10, [14]).file("src/both.ts", 10, [14, 6]).file("src/c1.ts").file("src/c2.ts");
  s.imp("src/c1.ts", "src/c2.ts").imp("src/c2.ts", "src/c1.ts");
  s.coverage({ "src/both.ts": [10, 0], "src/over.ts": [10, 0] }).scanned();
  let reads = 0;
  const mutes = () => (reads++, (path: string, family: string) => family !== "cycles" || path === "src/c1.ts");
  const by = Object.fromEntries(s.run({}, { tree: tree({ "src/both.ts": 1, "src/c1.ts": 1, "src/c2.ts": 1, "src/over.ts": 1 }), mutes }).map!.files.map((f) => [f.path, f.flags]));
  assert.deepEqual(by["src/over.ts"], [{ family: "complexity", observed: true, muted: true }]);
  assert.deepEqual(by["src/both.ts"], [{ family: "complexity", observed: true }], "its cyclomatic 6 function is flagged by CRAP 42 alone: still painted");
  assert.deepEqual([by["src/c1.ts"], by["src/c2.ts"]], [[{ family: "cycles", observed: true, muted: true }], [{ family: "cycles", observed: true }]]);
  assert.equal(reads, 1, "read once for the Map");
  s.run({ focus: "src/over.ts" }, { tree: tree({ "src/over.ts": 1 }), mutes });
  assert.equal(reads, 1, "a file's level draws no Map: no read");
});

// @req ARCH-23
test("a function is flagged by the rule its file is flagged by: over cyclomatic 10, or a CRAP score of 30 or more by its file's coverage", () => {
  const s = new Seed();
  s.file("src/risky.ts", 10, [6, 2]).file("src/ten.ts", 10, [10]).file("src/unmeasured.ts", 10, [6]);
  s.coverage({ "src/risky.ts": [10, 0], "src/ten.ts": [10, 10] }).scanned();
  const flags = (path: string) => s.run({ focus: path }).file!.functions.map((f) => f.flags);
  const complexity = [{ family: "complexity", observed: true }];
  assert.deepEqual(flags("src/risky.ts"), [complexity, []], "cyclomatic 6 and uncovered: CRAP 42, as the Map flags the file; cyclomatic 2 uncovered: CRAP 6");
  assert.deepEqual(flags("src/ten.ts"), [[]], "cyclomatic exactly 10 and covered: CRAP 10");
  assert.deepEqual(flags("src/unmeasured.ts"), [[]], "no coverage report measures it: no change risk");
});

/** Now's entities (ARCH-36, ARCH-37) in code_entities: two endpoints, a third with the first's method and path (OpenAPI's), a table and its columns, two types (one with a role). */
function withEntities() {
  const s = owned();
  const put = (kind: string, eid: string, path: string | null, attrs: Record<string, unknown>) => s.db.prepare("insert into code_entities (kind, eid, path, attrs_json) values (?, ?, ?, ?)").run(kind, eid, path, JSON.stringify(attrs));
  put("endpoint", "e2", "src/app.ts", { method: "POST", route: "/orders", handler: "create", file: "src/app.ts", source: "code" });
  put("endpoint", "e1", "src/app.ts", { method: "GET", route: "/users", handler: "list", file: "src/app.ts", source: "code" });
  put("endpoint", "e3", "openapi.yaml", { method: "GET", route: "/users", handler: null, file: "openapi.yaml", source: "openapi" });
  put("table", "t1", null, { key: "sql:db.users", name: "users", fks: [], indexes: [] });
  put("column", "c1", null, { key: "sql:db.users.id", name: "id", type: "integer" });
  put("column", "c2", null, { key: "sql:db.users.email", name: "email", type: "text" });
  put("type", "src/two.ts#Reader", "src/two.ts", { name: "Reader", kind: "class", line: 1, role: "repository", confidence: "likely", bases: [], members: ["read"], stubbed: [] });
  put("type", "src/two.ts#Writer", "src/two.ts", { name: "Writer", kind: "class", line: 5, role: null, confidence: null, bases: [], members: ["read"], stubbed: [] });
  put("type", "samples/C#/Main.cs#Program", "samples/C#/Main.cs", { name: "Program", kind: "class", line: 1, role: "application-service", confidence: "set", bases: [], members: ["Main"], stubbed: [] });
  return s;
}
const ENTITIES = [
  { key: "api:GET /users", root: "api", kind: "endpoint", label: "GET /users", parent: "api:" },
  { key: "api:POST /orders", root: "api", kind: "endpoint", label: "POST /orders", parent: "api:" },
  { key: "db:sql:db.users", root: "db", kind: "table", label: "users", parent: "db:" },
  { key: "db:sql:db.users.id", root: "db", kind: "column", label: "id", parent: "db:sql:db.users" },
  { key: "db:sql:db.users.email", root: "db", kind: "column", label: "email", parent: "db:sql:db.users" },
];

// @req ARCH-36
test("Now's entities come from code_entities: the system answer lists each endpoint once by method and path, then each table and its columns in their order, as focus keys with their root, kind, label and parent; MCP's answer counts them", () => {
  const s = withEntities();
  const a = s.run();
  assert.deepEqual(a.entities, ENTITIES);
  assert.deepEqual(codebaseForMcp(a).entities, { endpoint: 2, table: 1, column: 2 }, "over MCP, a count per kind");
  assert.equal(s.run({ focus: "src" }).entities, undefined, "a folder's answer has none");
  assert.deepEqual(repo().run().entities, [], "none stored, none listed");
});

// @req ARCH-36
test("an entity focus: api: and db: are roots (module), a table key a file, an endpoint or a column a function, by the answer's set and never the key's look; each carries the entities; an unknown one is an empty level with a note", () => {
  const s = withEntities();
  for (const [focus, level] of [["api:", "module"], ["db:", "module"], ["db:sql:db.users", "file"], ["db:sql:db.users.email", "function"], ["api:GET /users", "function"]] as const) {
    const a = s.run({ focus });
    assert.deepEqual([a.level, a.focus], [level, focus], focus);
    assert.deepEqual(a.entities, ENTITIES, focus);
    assert.ok(!a.notes.some((n) => n.startsWith("Nothing called")), focus);
  }
  const none = s.run({ focus: "db:sql:db.nope" });
  assert.deepEqual([none.level, none.entities], ["function", ENTITIES]);
  assert.ok(none.notes.some((n) => n.includes("Nothing called db:sql:db.nope in the scan")));
});

// @req ARCH-39
test("the entity graphs in Now's answer: the system carries Layers by role, a db: focus the ER graph and an api: focus endpoint → module → table, each from nowGraphFacts; a folder's none; MCP's answer leaves them to the page", () => {
  const s = withEntities();
  const graphs = entityGraphs(nowGraphFacts(s.db));
  assert.deepEqual(s.run().graphs, { roles: graphs.roles });
  for (const focus of ["db:", "db:sql:db.users", "db:sql:db.nope"]) assert.deepEqual(s.run({ focus }).graphs, { db: graphs.db }, focus);
  for (const focus of ["api:", "api:GET /users"]) assert.deepEqual(s.run({ focus }).graphs, { api: graphs.api }, focus);
  assert.deepEqual(graphs.db.nodes.map((n) => [n.path, n.about]), [["db:sql:db.users", "table, 2 columns"]]);
  assert.deepEqual(graphs.api.nodes.map((n) => n.path), ["api:GET /users", "api:POST /orders", "src/app.ts"], "the endpoints' module, which names no table");
  assert.equal(s.run({ focus: "src" }).graphs, undefined);
  assert.equal("graphs" in codebaseForMcp(s.run()), false);
});

// @req ARCH-41
test("Now's Infra entities: a ci: focus answers with them, its root a module, a file a file and a job a function, with no graph (the pipeline DAG is 2.17's); MCP counts them by kind", () => {
  const s = owned();
  const wf = ".github/workflows/ci.yml";
  s.db.prepare("insert into code_entities (kind, eid, path, attrs_json) values ('job', 'j1', ?, ?)").run(wf, JSON.stringify({ id: "build", needs: [] }));
  const a = s.run({ focus: "ci:" });
  assert.equal(a.level, "module");
  assert.deepEqual(a.entities!.map((e) => `${e.key} ${e.kind}`), [`ci:${wf} infra-file`, `ci:${wf}#build job`]);
  assert.equal("graphs" in a, false, "no graph under ci:");
  assert.equal(s.run({ focus: `ci:${wf}` }).level, "file");
  assert.equal(s.run({ focus: `ci:${wf}#build` }).level, "function");
  assert.deepEqual(s.run({ focus: `ci:${wf}#nope` }).notes.at(-1), `Nothing called ci:${wf}#nope in the scan: no such file, folder or function.`);
  assert.deepEqual(codebaseForMcp(s.run()).entities, { "infra-file": 1, job: 1 });
});

// @req ARCH-37
test("a file's methods carry their type's DDD role from code_entities (likely from conventions, set from wit.json), a type with none or a free function none", () => {
  const s = withEntities();
  assert.deepEqual(s.run({ focus: "src/two.ts" }).file!.functions.map((f) => [f.name, f.role]), [["Reader.read", { role: "repository", confidence: "likely" }], ["Writer.read", null], ["free", null]]);
  assert.deepEqual(s.run({ focus: "samples/C#/Main.cs#Program.Main" }).file!.functions.map((f) => f.role), [{ role: "application-service", confidence: "set" }]);
});

// @req ARCH-36
test("an entity row the Map doesn't draw is none: an endpoint with no method or path, a table or column with no key or name; a column's parent is its table", () => {
  assert.equal(mapEntity("endpoint", { method: "GET" }, null), null);
  assert.equal(mapEntity("endpoint", {}, "/a"), null);
  assert.equal(mapEntity("table", { name: "t" }, null), null);
  assert.equal(mapEntity("column", { key: "ns.t.c" }, null), null);
  assert.deepEqual(mapEntity("endpoint", { method: "GET" }, "/a/{id}"), { key: "api:GET /a/{id}", root: "api", kind: "endpoint", label: "GET /a/{id}", parent: "api:" });
  assert.deepEqual(mapEntity("column", { key: "prisma:prisma.User.email", name: "email" }, null), { key: "db:prisma:prisma.User.email", root: "db", kind: "column", label: "email", parent: "db:prisma:prisma.User" });
});

// @req ARCH-36
test("the Map's order is by root and parent, never by kind: each root's entities by key, api: then db:, each followed by those under it in their own order; a kind the Map learns later is kept, one whose parent isn't there isn't", () => {
  const e = (key: string, kind: string, parent: string): MapEntity => ({ key, root: key.startsWith("api:") ? "api" : "db", kind: kind as MapEntity["kind"], label: key, parent });
  const list = [
    e("db:ns.b", "table", "db:"), e("db:ns.b.z", "column", "db:ns.b"), e("db:ns.b.a", "column", "db:ns.b"),
    e("api:POST /b", "endpoint", "api:"), e("db:ns.a", "table", "db:"), e("api:GET /a", "endpoint", "api:"),
    e("db:ns.a.idx", "index", "db:ns.a"), e("db:ns.gone.c", "column", "db:ns.gone"), e("api:GET /a", "endpoint", "api:"),
  ];
  assert.deepEqual(orderEntities(list).map((x) => x.key), ["api:GET /a", "api:POST /b", "db:ns.a", "db:ns.a.idx", "db:ns.b", "db:ns.b.z", "db:ns.b.a"]);
  assert.deepEqual(orderEntities([e("db:ns.t", "table", "db:")]).map((x) => x.key), ["db:ns.t"], "a root with none");
  assert.equal(mapEntity("constructor", {}, null), null, "only the kinds the Map draws, never an object's own names");
  assert.deepEqual(JSON.parse(MAP_KINDS), ["endpoint", "table", "column", "job", "stage", "service", "resource"]);
});

// @req ARCH-41
test("Infra on the Map (2.15): a CI job, Docker stage, compose service and Terraform resource is drawn under the ci: root by its file, `ci:<path>#<job>` (a stage by its name or #ordinal, a resource as type.name), its file a cell of its own the root holds; without its file or key it is none", () => {
  const wf = ".github/workflows/ci.yml";
  assert.deepEqual(mapEntity("job", { id: "build", needs: [] }, null, wf), { key: `ci:${wf}#build`, root: "ci", kind: "job", label: "build", parent: `ci:${wf}` });
  assert.deepEqual(mapEntity("stage", { name: "#1", from: null }, null, "Dockerfile"), { key: "ci:Dockerfile##1", root: "ci", kind: "stage", label: "#1", parent: "ci:Dockerfile" });
  assert.deepEqual(mapEntity("service", { key: "db", dependsOn: [] }, null, "compose.yaml"), { key: "ci:compose.yaml#db", root: "ci", kind: "service", label: "db", parent: "ci:compose.yaml" });
  assert.deepEqual(mapEntity("resource", { type: "aws_s3_bucket", name: "logs" }, null, "infra/main.tf"), { key: "ci:infra/main.tf#aws_s3_bucket.logs", root: "ci", kind: "resource", label: "aws_s3_bucket.logs", parent: "ci:infra/main.tf" });
  assert.equal(mapEntity("job", { id: "build" }, null, null), null, "no file");
  assert.equal(mapEntity("job", {}, null, wf), null, "no id");
  assert.equal(mapEntity("stage", { from: null }, null, "Dockerfile"), null);
  assert.equal(mapEntity("service", {}, null, "compose.yaml"), null);
  assert.equal(mapEntity("resource", { type: "aws_s3_bucket" }, null, "infra/main.tf"), null);
  const e = (key: string) => mapEntity("job", { id: key.slice(key.indexOf("#") + 1) }, null, key.slice(3, key.indexOf("#")))!;
  const list = [e("ci:b.yml#z"), mapEntity("endpoint", { method: "GET" }, "/a")!, e("ci:a.yml#y"), e("ci:b.yml#a"), mapEntity("table", { key: "ns.t", name: "t" }, null)!];
  const ordered = orderEntities(list);
  assert.deepEqual(ordered.map((x) => x.key), ["api:GET /a", "db:ns.t", "ci:a.yml", "ci:a.yml#y", "ci:b.yml", "ci:b.yml#z", "ci:b.yml#a"], "api:, db:, then ci:, each file before its entities in their own order");
  assert.deepEqual(ordered[2], { key: "ci:a.yml", root: "ci", kind: "infra-file", label: "a.yml", parent: "ci:" });
  const entities = orderEntities(list);
  assert.equal(entityLevel({ root: "ci", key: "" }, entities), "module");
  assert.equal(entityLevel({ root: "ci", key: "a.yml" }, entities), "file");
  assert.equal(entityLevel({ root: "ci", key: "a.yml#y" }, entities), "function");
});
