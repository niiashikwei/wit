// What the hooks' waiting costs, by hook (2.16, FLOW-9): each call's wait is given to its longest hook.
import assert from "node:assert/strict";
import { test } from "node:test";
import { hookWait, quality } from "../src/analyze/quality.ts";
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
