/**
 * Where CI time goes, from the jobs collect/ci.ts kept: each run's critical path (the chain of
 * jobs, and waits for a runner, that someone actually waited on), the stages ranked by the
 * critical-path minutes they take a week with their share and trend, and a stage × day heat map.
 */
                                                
import { stageOf } from "../collect/ci.js";
import {             since } from "./metrics.js";

const DAY = 86_400_000;
const WEEK = 7 * DAY;
/** Two timestamps closer than this are back to back. */
const TOLERANCE_MS = 1000;

                      
                   
                
                  
                     
              
                
                    
                    
                      
                            
 
                          
                
              
             
 
                          
                   
                
                  
                     
                    
                  
                      
 
                             
                
                         
                              
                                         
 

/**
 * One run's critical path: from the last job to finish, step back each time to the job that
 * finished most recently before the current one started; gaps between them are queue time.
 */
export function criticalPath(jobs                )          {
  const first = jobs[0];
  if (!first) throw new Error("criticalPath needs at least one job");
  const runStart = Math.min(...jobs.map((j) => j.createdAt));
  const byEnd = [...jobs].sort((a, b) => b.completedAt - a.completedAt);
  let current = byEnd[0] ;
  const segments            = [];
  const used = new Set     ([current]);
  for (;;) {
    segments.unshift({ stage: current.stage, job: current.job, ms: current.completedAt - current.startedAt });
    const start = current.startedAt;
    const pred = byEnd.find((j) => !used.has(j) && j.completedAt <= start + TOLERANCE_MS);
    if (!pred) {
      if (start - runStart > 0) segments.unshift({ stage: "queue", job: "(waiting for runner)", ms: start - runStart });
      break;
    }
    if (start - pred.completedAt > TOLERANCE_MS) segments.unshift({ stage: "queue", job: "(waiting for runner)", ms: start - pred.completedAt });
    used.add(pred);
    current = pred;
  }
  return { workflow: first.workflow, runId: first.runId, attempt: first.attempt, sha: first.sha, startedAt: runStart, totalMs: byEnd[0] .completedAt - runStart, segments };
}

/** Jobs grouped by run attempt (skipped jobs left out), each run's critical path, oldest first. */
export function criticalPaths(jobs                )            {
  const groups = new Map               ();
  for (const j of jobs) {
    if (j.conclusion === "skipped") continue;
    const key = `${j.runId}#${j.attempt}`;
    (groups.get(key) ?? groups.set(key, []).get(key) ).push(j);
  }
  return [...groups.values()].map(criticalPath).sort((a, b) => a.startedAt - b.startedAt);
}

/** UTC period key: the day, or the Monday that starts its week. */
export function periodKey(at        , granularity                )         {
  const d = new Date(at);
  if (granularity === "week") d.setUTCDate(d.getUTCDate() - ((d.getUTCDay() + 6) % 7));
  return d.toISOString().slice(0, 10);
}

function minutesByStage(paths                    )                      {
  const totals = new Map                ();
  for (const p of paths) for (const s of p.segments) totals.set(s.stage, (totals.get(s.stage) ?? 0) + s.ms / 60_000);
  return totals;
}

/** Stages by critical-path minutes a week; trend compares the window's halves (over 10% moves). */
export function rankBottlenecks(paths                    , from        , to        )               {
  const inWindow = paths.filter((p) => p.startedAt >= from && p.startedAt < to);
  const weeks = Math.max(1, (to - from) / WEEK);
  const mid = from + (to - from) / 2;
  const totals = minutesByStage(inWindow);
  const early = minutesByStage(inWindow.filter((p) => p.startedAt < mid));
  const late = minutesByStage(inWindow.filter((p) => p.startedAt >= mid));
  const grand = [...totals.values()].reduce((a, b) => a + b, 0);
  return [...totals.entries()]
    .map(([stage, minutes])             => {
      const a = early.get(stage) ?? 0;
      const b = late.get(stage) ?? 0;
      return {
        stage,
        minutesPerWeek: Math.round((minutes / weeks) * 10) / 10,
        shareOfCriticalPath: grand === 0 ? 0 : Math.round((minutes / grand) * 1000) / 1000,
        trend: b > a * 1.1 ? "rising" : b < a * 0.9 ? "falling" : "steady",
      };
    })
    .sort((x, y) => y.minutesPerWeek - x.minutesPerWeek);
}

/**
 * A window's runs a week and mean critical path (CI-9), over the same weeks rankBottlenecks reads: its
 * stages' minutes a week add up to the mean path × runs a week (the median is a tile, never a sum's basis).
 */
export function weekly(paths                    , from        , to        ) {
  const inWindow = paths.filter((p) => p.startedAt >= from && p.startedAt < to);
  const weeks = Math.max(1, (to - from) / WEEK);
  return { runsPerWeek: inWindow.length / weeks, meanPathMs: inWindow.length ? inWindow.reduce((s, p) => s + p.totalMs, 0) / inWindow.length : null };
}

/** Stage × period critical-path minutes, hottest stage first. */
export function heatMap(paths                    , granularity                ) {
  const cells = new Map                ();
  const periodSet = new Set        ();
  const stageTotals = new Map                ();
  for (const p of paths) {
    const period = periodKey(p.startedAt, granularity);
    periodSet.add(period);
    for (const s of p.segments) {
      const key = `${s.stage}|${period}`;
      cells.set(key, (cells.get(key) ?? 0) + s.ms / 60_000);
      stageTotals.set(s.stage, (stageTotals.get(s.stage) ?? 0) + s.ms / 60_000);
    }
  }
  const periods = [...periodSet].sort();
  const stages = [...stageTotals.entries()].sort((a, b) => b[1] - a[1]).map(([s]) => s);
  const minutes = stages.map((stage) => periods.map((period) => Math.round((cells.get(`${stage}|${period}`) ?? 0) * 10) / 10));
  return { granularity, periods, stages, minutes };
}

/** The kept jobs of runs started in [from, to), with their stage. */
export function loadJobs(db              , from        , to        , overrides                         = {})        {
  const rows = db
    .prepare(
      `select r.workflow, j.run_id, j.attempt, r.sha, j.name, j.created_at, j.started_at, j.completed_at, j.conclusion
         from ci_jobs j join ci_runs r on r.id = j.run_id where r.at >= ? and r.at < ? order by r.at`,
    )
    .all(from, to)                                                                                                                                                                                             ;
  return rows.map((r) => ({
    workflow: r.workflow ?? "", runId: r.run_id, attempt: r.attempt, sha: r.sha, job: r.name, stage: stageOf(r.name, overrides),
    createdAt: r.created_at, startedAt: r.started_at, completedAt: r.completed_at, conclusion: r.conclusion,
  }));
}

/** The CI view: recent critical paths, bottlenecks over the range, the stage × day heat map. */
export function ciView(db              , range       , now        , overrides                         = {}) {
  const from = since(range, now);
  const paths = criticalPaths(loadJobs(db, from, now + 1, overrides));
  const runs = db
    .prepare("select id, workflow, at, duration_ms as durationMs, conclusion, sha, branch from ci_runs where at >= ? order by at desc limit 20")
    .all(from)                                               ;
  const byRun = new Map(paths.map((p) => [p.runId, p]));
  const start = Math.max(from, paths[0]?.startedAt ?? from);
  // The last 7 days as Improvements' CI rule reads them (surfaces/improvements.ts: ciView over 7d).
  const lastWeek = paths.filter((p) => p.startedAt >= since("7d", now));
  return {
    range,
    runs: paths.length,
    medianPathMs: paths.length ? [...paths].sort((a, b) => a.totalMs - b.totalMs)[Math.floor(paths.length / 2)] .totalMs : null,
    ...weekly(paths, start, now + 1),
    bottlenecks: rankBottlenecks(paths, start, now + 1),
    week: rankBottlenecks(lastWeek, Math.max(since("7d", now), lastWeek[0]?.startedAt ?? now), now + 1),
    heatmap: heatMap(paths, "day"),
    paths: paths.slice(-10).reverse(),
    recentRuns: runs.map((r) => ({ ...r, criticalPath: byRun.get(r.id)?.segments ?? null })),
  };
}
