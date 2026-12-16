// The health scorecard at its edges (QUAL-3): a value exactly on a threshold takes the better band,
// batches split just past ten minutes, short ranges look back a week, and the score's arithmetic.
import assert from "node:assert/strict";
import { test } from "node:test";
import { BATCH_GAP_MS, grade, health, landings, type HealthInputs } from "../src/analyze/health.ts";
import { openStore } from "../src/core/store.ts";

// @req QUAL-3
test("higher is better: a value exactly at good is good, exactly at ok needs a look", () => {
  assert.equal(grade(0.8, 0.8, 0.6, true), "good");
  assert.equal(grade(0.6, 0.8, 0.6, true), "warn");
  assert.equal(grade(0.59, 0.8, 0.6, true), "bad");
});

// @req QUAL-3
test("lower is better: a value exactly at good is good, exactly at ok needs a look", () => {
  assert.equal(grade(0.1, 0.1, 0.2, false), "good");
  assert.equal(grade(0.2, 0.1, 0.2, false), "warn");
  assert.equal(grade(0.21, 0.1, 0.2, false), "bad");
});

// ---------------------------------------------------------------- the scorecard itself

const NOW = Date.UTC(2026, 10, 12, 12);
const DAY = 86_400_000;
type Db = ReturnType<typeof openStore>;
/** Nothing measured anywhere, unless `over` says so. */
const blank = (over: Partial<HealthInputs> = {}): HealthInputs => ({
  dora: { frequency: { perWeek: 0, band: null }, leadTime: { p50: null, band: null }, failureRate: { rate: null, band: null }, restore: { p50: null, band: null }, deploys: 0, ci: { passRate: null, runs: 0 } },
  tasks: { totals: { tasks: 0, corrected: 0, cacheHit: null } },
  quality: { rework: { ai: { rate: null } }, process: { toolErrorRate: null }, efficiency: { contextPerReply: null }, changedCoverage: { lines: null } },
  tests: { node: { tests: 0, passed: 0, failed: 0, flaky: 0, coverage: null } },
  ghOn: true,
  ...over,
});
const landed = (db: Db, sha: string, at: number, merge = 0, subject: string | null = null) =>
  db.prepare("insert into commits (sha, at, authored_at, landed, is_merge, subject) values (?, ?, ?, 1, ?, ?)").run(sha, at, at, merge, subject);
const stage = (h: ReturnType<typeof health>, key: string) => h.stages.find((s) => s.key === key)!;
const metric = (h: ReturnType<typeof health>, id: string) => h.stages.flatMap((s) => s.metrics).find((m) => m.id === id)!;

// @req QUAL-3
test("commits more than ten minutes apart land as separate batches; ten minutes and a millisecond is apart", () => {
  const db = openStore(":memory:");
  landed(db, "a", NOW - DAY);
  landed(db, "b", NOW - DAY + BATCH_GAP_MS);
  landed(db, "c", NOW - DAY + 2 * BATCH_GAP_MS + 1);
  assert.equal(BATCH_GAP_MS, 600_000);
  assert.equal(landings(db, NOW - 7 * DAY).batches, 2);
});

// @req QUAL-3
test("a pull request starts a batch of its own even right after another landing", () => {
  const db = openStore(":memory:");
  landed(db, "a", NOW - DAY);
  landed(db, "b", NOW - DAY + 60_000, 0, "Add it (#12)");
  const l = landings(db, NOW - 7 * DAY);
  assert.deepEqual([l.viaPr, l.batches], [1, 2]);
});

// @req QUAL-3
test("the last hour and today look back a week for landings; longer ranges look back their own span", () => {
  const db = openStore(":memory:");
  landed(db, "a", NOW - 3 * DAY, 1);
  landed(db, "b", NOW - 20 * DAY, 0);
  assert.equal(metric(health(db, "1h", NOW, blank()), "review.prShare").value, 1);
  assert.equal(metric(health(db, "today", NOW, blank()), "review.prShare").value, 1);
  assert.equal(metric(health(db, "30d", NOW, blank()), "review.prShare").value, 0.5);
});

// @req QUAL-3
test("the failing share counts only tests that ran", () => {
  const h = health(openStore(":memory:"), "7d", NOW, blank({ tests: { node: { tests: 10, passed: 3, failed: 1, flaky: 0, coverage: null } } }));
  assert.equal(metric(h, "tests.failingShare").value, 0.25);
});

// @req QUAL-3
test("a stage explains missing data only when it is missing", () => {
  const db = openStore(":memory:");
  const empty = health(db, "7d", NOW, blank());
  assert.equal(stage(empty, "plan").hint, "No prompts recorded in this range yet.");
  assert.match(stage(empty, "code").hint!, /^No Claude co-authored commits yet/);
  assert.equal(stage(empty, "review").hint, "No changes landed on the main branch in this range.");
  landed(db, "a", NOW - DAY, 1);
  const full = health(db, "7d", NOW, blank({ tasks: { totals: { tasks: 4, corrected: 1, cacheHit: null } }, quality: { ...blank().quality, rework: { ai: { rate: 0.1 } } } }));
  assert.deepEqual([stage(full, "plan").hint, stage(full, "code").hint, stage(full, "review").hint], [null, null, null]);
});

// @req QUAL-3
test("the score is the measured stages' average: good 1, needs a look ½, bad 0", () => {
  const h = health(openStore(":memory:"), "7d", NOW, blank({
    dora: { ...blank().dora, frequency: { perWeek: 1, band: "medium" }, failureRate: { rate: 0.2, band: "medium" }, ci: { passRate: 1, runs: 5 } },
    tasks: { totals: { tasks: 0, corrected: 0, cacheHit: 0 } },
  }));
  assert.deepEqual(h.stages.map((s) => [s.key, s.status]).filter(([, st]) => st !== "unknown"), [["build", "good"], ["deploy", "warn"], ["operate", "warn"], ["ai", "bad"]]);
  assert.deepEqual([h.score, h.measured], [50, 4]);
});

// @req TARGET-3
test("a target with no data leaves the default grade; a percentage target reads in whole percent", () => {
  const target = (status: "met" | "no-data", t: number) => ({ metric: { id: "tokens.cacheHitRate" }, status, label: "Input served from cache", direction: "higher" as const, unit: "pct" as const, target: t });
  const x = blank({ tasks: { totals: { tasks: 0, corrected: 0, cacheHit: 0.9 } } });
  const db = openStore(":memory:");
  const off = metric(health(db, "7d", NOW, { ...x, targets: [target("no-data", 0.5)] }), "tokens.cacheHitRate");
  assert.deepEqual([off.status, off.target], ["good", "≥ 70%"]);
  const on = metric(health(db, "7d", NOW, { ...x, targets: [target("met", 0.5)] }), "tokens.cacheHitRate");
  assert.deepEqual([on.status, on.target], ["good", "your target: input served from cache ≥ 50%"]);
});
