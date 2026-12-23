/**
 * A late report (QUAL-5): at commit C (c1) the tests ran green; then, with the next change written
 * but not committed, they ran red; then that change was committed as C+1 (c2) and ran green. The red
 * report was written during C's time but over uncommitted code (HEAD+hash), so it is no commit's
 * state: C reads 0 failing.
 */
import { type Report, scenario } from "../scenario-types.ts";
import { DAY, HOUR, MIN, NOW } from "../time.ts";

const T0 = NOW - DAY;
const run = (id: string, at: number, failed = 0, dirty?: Report["dirty"]): Report => ({
  id, path: "junit.xml", at, kind: "junit", ...(dirty ? { dirty } : {}),
  cases: [{ name: "app works", status: "passed" }, ...Array.from({ length: failed }, (_, i) => ({ name: `edge ${i}`, status: "failed" as const }))],
});
const NEXT = "export const v = 2;\n";

export const lateDirty = scenario({
  name: "late-dirty",
  steps: [
    { id: "c0", at: T0, msg: "start", files: { "src/app.ts": "export const v = 0;\n" }, reports: [run("g0", T0 + MIN)] },
    { id: "c1", at: T0 + HOUR, msg: "change one", files: { "src/app.ts": "export const v = 1;\n" }, reports: [run("g1", T0 + HOUR + MIN), run("red", T0 + HOUR + 10 * MIN, 2, { "src/app.ts": NEXT })] },
    { id: "c2", at: T0 + HOUR + 20 * MIN, msg: "change two", files: { "src/app.ts": NEXT }, reports: [run("g2", T0 + HOUR + 21 * MIN)] },
  ],
  expect: { stateOf: { g0: "c0", g1: "c1", red: null, g2: "c2" }, failing: { c0: 0, c1: 0, c2: 0 } },
});
