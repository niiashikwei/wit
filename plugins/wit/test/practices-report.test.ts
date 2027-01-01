// The Practices report as a whole: its output for a store that reaches every card's branches is pinned (PRAC-7, PRAC-8).
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, test } from "node:test";
import { MEASURES, type MeasureContext, measure, onPeriods, practicesReport, readJudged } from "../src/analyze/practices.ts";
import type { Task } from "../src/analyze/tasks.ts";
import { fileSource, PRACTICES, practiceById, practicesDir, type PracticeSource } from "../src/hooks/practices.ts";
import { RICH_NOW, richSeed } from "./helpers/practicesSeed.ts";

// The seed writes its practice files under Wit's home: this file's own folder, whatever the run's is (PRIV-7).
const saved = process.env.WIT_HOME;
const tmp = realpathSync(mkdtempSync(join(tmpdir(), "wit-practice-rep-")));
before(() => {
  process.env.WIT_HOME = join(tmp, "home");
});
after(() => {
  if (saved === undefined) delete process.env.WIT_HOME;
  else process.env.WIT_HOME = saved;
  rmSync(tmp, { recursive: true, force: true });
});

/** The report as JSON carries it (an open period's Infinity reads back as null). */
const asJson = (x: unknown) => JSON.parse(JSON.stringify(x));
const PINNED = JSON.parse(readFileSync(join(import.meta.dirname, "fixtures", "practices-report.json"), "utf8"));

// @req PRAC-7 PRAC-8 PRAC-21
test("the report for a seeded store is the pinned one, card for card and number for number", () => {
  const { db } = richSeed();
  assert.deepEqual(asJson(practicesReport(db, RICH_NOW, true, "/p")), PINNED);
});

// @req PRAC-1 PRAC-7 PRAC-20
test("each practice has one entry in the measure table, in the list's order, saying how its evidence is read", () => {
  assert.deepEqual(MEASURES.map((m) => m.id), PRACTICES.map((p) => p.id));
  for (const m of MEASURES) assert.equal(m.better, practiceById(m.id)!.better, `${m.id} keeps its practice's direction`);
  const by = (id: string) => MEASURES.find((m) => m.id === id)!;
  assert.deepEqual(MEASURES.filter((m) => !m.holdout).map((m) => m.id), ["router"], "only the router has no holdout");
  assert.deepEqual(MEASURES.filter((m) => m.perTask === null).map((m) => m.id), ["router", "solid"], "the router and the judge have no per-task value");
  assert.deepEqual(MEASURES.filter((m) => m.proxies).map((m) => m.id), ["solid"]);
  assert.deepEqual(Object.fromEntries(MEASURES.map((m) => [m.id, m.unit])), { router: "$", tdd: "%", coverage: "%", pyramid: "%", solid: "score", requirements: "%", research: "n", plan: "%", mockup: "%", parallel: "%" });
  // A per-task measure reads its own practice's value and its own arm, and nothing where none applies.
  const t = { id: "t1", session: "s1" } as Task;
  const c = { per: new Map([["t1", { values: { tdd: 40 } }]]), arms: new Map([["s1|tdd", { arm: "with" as const, from: -Infinity }]]), periods: new Map() } as unknown as MeasureContext;
  assert.deepEqual([by("tdd").perTask!.value(t, c), by("tdd").perTask!.arm(t, c)], [40, "with"]);
  assert.deepEqual([by("plan").perTask!.value(t, c), by("plan").perTask!.arm(t, c)], [undefined, undefined]);
  // On: the router's own flag, every other practice from the state file.
  const on = { routerOn: true, state: { tdd: { on: true, since: 1 } } } as unknown as MeasureContext;
  assert.deepEqual(MEASURES.filter((m) => m.on(on)).map((m) => m.id), ["router", "tdd"]);
  // A state fixed whatever the evidence: the router's replay, SOLID before its first score.
  assert.deepEqual([by("router").fixed({ judged: [] } as unknown as MeasureContext), by("solid").fixed({ judged: [] } as unknown as MeasureContext), by("solid").fixed({ judged: [{}] } as unknown as MeasureContext), by("tdd").fixed({ judged: [] } as unknown as MeasureContext)], ["counterfactual", "not-scored", null, null]);
});

// @req PRAC-4 PRAC-8 PRAC-21
test("the analysis reads the practice files only through its source: an in-memory one gives the same report", () => {
  const { db, files } = richSeed();
  rmSync(practicesDir(), { recursive: true, force: true });
  const source: PracticeSource = { history: () => files.history, arms: () => files.arms, state: () => files.state, judged: () => files.judged, instructions: () => "" };
  assert.deepEqual(asJson(practicesReport(db, RICH_NOW, true, "/p", source)), PINNED);
  assert.notDeepEqual(asJson(practicesReport(db, RICH_NOW, true, "/p")), PINNED, "the files are gone, so the default source reads nothing");
  assert.deepEqual(readJudged(source).length, 24, "a skip is not a score");
  assert.deepEqual(onPeriods("mockup", null, source.history()), [[files.history[4]!.ts * 1000, files.history[5]!.ts * 1000]]);
});

// @req PRAC-4 PRAC-9
test("the file source reads each practice file the way the hook writes it", () => {
  const { files } = richSeed();
  assert.deepEqual(fileSource.arms(), files.arms);
  assert.deepEqual(fileSource.state(), files.state);
  assert.deepEqual(fileSource.history(), files.history);
  writeFileSync(join(practicesDir(), "solid.jsonl"), files.judged.map((j) => JSON.stringify(j)).join("\n") + "\n{bad\n" + JSON.stringify({ task: "x", arm: "maybe", score: 1 }) + "\n" + JSON.stringify({ arm: "with" }) + "\n");
  assert.deepEqual(fileSource.judged(), files.judged, "broken lines, unknown arms and lines naming no task are skipped");
  rmSync(practicesDir(), { recursive: true, force: true });
  assert.deepEqual([fileSource.arms(), fileSource.state(), fileSource.history(), fileSource.judged()], [[], {}, [], []], "no files: nothing recorded");
});

// @req PRAC-10
test("the gain is over the page's range: the verdicts read every task up to its end, the saving counts only the with-arm tasks inside it", () => {
  const { db, files } = richSeed();
  const source: PracticeSource = { history: () => files.history, arms: () => files.arms, state: () => files.state, judged: () => files.judged, instructions: () => "" };
  const all = practicesReport(db, RICH_NOW, true, "/p", source);
  assert.deepEqual(asJson(practicesReport(db, RICH_NOW, true, "/p", source, { from: -Infinity, to: RICH_NOW })), asJson(all), "the whole history is today's report");
  const DAY = 86_400_000;
  const tdd = (r: typeof all) => r.cards.find((c) => c.id === "tdd")!;
  const taskTimes = measure(db, RICH_NOW).tasks.map((t) => t.at).sort((a, b) => a - b);
  const mid = taskTimes[Math.floor(taskTimes.length / 2)]!;
  const late = practicesReport(db, RICH_NOW, true, "/p", source, { from: mid, to: RICH_NOW });
  assert.equal(tdd(late).verdict, tdd(all).verdict, "the verdict still reads every task");
  assert.ok(tdd(late).gain!.usd[1] < tdd(all).gain!.usd[1], "a narrower range saves less");
  assert.ok(late.gain.usd < all.gain.usd && late.gain.minutes <= all.gain.minutes, "and so does the total, each task once");
  const none = practicesReport(db, RICH_NOW, true, "/p", source, { from: RICH_NOW + DAY, to: RICH_NOW + 2 * DAY });
  assert.deepEqual(tdd(none).gain!.usd, [0, 0], "no with-arm task in the range: nothing saved in it");
  assert.deepEqual([none.gain.usd, none.gain.minutes], [0, 0]);
  const early = practicesReport(db, RICH_NOW, true, "/p", source, { from: -Infinity, to: taskTimes[0]! });
  assert.ok(early.cards.every((c) => c.nWith + c.nWithout <= 1), "a range that ends early reads only the tasks up to its end");
});
