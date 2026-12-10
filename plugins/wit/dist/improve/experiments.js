/**
 * Proving a change helped: compare CI run times (or fresh tokens per session) before and after a
 * commit or date, through the one compare engine (compare.ts). At least 10 runs on each side; to
 * adopt, the 90% interval of the change must clear zero and the gain must be at least 30 seconds
 * (none for tokens) and 5%. Clearly worse, or a broken guardrail, rejects; anything else is
 * inconclusive. Deterministic: no model decides. Adopted CI changes count as developer hours saved.
 */
                                                
                                                        
import { compareValues, PERIOD_CONFOUNDER } from "./compare.js";
                                                       

export const MIN_RUNS = 10;
export const MIN_GAIN_SEC = 30;
const WEEK = 7 * 86_400_000;

                          
                                            
                    
                                   
                 
                
                                                                     
                                    
                        
 

const round = (n        ) => Math.round(n * 10) / 10;

/** The verdict from before/after samples (seconds, or tokens with minGain 0) and guardrails. */
export function decide(before                   , after                   , guardrails                             = [], minGain = MIN_GAIN_SEC)          {
  const c = compareValues(before, after, { better: "lower", minEffect: minGain, minUnits: MIN_RUNS }, [PERIOD_CONFOUNDER]);
  const base = { before: round(c.a ?? 0), after: round(c.b ?? 0), interval: c.lo === null ? null : ([round(c.lo), round(c.hi )]                    ), confounders: c.confounders };
  if (c.verdict === "early") return { kind: "inconclusive", reasons: [`need at least ${MIN_RUNS} runs per side (have ${before.length} and ${after.length})`], ...base };
  const failed = guardrails.filter((g) => !g.ok);
  if (failed.length) return { kind: "reject", reasons: failed.map((g) => `guardrail ${g.rule} failed: ${g.detail}`), ...base };
  const change = `mean ${base.before} -> ${base.after} (90% interval ${base.interval [0]} to ${base.interval [1]})`;
  if (c.verdict === "helping") return { kind: "adopt", reasons: [change], ...base };
  if (c.verdict === "hurting") return { kind: "reject", reasons: [`worse: ${change}`], ...base };
  return { kind: "inconclusive", reasons: [`no clear gain large enough to keep: ${change}`], ...base };
}

/** A commit's time (from git, else the first CI run on it), or an ISO date; null when unknown. */
export function momentOf(db              , at        )                {
  const c = db.prepare("select at from commits where sha = ? or sha like ? order by at limit 1").get(at, `${at}%`)                              ;
  if (c) return c.at;
  const r = db.prepare("select min(at) as at from ci_runs where sha = ? or sha like ?").get(at, `${at}%`)                         ;
  if (r.at != null) return r.at;
  const t = Date.parse(at);
  return Number.isFinite(t) ? t : null;
}

/** Samples either side of a moment: successful CI run seconds, or fresh tokens per session. */
export function samples(db              , t        , spec                                             , now        ) {
  if (spec.metric === "tokens") {
    const rows = db
      .prepare("select min(at) as at, sum(tokens_in + tokens_out + tokens_write) as v from usage group by session")
      .all()                               ;
    return { before: rows.filter((r) => r.at < t).map((r) => r.v), after: rows.filter((r) => r.at >= t && r.at <= now).map((r) => r.v), afterSpanMs: Math.max(1, now - t) };
  }
  const rows = db
    .prepare("select at, duration_ms from ci_runs where conclusion = 'success' and duration_ms is not null and (? is null or workflow = ?) order by at")
    .all(spec.workflow ?? null, spec.workflow ?? null)                                         ;
  const sec = (r                         ) => Math.round(r.duration_ms / 1000);
  return { before: rows.filter((r) => r.at < t).map(sec), after: rows.filter((r) => r.at >= t && r.at <= now).map(sec), afterSpanMs: Math.max(1, now - t) };
}

/** One experiment's result, with runs a week after the change for the savings. */
export function experiment(db              , spec                , now        , guardrailsFor                                   = () => []) {
  const t = momentOf(db, spec.at);
  if (t == null) return { ...spec, metric: spec.metric ?? "ci", t: null, verdict: { kind: "inconclusive"         , reasons: [`unknown commit or date ${spec.at}`], before: 0, after: 0, interval: null, confounders: [] }           , runsPerWeek: 0 };
  const s = samples(db, t, spec, now);
  const verdict = decide(s.before, s.after, guardrailsFor(t), spec.metric === "tokens" ? 0 : MIN_GAIN_SEC);
  return { ...spec, metric: spec.metric ?? "ci", t, verdict, runsPerWeek: Math.round((s.after.length / (s.afterSpanMs / WEEK)) * 10) / 10 };
}

                                                       

/** Developer hours a week one adopted CI change saves: seconds saved per run × runs a week. */
export function hoursPerWeek(e            )         {
  if (e.verdict.kind !== "adopt" || e.metric !== "ci") return 0;
  return (Math.max(0, e.verdict.before - e.verdict.after) * e.runsPerWeek) / 3600;
}

/** Hours saved since the change, up to now. */
export function hoursSince(e            , now        )         {
  return e.t == null ? 0 : hoursPerWeek(e) * Math.max(0, (now - e.t) / WEEK);
}

/** Developer hours saved by adopted changes, a week and all told. */
export function hoursSaved(list              , now        ) {
  const round = (n        ) => Math.round(n * 10) / 10;
  return { perWeek: round(list.reduce((s, e) => s + hoursPerWeek(e), 0)), allTime: round(list.reduce((s, e) => s + hoursSince(e, now), 0)) };
}
