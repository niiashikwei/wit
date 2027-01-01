// CI delivery analysis, backlog scoring, guardrails and experiments (CI-1, CI-2, CI-3, CI-4, CI-5, QUAL-5, IMPR-2, IMPR-3, QUAL-6, QUAL-7, IMPR-4, IMPR-5, SAVE-3, CI-6).
import assert from "node:assert/strict";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { DEFAULTS, normalise } from "../src/core/config.ts";
import { openStore } from "../src/core/store.ts";
import { ingestCiJobs, stageOf, STAGES } from "../src/collect/ci.ts";
import { ingestGh } from "../src/collect/gh.ts";
import { ciView, criticalPath, criticalPaths, heatMap, type Job, loadJobs, periodKey, rankBottlenecks, type RunPath } from "../src/analyze/ci.ts";
import { flakyTests } from "../src/analyze/pyramid.ts";
import { backlog, checkSmallBatch, ciCandidates, MAX_CHANGED_LINES, RISK, score, scoreOf, techniqueConfidence } from "../src/improve/backlog.ts";
import { type Improvement, type Inputs, rank } from "../src/improve/improvements.ts";
import { coverageHolds, guardrails, snapshotAt, testCountHolds, testsNotWeakened } from "../src/improve/guardrails.ts";
import { decide, experiment, hoursPerWeek, hoursSaved, hoursSince, MIN_RUNS, momentOf, samples } from "../src/improve/experiments.ts";
import { project, TOOLS } from "../src/surfaces/api.ts";
import { renderCi } from "../web/src/views.js";
import { renderDelivery } from "../web/src/code/delivery.js";
import { PICS } from "../web/src/code/pics.js";
import { tmp } from "./sdlc-helpers.ts";

const T0 = Date.parse("2026-11-02T10:00:00Z"); // a Monday
const DAY = 86_400_000;
const sec = (n: number) => n * 1000;
const job = (over: Partial<Job> & Pick<Job, "job" | "startedAt" | "completedAt">): Job => ({
  workflow: "CI", runId: "1", attempt: 1, sha: "abc", stage: over.job, createdAt: T0, conclusion: "success", ...over,
});
const tool = (name: string) => TOOLS.find((t) => t.name === name)!;

function fakeGh(responses: Record<string, unknown>, calls: string[][] = []) {
  return (args: string[]) => {
    calls.push(args);
    const key = Object.keys(responses).find((k) => args.join(" ").includes(k));
    const v = key ? responses[key] : undefined;
    return v === undefined ? null : typeof v === "string" ? v : JSON.stringify(v);
  };
}
const putRun = (db: ReturnType<typeof openStore>, id: string, at: number, ms: number | null, over: { workflow?: string; conclusion?: string; sha?: string; attempt?: number } = {}) =>
  db.prepare("insert into ci_runs (id, workflow, at, duration_ms, conclusion, sha, attempt) values (?, ?, ?, ?, ?, ?, ?)")
    .run(id, over.workflow ?? "CI", at, ms, over.conclusion ?? "success", over.sha ?? null, over.attempt ?? 1);
const apiJob = (id: number, name: string, start: number, end: number | null, created = start) => ({
  id, name, created_at: new Date(created).toISOString(), started_at: new Date(start).toISOString(), completed_at: end == null ? null : new Date(end).toISOString(), conclusion: "success",
});

// @req CI-1
test("each finished run attempt's jobs are fetched once, paged, unfinished jobs left out, failures retried", () => {
  const db = openStore(":memory:");
  putRun(db, "1", T0, 60_000, { attempt: 2 });
  putRun(db, "2", T0 + 1, 60_000);
  putRun(db, "3", T0 + 2, null);
  const page1 = Array.from({ length: 100 }, (_, i) => apiJob(i, `job${i}`, T0, T0 + 1000));
  const calls: string[][] = [];
  const gh = fakeGh({
    "runs/1/attempts/2/jobs?per_page=100&page=1": { total_count: 102, jobs: page1 },
    "runs/1/attempts/2/jobs?per_page=100&page=2": { total_count: 102, jobs: [apiJob(100, "build", T0, T0 + 2000), apiJob(101, "deploy", T0, null), { name: "x" }, { id: 7, started_at: "never" }] },
  }, calls);
  assert.equal(ingestCiJobs(db, gh), 101);
  assert.deepEqual(calls.map((c) => c[1]!.replace("repos/{owner}/{repo}/actions/", "")), [
    "runs/2/attempts/1/jobs?per_page=100&page=1", "runs/1/attempts/2/jobs?per_page=100&page=1", "runs/1/attempts/2/jobs?per_page=100&page=2",
  ]);
  assert.equal(ingestCiJobs(db, gh), 0, "run 1 is read; run 2 failed and is asked again");
  assert.equal(calls.length, 4);
  // An empty page ends the paging; a run with no jobs is still marked read.
  assert.equal(ingestCiJobs(db, fakeGh({ "runs/2/": { jobs: [] } })), 0);
  putRun(db, "4", T0 + 3, 1000);
  db.prepare("update ci_runs set workflow = null where id = '4'").run();
  assert.equal(ingestCiJobs(db, fakeGh({ "runs/4/": { jobs: [{ id: 1, started_at: "2026-11-02T10:00:00Z", completed_at: "2026-11-02T10:00:01Z" }] } })), 1);
  assert.deepEqual(loadJobs(db, 0, T0 + DAY).filter((j) => j.runId === "4").map((j) => [j.workflow, j.job, j.stage, j.conclusion]), [["", "", "other", null]]);
  assert.equal(ingestCiJobs(db, fakeGh({ "runs/2/": "not json" })), 0);
  assert.equal((db.prepare("select count(*) as n from ci_jobs_read").get() as any).n, 3);
  // The GitHub read keeps the attempt and fetches jobs with the same rate limit.
  const db2 = openStore(":memory:");
  const n = ingestGh(db2, "/p", { ...DEFAULTS, gh: true }, T0, (args) =>
    args[0] === "run" ? JSON.stringify([{ databaseId: 9, workflowName: "CI", createdAt: "2026-11-02T10:00:00Z", updatedAt: "2026-11-02T10:05:00Z", status: "completed", conclusion: "success", attempt: 3 }])
      : args[1]?.includes("runs/9/attempts/3") ? JSON.stringify({ total_count: 1, jobs: [apiJob(1, "unit", T0, T0 + 5000)] }) : null);
  assert.equal(n, 2);
  assert.equal((db2.prepare("select attempt from ci_runs").get() as any).attempt, 3);
});

// @req CI-2
test("job names map to standard stages, and the project's ciStages win", () => {
  assert.deepEqual(["Playwright e2e", "integration tests", "eslint", "typecheck", "unit tests", "docker build", "install deps", "release", "codeql", "misc"].map((n) => stageOf(n)),
    ["e2e", "integration", "lint", "typecheck", "unit", "build", "install", "deploy", "security", "other"]);
  assert.equal(stageOf("misc", { misc: "build" }), "build");
  assert.ok(STAGES.includes("queue"));
  assert.deepEqual(normalise({ ciStages: { a: "unit", b: 3, c: "" } }).ciStages, { a: "unit" });
  assert.deepEqual(normalise({ ciStages: ["x"] }).ciStages, {});
  assert.deepEqual(normalise({ experiments: [{ name: "cache", at: "abc", workflow: "CI", metric: "tokens" }, { name: "b", at: "2026-01-01", metric: "ci" }, { name: "", at: "x" }, 4] }).experiments,
    [{ name: "cache", at: "abc", workflow: "CI", metric: "tokens" }, { name: "b", at: "2026-01-01" }]);
});

// @req CI-3
test("the critical path follows the chain a developer waited on, with queue waits", () => {
  const jobs = [
    job({ job: "install", startedAt: T0 + sec(20), completedAt: T0 + sec(80) }),
    job({ job: "lint", startedAt: T0 + sec(81), completedAt: T0 + sec(100) }),
    job({ job: "build", startedAt: T0 + sec(81), completedAt: T0 + sec(201) }),
    job({ job: "unit", startedAt: T0 + sec(241), completedAt: T0 + sec(361) }),
  ];
  const path = criticalPath(jobs);
  assert.equal(path.totalMs, sec(361));
  assert.deepEqual(path.segments.map((s) => [s.stage, s.ms / 1000]), [["queue", 20], ["install", 60], ["build", 120], ["queue", 40], ["unit", 120]]);
  assert.deepEqual(criticalPath([job({ job: "build", startedAt: T0, completedAt: T0 + sec(10) })]).segments.map((s) => s.stage), ["build"]);
  assert.throws(() => criticalPath([]), /at least one job/);
  const paths = criticalPaths([
    job({ job: "build", runId: "2", createdAt: T0 + sec(500), startedAt: T0 + sec(500), completedAt: T0 + sec(560) }),
    job({ job: "build", startedAt: T0, completedAt: T0 + sec(60) }),
    job({ job: "deploy", conclusion: "skipped", startedAt: T0 + sec(60), completedAt: T0 + sec(60) }),
    job({ job: "build", attempt: 2, createdAt: T0 + sec(100), startedAt: T0 + sec(100), completedAt: T0 + sec(150) }),
  ]);
  assert.deepEqual(paths.map((p) => [p.runId, p.attempt]), [["1", 1], ["1", 2], ["2", 1]]);
});

const path = (startedAt: number, segs: [string, number][]): RunPath => ({
  workflow: "CI", runId: String(startedAt), attempt: 1, sha: "x", startedAt,
  totalMs: segs.reduce((a, [, s]) => a + sec(s), 0), segments: segs.map(([stage, s]) => ({ stage, job: stage, ms: sec(s) })),
});

// @req CI-4
test("bottlenecks rank by minutes per week with share and trend", () => {
  const to = T0 + 14 * DAY;
  const ranked = rankBottlenecks([
    path(T0 + DAY, [["unit", 600], ["install", 120], ["lint", 60]]),
    path(T0 + 10 * DAY, [["unit", 600], ["install", 60], ["lint", 120]]),
    path(to + DAY, [["unit", 9999]]),
  ], T0, to);
  assert.equal(rankBottlenecks([path(T0 + 10 * DAY, [["e2e", 60]])], T0, to)[0]!.trend, "rising");
  assert.deepEqual(ranked.map((b) => [b.stage, b.minutesPerWeek, b.trend]), [["unit", 10, "steady"], ["install", 1.5, "falling"], ["lint", 1.5, "rising"]]);
  assert.equal(ranked[0]?.shareOfCriticalPath, 0.769);
  assert.equal(rankBottlenecks([path(T0, [["unit", 0]])], T0, to)[0]?.shareOfCriticalPath, 0);
});

// @req CI-5
test("the heat map has a row per stage, hottest first, and a column per day or week", () => {
  assert.equal(periodKey(Date.parse("2026-11-08T23:00:00Z"), "week"), "2026-11-02");
  assert.equal(periodKey(Date.parse("2026-11-08T23:00:00Z"), "day"), "2026-11-08");
  const h = heatMap([path(T0, [["unit", 600], ["install", 120]]), path(T0 + 7 * DAY, [["unit", 300], ["e2e", 60]])], "week");
  assert.deepEqual([h.periods, h.stages, h.minutes], [["2026-11-02", "2026-11-09"], ["unit", "install", "e2e"], [[10, 5], [2, 0], [0, 1]]]);
  assert.deepEqual(heatMap([path(T0, [["unit", 60]])], "day").periods, ["2026-11-02"]);
});

// @req QUAL-5
test("a test that passed and failed on the same commit and working tree is flaky; without a commit, any two outcomes", () => {
  const r = (key: string, sha: string | null, status: string) => ({ key, sha, status });
  const flaky = flakyTests([
    r("flaky", "a", "passed"), r("flaky", "a", "failed"),
    r("fixed", "a", "failed"), r("fixed", "b", "passed"),
    r("solid", "a", "passed"), r("solid", "a", "skipped"),
    r("old", null, "passed"), r("old", null, "failed"),
    r("mixed", null, "failed"), r("mixed", "c", "passed"),
  ]);
  assert.deepEqual([...flaky].sort(), ["flaky", "old"]);
});

const imp = (over: Partial<Improvement> = {}): Improvement => ({
  id: "a", title: "t", evidence: "e", how: "do it", area: "setup", minutesPerWeek: 10, risk: 0, effortHours: 1, roi: 10, score: 5, link: null, ...over,
});

// @req IMPR-2
test("the backlog score is minutes × confidence ÷ (effort × (1 + risk)); bad inputs throw; every improvement is scored", () => {
  const base = { minutesPerWeek: 60, confidence: 0.5, effortHours: 2, risk: 0 };
  assert.equal(score(base), 15);
  assert.ok(score({ ...base, risk: RISK.testCode }) < score({ ...base, risk: RISK.workflow }));
  assert.ok(score({ ...base, minutesPerWeek: 120 }) > score(base));
  for (const bad of [{ effortHours: 0 }, { confidence: 1.5 }, { confidence: -0.1 }, { risk: -1 }, { minutesPerWeek: -1 }]) assert.throws(() => score({ ...base, ...bad }));
  assert.deepEqual([techniqueConfidence(0, 0), techniqueConfidence(3, 1)], [0.5, 4 / 6]);
  assert.throws(() => techniqueConfidence(-1, 0));
  assert.equal(scoreOf({ minutesPerWeek: 10, risk: 1, effortHours: 0 }), 80);
  assert.equal(scoreOf({ minutesPerWeek: 10, risk: 0, effortHours: 1, confidence: 1, changeRisk: 1 }), 5);
  const cands = ciCandidates([
    { stage: "unit", minutesPerWeek: 30, shareOfCriticalPath: 0.6, trend: "rising" },
    { stage: "docs", minutesPerWeek: 9, shareOfCriticalPath: 0.2, trend: "steady" },
    { stage: "other", minutesPerWeek: 99, shareOfCriticalPath: 0.1, trend: "steady" },
    { stage: "lint", minutesPerWeek: 4, shareOfCriticalPath: 0.1, trend: "steady" },
  ]);
  assert.deepEqual(cands.map((c) => [c.id, c.minutesPerWeek, c.score]), [["ci-unit", 10, 1.67], ["ci-docs", 3, 0.5]]);
  assert.match(cands[0]!.evidence, /60% of the CI critical path, 30 min a week \(rising\)/);
  assert.match(cands[0]!.how, /Shard/);
  assert.match(cands[1]!.how, /parallel/);
  const quiet: Inputs = { weeks: 1, now: T0, hooks: [], rules: [], skills: [], agents: [], tools: [], kpis: { hints: 0, hintsConverted: 0, overrides: 0 }, defined: { hooks: [], skills: [], agents: [] }, lastActivity: null, timingSince: T0 };
  const ranked = rank({ ...quiet, ci: [{ stage: "unit", minutesPerWeek: 300, shareOfCriticalPath: 1, trend: "steady" }] });
  assert.deepEqual(ranked.map((i) => [i.id, typeof i.score]), [["ci-unit", "number"]]);
});

// @req IMPR-3
test("items breaking the small-batch rule are held with why; the rest rank by score, ties by id", () => {
  assert.deepEqual(checkSmallBatch({ changedLines: MAX_CHANGED_LINES + 1, hypothesis: " ", targetMetric: "" }), [
    "estimated 201 changed lines exceeds 200; split it", "missing hypothesis", "missing target metric",
  ]);
  const b = backlog([imp({ id: "b", score: 2 }), imp({ id: "a", score: 2 }), imp({ id: "c", score: 9 }), imp({ id: "big", changedLines: 500 })]);
  assert.deepEqual(b.ranked.map((i) => i.id), ["c", "a", "b"]);
  assert.deepEqual(b.held.map((i) => [i.id, i.problems.length]), [["big", 1]]);
});

const snap = (lines: number | null, branches: number | null, testCount: number | null) => ({ lines, branches, testCount });

// @req QUAL-6
test("a drop of exactly 0.1 points holds from every one-decimal value, and 0.2 never does", () => {
  // The same rounding as a snapshot's percent: a share to one decimal place.
  const pct = (t: number) => Math.round((t / 1000) * 1000) / 10;
  const refused: number[] = [], allowed: number[] = [];
  for (let t = 1; t <= 1000; t++) {
    if (!coverageHolds(snap(pct(t), pct(t), 1), snap(pct(t - 1), pct(t - 1), 1)).every((r) => r.ok)) refused.push(pct(t));
    if (t >= 2 && coverageHolds(snap(pct(t), pct(t), 1), snap(pct(t - 2), pct(t - 2), 1)).some((r) => r.ok)) allowed.push(pct(t));
  }
  assert.deepEqual(refused, [], "a one-step drop is within the tolerance, whatever the starting value");
  assert.deepEqual(allowed, [], "a two-step drop never is");
  assert.deepEqual(coverageHolds(snap(90, 90, 1), snap(89.86, 90.5, 1)).map((r) => r.ok), [false, true], "0.14 points is a drop; a rise holds");
});

// @req QUAL-6
test("coverage may not drop over 0.1 points and tests may not be lost, from the report history", () => {
  assert.deepEqual(coverageHolds(snap(90, 80, 10), snap(89.95, 80.5, 10)).map((r) => r.ok), [true, true]);
  const r = coverageHolds(snap(90, 80, 10), snap(89.8, 79, 10));
  assert.deepEqual(r.map((x) => [x.rule, x.ok]), [["coverage.lines", false], ["coverage.branches", false]]);
  assert.equal(r[0]?.detail, "90% -> 89.8%");
  assert.deepEqual(coverageHolds(snap(null, 80, 1), snap(90, null, 1)), []);
  assert.equal(testCountHolds(snap(0, 0, 100), snap(0, 0, 98))[0]!.ok, false);
  assert.equal(testCountHolds(snap(0, 0, 100), snap(0, 0, 98), 2)[0]!.ok, true);
  assert.deepEqual(testCountHolds(snap(0, 0, null), snap(0, 0, 1)), []);
  const db = openStore(":memory:");
  assert.deepEqual(guardrails(db), { ok: true, before: snap(null, null, null), after: snap(null, null, null), results: [] });
  const report = (path: string, hash: string, at: number, kind: string) => db.prepare("insert into test_reports (path, hash, at, kind) values (?, ?, ?, ?)").run(path, hash, at, kind);
  report("junit.xml", "aaaaaaaaaaaaaaaa", T0, "tests");
  report("junit.xml", "bbbbbbbbbbbbbbbb", T0 + DAY, "tests");
  report("lcov.info", "cccccccccccccccc", T0, "coverage");
  report("lcov.info", "dddddddddddddddd", T0 + DAY, "coverage");
  for (let i = 0; i < 3; i++) db.prepare("insert into test_cases (report, id, name, status, at) values ('junit.xml@aaaaaaaaaaaa', ?, ?, 'passed', ?)").run(`t${i}`, `t${i}`, T0);
  db.prepare("insert into test_cases (report, id, name, status, at) values ('junit.xml@bbbbbbbbbbbb', 't0', 't0', 'passed', ?)").run(T0 + DAY);
  db.prepare("insert into coverage_files (report, file, lines_total, lines_hit, branches_total, branches_hit, at) values ('lcov.info@cccccccccccc', 'a.ts', 10, 9, 0, 0, ?)").run(T0);
  db.prepare("insert into coverage_files (report, file, lines_total, lines_hit, branches_total, branches_hit, at) values ('lcov.info@dddddddddddd', 'a.ts', 10, 9, 4, 2, ?)").run(T0 + DAY);
  const g = guardrails(db, { declaredDuplicates: 1 });
  assert.deepEqual([g.before, g.after], [snap(90, null, 3), snap(90, 50, 1)]);
  assert.equal(g.ok, false);
  assert.deepEqual(g.results.map((x) => [x.rule, x.ok]), [["coverage.lines", true], ["tests.count", false]]);
  assert.deepEqual(snapshotAt({ runs: [], coverage: [] }, T0), snap(null, null, null));
});

// @req QUAL-7
test("skipped tests and removed assertions in test files fail, line by line", () => {
  const diff = [
    "--- a/src/cart.test.ts", "+++ b/src/cart.test.ts", '+  it.skip("totals", () => {', '+  xit("other", () => {});', "-    expect(total).toBe(3);", "+  // a comment",
    "+++ b/tests/test_api.py", '+@pytest.mark.skip(reason="slow")', "-    assert resp.status == 200",
    "+++ b/app/src/test/CartTest.java", "+  @Ignore",
    "+++ b/src/cart.ts", "-  expect(this).isNotATest();", '+  test.skip("not a test file")',
  ].join("\n");
  const results = testsNotWeakened(diff);
  assert.deepEqual(results.map((r) => r.rule), ["tests.not-skipped", "tests.not-skipped", "tests.assertions-kept", "tests.not-skipped", "tests.assertions-kept", "tests.not-skipped"]);
  assert.equal(results[2]?.detail, "src/cart.test.ts: removed expect(total).toBe(3);");
  assert.deepEqual(testsNotWeakened('+++ b/src/a.test.ts\n+  it("new", () => expect(1).toBe(1));'), [{ rule: "tests.not-weakened", ok: true, detail: "no skipped tests or removed assertions" }]);
  assert.equal(guardrails(openStore(":memory:"), { diff }).ok, false);
});

const fast = Array.from({ length: 12 }, (_, i) => 100 + i);
const slow = Array.from({ length: 12 }, (_, i) => 300 + i);

// @req IMPR-4
test("experiments adopt only significant, large-enough gains over 10+ runs a side; worse or a broken guardrail rejects", () => {
  assert.equal(decide(slow.slice(0, MIN_RUNS - 1), fast).kind, "inconclusive");
  const none = decide([], []);
  assert.deepEqual([none.kind, none.reasons, none.before, none.after, none.interval], ["inconclusive", ["need at least 10 runs per side (have 0 and 0)"], 0, 0, null]);
  assert.equal(none.confounders.length, 1, "a before/after comparison always lists that the periods differ");
  const adopted = decide(slow, fast);
  assert.deepEqual([adopted.before, adopted.after], [305.5, 105.5], "means");
  assert.ok(adopted.interval![0] <= -200 && adopted.interval![1] >= -200 && adopted.interval![1] < 0, "the 90% interval holds the change and clears zero");
  assert.equal(decide(slow, fast).kind, "adopt");
  assert.equal(decide(fast, slow).kind, "reject");
  const failed = decide(slow, fast, [{ rule: "coverage.lines", ok: false, detail: "90% -> 80%" }]);
  assert.deepEqual([failed.kind, failed.reasons], ["reject", ["guardrail coverage.lines failed: 90% -> 80%"]]);
  const tiny = Array.from({ length: 12 }, (_, i) => 290 + i);
  assert.equal(decide(slow, tiny).kind, "inconclusive", "10 s faster is under 30 s");
  assert.equal(decide(slow, tiny, [], 0).kind, "inconclusive", "and under 5%");
  assert.equal(decide(fast, fast).kind, "inconclusive");
  // Around a commit or date, from the store.
  const db = openStore(":memory:");
  db.prepare("insert into commits (sha, at, authored_at) values ('cafe1234', ?, ?)").run(T0, T0);
  slow.forEach((s, i) => putRun(db, `b${i}`, T0 - (i + 1) * DAY, s * 1000, { sha: i === 0 ? "beef5678" : "x" }));
  fast.forEach((s, i) => putRun(db, `a${i}`, T0 + i * DAY / 2, s * 1000));
  putRun(db, "fail", T0 + 1, 1, { conclusion: "failure" });
  putRun(db, "other", T0 + 2, 1, { workflow: "docs" });
  assert.equal(momentOf(db, "cafe"), T0);
  assert.equal(momentOf(db, "beef5678"), T0 - DAY);
  assert.equal(momentOf(db, "2026-11-01"), Date.parse("2026-11-01"));
  assert.equal(momentOf(db, "nope"), null);
  const now = T0 + 7 * DAY;
  assert.deepEqual(samples(db, T0, { workflow: "CI" }, now).after.length, 12);
  const e = experiment(db, { name: "cache", at: "cafe", workflow: "CI" }, now);
  assert.deepEqual([e.verdict.kind, e.metric, e.runsPerWeek], ["adopt", "ci", 12]);
  assert.equal(experiment(db, { name: "x", at: "cafe" }, now, () => [{ rule: "r", ok: false, detail: "d" }]).verdict.kind, "reject");
  const unknown = experiment(db, { name: "x", at: "nope" }, now);
  assert.deepEqual([unknown.t, unknown.verdict.reasons], [null, ["unknown commit or date nope"]]);
  db.prepare("insert into usage (session, message_id, at, tokens_in, tokens_out) values ('s1', 'm', ?, 10, 5), ('s2', 'm', ?, 1, 1)").run(T0 - DAY, T0 + DAY);
  const tok = experiment(db, { name: "t", at: "cafe", metric: "tokens" }, now);
  assert.deepEqual([tok.metric, tok.verdict.kind, samples(db, T0, { metric: "tokens" }, now).before], ["tokens", "inconclusive", [15]]);
});

// @req IMPR-5
test("experiments are judged only by the compare engine: the same runs always give the same verdict", () => {
  const noisy = Array.from({ length: 12 }, (_, i) => 280 + ((i * 37) % 50));
  assert.deepEqual(decide(slow, noisy), decide(slow, noisy));
  assert.equal(decide(slow, fast, [], 0).kind, "adopt");
  const spread = Array.from({ length: 12 }, (_, i) => (i % 2 ? 520 : 100));
  assert.equal(decide(slow, spread).kind, "inconclusive", "an interval that spans zero is no proof");
  assert.match(decide(fast, slow).reasons[0]!, /^worse: mean 105.5 -> 305.5 \(90% interval /);
});

// @req SAVE-3
test("developer hours saved count only adopted CI experiments: seconds per run × runs a week since the change", () => {
  const e = (kind: "adopt" | "reject", metric = "ci", t: number | null = T0) => ({ name: "x", at: "x", metric, t, runsPerWeek: 36, verdict: { kind, reasons: [], before: 300, after: 200, interval: [-110, -90], confounders: [] } }) as any;
  assert.equal(hoursPerWeek(e("adopt")), 1);
  assert.equal(hoursPerWeek(e("reject")), 0);
  assert.equal(hoursPerWeek(e("adopt", "tokens")), 0);
  assert.equal(hoursSince(e("adopt"), T0 + 14 * DAY), 2);
  assert.equal(hoursSince(e("adopt", "ci", null), T0 + 14 * DAY), 0);
  assert.equal(hoursSince(e("adopt"), T0 - DAY), 0);
  assert.deepEqual(hoursSaved([e("adopt"), e("reject")], T0 + 7 * DAY), { perWeek: 1, allTime: 1 });
});

// @req CI-6
test("wit_ci and wit_improvements answer through the API, and the Delivery tab shows the CI critical path", () => {
  const root = tmp();
  mkdirSync(join(root, ".claude"));
  writeFileSync(join(root, ".claude", "wit.json"), JSON.stringify({ ciStages: { "my job": "build" }, experiments: [{ name: "cache", at: "2026-11-02" }] }));
  const p = project(root, { db: ":memory:" });
  p.cfg = normalise(JSON.parse('{"ciStages":{"my job":"build"},"experiments":[{"name":"cache","at":"2026-11-02"}]}'));
  const now = T0 + 3 * DAY;
  for (let r = 0; r < 3; r++) {
    const at = T0 + r * DAY;
    putRun(p.db, `r${r}`, at, 600_000);
    p.db.prepare("insert into ci_jobs (run_id, attempt, job_id, name, created_at, started_at, completed_at, conclusion) values (?, 1, '1', 'my job', ?, ?, ?, 'success'), (?, 1, '2', 'unit tests', ?, ?, ?, 'success')")
      .run(`r${r}`, at, at + 60_000, at + 360_000, `r${r}`, at, at + 360_000, at + 3_600_000);
  }
  assert.equal(loadJobs(p.db, 0, now, p.cfg.ciStages)[0]!.stage, "build");
  const ci = tool("wit_ci").run(p, { range: "7d" }, now) as any;
  assert.equal(ci.runs, 3);
  assert.equal(ci.medianPathMs, 3_600_000);
  assert.deepEqual(ci.bottlenecks.map((b: any) => b.stage), ["unit", "build", "queue"]);
  assert.equal(ci.recentRuns[0].criticalPath.length, 3);
  assert.equal(ci.heatmap.periods.length, 3);
  assert.equal(ciView(p.db, "all", now).runs, 3);
  const imp = tool("wit_improvements").run(p, { around: "2026-11-03", workflow: "CI", metric: "tokens", diff: "+++ b/a.test.ts\n+it.skip(\"x\")", declaredDuplicates: 1 }, now) as any;
  assert.ok(imp.backlog.ranked.some((i: any) => i.id === "ci-unit"));
  assert.equal(imp.guardrails.ok, false);
  assert.deepEqual(imp.experiments.map((e: any) => [e.name, e.metric, e.workflow ?? null]), [["cache", "ci", null], ["around 2026-11-03", "tokens", "CI"]]);
  assert.deepEqual(imp.savings.developerHours, { perWeek: 0, allTime: 0 });
  assert.ok("tokens" in imp.savings);
  assert.equal((tool("wit_improvements").run(p, { around: "2026-11-03" }, now) as any).experiments[1].metric, "ci");
  const plain = tool("wit_improvements").run(p, {}, now) as any;
  assert.equal(plain.experiments.length, 1);
  // Code › Delivery reads wit_ci and shows the path and bottlenecks (FLOW-14).
  assert.ok(PICS.code.find((p: { key: string }) => p.key === "delivery")!.tools.includes("wit_ci"));
  const html = renderCi(ci);
  for (const s of ["CI critical path", "Median critical path", "unit", "t-warn", "min/wk"]) assert.ok(html.includes(s), s);
  assert.equal(renderCi(null), "");
  assert.ok(renderCi({ runs: 0 }).includes('"gh": true'));
  assert.ok(renderCi({ ...ci, bottlenecks: [{ stage: "e2e", minutesPerWeek: 1, shareOfCriticalPath: 1, trend: "rising" }] }).includes("var(--s8)"));
  assert.ok(renderDelivery({ wit_dora: null, wit_ci: ci }, "").includes("Loading…"));
});

// @req CI-5
test("Flow's CI section draws the heat map: a row per stage, hottest first, a column per day, each cell's minutes written in it (never colour alone)", () => {
  const heat = { granularity: "day", periods: ["2026-11-02", "2026-11-03"], stages: ["e2e", "unit"], minutes: [[12.5, 0], [3, 1.5]] };
  const base = { runs: 2, medianPathMs: 60_000, bottlenecks: [], paths: [] };
  const html = renderCi({ ...base, heatmap: heat });
  assert.match(html, /<caption[^>]*>Critical-path minutes per stage and day<\/caption>/);
  assert.match(html, /<th scope="col">11-02<\/th><th scope="col">11-03<\/th>/);
  // Rows in the payload's order (hottest first); each cell says its minutes, an empty cell says 0.
  assert.match(html, /<th scope="row">e2e<\/th><td class="heat"[^>]*>12.5<\/td><td class="heat"[^>]*>0<\/td>[\s\S]*<th scope="row">unit<\/th><td class="heat"[^>]*>3<\/td><td class="heat"[^>]*>1.5<\/td>/);
  // The hottest cell is the deepest; shade scales with minutes.
  assert.ok(html.includes('style="--heat:1"'));
  assert.ok(html.includes('style="--heat:0"'));
  assert.ok(html.includes('style="--heat:0.24"'));
  // Weekly maps label their columns as weeks starting Monday.
  assert.match(renderCi({ ...base, heatmap: { ...heat, granularity: "week" } }), /Critical-path minutes per stage and week \(starting Monday\)/);
  // A day with no critical-path minutes at all shades nothing.
  assert.ok(renderCi({ ...base, heatmap: { ...heat, minutes: [[0, 0], [0, 0]] } }).includes('<td class="heat" style="--heat:0">0</td>'));
  // No heat map (no periods) draws none.
  assert.ok(!renderCi({ ...base, heatmap: { granularity: "day", periods: [], stages: [], minutes: [] } }).includes("Critical-path minutes per stage"));
  assert.ok(!renderCi(base).includes("Critical-path minutes per stage"));
});
