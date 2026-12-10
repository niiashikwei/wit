// The working practices: the list, the switches, the random holdout and the rule hook (PRAC-1, PRAC-2, PRAC-4, PRAC-5, PRAC-6).
import assert from "node:assert/strict";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, test } from "node:test";
import { armOf, HOLDOUT_EVERY, PRACTICES, practiceById, practicesDir, readArms, readState } from "../src/hooks/practices.ts";
import { practiceRows, setPractice } from "../src/surfaces/practices.ts";
import { readHistory } from "../src/hooks/practices.ts";
import { Wit } from "./hooks-helpers.ts";

const ENV = ["WIT_HOME", "CLAUDE_CONFIG_DIR"] as const;
const saved = Object.fromEntries(ENV.map((k) => [k, process.env[k]]));
const tmp = realpathSync(mkdtempSync(join(tmpdir(), "wit-practices-")));
const NOW = Date.UTC(2026, 11, 9, 12);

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

let n = 0;
/** A fresh, empty Wit data home for one test. */
const fresh = () => (process.env.WIT_HOME = join(tmp, `home${++n}`));

const session = (arm: "with" | "without", id: string) => {
  for (let i = 0; i < 500; i++) if (armOf(`s${i}`, id) === arm) return `s${i}`;
  throw new Error("no session found");
};

// @req PRAC-1
test("the practices are a fixed list, each with a rule, an agent or none, and a measure", () => {
  assert.deepEqual(PRACTICES.map((p) => p.id), ["router", "tdd", "coverage", "pyramid", "solid", "requirements", "research", "plan", "mockup", "parallel"]);
  assert.equal(new Set(PRACTICES.map((p) => p.id)).size, PRACTICES.length);
  for (const p of PRACTICES) {
    assert.ok(p.label && p.responsibility && p.measure, p.id);
    if (p.id === "router") assert.equal(p.rule, null, "the router has its own hook");
    else assert.ok(p.rule && p.rule.length <= 200, `${p.id}: one short line`);
    assert.ok(p.agent === null || p.agent === "hook" || p.agent.startsWith("practice-"), p.id);
  }
  assert.equal(practiceById("tdd")?.label, "TDD");
  assert.equal(practiceById("nope"), undefined);
});

// @req PRAC-1
test("every practice is off until it is switched on, and a broken state file means all off", () => {
  fresh();
  assert.deepEqual(readState(), {});
  assert.ok(practiceRows().every((p) => !p.on && p.since === null));
  mkdirSync(practicesDir(), { recursive: true });
  writeFileSync(join(practicesDir(), "state.json"), "not json");
  assert.deepEqual(readState(), {});
  writeFileSync(join(practicesDir(), "state.json"), JSON.stringify({ tdd: { on: true, since: 5 }, plan: { on: false }, solid: "yes", unknown: { on: true }, mockup: { on: true } }));
  assert.deepEqual(readState(), { tdd: { on: true, since: 5 }, mockup: { on: true, since: 0 } });
});

// @req PRAC-2
test("switching a practice writes its state and records the switch; repeating it changes nothing", () => {
  fresh();
  assert.deepEqual(setPractice("tdd", true, NOW), { id: "tdd", on: true, changed: true });
  assert.deepEqual(setPractice("tdd", true, NOW + 1000), { id: "tdd", on: true, changed: false });
  assert.deepEqual(readState(), { tdd: { on: true, since: Math.floor(NOW / 1000) } });
  assert.deepEqual(practiceRows().filter((p) => p.on).map((p) => [p.id, p.since]), [["tdd", Math.floor(NOW / 1000)]]);
  assert.deepEqual(setPractice("tdd", false, NOW + 2000), { id: "tdd", on: false, changed: true });
  assert.deepEqual(setPractice("tdd", false, NOW + 3000), { id: "tdd", on: false, changed: false });
  assert.deepEqual(readState(), {});
  assert.deepEqual(readHistory(), [
    { ts: Math.floor(NOW / 1000), id: "tdd", on: true },
    { ts: Math.floor(NOW / 1000) + 2, id: "tdd", on: false },
  ]);
});

// @req PRAC-2
test("an unknown practice is refused, the router's switch is its own, and the history skips broken lines", () => {
  fresh();
  assert.throws(() => setPractice("nope", true, NOW), /Unknown practice "nope". Known: router, tdd/);
  assert.deepEqual(setPractice("router", true, NOW), { id: "router", on: true, changed: true });
  assert.equal(practiceRows().find((p) => p.id === "router")?.on, true);
  assert.deepEqual(setPractice("router", false, NOW), { id: "router", on: false, changed: true });
  assert.equal(practiceRows().find((p) => p.id === "router")?.on, false);
  assert.deepEqual(readHistory(), [], "no history yet");
  mkdirSync(practicesDir(), { recursive: true });
  writeFileSync(join(practicesDir(), "history.jsonl"), '{"ts":1,"id":"tdd","on":true}\n\n{oops\n{"ts":"x","id":"tdd","on":true}\n');
  assert.deepEqual(readHistory(), [{ ts: 1, id: "tdd", on: true }]);
});

// @req PRAC-4
test("the holdout is stable for a session and practice, and about one session in five runs without", () => {
  assert.equal(HOLDOUT_EVERY, 5);
  assert.equal(armOf("abc", "tdd"), armOf("abc", "tdd"));
  const arms = Array.from({ length: 3000 }, (_, i) => armOf(`session-${i}`, "tdd"));
  const without = arms.filter((a) => a === "without").length / arms.length;
  assert.ok(without > 0.17 && without < 0.23, `without share ${without}`);
  assert.ok(Array.from({ length: 200 }, (_, i) => armOf(`s${i}`, "tdd") !== armOf(`s${i}`, "plan")).some(Boolean), "practices are assigned independently");
});

// @req PRAC-5
test("the prompt hook adds the rules of practices that are on, for sessions in their with arm only", () => {
  const w = new Wit();
  const prompt = (sid: string) => w.hook("user_prompt", { session_id: sid, prompt: "implement the importer" });
  assert.equal(prompt("s-none"), null, "nothing is on");
  mkdirSync(join(w.home, "practices"), { recursive: true });
  writeFileSync(join(w.home, "practices", "state.json"), JSON.stringify({ tdd: { on: true, since: 1 }, plan: { on: true, since: 1 }, router: { on: true, since: 1 } }));
  const sid = session("with", "tdd");
  const out = prompt(sid)!.hookSpecificOutput;
  assert.equal(out.hookEventName, "UserPromptSubmit");
  assert.match(out.additionalContext, /^Wit practices \(switched on\):\n- TDD: write a failing test first/);
  assert.equal(prompt(sid)!.hookSpecificOutput.additionalContext.includes("- Plan first"), armOf(sid, "plan") === "with");
  const held = session("without", "tdd");
  const plan = armOf(held, "plan") === "with";
  const heldOut = prompt(held);
  if (plan) assert.doesNotMatch(heldOut!.hookSpecificOutput.additionalContext, /TDD/);
  else assert.equal(heldOut, null, "holdout in every practice: no rule");
});

// @req PRAC-4
test("the first prompt records each practice's arm once, with the session and no prompt text", () => {
  const w = new Wit();
  mkdirSync(join(w.home, "practices"), { recursive: true });
  writeFileSync(join(w.home, "practices", "state.json"), JSON.stringify({ tdd: { on: true, since: 1 } }));
  const sid = session("without", "tdd");
  w.hook("user_prompt", { session_id: sid, prompt: "secret plans for the importer" });
  w.hook("user_prompt", { session_id: sid, prompt: "and some more" });
  const file = join(w.home, "practices", "arms.jsonl");
  const lines = readFileSync(file, "utf8").trim().split("\n").map((l) => JSON.parse(l));
  assert.equal(lines.length, 1, "once per session and practice");
  assert.deepEqual([lines[0].s, lines[0].id, lines[0].arm], [sid, "tdd", "without"]);
  assert.ok(!readFileSync(file, "utf8").includes("secret"));
  writeFileSync(join(w.home, "practices", "state.json"), JSON.stringify({ tdd: { on: true, since: 1 }, solid: { on: true, since: 2 } }));
  w.hook("user_prompt", { session_id: sid, prompt: "later" });
  assert.deepEqual(readFileSync(file, "utf8").trim().split("\n").map((l) => JSON.parse(l).id), ["tdd", "solid"], "a practice switched on mid-session gets its arm then");
});

// @req PRAC-5
test("the live model hint and the practice rules arrive in one answer", () => {
  const w = new Wit();
  mkdirSync(join(w.home, "practices"), { recursive: true });
  writeFileSync(join(w.home, "practices", "state.json"), JSON.stringify({ research: { on: true, since: 1 } }));
  const sid = session("with", "research");
  const out = w.hook("user_prompt", { session_id: sid, prompt: "what does this function do?" }, { WIT_MODEL_HINT: "on", ANTHROPIC_MODEL: "claude-opus-5-5" })!;
  assert.match(out.systemMessage, /light question on Opus/);
  assert.match(out.hookSpecificOutput.additionalContext, /Research first/);
  const only = w.hook("user_prompt", { session_id: sid, prompt: "what does this function do?" }, { WIT_MODEL_HINT: "on", ANTHROPIC_MODEL: "claude-opus-5-5" })!;
  assert.ok(only.systemMessage);
  const hintOnly = w.hook("user_prompt", { session_id: session("without", "research"), prompt: "what does this function do?" }, { WIT_MODEL_HINT: "on", ANTHROPIC_MODEL: "claude-opus-5-5" })!;
  assert.match(hintOnly.systemMessage, /light question/);
  assert.equal(hintOnly.hookSpecificOutput.additionalContext, undefined);
});

// @req PRAC-6
test("the practice hook reads local files only and keeps the prompt hook inside its budget", () => {
  const src = readFileSync(join(import.meta.dirname, "..", "src", "hooks", "practices.ts"), "utf8");
  assert.doesNotMatch(src, /node:(https?|net|dgram|dns|tls)|fetch\(|child_process/);
  const w = new Wit();
  mkdirSync(join(w.home, "practices"), { recursive: true });
  writeFileSync(join(w.home, "practices", "state.json"), JSON.stringify(Object.fromEntries(PRACTICES.filter((p) => p.rule).map((p) => [p.id, { on: true, since: 1 }]))));
  const times: number[] = [];
  for (let i = 0; i < 12; i++) {
    w.hook("user_prompt", { session_id: `perf${i}`, prompt: "implement it" });
    times.push(w.elapsed);
  }
  assert.ok(existsSync(join(w.home, "practices", "arms.jsonl")));
  assert.ok(Math.min(...times) < 1000, "answers promptly even with every practice on");
});

// @req PRAC-4
test("the recorded arms are read back, skipping anything that is not one", () => {
  fresh();
  assert.deepEqual(readArms(), []);
  mkdirSync(practicesDir(), { recursive: true });
  writeFileSync(join(practicesDir(), "arms.jsonl"), '{"ts":1,"s":"a","id":"tdd","arm":"with"}\n{oops\n{"s":"b","id":"tdd","arm":"maybe"}\n\n');
  assert.deepEqual(readArms(), [{ ts: 1, s: "a", id: "tdd", arm: "with" }]);
});
