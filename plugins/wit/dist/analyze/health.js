/**
 * One scorecard for the whole delivery cycle: each stage (plan, code, review, test, build, deploy,
 * operate, AI efficiency) is good, needs a look, or bad, with the numbers and thresholds that
 * decided it. A stage with no data says how to turn it on, rather than guessing.
 */
                                                       
                                                
                                      
import { since,            } from "./metrics.js";
import { verdictKind } from "./flow.js";
import { bandsOf, definition } from "../core/definitions.js";

                                                         
                                                                         
                         
                                                     
             
                
                                
             
                 
                 
 
                        
              
                
                   
                 
                    
                      
 

/** Good when at or past `good`, a warning to `ok`, bad beyond; `up` says which way is better. */
export function grade(v                           , good        , ok        , up         )         {
  if (v == null || !Number.isFinite(v)) return "unknown";
  if (up) return v >= good ? "good" : v >= ok ? "warn" : "bad";
  return v <= good ? "good" : v <= ok ? "warn" : "bad";
}
export const bandStatus = (b      )         => (b == null ? "unknown" : b === "elite" || b === "high" ? "good" : b === "medium" ? "warn" : "bad");
const ORDER           = ["bad", "warn", "good"];
/** A stage is as healthy as its worst known metric. */
export function worst(ms          )         {
  const known = ms.map((m) => m.status).filter((s) => s !== "unknown");
  return known.length ? known.reduce((w, s) => (ORDER.indexOf(s) < ORDER.indexOf(w) ? s : w)) : "unknown";
}

/** The best known metric: a stage any one of whose routes is enough (a PR or an agent review). */
export function best(ms          )         {
  const known = ms.map((m) => m.status).filter((s) => s !== "unknown");
  return known.length ? known.reduce((b, s) => (ORDER.indexOf(s) > ORDER.indexOf(b) ? s : b)) : "unknown";
}

/** A squash-merged pull request: GitHub ends its subject with the PR number. */
const PR_SUBJECT = /\(#\d+\)\s*$/;
/** Commits reaching main within this long of each other landed together (a rebased or cherry-picked batch). */
export const BATCH_GAP_MS = 10 * 60_000;

/**
 * How changes reached the main branch: by a merge or a squash-merged pull request, or in batches
 * (commits landing within ten minutes of each other) set against the review agents' approvals.
 */
export function landings(db              , from        ) {
  const rows = db.prepare("select at, is_merge, subject from commits where landed = 1 and at >= ? order by at").all(from)                                                              ;
  let viaPr = 0;
  let batches = 0;
  let prev                = null;
  for (const r of rows) {
    const pr = r.is_merge === 1 || PR_SUBJECT.test(r.subject ?? "");
    if (pr) viaPr++;
    if (pr || prev == null || r.at - prev > BATCH_GAP_MS) batches++;
    prev = r.at;
  }
  const verdicts = db.prepare("select verdict from agents where (agent_type like '%review%' or agent_type like '%practice-%') and coalesce(first_at, last_at) >= ?").all(from)                                ;
  const approvals = verdicts.filter((v) => verdictKind(v.verdict) === "approve").length;
  return {
    commits: rows.length,
    viaPr,
    batches,
    approvals,
    prShare: rows.length ? viaPr / rows.length : null,
    reviewedShare: rows.length && approvals ? Math.min(1, approvals / batches) : null,
  };
}

                               
                                                                                                                                                                                                                                                                    
                                                                                   
                                                                                                                                                                                             
                                                                                                                        
                
                                                                              
                                                                                                  
 

export function health(db              , range       , now        , x              ) {
  const m = (id        , label        , value                        , unit      , target        , status        )         => ({ id, label, value, unit, target, status });
  /** Graded by the registry's bands for `id`. */
  const g = (id        , v                           ) => {
    const b = bandsOf(id);
    return grade(v, b.good, b.ok, definition(id) .direction === "higher");
  };
  const from = since(range === "1h" || range === "today" ? "7d" : range, now);
  const land = landings(db, from);
  const correction = x.tasks.totals.tasks ? x.tasks.totals.corrected / x.tasks.totals.tasks : null;
  const t = x.tests.node;
  // Only tests with a result count: tests found in the source but never run say nothing yet.
  const ran = t.passed + t.failed;
  const failShare = ran ? t.failed / ran : null;
  const stages          = [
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
        m("review.prShare", "Changes landed by merge or PR", land.prShare, "pct", "≥ 80%", g("review.prShare", land.prShare)),
        ...(land.reviewedShare == null ? [] : [m("review.agentApproval", "Landings approved by a review agent", land.reviewedShare, "pct", "≥ 80%", g("review.agentApproval", land.reviewedShare))]),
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
      metrics: [m("ci.passRate", "CI runs passing", x.dora.ci.passRate, "pct", "≥ 90%", g("ci.passRate", x.dora.ci.passRate))],
      hint: x.ghOn ? (x.dora.ci.runs ? null : "No CI runs found on GitHub for this range.") : 'Turn on GitHub data with "gh": true in .claude/wit.json (uses the gh CLI).', status: "unknown",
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
  // Your targets (TARGET-3) grade the metrics they cover, in place of the default thresholds.
  for (const t of x.targets ?? []) {
    if (!t.metric || t.status === "no-data") continue;
    for (const mm of stages.flatMap((s) => s.metrics).filter((mm) => mm.id === t.metric .id)) {
      mm.status = t.status === "met" ? "good" : t.status === "close" ? "warn" : "bad";
      mm.target = `your target: ${t.label.toLowerCase()} ${t.direction === "higher" ? "≥" : "≤"} ${t.unit === "pct" ? `${Math.round(t.target * 100)}%` : t.target}`;
    }
  }
  // Review passes by either route: a pull request or an agent's review before landing.
  for (const s of stages) s.status = s.key === "review" ? best(s.metrics) : worst(s.metrics);
  const known = stages.filter((s) => s.status !== "unknown");
  const score = known.length ? Math.round((100 * known.reduce((sum, s) => sum + (s.status === "good" ? 1 : s.status === "warn" ? 0.5 : 0), 0)) / known.length) : null;
  return { score, stages, measured: known.length };
}
