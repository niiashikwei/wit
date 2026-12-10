/**
 * Dev only (not shipped): how many sessions a practice needs before its verdict means anything.
 *
 *   node scripts/practices-power.ts
 *
 * Simulates the 1-in-5 session holdout with tasks clustered in sessions (each session has its own
 * level, so its tasks move together) and runs the real contrast (src/analyze/practices.ts):
 *  1. on null data, how often Helping or Hurting comes up, for each minimum of sessions a side;
 *  2. for typical effects, how many sessions in all (and without the practice) it takes to find
 *     the effect four times in five.
 * Its output sets NEEDED_SESSIONS and TYPICAL_SESSIONS.
 */
import { seeded } from "../plugins/wit/src/improve/compare.ts";
import { compareValues } from "../plugins/wit/src/improve/compare.ts";
import { NEEDED } from "../plugins/wit/src/analyze/practices.ts";

const rand = seeded(99);
const normal = () => Math.sqrt(-2 * Math.log(rand() + 1e-12)) * Math.cos(2 * Math.PI * rand());
const TASKS = 5; // tasks per session, typical in this machine's history (see scripts/practices-replay.ts)

type Kind = "flag" | "cost";
/** One holdout: flags are 0/100 per task around a session's own propensity; cost is lognormal with a session level. */
function holdout(sessions: number, kind: Kind, effect: number) {
  const w: number[] = [], o: number[] = [], cw: string[] = [], co: string[] = [];
  for (let s = 0; s < sessions; s++) {
    const without = rand() < 0.2;
    if (kind === "flag") {
      const p = Math.min(0.98, Math.max(0.02, 0.35 + normal() * 0.2 + (without ? 0 : effect)));
      for (let t = 0; t < TASKS; t++) ((without ? o : w).push(rand() < p ? 100 : 0), (without ? co : cw).push(`s${s}`));
    } else {
      const level = Math.log(0.8) + normal() * 0.6 + (without ? 0 : Math.log(1 - effect));
      for (let t = 0; t < TASKS; t++) ((without ? o : w).push(Math.exp(level + normal() * 0.8)), (without ? co : cw).push(`s${s}`));
    }
  }
  return { w, o, cw, co };
}

function verdict(kind: Kind, minSessions: number, d: ReturnType<typeof holdout>) {
  const pct = kind === "flag";
  const k = pct ? 100 : 1;
  return compareValues(d.o.map((x) => x / k), d.w.map((x) => x / k), { better: pct ? "higher" : "lower", minUnits: minSessions, minObs: NEEDED, ...(pct ? { rate: true } : { minEffect: 0.05 }), resamples: 300 }, [], { a: d.co, b: d.cw }).verdict;
}

const REPS = 200;
console.log(`Null data, ${TASKS} tasks a session: share of Helping/Hurting (false) among all runs, and among decided runs`);
for (const kind of ["flag", "cost"] as const)
  for (const min of [3, 5, 8, 10])
    for (const sessions of [40, 80, 160]) {
      let bad = 0, decided = 0;
      for (let r = 0; r < REPS; r++) {
        const v = verdict(kind, min, holdout(sessions, kind, 0));
        if (v !== "early") decided++;
        if (v === "helping" || v === "hurting") bad++;
      }
      console.log(`  ${kind.padEnd(4)} min ${String(min).padStart(2)} sessions a side, ${String(sessions).padStart(3)} sessions: false ${(bad / REPS * 100).toFixed(0).padStart(3)}% of runs, ${decided ? ((bad / decided) * 100).toFixed(0) : "-"}% of decided`);
    }

console.log(`\nTypical effects: sessions in all needed to find it 4 times in 5 (1 in 5 of them without)`);
for (const [kind, effect, label] of [["flag", 0.2, "adherence +20 points"], ["flag", 0.3, "adherence +30 points"], ["cost", 0.15, "cost per task -15%"], ["cost", 0.3, "cost per task -30%"]] as const) {
  let found = "> 640";
  for (const sessions of [20, 40, 60, 80, 120, 160, 240, 320, 480, 640]) {
    let hit = 0;
    for (let r = 0; r < 100; r++) if (verdict(kind, 8, holdout(sessions, kind, effect)) === "helping") hit++;
    if (hit >= 80) {
      found = `${sessions} (about ${Math.round(sessions / 5)} without)`;
      break;
    }
  }
  console.log(`  ${label.padEnd(22)} ${found}`);
}
