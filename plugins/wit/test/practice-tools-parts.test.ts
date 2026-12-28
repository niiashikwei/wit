// Practices' tools, part by part (2.16 slice 4's design review): each rule has one owner. The improvement
// ids and their floors are improvements.ts' and modelFit.ts', the names that tie a tool to a practice are
// each practice's own (PRACTICES), practiceTools composes four parts (toolRows, practiceCosts, pageNet,
// practiceNeeds), and the items it reads are typed per kind (hookItems, skillItems, agentItems).
import assert from "node:assert/strict";
import { test } from "node:test";
import { carriersOf, pageNet, practiceCosts, practiceNeeds, practiceTools, toolRows, type ToolsInput } from "../src/analyze/practiceTools.ts";
import { missedImprovementId, slowHookImprovementId } from "../src/improve/improvements.ts";
import { agentPatternId, overpowered } from "../src/analyze/modelFit.ts";
import { agentItems, hookItems, items, skillItems } from "../src/analyze/metrics.ts";
import { openStore } from "../src/core/store.ts";
import { PRACTICES } from "../src/hooks/practices.ts";

const NOW = Date.UTC(2026, 11, 22, 22, 14);
const H = 3_600_000;
const practices = PRACTICES.map((p) => ({ id: p.id, label: p.label, on: true, agent: p.agent, rule: p.rule, subagentRule: p.subagentRule, names: p.names }));
const def = (kind: "hook" | "skill" | "agent", name: string, group: "wit" | "project" | "home", event: string | null = null) => ({ id: `${kind}:${group}:${name}`, kind, name, group, event, matcher: null, on: true, readOnly: group === "home" });
const input = (over: Partial<ToolsInput> = {}): ToolsInput => ({
  practices,
  defs: [def("hook", "coverage-gate", "project", "PreToolUse"), def("agent", "wit:practice-requirements", "wit"), def("agent", "big", "project")],
  hooks: [{ name: "coverage-gate", runs: 262, p95: 41_000, event: "PreToolUse", outcomes: { ok: 262 }, workedAround: 0 }],
  skills: [],
  agents: [{ name: "practice-requirements", runs: 9, p95: 1000 }, { name: "big", runs: 4, p95: 2000 }],
  coverage: [{ kind: "agent", name: "practice-requirements", status: "missed", missed: 3, misses: [] }],
  fit: [{ type: "big", fits: false, under: 0, model: "opus", runs: 4 }],
  byHook: { "coverage-gate": 2.6 * H },
  cards: [{ id: "coverage", gain: { usd: [3, 3.2], minutes: [14, 28] } }],
  gainMinutes: 21,
  usdPerHour: 100,
  rules: [],
  mcp: [],
  ...over,
});

// @req PRAC-10
test("the improvement a warned tool links to is the one its owner makes: slow-hook at 5 runs over budget, missed at 2 misses, model-agent at 3 overpowered runs", () => {
  assert.equal(slowHookImprovementId({ name: "g", runs: 5, p95: 2000 }, 1000), "slow-hook-g");
  assert.deepEqual([slowHookImprovementId({ name: "g", runs: 4, p95: 2000 }, 1000), slowHookImprovementId({ name: "g", runs: 9, p95: 900 }, 1000), slowHookImprovementId({ name: "g", runs: 9, p95: null }, 1000), slowHookImprovementId({ name: "g", runs: 9, p95: 2000 }, undefined)], [null, null, null, null]);
  assert.equal(missedImprovementId({ kind: "skill", name: "s", missed: 2, status: "missed" }), "missed-skill-s");
  assert.deepEqual([missedImprovementId({ kind: "skill", name: "s", missed: 1, status: "missed" }), missedImprovementId({ kind: "skill", name: "s", missed: 4, status: "active" }), missedImprovementId({ kind: "agent", name: "a", missed: 2 })], [null, null, "missed-agent-a"]);
  assert.deepEqual([overpowered({ fits: false, under: 0 }), overpowered({ fits: false, under: 2 }), overpowered({ fits: true, under: 0 })], [true, false, false]);
  assert.deepEqual([agentPatternId({ type: "a", runs: 3, fits: false, under: 1 }), agentPatternId({ type: "a", runs: 2, fits: false, under: 0 }), agentPatternId({ type: "a", runs: 9, fits: true, under: 0 })], ["model-agent-a", null, null]);
  const by = Object.fromEntries(practiceTools(input()).tools.map((t) => [t.name, t.warn?.item ?? null]));
  assert.deepEqual(by, { "coverage-gate": "slow-hook-coverage-gate", "wit:practice-requirements": "missed-agent-practice-requirements", big: "model-agent-big" });
});

// @req PRAC-10 PRAC-39
test("the names that tie a tool to a practice are the practice's own: a practice given a pattern carries the tools it matches, with no list to edit elsewhere", () => {
  assert.ok(PRACTICES.every((p) => p.names === null || p.names instanceof RegExp), "each practice says its names, or none");
  const widget = [...practices, { id: "widgets", label: "Widgets", on: true, agent: null, rule: null, subagentRule: null, names: /widget/i }];
  assert.deepEqual(carriersOf(def("hook", "widget-gate", "project"), widget), { practices: ["widgets"], matched: "name" });
  assert.deepEqual(carriersOf(def("hook", "coverage-gate", "project"), practices.map((p) => ({ ...p, names: null }))), { practices: [], matched: null }, "no pattern, no match");
});

// @req PRAC-10 FLOW-9
test("practiceTools is its four parts composed: the rows, each practice's cost, the page's net and the practices that need a look", () => {
  const x = input();
  const rows = toolRows(x);
  assert.deepEqual(rows.tools.map((t) => t.name), ["coverage-gate", "wit:practice-requirements", "big"]);
  assert.deepEqual(rows.own.coverage!.map((t) => t.name), ["coverage-gate"]);
  const cost = practiceCosts(x, rows.own);
  assert.deepEqual([cost.coverage!.waitUsd, cost.coverage!.timeUsd, cost.coverage!.netUsd], [260, 35, -225]);
  const net = pageNet(x, rows.tools);
  assert.deepEqual([net.gainedUsd, net.spentUsd, net.netUsd, net.spentOn[0]!.practices], [35, 260, -225, ["coverage"]]);
  const needs = practiceNeeds(x, rows.own, cost);
  assert.deepEqual(needs.map((n) => n.id), ["coverage", "requirements"]);
  const all = practiceTools(x);
  assert.deepEqual([all.tools, all.own, all.cost, all.net, all.needs], [rows.tools, rows.own, cost, net, needs]);
});

// @req PRAC-39
test("each kind's items have their own typed reader, and items() is the three of them by kind", () => {
  const db = openStore(":memory:");
  const scope = { range: "30d" as const };
  assert.deepEqual(items(db, "hook", scope, NOW), hookItems(db, "hook", scope, NOW));
  assert.deepEqual(items(db, "rule", scope, NOW), hookItems(db, "rule", scope, NOW));
  assert.deepEqual(items(db, "skill", scope, NOW, ["s"]), skillItems(db, scope, NOW, ["s"]));
  assert.deepEqual(items(db, "agent", scope, NOW), agentItems(db, scope, NOW));
});

// @req PRAC-10
test("the page's net counts only the on practices' tools: a waiting tool whose only practice is off is neither in spentOn nor in spentUsd", () => {
  const off = input({ practices: practices.map((p) => (p.id === "coverage" ? { ...p, on: false } : p)) });
  const { tools } = toolRows(off);
  assert.deepEqual(tools.find((t) => t.name === "coverage-gate")!.practices, ["coverage"], "coverage-gate carries coverage alone");
  const net = pageNet(off, tools);
  assert.deepEqual([net.spentOn, net.spentUsd, net.netUsd], [[], 0, net.gainedUsd]);
});
