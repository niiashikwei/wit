// The Code view's metrics scorecard: the static-analysis values from the scan's tables (ARCH-17).
import assert from "node:assert/strict";
import { test } from "node:test";
import { codeMetrics, type MetricsInput } from "../src/analyze/codeMetrics.ts";
import { maintainability } from "../src/analyze/code/measure.ts";
import { openStore } from "../src/core/store.ts";

const DAY = 86_400_000;
const NOW = 1_800_000_000_000;

function store() {
  const db = openStore(":memory:");
  const fn = db.prepare("insert into code_functions (path, idx, name, start_line, end_line, nloc, params, cyclomatic, cognitive, nesting, halstead) values (?, ?, 'f', 1, 9, ?, 1, ?, ?, ?, ?)");
  const file = db.prepare("insert into code_files (path, blob, language, is_test, nloc, functions, scanned_at) values (?, 'b', 'typescript', ?, ?, 1, 0)");
  return {
    db,
    file(path: string, nloc: number, fns: [nloc: number, cyc: number, cog: number, nest: number, vol: number][], test = false) {
      file.run(path, test ? 1 : 0, nloc);
      fns.forEach(([n, c, g, d, v], i) => fn.run(path, i, n, c, g, d, v));
      return this;
    },
    print(path: string, hash: number, start: number, end: number) {
      db.prepare("insert into code_fingerprints (path, hash, start_line, end_line) values (?, ?, ?, ?)").run(path, hash, start, end);
      return this;
    },
  };
}

const input = (over: Partial<MetricsInput> = {}): MetricsInput => ({
  sources: ["src/a.ts", "src/b.ts"], churn: new Map(), coverage: new Map(), hotspots: 0, cycles: 0, instability: [], coupling: [], from: NOW - 28 * DAY, now: NOW, ...over,
});

// @req ARCH-17
test("the scorecard's static values: shares over the thresholds, the line-weighted maintainability index, size, and tests left out", () => {
  const s = store()
    // a.ts: one simple function, one over every threshold (cyclomatic 11 > 10, cognitive 16 > 15, nesting 5 > 4).
    .file("src/a.ts", 40, [[10, 2, 1, 1, 50], [30, 11, 16, 5, 900]])
    // b.ts: two functions exactly at the thresholds, which don't count as over them.
    .file("src/b.ts", 20, [[10, 10, 15, 4, 100], [10, 1, 0, 0, 0]])
    // A test file over every threshold: left out.
    .file("test/a.test.ts", 99, [[50, 40, 40, 9, 5000]], true);
  const m = codeMetrics(s.db, input());
  assert.equal(m.complexity, 0.25, "1 of 4 source functions over cyclomatic 10");
  assert.equal(m.cognitive, 0.25, "1 of 4 over cognitive 15");
  assert.equal(m.nesting, 0.25, "1 of 4 nested deeper than 4");
  assert.deepEqual(m.size, { nloc: 60, files: 2, functions: 4 });
  const mi = [[10, 2, 50], [30, 11, 900], [10, 10, 100], [10, 1, 0]].map(([n, c, v]) => [n!, maintainability(v!, c!, n!)] as const);
  const want = Math.round((mi.reduce((t, [n, x]) => t + n * x, 0) / 60) * 10) / 10;
  assert.equal(m.maintainability, want, "the mean over functions, weighted by their lines");
});

// @req ARCH-17 ARCH-15
test("duplication over source files only; coverage, churn a week, instability, hotspots and cycles as given", () => {
  const s = store()
    .file("src/a.ts", 40, [[10, 1, 0, 0, 10]])
    .file("src/b.ts", 20, [[10, 1, 0, 0, 10]])
    .file("test/t.ts", 20, [[10, 1, 0, 0, 10]], true)
    .print("src/a.ts", 7, 1, 6).print("src/b.ts", 7, 11, 16)
    .print("test/t.ts", 9, 1, 20).print("src/a.ts", 9, 30, 35);
  const m = codeMetrics(s.db, input({
    churn: new Map([["src/a.ts", 100], ["src/b.ts", 40], ["test/t.ts", 999]]),
    // b.ts's report has no branch counts: it adds none.
    coverage: new Map([["src/a.ts", { lt: 40, lh: 30, bt: 10, bh: 5 }], ["src/b.ts", { lt: 10, lh: 10 }], ["test/t.ts", { lt: 50, lh: 0, bt: 50, bh: 0 }]]),
    hotspots: 2, cycles: 3, instability: [0.2, null, 0.6],
  }));
  assert.equal(m.duplication.lines, 12, "6 lines in each source file; the copy shared with a test file doesn't count");
  assert.equal(m.duplication.share, 0.2);
  assert.deepEqual(m.duplication.copies, [[{ path: "src/a.ts", startLine: 1, endLine: 6 }, { path: "src/b.ts", startLine: 11, endLine: 16 }]]);
  assert.equal(m.coverageLines, 0.8, "40 of 50 source lines");
  assert.equal(m.coverageBranches, 0.5, "5 of 10 source branches");
  assert.equal(m.churnPerWeek, 35, "140 source lines changed over 4 weeks");
  assert.equal(m.instability, 0.4, "the mean of the modules that have one");
  assert.equal(m.hotspots, 2);
  assert.equal(m.cycles, 3);
});

// @req ARCH-17
test("with nothing scanned, measured or changed, each value is empty (null), never zero or an error", () => {
  const m = codeMetrics(store().db, input({ sources: [], from: NOW, instability: [null] }));
  assert.deepEqual(m, {
    complexity: null, cognitive: null, nesting: null, maintainability: null,
    duplication: { share: null, lines: 0, copies: [] }, size: { nloc: 0, files: 0, functions: 0 },
    coverageLines: null, coverageBranches: null, churnPerWeek: null, instability: null, hotspots: 0, cycles: 0,
    coupling: { median: null, share: null }, changeRisk: { share: null, risky: 0, measured: 0, worst: [] },
    cohesion: { share: null, classes: 0, worst: [] }, testedness: null,
  });
});

// @req ARCH-21
test("coupling: the median of each source file's dependents plus dependencies, and that as a share of the other files", () => {
  // Five source files with 0, 1, 2, 2 and 7 links: the median is 2, of the 4 other files 50%.
  const m = codeMetrics(store().db, input({ sources: ["a", "b", "c", "d", "e"], coupling: [7, 0, 2, 1, 2] }));
  assert.deepEqual(m.coupling, { median: 2, share: 0.5 });
  // An even count takes the mean of the middle two; one file has no others to link to.
  assert.deepEqual(codeMetrics(store().db, input({ sources: ["a", "b", "c", "d"], coupling: [1, 2, 4, 9] })).coupling, { median: 3, share: 1 });
  assert.deepEqual(codeMetrics(store().db, input({ sources: ["a"], coupling: [0] })).coupling, { median: 0, share: null });
});

// @req ARCH-20
test("Change risk (CRAP): complexity squared times the uncovered share cubed, plus complexity; a file scores its worst function, files at 30 or more are risky", () => {
  const s = store()
    // a.ts half covered: cyc 8 gives 64 × 0.125 + 8 = 16, cyc 12 gives 144 × 0.125 + 12 = 30 (risky, at the limit).
    .file("src/a.ts", 40, [[10, 8, 0, 0, 0], [10, 12, 0, 0, 0]])
    // b.ts fully covered: its score is its complexity, 20, under 30.
    .file("src/b.ts", 20, [[10, 20, 0, 0, 0]])
    // c.ts not covered at all: cyc 6 gives 36 + 6 = 42, its worst; the cyc 5 after it (30) doesn't replace it.
    .file("src/c.ts", 20, [[10, 6, 0, 0, 0], [10, 5, 0, 0, 0]])
    // d.ts has no coverage figures: left out rather than counted as uncovered.
    .file("src/d.ts", 20, [[10, 40, 0, 0, 0]])
    // A test file the report covers: left out.
    .file("test/t.ts", 20, [[10, 40, 0, 0, 0]], true);
  s.db.prepare("update code_functions set name = 'f' || idx, start_line = 10 * (idx + 1)").run();
  const m = codeMetrics(s.db, input({
    sources: ["src/a.ts", "src/b.ts", "src/c.ts", "src/d.ts"],
    coverage: new Map([["src/a.ts", { lt: 10, lh: 5 }], ["src/b.ts", { lt: 10, lh: 10 }], ["src/c.ts", { lt: 10, lh: 0 }], ["test/t.ts", { lt: 10, lh: 0 }]]),
  }));
  assert.equal(m.changeRisk.measured, 3);
  assert.equal(m.changeRisk.risky, 2);
  assert.equal(m.changeRisk.share, 2 / 3);
  assert.deepEqual(m.changeRisk.worst, [
    { path: "src/c.ts", score: 42, fn: "f0", line: 10 },
    { path: "src/a.ts", score: 30, fn: "f1", line: 20 },
    { path: "src/b.ts", score: 20, fn: "f0", line: 10 },
  ], "every measured file, worst first, with the function that scores it");
});

// @req ARCH-20
test("Change risk (CRAP) lists at most the ten worst files (equal scores by path), rounds to one place, and a file with no lines to cover counts as covered", () => {
  const s = store();
  const sources = Array.from({ length: 12 }, (_, i) => `src/f${String(i).padStart(2, "0")}.ts`);
  // f10 and f11 both have complexity 11: they tie, and list by path.
  sources.forEach((p, i) => s.file(p, 10, [[10, Math.min(i + 1, 11), 0, 0, 0]]));
  const m = codeMetrics(s.db, input({ sources, coverage: new Map(sources.map((p) => [p, { lt: 0, lh: 0 }])) }));
  assert.equal(m.changeRisk.measured, 12);
  assert.equal(m.changeRisk.risky, 0, "fully covered: each scores its complexity, at most 12");
  assert.deepEqual(m.changeRisk.worst.map((w) => [w.path.slice(4, 7), w.score]), [["f10", 11], ["f11", 11], ["f09", 10], ["f08", 9], ["f07", 8], ["f06", 7], ["f05", 6], ["f04", 5], ["f03", 4], ["f02", 3]]);
  // A third covered: 4 × (2/3)³ + 2 = 3.185…, shown as 3.2.
  const t = store().file("src/a.ts", 10, [[10, 2, 0, 0, 0]]);
  assert.equal(codeMetrics(t.db, input({ coverage: new Map([["src/a.ts", { lt: 3, lh: 1 }]]) })).changeRisk.worst[0]!.score, 3.2);
});

// @req ARCH-18
test("cohesion: connected method pairs over all pairs, summed over source classes with two or more methods; the least cohesive listed first", () => {
  const s = store().file("src/a.ts", 40, []).file("src/b.ts", 20, []).file("test/t.ts", 20, [], true);
  const cls = s.db.prepare("insert into code_classes (path, name, line, methods, pairs, connected) values (?, ?, ?, ?, ?, ?)");
  cls.run("src/a.ts", "Loose", 3, 4, 6, 1);
  cls.run("src/a.ts", "Tight", 20, 3, 3, 3);
  cls.run("src/b.ts", "Half", 1, 3, 3, 1);
  // One method: no pairs, not counted. A test file's class: left out.
  cls.run("src/b.ts", "Solo", 9, 1, 0, 0);
  cls.run("test/t.ts", "Fixture", 1, 5, 10, 0);
  const m = codeMetrics(s.db, input());
  assert.equal(m.cohesion.share, 5 / 12, "1 + 3 + 1 connected of 6 + 3 + 3 pairs");
  assert.equal(m.cohesion.classes, 3);
  assert.deepEqual(m.cohesion.worst, [
    { path: "src/a.ts", name: "Loose", line: 3, methods: 4, share: 1 / 6 },
    { path: "src/b.ts", name: "Half", line: 1, methods: 3, share: 1 / 3 },
  ], "fully cohesive classes aren't listed; the rest least cohesive first");
});

// @req ARCH-18
test("cohesion lists at most ten classes, ties by path then line; none with pairs leaves it empty", () => {
  const s = store().file("src/a.ts", 40, []);
  const cls = s.db.prepare("insert into code_classes (path, name, line, methods, pairs, connected) values ('src/a.ts', ?, ?, 2, 1, 0)");
  for (let i = 12; i >= 1; i--) cls.run(`C${i}`, i);
  const m = codeMetrics(s.db, input());
  assert.equal(m.cohesion.share, 0);
  assert.deepEqual(m.cohesion.worst.map((c) => c.line), [1, 2, 3, 4, 5, 6, 7, 8, 9, 10]);
  const t = store().file("src/a.ts", 40, []);
  t.db.prepare("insert into code_classes (path, name, line, methods, pairs, connected) values ('src/a.ts', 'Solo', 1, 1, 0, 0)").run();
  assert.deepEqual(codeMetrics(t.db, input()).cohesion, { share: null, classes: 0, worst: [] });
});

// @req ARCH-19
test("testedness: assertions in test files per hundred source lines", () => {
  const s = store().file("src/a.ts", 150, []).file("src/b.ts", 50, []).file("test/a.test.ts", 80, [], true).file("test/b.test.ts", 20, [], true);
  s.db.prepare("update code_files set asserts = case path when 'test/a.test.ts' then 21 when 'test/b.test.ts' then 4 when 'src/a.ts' then 99 else 0 end").run();
  assert.equal(codeMetrics(s.db, input()).testedness, 12.5, "25 assertions over 200 source lines (a source file's own asserts don't count)");
  assert.equal(codeMetrics(store().db, input()).testedness, null, "no source lines");
});
