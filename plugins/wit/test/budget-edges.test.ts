// Wit's budget at its exact edges (BUD-1..4): the period lengths, exactly 80%, exactly spent,
// a spend on the window's edge, a line with no count, and dollars turned back into tokens.
import assert from "node:assert/strict";
import { mkdtempSync, realpathSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, test } from "node:test";
import { PERIODS, budgetStatus, fits, readBudget, readSpend, selfCost, setBudget, tokensFromUsd } from "../src/core/budget.ts";
import { witHome } from "../src/core/paths.ts";

const HOUR = 3_600_000;
const DAY = 24 * HOUR;
const NOW = Date.UTC(2026, 11, 1);
const saved = process.env.WIT_HOME;
before(() => {
  process.env.WIT_HOME = realpathSync(mkdtempSync(join(tmpdir(), "wit-budget-edges-")));
});
after(() => {
  if (saved === undefined) delete process.env.WIT_HOME;
  else process.env.WIT_HOME = saved;
});

// @req BUD-1
test("the periods are 1, 7, 30 and 365 rolling days, and a month's status says 30", () => {
  assert.deepEqual(PERIODS, { day: 1, week: 7, month: 30, year: 365 });
  const old = (days: number) => [{ at: NOW - days * DAY, part: "judge" as const, usd: 5, count: 1 }];
  const spend = old(30.5);
  const month = budgetStatus(NOW, { amount: 10, period: "month" }, spend);
  assert.equal(month?.days, 30);
  assert.equal(month?.spent, 0, "a spend 30.5 days ago is outside a month");
  assert.equal(budgetStatus(NOW, { amount: 10, period: "year" }, old(364.5))?.spent, 5);
  assert.equal(budgetStatus(NOW, { amount: 10, period: "year" }, old(365.5))?.spent, 0);
});

// @req BUD-1
test("a day's budget counts a spend an hour ago", () => {
  const s = budgetStatus(NOW, { amount: 10, period: "day" }, [{ at: NOW - HOUR, part: "bench", usd: 2, count: 1 }]);
  assert.equal(s?.spent, 2);
});

// @req BUD-1
test("a budget of 0 in the file is no budget; clearing a budget that was never set is fine", () => {
  assert.doesNotThrow(() => setBudget(null));
  writeFileSync(join(witHome(), "budget.json"), '{"amount": 0, "period": "month"}');
  assert.equal(readBudget(), null);
  setBudget(null);
  assert.doesNotThrow(() => setBudget(null), "no file left to remove");
});

// @req BUD-2
test("a spend line with no count counts once, and a spend at the window's end is inside it", () => {
  writeFileSync(join(witHome(), "spend.jsonl"), `${JSON.stringify({ at: NOW, part: "judge", usd: 0.5 })}\n`);
  const spend = readSpend();
  assert.equal(spend.length, 1);
  assert.equal(spend[0]?.count, 1);
  const cost = selfCost(NOW - DAY, NOW, spend);
  assert.equal(cost.cost, 0.5);
  assert.equal(cost.parts.find((p) => p.id === "judge")?.count, 1);
});

// @req BUD-9
test("dollars become tokens at the part's input price: never negative, 0 for a part with no model", () => {
  assert.equal(tokensFromUsd("judge", 1000), 1_000_000_000, "$1,000 of Haiku input at $1 a million");
  assert.equal(tokensFromUsd("judge", -1), 0);
  assert.equal(tokensFromUsd("scan", 1), 0);
});

// @req BUD-3
test("exactly 80% warns and exactly the amount is over", () => {
  const at = (usd: number) => [{ at: NOW - HOUR, part: "bench" as const, usd, count: 1 }];
  const eighty = budgetStatus(NOW, { amount: 10, period: "week" }, at(8));
  assert.equal(eighty?.share, 0.8);
  assert.equal(eighty?.warn, true);
  const tenth = budgetStatus(NOW, { amount: 10, period: "week" }, at(1));
  assert.equal(tenth?.share, 0.1);
  assert.equal(tenth?.warn, false, "10% spent does not warn");
  assert.equal(eighty?.over, false);
  const full = budgetStatus(NOW, { amount: 10, period: "week" }, at(10));
  assert.equal(full?.over, true);
  assert.equal(full?.left, 0);
});

// @req BUD-3
test("nothing left blocks; a run costing exactly what is left fits", () => {
  const full = budgetStatus(NOW, { amount: 10, period: "week" }, [{ at: NOW - HOUR, part: "bench", usd: 10, count: 1 }]);
  assert.match(fits(0, full) ?? "", /has nothing left/);
  const half = budgetStatus(NOW, { amount: 10, period: "week" }, [{ at: NOW - HOUR, part: "bench", usd: 5, count: 1 }]);
  assert.equal(fits(5, half), null);
  assert.match(fits(5.01, half) ?? "", /about \$5\.01.*\$5\.00 left/);
});
