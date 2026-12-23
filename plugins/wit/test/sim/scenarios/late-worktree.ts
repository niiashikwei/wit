/**
 * A late report (QUAL-5): a red test report written in a worktree checked out on a feature branch,
 * at a time inside main's commit c1. It is the feature branch's work, not main's: no main commit's
 * state, so c1 keeps its own green report.
 */
import { type Report, scenario } from "../scenario-types.ts";
import { DAY, HOUR, MIN, NOW } from "../time.ts";

const T0 = NOW - DAY;
const run = (id: string, at: number, status: "passed" | "failed", worktree?: string): Report => ({
  id, path: "junit.xml", at, kind: "junit", ...(worktree ? { worktree } : {}), cases: [{ name: "app works", status }],
});

export const lateWorktree = scenario({
  name: "late-worktree",
  steps: [
    { id: "c0", at: T0, msg: "start", files: { "src/app.ts": "export const v = 0;\n" } },
    { id: "f1", at: T0 + 30 * MIN, msg: "feat: try a change", branch: "feature/try", worktree: "try", files: { "src/try.ts": "export const t = 1;\n" } },
    { id: "c1", at: T0 + HOUR, msg: "change one", files: { "src/app.ts": "export const v = 1;\n" }, reports: [run("g1", T0 + HOUR + MIN, "passed"), run("wr", T0 + HOUR + 5 * MIN, "failed", "try")] },
    { id: "c2", at: T0 + 2 * HOUR, msg: "change two", files: { "src/app.ts": "export const v = 2;\n" }, reports: [run("g2", T0 + 2 * HOUR + MIN, "passed")] },
  ],
  expect: { stateOf: { g1: "c1", wr: null, g2: "c2" }, failing: { c0: null, c1: 0, c2: 0 } },
});
