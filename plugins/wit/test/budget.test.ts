// Wit's own spend and its budget: recorded, summed by part, warned at 80%, blocking bench runs when over (BUD-1..4).
import assert from "node:assert/strict";
import { appendFileSync, mkdtempSync, realpathSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, test } from "node:test";
import { budgetStatus, fits, readBudget, readSpend, recordSpend, selfCost, setBudget } from "../src/core/budget.ts";
import { witHome } from "../src/core/paths.ts";
import { rank } from "../src/improve/improvements.ts";

const DAY = 86_400_000;
const NOW = Date.UTC(2026, 11, 1);
const saved = process.env.WIT_HOME;
before(() => {
  process.env.WIT_HOME = realpathSync(mkdtempSync(join(tmpdir(), "wit-budget-")));
});
after(() => {
  if (saved === undefined) delete process.env.WIT_HOME;
  else process.env.WIT_HOME = saved;
});

// @req BUD-1
test("a budget is dollars over a rolling day, week, month or year; a bad one is refused; off clears it", () => {
  assert.equal(readBudget(), null);
  assert.deepEqual(setBudget({ amount: 10 }), { amount: 10, period: "month" });
  assert.deepEqual(readBudget(), { amount: 10, period: "month" });
  assert.deepEqual(setBudget({ amount: "5", period: "week" }), { amount: 5, period: "week" });
  assert.throws(() => setBudget({ amount: 0 }), /above 0/);
  assert.throws(() => setBudget({ amount: Infinity }), /above 0/);
  assert.throws(() => setBudget({ amount: 3, period: "fortnight" }), /one of day, week, month, year/);
  assert.equal(setBudget(null), null);
  assert.equal(readBudget(), null);
  appendFileSync(join(witHome(), "budget.json"), '{"amount": -1, "period": "month"}');
  assert.equal(readBudget(), null, "a bad file is no budget");
});

// @req BUD-2
test("each spend is recorded by part; unpriced spend is counted apart, never as $0", () => {
  assert.deepEqual(readSpend(), []);
  recordSpend({ at: NOW - DAY, part: "judge", usd: 0.01, count: 1 });
  recordSpend({ at: NOW - DAY, part: "bench", usd: null, count: 1 });
  recordSpend({ at: NOW - 2 * DAY, part: "scan", usd: 0, count: 12 });
  recordSpend({ at: NOW - 60 * DAY, part: "solid", usd: 5, count: 1 });
  appendFileSync(join(witHome(), "spend.jsonl"), 'not json\n{"at": 1, "part": "other"}\n{"at": 1, "part": "judge", "usd": "x", "count": 0}\n');
  assert.equal(readSpend().length, 5);
  const c = selfCost(NOW - 30 * DAY, NOW);
  assert.equal(c.cost, 0.01);
  assert.deepEqual(c.parts.map((p) => [p.id, p.count, p.unpriced]), [["judge", 1, 0], ["solid", 0, 0], ["bench", 1, 1], ["scan", 12, 0]]);
});

// @req BUD-3
test("the budget's status over its own period warns from 80% and is over at 100%", () => {
  assert.equal(budgetStatus(NOW, null), null);
  const s = [{ at: NOW - DAY, part: "judge" as const, usd: 0.85, count: 1 }];
  const st = budgetStatus(NOW, { amount: 1, period: "week" }, s)!;
  assert.deepEqual([st.days, st.spent, st.warn, st.over], [7, 0.85, true, false]);
  assert.ok(Math.abs(st.left - 0.15) < 1e-9);
  const over = budgetStatus(NOW, { amount: 0.5, period: "day" }, s)!;
  assert.deepEqual([over.over, over.left < 0], [true, true]);
  assert.equal(budgetStatus(NOW, { amount: 1, period: "day" }, [{ ...s[0]!, at: NOW - 2 * DAY }])!.spent, 0, "rolling: older spend has left the period");
  assert.equal(fits(5, null), null);
  assert.match(fits(null, over)!, /has nothing left/);
  assert.match(fits(0.5, st)!, /about \$0\.50, and Wit's budget has \$0\.15 left/);
  assert.equal(fits(0.1, st), null);
  assert.equal(fits(null, st), null);
});

// @req BUD-4 IMPR-8
test("a budget nearly or fully spent, and an idle AI product, raise improvements", () => {
  const base = { weeks: 1, now: NOW, hooks: [], rules: [], skills: [], agents: [], tools: [], kpis: { hints: 0, hintsConverted: 0, overrides: 0 }, defined: { hooks: [], skills: [], agents: [] }, lastActivity: null, timingSince: null };
  assert.deepEqual(rank({ ...base, budget: { amount: 10, period: "month", spent: 7, share: 0.7 } }), []);
  const near = rank({ ...base, budget: { amount: 10, period: "month", spent: 8.5, share: 0.85 } });
  assert.equal(near[0]!.title, "Wit's own budget is nearly spent");
  const spent = rank({ ...base, budget: { amount: 10, period: "month", spent: 12, share: 1.2 } });
  assert.match(spent[0]!.evidence, /benchmark runs are blocked/);
  const idle = rank({ ...base, idleProducts: [{ family: "aider", label: "Aider", markers: [".aider.conf.yml"], standingTokens: 1200 }, { family: "codex", label: "Codex", markers: ["AGENTS.md"], standingTokens: 0 }] });
  assert.deepEqual(idle.map((i) => i.id).sort(), ["idle-product-aider", "idle-product-codex"]);
  assert.match(idle.find((i) => i.id === "idle-product-aider")!.evidence, /about 1,200 tokens/);
  assert.doesNotMatch(idle.find((i) => i.id === "idle-product-codex")!.evidence, /tokens/);
});
