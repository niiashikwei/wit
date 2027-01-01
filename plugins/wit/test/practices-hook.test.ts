// The practices' hook, holdout and reviewers, at their edges: arms over many sessions, the rule
// for each arm, the All switch, broken state, write errors, the latency budget, the hook's
// registration, and the reviewers' PRACTICE-VERDICT line (PRAC-3, PRAC-4, PRAC-5, PRAC-6, PRAC-14).
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, statSync, utimesSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, test } from "node:test";
import { practicesReport } from "../src/analyze/practices.ts";
import { reviewers } from "../src/analyze/flow.ts";
import { agentVerdict, practiceVerdictOf } from "../src/collect/parse.ts";
import { openStore } from "../src/core/store.ts";
import { armOf, HOLDOUT_EVERY, PRACTICES, practiceRules, practicesDir, readArms } from "../src/hooks/practices.ts";
import { h, loadState, stateDir, withState } from "../src/hooks/store.ts";
import { setAllPractices, setPractice } from "../src/surfaces/practices.ts";
import { PLUGIN, Wit } from "./hooks-helpers.ts";

const ENV = ["WIT_HOME", "CLAUDE_CONFIG_DIR", "WIT_METRICS"] as const;
const saved = Object.fromEntries(ENV.map((k) => [k, process.env[k]]));
const tmp = realpathSync(mkdtempSync(join(tmpdir(), "wit-practice-hook-")));
const NOW = Date.UTC(2026, 11, 9, 12);
let n = 0;
const fresh = () => (process.env.WIT_HOME = join(tmp, `home${++n}`));
const ruled = PRACTICES.filter((p) => p.rule);
const stateOf = (ids: string[]) => {
  mkdirSync(practicesDir(), { recursive: true });
  writeFileSync(join(practicesDir(), "state.json"), JSON.stringify(Object.fromEntries(ids.map((id) => [id, { on: true, since: 1 }]))));
};
/** A session in the given arm for every one of `ids`. */
const sessionIn = (arm: "with" | "without", ids: string[]) => {
  for (let i = 0; i < 100_000; i++) if (ids.every((id) => armOf(`s${i}`, id) === arm)) return `s${i}`;
  throw new Error("none");
};

before(() => {
  process.env.CLAUDE_CONFIG_DIR = join(tmp, "claude");
  mkdirSync(join(tmp, "claude"), { recursive: true });
});
after(() => {
  for (const k of ENV) {
    if (saved[k] === undefined) delete process.env[k];
    else process.env[k] = saved[k];
  }
  rmSync(tmp, { recursive: true, force: true });
});

// @req PRAC-4
test("the holdout: about one session in five over 10,000, within a statistical bound, independently per practice", () => {
  const N = 10_000;
  const p = 1 / HOLDOUT_EVERY;
  const bound = 4.5 * Math.sqrt((p * (1 - p)) / N); // a 4.5-sigma band: a fair hash fails it about once in 150,000 runs
  const ids = Array.from({ length: N }, (_, i) => `${(i * 2654435761) % 4294967296}-session-${i}`);
  for (const pr of ruled) {
    const share = ids.filter((s) => armOf(s, pr.id) === "without").length / N;
    assert.ok(Math.abs(share - p) < bound, `${pr.id}: without share ${share}`);
  }
  const both = ids.filter((s) => armOf(s, "tdd") === "without" && armOf(s, "plan") === "without").length / N;
  assert.ok(Math.abs(both - p * p) < 4.5 * Math.sqrt((p * p * (1 - p * p)) / N), `without both: ${both}, independent would be ${p * p}`);
  assert.ok(ids.slice(0, 50).every((s) => armOf(s, "tdd") === armOf(s, "tdd")), "stable");
});

// @req PRAC-5
test("the rules: only practices that are on, only in their with arm; a practice that is off records no arm", () => {
  fresh();
  assert.equal(practiceRules("s-none"), null, "nothing on");
  stateOf(["tdd"]);
  const w = sessionIn("with", ["tdd", "plan"]);
  assert.equal(practiceRules(w), `Wit practices (switched on):\n- ${ruled.find((p) => p.id === "tdd")!.rule}`);
  assert.equal(practiceRules(sessionIn("without", ["tdd"])), null, "held out: no rule");
  assert.deepEqual([...new Set(readArms().map((a) => a.id))], ["tdd"], "plan is off: no arm");
});

// @req PRAC-14
test("all practices on gives every rule to a session in every with arm; all off gives none", () => {
  fresh();
  setAllPractices(true, NOW);
  const w = sessionIn("with", ruled.map((p) => p.id));
  const lines = practiceRules(w)!.split("\n").slice(1);
  assert.deepEqual(lines, ruled.map((p) => `- ${p.rule}`));
  setAllPractices(false, NOW);
  assert.equal(practiceRules(w), null);
});

// @req PRAC-1
test("a missing, corrupt or half-written state file means nothing is on, and the prompt goes ahead", () => {
  fresh();
  assert.equal(practiceRules("s1"), null, "missing");
  mkdirSync(practicesDir(), { recursive: true });
  for (const text of ["", "not json", '{"tdd":{"on":true', "null", "[1,2]", '{"tdd":"on"}'])
    writeFileSync(join(practicesDir(), "state.json"), text), assert.equal(practiceRules("s1"), null, JSON.stringify(text));
});

// @req PRAC-2
test("a switch is written whole: a new state file replaces the old one in one step, leaving nothing beside it", () => {
  fresh();
  setPractice("tdd", true, NOW);
  const ino = statSync(join(practicesDir(), "state.json")).ino;
  setPractice("plan", true, NOW);
  assert.notEqual(statSync(join(practicesDir(), "state.json")).ino, ino, "replaced by a renamed file, never rewritten in place (a reader can't see half a file)");
  assert.deepEqual(readdirSync(practicesDir()).sort(), ["history.jsonl", "state.json"]);
  assert.deepEqual(Object.keys(JSON.parse(readFileSync(join(practicesDir(), "state.json"), "utf8"))), ["tdd", "plan"]);
});

// @req PRAC-4
test("an arm recorded twice for a session (state lost between prompts) is read back once, the first record winning", () => {
  fresh();
  mkdirSync(practicesDir(), { recursive: true });
  writeFileSync(join(practicesDir(), "arms.jsonl"), ['{"ts":1,"s":"a","id":"tdd","arm":"with"}', '{"ts":2,"s":"a","id":"tdd","arm":"without"}', '{"ts":2,"s":"a","id":"plan","arm":"with"}'].join("\n") + "\n");
  assert.deepEqual(readArms().map((a) => [a.s, a.id, a.arm]), [["a", "tdd", "with"], ["a", "plan", "with"]]);
});

// @req PRAC-5
test("when the arm can't be written, the rules still reach the prompt", () => {
  fresh();
  stateOf(["tdd"]);
  mkdirSync(join(practicesDir(), "arms.jsonl")); // a folder where the file should be: every append fails
  const w = sessionIn("with", ["tdd"]);
  assert.match(practiceRules(w)!, /TDD: write a failing test first/);
  const hook = new Wit();
  mkdirSync(join(hook.home, "practices", "arms.jsonl"), { recursive: true });
  writeFileSync(join(hook.home, "practices", "state.json"), JSON.stringify({ tdd: { on: true, since: 1 } }));
  const out = hook.hook("user_prompt", { session_id: w, prompt: "implement the importer" });
  assert.match(out!.hookSpecificOutput.additionalContext, /TDD/);
  assert.ok(hook.events().some((e) => e.e === "practices" && e.n === 1), "the delivery is logged, with no prompt text");
  assert.ok(!hook.rawMetrics().includes("importer"));
});

// @req PRAC-5
test("the prompt hook runs before the prompt is sent (not async), so its rules reach the prompt they are for", () => {
  const hooks = JSON.parse(readFileSync(join(PLUGIN, "hooks", "hooks.json"), "utf8")).hooks;
  const prompt = hooks.UserPromptSubmit.flatMap((g: { hooks: { command: string; async?: boolean; timeout: number }[] }) => g.hooks);
  assert.equal(prompt.length, 1);
  assert.match(prompt[0].command, /run\.js" user_prompt$/);
  assert.equal(prompt[0].async, undefined, "an async hook's context arrives a turn late, if at all");
  assert.ok(prompt[0].timeout <= 5);
});

// @req PRAC-3
test("the reviewer's PRACTICE-VERDICT line is parsed: pass, fail, missing, duplicated and garbled", () => {
  assert.deepEqual(practiceVerdictOf("tdd: pass test/a.test.ts:3\nPRACTICE-VERDICT tdd=pass coverage=fail pyramid=pass"), { tdd: "pass", coverage: "fail", pyramid: "pass" });
  assert.deepEqual(practiceVerdictOf("**PRACTICE-VERDICT solid=fail**"), { solid: "fail" }, "markdown around it");
  assert.deepEqual(practiceVerdictOf("`PRACTICE-VERDICT requirements=pass`"), { requirements: "pass" });
  assert.equal(practiceVerdictOf("All good, no machine line."), null, "missing");
  assert.equal(practiceVerdictOf(null), null);
  assert.deepEqual(practiceVerdictOf("PRACTICE-VERDICT tdd=fail\nfixed it\nPRACTICE-VERDICT tdd=pass"), { tdd: "pass" }, "duplicated: the last counts");
  assert.deepEqual(practiceVerdictOf("PRACTICE-VERDICT tdd=pass\nPRACTICE-VERDICT tdd=maybe"), { tdd: "pass" }, "a garbled last line falls back to the last good one");
  for (const bad of ["PRACTICE-VERDICT {items}", "PRACTICE-VERDICT tdd=pass|fail coverage=pass|fail", "PRACTICE-VERDICT", "PRACTICE-VERDICT tdd=PASSED", "PRACTICE-VERDICT nope=pass", "the PRACTICE-VERDICT tdd=pass line is last"])
    assert.equal(practiceVerdictOf(bad), null, bad);
  assert.deepEqual(practiceVerdictOf("PRACTICE-VERDICT tdd=pass extra=fail"), { tdd: "pass" }, "unknown items are ignored");
});

// @req PRAC-3
test("an agent's verdict is its VERDICT word, else its practice items, so reviewer metrics count practice reviewers too", () => {
  assert.equal(agentVerdict("VERDICT: approve"), "approve");
  assert.equal(agentVerdict("PRACTICE-VERDICT tdd=pass coverage=fail"), "tdd=pass coverage=fail");
  assert.equal(agentVerdict("nothing"), null);
  const db = openStore(":memory:");
  const add = db.prepare("insert into agents (agent_id, agent_type, first_at, last_at, verdict, model) values (?, ?, ?, ?, ?, 'claude-sonnet-4-5')");
  add.run("a1", "wit:practice-tests", NOW - 1000, NOW - 500, "tdd=pass coverage=fail");
  add.run("a2", "wit:practice-tests", NOW - 1000, NOW - 500, "tdd=pass coverage=pass pyramid=pass");
  add.run("a3", "wit:practice-tests", NOW - 1000, NOW - 500, null);
  add.run("a4", "wit:practice-design", NOW - 1000, NOW - 500, "solid=fail");
  const r = reviewers(db, NOW - 86_400_000, NOW).find((x) => x.name === "wit:practice-tests")!;
  assert.deepEqual([r.runs, r.approved, r.changes, r.noVerdict], [3, 1, 1, 1], "a fail on any item asks for changes");
  fresh();
  const cards = practicesReport(db, NOW).cards;
  const of = (id: string) => cards.find((c) => c.id === id)!.reviewer;
  assert.deepEqual(of("tdd"), { pass: 2, verdicts: 2 });
  assert.deepEqual(of("coverage"), { pass: 1, verdicts: 2 });
  assert.deepEqual(of("pyramid"), { pass: 1, verdicts: 1 });
  assert.deepEqual(of("solid"), { pass: 0, verdicts: 1 });
  assert.equal(of("requirements"), null, "its reviewer never ran");
  assert.equal(of("research"), null, "no reviewer");
});


// @req PRAC-30
test("a session's arm is recorded once, even when its own state was lost between prompts", () => {
  fresh();
  stateOf(["tdd", "plan"]);
  const s = sessionIn("with", ["tdd", "plan"]);
  const rules = practiceRules(s);
  rmSync(stateDir(), { recursive: true, force: true }); // the session's state file is gone (cleared, or a new process)
  assert.equal(practiceRules(s), rules, "the same rules");
  const lines = readFileSync(join(practicesDir(), "arms.jsonl"), "utf8").trim().split("\n");
  assert.deepEqual(lines.map((l) => JSON.parse(l).id).sort(), ["plan", "tdd"], "no second record of either");
  // A practice switched on later is still recorded for the same session.
  stateOf(["tdd", "plan", "research"]);
  rmSync(stateDir(), { recursive: true, force: true });
  practiceRules(s);
  assert.deepEqual(readArms().filter((a) => a.s === s).map((a) => a.id).sort(), ["plan", "research", "tdd"]);
  assert.equal(readFileSync(join(practicesDir(), "arms.jsonl"), "utf8").trim().split("\n").length, 3);
});

// @req PRAC-5 HOOK-3
test("while another hook holds the session's state the prompt still gets its rules, and that hook's change is not lost", () => {
  fresh();
  stateOf(["tdd"]);
  const s = sessionIn("with", ["tdd"]);
  withState(h(s), (state) => void (state.denied.f = 9));
  const held = join(stateDir(), `${h(s)}.lock`);
  writeFileSync(held, "");
  utimesSync(held, Date.now() / 1000 + 3600, Date.now() / 1000 + 3600); // held however slow this machine is
  const rules = practiceRules(s);
  assert.match(rules!, /Wit practices/);
  assert.deepEqual(loadState(h(s)), { denied: { f: 9 }, bash_warn: {}, saved: 0 }, "nothing written without the lock");
  rmSync(held);
  assert.equal(practiceRules(s), rules);
  assert.deepEqual(loadState(h(s)), { denied: { f: 9 }, bash_warn: {}, saved: 0, arms: { tdd: "with" } });
  assert.deepEqual(readArms().map((a) => a.id), ["tdd"], "recorded once");
});
