/**
 * One scorecard for the whole delivery cycle: each stage (plan, code, review, test, build, deploy,
 * operate, AI efficiency) is good, needs a look, or bad, with the numbers and thresholds that
 * decided it. A stage with no data says how to turn it on, rather than guessing.
 */
import { attainment, attainmentStatus, type TargetResult } from "../core/targets.ts";
import type { DatabaseSync } from "node:sqlite";
import type { Band } from "./dora.ts";
import { since, type Range } from "./metrics.ts";
import { verdictKind } from "./flow.ts";
import { bandsOf, definition } from "../core/definitions.ts";

export type Status = "good" | "warn" | "bad" | "unknown";
export type Unit = "pct" | "ms" | "perWeek" | "count" | "band" | "ratio";
export interface Metric {
  /** The metric's id in the definitions registry. */
  id: string;
  label: string;
  value: number | string | null;
  unit: Unit;
  target: string;
  status: Status;
  /** False for a metric shown for context only: it does not grade its stage. */
  graded?: false;
}
export interface Stage {
  key: string;
  label: string;
  question: string;
  status: Status;
  metrics: Metric[];
  hint: string | null;
}

/** Good when at or past `good`, a warning to `ok`, bad beyond; `up` says which way is better. */
export function grade(v: number | null | undefined, good: number, ok: number, up: boolean): Status {
  if (v == null || !Number.isFinite(v)) return "unknown";
  if (up) return v >= good ? "good" : v >= ok ? "warn" : "bad";
  return v <= good ? "good" : v <= ok ? "warn" : "bad";
}
export const bandStatus = (b: Band): Status => (b == null ? "unknown" : b === "elite" || b === "high" ? "good" : b === "medium" ? "warn" : "bad");
const ORDER: Status[] = ["bad", "warn", "good"];
/** A stage is as healthy as its worst known graded metric. */
export function worst(ms: Metric[]): Status {
  const known = ms.filter((m) => m.graded !== false).map((m) => m.status).filter((s) => s !== "unknown");
  return known.length ? known.reduce((w, s) => (ORDER.indexOf(s) < ORDER.indexOf(w) ? s : w)) : "unknown";
}

/** How a target's status reads on the scorecard. */
const TARGET_GRADE = { met: "good", close: "warn", missed: "bad" } as const;

/** A squash-merged pull request: GitHub ends its subject with the PR number. */
const PR_SUBJECT = /\(#\d+\)\s*$/;
/** Commits reaching main within this long of each other landed together (a rebased or cherry-picked batch). */
export const BATCH_GAP_MS = 10 * 60_000;

const REVIEW_AGENT = "(agent_type like '%review%' or agent_type like '%practice-%')";

type Landed = { at: number; is_merge: number; subject: string | null };
export type Batch = { end: number; pr: boolean };

/**
 * Commits on main grouped into landings: a merge or a squash-merged PR starts its own, and commits
 * within ten minutes of the one before join it. Pure; `rows` are in time order.
 */
export function batchLandings(rows: Landed[]): { batches: Batch[]; viaPr: number } {
  let viaPr = 0;
  const batches: Batch[] = [];
  let prev: number | null = null;
  for (const r of rows) {
    const pr = r.is_merge === 1 || PR_SUBJECT.test(r.subject ?? "");
    if (pr) viaPr++;
    if (pr || prev == null || r.at - prev > BATCH_GAP_MS) batches.push({ end: r.at, pr });
    else batches.at(-1)!.end = r.at;
    prev = r.at;
  }
  return { batches, viaPr };
}

/**
 * How many landings were reviewed: started by a merge or PR, or with a review agent's approval after
 * the previous landing (`since` for the first) and up to this one's last commit. Pure.
 */
export function reviewedBatches(batches: Batch[], approvedAt: number[], since: number): number {
  let lo = since;
  let n = 0;
  for (const b of batches) {
    const after = lo;
    if (b.pr || approvedAt.some((t) => t > after && t <= b.end)) n++;
    lo = b.end;
  }
  return n;
}

/**
 * How changes reached the main branch: by a merge or a squash-merged pull request, or in batches
 * (commits landing within ten minutes of each other) set against the review agents' approvals. A
 * landing (a batch) is reviewed when a merge or PR started it, or when a review agent approved (by
 * the time it finished) after the previous landing and up to this landing's last commit. Reads the
 * store; the grouping and the matching are the pure batchLandings and reviewedBatches.
 */
export function landings(db: DatabaseSync, from: number) {
  const rows = db.prepare("select at, is_merge, subject from commits where landed = 1 and at >= ? order by at").all(from) as Landed[];
  const { batches, viaPr } = batchLandings(rows);
  const verdicts = db.prepare(`select verdict from agents where ${REVIEW_AGENT} and coalesce(first_at, last_at) >= ?`).all(from) as { verdict: string | null }[];
  const approvals = verdicts.filter((v) => verdictKind(v.verdict) === "approve").length;
  const approvedAt = (db.prepare(`select verdict, coalesce(last_at, first_at) as at from agents where ${REVIEW_AGENT} and coalesce(last_at, first_at) is not null`).all() as { verdict: string | null; at: number }[])
    .filter((a) => verdictKind(a.verdict) === "approve")
    .map((a) => a.at);
  // The first landing in range looks back to the last one before it.
  const since = (db.prepare("select max(at) as at from commits where landed = 1 and at < ?").get(from) as { at: number | null }).at ?? -Infinity;
  const reviewedLandings = reviewedBatches(batches, approvedAt, since);
  return {
    commits: rows.length,
    viaPr,
    batches: batches.length,
    approvals,
    reviewedLandings,
    prShare: rows.length ? viaPr / rows.length : null,
    reviewedShare: rows.length && approvals ? Math.min(1, approvals / batches.length) : null,
    landedReviewedShare: batches.length ? reviewedLandings / batches.length : null,
  };
}

export interface HealthInputs {
  dora: { frequency: { perWeek: number; band: Band }; leadTime: { p50: number | null; band: Band }; failureRate: { rate: number | null; band: Band }; restore: { p50: number | null; band: Band }; deploys: number; ci: { passRate: number | null; runs: number } };
  tasks: { totals: { tasks: number; corrected: number; cacheHit: number | null } };
  quality: { rework: { ai: { rate: number | null } }; process: { toolErrorRate: number | null }; efficiency: { contextPerReply: number | null }; changedCoverage: { lines: number | null } };
  tests: { node: { tests: number; passed: number; failed: number; flaky: number; coverage: { lines: number } | null } };
  /** Claude's local background runs over the same range (flow.ts localPipeline): Build & CI's fallback with no CI data. */
  pipeline: { runs: number; stopped: number; failRate: number | null };
  ghOn: boolean;
  /** Your targets (TARGET-3): those that cover a metric grade the value shown here, over this range, whatever window they were scored over. */
  targets?: Pick<TargetResult, "metric" | "label" | "direction" | "unit" | "target">[];
}

export function health(db: DatabaseSync, range: Range, now: number, x: HealthInputs) {
  const m = (id: string, label: string, value: number | string | null, unit: Unit, target: string, status: Status): Metric => ({ id, label, value, unit, target, status });
  /** Shown for context, not graded (the stage is graded on another metric). */
  const shown = (mm: Metric): Metric => ({ ...mm, graded: false });
  /** Graded by the registry's bands for `id`. */
  const g = (id: string, v: number | null | undefined) => {
    const b = bandsOf(id);
    return grade(v, b.good, b.ok, definition(id)!.direction === "higher");
  };
  const from = since(range === "1h" || range === "today" ? "7d" : range, now);
  const land = landings(db, from);
  const correction = x.tasks.totals.tasks ? x.tasks.totals.corrected / x.tasks.totals.tasks : null;
  const t = x.tests.node;
  // Only tests with a result count: tests found in the source but never run say nothing yet.
  const ran = t.passed + t.failed;
  const failShare = ran ? t.failed / ran : null;
  // No CI data, but local background runs that finished: Build & CI is graded on those.
  const local = x.dora.ci.passRate == null && x.pipeline.runs - x.pipeline.stopped > 0;
  const stages: Stage[] = [
    {
      key: "plan", label: "Plan", question: "Does Claude understand what you ask the first time?",
      metrics: [m("process.corrections", "Prompts corrected or interrupted", correction, "pct", "≤ 10%", g("process.corrections", correction))],
      hint: correction == null ? "No prompts recorded in this range yet." : null, status: "unknown",
    },
    {
      key: "code", label: "Code", question: "Does AI-written code stick?",
      metrics: [m("ai.rework", "AI lines redone within 30 days", x.quality.rework.ai.rate, "pct", "≤ 10%", g("ai.rework", x.quality.rework.ai.rate))],
      hint: x.quality.rework.ai.rate == null ? "No Claude co-authored commits yet: Claude Code adds a Co-Authored-By trailer when it commits." : null, status: "unknown",
    },
    {
      key: "review", label: "Review", question: "Do changes land through review?",
      metrics: [
        // Either route is enough (FLOW-8): graded on landings reviewed by a PR or an agent; each route's own share is context.
        m("review.landedReviewed", "Landings reviewed by either route", land.landedReviewedShare, "pct", "≥ 80%", g("review.landedReviewed", land.landedReviewedShare)),
        shown(m("review.prShare", "Changes landed by merge or PR", land.prShare, "pct", "≥ 80%", g("review.prShare", land.prShare))),
        ...(land.reviewedShare == null ? [] : [shown(m("review.agentApproval", "Landings approved by a review agent", land.reviewedShare, "pct", "≥ 80%", g("review.agentApproval", land.reviewedShare)))]),
      ],
      hint: land.prShare == null ? "No changes landed on the main branch in this range." : null, status: "unknown",
    },
    {
      key: "test", label: "Test", question: "Is the code tested, and do the tests pass?",
      metrics: [
        m("coverage.lines", "Line coverage", t.coverage?.lines ?? null, "pct", "≥ 80%", g("coverage.lines", t.coverage?.lines)),
        m("coverage.changedCode", "Changed code covered", x.quality.changedCoverage.lines, "pct", "≥ 80%", g("coverage.changedCode", x.quality.changedCoverage.lines)),
        m("tests.failingShare", "Failing tests", failShare, "pct", "0%", g("tests.failingShare", failShare)),
        m("tests.flaky", "Flaky tests", ran ? t.flaky : null, "count", "0", ran ? g("tests.flaky", t.flaky) : "unknown"),
      ],
      hint: t.coverage == null ? "No coverage report found: run your tests with coverage (lcov, Cobertura, coverage.py JSON, JaCoCo, Go profile) or list it in .claude/wit.json." : null, status: "unknown",
    },
    {
      key: "build", label: "Build & CI", question: "Does CI stay green?",
      metrics: local
        ? [m("pipeline.failRate", "Background runs failing", x.pipeline.failRate, "pct", "≤ 5%", g("pipeline.failRate", x.pipeline.failRate))]
        : [m("ci.passRate", "CI runs passing", x.dora.ci.passRate, "pct", "≥ 90%", g("ci.passRate", x.dora.ci.passRate))],
      hint: local
        ? 'From Claude\'s local background runs (no CI data). Turn on GitHub data with "gh": true in .claude/wit.json.'
        : x.ghOn ? (x.dora.ci.runs ? null : "No CI runs found on GitHub for this range.") : 'Turn on GitHub data with "gh": true in .claude/wit.json (uses the gh CLI).', status: "unknown",
    },
    {
      key: "deploy", label: "Deploy", question: "How often and how fast do changes ship?",
      metrics: [
        m("dora.deployFrequency", "Deploys a week", x.dora.frequency.perWeek, "perWeek", "daily or more", bandStatus(x.dora.frequency.band)),
        m("dora.leadTime", "Lead time for changes", x.dora.leadTime.p50, "ms", "< 1 day", bandStatus(x.dora.leadTime.band)),
      ],
      hint: x.dora.deploys ? null : "No deploys in this range. Set what counts as a deploy with \"deploy\" in .claude/wit.json.", status: "unknown",
    },
    {
      key: "operate", label: "Operate", question: "How often do deploys break, and how fast are they fixed?",
      metrics: [
        m("dora.changeFailureRate", "Change failure rate", x.dora.failureRate.rate, "pct", "≤ 5%", bandStatus(x.dora.failureRate.band)),
        m("dora.timeToRestore", "Time to restore", x.dora.restore.p50, "ms", "< 1 hour", bandStatus(x.dora.restore.band)),
      ],
      hint: x.dora.deploys ? null : "Needs deploys first.", status: "unknown",
    },
    {
      key: "ai", label: "AI efficiency", question: "Are tokens well spent?",
      metrics: [
        m("tokens.cacheHitRate", "Cache hit rate", x.tasks.totals.cacheHit, "pct", "≥ 70%", g("tokens.cacheHitRate", x.tasks.totals.cacheHit)),
        m("process.toolErrorRate", "Tool calls failing", x.quality.process.toolErrorRate, "pct", "≤ 5%", g("process.toolErrorRate", x.quality.process.toolErrorRate)),
        // Each reply re-reads the conversation: a long session pays for its history on every turn,
        // however well the cache serves it. Compacting or starting fresh is what brings this down.
        m("context.size", "Context carried per reply", x.quality.efficiency.contextPerReply, "count", "≤ 150k tokens", g("context.size", x.quality.efficiency.contextPerReply)),
      ],
      hint: null, status: "unknown",
    },
  ];
  // Your targets (TARGET-3) grade the metrics they cover, in place of the default thresholds: the value shown, over
  // this range, not the status the target has over its own window. With no value here, the default stays.
  for (const t of x.targets ?? []) {
    if (!t.metric) continue;
    for (const mm of stages.flatMap((s) => s.metrics).filter((mm) => mm.id === t.metric!.id)) {
      if (typeof mm.value !== "number") continue;
      mm.status = TARGET_GRADE[attainmentStatus(attainment(t.metric.complement ? 1 - mm.value : mm.value, t.target, t.direction))];
      mm.target = `your target: ${t.label.toLowerCase()} ${t.direction === "higher" ? "≥" : "≤"} ${t.unit === "pct" ? `${Math.round(t.target * 100)}%` : t.target}`;
    }
  }
  for (const s of stages) s.status = worst(s.metrics);
  const known = stages.filter((s) => s.status !== "unknown");
  const score = known.length ? Math.round((100 * known.reduce((sum, s) => sum + (s.status === "good" ? 1 : s.status === "warn" ? 0.5 : 0), 0)) / known.length) : null;
  return { score, stages, measured: known.length };
}
