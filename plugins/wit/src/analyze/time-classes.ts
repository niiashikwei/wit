/**
 * Which numbers follow a History range A..B (ARCH-29, Time model): every Code metric is in exactly one
 * of four time classes, each with its label.
 *
 * - **structural**: read from the tree at each end, shown A → B;
 * - **asOf**: from the report at or before each end (coverage, failing tests), "not measured at A" with none;
 * - **window**: over the source files changed in (A, B], from the report at or before B;
 * - **global**: not per commit, shown for the dashboard's own range (DORA, CI, flaky tests, guardrails, AI share and rework,
 *   churn hotspots, and Code › Delivery's deploys, reviews, CI and local pipeline from 2.16).
 *
 * The Code metrics are the glossary's Code view (Quality's tests, coverage and code-analysis groups
 * moved there in 2.12, as Code › Tests and the Map), and the delivery and AI numbers History labels
 * with their global range.
 */
import { DEFINITIONS } from "../core/definitions.ts";

export type TimeClass = "structural" | "asOf" | "window" | "global";

export const TIME_CLASSES: Record<TimeClass, readonly string[]> = {
  structural: [
    "arch.modules", "arch.cycles", "arch.ruleBreaks", "arch.hubs", "arch.orphans", "arch.instability", "arch.coupling", "arch.externals",
    "code.complexity", "code.cohesion", "code.cognitive", "code.nesting", "code.maintainability", "code.duplication", "code.size", "code.churn", "code.hotspots", "code.designBreaks",
    "tests.testedness", "tests.count", "tests.pyramidShape", "history.flagsHeld",
  ],
  asOf: ["coverage.lines", "coverage.branches", "tests.failingShare", "tests.slowest", "tests.duration", "code.changeRisk", "code.pyramidShape"],
  window: ["coverage.changedCode", "code.patchCoverage", "history.regressions"],
  global: [
    "dora.deployFrequency", "dora.leadTime", "dora.changeFailureRate", "dora.timeToRestore", "ci.buildDuration", "ci.buildSuccess", "git.commitsToMain",
    "tests.flaky", "guardrails.ok", "tests.ratio", "ai.rework", "ai.commitShare", "quality.hotspots",
    // Code › Delivery's (Flow's until 2.16): deploys, reviews, CI and the local pipeline's waits, none per commit.
    "dora.deploys", "cost.perDeploy", "review.prShare", "review.agentApproval", "review.landedReviewed", "ci.passRate", "ci.medianRun", "ci.runs",
    "ci.criticalPath", "ci.bottleneckShare", "ci.stageMinutes", "pipeline.runs", "pipeline.failRate", "pipeline.lostTime", "wait.total", "wait.p50",
    "hooks.waitPerPrompt",
  ],
};

/** Every Code metric: the Code view's (Code › Tests and the Map's from 2.12) and the global numbers History labels. */
export const CODE_METRICS: readonly string[] = [...new Set([...DEFINITIONS.filter((d) => d.view === "code").map((d) => d.id), ...TIME_CLASSES.global])];

const BY_ID = new Map(Object.entries(TIME_CLASSES).flatMap(([c, ids]) => ids.map((id) => [id, c as TimeClass])));

/** A metric's time class, or null for one that isn't a Code metric. */
export const timeClassOf = (id: string): TimeClass | null => BY_ID.get(id) ?? null;

/** How a class's numbers are labelled in History; `global` names the range a global number is shown for. */
export function timeLabel(c: TimeClass, { global }: { global: string }): string {
  return {
    structural: "A → B",
    asOf: "as of the report at or before A / B",
    window: "(A, B], from the report at or before B",
    global: `Not per commit: shown for ${global}`,
  }[c];
}
