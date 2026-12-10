// Cost size: Light to Very heavy, by cost when priced, else by tokens (COACH-13).
import assert from "node:assert/strict";
import { test } from "node:test";
import { costSize, COST_SIZES, sizeCounts, taskSize } from "../src/analyze/costSize.ts";
import { coachReport, savePrompt } from "../src/analyze/coach.ts";
import { openStore } from "../src/core/store.ts";

// @req COACH-13
test("a task's size goes by its cost when priced, else by its tokens, never by $0", () => {
  assert.deepEqual(COST_SIZES.map((s) => s.id), ["light", "typical", "heavy", "very-heavy"]);
  assert.equal(costSize({ cost: 0.01, tokens: 9e9, priced: true }), "light");
  assert.equal(costSize({ cost: 1, tokens: 0, priced: true }), "heavy");
  assert.equal(costSize({ cost: 9, tokens: 0, priced: true }), "very-heavy");
  assert.equal(costSize({ cost: 0, tokens: 600_000, priced: false }), "typical");
  const t = { cost: 0, tokensIn: 3e6, tokensOut: 0, tokensCached: 0 };
  assert.equal(taskSize({ ...t, models: { "mystery-model": 3e6 } }), "heavy", "an unpriced model sizes by tokens");
  assert.equal(taskSize({ ...t, models: { "claude-sonnet-4-5": 3e6 } }), "light", "a priced task sizes by cost");
  assert.deepEqual(sizeCounts(["light", "light", "heavy"]).map((s) => s.count), [2, 0, 1, 0]);
});

// @req COACH-13
test("the Coach sizes each prompt and counts the sizes", () => {
  const NOW = Date.UTC(2026, 11, 1);
  const db = openStore(":memory:");
  savePrompt(db, "s", NOW - 3600_000, "Add a toolbar button in src/ui/bar.ts and run npm test");
  db.prepare("insert into usage (session, message_id, at, model, tokens_in, tokens_out, tokens_cached) values ('s', 'm1', ?, 'claude-sonnet-4-5', 1000, 100, 0)").run(NOW - 3500_000);
  const r = coachReport(db, NOW) as any;
  assert.equal(r.prompts[0].size, "light");
  assert.equal(r.costSizes.find((s: any) => s.id === "light").count, 1);
});
