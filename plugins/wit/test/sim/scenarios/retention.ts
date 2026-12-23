/**
 * Report retention (DATA-5): beyond the newest 60 versions of a report, Wit keeps per path the
 * newest version that is each release tag's state and each first-parent commit's, up to 200.
 *
 * 201 commits on main, an hour apart, with release tags v1.0.0, v1.1.0 and v1.2.0 on c000, c100
 * and c190. junit.xml has 75 versions: 5 at c000, 3 each at c100 to c102, 6 each at c190 to c199,
 * and one written in the worktree `check` over uncommitted code (HEAD+hash), which is no commit's
 * state. coverage/lcov.info has 201 versions, one a minute after each commit, so each is mapped to
 * its own commit and the 200 cap binds: the tagged c000 is kept and c001 is dropped.
 */
import { type Files, type Report, scenario, type Step } from "../scenario-types.ts";
import { DAY, HOUR, MIN, NOW } from "../time.ts";

const T0 = NOW - 10 * DAY;
const id = (i: number) => `c${String(i).padStart(3, "0")}`;
const TAGS: Record<number, string> = { 0: "v1.0.0", 100: "v1.1.0", 190: "v1.2.0" };
/** Test report versions per commit. */
const RUNS: Record<number, number> = { 0: 5, 100: 3, 101: 3, 102: 3, ...Object.fromEntries(Array.from({ length: 10 }, (_, k) => [190 + k, 6])) };

const junit = (rid: string, at: number, more: { worktree?: string; dirty?: Files } = {}): Report => ({ id: rid, path: "junit.xml", at, kind: "junit", cases: [{ name: "app works", status: "passed" }], ...more });

const steps: Step[] = [];
for (let i = 0; i <= 200; i++) {
  const at = T0 + i * HOUR;
  steps.push({
    id: id(i),
    at,
    msg: `change ${i}`,
    files: { "src/app.ts": `export const v = ${i};\n` },
    ...(TAGS[i] ? { tag: { name: TAGS[i]!, message: `Release ${TAGS[i]}` } } : {}),
    reports: [
      ...Array.from({ length: RUNS[i] ?? 0 }, (_, k) => junit(`j-${id(i)}-${k}`, at + (k + 1) * MIN)),
      { id: `cov-${id(i)}`, path: "coverage/lcov.info", at: at + MIN, kind: "lcov", files: [{ file: "src/app.ts", lines: 1, hit: 1 }] },
    ],
  });
  if (i === 50) {
    steps.push({
      id: "w050", at: at + 10 * MIN, msg: "check a change in a worktree", branch: "feature/check", parents: [id(50)], worktree: "check", files: { "src/check.ts": "export const check = true;\n" },
      reports: [junit("wt", at + 11 * MIN, { worktree: "check", dirty: { "src/app.ts": "export const v = -1;\n" } })],
    });
  }
}

export const retention = scenario({
  name: "retention",
  steps,
  expect: {
    dropped: {
      "junit.xml": ["j-c000-0", "j-c000-1", "j-c000-2", "j-c000-3", "wt", "j-c100-0", "j-c100-1", "j-c101-0", "j-c101-1", "j-c102-0", "j-c102-1"],
      "coverage/lcov.info": ["cov-c001"],
    },
    stateOf: { "j-c000-4": "c000", "j-c100-2": "c100", wt: null, "cov-c000": "c000", "cov-c001": "c001", "cov-c200": "c200" },
  },
});
