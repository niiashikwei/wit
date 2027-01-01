// A session's arm counts only for the tasks it ran after the arm was recorded, while the practice
// was on (PRAC-29): a long session switched on today does not carry its weeks of earlier tasks into
// the holdout, and no task is in both the holdout and the before side of the before/after.
import assert from "node:assert/strict";
import { mkdtempSync, realpathSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, test } from "node:test";
import { ARM_GRACE_MS, armIndex, practicesReport, solidCandidates, taskArm } from "../src/analyze/practices.ts";
import type { PracticeSource } from "../src/hooks/practices.ts";
import { RICH_NOW, richSeed, T0 } from "./helpers/practicesSeed.ts";

// The seed writes its practice files under Wit's home: this file's own folder, whatever the run's is (PRIV-7).
const saved = process.env.WIT_HOME;
const tmp = realpathSync(mkdtempSync(join(tmpdir(), "wit-practice-arms-")));
before(() => {
  process.env.WIT_HOME = join(tmp, "home");
});
after(() => {
  if (saved === undefined) delete process.env.WIT_HOME;
  else process.env.WIT_HOME = saved;
  rmSync(tmp, { recursive: true, force: true });
});

const DAY = 86_400_000;
const sec = (ms: number) => Math.floor(ms / 1000);

// @req PRAC-29
test("a task takes its session's arm only from when the arm was recorded, with a minute's grace, and while the practice was on", () => {
  const at = 1_000_000_000_000;
  const arms = armIndex([
    { ts: sec(at), s: "s1", id: "tdd", arm: "with" },
    { ts: sec(at), s: "s1", id: "tdd", arm: "without" }, // a later record of the same pair is not read
    { ts: Number.NaN, s: "s2", id: "tdd", arm: "without" }, // no time: counts from the switch-on
  ]);
  const on = new Map<string, [number, number][]>([["tdd", [[at - 10 * DAY, at + 10 * DAY]]]]);
  const arm = (session: string, t: number, periods = on) => taskArm(arms, periods, "tdd", { session, at: t });
  assert.equal(arm("s1", at - DAY), undefined, "before the arm was recorded");
  assert.equal(arm("s1", at - ARM_GRACE_MS), "with", "the prompt that recorded it, a little before the hook's clock");
  assert.equal(arm("s1", at + DAY), "with");
  assert.equal(arm("s1", at + 11 * DAY), undefined, "after the practice was switched off");
  assert.equal(arm("s2", at - 5 * DAY), "without");
  assert.equal(arm("s2", at - 11 * DAY), undefined, "before the practice was on");
  assert.equal(arm("s3", at), undefined, "a session with no arm");
  assert.equal(arm("s1", at + 11 * DAY, new Map()), "with", "no switch history known: the arm's own time decides");
  assert.equal(taskArm(arms, on, "plan", { session: "s1", at }), undefined, "another practice's arm");
});

/** The seeded store's practice files, with every arm (a SOLID one for each session too) recorded at `when` instead of at the start of time. */
function armsFrom(when: number, judged = true): PracticeSource {
  const { files } = richSeed();
  const sessions = [...new Set(files.arms.map((a) => a.s))];
  const arms = [...files.arms, ...sessions.map((s) => ({ ts: 0, s, id: "solid", arm: "with" as const }))].map((a) => ({ ...a, ts: sec(when) }));
  return { history: () => files.history, arms: () => arms, state: () => files.state, judged: () => (judged ? files.judged : []), instructions: () => "" };
}

// @req PRAC-29 PRAC-18
test("the holdout leaves out every task its session ran before the arm was recorded, so none is also a before", () => {
  const { db } = richSeed();
  const from = T0 + 120 * DAY; // the seeded tasks run from about day 7 to day 177
  const early = practicesReport(db, RICH_NOW, true, "/p", armsFrom(0));
  const late = practicesReport(db, RICH_NOW, true, "/p", armsFrom(from));
  const card = (r: typeof early, id: string) => r.cards.find((c) => c.id === id)!;
  const tdd = card(late, "tdd");
  assert.ok(card(early, "tdd").nWith + card(early, "tdd").nWithout > tdd.nWith + tdd.nWithout, "fewer tasks once the earlier ones are out");
  for (const c of late.cards) for (const t of c.tasks) assert.ok(t.at >= from - ARM_GRACE_MS, `${c.id}: a task from before its arm`);
  // The before side is tasks while it was off; the since side only tasks the holdout also counts as "with".
  const h = tdd.history!;
  assert.ok(h.nBefore > 0);
  assert.ok(h.nSince <= tdd.nWith);
});

// @req PRAC-29 PRAC-9
test("the blind judge only samples tasks its session ran after the SOLID arm was recorded", () => {
  const { db } = richSeed();
  const from = T0 + 120 * DAY; // the seeded tasks run from about day 7 to day 177
  // Nothing judged yet, so every coded task in a SOLID session is a candidate.
  const all = solidCandidates(db, RICH_NOW, null, armsFrom(0, false));
  const later = solidCandidates(db, RICH_NOW, null, armsFrom(from, false));
  assert.ok(all.length > later.length);
  assert.ok(later.every((c) => c.task.at >= from - ARM_GRACE_MS));
});
