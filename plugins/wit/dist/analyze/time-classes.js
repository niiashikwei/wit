/**
 * Which numbers follow a History range A..B (ARCH-29, Time model): every Code metric is in exactly one
 * of four time classes, each with its label.
 *
 * - **structural**: read from the tree at each end, shown A → B;
 * - **asOf**: from the report at or before each end (coverage, failing tests), "not measured at A" with none;
 * - **window**: over the source files changed in (A, B], from the report at or before B;
 * - **global**: not per commit, shown for the dashboard's own range (DORA, CI, flaky tests, guardrails, AI share and rework,
 *   churn hotspots).
 *
 * The Code metrics are the glossary's Code view (Quality's tests, coverage and code-analysis groups
 * moved there in 2.12, as Code › Tests and the Map), and the delivery and AI numbers History labels
 * with their global range.
 */
import { DEFINITIONS } from "../core/definitions.js";

                                                                    

export const TIME_CLASSES                                       = {
  structural: [
    "arch.modules", "arch.cycles", "arch.ruleBreaks", "arch.hubs", "arch.orphans", "arch.instability", "arch.coupling", "arch.externals",
    "code.complexity", "code.cohesion", "code.cognitive", "code.nesting", "code.maintainability", "code.duplication", "code.size", "code.churn", "code.hotspots",
    "tests.testedness", "tests.count", "tests.pyramidShape", "history.flagsHeld",
  ],
  asOf: ["coverage.lines", "coverage.branches", "tests.failingShare", "tests.slowest", "tests.duration", "code.changeRisk", "code.pyramidShape"],
  window: ["coverage.changedCode", "code.patchCoverage", "history.regressions"],
  global: [
    "dora.deployFrequency", "dora.leadTime", "dora.changeFailureRate", "dora.timeToRestore", "ci.buildDuration", "ci.buildSuccess", "git.commitsToMain",
    "tests.flaky", "guardrails.ok", "tests.ratio", "ai.rework", "ai.commitShare", "quality.hotspots",
  ],
};

/** Every Code metric: the Code view's (Code › Tests and the Map's from 2.12) and the global numbers History labels. */
export const CODE_METRICS                    = [...new Set([...DEFINITIONS.filter((d) => d.view === "code").map((d) => d.id), ...TIME_CLASSES.global])];

const BY_ID = new Map(Object.entries(TIME_CLASSES).flatMap(([c, ids]) => ids.map((id) => [id, c             ])));

/** A metric's time class, or null for one that isn't a Code metric. */
export const timeClassOf = (id        )                   => BY_ID.get(id) ?? null;

/** How a class's numbers are labelled in History; `global` names the range a global number is shown for. */
export function timeLabel(c           , { global }                    )         {
  return {
    structural: "A → B",
    asOf: "as of the report at or before A / B",
    window: "(A, B], from the report at or before B",
    global: `Not per commit: shown for ${global}`,
  }[c];
}
