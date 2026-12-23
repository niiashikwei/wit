// A subagent run as a unit of the holdout: measured on its own work, against its own arm, with the
// runs whose delegation prompt already asked for the practice left out of "without", and the
// project's CLAUDE.md overlap named (PRAC-29, PRAC-34, PRAC-35, PRAC-36).
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, test } from "node:test";
import type { DatabaseSync } from "node:sqlite";
import { ARM_GRACE_MS, armIndex, measure, MEASURES, NEEDED, NEEDED_SESSIONS, practicesReport, runArmIndex, TYPICAL_SESSIONS } from "../src/analyze/practices.ts";
import { parseTranscriptLine } from "../src/collect/parse.ts";
import { apply } from "../src/collect/write.ts";
import { openStore } from "../src/core/store.ts";
import { type ArmRecord, fileSource, HOLDOUT_EVERY, type PracticeSource } from "../src/hooks/practices.ts";

const FIX = join(import.meta.dirname, "fixtures", "subagent-units");
const T0 = Date.UTC(2026, 11, 20, 10);
const MIN = 60_000;
const DAY = 86_400_000;
const saved = process.env.WIT_HOME;
const tmp = realpathSync(mkdtempSync(join(tmpdir(), "wit-practice-units-")));
before(() => {
  process.env.WIT_HOME = join(tmp, "home");
});
after(() => {
  if (saved === undefined) delete process.env.WIT_HOME;
  else process.env.WIT_HOME = saved;
  rmSync(tmp, { recursive: true, force: true });
});

/** The fixture's main transcript and its two subagents' sidechains, read the way ingest reads them. */
function ingested() {
  const db = openStore(":memory:");
  const read = (file: string, agent?: string) => {
    for (const line of readFileSync(join(FIX, file), "utf8").split("\n").filter(Boolean)) apply(db, parseTranscriptLine(line, agent ? { agent } : {}), agent, join(FIX, file));
  };
  read("sess-units.jsonl");
  read("agent-a1.jsonl", "a1");
  read("agent-a2.jsonl", "a2");
  return db;
}

const source = (arms: ArmRecord[], state: Record<string, { on: true; since: number }> = { tdd: { on: true, since: 1 } }, history: { ts: number; id: string; on: boolean }[] = []): PracticeSource => ({
  arms: () => arms,
  state: () => state,
  history: () => history,
  judged: () => [],
  instructions: fileSource.instructions,
});

/** `n` runs of one arm, each in its own sidechain, red-first (TDD 100) or not (0); `prompted` asks for TDD in its delegation prompt. */
function runs(db: DatabaseSync, from: number, n: number, arm: "with" | "without", redFirst: boolean, prompted = 0) {
  const agent = db.prepare("insert into runs (id, kind, name, session, started_at, outcome, agent_id, prompted) values (?, 'agent', 'general-purpose', ?, ?, 'ok', ?, ?)");
  const tool = db.prepare("insert into runs (id, kind, name, session, started_at, duration_ms, outcome, trigger) values (?, 'tool', ?, ?, ?, 5, ?, ?)");
  const arms: ArmRecord[] = [];
  for (let i = from; i < from + n; i++) {
    const a = `ag${i}`, s = `p${i % 3}`, at = T0 + i * 20 * MIN;
    agent.run(`agent:${a}`, s, at, a, i - from < prompted ? "tdd,coverage" : null);
    const steps: [string, string, string][] = redFirst
      ? [["Edit", "ok", "/p/test/x.test.ts"], ["Bash", "error", "npm test"], ["Edit", "ok", "/p/src/x.ts"], ["Bash", "ok", "npm test"]]
      : [["Edit", "ok", "/p/src/x.ts"], ["Bash", "ok", "npm test"]];
    steps.forEach(([name, outcome, trigger], j) => tool.run(`${a}-${j}`, name, `${s}/agent-${a}`, at + (j + 1) * MIN, outcome, trigger));
    arms.push({ ts: 1, s, a, id: "tdd", arm });
  }
  return arms;
}

// @req PRAC-34
test("a subagent run's values come from its own sidechain, by the same per-task measure, and its session still counts its work", () => {
  const db = ingested();
  const { runs: units, tasks, per } = measure(db, T0 + 60 * MIN, "/p");
  const of = (agent: string) => units.find((u) => u.agent === agent)!;
  assert.deepEqual(units.map((u) => [u.agent, u.session]), [["a1", "sess-units"], ["a2", "sess-units"]]);
  assert.deepEqual(of("a1").values, { pyramid: 100, tdd: 100, coverage: 0, requirements: 100, research: 1, plan: 0 }, "test written and seen failing, then the code, then green");
  assert.deepEqual(of("a2").values, { tdd: 0, coverage: 0, requirements: 0, research: 0, plan: 0 }, "code with no test");
  assert.deepEqual([of("a1").prompted, of("a2").prompted], [[], ["tdd"]], "a2's delegation prompt asked for TDD");
  assert.equal(of("a1").at, T0 + 2 * MIN, "from its own first event, for its arm (its measure still runs from the call)");
  assert.equal(tasks.length, 1);
  assert.ok(per.get(tasks[0]!.id)!.coded, "the session's task still counts its subagents' edits (PRAC-7)");
});

// @req PRAC-34 PRAC-35 PRAC-8
test("subagent runs get their own contrast and verdict; a prompted run is left out of without and counted", () => {
  const db = openStore(":memory:");
  const arms = [...runs(db, 0, 12, "with", true), ...runs(db, 100, 14, "without", false, 3)];
  const r = practicesReport(db, T0 + 400 * 20 * MIN, false, null, source(arms));
  const tdd = r.cards.find((c) => c.id === "tdd")!;
  assert.deepEqual(tdd.runs, { nWith: 12, nWithout: 11, prompted: 3, with: 100, without: 0, verdict: "helping" }, "three of the fourteen without asked for TDD in their prompt");
  assert.deepEqual([tdd.verdict, tdd.nWith, tdd.nWithout], ["early", 0, 0], "no session has an arm: the sessions' holdout is still too early");
  assert.deepEqual([tdd.state, tdd.verdictBy], ["helping", "runs"], "the first verdict reached, and its unit");
  assert.equal(tdd.gain, null, "a gain is claimed from sessions only (cost and time are a session's)");
  assert.equal(r.tooEarly, 0, "a card with a verdict from its runs is not too early");
  const cov = r.cards.find((c) => c.id === "coverage")!;
  assert.deepEqual(cov.runs, { nWith: 0, nWithout: 0, prompted: 0, with: null, without: null, verdict: "early" }, "no coverage arm recorded");
  assert.equal(cov.verdictBy, null);
  // Nine runs without (after the exclusion) is one short of NEEDED: too early, as for sessions.
  const few = openStore(":memory:");
  const fewArms = [...runs(few, 0, 12, "with", true), ...runs(few, 100, 10, "without", false, 1)];
  const card = practicesReport(few, T0 + 400 * 20 * MIN, false, null, source(fewArms)).cards.find((c) => c.id === "tdd")!;
  assert.deepEqual([card.runs!.nWithout, card.runs!.prompted, card.runs!.verdict, card.state, card.verdictBy], [9, 1, "early", "early", null]);
});

// @req PRAC-34 PRAC-33
test("a task that delegated a run on the other arm is left out of its session's contrast for that practice and counted: no arm's work was done both ways", () => {
  const db = ingested();
  const at = T0 + DAY;
  const tddOf = (arms: ArmRecord[]) => practicesReport(db, at, false, "/p", source(arms, { tdd: { on: true, since: 1 }, research: { on: true, since: 1 } })).cards.filter((c) => c.id === "tdd" || c.id === "research").map((c) => [c.id, c.nWith, c.nWithout, c.mixed]);
  const rec = (arm: "with" | "without", a?: string, id = "tdd"): ArmRecord => ({ ts: 1, s: "sess-units", ...(a ? { a } : {}), id, arm });
  assert.deepEqual(tddOf([rec("with"), rec("with", "a1"), rec("with", "a2"), rec("with", undefined, "research")]), [["tdd", 1, 0, 0], ["research", 1, 0, 0]], "every run on the session's arm: the task counts");
  assert.deepEqual(tddOf([rec("with"), rec("with", "a1"), rec("without", "a2"), rec("with", undefined, "research")]), [["tdd", 0, 0, 1], ["research", 1, 0, 0]], "a2 held out of TDD in a with session: the task is left out of TDD only");
  assert.deepEqual(tddOf([rec("without"), rec("with", "a1")]), [["tdd", 0, 0, 1], ["research", 0, 0, 0]], "a run with the rule in a held-out session is mixed too");
});

// @req PRAC-34 PRAC-8
test("the power numbers are unchanged, and runs need the same minimums as sessions", () => {
  assert.deepEqual([NEEDED, NEEDED_SESSIONS, TYPICAL_SESSIONS, HOLDOUT_EVERY], [10, 8, 16, 5]);
  assert.deepEqual(Object.fromEntries(MEASURES.map((m) => [m.id, m.runs])), {
    router: null, tdd: "own", coverage: "own", pyramid: "own", solid: null, requirements: "own", research: "own", plan: "session", mockup: "session", parallel: "session",
  }, "a run is a unit for the practices measured on its own work; plan, mockup and parallel stay session-level; the router and SOLID have neither");
});

// @req PRAC-34
test("plan, mockup and parallel cards say they are measured on sessions only; the router's and SOLID's say nothing about runs", () => {
  const r = practicesReport(openStore(":memory:"), T0, false, null, source([]));
  const by = Object.fromEntries(r.cards.map((c) => [c.id, [c.sessionOnly, c.runs === null]]));
  assert.deepEqual(by, {
    router: [false, true], tdd: [false, false], coverage: [false, false], pyramid: [false, false], solid: [false, true],
    requirements: [false, false], research: [false, false], plan: [true, true], mockup: [true, true], parallel: [true, true],
  });
});

// @req PRAC-29 PRAC-34
test("a run takes its arm only if it started once the arm was recorded (a minute's grace) and while the practice was on", () => {
  const rec = (ts: number, a: string, arm: "with" | "without" = "with"): ArmRecord => ({ ts, s: "p", a, id: "tdd", arm });
  const idx = runArmIndex([rec(100, "x"), rec(200, "x", "without"), { ts: 5, s: "p", id: "tdd", arm: "without" }]);
  assert.deepEqual([...idx], [["x|tdd", { arm: "with", from: 100_000 - ARM_GRACE_MS }]], "the first record per run; a session's record is not a run's");
  assert.deepEqual([...armIndex([rec(100, "x")])], [], "and a run's record is not a session's");
  const db = openStore(":memory:");
  const late = runs(db, 0, 1, "with", true).map((a) => ({ ...a, ts: Math.floor((T0 + 2 * MIN + ARM_GRACE_MS) / 1000) + 1 }));
  const off = runs(db, 1, 1, "with", true);
  const history = [{ ts: Math.floor(T0 / 1000), id: "tdd", on: true }, { ts: Math.floor((T0 + 10 * MIN) / 1000), id: "tdd", on: false }];
  const card = practicesReport(db, T0 + DAY, false, null, source([...late, ...off], {}, history)).cards.find((c) => c.id === "tdd")!;
  assert.equal(card.runs!.nWith, 0, "one started before its arm was recorded, one after the practice was switched off");
  assert.equal(card.state, "off", "off, with nothing measured");
});

// @req PRAC-29 PRAC-34
test("a run whose start was delayed (a permission wait) keeps its arm: eligibility is from its own first event, not the call that asked for it", () => {
  const db = openStore(":memory:");
  // Each run's arm is recorded 90 s after its Agent call (past the minute's grace), when the subagent
  // started, and its first tool call comes 2 minutes after the call.
  const arms = [...runs(db, 0, 12, "with", true), ...runs(db, 100, 10, "without", false)].map((a, i) => ({ ...a, ts: Math.floor((T0 + (i < 12 ? i : 100 + i - 12) * 20 * MIN) / 1000) + 90 }));
  db.prepare("update runs set started_at = started_at + ? where kind = 'tool'").run(MIN);
  const units = measure(db, T0 + DAY).runs;
  assert.equal(units[0]!.at, T0 + 2 * MIN, "a run's start is its own first event");
  const card = practicesReport(db, T0 + 400 * 20 * MIN, false, null, source(arms)).cards.find((c) => c.id === "tdd")!;
  assert.deepEqual([card.runs!.nWith, card.runs!.nWithout], [12, 10], "no run dropped for its delayed start");
});

// @req PRAC-36
test("a card says when the project's CLAUDE.md already asks for its practice: the holdout measures Wit's rule on top of it", () => {
  const root = join(tmp, "proj");
  mkdirSync(join(root, ".claude"), { recursive: true });
  writeFileSync(join(root, "CLAUDE.md"), "## Writing code\nWrite the failing test first. Coverage stays at 100% of lines, branches and functions.\n");
  writeFileSync(join(root, ".claude", "CLAUDE.md"), "Run independent work in parallel.\n");
  const of = (r: ReturnType<typeof practicesReport>) => r.cards.filter((c) => c.claudeMd).map((c) => c.id);
  assert.deepEqual(of(practicesReport(openStore(":memory:"), T0, false, root, source([]))), ["tdd", "coverage", "parallel"]);
  assert.deepEqual(of(practicesReport(openStore(":memory:"), T0, false, null, source([]))), [], "no project folder: nothing read");
  assert.deepEqual(of(practicesReport(openStore(":memory:"), T0, false, join(tmp, "none"), source([]))), [], "no CLAUDE.md");
});

// @req PRAC-36 PRAC-21
test("the project's instructions come through the practice source, so the analysis reads no file itself", () => {
  const asked: string[] = [];
  const src = { ...source([]), instructions: (root: string) => (asked.push(root), "Keep the testing pyramid healthy.") };
  const r = practicesReport(openStore(":memory:"), T0, false, join(tmp, "none"), src);
  assert.deepEqual(r.cards.filter((c) => c.claudeMd).map((c) => c.id), ["pyramid"]);
  assert.deepEqual(asked, [join(tmp, "none")], "read once, for the project's folder");
  practicesReport(openStore(":memory:"), T0, false, null, src);
  assert.equal(asked.length, 1, "no project folder: not asked");
});
