// Code analysis over the store (CODE-6..CODE-8): hotspots (relative churn × complexity), the complexity
// summary, patch coverage (null, never 0, when it can't be measured) and the pyramid summary.
import assert from "node:assert/strict";
import { test } from "node:test";
import type { DatabaseSync } from "node:sqlite";
import { codeAnalysis, percentile, pyramidSummary } from "../src/analyze/codeAnalysis.ts";
import { openStore, setMeta } from "../src/core/store.ts";

const DAY = 86_400_000;
const NOW = 1_800_000_000_000;
const FROM = NOW - 30 * DAY;

/** A store seeded with commits, scanned files and functions, and a coverage report. */
class Seed {
  db: DatabaseSync = openStore(":memory:");
  n = 0;
  commit(at: number, files: Record<string, [added: number, deleted: number]>, merge = false) {
    const sha = `c${++this.n}`;
    this.db.prepare("insert into commits (sha, at, authored_at, is_merge) values (?, ?, ?, ?)").run(sha, at, at, merge ? 1 : 0);
    for (const [p, [a, d]] of Object.entries(files)) this.db.prepare("insert into commit_files (sha, path, added, deleted) values (?, ?, ?, ?)").run(sha, p, a, d);
    return this;
  }
  /** A scanned file with one function per cyclomatic value given. */
  file(path: string, nloc: number, cyc: number[], opts: { test?: boolean; skipped?: string } = {}) {
    const max = cyc.length ? Math.max(...cyc) : null;
    this.db
      .prepare("insert into code_files (path, blob, language, is_test, nloc, functions, max_cyclomatic, mean_cyclomatic, max_cognitive, max_nesting, skipped, scanned_at) values (?, 'b', 'typescript', ?, ?, ?, ?, ?, ?, ?, ?, ?)")
      .run(path, opts.test ? 1 : 0, nloc, cyc.length, max, cyc.length ? cyc.reduce((s, c) => s + c, 0) / cyc.length : null, max, 1, opts.skipped ?? null, NOW - DAY);
    for (const [i, c] of cyc.entries())
      this.db.prepare("insert into code_functions (path, idx, name, start_line, end_line, nloc, params, cyclomatic, cognitive, nesting) values (?, ?, ?, ?, ?, 5, 1, ?, ?, ?)").run(path, i, `fn${i}`, 10 * i + 1, 10 * i + 5, c, c + 1, i % 3);
    return this;
  }
  coverage(files: Record<string, [total: number, hit: number]>) {
    this.db.prepare("insert into test_reports (path, hash, at, kind) values ('lcov.info', 'abcdef0123456789', ?, 'lcov')").run(NOW - DAY);
    for (const [f, [t, h]] of Object.entries(files)) this.db.prepare("insert into coverage_files (report, file, lines_total, lines_hit, at) values ('lcov.info@abcdef012345', ?, ?, ?, ?)").run(f, t, h, NOW - DAY);
    return this;
  }
  scanned(pending = 0) {
    setMeta(this.db, "code.scan", JSON.stringify({ at: NOW - DAY, pending, listed: 1 }));
    return this;
  }
  run(extra: Partial<Parameters<typeof codeAnalysis>[1]> = {}) {
    return codeAnalysis(this.db, { from: FROM, now: NOW, pyramid: null, ...extra });
  }
}

// @req CODE-6 CODE-7 CODE-8
test("an empty store: every figure is null or empty with a reason, never a zero that looks measured", () => {
  const c = new Seed().run();
  assert.deepEqual(c.hotspots, []);
  assert.deepEqual(c.complexity, { functions: 0, over10Share: null, p50: null, p90: null, max: null, worst: [], approximate: true, limit: 10, reason: "the code has not been scanned yet" });
  assert.deepEqual(c.patchCoverage, { value: null, changedLines: 0, measuredLines: 0, coveredLines: null, files: 0, approximate: true, reason: "no source lines added in the range" });
  assert.deepEqual(c.pyramid, { tests: 0, unitShare: null, shape: null, inversion: false, layers: [], confidence: null, reason: "no tests found" });
  assert.deepEqual([c.scannedAt, c.filesScanned, c.filesSkipped, c.pending, c.approximate], [null, 0, 0, 0, true]);
  assert.ok(c.notes.some((n) => /not been scanned/.test(n)));
  assert.ok(c.notes.some((n) => /approximate/.test(n)));
});

// @req CODE-6
test("hotspots: files in the top tenth for relative churn that have a function over the limit, ranked by relative churn × max cyclomatic", () => {
  const s = new Seed();
  // Ten changed source files. hot.ts: 200 lines churned on 100 lines (2.0); warm.ts the same rate but simple.
  s.file("src/hot.ts", 100, [3, 14, 12, 2]).file("src/warm.ts", 50, [2, 4]).file("src/big.ts", 1000, [30]);
  for (let i = 0; i < 7; i++) s.file(`src/f${i}.ts`, 100, [11]);
  s.file("src/hot.test.ts", 10, [20], { test: true }).file("src/skip.ts", 0, [], { skipped: "large" });
  s.commit(NOW - 2 * DAY, { "src/hot.ts": [120, 30], "src/warm.ts": [50, 50], "src/big.ts": [10, 0], "src/hot.test.ts": [900, 0], "src/skip.ts": [900, 0], "README.md": [900, 0] });
  s.commit(NOW - DAY, { "src/hot.ts": [40, 10] });
  for (let i = 0; i < 7; i++) s.commit(NOW - 3 * DAY, { [`src/f${i}.ts`]: [i + 1, 0] });
  // Out of range, merges and the future don't count.
  s.commit(NOW - 60 * DAY, { "src/big.ts": [5000, 0] }).commit(NOW - DAY, { "src/big.ts": [5000, 0] }, true).commit(NOW + DAY, { "src/big.ts": [5000, 0] });
  s.coverage({ "src/hot.ts": [100, 50] }).scanned();
  const c = s.run();
  // 10 changed source files → the top tenth is 1 file, but warm.ts ties hot.ts on relative churn (2.0) and has no function over 10.
  assert.deepEqual(c.hotspots, [{ path: "src/hot.ts", churn: 200, relativeChurn: 2, maxCyclomatic: 14, p90Cyclomatic: 14, nloc: 100, coverage: 0.5, score: 28 }]);
  // Without the hot file, nothing qualifies, and a note says why.
  // (data.ts churns most but has no functions at all.)
  const t = new Seed().file("src/a.ts", 10, [3]).file("src/data.ts", 5, []).commit(NOW - DAY, { "src/a.ts": [5, 0], "src/data.ts": [50, 0] }).scanned().run();
  assert.deepEqual(t.hotspots, []);
  assert.ok(t.notes.some((n) => /top tenth/.test(n)));
  assert.equal(t.hotspots.length, 0);
});

// @req CODE-6
test("hotspots: coverage is null when the report doesn't measure the file, ties rank by path, and a long list is capped with a note", () => {
  const s = new Seed();
  for (let i = 0; i < 600; i++) s.file(`src/m${String(i).padStart(3, "0")}.ts`, 10, [12, 4]);
  const churn: Record<string, [number, number]> = {};
  for (let i = 0; i < 600; i++) churn[`src/m${String(i).padStart(3, "0")}.ts`] = [10, 0];
  s.commit(NOW - DAY, churn).coverage({ "src/m000.ts": [0, 0] }).scanned();
  const c = s.run();
  assert.equal(c.hotspots.length, 50);
  assert.deepEqual(c.hotspots[0], { path: "src/m000.ts", churn: 10, relativeChurn: 1, maxCyclomatic: 12, p90Cyclomatic: 12, nloc: 10, coverage: null, score: 12 });
  assert.equal(c.hotspots[1]!.path, "src/m001.ts");
  assert.ok(c.notes.some((n) => /600 hotspots; the 50/.test(n)), c.notes.join("\n"));
});

// @req CODE-7
test("complexity: share over 10, p50, p90 and max over the scanned functions (tests left out), and the worst functions with file and line", () => {
  const s = new Seed();
  s.file("src/a.ts", 100, [1, 2, 3, 4, 5, 6, 7, 8, 9, 10]).file("src/b.ts", 100, [11, 12, 13, 14, 15, 16, 17, 18, 19, 20]);
  s.file("test/a.test.ts", 10, [99], { test: true }).scanned(3);
  const c = s.run({ worst: 3 });
  assert.deepEqual(
    { ...c.complexity, worst: undefined },
    { functions: 20, over10Share: 0.5, p50: 10, p90: 18, max: 20, worst: undefined, approximate: true, limit: 10 },
  );
  assert.deepEqual(c.complexity.worst, [
    { path: "src/b.ts", name: "fn9", line: 91, cyclomatic: 20, cognitive: 21, nesting: 0 },
    { path: "src/b.ts", name: "fn8", line: 81, cyclomatic: 19, cognitive: 20, nesting: 2 },
    { path: "src/b.ts", name: "fn7", line: 71, cyclomatic: 18, cognitive: 19, nesting: 1 },
  ]);
  assert.deepEqual([c.filesScanned, c.filesSkipped, c.pending, c.scannedAt], [3, 0, 3, NOW - DAY]);
  assert.ok(c.notes.some((n) => /3 files are still to scan/.test(n)));
  assert.ok(new Seed().file("src/a.ts", 10, [3]).scanned(1).run().notes.some((n) => /^1 file is still to scan/.test(n)), "one is one");
  // Scanned, but no functions: a reason, not zeros.
  const e = new Seed().file("src/x.ts", 3, []).scanned().run();
  assert.equal(e.complexity.reason, "no functions found in the scanned code");
  assert.equal(e.complexity.over10Share, null);
  // Equal cyclomatic and cognitive: by path, then line.
  const t = new Seed().file("b.ts", 1, [5]).file("a.ts", 1, [5, 5]).scanned().run();
  assert.deepEqual(t.complexity.worst.map((w) => `${w.path}:${w.line}`), ["a.ts:1", "a.ts:11", "b.ts:1"]);
  assert.deepEqual([percentile([], 0.5), percentile([4], 0.9), percentile([1, 2, 3, 4], 0.5)], [null, 4, 2]);
});

// @req CODE-8
test("patch coverage: changed source lines covered, estimated from each file's line rate; null with a reason when it can't be measured", () => {
  const s = new Seed();
  s.commit(NOW - DAY, { "src/a.ts": [10, 2], "src/b.ts": [30, 0], "src/c.ts": [5, 0], "src/a.test.ts": [100, 0], "gen/x.ts": [400, 0], "README.md": [50, 0] });
  s.commit(NOW - 90 * DAY, { "src/a.ts": [1000, 0] });
  s.coverage({ "src/a.ts": [100, 80], "src/b.ts": [50, 0], "gen/x.ts": [10, 10] });
  const c = s.run({ generated: (p) => p.startsWith("gen/") });
  // 45 lines added to source; the report measures a.ts and b.ts (40 of them): 10 × 0.8 + 30 × 0 = 8 covered.
  assert.deepEqual(c.patchCoverage, { value: 0.2, changedLines: 45, measuredLines: 40, coveredLines: 8, files: 2, approximate: true });
  assert.ok(c.notes.some((n) => /estimated from file-level coverage/.test(n)));
  // No coverage report at all: null, not 0, and the changed lines still counted.
  const none = new Seed().commit(NOW - DAY, { "src/a.ts": [10, 0] }).run();
  assert.deepEqual(none.patchCoverage, { value: null, changedLines: 10, measuredLines: 0, coveredLines: null, files: 0, approximate: true, reason: "no coverage report found" });
  // A report that measures none of the changed files.
  const other = new Seed().commit(NOW - DAY, { "src/a.ts": [10, 0] }).coverage({ "src/z.ts": [10, 5] }).run();
  assert.equal(other.patchCoverage.value, null);
  assert.equal(other.patchCoverage.reason, "the coverage report measures none of the changed files");
  assert.equal(other.patchCoverage.coveredLines, null);
  // Deletions only: nothing added to cover.
  const del = new Seed().commit(NOW - DAY, { "src/a.ts": [0, 10] }).coverage({ "src/a.ts": [10, 5] }).run();
  assert.equal(del.patchCoverage.reason, "no source lines added in the range");
  // A fully covered change is 1, and a file with no measurable lines counts as unmeasured.
  const full = new Seed().commit(NOW - DAY, { "src/a.ts": [3, 0], "src/e.ts": [4, 0] }).coverage({ "src/a.ts": [10, 10], "src/e.ts": [0, 0] }).run();
  assert.deepEqual([full.patchCoverage.value, full.patchCoverage.changedLines, full.patchCoverage.measuredLines, full.patchCoverage.coveredLines], [1, 7, 3, 3]);
});

// @req CODE-9
test("the pyramid summary reuses the pyramid's layers, confidence and inversion, and names the shape without grading it", () => {
  const layers = [
    { layer: "unit", tests: 2, share: 0.2, runtimeShare: 0.1, coverageShare: null },
    { layer: "integration", tests: 3, share: 0.3, runtimeShare: 0.2, coverageShare: null },
    { layer: "e2e", tests: 5, share: 0.5, runtimeShare: 0.7, coverageShare: null },
  ];
  const confidence = { tests: 10, explicit: 0.4, assumed: 0.2 };
  assert.deepEqual(pyramidSummary({ node: { tests: 10 }, layers, confidence, inversion: true }), { tests: 10, unitShare: 0.2, shape: "inverted", inversion: true, layers, confidence });
  const flat = layers.map((l) => (l.layer === "unit" ? { ...l, share: 0.6 } : l));
  assert.equal(pyramidSummary({ node: { tests: 10 }, layers: flat, confidence, inversion: false }).shape, "classic");
  assert.equal(pyramidSummary({ node: { tests: 0 }, layers, confidence, inversion: false }).reason, "no tests found");
  const c = new Seed().run({ pyramid: { node: { tests: 10 }, layers, confidence, inversion: true } });
  assert.equal(c.pyramid.shape, "inverted");
});
