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
  sources: ["src/a.ts", "src/b.ts"], churn: new Map(), coverage: new Map(), hotspots: 0, cycles: 0, instability: [], from: NOW - 28 * DAY, now: NOW, ...over,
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
  });
});
