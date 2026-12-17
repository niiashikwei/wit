// Branches in the analyze modules that no other test takes: a non-percentage target label, a branch-scoped
// rule list, an unparseable gate warning, a parent agent type seen only through its child, and more.
import assert from "node:assert/strict";
import { test } from "node:test";
import { health, type HealthInputs } from "../src/analyze/health.ts";
import { coverage, items, tokens } from "../src/analyze/metrics.ts";
import { coach, intentOf } from "../src/analyze/prompts.ts";
import { status } from "../src/analyze/status.ts";
import { shellWords } from "../src/analyze/tasks.ts";
import { openStore } from "../src/core/store.ts";

const NOW = Date.UTC(2026, 10, 12, 12);
const MIN = 60_000;
const DEF = { hooks: [], rules: {}, skills: [], agents: [] };

const blank = (over: Partial<HealthInputs> = {}): HealthInputs => ({
  dora: { frequency: { perWeek: 0, band: null }, leadTime: { p50: null, band: null }, failureRate: { rate: null, band: null }, restore: { p50: null, band: null }, deploys: 0, ci: { passRate: null, runs: 0 } },
  tasks: { totals: { tasks: 0, corrected: 0, cacheHit: null } },
  quality: { rework: { ai: { rate: null } }, process: { toolErrorRate: null }, efficiency: { contextPerReply: null }, changedCoverage: { lines: null } },
  tests: { node: { tests: 0, passed: 0, failed: 0, flaky: 0, coverage: null } },
  pipeline: { runs: 0, stopped: 0, failRate: null },
  ghOn: true,
  ...over,
});

// @req TARGET-3
test("a target in a unit other than percent shows its raw number in the label", () => {
  const db = openStore(":memory:");
  const target = { metric: { id: "tokens.cacheHitRate" }, status: "met" as const, label: "Input served from cache", direction: "lower" as const, unit: "count" as const, target: 42 };
  const x = blank({ tasks: { totals: { tasks: 0, corrected: 0, cacheHit: 0.9 } }, targets: [target] });
  const m = health(db, "7d", NOW, x).stages.flatMap((s) => s.metrics).find((mm) => mm.id === "tokens.cacheHitRate")!;
  assert.equal(m.target, "your target: input served from cache ≤ 42");
});

// @req DATA-2
test("the rule list narrows the hooks' event log to one branch", () => {
  const db = openStore(":memory:");
  const ev = db.prepare("insert into events (ts, hook, type, branch, detail) values (?, ?, 'block', ?, 'x')");
  ev.run(NOW - 3 * MIN, "branch-guard", "feat/a");
  ev.run(NOW - 2 * MIN, "branch-guard", "feat/b");
  ev.run(NOW - 1 * MIN, "secret-read", "feat/b");
  const rules = items(db, "rule", { range: "all", branch: "feat/b" }, NOW) as any[];
  assert.equal(rules.find((r) => r.name === "branch-guard")?.outcomes.block, 1);
  assert.equal(rules.find((r) => r.name === "secret-read")?.outcomes.block, 1);
  const all = items(db, "rule", { range: "all" }, NOW) as any[];
  assert.equal(all.find((r) => r.name === "branch-guard")?.outcomes.block, 2);
});

// @req UI-2
test("coverage skips a warning whose detail names no skill or agent gate", () => {
  const db = openStore(":memory:");
  const ev = db.prepare("insert into events (ts, hook, type, branch, detail) values (?, 'skill-gate', 'warn', null, ?)");
  ev.run(NOW - 2 * MIN, "skill ship but nothing after it");
  ev.run(NOW - 1 * MIN, "skill ship: run it first");
  const c = coverage(db, NOW, { ...DEF, skills: ["ship"] }, "all");
  const ship = c.rows.find((r) => r.kind === "skill" && r.name === "ship")!;
  assert.equal(ship.status, "missed");
  assert.equal(ship.missed, 1);
});

// @req COST-2
test("an agent type seen only as a parent still counts the work of the agent it started", () => {
  const db = openStore(":memory:");
  db.prepare("insert into agents (agent_id, session, agent_type, parent_id) values ('p1', 's1', 'planner', null)").run();
  db.prepare("insert into agents (agent_id, session, agent_type, parent_id) values ('c1', 's1', 'worker', 'p1')").run();
  db.prepare("insert into usage (session, message_id, agent_id, branch, at, tokens_in, tokens_out, work) values ('s1/agent-c1', 'm1', 'c1', 'b', ?, 30, 0, 1)").run(NOW - MIN);
  const t = tokens(db, { range: "all" }, NOW, DEF);
  const planner = t.agents.find((a) => a.type === "planner")!;
  assert.deepEqual(planner.agents, { work: 30, orchestration: 0, replies: 0, cached: 0 });
  assert.deepEqual(planner.own, { work: 0, orchestration: 0, replies: 0, cached: 0 });
  assert.equal(planner.runs, 0);
  assert.deepEqual(t.agents.find((a) => a.type === "worker")!.own, { work: 30, orchestration: 0, replies: 0, cached: 0 });
});

// @req COACH-1
test("an exploring prompt that ends in a question mark without opening like a question is a question", () => {
  assert.equal(intentOf("explain the parser"), "explore");
  assert.equal(intentOf("explain the parser?"), "question");
});

// @req COACH-5
test("a repeated-template gap on a skill with no wording of its own adds nothing", () => {
  const c = coach("some prompt", { fit: { score: 40, hits: ["repeated"] } });
  assert.equal(c.gap, "fit");
  assert.deepEqual(c.rewrite, { before: "some prompt", added: "", note: "Replace the template with what's specific to this task." });
});

// @req DATA-10
test("an answered ask-kind prompt still waits until the person sends another prompt", () => {
  const db = openStore(":memory:");
  db.prepare("insert into runs (id, kind, name, session, branch, cwd, started_at, outcome) values ('r1', 'tool', 'Bash', 's1', 'trunk', '/r', ?, 'ok')").run(NOW - MIN);
  db.prepare("insert into asks (tool_use_id, session, at, kind, text, blocked, answered_at) values ('w1', 's1', ?, 'ask', 'Push?', 0, ?)").run(NOW - 10 * MIN, NOW - 9 * MIN);
  const waiting = status(db, NOW).waiting;
  assert.deepEqual(waiting.map((w) => [w.session, w.kind, w.text]), [["s1", "ask", "Push?"]]);
});

// @req DATA-11
test("a newline between commands is read as a semicolon operator", () => {
  assert.deepEqual(shellWords("npm test\nnpm run build"), [
    { w: "npm", op: false }, { w: "test", op: false }, { w: ";", op: true }, { w: "npm", op: false }, { w: "run", op: false }, { w: "build", op: false },
  ]);
});
