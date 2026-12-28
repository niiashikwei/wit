// Wit's tool results read in your sessions, counted from Claude Code's usage (BUD-17): a result alone
// in its turn is the turn's input growth as a cache write, then a cache read on every later turn until
// a compaction; results that share a turn split its growth by their characters (≈).
import assert from "node:assert/strict";
import { test } from "node:test";
import type { DatabaseSync } from "node:sqlite";
import { sumDays, witReads } from "../src/analyze/witReads.ts";
import { priceOf } from "../src/core/pricing.ts";
import { openStore } from "../src/core/store.ts";

const NOW = Date.UTC(2026, 11, 10, 12);
const S = 1000;
const T = NOW - 3600 * S;
const SONNET = priceOf("claude-sonnet-4-5")!;
const near = (a: number | null, b: number) => assert.ok(a !== null && Math.abs(a - b) < 1e-12, `${a} vs ${b}`);

/** A reply in the usage table: its context is `ctx` (input plus cache reads), its own reply `out`. */
function turn(db: DatabaseSync, id: string, at: number, ctx: number, out = 0, o: { session?: string; agent?: string | null; model?: string; write1h?: number } = {}) {
  db.prepare("insert into usage (session, message_id, agent_id, at, model, tokens_in, tokens_out, tokens_cached, tokens_write, tokens_write_1h) values (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)")
    .run(o.session ?? "s", id, o.agent ?? null, at, o.model ?? "claude-sonnet-4-5", 100, out, ctx - 100, 50, o.write1h ?? 0);
}
/** A tool call and the size of its result. */
function tool(db: DatabaseSync, id: string, at: number, name: string, chars: number, o: { session?: string; agent?: string | null } = {}) {
  db.prepare("insert into runs (id, kind, name, session, started_at, outcome, chars, agent_id) values (?, 'tool', ?, ?, ?, 'ok', ?, ?)").run(id, name, o.session ?? "s", at, chars, o.agent ?? null);
}
const compact = (db: DatabaseSync, at: number, session = "s") => db.prepare("insert into marks (session, at, type) values (?, ?, 'compact')").run(session, at);

// @req BUD-17
test("a result alone in its turn: the turn's input growth less the last reply, as a cache write, then a cache read each later turn", () => {
  const db = openStore(":memory:");
  turn(db, "m1", T, 1000, 100);
  tool(db, "t1", T, "mcp__plugin_wit_wit__wit_overview", 4000);
  turn(db, "m2", T + 10 * S, 2100, 50);
  turn(db, "m3", T + 20 * S, 2300, 50);
  turn(db, "m4", T + 30 * S, 2500, 50);
  const r = witReads(db, T - S, NOW);
  assert.deepEqual(r.map((x) => [x.at, x.tokens, x.count, x.est]), [[T + 10 * S, 1000, 1, false], [T + 20 * S, 1000, 0, false], [T + 30 * S, 1000, 0, false]]);
  near(r[0]!.usd, (1000 * SONNET.cacheWrite) / 1e6);
  near(r[1]!.usd, (1000 * SONNET.cacheRead) / 1e6);
  assert.deepEqual(r.map((x) => x.unpriced), [0, 0, 0]);
  // A window holds only what was read in it, and the result is read again even when it arrived before it.
  assert.deepEqual(witReads(db, T + 15 * S, NOW).map((x) => [x.at, x.count]), [[T + 20 * S, 0], [T + 30 * S, 0]]);
  assert.deepEqual(witReads(db, T + 15 * S, T + 25 * S).map((x) => x.at), [T + 20 * S], "and nothing after the window");
  // A turn written to the hour-long cache is priced at its rate.
  db.prepare("update usage set tokens_write_1h = 10 where message_id = 'm2'").run();
  near(witReads(db, T - S, NOW)[0]!.usd, (1000 * SONNET.cacheWrite1h) / 1e6);
});

// @req BUD-17
test("results that share a turn split its growth by their characters (≈); only Wit's own count, and they are read again as ≈", () => {
  const db = openStore(":memory:");
  turn(db, "m1", T, 1000, 200);
  tool(db, "t1", T, "mcp__wit__wit_tasks", 300);
  tool(db, "t2", T + 1, "Read", 900);
  tool(db, "t3", T + 2, "mcp__github__get_issue", 600);
  turn(db, "m2", T + 10 * S, 2800);
  turn(db, "m3", T + 20 * S, 2900);
  const r = witReads(db, T - S, NOW);
  // 2,800 − 1,000 − 200 = 1,600 tokens, shared by 1,800 characters: Wit's 300 are 267 of them.
  assert.deepEqual(r.map((x) => [x.at, x.tokens, x.count, x.est]), [[T + 10 * S, 267, 1, true], [T + 20 * S, 267, 0, true]]);
  near(r[0]!.usd, (267 * SONNET.cacheWrite) / 1e6);
  // Two of Wit's results in one turn: each its share.
  tool(db, "t4", T + 25 * S, "mcp__plugin_wit_wit__wit_status", 100);
  tool(db, "t5", T + 26 * S, "mcp__plugin_wit_wit__wit_budget", 300);
  turn(db, "m4", T + 30 * S, 3300);
  assert.deepEqual(witReads(db, T + 29 * S, NOW).map((x) => [x.tokens, x.count, x.est]), [[267, 0, true], [100, 1, true], [300, 1, true]]);
});

// @req BUD-17
test("after a compaction a result is no longer read; a subagent's conversation is its own, which a compaction doesn't end", () => {
  const db = openStore(":memory:");
  turn(db, "m1", T, 1000);
  tool(db, "t1", T, "mcp__plugin_wit_wit__wit_overview", 400);
  turn(db, "m2", T + 10 * S, 1100);
  turn(db, "m3", T + 20 * S, 1200);
  compact(db, T + 25 * S);
  turn(db, "m4", T + 30 * S, 300);
  turn(db, "m5", T + 40 * S, 400);
  // The subagent: its first turn, a Wit result, two more turns, across the main conversation's compaction.
  turn(db, "a1", T + 5 * S, 500, 0, { agent: "ag" });
  tool(db, "ta", T + 5 * S, "mcp__plugin_wit_wit__wit_tests", 800, { agent: "ag" });
  turn(db, "a2", T + 15 * S, 700, 0, { agent: "ag" });
  turn(db, "a3", T + 35 * S, 800, 0, { agent: "ag" });
  const r = witReads(db, T - S, NOW);
  assert.deepEqual(r.map((x) => [x.at, x.tokens, x.count]), [[T + 10 * S, 100, 1], [T + 15 * S, 200, 1], [T + 20 * S, 100, 0], [T + 35 * S, 200, 0]]);
});

// @req BUD-17 BUD-6
test("with no growth to measure a result is about 4 characters a token (≈); a model with no price leaves it unpriced, never $0", () => {
  const db = openStore(":memory:");
  turn(db, "m1", T, 5000);
  tool(db, "t1", T, "mcp__plugin_wit_wit__wit_overview", 4000);
  turn(db, "m2", T + 10 * S, 900, 0, { model: "mystery-model" });
  // A result before the conversation's first turn, and one no turn has read yet, are not read.
  tool(db, "t0", T - 5 * S, "mcp__plugin_wit_wit__wit_overview", 999);
  tool(db, "t9", T + 50 * S, "mcp__plugin_wit_wit__wit_overview", 999);
  const r = witReads(db, T - S, NOW);
  assert.deepEqual(r.map((x) => [x.tokens, x.est, x.usd, x.unpriced]), [[1000, true, null, 1]]);
  turn(db, "m3", T + 20 * S, 950, 0, { model: "mystery-model" });
  assert.deepEqual(witReads(db, T + 15 * S, T + 30 * S).map((x) => [x.tokens, x.count, x.usd, x.unpriced]), [[1000, 0, null, 0]], "read again, unpriced, still one result unpriced in all");
  // Another server's tools and another session's results never count.
  tool(db, "o1", T + 55 * S, "mcp__github__search", 800, { session: "other" });
  turn(db, "o2", T + 56 * S, 9000, 0, { session: "other" });
  assert.equal(witReads(db, T + 51 * S, NOW).filter((x) => x.count).length, 0);
});

// @req BUD-15
test("a day's reads are summed by closed UTC day and by whether they are estimated, with unpriced lines apart and no dollars when none had a price", () => {
  const D = Date.UTC(2026, 11, 9);
  const r = (at: number, est: boolean, usd: number | null, tokens: number, count = 1) => ({ at, part: "reads" as const, usd, count, tokens, est, unpriced: usd === null ? 1 : 0 });
  assert.deepEqual(sumDays([]), []);
  assert.deepEqual(sumDays([r(D + 1000, false, 0.5, 100), r(D + 2000, false, 0.25, 50, 0), r(D + 3000, true, 0.1, 10), r(D + 86_400_000, false, null, 7), r(D + 86_400_000 + 5, false, null, 3)]), [
    { day: D, est: false, tokens: 150, usd: 0.75, count: 1, unpriced: 0 },
    { day: D, est: true, tokens: 10, usd: 0.1, count: 1, unpriced: 0 },
    { day: D + 86_400_000, est: false, tokens: 10, usd: null, count: 2, unpriced: 2 },
  ]);
});
