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

// @req COACH-15 UI-21
test("the Coach shows what prompts cost over the range: the median and the top tenth, from priced turns", () => {
  const NOW = Date.UTC(2026, 11, 1);
  const db = openStore(":memory:");
  for (let i = 0; i < 10; i++) {
    const at = NOW - (i < 5 ? 2 : 40) * 86_400_000 - i * 60_000;
    savePrompt(db, `s${i}`, at, "Add a toolbar button in src/ui/bar.ts and run npm test");
    db.prepare("insert into usage (session, message_id, at, model, tokens_in, tokens_out, tokens_cached) values (?, ?, ?, 'claude-sonnet-4-5', ?, 100, 0)").run(`s${i}`, `m${i}`, at + 1000, 1000 * (i + 1));
  }
  const week = coachReport(db, NOW, { range: "7d" }) as any;
  const all = coachReport(db, NOW, { range: "90d" }) as any;
  assert.equal(week.range, "7d");
  assert.equal(week.cost.prompts, 5);
  assert.equal(all.cost.prompts, 10);
  assert.equal(all.cost.priced, 10);
  assert.ok(all.cost.top10 >= all.cost.median, "the top tenth is at or above the median");
  assert.ok(week.cost.median < all.cost.median, "the median follows the range");
  assert.equal(week.prompts.length, 5, "the prompt list follows the range");
  assert.equal(all.cost.sizes.length, 4, "the size bands go beside it");
  const none = coachReport(openStore(":memory:"), NOW, { range: "all" }) as any;
  assert.deepEqual([none.cost.median, none.cost.top10], [null, null]);
  assert.equal((coachReport(db, NOW, { range: "bogus" }) as any).range, null, "an unknown range is ignored");
});

// @req COACH-16
test("a prompt's card says why it cost: replies re-reading context, the split, subagents and its largest tool outputs", async () => {
  const { whyCost } = await import("../src/analyze/coach.ts");
  const { buildTasks } = await import("../src/analyze/tasks.ts");
  const NOW = Date.UTC(2026, 11, 1);
  const db = openStore(":memory:");
  const at = NOW - 3600_000;
  savePrompt(db, "s", at, "Refactor src/a.ts and src/b.ts so the parser is shared, then run npm test");
  db.prepare("insert into usage (session, message_id, at, model, tokens_in, tokens_out, tokens_cached) values ('s', 'm1', ?, 'claude-sonnet-4-5', 2000, 300, 50000)").run(at + 1000);
  db.prepare("insert into usage (session, message_id, at, model, tokens_in, tokens_out, tokens_cached) values ('s', 'm2', ?, 'claude-sonnet-4-5', 1000, 200, 70000)").run(at + 2000);
  db.prepare("insert into runs (id, kind, name, session, started_at, outcome, chars) values ('r1', 'tool', 'Read', 's', ?, 'ok', 40000), ('r2', 'tool', 'Bash', 's', ?, 'ok', 900), ('r3', 'tool', 'Grep', 's', ?, 'ok', 0)").run(at + 1500, at + 1600, at + 1700);
  const t = buildTasks(db, { range: "7d" }, NOW).find((x) => x.session === "s")!;
  const w = whyCost(db, t);
  assert.equal(w.replies, 2);
  assert.equal(w.rereadPerReply, 60000);
  assert.deepEqual([w.cacheRead, w.fresh, w.output], [120000, 3000, 500]);
  assert.deepEqual(w.largestOutputs.map((o) => o.name), ["Read", "Bash"], "biggest first, empty outputs left out");
  assert.ok(w.cost! > 0);
  assert.deepEqual(w.subagents, []);
  const r = coachReport(db, NOW, { session: "s", at }) as any;
  assert.equal(r.selected.why.replies, 2, "the selected prompt's card carries it");
  const unpriced = whyCost(db, { ...t, models: { "mystery-model": 1 }, subagents: [{ type: "scout", cost: 0.1, tokensIn: 5, tokensOut: 5, tokensCached: 0 }, { type: "implementer", cost: 0.3, tokensIn: 50, tokensOut: 5, tokensCached: 0 }] as any });
  assert.equal(unpriced.cost, null, "an unpriced turn has no dollar figure, never $0");
  assert.deepEqual(unpriced.subagents.map((a) => a.type), ["implementer", "scout"], "biggest first");
  assert.equal(whyCost(db, { ...t, session: "none" }).rereadPerReply, null);
});

// @req COACH-17
test("the Coach suggests up to three habits, each a before→after, with what doing it was worth when the difference is clear", () => {
  const NOW = Date.UTC(2026, 11, 1);
  const db = openStore(":memory:");
  for (let i = 0; i < 24; i++) {
    const at = NOW - 86_400_000 - i * 3600_000;
    const good = i % 2 === 0;
    savePrompt(db, `s${i}`, at, good ? `Fix the off-by-one in src/page${i}.ts paginate(); done when npm test passes` : `fix the paging thing ${i}`);
    db.prepare("insert into usage (session, message_id, at, model, tokens_in, tokens_out, tokens_cached) values (?, ?, ?, 'claude-sonnet-4-5', ?, 100, 0)").run(`s${i}`, `m${i}`, at + 1000, good ? 2000 + i : 90000 + i * 10);
  }
  savePrompt(db, "x", NOW - 86_400_000 - 30 * 3600_000, "fix the paging thing with no reply");
  const r = coachReport(db, NOW, { range: "7d" }) as any;
  assert.ok(r.suggestions.length >= 1 && r.suggestions.length <= 3);
  assert.equal(r.focus.skill, r.suggestions[0].skill, "the week's focus is the first suggestion");
  const success = r.suggestions.find((s: any) => s.skill === "success");
  assert.ok(success.example.before, "a before→after from your own prompts");
  assert.ok(success.worth.did < success.worth.didnt, "turns that said when it was done cost less");
  assert.equal(r.suggestions.find((s: any) => s.skill === "scope").worth, null, "no worth shown without a clear difference");
});
