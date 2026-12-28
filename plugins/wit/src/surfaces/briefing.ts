/**
 * What wit_briefing reads beyond the other tools' answers (OVER-1): the rate from rates.json, the
 * guardrails over HEAD's own diff (worked out once per sha), CI per workflow on the branch Wit
 * records as main, local tests at a commit on main, and spend over the last 30 days and the 30
 * before. The ranking itself is analyze/briefing.ts, pure.
 */
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { DatabaseSync } from "node:sqlite";
import type { Rates } from "../analyze/briefing.ts";
import { stageOf } from "../collect/ci.ts";
import { runGit } from "../collect/gitrun.ts";
import { slug, witHome } from "../core/paths.ts";
import { priceTotal, quote } from "../core/pricing.ts";
import { getMeta, MAIN_BRANCH_KEY } from "../core/store.ts";
import { type GuardrailResult, guardrails, testsNotWeakened } from "../improve/guardrails.ts";

const DAY = 86_400_000;
/** The usual main branch names, when git has not been read. */
const MAIN_NAMES = ["main", "master", "trunk"];

/** Where your rate is kept: machine-wide, never in the repo, so a rate is never committed. */
const ratesFile = () => join(witHome(), "rates.json");
type RatesDoc = { developerHourUsd?: unknown; projects?: Record<string, { developerHourUsd?: unknown } | null> | null };
/** rates.json as read: undefined when there is none or it isn't JSON. */
function readRatesDoc(): RatesDoc | null | undefined {
  try {
    return JSON.parse(readFileSync(ratesFile(), "utf8"));
  } catch {
    return undefined;
  }
}

/**
 * Your rate: `rates.json` in Wit's data home, `{developerHourUsd, projects: {<project slug>: {developerHourUsd}}}`,
 * a project's own winning. Only a positive number is a rate; no file (or a broken one) is none set.
 */
export function readRates(root: string): Rates {
  const doc = readRatesDoc();
  if (doc === undefined) return {};
  const usd = (v: unknown) => (typeof v === "number" && v > 0 ? v : null);
  return { developerHourUsd: usd(doc?.developerHourUsd), projectUsd: usd(doc?.projects?.[slug(root)]?.developerHourUsd) };
}

/**
 * Sets your rate (PRAC-10), dollars an hour, for this machine or (`scope` "project") this project
 * alone; 0 clears it. Written only by the POST-only wit_rate_set. A bad amount or scope is refused.
 */
export function setRate(root: string, input: { usd?: unknown; scope?: unknown }): Rates {
  const usd = Number(input.usd);
  const scope = input.scope ?? "machine";
  if (!Number.isFinite(usd) || usd < 0 || usd > 100_000) throw new Error("Refused: the rate is dollars an hour, from 0 (clears it) to 100000.");
  if (scope !== "machine" && scope !== "project") throw new Error("Refused: the scope is machine or project.");
  const raw = readRatesDoc();
  const doc: RatesDoc = typeof raw === "object" && raw !== null && !Array.isArray(raw) ? raw : {};
  const value = usd > 0 ? usd : undefined;
  if (scope === "machine") doc.developerHourUsd = value;
  else {
    const projects = doc.projects !== null && typeof doc.projects === "object" && !Array.isArray(doc.projects) ? doc.projects : {};
    projects[slug(root)] = value === undefined ? null : { developerHourUsd: value };
    doc.projects = Object.fromEntries(Object.entries(projects).filter(([, v]) => v !== null));
  }
  mkdirSync(witHome(), { recursive: true });
  writeFileSync(ratesFile(), `${JSON.stringify(doc, null, 2)}\n`);
  return readRates(root);
}

const kept = new Map<string, { sha: string; results: GuardrailResult[] }>();
let worked = 0;
/** How often HEAD's diff was read and checked. */
export const headWorkedOut = () => worked;

/** testsNotWeakened over HEAD's own diff (against its first parent, a merge's included, or nothing for a first commit), once per sha. */
export function headGuardrails(root: string): { sha: string | null; results: GuardrailResult[] } {
  const head = runGit(root, ["rev-parse", "--verify", "-q", "HEAD"]);
  if (!head.ok) return { sha: null, results: [] };
  const sha = head.stdout.trim();
  const hit = kept.get(root);
  if (hit?.sha === sha) return hit;
  worked++;
  const out = { sha, results: testsNotWeakened(runGit(root, ["show", "--format=", "--no-color", "--no-ext-diff", "--diff-merges=first-parent", sha]).stdout) };
  kept.set(root, out);
  return out;
}

/**
 * The guardrails between the two newest test and coverage reports, each with the commit the newest
 * report was taken at (null when not known), so the briefing says HEAD only when it is HEAD.
 */
export function reportGuardrails(db: DatabaseSync): (GuardrailResult & { sha: string | null })[] {
  const r = db.prepare(`select coalesce(rc.mapped_sha, rc.sha) as sha from test_reports r left join report_commits rc on rc.report = r.path || '@' || substr(r.hash, 1, 12)
    where r.kind in ('tests', 'coverage') order by r.at desc limit 1`).get() as { sha: string | null } | undefined;
  return guardrails(db).results.map((x) => ({ ...x, sha: r?.sha ?? null }));
}

/** Failed tests at a commit, local reports included (a case's own sha, else its report's); a test failing in several reports is one. */
const failedAt = (db: DatabaseSync, sha: string) =>
  (db.prepare(`select count(distinct t.id) as n from test_cases t left join report_commits rc on rc.report = t.report where t.status = 'failed' and coalesce(t.sha, rc.mapped_sha) = ?`).get(sha) as { n: number }).n;

/**
 * Each workflow's push runs on main (a run with no event read counts as a push), oldest first: whether
 * the newest finished one failed and, if so, from the first failure after the last success, its
 * failed jobs and their stage, the commits after it and the tests failing locally there.
 */
export function ciMain(db: DatabaseSync, overrides: Record<string, string> = {}) {
  const recorded = getMeta(db, MAIN_BRANCH_KEY);
  const names = recorded ? [recorded] : MAIN_NAMES;
  const runs = db
    .prepare(`select id, workflow, at, conclusion, sha from ci_runs where branch in (${names.map(() => "?").join(", ")}) and coalesce(event, 'push') = 'push'
      and conclusion in ('success', 'failure', 'timed_out') and sha is not null order by at, id`)
    .all(...names) as { id: string; workflow: string; at: number; conclusion: string; sha: string }[];
  const byWorkflow = new Map<string, typeof runs>();
  for (const r of runs) (byWorkflow.get(r.workflow) ?? byWorkflow.set(r.workflow, []).get(r.workflow)!).push(r);
  return [...byWorkflow].map(([workflow, rs]) => {
    const newest = rs.at(-1)!;
    if (newest.conclusion === "success") return { workflow, failing: false, sha: null, since: null, jobs: [] as string[], stage: null, behind: 0, tests: null, green: null, subject: null };
    const lastGreen = rs.findLastIndex((r) => r.conclusion === "success");
    const first = rs[lastGreen + 1]!;
    const jobs = (db.prepare("select name from ci_jobs where run_id = ? and conclusion = 'failure' order by job_id").all(newest.id) as { name: string }[]).map((j) => j.name);
    const at = db.prepare("select at, subject from commits where sha = ?").get(first.sha) as { at: number; subject: string | null } | undefined;
    const behind = at ? (db.prepare("select count(*) as n from commits where at > ?").get(at.at) as { n: number }).n : 0;
    const tests = failedAt(db, first.sha);
    // The last green run's commit and the first failing commit's subject (FLOW-14's alert), when there are.
    return { workflow, failing: true, sha: first.sha, since: first.at, jobs, stage: jobs.length ? stageOf(jobs[0]!, overrides) : null, behind, tests: tests || null, green: rs[lastGreen]?.sha ?? null, subject: at?.subject ?? null };
  });
}

/** The newest test report's failures, and its commit when that commit is on main (in the commits git read). */
export function testsOnMain(db: DatabaseSync): { failed: number; sha: string | null } {
  const r = db.prepare("select path || '@' || substr(hash, 1, 12) as id from test_reports where kind = 'tests' order by at desc limit 1").get() as { id: string } | undefined;
  if (!r) return { failed: 0, sha: null };
  const row = db
    .prepare(`select coalesce(sum(t.status = 'failed'), 0) as failed, max(c.sha) as sha from test_cases t left join report_commits rc on rc.report = t.report
      left join commits c on c.sha = coalesce(t.sha, rc.mapped_sha) where t.report = ?`)
    .get(r.id) as { failed: number; sha: string | null };
  return { failed: row.failed, sha: row.sha };
}

/** Priced spend over the last 30 days and the 30 before them; null where nothing was priced. */
export function spendWindows(db: DatabaseSync, now: number): { usd: number | null; before: number | null } {
  const q = db.prepare("select model, tokens_in as tokensIn, tokens_out as tokensOut, tokens_cached as tokensCached, tokens_write as tokensWrite, tokens_write_1h as tokensWrite1h from usage where at > ? and at <= ?");
  const window = (from: number, to: number) => {
    const rows = q.all(from, to) as unknown as Parameters<typeof priceTotal>[0];
    return rows.some((r) => quote(r.model)) ? priceTotal(rows).usd : null;
  };
  return { usd: window(now - 30 * DAY, now), before: window(now - 60 * DAY, now - 30 * DAY) };
}
