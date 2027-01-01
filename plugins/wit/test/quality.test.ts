// What the hooks' waiting costs, by hook (2.16, FLOW-9): each call's wait is given to its longest hook.
import assert from "node:assert/strict";
import { test } from "node:test";
import { hookWait, quality } from "../src/analyze/quality.ts";
import { measures } from "../src/analyze/targets.ts";
import { definition } from "../src/core/definitions.ts";
import { TARGETS } from "../src/core/targets.ts";
import { openStore } from "../src/core/store.ts";
import { tmp } from "./sdlc-helpers.ts";

const NOW = Date.UTC(2026, 11, 22, 22, 14);

// @req FLOW-9
test("a call's wait goes to its longest hook, so the hooks' parts add up to the time on hooks and no wait is counted twice", () => {
  const db = openStore(":memory:");
  const run = db.prepare("insert into runs (id, kind, name, detail, session, started_at, duration_ms, outcome, tool_use_id) values (?, 'hook', ?, ?, 's', ?, ?, 'ok', ?)");
  // One Bash call with two hooks side by side: the call waits 41 s, all of it the coverage gate's.
  run.run("a", "coverage-gate.sh", "PreToolUse:Bash", NOW - 9000, 41_000, "t1");
  run.run("b", "guard.sh", "PreToolUse:Bash", NOW - 9000, 300, "t1");
  // Another call where the guard is the longest: its 700 ms is the guard's.
  run.run("c", "guard.sh", "PreToolUse:Bash", NOW - 5000, 700, "t2");
  run.run("d", "fmt.sh", "PreToolUse:Bash", NOW - 5000, 200, "t2");
  // A turn's end with no call id is its own wait; PostToolUse and SessionStart hooks aren't waits.
  run.run("e", "stop-checks.sh", "Stop", NOW - 3000, 2000, null);
  run.run("f", "after-edit.sh", "PostToolUse", NOW - 2000, 9000, "t2");
  run.run("g", "session-start.sh", "SessionStart", NOW - 1000, 6200, null);
  // Outside the window: not counted.
  run.run("h", "coverage-gate.sh", "PreToolUse:Bash", NOW - 30 * 86_400_000, 50_000, "t0");
  const w = hookWait(db, NOW - 7 * 86_400_000, NOW);
  assert.deepEqual(w.byHook, { "coverage-gate.sh": 41_000, "guard.sh": 700, "stop-checks.sh": 2000 });
  assert.equal(w.ms, 43_700);
  assert.equal(Object.values(w.byHook).reduce((s, v) => s + v, 0), w.ms, "the parts add up to the time on hooks");
  assert.equal(w.runs, 3);
  // Quality's answer carries it as process.hookWait, beside the total it always had.
  const q = quality(db, tmp(), "7d", NOW).process;
  assert.equal(q.hookWaitMs, 43_700);
  assert.deepEqual(q.hookWait, { ms: 43_700, byHook: w.byHook });
});

// @req FLOW-9
test("with no hook waits, nothing is given to any hook", () => {
  const db = openStore(":memory:");
  assert.deepEqual(hookWait(db, NOW - 86_400_000, NOW), { ms: 0, runs: 0, byHook: {} });
});

// @req QUAL-2 DEF-1
test("tool error rate is failed calls out of calls that finished, the same in the scorecard and Targets", () => {
  // Compare's figure is held to the same formula in compare.test.ts.
  const WEEK = 7 * 86_400_000;
  const db = openStore(":memory:");
  const call = db.prepare("insert into runs (id, kind, name, session, started_at, outcome) values (?, 'tool', 'Bash', 's', ?, ?)");
  // Three calls that passed, one that failed and two with no result yet (still running, or cut off).
  ["ok", "ok", "ok", "error", "running", "running"].forEach((outcome, i) => call.run(`c${i}`, NOW - 60_000 + i, outcome));
  // A call stamped after the moment asked about is not in the window.
  call.run("late", NOW + 60_000, "error");
  const q = quality(db, tmp(), "7d", NOW).process;
  assert.equal(q.toolErrorRate, 1 / 4, "one failed of the four that finished");
  assert.equal(q.toolCalls, 6, "the count beside it is every call in the window, finished or not");
  assert.equal(q.toolErrorRate, measures(db, "/nowhere", NOW - WEEK, NOW, []).toolErrorRate, "Targets' figure");
  // The registry says the same formula (DEF-1): one entry for the one figure.
  const def = definition("process.toolErrorRate")!;
  assert.match(def.definition, /out of tool calls that finished/);
  assert.equal(def.formula, "failed tool calls ÷ tool calls that finished");
  const compared = definition("compare.toolErrors")!;
  assert.match(compared.definition, /failed tool calls over tool calls that finished/);
  assert.match(compared.formula, /^Σ failed calls ÷ Σ calls that finished per side/);
  assert.match(TARGETS.find((t) => t.id === "tool_errors")!.how, /tool calls that finished/);
  // Calls that never finished are no rate at all, not 0%.
  const open = openStore(":memory:");
  open.prepare("insert into runs (id, kind, name, session, started_at, outcome) values ('r', 'tool', 'Bash', 's', ?, 'running')").run(NOW - 60_000);
  assert.deepEqual([quality(open, tmp(), "7d", NOW).process.toolErrorRate, quality(open, tmp(), "7d", NOW).process.toolCalls], [null, 1]);
});

// @req PRICE-3 QUAL-2
test("a range with only unpriced usage has no cost, per AI commit, of re-reading or beside what Claude Code reports, never $0, and its tokens are counted apart", () => {
  const db = openStore(":memory:");
  const use = db.prepare("insert into usage (session, message_id, at, model, tokens_in, tokens_out, tokens_cached) values ('s', ?, ?, ?, ?, ?, ?)");
  use.run("m1", NOW - 3_600_000, "mystery-model", 2_000_000, 900_000, 100_000);
  db.prepare("insert into commits (sha, at, authored_at, landed, is_merge, subject, ai, added) values ('a', ?, ?, 1, 0, 'feat', 1, 10), ('b', ?, ?, 1, 0, 'fix', 1, 10)").run(NOW - 1000, NOW - 1000, NOW - 500, NOW - 500);
  db.prepare("insert into session_costs (session, cost) values ('s', 9)").run();
  const none = quality(db, tmp(), "7d", NOW).efficiency;
  assert.deepEqual([none.cost, none.costPerCommit, none.unpriced, none.cacheReadShare], [null, null, 3_000_000, null]);
  assert.equal(none.cacheReadCost, null, "context was re-read, at no known price");
  assert.deepEqual(none.reported, { sessions: 1, cost: 9, estimate: null }, "what Claude Code reports stands; Wit has no estimate beside it");
  assert.equal(none.tokensPerCommit, 1_450_000, "the tokens are still counted per commit");
  // With priced usage beside it the dollars are the priced part's, and the unpriced tokens are still counted.
  use.run("m2", NOW - 3_600_000, "claude-opus-4-5", 1_000_000, 0, 0);
  const mixed = quality(db, tmp(), "7d", NOW).efficiency;
  assert.deepEqual([mixed.cost, mixed.costPerCommit, mixed.unpriced], [5, 2.5, 3_000_000]);
  assert.deepEqual([mixed.cacheReadCost, mixed.reported!.estimate], [0, 5], "the priced reply re-read nothing: a real $0");
  // Priced usage and no AI commit: a cost, and no cost per commit.
  db.prepare("update commits set ai = 0").run();
  const noAi = quality(db, tmp(), "7d", NOW).efficiency;
  assert.deepEqual([noAi.cost, noAi.costPerCommit], [5, null]);
});
