// PERF-7's budget check: which measurements of a bench report break their limits.
import assert from "node:assert/strict";
import test from "node:test";
import { budgets, overBudget } from "./sim/bench.ts";

const fine = {
  size: "large",
  firstOpenMs: budgets.firstOpenMs,
  restartMs: budgets.restartMs,
  api: [{ tool: "wit_overview", coldMs: budgets.coldMs, warmMs: budgets.warmMs, bytes: budgets.bytes }],
  views: [{ view: "flow", firstMs: budgets.firstViewMs, tabMs: budgets.tabMs }],
  interactions: [{ what: "open a Why?", ms: budgets.interactionMs }],
  heapMb: budgets.heapMb,
};

// @req PERF-7
test("a report at every limit is within budget; each measurement over its limit is named with both numbers", () => {
  assert.deepEqual(overBudget(fine), []);
  const slow = {
    ...fine,
    firstOpenMs: budgets.firstOpenMs + 1,
    restartMs: budgets.restartMs + 1,
    api: [{ tool: "wit_tasks", coldMs: budgets.coldMs + 1, warmMs: budgets.warmMs + 1, bytes: budgets.bytes + 1 }],
    views: [{ view: "flow", firstMs: budgets.firstViewMs + 1, tabMs: budgets.tabMs + 1 }],
    interactions: [{ what: "open a Why?", ms: budgets.interactionMs + 1 }],
    heapMb: budgets.heapMb + 1,
  };
  assert.deepEqual(overBudget(slow), [
    `first open: ${budgets.firstOpenMs + 1} ms > ${budgets.firstOpenMs} ms`,
    `after a restart: ${budgets.restartMs + 1} ms > ${budgets.restartMs} ms`,
    `wit_tasks cold: ${budgets.coldMs + 1} ms > ${budgets.coldMs} ms`,
    `wit_tasks warm: ${budgets.warmMs + 1} ms > ${budgets.warmMs} ms`,
    `wit_tasks size: ${budgets.bytes + 1} B > ${budgets.bytes} B`,
    `flow first content: ${budgets.firstViewMs + 1} ms > ${budgets.firstViewMs} ms`,
    `flow tab: ${budgets.tabMs + 1} ms > ${budgets.tabMs} ms`,
    `open a Why?: ${budgets.interactionMs + 1} ms > ${budgets.interactionMs} ms`,
    `heap: ${budgets.heapMb + 1} MB > ${budgets.heapMb} MB`,
  ]);
  // Other limits can be given.
  assert.equal(overBudget(fine, { ...budgets, heapMb: 1 }).length, 1);
});
