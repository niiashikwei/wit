// The health scorecard at its edges (QUAL-3): a value exactly on a threshold takes the better band,
// batches split just past ten minutes, short ranges look back a week, and the score's arithmetic.
import assert from "node:assert/strict";
import { test } from "node:test";
import { BATCH_GAP_MS, batchLandings, grade, health, landings, reviewedBatches, type HealthInputs } from "../src/analyze/health.ts";
import { openStore } from "../src/core/store.ts";
import { project, TOOLS } from "../src/surfaces/api.ts";
import { tmp } from "./sdlc-helpers.ts";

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
  pipeline: { runs: 0, stopped: 0, failRate: null },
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
test("a target grades the value shown: good when met, needs a look from 0.8 of it, bad below; with no value the default threshold stays", () => {
  const db = openStore(":memory:");
  const cache = { metric: { id: "tokens.cacheHitRate" }, label: "Input served from cache", direction: "higher" as const, unit: "pct" as const, target: 0.5 };
  const errors = { metric: { id: "process.toolErrorRate" }, label: "Tool calls that fail", direction: "lower" as const, unit: "pct" as const, target: 0.05 };
  // AI rework is the other side of the survival target: 40% redone is 60% still there.
  const survival = { metric: { id: "ai.rework", complement: true as const }, label: "AI code still there after 30 days", direction: "higher" as const, unit: "pct" as const, target: 0.5 };
  // A target that covers no metric grades nothing.
  const other = { metric: null, label: "Tests written before code", direction: "higher" as const, unit: "pct" as const, target: 0.8 };
  const of = (cacheHit: number | null, toolErrorRate: number | null, rate: number | null) => {
    const h = health(db, "7d", NOW, blank({ tasks: { totals: { tasks: 0, corrected: 0, cacheHit } }, quality: { ...blank().quality, rework: { ai: { rate } }, process: { toolErrorRate } }, targets: [other, cache, errors, survival] }));
    return ["tokens.cacheHitRate", "process.toolErrorRate", "ai.rework"].map((id) => metric(h, id));
  };
  assert.deepEqual(of(0.5, 0.05, 0.5).map((m) => m.status), ["good", "good", "good"], "at the target is met");
  assert.deepEqual(of(0.9, 0, 0).map((m) => m.status), ["good", "good", "good"]);
  assert.deepEqual(of(0.4, 0.0625, 0.6).map((m) => m.status), ["warn", "warn", "warn"], "0.8 of the target is close");
  assert.deepEqual(of(0.39, 0.07, 0.7).map((m) => m.status), ["bad", "bad", "bad"]);
  assert.deepEqual(of(0.9, 0, 0).map((m) => m.target), ["your target: input served from cache ≥ 50%", "your target: tool calls that fail ≤ 5%", "your target: ai code still there after 30 days ≥ 50%"]);
  // Nothing measured in the range: nothing to grade, and the default threshold is what the metric shows.
  assert.deepEqual(of(null, null, null).map((m) => [m.status, m.target]), [["unknown", "≥ 70%"], ["unknown", "≤ 5%"], ["unknown", "≤ 10%"]]);
});

// ---------------------------------------------------------------- reviewed by either route (FLOW-8)

const review = (db: Db, id: string, type: string, verdict: string | null, firstAt: number | null, lastAt: number | null = null) =>
  db.prepare("insert into agents (agent_id, agent_type, first_at, last_at, verdict) values (?, ?, ?, ?, ?)").run(id, type, firstAt, lastAt, verdict);

// @req FLOW-8
test("landings: a merge or PR starts its own, commits within ten minutes join the one before, a longer gap starts a new one", () => {
  const m = 60_000;
  const c = (at: number, subject = "x", is_merge = 0) => ({ at, is_merge, subject });
  assert.deepEqual(batchLandings([]), { batches: [], viaPr: 0 });
  assert.deepEqual(batchLandings([c(0), c(5 * m), c(10 * m), c(21 * m)]), { batches: [{ end: 10 * m, pr: false }, { end: 21 * m, pr: false }], viaPr: 0 });
  assert.deepEqual(batchLandings([c(0), c(m, "Fix (#12)"), c(2 * m, null as unknown as string), c(3 * m, "m", 1)]), {
    batches: [{ end: 0, pr: false }, { end: 2 * m, pr: true }, { end: 3 * m, pr: true }], viaPr: 2,
  }, "a PR and a merge each start one; a commit with no subject joins");
});

// @req FLOW-8
test("reviewed landings: a PR one always; otherwise an approval after the previous landing and up to its end", () => {
  const b = (end: number, pr = false) => ({ end, pr });
  assert.equal(reviewedBatches([], [5], 0), 0);
  assert.equal(reviewedBatches([b(10, true)], [], 0), 1, "a PR landing needs no approval");
  assert.equal(reviewedBatches([b(10)], [10], 0), 1, "an approval at the landing's last commit counts");
  assert.equal(reviewedBatches([b(10)], [0], 0), 0, "one at the previous landing does not");
  assert.equal(reviewedBatches([b(10)], [11], 0), 0, "nor one after it");
  assert.equal(reviewedBatches([b(10), b(20)], [5], 0), 1, "an approval reviews one landing only");
  assert.equal(reviewedBatches([b(10), b(20)], [5, 15], -Infinity), 2);
  assert.equal(reviewedBatches([b(10)], [-5], -Infinity), 1, "with nothing landed before, any earlier approval counts");
});

// @req FLOW-8
test("a landing is reviewed when it came by merge or PR, or a review agent approved since the previous landing and up to it", () => {
  const db = openStore(":memory:");
  landed(db, "old", NOW - 20 * DAY); // before the range: it bounds the first landing's window
  landed(db, "a", NOW - 6 * DAY); // reviewed: a practice reviewer approved after "old", finishing (last_at) before this
  landed(db, "b", NOW - 5 * DAY); // not reviewed: the only approval since "a" asked for changes
  landed(db, "c", NOW - 4 * DAY, 0, "Add it (#3)"); // a squash-merged PR
  landed(db, "d1", NOW - 3 * DAY);
  landed(db, "d2", NOW - 3 * DAY + 60_000); // one batch with d1: an approval at its last commit counts
  landed(db, "e", NOW - 2 * DAY); // not reviewed: an approval exactly at the previous landing belongs to that one
  landed(db, "f", NOW - DAY, 1); // a merge commit
  review(db, "r0", "code-reviewer", "approve", NOW - 25 * DAY); // before "old": reviews nothing in range
  review(db, "r1", "wit:practice-tests", "approve", NOW - 8 * DAY, NOW - 6 * DAY);
  review(db, "r2", "code-reviewer", "changes-required", NOW - 5 * DAY - 1000);
  review(db, "r3", "dfh-review", "approve", NOW - 4 * DAY - 1000, NOW - 3 * DAY + 60_000);
  review(db, "r4", "security-review", "LGTM", NOW - 3 * DAY + 60_000);
  review(db, "r5", "helper", "approve", NOW - 2 * DAY - 1000); // not a review agent
  review(db, "r6", "code-reviewer", "approve", null); // no time
  review(db, "r7", "code-reviewer", "approve", NOW - 12 * 3_600_000); // after the last landing
  const l = landings(db, NOW - 7 * DAY);
  assert.deepEqual([l.batches, l.reviewedLandings, l.landedReviewedShare], [6, 4, 4 / 6]);
  const first = openStore(":memory:");
  landed(first, "x", NOW - DAY);
  review(first, "r", "code-reviewer", "approve", NOW - 30 * DAY);
  assert.deepEqual([landings(first, NOW - 7 * DAY).reviewedLandings], [1], "no landing before it: any earlier approval counts");
  assert.equal(landings(openStore(":memory:"), NOW - 7 * DAY).landedReviewedShare, null, "nothing landed");
});

// @req FLOW-8
test("the Review stage is graded on landings reviewed by either route; the PR and agent shares are shown but not graded", () => {
  const db = openStore(":memory:");
  landed(db, "a", NOW - 3 * DAY);
  landed(db, "b", NOW - 2 * DAY);
  landed(db, "c", NOW - DAY, 0, "Ship (#9)");
  review(db, "r1", "code-reviewer", "approve", NOW - 3 * DAY - 1000);
  const h = health(db, "7d", NOW, blank());
  const s = stage(h, "review");
  assert.deepEqual(s.metrics.map((m) => [m.id, m.label, m.value, m.target, m.status, m.graded]), [
    ["review.landedReviewed", "Landings reviewed by either route", 2 / 3, "≥ 80%", "warn", undefined],
    ["review.prShare", "Changes landed by merge or PR", 1 / 3, "≥ 80%", "bad", false],
    ["review.agentApproval", "Landings approved by a review agent", 1 / 3, "≥ 80%", "bad", false],
  ]);
  assert.equal(s.status, "warn", "the ungraded shares don't drag the stage down");
  review(db, "r2", "code-reviewer", "approve", NOW - 2 * DAY - 1000);
  assert.equal(stage(health(db, "7d", NOW, blank()), "review").status, "good");
  assert.equal(stage(health(openStore(":memory:"), "7d", NOW, blank()), "review").status, "unknown");
});

// ---------------------------------------------------------------- Build & CI from the local pipeline (QUAL-3)

const LOCAL_HINT = 'From Claude\'s local background runs (no CI data). Turn on GitHub data with "gh": true in .claude/wit.json.';

// @req QUAL-3
test("with no CI data, Build & CI is graded on the local pipeline's failing share, and says where it came from", () => {
  const h = health(openStore(":memory:"), "7d", NOW, blank({ ghOn: false, pipeline: { runs: 10, stopped: 2, failRate: 1 / 8 } }));
  const s = stage(h, "build");
  assert.deepEqual(s.metrics.map((m) => [m.id, m.label, m.value, m.target, m.status]), [["pipeline.failRate", "Background runs failing", 1 / 8, "≤ 5%", "warn"]]);
  assert.deepEqual([s.status, s.hint], ["warn", LOCAL_HINT]);
  // One finished run is enough to grade on.
  const one = stage(health(openStore(":memory:"), "7d", NOW, blank({ ghOn: false, pipeline: { runs: 2, stopped: 1, failRate: 0 } })), "build");
  assert.deepEqual([one.metrics.map((m) => m.id), one.status, one.hint], [["pipeline.failRate"], "good", LOCAL_HINT]);
});

// @req QUAL-3
test("CI data, when there is some, grades Build & CI as before; local runs that were all stopped leave it with no data", () => {
  const ci = stage(health(openStore(":memory:"), "7d", NOW, blank({ dora: { ...blank().dora, ci: { passRate: 0.95, runs: 20 } }, pipeline: { runs: 10, stopped: 0, failRate: 0.5 } })), "build");
  assert.deepEqual([ci.metrics.map((m) => m.id), ci.status, ci.hint], [["ci.passRate"], "good", null]);
  const stopped = stage(health(openStore(":memory:"), "7d", NOW, blank({ ghOn: false, pipeline: { runs: 3, stopped: 3, failRate: null } })), "build");
  assert.deepEqual([stopped.metrics.map((m) => m.id), stopped.status], [["ci.passRate"], "unknown"]);
  assert.match(stopped.hint!, /^Turn on GitHub data/);
});

// @req QUAL-3
test("the health tool grades Build & CI on the project's own background runs when it has no CI data", () => {
  const p = project(tmp(), { db: ":memory:", projectsDir: tmp() });
  const put = p.db.prepare("insert into bg (tool_use_id, session, kind, label, command, started_at, ended_at, status) values (?, 's', 'command', 'Run the tests', 'npm test', ?, ?, ?)");
  const at = Date.now() - 3_600_000;
  put.run("t1", at, at + 60_000, "completed");
  put.run("t2", at + 120_000, at + 180_000, "failed");
  const h = TOOLS.find((t) => t.name === "wit_health")!.run(p, {}, Date.now()) as ReturnType<typeof health>;
  assert.deepEqual(stage(h, "build").metrics.map((m) => [m.id, m.value, m.status]), [["pipeline.failRate", 0.5, "bad"]]);
});
