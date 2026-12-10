/**
 * Proving a change helped: compare CI run times (or fresh tokens per session) before and after a
 * commit or date, through the one compare engine (compare.ts). At least 10 runs on each side; to
 * adopt, the 90% interval of the change must clear zero and the gain must be at least 30 seconds
 * (none for tokens) and 5%. Clearly worse, or a broken guardrail, rejects; anything else is
 * inconclusive. Deterministic: no model decides. Adopted CI changes count as developer hours saved.
 */
import type { DatabaseSync } from "node:sqlite";
import type { ExperimentSpec } from "../core/config.ts";
import { compareValues, PERIOD_CONFOUNDER } from "./compare.ts";
import type { GuardrailResult } from "./guardrails.ts";

export const MIN_RUNS = 10;
export const MIN_GAIN_SEC = 30;
const WEEK = 7 * 86_400_000;

export interface Verdict {
  kind: "adopt" | "reject" | "inconclusive";
  reasons: string[];
  /** The mean before and after. */
  before: number;
  after: number;
  /** The 90% interval for after − before; null with too few runs. */
  interval: [number, number] | null;
  confounders: string[];
}

const round = (n: number) => Math.round(n * 10) / 10;

/** The verdict from before/after samples (seconds, or tokens with minGain 0) and guardrails. */
export function decide(before: readonly number[], after: readonly number[], guardrails: readonly GuardrailResult[] = [], minGain = MIN_GAIN_SEC): Verdict {
  const c = compareValues(before, after, { better: "lower", minEffect: minGain, minUnits: MIN_RUNS }, [PERIOD_CONFOUNDER]);
  const base = { before: round(c.a ?? 0), after: round(c.b ?? 0), interval: c.lo === null ? null : ([round(c.lo), round(c.hi!)] as [number, number]), confounders: c.confounders };
  if (c.verdict === "early") return { kind: "inconclusive", reasons: [`need at least ${MIN_RUNS} runs per side (have ${before.length} and ${after.length})`], ...base };
  const failed = guardrails.filter((g) => !g.ok);
  if (failed.length) return { kind: "reject", reasons: failed.map((g) => `guardrail ${g.rule} failed: ${g.detail}`), ...base };
  const change = `mean ${base.before} -> ${base.after} (90% interval ${base.interval![0]} to ${base.interval![1]})`;
  if (c.verdict === "helping") return { kind: "adopt", reasons: [change], ...base };
  if (c.verdict === "hurting") return { kind: "reject", reasons: [`worse: ${change}`], ...base };
  return { kind: "inconclusive", reasons: [`no clear gain large enough to keep: ${change}`], ...base };
}

/** A commit's time (from git, else the first CI run on it), or an ISO date; null when unknown. */
export function momentOf(db: DatabaseSync, at: string): number | null {
  const c = db.prepare("select at from commits where sha = ? or sha like ? order by at limit 1").get(at, `${at}%`) as { at: number } | undefined;
  if (c) return c.at;
  const r = db.prepare("select min(at) as at from ci_runs where sha = ? or sha like ?").get(at, `${at}%`) as { at: number | null };
  if (r.at != null) return r.at;
  const t = Date.parse(at);
  return Number.isFinite(t) ? t : null;
}

/** Samples either side of a moment: successful CI run seconds, or fresh tokens per session. */
export function samples(db: DatabaseSync, t: number, spec: Pick<ExperimentSpec, "workflow" | "metric">, now: number) {
  if (spec.metric === "tokens") {
    const rows = db
      .prepare("select min(at) as at, sum(tokens_in + tokens_out + tokens_write) as v from usage group by session")
      .all() as { at: number; v: number }[];
    return { before: rows.filter((r) => r.at < t).map((r) => r.v), after: rows.filter((r) => r.at >= t && r.at <= now).map((r) => r.v), afterSpanMs: Math.max(1, now - t) };
  }
  const rows = db
    .prepare("select at, duration_ms from ci_runs where conclusion = 'success' and duration_ms is not null and (? is null or workflow = ?) order by at")
    .all(spec.workflow ?? null, spec.workflow ?? null) as { at: number; duration_ms: number }[];
  const sec = (r: { duration_ms: number }) => Math.round(r.duration_ms / 1000);
  return { before: rows.filter((r) => r.at < t).map(sec), after: rows.filter((r) => r.at >= t && r.at <= now).map(sec), afterSpanMs: Math.max(1, now - t) };
}

/** One experiment's result, with runs a week after the change for the savings. */
export function experiment(db: DatabaseSync, spec: ExperimentSpec, now: number, guardrailsFor: (t: number) => GuardrailResult[] = () => []) {
  const t = momentOf(db, spec.at);
  if (t == null) return { ...spec, metric: spec.metric ?? "ci", t: null, verdict: { kind: "inconclusive" as const, reasons: [`unknown commit or date ${spec.at}`], before: 0, after: 0, interval: null, confounders: [] } as Verdict, runsPerWeek: 0 };
  const s = samples(db, t, spec, now);
  const verdict = decide(s.before, s.after, guardrailsFor(t), spec.metric === "tokens" ? 0 : MIN_GAIN_SEC);
  return { ...spec, metric: spec.metric ?? "ci", t, verdict, runsPerWeek: Math.round((s.after.length / (s.afterSpanMs / WEEK)) * 10) / 10 };
}

export type Experiment = ReturnType<typeof experiment>;

/** Developer hours a week one adopted CI change saves: seconds saved per run × runs a week. */
export function hoursPerWeek(e: Experiment): number {
  if (e.verdict.kind !== "adopt" || e.metric !== "ci") return 0;
  return (Math.max(0, e.verdict.before - e.verdict.after) * e.runsPerWeek) / 3600;
}

/** Hours saved since the change, up to now. */
export function hoursSince(e: Experiment, now: number): number {
  return e.t == null ? 0 : hoursPerWeek(e) * Math.max(0, (now - e.t) / WEEK);
}

/** Developer hours saved by adopted changes, a week and all told. */
export function hoursSaved(list: Experiment[], now: number) {
  const round = (n: number) => Math.round(n * 10) / 10;
  return { perWeek: round(list.reduce((s, e) => s + hoursPerWeek(e), 0)), allTime: round(list.reduce((s, e) => s + hoursSince(e, now), 0)) };
}
