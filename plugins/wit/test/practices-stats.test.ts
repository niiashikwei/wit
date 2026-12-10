// Does a practice's verdict mean anything? Property tests on null and real effects, with tasks
// clustered in sessions as the holdout assigns them (PRAC-8, CMP-10).
import assert from "node:assert/strict";
import { test } from "node:test";
import { compareValues, seeded } from "../src/improve/compare.ts";
import { contrast, NEEDED, NEEDED_SESSIONS } from "../src/analyze/practices.ts";

/** A seeded normal deviate. */
const normal = (rand: () => number) => Math.sqrt(-2 * Math.log(rand() + 1e-12)) * Math.cos(2 * Math.PI * rand());

/**
 * One holdout's tasks: `sessions` sessions, 1 in 5 without, `k` tasks each; a task's value is its
 * session's own level (sd `sdSession`) plus its own noise (sd `sdTask`), plus `effect` with the practice.
 */
export function holdout(rand: () => number, sessions: number, k: number, effect = 0, sdSession = 15, sdTask = 5) {
  const w: number[] = [], o: number[] = [], cw: string[] = [], co: string[] = [];
  for (let s = 0; s < sessions; s++) {
    const without = rand() < 0.2;
    const level = 50 + normal(rand) * sdSession + (without ? 0 : effect);
    for (let t = 0; t < k; t++) {
      (without ? o : w).push(level + normal(rand) * sdTask);
      (without ? co : cw).push(`s${s}`);
    }
  }
  return { w, o, cw, co };
}

const rates = (reps: number, f: () => string) => {
  const n: Record<string, number> = { helping: 0, hurting: 0, none: 0, early: 0 };
  for (let r = 0; r < reps; r++) n[f()]!++;
  return n;
};

// @req PRAC-8
// @req CMP-10
test("no real difference: clustered by session, Helping or Hurting comes up rarely; unclustered, often", () => {
  // Pooled over three seeds, so the bound isn't fitted to one seed's luck.
  const reps = 120;
  let clustered = 0, naive = 0, runs = 0;
  for (const seed of [2026, 7, 31]) {
    const rand = seeded(seed);
    for (let r = 0; r < reps; r++, runs++) {
      const { w, o, cw, co } = holdout(rand, 80, 5);
      const c = contrast(w, o, "higher", { with: cw, without: co }, { resamples: 300 });
      if (c.verdict === "helping" || c.verdict === "hurting") clustered++;
      const n = compareValues(o, w, { better: "higher", minUnits: NEEDED, minEffect: 0.05, resamples: 300 });
      if (n.verdict === "helping" || n.verdict === "hurting") naive++;
    }
  }
  assert.ok(clustered / runs <= 0.15, `clustered false verdicts ${clustered}/${runs}`);
  assert.ok(naive / runs >= 0.3, `tasks treated as independent: false verdicts ${naive}/${runs}`);
});

// @req PRAC-8
test("a real effect of a typical size is found most of the time once there are enough sessions", () => {
  const rand = seeded(7);
  const n = rates(100, () => {
    const { w, o, cw, co } = holdout(rand, 150, 5, 20);
    return contrast(w, o, "higher", { with: cw, without: co }, { resamples: 300 }).verdict;
  });
  assert.ok(n.helping! >= 70, JSON.stringify(n));
  assert.equal(n.hurting, 0, JSON.stringify(n));
});

// @req PRAC-8
test("one long session is one unit of evidence: thirty tasks in a single session give Too early", () => {
  const w = Array.from({ length: 30 }, (_, i) => 80 + (i % 5)), o = Array.from({ length: 30 }, (_, i) => 20 + (i % 5));
  const one = contrast(w, o, "higher", { with: w.map((_, i) => `w${i}`), without: o.map(() => "only") });
  assert.deepEqual([one.verdict, one.kA, one.nA], ["early", 1, 30]);
  const tasksShort = contrast(w.slice(0, NEEDED - 1), o.slice(0, NEEDED - 1), "higher", { with: w.map((_, i) => `w${i}`), without: o.map((_, i) => `o${i}`) });
  assert.deepEqual([tasksShort.verdict, tasksShort.kA >= NEEDED_SESSIONS, tasksShort.kB >= NEEDED_SESSIONS], ["early", true, true], `sessions enough but fewer than ${NEEDED} tasks`);
  const enough = contrast(w, o, "higher", { with: w.map((_, i) => `w${i}`), without: o.map((_, i) => `o${i % NEEDED_SESSIONS}`) });
  assert.equal(enough.verdict, "helping", `${NEEDED_SESSIONS} sessions and ${NEEDED} tasks a side`);
});
