// Savings accounting and display (SAVE-1, SAVE-2, COST-1).
import assert from "node:assert/strict";
import { rmSync, statSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { STATUSLINE, type Json, Wit } from "./hooks-helpers.ts";

const nudging = () => {
  const w = new Wit();
  w.env.WIT_GUARD = "nudge";
  return w;
};
const saved = (w: Wit) => w.events().filter((e) => e.e === "saved");

/** A session that has already saved tokens: a nudge heeded with a ranged read. */
function withSavings() {
  const w = nudging();
  w.read(w.big);
  w.post("Read", { file_path: w.big, offset: 1, limit: 10 }, "y");
  return w;
}
const statusline = (w: Wit, payload: Json) => w.run(STATUSLINE, [], { stdin: JSON.stringify(payload) }).stdout.trim();

// @req SAVE-1
test("an accepted nudge counts the full read minus the ranged one", () => {
  const w = nudging();
  w.read(w.big);
  w.post("Read", { file_path: w.big, offset: 10, limit: 40 }, "y".repeat(2000));
  const full = Math.floor(statSync(w.big).size / 4);
  assert.deepEqual(
    saved(w).map((s) => [s.k, s.tok]),
    [["read", full - 500]],
  );
});

// @req SAVE-1
test("a saving is counted once per nudge", () => {
  const w = nudging();
  w.read(w.big);
  for (let i = 0; i < 3; i++) w.post("Read", { file_path: w.big, offset: 1, limit: 10 }, "y");
  assert.equal(saved(w).length, 1);
});

// @req SAVE-1
test("an overridden nudge counts zero", () => {
  const w = nudging();
  w.read(w.big);
  w.read(w.big);
  w.post("Read", { file_path: w.big }, "y".repeat(90000));
  assert.deepEqual(saved(w), []);
});

// @req SAVE-1
test("a ranged read without a prior nudge counts zero", () => {
  const w = nudging();
  w.post("Read", { file_path: w.big, offset: 1, limit: 10 }, "y");
  assert.deepEqual(saved(w), []);
});

/** A session whose `pytest` runs have averaged 40,000 bytes, so an unlimited one is hinted. */
function hinting() {
  const w = nudging();
  w.setTuning({ bash: { noisy_families: { pytest: 40000 } } });
  return w;
}
/** One Bash call as Claude Code makes it: the hook before it, then the one after it with the same command. */
function runs(w: Wit, command: string, bytes: number) {
  w.hook("pre_bash", { session_id: "s1", tool_input: { command } });
  w.post("Bash", { command }, ".".repeat(bytes));
}

// @req SAVE-1
test("a hinted command that runs unchanged counts nothing", () => {
  const w = hinting();
  runs(w, "pytest tests", 4000);
  assert.deepEqual(saved(w), []);
});

// @req SAVE-1
test("a heeded bash hint counts the difference once, on the first run after the hint that limits its output", () => {
  const w = hinting();
  runs(w, "pytest", 40000); // the hinted run itself
  runs(w, "pytest -q", 4000);
  runs(w, "pytest -q", 4000);
  assert.deepEqual(
    saved(w).map((s) => [s.k, s.tok]),
    [["bash", (40000 - 4000) / 4]],
  );
});

// @req SAVE-1
test("a run piped through tail after `set -o pipefail;`, as the hint words it, is the heeded run", () => {
  const w = hinting();
  runs(w, "pytest", 40000);
  runs(w, "set -o pipefail; pytest | tail -n 60", 4000);
  runs(w, "pytest -q", 2000); // the hint is spent
  assert.deepEqual(
    saved(w).map((s) => [s.k, s.tok]),
    [["bash", 9000]],
  );
});

// @req SAVE-1
test("unchanged runs that vary around the average total zero", () => {
  const w = hinting();
  for (const bytes of [30000, 50000, 36000, 44000, 38000]) runs(w, "pytest", bytes);
  assert.deepEqual(saved(w), []);
});

// @req SAVE-1
test("a heeded run with bigger than usual output counts zero", () => {
  const w = hinting();
  runs(w, "pytest", 40000);
  runs(w, "pytest | tail -n 60", 90000);
  assert.deepEqual(saved(w), []);
});

// @req SAVE-1
test("a subagent offload is logged separately, not as savings", () => {
  const w = nudging();
  w.post("Agent", { subagent_type: "wit:scout", prompt: "p" }, "x".repeat(100));
  w.post("Agent", { subagent_type: "general-purpose", prompt: "p" }, "x");
  assert.deepEqual(
    w.events().filter((e) => e.e === "offload").map((o) => o.a),
    ["scout"],
  );
  assert.deepEqual(saved(w), []);
});

// @req SAVE-2
test("session start shows last session's and the 30-day savings", () => {
  const w = withSavings();
  w.appendEvents({ e: "saved", s: "older", k: "read", tok: 100000 });
  w.appendEvents({ e: "saved", s: "latest", k: "read", tok: 2500 });
  w.tuner();
  const out = w.hook("session_start", { session_id: "new", cwd: w.work })!;
  assert.match(out.systemMessage, /saved ~2\.5k tokens last session, ~\d+\.\dk over the last 30 days \(3 sessions\)\./);
});

// @req SAVE-2 UI-24
test("savings from one session say 1 session", () => {
  const w = withSavings();
  w.setTuning({ savings: { last_session: 100, last_30d: 5000, sessions: 1 } });
  assert.match(w.hook("session_start", { session_id: "new", cwd: w.work })!.systemMessage, /over the last 30 days \(1 session\)\./);
});

// @req SAVE-2
test("no savings message before any savings", () => {
  const w = withSavings();
  rmSync(join(w.home, "metrics.jsonl"));
  w.tuner();
  const out = w.hook("session_start", { session_id: "new", cwd: w.work })!;
  assert.ok(!("systemMessage" in out));
});

// @req SAVE-2
test("the statusline shows live savings, context and cost", () => {
  const w = withSavings();
  const tr = join(w.work, "t.jsonl");
  writeFileSync(tr, JSON.stringify({ type: "assistant", message: { usage: { input_tokens: 1000, cache_read_input_tokens: 99000, output_tokens: 5 } } }) + "\n");
  const line = statusline(w, { session_id: "s1", model: { display_name: "Opus" }, transcript_path: tr, cost: { total_cost_usd: 1.234 } });
  assert.match(line, /^Opus · ctx 50% · cache 99% · saved ~\d+\.\dk · \$1\.23$/);
});

// @req SAVE-2 HOOK-6
test("the statusline degrades gracefully", () => {
  const w = withSavings();
  assert.equal(statusline(w, {}), "?");
  assert.equal(w.run(STATUSLINE, [], { stdin: "garbage" }).stdout.trim(), "?");
});

// @req SAVE-2 COST-1
test("the token report includes savings", () => {
  const w = withSavings();
  const rep = JSON.parse(w.tokens());
  assert.ok(rep.tokens_saved_estimate.total > 0);
  assert.ok("read" in rep.tokens_saved_estimate.by_kind);
});
