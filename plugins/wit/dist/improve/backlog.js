/**
 * The backlog's one scoring formula, so a proposal can't game its own priority:
 *   score = minutes saved a week × confidence ÷ (hours of effort × (1 + risk of the change))
 * with risk 0 for configuration, 0.5 for restructuring a workflow, 1 for changing test code, and
 * the small-batch rule: one hypothesis, one target metric, about 200 changed lines or fewer.
 */
import { count } from "../core/count.js";
                                                   
                                                     

export const MAX_CHANGED_LINES = 200;
/** Risk of a change by its kind. */
export const RISK = { config: 0, workflow: 0.5, testCode: 1 }         ;

                            
                         
                     
                      
               
 

/** The score; invalid inputs throw rather than produce a misleading number. */
export function score(o           )         {
  if (o.effortHours <= 0) throw new Error("effortHours must be positive");
  if (o.confidence < 0 || o.confidence > 1) throw new Error("confidence must be between 0 and 1");
  if (o.risk < 0) throw new Error("risk must not be negative");
  if (o.minutesPerWeek < 0) throw new Error("expected saving must not be negative");
  return (o.minutesPerWeek * o.confidence) / (o.effortHours * (1 + o.risk));
}

/** Confidence in a technique from its record: Beta(1, 1) prior, so 0.5 with no history. */
export function techniqueConfidence(successes        , failures        )         {
  if (successes < 0 || failures < 0) throw new Error("counts must not be negative");
  return (successes + 1) / (successes + failures + 2);
}

/** Small-batch rule: what stops an item being ranked, if anything. */
export function checkSmallBatch(o                                                                    )           {
  const problems           = [];
  if (o.changedLines > MAX_CHANGED_LINES) problems.push(`estimated ${count(o.changedLines, "changed line")} exceeds ${MAX_CHANGED_LINES}; split it`);
  if (!o.hypothesis.trim()) problems.push("missing hypothesis");
  if (!o.targetMetric.trim()) problems.push("missing target metric");
  return problems;
}

/** What a CI stage is usually shortened with. */
const CI_HOW                         = {
  queue: "Jobs wait for a runner: raise concurrency, use larger or more runners, or start independent jobs without waiting on others.",
  install: "Cache dependencies (actions/cache or setup-* cache), or install once and share the result between jobs.",
  build: "Cache build output between runs and build only what changed.",
  lint: "Lint only changed files, cache the linter's results, or run it alongside the build instead of before it.",
  typecheck: "Use incremental type checking with a cached build-info file, and run it alongside other jobs.",
  unit: "Shard the suite across parallel jobs and run the slowest tests first.",
  integration: "Shard across jobs, reuse service containers, and run only suites touched by the change on pull requests.",
  e2e: "Shard across machines, and run the full suite on merge rather than every push.",
  security: "Run full scans on a schedule or on merge, and scan only changed code on pull requests.",
  deploy: "Deploy artifacts the build already made instead of rebuilding them.",
};

/** CI stages that take real time on the critical path, as improvement candidates. */
export function ciCandidates(bottlenecks              )                {
  return bottlenecks
    .filter((b) => b.minutesPerWeek >= 5 && b.stage !== "other")
    .map((b) => {
      const c                                     = {
        id: `ci-${b.stage}`,
        title: `Shorten the ${b.stage} stage of CI`,
        evidence: `${b.stage} is ${Math.round(b.shareOfCriticalPath * 100)}% of the CI critical path, ${b.minutesPerWeek} min a week (${b.trend}).`,
        how: CI_HOW[b.stage] ?? "Split the stage's jobs so they run in parallel, and cache what they rebuild.",
        area: "flow",
        // A typical fix takes back about a third of the stage.
        minutesPerWeek: Math.round(b.minutesPerWeek / 3),
        risk: 0,
        effortHours: 2,
        confidence: techniqueConfidence(0, 0),
        changeRisk: RISK.workflow,
        changedLines: 60,
        link: null,
      };
      return { ...c, roi: Math.round((c.minutesPerWeek / c.effortHours) * 10) / 10, score: scoreOf(c) };
    });
}

/** An improvement's score: its weekly minutes (with 30 a week for each point of what slips through). */
export function scoreOf(i                                                                                                             )         {
  const s = score({ minutesPerWeek: i.minutesPerWeek + 30 * i.risk, confidence: i.confidence ?? 0.5, effortHours: Math.max(0.25, i.effortHours), risk: i.changeRisk ?? RISK.config });
  return Math.round(s * 100) / 100;
}

/** The backlog: items that pass the small-batch rule ranked by score (ties by id), the rest held with why. */
export function backlog(items               ) {
  const ranked                = [];
  const held                                           = [];
  for (const i of items) {
    const problems = checkSmallBatch({ changedLines: i.changedLines ?? 50, hypothesis: i.how, targetMetric: i.area });
    if (problems.length) held.push({ ...i, problems });
    else ranked.push(i);
  }
  ranked.sort((a, b) => b.score - a.score || a.id.localeCompare(b.id));
  return { ranked, held };
}
