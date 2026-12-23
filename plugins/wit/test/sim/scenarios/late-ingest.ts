/**
 * A late report (QUAL-5): written a minute after c1 (its time says so) but read three commits later,
 * with c4 checked out. It is not c4's state (it was written before c4); its time maps it to c1,
 * the newest first-parent commit at or before it, so c1 reads its one failing test.
 */
import { type Report, scenario, type Step } from "../scenario-types.ts";
import { DAY, HOUR, MIN, NOW } from "../time.ts";

const T0 = NOW - DAY;
const run = (id: string, at: number, failed: number): Report => ({
  id, path: "junit.xml", at, kind: "junit", cases: [{ name: "app works", status: "passed" }, ...Array.from({ length: failed }, () => ({ name: "edge", status: "failed" as const }))],
});
const steps: Step[] = Array.from({ length: 5 }, (_, i) => ({ id: `c${i}`, at: T0 + i * HOUR, msg: `change ${i}`, files: { "src/app.ts": `export const v = ${i};\n` } }));
steps[0]!.reports = [run("g0", T0 + MIN, 0)];
steps[4]!.reports = [run("late", T0 + HOUR + MIN, 1)];

export const lateIngest = scenario({
  name: "late-ingest",
  steps,
  expect: { stateOf: { g0: "c0", late: "c1" }, failing: { c0: 0, c1: 1, c2: null, c3: null, c4: null } },
});
