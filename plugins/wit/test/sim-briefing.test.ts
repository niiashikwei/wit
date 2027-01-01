// The briefing seeds (DEF-6 for 2.16's OVER-1): the mockups' acme-api (docs/mockups/2.16/data.mjs) as
// declared truth. Each expectation is written by hand from the mockups' worked figures; the briefing's
// rules (test/sim/briefing-truth.ts, the plan's, never Wit's code) must give the same order and values
// from the seed's declarations, the seed must hold its reconciliations, and its git scenario must build
// into a repository that matches it. Wit's wit_briefing is checked against the same truth in slice 1.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import test from "node:test";
import { runGit } from "./sim/build/fastimport.ts";
import { buildCached } from "./sim/build/scenario.ts";
import {
  type BriefingInputs, briefingTruth, changedCovered, ciWindow, commitsIn, criticalPath, type CiRun, DEFAULT_RATE, deploys, effortLabel, expectedOf,
  type Item, lineRates, minutesToMonth, percentile, rangeCommits, rateOf, weekToMonth,
} from "./sim/briefing-truth.ts";
import { at, briefingGoalsScenario, briefingScenario, busyInputs, defaultsInputs, goalsInputs, HEAD, NEEDED_FIX, switchesInputs } from "./sim/scenarios/briefing.ts";
import { DAY, HOUR, MIN, NOW } from "./sim/time.ts";
import { failing } from "./sim/truth.ts";

/** An item as the hand-written expectations give it: id, tier, value low–high, confidence, expected, basis, band, effort, undo. */
const row = (x: Item) => [x.id, x.tier, x.valueUsdMonth && [x.valueUsdMonth.low, x.valueUsdMonth.high], x.confidence === null ? null : Math.round(x.confidence * 100) / 100, x.expectedUsdMonth, x.basis, x.band, x.effort, x.undo];

/** The mockups' briefing (data.mjs BRIEF), in order. */
const BUSY = [
  ["waiting:s-billing-retries", 1, null, null, null, null, null, null, null],
  ["ci-main:CI", 1, null, null, null, null, null, null, null],
  ["ci-e2e", 2, [534, 534], 0.5, 267, "time", null, "up to a day", "revert the CI config"],
  ["slow-hook-coverage-gate.sh", 2, [260, 260], 0.5, 130, "time", null, "up to a day", "revert the hook"],
  ["agent-model-Explore", 2, [69, 121], 0.72, 68, "tokens", null, "up to an hour", "undo any time (Apply's own undo)"],
  ["hotspot:billing/webhooks.ts", 2, null, null, null, null, "bad", null, null],
  ["dora.changeFailureRate", 2, null, null, null, null, "warn", null, null],
  ["cost.estimated", 2, null, null, null, null, "warn", null, null],
  ["remove:unused-skills", 2, null, 0.9, null, null, null, "a minute", "restore from git"],
  ["success-check", 2, null, 0.7, null, null, null, "up to an hour", "nothing to undo"],
  ["try:typescript-language-server", 2, null, 0.4, null, null, null, "a minute", "remove one MCP entry"],
];

// @req DEF-6
test("the briefing's rules, as the plan states them: effort buckets, nearest-rank percentiles, a run's critical path with its queue, the rate in use, and the conversions to dollars a month", () => {
  assert.deepEqual([0.02, 0.01, 0.1, 1, 1.5, 8, 9, 24, 30].map(effortLabel), ["a minute", "up to a minute", "up to an hour", "an hour", "up to a day", "a day", "up to days", "days", "up to days"]);
  assert.deepEqual([percentile([4, 1, 3, 2], 0.5), percentile([1, 2, 3], 0.5), percentile([], 0.5), percentile([1, 2, 3, 4, 5], 0.95)], [2, 2, null, 5]);
  const run = (jobs: CiRun["jobs"]): CiRun => ({ workflow: "CI", event: "push", branch: "main", sha: null, at: NOW, conclusion: "success", jobs });
  assert.deepEqual(criticalPath(run([{ name: "b", stage: "build", start: 1, end: 3 }, { name: "t", stage: "test", start: 4, end: 9 }, { name: "l", stage: "lint", start: 1, end: 2 }])), { test: 5, queue: 2, build: 2 }, "a wait before the first job and between jobs is queue; a job beside the path is not on it");
  assert.deepEqual(criticalPath(run([{ name: "a", stage: "a", start: 0, end: 3 }, { name: "b", stage: "b", start: 0, end: 5 }])), { b: 5 }, "side by side from the start: the longest alone");
  const runs = [{ ...run([{ name: "x", stage: "x", start: 0, end: 7 }]), at: NOW - DAY }, { ...run([{ name: "x", stage: "x", start: 1, end: 4 }]), at: NOW - 8 * DAY }, { ...run([]), at: NOW }];
  const w = ciWindow(runs, NOW - 14 * DAY, NOW);
  assert.deepEqual([w.runs, w.runsPerWeek, w.meanCriticalPath, w.stages], [2, 1, 5.5, { x: 5, queue: 0.5 }], "two weeks: minutes a week, queue apart; a run at the window's end is outside it");
  assert.equal(ciWindow(runs, NOW - 2 * DAY, NOW).runsPerWeek, 1, "a window under a week counts as a week");
  assert.equal(ciWindow([], NOW - DAY, NOW).meanCriticalPath, 0);
  const inputs = (rate: BriefingInputs["rate"]) => ({ ...busyInputs, rate });
  assert.deepEqual([rateOf(inputs({})), rateOf(inputs({ machine: 80 })), rateOf(inputs({ machine: 80, project: 150 }))], [{ usdPerHour: DEFAULT_RATE, isDefault: true }, { usdPerHour: 80, isDefault: false }, { usdPerHour: 150, isDefault: false }], "a project's rate overrides the machine's");
  assert.deepEqual([minutesToMonth(74, 100), minutesToMonth(36, 100), weekToMonth(16), weekToMonth(28), expectedOf({ low: 69, high: 121 }, 0.72)], [534, 260, 69, 121, 68], "whole dollars a month first, then the midpoint × how sure");
  const rate150 = briefingTruth(briefingScenario, inputs({ project: 150 }), NOW).items.find((x) => x.id === "ci-e2e")!;
  assert.deepEqual(rate150.valueUsdMonth, { low: 801, high: 801 }, "your time follows the rate in use");
});

// @req DEF-6
test("the busy seed's briefing is the mockups': 2 critical in rule order, 3 priced by expected value ($465: $397 of your time + $68 of tokens), then the 6 unpriced by band and then how sure; the Keep apart at ≈$40; Also flagged from below the top 5", () => {
  const b = briefingTruth(briefingScenario, busyInputs, NOW);
  assert.deepEqual(b.items.map(row), BUSY);
  assert.deepEqual(b.items.map((x) => x.rule), ["waiting", "ci-main", "value", "value", "value", "unpriced", "unpriced", "unpriced", "unpriced", "unpriced", "unpriced"]);
  assert.deepEqual(b.totals, { critical: 2, priced: 3, expectedUsdMonth: 465, timeUsd: 397, tokenUsd: 68, unpriced: 6, minutesPerWeek: 110, expectedMinutesPerWeek: 55 });
  assert.deepEqual(b.keep, { id: "keep:context7", valueUsdMonth: 57, grade: "B", expectedUsdMonth: 40 });
  assert.deepEqual(b.flagged, ["hotspot:billing/webhooks.ts", "dora.changeFailureRate", "cost.estimated"]);
  assert.deepEqual(b.notRanked, ["ast-grep MCP: day 4 of 14"], "a running trial isn't ranked; a finished one isn't named");
  // One item, one row: the never-loaded skill's improvement is shown once, as Discover's Drop.
  assert.ok(!b.items.some((x) => x.id === "unused-skills"));
  // Build & CI is bad only because CI on main fails: rule 5 adds nothing.
  assert.ok(!b.items.some((x) => x.id.startsWith("health:")));
  // Tier 1 comes first, and expected value orders the priced.
  assert.ok(b.items.every((x, k) => k === 0 || b.items[k - 1]!.tier <= x.tier));
  const priced = b.items.filter((x) => x.expectedUsdMonth !== null);
  assert.ok(priced.every((x, k) => k === 0 || priced[k - 1]!.expectedUsdMonth! >= x.expectedUsdMonth!));
});

// @req DEF-6 OVER-1
test("two switches move the same prompts: both are ranked with their value, and the value a month counts the one worth most", () => {
  const b = briefingTruth(briefingScenario, switchesInputs, NOW);
  assert.deepEqual(b.items.filter((x) => x.expectedUsdMonth !== null).map((x) => [x.id, x.expectedUsdMonth, x.insteadOf]), [
    ["ci-e2e", 267, null], ["slow-hook-coverage-gate.sh", 130, null], ["switch:gemini", 77, null], ["agent-model-Explore", 68, null], ["switch:codex", 64, "switch:gemini"],
  ]);
  assert.deepEqual([b.totals.priced, b.totals.expectedUsdMonth, b.totals.timeUsd, b.totals.tokenUsd], [5, 542, 397, 145], "465 + 77, not 64 more");
});

// @req DEF-6
test("a missed target from a goals file is critical, third after the waiting session and CI, and its bad stage adds nothing; a missed default target ranks in tier 2, unpriced, by its band", () => {
  const goals = briefingTruth(briefingGoalsScenario, goalsInputs, NOW);
  assert.deepEqual(goals.items.map((x) => x.id), [BUSY[0]![0], BUSY[1]![0], "target:cache_hit", ...BUSY.slice(2).map((r) => r[0])]);
  assert.deepEqual([goals.items[2]!.tier, goals.items[2]!.rule, goals.totals.critical], [1, "target", 3]);
  const defaults = briefingTruth(briefingScenario, defaultsInputs, NOW);
  const ids = BUSY.map((r) => r[0]);
  assert.deepEqual(defaults.items.map((x) => x.id), [...ids.slice(0, 6), "target:tool_errors", ...ids.slice(6)], "after the bad hotspot, and before the other warn flags by the plan's input order");
  assert.deepEqual(row(defaults.items[6]!), ["target:tool_errors", 2, null, null, null, null, "warn", null, null]);
  assert.equal(defaults.totals.critical, 2);
  // Without CI's failure, failing tests at HEAD are rule 2; a broken guardrail is rule 3; a bad stage of its own is rule 5.
  const quiet: BriefingInputs = { ...busyInputs, waiting: [], ci: busyInputs.ci.filter((r) => r.event !== "push"), guardrails: [{ id: "tests.count", ok: false }], health: [{ stage: "Deploy", band: "bad" }] };
  assert.deepEqual(briefingTruth(briefingScenario, quiet, NOW).items.slice(0, 3).map((x) => [x.id, x.rule]), [["tests-main", "ci-main"], ["guardrail:tests.count", "guardrail"], ["health:Deploy", "health"]]);
});

// @req DEF-6
test("the busy seed holds together: the Timeline reaches the waiting point, CI's critical path adds up (and its 7 days differ from its 30), the Local pipeline and Machine are two sets, the Keep's tool arrived and was used in range, the benchmark round came after tagging", () => {
  const i = busyInputs;
  const ask = i.waiting[0]!;
  const last = Math.max(...i.timeline.map((e) => e.at));
  assert.ok(last >= ask.askAt && last <= NOW, "the Timeline ends at or after the waiting point");
  assert.equal(Math.max(...i.timeline.filter((e) => e.session === ask.session).map((e) => e.at)), ask.askAt, "the waiting session has done nothing since its ask");
  const month = ciWindow(i.ci, NOW - 30 * DAY, NOW);
  assert.deepEqual([month.runs, Math.round(month.runsPerWeek), Math.round(month.meanCriticalPath)], [141, 33, 15]);
  assert.deepEqual(Object.fromEntries(Object.entries(month.stages).map(([s, m]) => [s, Math.round(m)])), { queue: 33, build: 110, unit: 92, lint: 62, e2e: 198 });
  const sum = Object.values(month.stages).reduce((n, m) => n + m, 0);
  assert.ok(Math.abs(month.meanCriticalPath * month.runsPerWeek - sum) < 1e-9, "mean critical path × runs a week = the stages' minutes, queue included");
  const week = ciWindow(i.ci, NOW - 7 * DAY, NOW);
  assert.deepEqual(week.stages, { e2e: 222 }, "in the last 7 days e2e alone is the critical path");
  assert.notEqual(Math.round(month.stages.e2e!), Math.round(week.stages.e2e!));
  const mainRuns = i.ci.filter((r) => r.event === "push" && r.branch === "main");
  assert.deepEqual(mainRuns.filter((r) => r.conclusion === "failure").map((r) => r.sha), ["a6f3d22", "c4e91a2", "d3a7f19", "e58b2c4"]);
  assert.equal(mainRuns.filter((r) => r.conclusion === "success").at(-1)!.sha, "b71f09d", "the last green run on main, before c4e91a2");
  const pipe = i.pipeline.reduce((t, p) => [t[0]! + p.runs, t[1]! + p.failed, t[2]! + p.stopped], [0, 0, 0]);
  const mach = i.machine.reduce((t, m) => [t[0]! + m.runs, t[1]! + m.failed], [0, 0]);
  assert.deepEqual([pipe, Math.round((pipe[1]! / pipe[0]!) * 100), mach, Math.round((mach[1]! / mach[0]!) * 100)], [[146, 17, 4], 12, [214, 39], 18]);
  assert.notEqual(pipe[0], mach[0], "two sets, never claimed to sum or to equal");
  const keep = i.discover.find((r) => r.kind === "keep")!;
  assert.ok(keep.arrivedAt! > NOW - 30 * DAY && keep.lastUsedAt! > NOW - 7 * DAY && keep.lastUsedAt! <= NOW, "it arrived in the range and was used in the last week");
  assert.ok(i.bench.rounds.every((r) => r.at > i.bench.taggingFrom));
  const gate = i.hooks.find((h) => h.name === "coverage-gate.sh")!.runs;
  assert.deepEqual([gate.filter((r) => r.at > NOW - 30 * DAY).length, gate.filter((r) => r.at > NOW - 7 * DAY).length], [262, 61]);
});

// @req DEF-6
test("the busy seed's git: 262 commits in 30 days and 64 in v3.14.0..HEAD, 18 deploys (2 needed a fix), billing/webhooks.ts in 9 of them and 1 in the range, Recent deploys' files and changed lines covered, HEAD's coverage under 100%, the strip's markers", () => {
  const s = briefingScenario;
  assert.deepEqual([commitsIn(s, NOW - 30 * DAY, NOW), rangeCommits(s, "4a88b13", HEAD).length], [262, 64], "the 30-day window has its own count");
  const all = deploys(s);
  const month = all.filter((d) => d.step.at > NOW - 30 * DAY);
  assert.equal(month.length, 18);
  const fixes = Object.entries(NEEDED_FIX).map(([bad, fix]) => (all.find((d) => d.tag === fix)!.step.at - all.find((d) => d.tag === bad)!.step.at) / HOUR);
  assert.deepEqual([fixes, Math.round((2 / 18) * 100)], [[6.5, 3.5], 11]);
  const hot = month.filter((d) => d.files.includes("billing/webhooks.ts")).map((d) => d.tag);
  assert.equal(hot.length, 9);
  assert.ok(Object.keys(NEEDED_FIX).every((t) => hot.includes(t)), "both deploys that needed a fix touched it");
  const recent = all.slice(-5).reverse();
  assert.deepEqual(recent.map((d) => [d.tag, d.files.length]), [["v3.14.4", 3], ["v3.14.3", 14], ["v3.14.2", 2], ["v3.14.1", 1], ["v3.14.0", 23]]);
  assert.equal(recent.filter((d) => d.files.includes("billing/webhooks.ts")).length, 1, "History's hotspot count is the Recent deploys rows whose files include it");
  const rates = lineRates(s);
  assert.equal(Math.round(rates.total! * 1000) / 10, 96.8);
  const covered = recent.map((d) => {
    const changed = busyInputs.changed[d.tag]!;
    assert.ok(Object.keys(changed).every((f) => d.files.includes(f)), `${d.tag}'s changed files are its own`);
    return Math.round(changedCovered(changed, rates.files) * 100);
  });
  assert.deepEqual(covered, [100, 92, 100, 100, 74]);
  assert.ok(rates.total! < 1, "HEAD's line coverage is under 100% when a deploy's changed lines are");
  const worst = (tag: string) => Math.max(...all.find((d) => d.tag === tag)!.files.flatMap((f) => (f in busyInputs.crap ? [busyInputs.crap[f]!] : [])));
  assert.deepEqual(recent.map((d) => worst(d.tag)), [26, 22, 4, 26, 48], "one CRAP score per file across the rows");
  // The strip's markers (asserted against History once 2.13's strip exists): every deploy in the range, its own start included; the failed CI runs before the waiting ones; the commits waiting up to HEAD.
  const kinds = (k: string) => busyInputs.strip.markers.filter((m) => m.kind === k).map((m) => m.step);
  assert.deepEqual(kinds("deploy"), recent.map((d) => d.step.id));
  assert.deepEqual(kinds("waiting"), rangeCommits(s, "c4e91a2", HEAD).map((c) => c.id).reverse());
  assert.deepEqual(kinds("ci"), ["c4e91a2", "a6f3d22"]);
  assert.deepEqual([failing(s)["c4e91a2"], failing(s)[HEAD]], [3, 3]);
});

// @req DEF-6
test("the briefing seeds build into repositories that match them: HEAD f90c6d1's commit, the release tags, the range's commits, the test and coverage reports at HEAD, and the goals file only where it is declared", () => {
  const b = buildCached(briefingScenario);
  const git = (...args: string[]) => runGit(b.dir, args).trim();
  assert.equal(git("rev-parse", "HEAD"), b.shas[HEAD]);
  assert.equal(git("log", "-1", "--format=%s"), "docs: webhook retry notes");
  assert.equal(git("tag", "--list", "v*").split("\n").length, 19);
  assert.equal(git("rev-list", "--count", "v3.14.0..HEAD"), "64");
  const times = git("log", "--format=%ct").split("\n").map(Number);
  assert.equal(times.filter((t) => t * 1000 > NOW - 30 * DAY).length, 262);
  const junit = readFileSync(join(b.dir, "junit.xml"), "utf8");
  assert.match(junit, /<!-- junit-f90c6d1 -->/);
  assert.match(junit, /tests="419" failures="3"/);
  assert.match(readFileSync(join(b.dir, "coverage/lcov.info"), "utf8"), /SF:billing\/webhooks\.ts\n(?:DA:\d+,\d\n){200}LF:200\nLH:140\n/);
  assert.throws(() => git("cat-file", "-e", "HEAD:.claude/wit/goals.yml"));
  const g = buildCached(briefingGoalsScenario);
  assert.equal(runGit(g.dir, ["show", "HEAD:.claude/wit/goals.yml"]), "cache_hit: 0.95\n");
  assert.equal(at(22, 22, 14), NOW);
  assert.equal(at(22, 22, 0), NOW - 14 * MIN);
});
