/**
 * GitHub Actions jobs, for the CI critical path (analyze/ci.ts). Read with the user's `gh` CLI as
 * part of the GitHub read (gh.ts, so only when opted in and at most every ten minutes): each
 * finished run attempt's jobs are fetched once and kept, so a run is never asked about twice. A
 * failed fetch is not marked read, so it is tried again next time.
 */
                                                
import { stmt } from "./ingest.js";

/** The pipeline stages a job can map to, so bottlenecks compare across projects. */
export const STAGES = ["queue", "install", "build", "lint", "typecheck", "unit", "integration", "e2e", "security", "deploy", "other"]         ;

const RULES                     = [
  [/\b(e2e|end.to.end|playwright|cypress|maestro|detox)\b/i, "e2e"],
  [/\b(integration|it|contract)\b/i, "integration"],
  [/\b(lint|format|prettier|eslint|style)\b/i, "lint"],
  [/\b(type.?check|tsc|types)\b/i, "typecheck"],
  [/\b(unit|test|tests|spec|jest|vitest|pytest)\b/i, "unit"],
  [/\b(build|compile|bundle|package|docker)\b/i, "build"],
  [/\b(install|deps|dependencies|setup|bootstrap)\b/i, "install"],
  [/\b(deploy|release|publish|ship)\b/i, "deploy"],
  [/\b(security|audit|codeql|scan|sast)\b/i, "security"],
];

/** A job's stage: the project's override (`ciStages` in .claude/wit.json) first, then common names. */
export function stageOf(job        , overrides                         = {})         {
  if (overrides[job]) return overrides[job] ;
  return RULES.find(([re]) => re.test(job))?.[1] ?? "other";
}

/** Run attempts fetched per GitHub read, newest first, so a first read stays short. */
export const JOBS_PER_READ = 40;
const PAGE = 100;

const time = (v         ) => {
  const t = Date.parse(String(v ?? ""));
  return Number.isFinite(t) ? t : null;
};
const parse = (text               )                                                    => {
  try {
    const v = JSON.parse(text ?? "");
    return v && typeof v === "object" && Array.isArray(v.jobs) ? v : null;
  } catch {
    return null;
  }
};

/** Fetches the jobs of finished runs not read yet. Returns how many jobs it stored. */
export function ingestCiJobs(db              , gh                                   , max = JOBS_PER_READ)         {
  const todo = db
    .prepare(
      `select r.id, r.attempt from ci_runs r left join ci_jobs_read d on d.run_id = r.id and d.attempt = r.attempt
        where d.run_id is null and r.duration_ms is not null order by r.at desc limit ?`,
    )
    .all(max)                                     ;
  const put = stmt(db, "insert or replace into ci_jobs (run_id, attempt, job_id, name, created_at, started_at, completed_at, conclusion) values (?, ?, ?, ?, ?, ?, ?, ?)");
  const done = stmt(db, "insert or replace into ci_jobs_read (run_id, attempt) values (?, ?)");
  let n = 0;
  for (const r of todo) {
    const jobs        = [];
    let ok = true;
    for (let page = 1; ; page++) {
      const res = parse(gh(["api", `repos/{owner}/{repo}/actions/runs/${r.id}/attempts/${r.attempt}/jobs?per_page=${PAGE}&page=${page}`]));
      if (!res) {
        ok = false;
        break;
      }
      jobs.push(...res.jobs );
      if (!res.jobs .length || page * PAGE >= Number(res.total_count ?? 0)) break;
    }
    if (!ok) continue;
    for (const j of jobs) {
      const started = time(j?.started_at);
      const completed = time(j?.completed_at);
      // A job that never ran (skipped before start) or has not finished tells nothing about the path.
      if (started == null || completed == null || j.id == null) continue;
      put.run(r.id, r.attempt, String(j.id), String(j.name ?? ""), time(j.created_at) ?? started, started, completed, j.conclusion ?? null);
      n++;
    }
    done.run(r.id, r.attempt);
  }
  return n;
}
