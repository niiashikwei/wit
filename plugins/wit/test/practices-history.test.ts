// History before/after (PRAC-18): the tasks before a practice was switched on against those since,
// a second, weaker comparison beside the holdout, with the period confounder always listed.
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, beforeEach, test } from "node:test";
import type { DatabaseSync } from "node:sqlite";
import { onPeriods, practicesReport } from "../src/analyze/practices.ts";
import { PERIOD_CONFOUNDER } from "../src/improve/compare.ts";
import { openStore } from "../src/core/store.ts";
import { practicesDir } from "../src/hooks/practices.ts";

const MIN = 60_000;
const DAY = 86_400_000;
const T0 = Date.UTC(2026, 9, 1, 9);
const saved = process.env.WIT_HOME;
const tmp = realpathSync(mkdtempSync(join(tmpdir(), "wit-practice-hist-")));
let n = 0;
beforeEach(() => {
  process.env.WIT_HOME = join(tmp, `home${++n}`);
  mkdirSync(practicesDir(), { recursive: true });
});
after(() => {
  if (saved === undefined) delete process.env.WIT_HOME;
  else process.env.WIT_HOME = saved;
  rmSync(tmp, { recursive: true, force: true });
});

/**
 * One session a day from `from`, `tasks` coding tasks each; red-first TDD (100) when `good(day)`,
 * code first (0) otherwise. Returns the session ids by day.
 */
function sessions(db: DatabaseSync, from: number, days: number, good: (d: number) => boolean, o: { tasks?: number; product?: string; tag?: string } = {}) {
  const prompt = db.prepare("insert into prompts (session, at, text, product) values (?, ?, ?, ?)");
  const run = db.prepare("insert into runs (id, kind, name, session, started_at, duration_ms, outcome, trigger) values (?, ?, ?, ?, ?, 5, ?, ?)");
  const ids: string[] = [];
  for (let d = 0; d < days; d++) {
    const s = `${o.tag ?? "s"}${from}-${d}`;
    ids.push(s);
    for (let k = 0; k < (o.tasks ?? 2); k++) {
      const at = from + d * DAY + k * 60 * MIN;
      prompt.run(s, at, `task ${d}.${k}`, o.product ?? "claude-code");
      const steps: [string, string, string][] = good(d)
        ? [["Edit", "ok", `/p/test/a${k}.test.ts`], ["Bash", "error", "npm test"], ["Edit", "ok", `/p/src/a${k}.ts`], ["Bash", "ok", "npm test"]]
        : [["Edit", "ok", `/p/src/a${k}.ts`], ["Edit", "ok", `/p/test/a${k}.test.ts`], ["Bash", "ok", "npm test"]];
      steps.forEach(([name, outcome, trigger], j) => run.run(`${s}-${k}-${j}`, "tool", name, s, at + (j + 1) * 1000, outcome, trigger));
    }
  }
  return ids;
}

const write = (file: string, lines: object[]) => writeFileSync(join(practicesDir(), file), lines.map((l) => JSON.stringify(l)).join("\n") + "\n");
const on = (ms: number) => ({ ts: Math.floor(ms / 1000), id: "tdd", on: true });
const off = (ms: number) => ({ ts: Math.floor(ms / 1000), id: "tdd", on: false });
const arms = (ids: string[], arm: (i: number) => "with" | "without") => ids.map((s, i) => ({ ts: 1, s, id: "tdd", arm: arm(i) }));
const tdd = (db: DatabaseSync, now: number) => practicesReport(db, now).cards.find((c) => c.id === "tdd")!;

// @req PRAC-18
test("before you switched it on against since: a weaker comparison, labelled, with the period confounder; it decides the card when the holdout is too early", () => {
  const db = openStore(":memory:");
  const SWITCH = T0 + 30 * DAY;
  sessions(db, T0, 30, () => false);
  const since = sessions(db, SWITCH + DAY, 20, () => true);
  write("history.jsonl", [on(SWITCH)]);
  writeFileSync(join(practicesDir(), "state.json"), JSON.stringify({ tdd: { on: true, since: Math.floor(SWITCH / 1000) } }));
  write("arms.jsonl", arms(since, (i) => (i < 2 ? "without" : "with")));
  const c = tdd(db, SWITCH + 40 * DAY);
  assert.equal(c.verdict, "early", "two sessions without it: the holdout is too early");
  const h = c.history!;
  assert.deepEqual([h.label, h.evidence, h.at, h.verdict], ["since you switched it on", "weaker", Math.floor(SWITCH / 1000) * 1000, "helping"]);
  assert.deepEqual([h.nBefore, h.sBefore, h.nSince, h.sSince, h.before, h.since], [60, 30, 36, 18, 0, 100], "the holdout's own without-sessions are in neither group");
  assert.deepEqual(h.confounders, [PERIOD_CONFOUNDER]);
  assert.equal(h.disagrees, false);
  assert.equal(c.state, "before-after");
});

// @req PRAC-18
test("the holdout wins when both have a verdict, and a disagreement is flagged", () => {
  const db = openStore(":memory:");
  const SWITCH = T0 + 30 * DAY;
  sessions(db, T0, 30, () => false);
  // Since: the with-arm sessions do better than before, but the holdout's without-sessions do just as well.
  const since = sessions(db, SWITCH + DAY, 60, () => true);
  write("history.jsonl", [on(SWITCH)]);
  writeFileSync(join(practicesDir(), "state.json"), JSON.stringify({ tdd: { on: true, since: Math.floor(SWITCH / 1000) } }));
  write("arms.jsonl", arms(since, (i) => (i % 5 === 0 ? "without" : "with")));
  const c = tdd(db, SWITCH + 80 * DAY);
  assert.deepEqual([c.verdict, c.history!.verdict, c.history!.disagrees, c.state], ["none", "helping", true, "none"]);
});

// @req PRAC-18
test("switched on at the start of the history: nothing before, so too early", () => {
  const db = openStore(":memory:");
  const since = sessions(db, T0 + DAY, 20, () => true);
  write("history.jsonl", [on(T0)]);
  writeFileSync(join(practicesDir(), "state.json"), JSON.stringify({ tdd: { on: true, since: Math.floor(T0 / 1000) } }));
  write("arms.jsonl", arms(since, () => "with"));
  const h = tdd(db, T0 + 30 * DAY).history!;
  assert.deepEqual([h.nBefore, h.sBefore, h.verdict], [0, 0, "early"]);
});

// @req PRAC-18
test("too few sessions or tasks on either side: too early", () => {
  const db = openStore(":memory:");
  const SWITCH = T0 + 30 * DAY;
  sessions(db, SWITCH - 7 * DAY, 7, () => false);
  const since = sessions(db, SWITCH + DAY, 20, () => true);
  write("history.jsonl", [on(SWITCH)]);
  writeFileSync(join(practicesDir(), "state.json"), JSON.stringify({ tdd: { on: true, since: Math.floor(SWITCH / 1000) } }));
  write("arms.jsonl", arms(since, () => "with"));
  const h = tdd(db, SWITCH + 40 * DAY).history!;
  assert.deepEqual([h.sBefore, h.nBefore, h.verdict], [7, 14, "early"], "seven sessions before: one short of eight");
});

// @req PRAC-18
test("switched on and off repeatedly: off spells count as before, on spells (with-arm) as since, and no task is in both", () => {
  const db = openStore(":memory:");
  const A = T0, B = T0 + 10 * DAY, C = T0 + 20 * DAY, D = T0 + 30 * DAY;
  const offFirst = sessions(db, A, 10, () => false, { tag: "a" });
  const on1 = sessions(db, B, 10, () => true, { tag: "b" });
  const offGap = sessions(db, C, 10, () => false, { tag: "c" });
  const on2 = sessions(db, D, 10, () => true, { tag: "d" });
  write("history.jsonl", [on(B - MIN), off(C - MIN), on(D - MIN), { broken: true }]);
  writeFileSync(join(practicesDir(), "state.json"), JSON.stringify({ tdd: { on: true, since: Math.floor((D - MIN) / 1000) } }));
  write("arms.jsonl", arms([...on1, ...on2], () => "with"));
  assert.deepEqual(onPeriods("tdd", Math.floor((D - MIN) / 1000)), [[B - MIN, C - MIN], [D - MIN, Infinity]]);
  const h = tdd(db, D + 20 * DAY).history!;
  assert.deepEqual([h.sBefore, h.sSince, h.nBefore + h.nSince, h.at], [offFirst.length + offGap.length, on1.length + on2.length, 80, Math.floor((D - MIN) / 1000) * 1000]);
  assert.equal(h.verdict, "helping");
});

// @req PRAC-18
test("no switch recorded in the history: the state's own since is the switch; switched off with nothing: no comparison", () => {
  const db = openStore(":memory:");
  const SWITCH = T0 + 30 * DAY;
  sessions(db, T0, 10, () => false);
  const since = sessions(db, SWITCH + DAY, 10, () => true);
  writeFileSync(join(practicesDir(), "state.json"), JSON.stringify({ tdd: { on: true, since: Math.floor(SWITCH / 1000) } }));
  write("arms.jsonl", arms(since, () => "with"));
  assert.deepEqual(onPeriods("tdd", Math.floor(SWITCH / 1000), []), [[Math.floor(SWITCH / 1000) * 1000, Infinity]]);
  assert.equal(tdd(db, SWITCH + 20 * DAY).history!.verdict, "helping");
  writeFileSync(join(practicesDir(), "state.json"), "{}");
  const offCard = tdd(db, SWITCH + 20 * DAY);
  assert.deepEqual([offCard.history, offCard.on], [null, false], "never switched on as far as Wit knows");
  assert.equal(practicesReport(db, SWITCH).cards.find((c) => c.id === "router")!.history, null, "the router and SOLID have no before/after");
});

// @req PRAC-18
test("only the products the rules reach count before: another product's sessions are left out", () => {
  const db = openStore(":memory:");
  const SWITCH = T0 + 30 * DAY;
  sessions(db, T0, 10, () => false);
  sessions(db, T0, 10, () => true, { product: "codex", tag: "x" });
  const since = sessions(db, SWITCH + DAY, 10, () => true);
  write("history.jsonl", [on(SWITCH)]);
  writeFileSync(join(practicesDir(), "state.json"), JSON.stringify({ tdd: { on: true, since: Math.floor(SWITCH / 1000) } }));
  write("arms.jsonl", arms(since, () => "with"));
  const h = tdd(db, SWITCH + 20 * DAY).history!;
  assert.deepEqual([h.sBefore, h.before], [10, 0], "Codex never gets the rules, so its tasks are no 'before'");
});
