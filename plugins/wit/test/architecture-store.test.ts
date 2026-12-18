// `codebase` over the store (ARCH-5..ARCH-9): reads code_files, code_functions, code_imports,
// code_symbols, git churn, the newest coverage report and Claude's tool calls, and answers wit_codebase
// for the system, a module, a file and a function, with an empty level and a note for an unknown focus.
import assert from "node:assert/strict";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { DatabaseSync } from "node:sqlite";
import { test } from "node:test";
import { codebase, type CodebaseOptions, type CodebaseScope } from "../src/analyze/architecture.ts";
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
    key: { modules: 0, cycles: 0, ruleBreaks: 0, hotspots: 0, hubs: 0, orphans: 0 }, modules: [], edges: [], cycles: [], ruleBreaks: [], insights: [], external: [],
    metrics: {
      complexity: null, cognitive: null, nesting: null, maintainability: null, duplication: { share: null, lines: 0, copies: [] },
      size: { nloc: 0, files: 0, functions: 0 }, coverageLines: null, coverageBranches: null, churnPerWeek: 0, instability: null, hotspots: 0, cycles: 0,
      coupling: { median: null, share: null }, changeRisk: { share: null, risky: 0, measured: 0, worst: [] },
      cohesion: { share: null, classes: 0, worst: [] }, testedness: null,
    },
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
  assert.deepEqual(a.key, { modules: 7, cycles: 1, ruleBreaks: 1, hotspots: 1, hubs: 1, orphans: 3 });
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
  assert.deepEqual([f.modules, f.edges, f.cycles, f.key], [[], [], [], { modules: 0, cycles: 0, ruleBreaks: 0, hotspots: 1, hubs: 1, orphans: 0 }]);
  assert.deepEqual(f.insights.map((i) => i.kind), ["hotspot-in-hub", "untested-hub"]);
  const d = f.file!;
  assert.deepEqual([d.path, d.language, d.nloc, d.churn, d.coverage, d.hotspot], ["src/core/hub.ts", "typescript", 50, 100, 0.3, true]);
  assert.deepEqual(d.imports.map((i) => [i.target, i.line, i.external]), [1, 2, 3, 4, 5].map((i) => [`src/util/u${i}.ts`, i, false]));
  assert.deepEqual(d.importers, [
    { path: "src/a/a1.ts", line: 1 }, { path: "src/b/b1.ts", line: 1 }, { path: "src/c/c1.ts", line: 1 }, { path: "src/c/c2.ts", line: 1 },
    { path: "src/index.ts", line: 1 }, { path: "test/hub.test.ts", line: 1 }, { path: "test/hub.test.ts", line: 3 },
  ]);
  assert.deepEqual(d.symbols, [{ name: "Opt", kind: "type", line: 1, exported: false }, { name: "Store", kind: "class", line: 3, exported: true }]);
  assert.deepEqual(d.functions, [{ name: "route", startLine: 5, cyclomatic: 14, cognitive: 15, nloc: 5 }, { name: "small", startLine: 15, cyclomatic: 2, cognitive: 3, nloc: 5 }]);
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
  assert.deepEqual(fn.fn, { path: "src/core/hub.ts", name: "small", startLine: 15, endLine: 19, nloc: 5, params: 2, cyclomatic: 2, cognitive: 3, nesting: 1 });
  assert.deepEqual([fn.modules, fn.insights, fn.key.modules], [[], [], 0]);
});

// @req ARCH-9
test("an unknown focus answers an empty level and a note, never an error; the system level ignores a focus", () => {
  const s = repo();
  for (const [scope, level] of [[{ focus: "src/nope" }, "module"], [{ focus: "src/core/hub.ts#nope" }, "function"], [{ level: "file", focus: "src/c" }, "file"], [{ level: "module", focus: "src/core/hub.ts" }, "module"]] as const) {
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
