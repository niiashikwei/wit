// Wit's briefing against the slice 0 seeds' truth (OVER-1, DEF-6). Each seed's git history is built and
// read into a store with its test reports, CI runs and priced replies, and wit_briefing's own reads of
// that store (CI on main, local tests on main, DORA, spend over two 30-day windows) give those sources.
// The inputs the sim can't build into a store yet are turned into the answers the other tools give
// (hooks through Improvements' own slow-hook rule, CI improvements through its critical paths,
// bottlenecks and candidates, the rest field by field). Ranked by briefingOf, they must give
// briefingTruth's order and values: ids, tiers, dollars, confidence, expected value, basis, band,
// effort and undo, the totals, the Keep, the flagged and what can't be ranked, and the cross-tab flags'
// and CI on main's own sentences.
import assert from "node:assert/strict";
import { cpSync, rmSync } from "node:fs";
import { join } from "node:path";
import type { DatabaseSync } from "node:sqlite";
import test from "node:test";
import { dora } from "../src/analyze/dora.ts";
import { deployFor, ingestGit, readRefs } from "../src/collect/git.ts";
import { ingestReports } from "../src/collect/testreports.ts";
import { loadConfig, type WitConfig } from "../src/core/config.ts";
import { openStore } from "../src/core/store.ts";
import { ciMain, spendWindows, testsOnMain } from "../src/surfaces/briefing.ts";
import { runGit } from "./sim/build/fastimport.ts";
import { buildCached, writeReport } from "./sim/build/scenario.ts";
import { tmp } from "./sdlc-helpers.ts";
import { type BriefingSources, briefingOf, type Rates } from "../src/analyze/briefing.ts";
import { criticalPaths, type Job, rankBottlenecks } from "../src/analyze/ci.ts";
import { percentile } from "../src/analyze/metrics.ts";
import { ciCandidates } from "../src/improve/backlog.ts";
import { rank } from "../src/improve/improvements.ts";
import { type BriefingInputs, briefingTruth } from "./sim/briefing-truth.ts";
import type { Scenario } from "./sim/scenario-types.ts";
import { briefingGoalsScenario, briefingScenario, busyInputs, defaultsInputs, goalsInputs, switchesInputs } from "./sim/scenarios/briefing.ts";
import { DAY, MIN, NOW } from "./sim/time.ts";
import { failing, firstParents } from "./sim/truth.ts";

const WEEK = 7 * DAY;
/** wit_health's stage keys by label. */
const STAGE: Record<string, string> = { Plan: "plan", Code: "code", Review: "review", Test: "test", "Build & CI": "build", Deploy: "deploy", Operate: "operate", "AI efficiency": "ai" };
/** The metric a declared target grades, as wit_targets and wit_health name it. */
const metricOf = (target: string) => `metric.${target}`;

/** The metric that makes a stage bad, as wit_health names it: a target's own, CI on main's pass rate, failing tests' share, else one of the stage's own. */
const badMetric = (stage: string, because?: string) =>
  because?.startsWith("target:") ? metricOf(because.slice(7)) : because?.startsWith("ci-main:") ? "ci.passRate" : because === "tests-main" ? "tests.failingShare" : `${STAGE[stage]}.metric`;

/**
 * A seed read into a store as Wit reads a project: its git history, each test and coverage report at
 * its own commit, then the CI runs (with their jobs) and the priced replies its declarations give.
 */
function storeOf(s: Scenario, i: BriefingInputs): { db: DatabaseSync; cfg: WitConfig; sha: (id: string) => string } {
  const built = buildCached(s);
  const dir = join(tmp("wit-brief-truth-"), "repo");
  cpSync(built.dir, dir, { recursive: true });
  const db = openStore(":memory:");
  const cfg = deployFor(loadConfig(dir), readRefs(dir), undefined);
  ingestGit(db, dir, cfg);
  for (const st of s.steps)
    for (const r of st.reports ?? []) {
      runGit(dir, ["-c", "advice.detachedHead=false", "checkout", "-q", "-f", "--detach", built.shas[st.id]!]);
      writeReport(dir, r);
      ingestReports(db, dir, cfg);
    }
  rmSync(dir, { recursive: true, force: true });
  const run = db.prepare("insert into ci_runs (id, workflow, at, duration_ms, conclusion, sha, branch, event) values (?, ?, ?, ?, ?, ?, ?, ?)");
  const job = db.prepare("insert into ci_jobs (run_id, attempt, job_id, name, created_at, started_at, completed_at, conclusion) values (?, 1, ?, ?, ?, ?, ?, ?)");
  i.ci.forEach((r, k) => {
    const end = Math.max(r.at, ...r.jobs.map((j) => r.at + j.end * MIN));
    run.run(String(k), r.workflow, r.at, end - r.at, r.conclusion, r.sha && built.shas[r.sha]!, r.branch, r.event);
    r.jobs.forEach((j, n) => job.run(String(k), `${k}.${n}`, j.name, r.at, r.at + j.start * MIN, r.at + j.end * MIN, "success"));
  });
  const reply = db.prepare("insert into usage (session, message_id, at, model, tokens_in) values ('s', ?, ?, ?, ?)");
  i.spend.forEach((u, k) => reply.run(`m${k}`, u.at, u.model, u.tokensIn));
  return { db, cfg, sha: (id) => built.shas[id]! };
}

/** A seed's declarations as the answers wit_briefing reads: its own reads of the store, the rest as the other tools give them. */
function sourcesOf(s: Scenario, i: BriefingInputs, now: number): { sources: BriefingSources; rates: Rates; sha: (id: string) => string } {
  const { db, cfg, sha } = storeOf(s, i);
  // Improvements: the real rules, over the last 7 days (weeks = 1).
  const week = (runs: { at: number; ms: number }[]) => runs.filter((r) => r.at >= now - WEEK && r.at <= now).map((r) => r.ms);
  const hooks = i.hooks.map((h) => {
    const ms = week(h.runs);
    return { name: h.name, event: h.event, runs: ms.length, p50: percentile(ms, 50), p95: percentile(ms, 95), totalMs: ms.reduce((a, b) => a + b, 0), outcomes: {}, lastAt: null };
  });
  const slow = rank({ weeks: 1, now, hooks, rules: [], skills: [], agents: [], tools: [], kpis: { hints: 0, hintsConverted: 0, overrides: 0 }, defined: { hooks: [], skills: [], agents: [] }, lastActivity: now, timingSince: 0 })
    .filter((x) => x.id.startsWith("slow-hook-"));
  const jobs: Job[] = i.ci.flatMap((r, k) =>
    r.jobs.map((j) => ({ workflow: r.workflow, runId: String(k), attempt: 1, sha: r.sha, job: j.name, stage: j.stage, createdAt: r.at, startedAt: r.at + j.start * MIN, completedAt: r.at + j.end * MIN, conclusion: r.conclusion })),
  );
  const ci = ciCandidates(rankBottlenecks(criticalPaths(jobs), now - WEEK, now));
  const improvements = [...slow, ...ci, ...i.improvements.map((x) => ({ ...x, evidence: "", how: "", link: null }))];

  const head = s.steps.filter((st) => (st.branch ?? "main") === (s.head ?? "main")).at(-1)!;
  const d = dora(db, "30d", now, cfg);

  const targets = i.targets.missed.map((t) => ({ id: t.id, label: t.title, status: "missed", metric: { id: metricOf(t.id) }, value: null, target: 1, unit: "pct" }));
  const health = i.health.map((h) => ({
    key: STAGE[h.stage]!, label: h.stage, status: h.band,
    metrics: h.band === "bad" ? [{ id: badMetric(h.stage, h.because), label: h.stage, status: "bad" }] : [],
  }));
  const flag = (src: string) => i.flags.find((f) => f.source === src);
  const hotspot = flag("code");
  const sources: BriefingSources = {
    range: "30d",
    status: { waiting: i.waiting.map((w) => ({ session: w.session, title: w.title, kind: "command", text: w.command, since: w.askAt })) },
    health: { stages: health },
    targets: { from: i.targets.from === "goals" ? ".claude/wit/goals.yml" : null, targets },
    improvements,
    actions: i.actions.map((a) => ({
      id: a.id, kind: a.id.startsWith("agent-model-") ? "agent-model" : "practice", what: a.title, why: "", confidence: a.confidence, effortHours: a.effortHours, status: "suggested",
      impact: a.usdPerWeek ? { unit: "usd" as const, ...a.usdPerWeek } : { unit: "points" as const, low: a.points!, high: a.points! },
      do: a.undo === "nothing to undo" ? "practise" : "apply",
    })),
    discover: {
      recommendations: i.discover.map((r) => ({
        id: r.id, kind: r.kind, title: r.title, why: "", toolId: r.id.slice(r.id.indexOf(":") + 1), listing: null, evidence: { grade: r.grade },
        switching: { effort: r.effort === "a minute" ? "minute" : "hour", undo: [r.undo] }, value: { monthly: r.valueMonthly }, trial: null,
      })),
      trials: i.trials.filter((t) => t.verdict === undefined).map((t, k) => ({ id: k + 1, name: t.tool, startedAt: t.startedAt, status: t.ready ? "ready" : "running" })),
    },
    guardrails: { results: i.guardrails.map((g) => ({ rule: g.id, ok: g.ok, detail: "" })), sha: sha(head.id) },
    tests: testsOnMain(db),
    ciMain: ciMain(db, cfg.ciStages),
    dora: { failureRate: d.failureRate, deploys: d.deploys },
    cost: spendWindows(db, now),
    code: { changeRisk: { worst: hotspot ? [{ path: hotspot.id.slice("hotspot:".length), score: i.crap[hotspot.id.slice("hotspot:".length)]! }] : [] }, cycles: 0, ruleBreaks: 0 },
  };
  return { sources, rates: { developerHourUsd: i.rate.machine ?? null, projectUsd: i.rate.project ?? null }, sha };
}

const row = (x: { id: string; tier: number; valueUsdMonth: { low: number; high: number } | null; confidence: number | null; expectedUsdMonth: number | null; band: string | null; effort: string | null; undo: string | null }) =>
  [x.id, x.tier, x.valueUsdMonth && [x.valueUsdMonth.low, x.valueUsdMonth.high], x.confidence === null ? null : Math.round(x.confidence * 100) / 100, x.expectedUsdMonth, x.band, x.effort, x.undo];

for (const [name, s, inputs] of [["busy", briefingScenario, busyInputs], ["goals", briefingGoalsScenario, goalsInputs], ["defaults", briefingScenario, defaultsInputs], ["switches", briefingScenario, switchesInputs]] as const) {
  // @req OVER-1
  test(`on the ${name} seed, Wit's briefing gives the declared truth: order, dollars, confidence, band, effort and undo, totals, Keep, flagged and not ranked`, () => {
    const truth = briefingTruth(s, inputs, NOW);
    const { sources, rates, sha } = sourcesOf(s, inputs, NOW);
    const b = briefingOf(sources, rates, NOW);
    // Wit's own reads of the store, against the seed: the local tests at HEAD, CI on main from its first failure with the tests failing there and the commits behind it, and the flags' sentences.
    const head = firstParents(s).at(-1)!;
    assert.deepEqual(sources.tests, { failed: failing(s)[head.id], sha: sha(head.id) });
    const first = inputs.ci.filter((r) => r.branch === "main" && r.event === "push").sort((x, y) => x.at - y.at).find((r, k, rs) => r.conclusion === "failure" && rs.slice(k).every((x) => x.conclusion === "failure"))!;
    const failedAt = s.steps.find((st) => st.id === first.sha)!.at;
    const behind = firstParents(s).filter((c) => c.at > failedAt).length;
    assert.equal(b.items.find((x) => x.id === "ci-main:CI")!.why, `Since ${sha(first.sha!).slice(0, 7)}; ${failing(s)[first.sha!]} tests fail locally at ${sha(first.sha!).slice(0, 7)}; ${behind} commits wait behind it.`);
    const flags = inputs.flags.map((f) => f.id);
    assert.deepEqual(b.items.filter((x) => flags.includes(x.id)).map((x) => [x.id, x.title, x.band]), inputs.flags.map((f) => [f.id, f.title, f.band]));
    // Wit's critical items carry no dollars; the truth's unpriced items have no expected value either.
    assert.deepEqual(b.items.map(row), truth.items.map((x) => row(x.id.startsWith("health:") ? { ...x, id: `health:${STAGE[x.id.slice(7)]}` } : x)));
    assert.deepEqual(b.items.map((x) => x.basis?.startsWith("$") ? "tokens" : x.basis === null ? null : "time"), truth.items.map((x) => x.basis));
    assert.deepEqual(b.items.map((x) => x.alternativeTo), truth.items.map((x) => x.insteadOf));
    assert.deepEqual(b.totals, truth.totals);
    assert.deepEqual(b.keep && [b.keep.id, b.keep.valueUsdMonth, b.keep.grade, b.keep.expectedUsdMonth], truth.keep && [truth.keep.id, truth.keep.valueUsdMonth, truth.keep.grade, truth.keep.expectedUsdMonth]);
    assert.deepEqual(b.flagged, truth.flagged);
    assert.deepEqual(b.tabs.flatMap((t) => t.notRanked.map((n) => n.text)), truth.notRanked);
  });
}
