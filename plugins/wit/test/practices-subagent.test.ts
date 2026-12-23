// Practices reach subagents: the SubagentStart hook, each practice's wording for a subagent, and the
// holdout drawn per subagent run (PRAC-4, PRAC-5, PRAC-32, PRAC-33).
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, test } from "node:test";
import { armOf, HOLDOUT_EVERY, PRACTICES, practiceById, practiceRules, practicesDir, readArms, subagentRules } from "../src/hooks/practices.ts";
import { stateDir } from "../src/hooks/store.ts";
import { PLUGIN, Wit } from "./hooks-helpers.ts";

const ENV = ["WIT_HOME", "CLAUDE_CONFIG_DIR", "WIT_METRICS"] as const;
const saved = Object.fromEntries(ENV.map((k) => [k, process.env[k]]));
const tmp = realpathSync(mkdtempSync(join(tmpdir(), "wit-practice-sub-")));
let n = 0;
const fresh = () => (process.env.WIT_HOME = join(tmp, `home${++n}`));
const stateOf = (ids: string[], dir = practicesDir()) => {
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, "state.json"), JSON.stringify(Object.fromEntries(ids.map((id) => [id, { on: true, since: 1 }]))));
};
/** An id in the given arm for every one of `ids`. */
const idIn = (arm: "with" | "without", ids: string[], prefix = "s") => {
  for (let i = 0; i < 100_000; i++) if (ids.every((id) => armOf(`${prefix}${i}`, id) === arm)) return `${prefix}${i}`;
  throw new Error("none");
};
const rule = (id: string) => practiceById(id)!.subagentRule!;
const PER_RUN = ["tdd", "coverage", "pyramid", "requirements", "research"];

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

// @req PRAC-32
test("each practice's wording for a subagent: plan asks for decisions in the report, mockup and parallel send nothing, the rest their rule", () => {
  const by = Object.fromEntries(PRACTICES.map((p) => [p.id, p.subagentRule]));
  assert.equal(by.plan, "The main thread has approved the plan; record any decision you make and its reason in your report; do not stop to ask for approval.");
  assert.deepEqual([by.router, by.mockup, by.parallel], [null, null, null], "the router has its own hook; mockup and parallel describe how the main thread works with you");
  for (const id of ["tdd", "coverage", "pyramid", "solid", "requirements", "research"]) assert.equal(by[id], practiceById(id)!.rule, id);
  assert.deepEqual(PRACTICES.filter((p) => p.perRun).map((p) => p.id), PER_RUN, "a subagent run is a unit for the practices measured on its own work");
});

// @req PRAC-32
test("the SubagentStart hook answers with the rules of the practices on for the run's arm, as context, and logs the delivery", () => {
  const hook = new Wit();
  const ev = (agent_id: string, session_id = "sess-1") => ({ session_id, agent_id, agent_type: "general-purpose", hook_event_name: "SubagentStart", transcript_path: "/t.jsonl", cwd: hook.work });
  assert.equal(hook.hook("subagent_start", ev("a-off")), null, "nothing on: no answer");
  stateOf(["tdd", "mockup", "parallel"], join(hook.home, "practices"));
  const w = idIn("with", ["tdd"], "agent-");
  const out = hook.hook("subagent_start", ev(w))!;
  assert.deepEqual(out, { hookSpecificOutput: { hookEventName: "SubagentStart", additionalContext: `Wit practices (switched on):\n- ${rule("tdd")}` } }, "no message to the person, only context");
  assert.equal(hook.hook("subagent_start", ev(idIn("without", ["tdd"], "agent-"))), null, "held out: no rule");
  assert.ok(hook.events().some((e) => e.e === "practices" && e.n === 1 && e.sub === 1), "the delivery is logged: session hash and count");
  assert.ok(!hook.rawMetrics().includes("sess-1") && !hook.rawMetrics().includes(w), "no raw session or agent id in the metrics");
  const hooks = JSON.parse(readFileSync(join(PLUGIN, "hooks", "hooks.json"), "utf8")).hooks;
  const entries = hooks.SubagentStart as { matcher?: string; hooks: { command: string; async?: boolean; timeout: number }[] }[];
  assert.equal(entries.length, 1);
  assert.equal(entries[0]!.matcher, undefined, "every agent type");
  assert.match(entries[0]!.hooks[0]!.command, /run\.js" subagent_start$/);
  assert.equal(entries[0]!.hooks[0]!.async, undefined, "synchronous, so the context reaches the subagent's first prompt");
  assert.ok(entries[0]!.hooks[0]!.timeout <= 5);
});

// @req PRAC-33 PRAC-4
test("the holdout per subagent run: about one run in five over 10,000, drawn per agent and practice, recorded once per run", () => {
  const N = 10_000;
  const p = 1 / HOLDOUT_EVERY;
  const bound = 4.5 * Math.sqrt((p * (1 - p)) / N);
  const agents = Array.from({ length: N }, (_, i) => `a${(i * 2654435761) % 4294967296}-${i}`);
  for (const id of PER_RUN) {
    const share = agents.filter((a) => armOf(a, id) === "without").length / N;
    assert.ok(Math.abs(share - p) < bound, `${id}: without share ${share}`);
  }
  fresh();
  stateOf([...PER_RUN, "plan", "mockup"]);
  const a = idIn("with", ["tdd", "coverage"], "agent-");
  const rules = subagentRules("sess-x", a)!;
  assert.ok(rules.includes(rule("tdd")) && !rules.includes("Mockups"), "mockup has no subagent wording");
  const lines = readFileSync(join(practicesDir(), "arms.jsonl"), "utf8").trim().split("\n").map((l) => JSON.parse(l));
  assert.deepEqual(lines.map((l) => [l.s, l.a, l.id, l.arm]), PER_RUN.map((id) => ["sess-x", a, id, armOf(a, id)]), "{ts, s, a, id, arm} for each practice measured per run; plan follows the session");
  assert.ok(lines.every((l) => Number.isInteger(l.ts) && Object.keys(l).join() === "ts,s,a,id,arm"), "no prompt text");
  assert.deepEqual(readArms().filter((r) => r.a === a).map((r) => r.id), PER_RUN, "read back with the agent");
});

// @req PRAC-33
test("a run started again (resumed) records its arms once: a second start appends only what is not yet recorded", () => {
  fresh();
  stateOf(["tdd"]);
  const s = idIn("with", ["tdd", "coverage"]);
  const a = idIn("with", ["tdd", "coverage"], "agent-");
  const lines = () => readFileSync(join(practicesDir(), "arms.jsonl"), "utf8").trim().split("\n").map((l) => JSON.parse(l).id);
  assert.match(subagentRules(s, a)!, /TDD/);
  assert.match(subagentRules(s, a)!, /TDD/, "the second start still gets its rules");
  assert.deepEqual(lines(), ["tdd"], "not written again");
  stateOf(["tdd", "coverage"]);
  assert.match(subagentRules(s, a)!, /Coverage/);
  assert.deepEqual(lines(), ["tdd", "coverage"], "a practice switched on since: only its arm is added");
});

// @req PRAC-33 PRAC-30
test("a run's records never stand for its session's arm, and the session's arm is still recorded by the prompt", () => {
  fresh();
  stateOf(["tdd"]);
  const s = idIn("with", ["tdd"]);
  const a = idIn("without", ["tdd"], "agent-");
  assert.equal(subagentRules(s, a), null, "the run's own arm decides its rule");
  assert.match(practiceRules(s)!, /TDD/, "the session is not held out: its prompt gets the rule");
  assert.deepEqual(readArms().filter((r) => r.s === s).map((r) => [r.a ?? null, r.arm]), [[a, "without"], [null, "with"]]);
  rmSync(stateDir(), { recursive: true, force: true });
  practiceRules(s);
  assert.equal(readFileSync(join(practicesDir(), "arms.jsonl"), "utf8").trim().split("\n").length, 2, "the session's arm is read back, not written again, and not taken from the run's");
  // The same run started again (resumed): read back once, the first record winning.
  writeFileSync(join(practicesDir(), "arms.jsonl"), [`{"ts":1,"s":"x","a":"r","id":"tdd","arm":"with"}`, `{"ts":2,"s":"x","a":"r","id":"tdd","arm":"without"}`, `{"ts":2,"s":"x","id":"tdd","arm":"without"}`].join("\n") + "\n");
  assert.deepEqual(readArms().map((r) => [r.a ?? null, r.arm]), [["r", "with"], [null, "without"]]);
});

// @req PRAC-33
test("a session's recorded arm never stands for its runs': each run after the prompt records its own arm, and every run reads back", () => {
  fresh();
  stateOf(["tdd"]);
  const s = idIn("with", ["tdd"]);
  const [a1, a2] = [idIn("with", ["tdd"], "agent-a"), idIn("without", ["tdd"], "agent-b")];
  assert.match(practiceRules(s)!, /TDD/, "the prompt records the session's arm first");
  assert.match(subagentRules(s, a1)!, /TDD/);
  assert.equal(subagentRules(s, a2), null);
  assert.deepEqual(readArms().filter((r) => r.s === s).map((r) => [r.a ?? null, r.id, r.arm]), [[null, "tdd", "with"], [a1, "tdd", "with"], [a2, "tdd", "without"]], "one record for the session and one for each run, none taken for another");
});

// @req PRAC-33 PRAC-4
test("a session held out of a practice holds out its subagent runs too: no rule and no run arm, so its without arm has no work done with the rule", () => {
  fresh();
  stateOf(["tdd", "coverage"]);
  const s = [...Array(100_000).keys()].map((i) => `s${i}`).find((x) => armOf(x, "tdd") === "without" && armOf(x, "coverage") === "with")!;
  const a = idIn("with", ["tdd", "coverage"], "agent-");
  assert.equal(subagentRules(s, a), `Wit practices (switched on):\n- ${rule("coverage")}`, "TDD held out with its session; coverage drawn for the run");
  assert.deepEqual(readArms().map((r) => [r.a, r.id, r.arm]), [[a, "coverage", "with"]], "no run arm for the practice its session holds out");
  writeFileSync(join(practicesDir(), "arms.jsonl"), JSON.stringify({ ts: 1, s, id: "tdd", arm: "with" }) + "\n");
  assert.match(subagentRules(s, idIn("with", ["tdd", "coverage"], "agent-x"))!, /TDD/, "the session's arm as recorded decides, not the hash");
});

// @req PRAC-33
test("plan and SOLID follow the session's arm in its subagents: from its state, else its record, else the hash", () => {
  fresh();
  stateOf(["plan", "solid"]);
  const s = idIn("with", ["plan", "solid"]);
  assert.equal(subagentRules(s, "agent-1"), `Wit practices (switched on):\n- ${rule("solid")}\n- ${rule("plan")}`, "not yet recorded: the hash (in the list's order)");
  assert.equal(readArms().length, 0, "the subagent records no session arm (the prompt hook does)");
  const held = idIn("without", ["plan", "solid"]);
  practiceRules(held);
  assert.equal(subagentRules(held, "agent-2"), null, "from the session's state");
  rmSync(stateDir(), { recursive: true, force: true });
  writeFileSync(join(practicesDir(), "arms.jsonl"), JSON.stringify({ ts: 1, s, id: "plan", arm: "without" }) + "\n");
  assert.equal(subagentRules(s, "agent-3"), `Wit practices (switched on):\n- ${rule("solid")}`, "from its record in arms.jsonl");
});

// @req PRAC-33 PRAC-5
test("a run with no agent id takes its session's arms and records nothing; a failed write or metrics off never cost the run its rules", () => {
  fresh();
  stateOf(["tdd"]);
  const s = idIn("with", ["tdd"]);
  assert.match(subagentRules(s, "")!, /TDD/);
  assert.equal(readArms().length, 0, "no agent id: nothing recorded for a run");
  rmSync(join(practicesDir(), "arms.jsonl"), { force: true });
  mkdirSync(join(practicesDir(), "arms.jsonl"));
  const a = idIn("with", ["tdd"], "agent-");
  assert.match(subagentRules(s, a)!, /TDD/, "the append fails: the rule still goes");
  fresh();
  stateOf(["tdd"]);
  process.env.WIT_METRICS = "off";
  try {
    assert.match(subagentRules(s, a)!, /TDD/);
    assert.equal(readArms().length, 0, "metrics off: the arm decides the rule but no record is kept");
  } finally {
    delete process.env.WIT_METRICS;
  }
});
