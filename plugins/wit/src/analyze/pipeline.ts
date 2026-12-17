/**
 * The delivery pipeline on the main branch: how long green builds take, how often builds
 * pass and how often commits land. Reads the store only: the git collector records the main
 * branch it read under MAIN_BRANCH_KEY.
 */
import type { DatabaseSync } from "node:sqlite";
import { getMeta, MAIN_BRANCH_KEY } from "../core/store.ts";
import { percentile } from "./metrics.ts";

/** Conclusions of a finished CI run (the CI summary's too). */
export const FINISHED = ["success", "failure", "cancelled", "timed_out"];
/** The usual main branch names, when git has not been read. */
const MAIN_NAMES = ["main", "master", "trunk"];

export function pipelineSummary(db: DatabaseSync, from: number, now: number, weeks: number) {
  const recorded = getMeta(db, MAIN_BRANCH_KEY);
  const names = recorded ? [recorded] : MAIN_NAMES;
  // ci_runs keeps one row per run (its id), replaced by each newer attempt: the latest attempt.
  const runs = db
    .prepare(`select duration_ms, conclusion from ci_runs where at >= ? and at <= ? and branch in (${names.map(() => "?").join(", ")})
      and conclusion in (${FINISHED.map(() => "?").join(", ")})`)
    .all(from, now, ...names, ...FINISHED) as { duration_ms: number | null; conclusion: string }[];
  const green = runs.filter((r) => r.conclusion === "success");
  const anyCommits = (db.prepare("select count(*) as n from commits").get() as { n: number }).n > 0;
  const landed = (db.prepare("select count(*) as n from commits where landed = 1 and at >= ? and at <= ?").get(from, now) as { n: number }).n;
  return {
    mainBranch: recorded,
    builds: runs.length,
    buildSuccess: runs.length ? green.length / runs.length : null,
    buildDurationP50: percentile(green.map((r) => r.duration_ms).filter((v): v is number => v != null), 50),
    commitsToMainPerWeek: anyCommits ? Math.round((landed / weeks) * 10) / 10 : null,
  };
}
