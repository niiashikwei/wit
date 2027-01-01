/**
 * The four DORA metrics from the deploys git (or GitHub) gave: how often the project deploys, how
 * long a change takes to reach a deploy, how many deploys need fixing, and how long the fix takes.
 * Each comes with its DORA performance band and a weekly trend, and says where its data came from.
 */
import type { DatabaseSync } from "node:sqlite";
import type { WitConfig } from "../core/config.ts";
import { doraBands } from "../core/definitions.ts";
import { localPipeline, spend } from "./flow.ts";
import { FINISHED, pipelineSummary } from "./pipeline.ts";
import { isHotfix } from "../collect/git.ts";
import { isTestFile } from "../core/code.ts";
import { fileRisks } from "./codeMetrics.ts";
import { landings } from "./health.ts";
import { latestCoverage } from "./pyramid.ts";
import { percentile, type Range, since } from "./metrics.ts";

export type Band = "elite" | "high" | "medium" | "low" | null;
const HOUR = 3_600_000;
const DAY = 24 * HOUR;
const WEEK = 7 * DAY;

/** DORA bands (State of DevOps), thresholds from the definitions registry. */
const up = (v: number | null, b: { elite: number; high: number; medium: number }): Band =>
  v == null ? null : v >= b.elite ? "elite" : v >= b.high ? "high" : v >= b.medium ? "medium" : "low";
const under = (v: number | null, b: { elite: number; high: number; medium: number }, strict: boolean): Band =>
  v == null ? null : (strict ? v < b.elite : v <= b.elite) ? "elite" : (strict ? v < b.high : v <= b.high) ? "high" : (strict ? v < b.medium : v <= b.medium) ? "medium" : "low";
export const bandOf = {
  frequency: (perDay: number | null): Band => up(perDay, doraBands("dora.deployFrequency")),
  leadTime: (ms: number | null): Band => under(ms, doraBands("dora.leadTime"), true),
  failureRate: (rate: number | null): Band => under(rate, doraBands("dora.changeFailureRate"), false),
  restore: (ms: number | null): Band => under(ms, doraBands("dora.timeToRestore"), true),
};

interface DeployRow {
  id: string;
  at: number;
  source: string;
  sha: string | null;
  status: string;
  lead_ms: number | null;
}
export interface Failure {
  cause: "status" | "revert" | "hotfix" | "incident";
  by: string | null;
  restoreMs: number | null;
}

/**
 * Which deploys failed and how long each took to restore. A deploy fails when its own status is a
 * failure, a revert lands for a commit it shipped, a hotfix or rollback lands next, or an incident
 * opens after it, each within the failure window.
 */
export function failures(db: DatabaseSync, deploys: DeployRow[], windowMs: number): Map<string, Failure> {
  const out = new Map<string, Failure>();
  const sorted = [...deploys].sort((a, b) => a.at - b.at);
  const before = (t: number) => {
    let found: DeployRow | null = null;
    for (const d of sorted) if (d.at < t) found = d;
    return found;
  };
  for (const [i, d] of sorted.entries())
    if (d.status === "failure") {
      const next = sorted.slice(i + 1).find((n) => n.status === "success");
      out.set(d.id, { cause: "status", by: next?.id ?? null, restoreMs: next ? next.at - d.at : null });
    }
  const fixes = db
    .prepare("select sha, at, subject, revert_of from commits where landed = 1 and (revert_of is not null or subject is not null) order by at")
    .all() as { sha: string; at: number; subject: string; revert_of: string | null }[];
  for (const c of fixes) {
    let target: DeployRow | null = null;
    let cause: Failure["cause"] | null = null;
    if (c.revert_of && c.revert_of !== "?") {
      const reverted = db.prepare("select at from commits where sha like ? || '%'").get(c.revert_of) as { at: number } | undefined;
      if (reverted) {
        target = sorted.find((d) => d.at >= reverted.at && d.at < c.at) ?? null;
        cause = "revert";
      }
    } else if (c.revert_of === "?" || isHotfix(c.subject)) {
      target = before(c.at);
      cause = c.revert_of === "?" ? "revert" : "hotfix";
    }
    if (target && cause && c.at - target.at <= windowMs && !out.has(target.id)) {
      // Service is restored when a successful deploy ships the fix, not when the fix lands: with release deploys
      // the two differ, and until a deploy does, the failure isn't restored yet.
      const shipped = sorted.find((n) => n.at >= c.at && n.status === "success");
      out.set(target.id, { cause, by: c.sha, restoreMs: shipped ? shipped.at - target.at : null });
    }
  }
  const incidents = db.prepare("select id, opened_at, resolved_at from incidents order by opened_at").all() as { id: string; opened_at: number; resolved_at: number | null }[];
  for (const inc of incidents) {
    const target = before(inc.opened_at);
    if (target && inc.opened_at - target.at <= windowMs && !out.has(target.id))
      out.set(target.id, { cause: "incident", by: inc.id, restoreMs: inc.resolved_at != null ? inc.resolved_at - inc.opened_at : null });
  }
  return out;
}

/** DORA ranges are about weeks, not hours: the hour and today read the last seven days. */
export const doraRange = (r: Range): Range => (r === "1h" || r === "today" ? "7d" : r);

export function dora(db: DatabaseSync, range: Range, now: number, cfg: WitConfig) {
  const used = doraRange(range);
  const source = cfg.deploy.startsWith("gh") ? "gh" : "git";
  const all = db.prepare("select id, at, source, sha, status, lead_ms from deploys where source = ? order by at").all(source) as unknown as DeployRow[];
  const failed = failures(db, all, cfg.failureWindowHours * HOUR);
  const from = used === "all" ? (all[0]?.at ?? now) : since(used, now);
  const inRange = all.filter((d) => d.at >= from && d.at <= now);
  const days = Math.max(1, (now - from) / DAY);
  const leads = inRange.map((d) => d.lead_ms).filter((v): v is number => v != null);
  const fails = inRange.filter((d) => failed.has(d.id));
  const restores = fails.map((d) => failed.get(d.id)!.restoreMs).filter((v): v is number => v != null);
  const perDay = inRange.length ? inRange.length / days : 0;
  const rate = inRange.length ? fails.length / inRange.length : null;
  const leadP50 = percentile(leads, 50);
  const restoreP50 = percentile(restores, 50);
  const weeks: { week: number; deploys: number; failed: number; leadP50: number | null }[] = [];
  for (let w = Math.max(from, now - 26 * WEEK); w < now; w += WEEK) {
    const ds = inRange.filter((d) => d.at >= w && d.at < w + WEEK);
    weeks.push({
      week: w,
      deploys: ds.length,
      failed: ds.filter((d) => failed.has(d.id)).length,
      leadP50: percentile(ds.map((d) => d.lead_ms).filter((v): v is number => v != null), 50),
    });
  }
  const spent = spend(db, from, now);
  const sha = (s: string | null) => (s ? s.slice(0, 10) : null);
  return {
    range: used,
    source,
    rule: cfg.deploy,
    ruleDetected: !!cfg.deployDetected,
    deploys: inRange.length,
    frequency: { perDay, perWeek: perDay * 7, band: inRange.length ? bandOf.frequency(perDay) : null },
    leadTime: { p50: leadP50, p90: percentile(leads, 90), samples: leads.length, band: bandOf.leadTime(leadP50) },
    failureRate: { rate, failed: fails.length, band: bandOf.failureRate(rate) },
    restore: { p50: restoreP50, samples: restores.length, band: bandOf.restore(restoreP50), values: restores },
    weeks,
    leadHistogram: histogram(leads),
    recent: shipped(db, inRange.slice(-40).reverse()).map(({ d, ...own }) => {
      const f = failed.get(d.id);
      const c = d.sha ? (db.prepare("select subject, ai from commits where sha = ?").get(d.sha) as { subject: string; ai: number } | undefined) : undefined;
      return { id: d.id, at: d.at, sha: sha(d.sha), status: d.status, leadMs: d.lead_ms, subject: c?.subject ?? null, ai: !!c?.ai, failed: f ?? null, ...own };
    }),
    review: landings(db, from),
    ci: ciSummary(db, from, now),
    pipeline: localPipeline(db, from, now),
    delivery: pipelineSummary(db, from, now, days / 7),
    // Priced usage only: with none there is no dollar figure, and the unpriced tokens are counted apart (PRICE-3).
    cost: { total: spent.usd, perDeploy: spent.usd !== null && inRange.length ? spent.usd / inRange.length : null, unpriced: spent.unpriced },
  };
}

/**
 * What each deploy shipped (FLOW-15), from its own commits: how many, the files they touched, the worst
 * touched file by change risk (CRAP, from today's coverage report and scan) and the share of changed
 * source lines covered, estimated from each touched file's line rate in that report. Read only for the
 * deploys asked about, and only their files' functions.
 */
function shipped(db: DatabaseSync, deploys: DeployRow[]) {
  if (!deploys.length) return [];
  const touched = db.prepare(
    `select f.path, sum(f.added) as added from deploy_commits dc join commit_files f on f.sha = dc.sha where dc.deploy_id = ? group by f.path`,
  );
  const count = db.prepare("select count(*) as n from deploy_commits where deploy_id = ?");
  const rows = deploys.map((d) => ({ d, commits: (count.get(d.id) as { n: number }).n, files: touched.all(d.id) as { path: string; added: number }[] }));
  const paths = [...new Set(rows.flatMap((r) => r.files.map((f) => f.path)))];
  const cov = latestCoverage(db).files;
  const fns = db.prepare("select path, name, start_line as line, cyclomatic from code_functions where path in (select value from json_each(?))").all(JSON.stringify(paths)) as { path: string; name: string; line: number; cyclomatic: number }[];
  const risks = fileRisks(fns, cov);
  return rows.map(({ d, commits, files }) => {
    const worst = files.map((f) => risks.get(f.path)).filter((r) => r != null).sort((a, b) => b.score - a.score || a.path.localeCompare(b.path))[0];
    const src = files.filter((f) => !isTestFile(f.path) && f.added > 0 && cov.get(f.path)?.lt);
    const lines = src.reduce((s, f) => s + f.added, 0);
    const hit = src.reduce((s, f) => s + (f.added * cov.get(f.path)!.lh) / cov.get(f.path)!.lt, 0);
    return { d, commits, files: files.length, worst: worst ? { path: worst.path, score: worst.score, fn: worst.fn } : null, covered: lines ? hit / lines : null };
  });
}

const BUCKETS: [string, number][] = [
  ["< 1 h", HOUR],
  ["< 1 day", DAY],
  ["< 1 week", WEEK],
  ["< 1 month", 30 * DAY],
  ["longer", Infinity],
];
/** Lead times in DORA-friendly buckets, each with its upper bound (`upTo`, null for the open-ended last). */
export function histogram(values: number[]) {
  return BUCKETS.map(([label, max], i) => ({
    label,
    count: values.filter((v) => v < max && v >= (i ? BUCKETS[i - 1]![1] : 0)).length,
    upTo: max === Infinity ? null : max,
  }));
}

/** CI runs from GitHub (when read): pass rate, duration and the workflows that fail most. */
export function ciSummary(db: DatabaseSync, from: number, now: number) {
  const rows = db
    .prepare("select workflow, at, duration_ms, conclusion from ci_runs where at >= ? and at <= ? order by at")
    .all(from, now) as { workflow: string; at: number; duration_ms: number | null; conclusion: string }[];
  const done = rows.filter((r) => FINISHED.includes(r.conclusion));
  const by = new Map<string, { workflow: string; runs: number; failed: number; durations: number[] }>();
  for (const r of done) {
    const w = by.get(r.workflow) ?? { workflow: r.workflow, runs: 0, failed: 0, durations: [] };
    w.runs++;
    if (r.conclusion !== "success") w.failed++;
    if (r.duration_ms != null) w.durations.push(r.duration_ms);
    by.set(r.workflow, w);
  }
  const passed = done.filter((r) => r.conclusion === "success").length;
  return {
    runs: done.length,
    passRate: done.length ? passed / done.length : null,
    p50: percentile(done.map((r) => r.duration_ms).filter((v): v is number => v != null), 50),
    workflows: [...by.values()]
      .map((w) => ({ workflow: w.workflow, runs: w.runs, failed: w.failed, p50: percentile(w.durations, 50) }))
      .sort((a, b) => b.failed - a.failed || b.runs - a.runs),
  };
}
