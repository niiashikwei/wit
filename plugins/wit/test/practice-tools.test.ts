// Practices › By practice and Tools (2.16 §1, PRAC-10, PRAC-39): which tools carry which practice, what
// each practice's own tools cost in waiting at your rate netted against what it saved, the tools that
// need a look and why, and coverage()'s missed gate events.
import assert from "node:assert/strict";
import { test } from "node:test";
import { carriersOf, plainTime, practiceTools, type ToolsInput } from "../src/analyze/practiceTools.ts";
import { coverage } from "../src/analyze/metrics.ts";
import { openStore } from "../src/core/store.ts";
import { PRACTICES } from "../src/hooks/practices.ts";

const NOW = Date.UTC(2026, 11, 22, 22, 14);
const H = 3_600_000;
const on = new Set(["router", "tdd", "coverage", "solid", "requirements", "research"]);
const practices = PRACTICES.map((p) => ({ id: p.id, label: p.label, on: on.has(p.id), agent: p.agent, rule: p.rule, subagentRule: p.subagentRule, names: p.names }));
const def = (kind: "hook" | "skill" | "agent", name: string, group: "wit" | "project" | "home", event: string | null = null) => ({ id: `${kind}:${group}:${name}`, kind, name, group, event, matcher: null, on: true, readOnly: group === "home" });

/** The boards' acme-api, in small: Wit's carriers, this project's coverage gate and session-start hook, an API skill, a notify hook at home, Explore built in. */
function input(over: Partial<ToolsInput> = {}): ToolsInput {
  return {
    practices,
    defs: [
      def("hook", "user_prompt", "wit", "UserPromptSubmit"),
      def("hook", "subagent_start", "wit", "SubagentStart"),
      def("agent", "wit:practice-tests", "wit"),
      def("agent", "wit:practice-design", "wit"),
      def("agent", "wit:practice-requirements", "wit"),
      def("agent", "wit:scout", "wit"),
      def("hook", "coverage-gate", "project", "PreToolUse"),
      def("hook", "session-start", "project", "SessionStart"),
      def("skill", "api-conventions", "project"),
      def("skill", "changelog-writer", "project"),
      def("hook", "notify", "home", "Stop"),
    ],
    hooks: [
      { name: "user_prompt", runs: 1284, p95: 22, event: "UserPromptSubmit", outcomes: { ok: 1284 }, workedAround: 0 },
      { name: "coverage-gate", runs: 262, p95: 41_000, event: "PreToolUse", outcomes: { ok: 253, block: 9 }, workedAround: 2 },
      { name: "session-start", runs: 88, p95: 6200, event: "SessionStart", outcomes: { ok: 88 }, workedAround: 0 },
      { name: "notify", runs: 301, p95: 120, event: "Stop", outcomes: { ok: 301 }, workedAround: 0 },
    ],
    skills: [{ name: "api-conventions", runs: 47, hintedNotLoaded: 5 }],
    agents: [
      { name: "practice-tests", runs: 38, p95: 132_000 },
      { name: "practice-requirements", runs: 29, p95: 90_000 },
      { name: "Explore", runs: 51, p95: 66_000 },
    ],
    coverage: [
      { kind: "agent", name: "practice-requirements", status: "missed", missed: 3, misses: [{ session: "s3", ts: NOW - H }, { session: "s2", ts: NOW - 2 * H }, { session: "s1", ts: NOW - 3 * H }] },
      { kind: "skill", name: "api-conventions", status: "active", missed: 0, misses: [], hinted: 14 },
      { kind: "skill", name: "changelog-writer", status: "idle", missed: 0, misses: [], hinted: 2 },
      { kind: "hook", name: "coverage-gate", status: "active", missed: 0, misses: [] },
    ],
    fit: [{ type: "Explore", fits: false, under: 0, model: "opus", runs: 51 }, { type: "practice-tests", fits: true, under: 0, model: "sonnet", runs: 38 }],
    byHook: { "coverage-gate": 2.6 * H, "user_prompt": 0.01 * H },
    cards: [
      { id: "tdd", gain: { usd: [9, 10.6], minutes: [54, 80] } },
      { id: "coverage", gain: { usd: [3, 3.2], minutes: [14, 28] } },
      { id: "requirements", gain: null },
      { id: "research", gain: null },
    ],
    gainMinutes: 88,
    usdPerHour: 100,
    rules: [],
    mcp: [],
    ...over,
  };
}

// @req PRAC-10
test("a tool carries the practices Wit gives it or whose name it matches: the prompt hook every rule, practice-tests the three testing practices, coverage-gate coverage by name", () => {
  assert.deepEqual(carriersOf(def("hook", "user_prompt", "wit"), practices), { practices: practices.filter((p) => p.rule).map((p) => p.id), matched: "wit" });
  assert.deepEqual(carriersOf(def("hook", "subagent_start", "wit"), practices).practices, practices.filter((p) => p.subagentRule).map((p) => p.id));
  assert.deepEqual(carriersOf(def("agent", "wit:practice-tests", "wit"), practices), { practices: ["tdd", "coverage", "pyramid"], matched: "wit" });
  assert.deepEqual(carriersOf(def("agent", "wit:practice-requirements", "wit"), practices), { practices: ["requirements"], matched: "wit" });
  assert.deepEqual(carriersOf(def("hook", "coverage-gate", "project"), practices), { practices: ["coverage"], matched: "name" });
  assert.deepEqual(carriersOf(def("hook", "route-prompt.py", "home"), practices), { practices: ["router"], matched: "name" });
  assert.deepEqual(carriersOf(def("skill", "api-conventions", "project"), practices), { practices: [], matched: null }, "no practice");
});

// @req PRAC-10
test("a carrier shared by several practices is named once, apart; each card lists only the tools that carry it alone, with their runs, p95, blocks and overrides", () => {
  const r = practiceTools(input());
  assert.deepEqual(r.shared.map((t) => [t.name, t.practices.length]), [["user_prompt", 9], ["subagent_start", 7], ["wit:practice-tests", 3]]);
  assert.deepEqual(r.own.coverage!.map((t) => [t.name, t.runs, t.p95, t.blocks, t.overrides, t.matched]), [["coverage-gate", 262, 41_000, 9, 2, "name"]]);
  assert.deepEqual(r.own.requirements!.map((t) => t.name), ["wit:practice-requirements"]);
  assert.deepEqual(r.own.tdd, [], "practice-tests is shared, so TDD has none of its own");
});

// @req PRAC-10 FLOW-9
test("what a practice's own tools cost: its hooks' waits (each call's wait given to its longest hook) at your rate, netted against the task time it saved; the tokens apart", () => {
  const r = practiceTools(input());
  const c = r.cost.coverage!;
  assert.equal(c.waitMs, 2.6 * H);
  assert.equal(c.waitUsd, 260);
  assert.equal(c.timeUsd, 35, "the midpoint of 14–28 min × $100/h");
  assert.equal(c.tokensUsd, 3.1);
  assert.equal(c.netUsd, -225);
  assert.deepEqual(r.cost.tdd, { waitMs: 0, waitUsd: 0, timeUsd: 111.67, tokensUsd: 9.8, netUsd: 111.67, minutes: [54, 80], why: "no-hooks" });
  assert.equal(r.cost.research!.why, "no-hooks");
  const withReminder = practiceTools(input({ defs: [...input().defs, def("hook", "plan-reminder", "project", "SessionStart")], byHook: {} }));
  assert.deepEqual([withReminder.cost.plan!.why, withReminder.cost.plan!.waitMs], ["no-wait", 0], "SessionStart hooks aren't waits");
  assert.equal(r.cost.requirements!.netUsd, null, "no saving in dollars to net it against");
  // The page's net: task time saved (each task once) at your rate, less the waits of the on practices' tools, the shared carriers' included.
  assert.deepEqual(r.net, { gainedUsd: 146.67, spentUsd: 261, netUsd: -114.33, spentOn: [{ name: "coverage-gate", waitMs: 2.6 * H, usd: 260, practices: ["coverage"] }, { name: "user_prompt", waitMs: 0.01 * H, usd: 1, practices: practices.filter((p) => p.rule).map((p) => p.id) }] });
  assert.equal(practiceTools(input({ usdPerHour: 150 })).cost.coverage!.waitUsd, 390, "your rate, not the default");
});

// @req PRAC-10 PRAC-39
test("a warned tool says why and what next: a hook over its event's budget, an agent that missed tasks (with the sessions), an agent on a model too strong for its work", () => {
  const r = practiceTools(input());
  const by = Object.fromEntries(r.tools.map((t) => [t.name, t]));
  assert.deepEqual(by["coverage-gate"]!.warn, { code: "slow", reason: "p95 41 s, over its 1 s budget", item: "slow-hook-coverage-gate" });
  assert.deepEqual(by["wit:practice-requirements"]!.warn, { code: "missed", reason: "missed 3 tasks", item: "missed-agent-practice-requirements" });
  assert.deepEqual(by["wit:practice-requirements"]!.misses.map((m) => m.session), ["s3", "s2", "s1"]);
  assert.deepEqual(by.Explore!.warn, { code: "overpowered", reason: "overpowered (opus)", item: "model-agent-Explore" });
  assert.equal(by["session-start"]!.warn, null, "6.2 s at session start is within its 15 s budget");
  // Needs a look, practice by practice: a warned tool of its own, or a net loss.
  assert.deepEqual(r.needs.map((n) => [n.id, n.reasons]), [
    ["coverage", ["its tools cost more than it saves: net ≈−$225 (coverage-gate waits ≈2.6 h)", "coverage-gate: p95 41 s, over its 1 s budget"]],
    ["requirements", ["wit:practice-requirements: missed 3 tasks"]],
  ]);
});

// @req PRAC-10
test("below each warning's floor there is a reason and no improvement link: a slow hook under 5 runs, one missed task, an overpowered agent under 3 runs or with no model named", () => {
  const r = practiceTools(input({
    hooks: [{ name: "coverage-gate", runs: 4, p95: 41_000, event: "PreToolUse", outcomes: { ok: 4 }, workedAround: 0 }],
    coverage: [{ kind: "agent", name: "practice-requirements", status: "missed", missed: 1, misses: [{ session: "s3", ts: NOW - H }] }],
    fit: [{ type: "Explore", fits: false, under: 0, model: null, runs: 2 }],
  }));
  const by = Object.fromEntries(r.tools.map((t) => [t.name, t]));
  assert.deepEqual(by["coverage-gate"]!.warn, { code: "slow", reason: "p95 41 s, over its 1 s budget", item: null });
  assert.deepEqual(by["wit:practice-requirements"]!.warn, { code: "missed", reason: "missed 1 task", item: null });
  assert.deepEqual(by.Explore!.warn, { code: "overpowered", reason: "overpowered", item: null });
});

// @req PRAC-39 PRAC-23
test("every tool in three scopes: Wit's, this project's and the home folder's (read-only), what ran without a definition there as built-in; counts by kind and status", () => {
  const r = practiceTools(input());
  const scope = (g: string) => r.tools.filter((t) => t.group === g).map((t) => t.name);
  assert.deepEqual(scope("wit"), ["user_prompt", "subagent_start", "wit:practice-tests", "wit:practice-design", "wit:practice-requirements", "wit:scout"]);
  assert.deepEqual(scope("project"), ["coverage-gate", "session-start", "api-conventions", "changelog-writer"]);
  assert.deepEqual(scope("home"), ["notify", "Explore"]);
  assert.deepEqual(r.tools.filter((t) => t.readOnly).map((t) => t.name), ["notify", "Explore"]);
  assert.equal(r.tools.find((t) => t.name === "Explore")!.builtIn, true);
  assert.deepEqual(r.counts.kind, { hook: 5, skill: 2, agent: 5 });
  assert.deepEqual(r.counts.status, { active: 7, missed: 1, idle: 4 });
  assert.deepEqual(r.tools.find((t) => t.name === "api-conventions")!.hints, { given: 14, followed: 9 });
  assert.equal(r.tools.find((t) => t.name === "changelog-writer")!.status, "idle");
});

// @req PRAC-39
test("coverage() names each missed tool's last 10 gate events, newest first, each with the session it fell in", () => {
  const db = openStore(":memory:");
  const run = db.prepare("insert into runs (id, kind, name, session, started_at, outcome) values (?, 'tool', 'Edit', ?, ?, 'ok')");
  const ev = db.prepare("insert into events (ts, hook, type, detail) values (?, 'agent-gate', ?, ?)");
  for (let i = 0; i < 12; i++) {
    run.run(`r${i}`, `s${i}`, NOW - (20 - i) * H);
    ev.run(NOW - (20 - i) * H + 60_000, i % 2 ? "warn" : "block", "agent practice-requirements: should have run");
  }
  const row = coverage(db, NOW, { hooks: [], rules: {}, skills: [], agents: ["practice-requirements"] }, "30d").rows.find((r) => r.name === "practice-requirements")!;
  assert.equal(row.status, "missed");
  assert.equal(row.missed, 12);
  assert.deepEqual(row.misses.map((m) => m.session), ["s11", "s10", "s9", "s8", "s7", "s6", "s5", "s4", "s3", "s2"]);
  assert.equal(row.misses[0]!.ts, NOW - 9 * H + 60_000);
  const idle = coverage(db, NOW, { hooks: ["x.sh"], rules: {}, skills: [], agents: [] }, "30d").rows.find((r) => r.name === "x.sh")!;
  assert.deepEqual(idle.misses, []);
});

// @req PRAC-39
test("a tool switched off reads off, a skill that ran undefined here is shown as built in, and a practice's longest-waiting hook is the one named", () => {
  const base = input();
  const r = practiceTools({
    ...base,
    defs: [...base.defs.map((d) => (d.name === "changelog-writer" ? { ...d, on: false } : d)), def("hook", "coverage-report", "project", "Stop")],
    skills: [...base.skills, { name: "docs:write", runs: 3, hintedNotLoaded: 0 }, { name: "never-ran", runs: 0, hintedNotLoaded: 1 }],
    byHook: { ...base.byHook, "coverage-report": 4 * 60_000 },
  });
  const by = Object.fromEntries(r.tools.map((t) => [t.name, t]));
  assert.equal(by["changelog-writer"]!.status, "off");
  assert.deepEqual([by["docs:write"]!.group, by["docs:write"]!.builtIn, by["docs:write"]!.readOnly], ["home", true, true]);
  assert.equal(by["never-ran"], undefined, "a skill only hinted at, never run, isn't listed");
  assert.deepEqual(r.own.coverage!.map((t) => t.name), ["coverage-gate", "coverage-report"]);
  assert.match(r.needs[0]!.reasons[0]!, /coverage-gate waits ≈2\.6 h/);
  assert.deepEqual([plainTime(4 * 60_000), plainTime(41_000), plainTime(6200), plainTime(2.6 * H)], ["4 min", "41 s", "6.2 s", "2.6 h"]);
});

// @req PRAC-39
test("rules that blocked or warned and MCP and built-in tools come out as their own lists, not in the kind counts; a switch's lock rides on its row", () => {
  const r = practiceTools(input({
    defs: [...input().defs.slice(0, -1), { ...def("hook", "notify", "home", "Stop"), locked: "set by policy" }],
    rules: [
      { name: "Lines covered below 100%", runs: 11, outcomes: { block: 9, ok: 2 }, workedAround: 2, lastAt: NOW - H },
      { name: "Write a failing test first", runs: 23, outcomes: { warn: 23 }, workedAround: 0, lastAt: NOW - 2 * H },
      { name: "timed out", runs: 2, outcomes: { cancelled: 2 }, workedAround: 0, lastAt: NOW },
    ],
    mcp: [{ name: "Read", runs: 4812, p95: 40, lastAt: NOW }, { name: "mcp__github__*", runs: 19, p95: null, lastAt: NOW - H }],
  }));
  assert.deepEqual(r.rules, [
    { name: "Lines covered below 100%", blocks: 9, warns: 0, around: 2, lastAt: NOW - H },
    { name: "Write a failing test first", blocks: 0, warns: 23, around: 0, lastAt: NOW - 2 * H },
  ], "only what blocked or warned");
  assert.deepEqual(r.mcp, [
    { name: "Read", label: "Read", kind: "built-in", runs: 4812, p95: 40, status: "active", lastAt: NOW },
    { name: "mcp__github__*", label: "github", kind: "MCP", runs: 19, p95: null, status: "active", lastAt: NOW - H },
  ]);
  assert.deepEqual(Object.keys(r.counts.kind).sort(), ["agent", "hook", "skill"], "only the scope tables' kinds: Tools counts rules and MCP tools from their own rows");
  assert.equal(r.tools.find((t) => t.name === "notify")!.locked, "set by policy");
  assert.equal(r.tools.find((t) => t.name === "coverage-gate")!.locked, null);
  const none = practiceTools(input());
  assert.deepEqual([none.rules, none.mcp, none.counts.kind.rule, none.counts.kind.tool], [[], [], undefined, undefined]);
});
