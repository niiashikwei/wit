// How each practice is measured from a session, and the with/without contrast (PRAC-7, PRAC-8, PRAC-9).
import assert from "node:assert/strict";
import { mkdtempSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, test } from "node:test";
import { concurrency, contrast, type Ev, NEEDED, NEEDED_SESSIONS, practicesReport, savedPerTask, savingRange, taskValues, verdictOf } from "../src/analyze/practices.ts";
import { openStore } from "../src/core/store.ts";
import { practicesDir } from "../src/hooks/practices.ts";
import { seed } from "./helpers/practicesSeed.ts";

const MIN = 60_000;
const DAY = 86_400_000;
const T0 = Date.UTC(2026, 11, 1, 9);
const saved = process.env.WIT_HOME;
const tmp = realpathSync(mkdtempSync(join(tmpdir(), "wit-practice-an-")));
before(() => {
  process.env.WIT_HOME = join(tmp, "home");
});
after(() => {
  if (saved === undefined) delete process.env.WIT_HOME;
  else process.env.WIT_HOME = saved;
  rmSync(tmp, { recursive: true, force: true });
});

/** An event in the project /p's session (Claude Code writes the folder, `cwd`, on every call). */
const ev = (at: number, name: string, trigger: string | null = null, outcome = "ok", kind = "tool", dur = 5): Ev => ({ at: T0 + at, kind, name, trigger, outcome, dur, cwd: "/p" });
const task = { at: T0 + 10 * MIN, endAt: T0 + 20 * MIN, durationMs: 10 * MIN };
const at = (m: number, s = 0) => 10 * MIN + m * MIN + s;
const values = (evs: Ev[], from = 0) => taskValues(task, evs, T0 + from);

// @req PRAC-7
test("TDD: the share of a task's code episodes where a new test was seen failing first", () => {
  const red = values([ev(at(1), "Edit", "/p/test/a.test.ts"), ev(at(2), "Bash", "npm test", "error"), ev(at(3), "Edit", "/p/src/a.ts"), ev(at(4), "Bash", "npm test")]);
  assert.equal(red.values.tdd, 100);
  assert.deepEqual([red.coded, red.tdd], [true, { episodes: 1, testFirst: 1, redFirst: 1, verified: 1, refactors: 0 }]);
  assert.equal(values([ev(at(1), "Bash", "npm test", "error"), ev(at(2), "Edit", "/p/src/a.ts")]).values.tdd, 0, "a broken suite before any new test is not red");
  assert.equal(values([ev(at(1), "Edit", "/p/src/a.ts"), ev(at(2), "Bash", "npm test", "error")]).values.tdd, 0);
  assert.equal(values([ev(at(1), "Edit", "/p/test/a.test.ts"), ev(at(2), "Bash", "npm test", "error"), ev(at(3), "Edit", "/p/src/a.ts"), ev(at(4), "Bash", "npm test"), ev(at(5), "Edit", "/p/src/b.ts")]).values.tdd, 50, "two episodes, one red-first");
  assert.equal(values([ev(at(1), "Bash", "sed -i '' 's/a/b/' src/a.ts")]).values.tdd, 0, "an edit through the shell counts");
  const none = values([ev(at(1), "Edit", "/p/docs/readme.md"), ev(at(2), "Edit", "/p/src/page.html")]);
  assert.deepEqual([none.coded, none.values.tdd], [false, undefined], "docs and html are not code");
});

// @req PRAC-7
test("coverage and requirements: tests green (and coverage measured) after the last source edit, with tests written", () => {
  const done = values([ev(at(1), "Edit", "/p/src/a.ts"), ev(at(2), "Edit", "/p/test/a.test.ts"), ev(at(3), "Bash", "node --test --experimental-test-coverage"), ev(at(4), "Edit", "/p/src/b.ts")]);
  assert.deepEqual([done.values.coverage, done.values.requirements], [0, 0], "a later edit un-verifies it");
  const ok = values([ev(at(1), "Edit", "/p/src/a.ts"), ev(at(2), "Edit", "/p/test/a.test.ts"), ev(at(3), "Bash", "npm test -- --coverage")]);
  assert.deepEqual([ok.values.coverage, ok.values.requirements], [100, 100]);
  const failed = values([ev(at(1), "Edit", "/p/src/a.ts"), ev(at(2), "Edit", "/p/test/a.test.ts"), ev(at(3), "Bash", "npm test", "error")]);
  assert.deepEqual([failed.values.coverage, failed.values.requirements], [0, 0]);
  const untested = values([ev(at(1), "Edit", "/p/src/a.ts"), ev(at(3), "Bash", "npm test")]);
  assert.deepEqual([untested.values.coverage, untested.values.requirements], [0, 0], "no test written: requirements not shown met");
});

// @req PRAC-7
test("pyramid: the share of the tests a task touches that are unit-level", () => {
  const mix = values([ev(at(1), "Write", "/p/test/a.test.ts"), ev(at(2), "Write", "/p/test/b.test.ts"), ev(at(3), "Write", "/p/e2e/flow.e2e.ts"), ev(at(4), "Edit", "/p/test/a.test.ts")]);
  assert.ok(Math.abs(mix.values.pyramid! - 200 / 3) < 1e-9, "a file counts once");
  assert.equal(mix.coded, false, "tests alone are not a code task");
  assert.equal(values([ev(at(1), "Edit", "/p/src/a.ts")]).values.pyramid, undefined);
});

// @req PRAC-7
test("research and plan: reads and agents before the first source edit, and a plan with a question since the last coding task", () => {
  const evs = [ev(-5 * MIN, "ExitPlanMode"), ev(-4 * MIN, "AskUserQuestion"), ev(at(1), "Read"), ev(at(1, 1), "Grep"), ev(at(1, 2), "Task", null, "ok", "agent"), ev(at(2), "Bash", "ls"), ev(at(3), "Edit", "/p/src/a.ts"), ev(at(4), "Read")];
  const planned = values(evs, -10 * MIN);
  assert.deepEqual([planned.values.research, planned.values.plan], [3, 100]);
  assert.equal(values(evs, -3 * MIN).values.plan, 0, "the plan is from an earlier work item");
  assert.equal(values([ev(at(1), "ExitPlanMode"), ev(at(2), "Edit", "/p/src/a.ts")]).values.plan, 0, "a plan without a question is not clarified");
  assert.equal(values([ev(at(1), "AskUserQuestion"), ev(at(2), "Edit", "/p/src/a.ts")]).values.plan, 0);
  assert.equal(values([ev(at(1), "Edit", "/p/src/a.ts")]).values.research, 0);
});

// @req PRAC-7
test("mockup: UI work needs a mockup shown and approved before the first source edit", () => {
  const ui = (...evs: Ev[]) => values([...evs, ev(at(5), "Edit", "/p/web/src/views.js")], -30 * MIN).values.mockup;
  assert.equal(ui(), 0, "no mockup");
  assert.equal(ui(ev(at(1), "Write", null)), 0, "a write with no path is not a mockup");
  assert.equal(ui(ev(-20 * MIN, "Write", "/s/mockup.html")), 0, "a mockup in an earlier prompt is not approved by a later prompt alone");
  assert.equal(ui(ev(-20 * MIN, "Write", "/s/mockup.html"), ev(-19 * MIN, "AskUserQuestion")), 100, "approved in an earlier prompt of the work item");
  assert.equal(ui(ev(at(1), "Write", "/s/mockup.html")), 0, "mockup in this prompt with no approval");
  assert.equal(ui(ev(at(1), "Write", "/s/mockup.html"), ev(at(2), "AskUserQuestion")), 100, "approved by a question");
  assert.equal(ui(ev(at(1), "mcp__claude-artifacts__publish_version"), ev(at(2), "AskUserQuestion")), 100, "an artifact counts as a mockup");
  assert.equal(ui(ev(at(2), "AskUserQuestion"), ev(at(3), "Write", "/s/mockup.html")), 0, "a question before the mockup approves nothing");
  assert.equal(values([ev(at(1), "Edit", "/p/src/a.ts")]).values.mockup, undefined, "not UI work");
});

// @req PRAC-7
test("parallel: the wall time of two or more agents as a share of their summed time, with how many ran at once", () => {
  const agent = (m: number, dur: number) => ev(at(m), "Task", null, "ok", "agent", dur * MIN);
  assert.equal(values([agent(1, 5), agent(2, 5)]).values.parallel, 60);
  assert.equal(values([agent(1, 5)]).values.parallel, undefined, "one agent is not parallel work");
  assert.equal(concurrency([]), 0);
  assert.equal(concurrency([agent(1, 5), agent(2, 1), agent(8, 1)]), 2);
  assert.equal(concurrency([agent(1, 1), agent(8, 1)]), 1);
  assert.equal(concurrency([ev(at(1), "Read")]), 0, "tools are not agents");
});

// @req PRAC-8
test("the verdict needs ten tasks on each side, then a significant gain that is big enough", () => {
  const lo = Array.from({ length: NEEDED }, (_, i) => 10 + i);
  const hi = lo.map((x) => x + 50);
  assert.equal(verdictOf(hi.slice(1), lo, "higher"), "early");
  assert.equal(verdictOf(hi, lo.slice(1), "higher"), "early");
  assert.equal(verdictOf(hi, lo, "higher"), "helping");
  assert.equal(verdictOf(lo, hi, "higher"), "hurting");
  assert.equal(verdictOf(lo, hi, "lower"), "helping");
  assert.equal(verdictOf(hi, lo, "lower"), "hurting");
  assert.equal(verdictOf(lo, lo.map((x) => x + 0.001), "higher"), "none", "significant but tiny is no difference");
  assert.equal(verdictOf(lo, [...lo].reverse(), "higher"), "none", "the same numbers");
});

// @req PRAC-8
test("so far is a range from the same 90% bootstrap as the verdict, resampled by session, never below zero", () => {
  const ten = (x: number) => Array.from({ length: NEEDED }, () => x);
  const range = (w: readonly number[], o: readonly number[], clusters?: Parameters<typeof savedPerTask>[2]) => savingRange(savedPerTask(w, o, clusters), w.length);
  assert.deepEqual(range(ten(1), ten(3)), [20, 20], "two saved on each of ten tasks");
  const w = Array.from({ length: NEEDED }, (_, i) => 1 + (i % 2) * 4), o = w.map((x) => x + 1);
  const saved = savedPerTask(w, o);
  const c = contrast(w, o, "lower");
  assert.deepEqual([saved.lo, saved.hi, saved.delta], [-c.hi!, -c.lo!, -c.delta!], "the verdict's own interval, read as without minus with");
  const noisy = savingRange(saved, NEEDED);
  assert.ok(noisy[0] < noisy[1] && noisy[0] >= 0);
  assert.deepEqual(noisy, [Math.max(0, saved.lo! * NEEDED), saved.hi! * NEEDED], "the saving's interval times the tasks with it");
  assert.deepEqual(range(ten(5), ten(1)), [0, 0], "worse: nothing saved");
  assert.deepEqual(range([2], [2, 2]), [0, 0], "too few to have an interval: nothing claimed");
  const s = (n: number) => Array.from({ length: NEEDED }, (_, i) => `s${i % n}`);
  assert.deepEqual(range(ten(1), ten(3), { with: s(NEEDED), without: s(2) }), [0, 0], `fewer than ${NEEDED_SESSIONS} sessions without it: nothing claimed`);
});

// @req PRAC-7
// @req PRAC-8
test("with and without are compared over sessions that ran side by side, and what it saved is claimed once the verdict is out", () => {
  const { db } = seed();
  const r = practicesReport(db, T0 + 400 * DAY);
  const tdd = r.cards.find((c) => c.id === "tdd")!;
  assert.deepEqual([tdd.nWith, tdd.nWithout, tdd.with, tdd.without, tdd.verdict], [46, 23, 87, 0, "helping"]);
  assert.ok(tdd.gain && tdd.gain.usd[1] >= tdd.gain.usd[0] && tdd.gain.usd[1] > 0, "dollars saved");
  assert.ok(tdd.gain!.minutes.every((m) => m >= 0));
  assert.deepEqual([tdd.on, tdd.since, tdd.unit, tdd.agent], [true, 3, "%", "practice-tests"]);
  assert.ok(tdd.shared.cost[0]! < tdd.shared.cost[1]!, "with cost less");
  assert.ok(tdd.shared.corrected[0] !== null && tdd.shared.rework[0] !== null && tdd.shared.minutes[0] !== null);
  assert.equal(tdd.weeks.length, 8, "the latest eight weeks");
  assert.ok(tdd.weeks.every((w, i) => i === 0 || w.week > tdd.weeks[i - 1]!.week));
  assert.equal(tdd.tasks.length, 8);
  assert.ok(tdd.tasks[0]!.at > tdd.tasks[7]!.at, "newest first");
  assert.equal(tdd.needsScore, false);
  const cov = r.cards.find((c) => c.id === "coverage")!;
  assert.deepEqual([cov.nWith, cov.verdict, cov.gain], [0, "early", null], "no arms recorded for it: nothing claimed");
  assert.deepEqual([cov.with, cov.without, cov.weeks, cov.on], [null, null, [], false]);
  assert.equal(r.cards.find((c) => c.id === "router")!.nWith, 0);
  assert.equal(r.cards.length, 10);
  assert.ok(tdd.shared.rework[0]! > 0, "a task whose next one edited the same files is rework");
  assert.equal(tdd.gain!.avoided!.label, "corrections", "fewer corrections with it");
  const more = practicesReport(seed("with").db, T0 + 400 * DAY).cards.find((c) => c.id === "tdd")!;
  assert.equal(more.gain!.avoided, null, "more corrections with it: none avoided");
  assert.deepEqual([r.on, r.total, r.adherence, r.tooEarly], [2, 10, 87, 1], "plan is on but has no arms yet");
  assert.ok(r.gain.usd > 0 && r.gain.minutes >= 0);
  const empty = practicesReport(openStore(":memory:"), T0);
  assert.deepEqual([empty.cards.length, empty.adherence, empty.gain], [10, null, { usd: 0, minutes: 0, rule: "each task once" }]);
});

// @req PRAC-9
test("SOLID is scored from the blind judge's file, and says so until one exists", () => {
  const { db, ids } = seed();
  assert.equal(practicesReport(db, T0 + 400 * DAY).cards.find((c) => c.id === "solid")!.needsScore, true);
  writeFileSync(
    join(practicesDir(), "solid.jsonl"),
    ids.slice(0, 24).map((task, i) => JSON.stringify({ task, session: task.split(":")[0], arm: i % 2 ? "with" : "without", score: i % 2 ? 80 : 50, at: 1 })).join("\n") + "\n{bad\n" + JSON.stringify({ task: "gone:1", arm: "with", score: 70 }) + "\n" + JSON.stringify({ task: "x", arm: "maybe", score: 1 }) + "\n",
  );
  const solid = practicesReport(db, T0 + 400 * DAY).cards.find((c) => c.id === "solid")!;
  assert.deepEqual([solid.needsScore, solid.nWith, solid.nWithout, solid.unit, solid.verdict], [false, 12, 12, "score", "helping"]);
  assert.deepEqual([solid.with, solid.without], [80, 50]);
});

// @req PRAC-8
test("each card counts sessions as well as tasks on each side, and judges by session", () => {
  const { db } = seed();
  const tdd = practicesReport(db, T0 + 400 * DAY).cards.find((c) => c.id === "tdd")!;
  assert.deepEqual([tdd.sWith, tdd.sWithout, tdd.neededSessions, tdd.needed, tdd.holdoutEvery], [40, 20, NEEDED_SESSIONS, NEEDED, 5]);
  // The same tasks, but every "without" session folded into three: too few sessions for a verdict.
  const arms = Array.from({ length: 60 }, (_, i) => JSON.stringify({ ts: 1, s: `sess${i}`, id: "tdd", arm: i % 3 === 0 && i < 9 ? "without" : "with" }));
  writeFileSync(join(practicesDir(), "arms.jsonl"), arms.join("\n") + "\n");
  const few = practicesReport(db, T0 + 400 * DAY).cards.find((c) => c.id === "tdd")!;
  assert.deepEqual([few.sWithout, few.verdict, few.gain], [3, "early", null]);
});

// @req PRAC-8
test("a share where higher is better needs a difference of 2 points (the rate rule)", () => {
  const z = Array.from({ length: NEEDED }, () => 0), one = z.map(() => 1);
  assert.equal(contrast(one, z, "higher").verdict, "helping", "a plain mean: 5% of nothing is nothing");
  const pct = contrast(one, z, "higher", undefined, { pct: true });
  assert.deepEqual([pct.verdict, pct.threshold, pct.a, Math.round(pct.b!)], ["none", 2, 0, 1], "a share: 1 point is under 2");
  assert.equal(contrast(z.map(() => 40), z, "higher", undefined, { pct: true }).verdict, "helping");
});

// @req PRAC-16
test("the total saving counts each task once: a task with several helping practices gets the largest of their savings", () => {
  const { db } = seed();
  // TDD and coverage share their arms, so both help on the very same tasks.
  const arms = Array.from({ length: 60 }, (_, i) => ["tdd", "coverage"].map((id) => JSON.stringify({ ts: 1, s: `sess${i}`, id, arm: i % 3 === 0 ? "without" : "with" }))).flat();
  writeFileSync(join(practicesDir(), "arms.jsonl"), arms.join("\n") + "\n");
  writeFileSync(join(practicesDir(), "state.json"), JSON.stringify({ tdd: { on: true, since: 3 }, coverage: { on: true, since: 3 } }));
  const r = practicesReport(db, T0 + 400 * DAY);
  const [tdd, cov] = ["tdd", "coverage"].map((id) => r.cards.find((c) => c.id === id)!);
  assert.deepEqual([tdd!.verdict, cov!.verdict], ["helping", "helping"]);
  const mid = (g: [number, number]) => (g[0] + g[1]) / 2;
  const each = Math.max(mid(tdd!.gain!.usd), mid(cov!.gain!.usd));
  assert.ok(Math.abs(r.gain.usd - Math.round(each * 100) / 100) < 0.011, `${r.gain.usd} is one practice's saving, not ${mid(tdd!.gain!.usd) + mid(cov!.gain!.usd)}`);
  assert.equal(r.gain.minutes, Math.round(Math.max(mid(tdd!.gain!.minutes), mid(cov!.gain!.minutes))));
  assert.equal(r.gain.rule, "each task once");
});

// @req PRAC-17
test("the router has no holdout: its card says its numbers are a replay, not a with/without contrast", () => {
  writeFileSync(join(practicesDir(), "state.json"), "{}");
  const r = practicesReport(openStore(":memory:"), T0, true);
  const router = r.cards.find((c) => c.id === "router")!;
  assert.deepEqual([router.state, router.verdict, router.nWith, router.nWithout, router.on], ["counterfactual", "early", 0, 0, true]);
  assert.equal(r.tooEarly, 0, "and it is never counted as too early");
});

// @req PRAC-7 DEF-3
test("the report's verified share: fix and feature tasks that changed source with a passing run after their last source edit, as a 0–1 share", () => {
  const db = openStore(":memory:");
  const prompt = db.prepare("insert into prompts (session, at, text) values (?, ?, ?)");
  const run = db.prepare("insert into runs (id, kind, name, session, started_at, duration_ms, outcome, trigger) values (?, 'tool', ?, ?, ?, 5, ?, ?)");
  // One session a task: two fixes checked after their last edit, one feature whose run came before its last edit,
  // a feature whose run failed, a refactor (not a fix or feature) and a fix that changed only docs.
  const tasks: [string, [string, string, string][]][] = [
    ["Fix the crash in src/api/server.ts when the body is empty", [["Edit", "ok", "/p/src/server.ts"], ["Bash", "ok", "npm test"]]],
    ["Fix the date bug in src/a.ts please", [["Edit", "ok", "/p/src/a.ts"], ["Bash", "ok", "npm run verify"]]],
    ["Add an export button to the toolbar in src/ui/toolbar.ts", [["Bash", "ok", "npm test"], ["Edit", "ok", "/p/src/ui/toolbar.ts"]]],
    ["Add a search box to the header in src/ui/header.ts", [["Edit", "ok", "/p/src/ui/header.ts"], ["Bash", "error", "npm test"]]],
    ["Refactor the store module to use one cache", [["Edit", "ok", "/p/src/store.ts"], ["Bash", "ok", "npm test"]]],
    ["Fix the typo in docs/guide.md", [["Edit", "ok", "/p/docs/guide.md"], ["Bash", "ok", "npm test"]]],
  ];
  tasks.forEach(([text, steps], i) => {
    const s = `v${i}`, when = T0 + i * DAY;
    prompt.run(s, when, text);
    steps.forEach(([name, outcome, trigger], j) => run.run(`${s}-${j}`, name, s, when + (j + 1) * 2000, outcome, trigger));
  });
  assert.deepEqual(practicesReport(db, T0 + 10 * DAY).verified, { share: 2 / 4, tasks: 4 });
  assert.deepEqual(practicesReport(openStore(":memory:"), T0).verified, { share: null, tasks: 0 }, "no such task: no share");
});
