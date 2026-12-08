// Self-tuning loop (TUNE-1, TUNE-2, TUNE-3, TUNE-5, PERF-1, TUNE-4).
import assert from "node:assert/strict";
import { existsSync, mkdirSync, readFileSync, rmSync, utimesSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { type Json, Wit, waitFor } from "./hooks-helpers.ts";

function nudges(w: Wit, n: number, overrideEvery = 0, maxLines = 800) {
  w.setTuning({ read_guard: { mode: "nudge", max_lines: maxLines } });
  w.env.WIT_GUARD = "nudge";
  const events: Json[] = [];
  for (let i = 0; i < n; i++) {
    events.push({ e: "guard", s: `s${i}`, r: "read", d: "deny" });
    if (overrideEvery && i % overrideEvery === 0) events.push({ e: "guard", s: `s${i}`, r: "read", d: "override" });
  }
  w.appendEvents(...events);
}

function overrides(w: Wit) {
  w.setTuning({ read_guard: { mode: "nudge", max_lines: 800 } });
  w.appendEvents(...Array.from({ length: 20 }, (_, i) => ({ e: "guard", s: "s", r: "read", d: i % 2 ? "override" : "deny" })));
}

function transcript(w: Wit, rows: (string | Json)[]) {
  const p = join(w.work, "t.jsonl");
  writeFileSync(p, rows.map((r) => (typeof r === "string" ? r : JSON.stringify(r)) + "\n").join(""));
  return p;
}

const msg = (id: string, usage: Json, model = "claude-opus-5-5") => ({ type: "assistant", message: { id, model, content: "SECRET reply", usage } });

const tips = (w: Wit) => {
  w.tuner();
  return w.tuning().tips.join(" | ");
};

// @req TUNE-1
test("warn is promoted to nudge on persistent big reads", () => {
  const w = new Wit();
  for (let i = 0; i < 5; i++) w.appendEvents({ e: "session", s: `s${i}` }, ...Array(2).fill({ e: "read", s: `s${i}`, big: true }));
  w.tuner();
  assert.equal(w.tuning().read_guard.mode, "nudge");
  assert.match(w.tuning().history[0].reason, /2\.0 large full-file reads per session/);
});

// @req TUNE-1
test("no promotion without enough sessions", () => {
  const w = new Wit();
  for (let i = 0; i < 4; i++) w.appendEvents({ e: "session", s: `s${i}` }, ...Array(5).fill({ e: "read", s: `s${i}`, big: true }));
  w.tuner();
  assert.equal(w.tuning().read_guard.mode, "warn");
});

// @req TUNE-1
test("the guard loosens when overridden 40 to 60 percent of the time", () => {
  const w = new Wit();
  nudges(w, 10, 2); // 50%
  w.tuner();
  assert.equal(w.tuning().read_guard.max_lines, 1000);
});

// @req TUNE-1
test("the guard falls back to warn above 60 percent overrides", () => {
  const w = new Wit();
  nudges(w, 10, 1); // 100%
  w.tuner();
  assert.equal(w.tuning().read_guard.mode, "warn");
});

// @req TUNE-1
test("the guard tightens when rarely overridden", () => {
  const w = new Wit();
  nudges(w, 20);
  w.tuner();
  assert.equal(w.tuning().read_guard.max_lines, 720);
});

// @req TUNE-1
test("tuning bounds are respected", () => {
  const w = new Wit();
  nudges(w, 20, 0, 420);
  w.tuner();
  assert.equal(w.tuning().read_guard.max_lines, 400);
  rmSync(join(w.home, "metrics.jsonl"));
  nudges(w, 10, 2, 3900);
  w.tuner();
  assert.equal(w.tuning().read_guard.max_lines, 4000);
});

// @req TUNE-1
test("tuning needs a minimum of evidence", () => {
  const w = new Wit();
  nudges(w, 7, 1);
  w.tuner();
  assert.deepEqual(w.tuning().read_guard, { mode: "nudge", max_lines: 800 });
});

// @req TUNE-1
test("events older than the window are ignored", () => {
  const w = new Wit();
  w.setTuning({ read_guard: { mode: "nudge", max_lines: 800 } });
  const old = Math.floor(Date.now() / 1000) - 30 * 86400;
  const rows = [];
  for (let i = 0; i < 10; i++)
    for (const d of ["deny", "override"]) rows.push(JSON.stringify({ e: "guard", r: "read", d, s: "x", ts: old }) + "\n");
  writeFileSync(join(w.home, "metrics.jsonl"), rows.join(""));
  w.tuner();
  assert.equal(w.tuning().read_guard.mode, "nudge");
});

// @req TUNE-2
test("noisy bash families are learned and forgotten", () => {
  const w = new Wit();
  for (let i = 0; i < 3; i++) {
    w.post("Bash", { command: "pytest" }, { stdout: ".".repeat(50000) });
    w.post("Bash", { command: "ls" }, { stdout: "a" });
  }
  w.tuner();
  const noisy = w.tuning().bash.noisy_families;
  assert.ok("pytest" in noisy);
  assert.ok(!("ls" in noisy));
  assert.equal(w.tuning().history.at(-1).change, "bash.noisy_families: [] -> ['pytest']");
  for (let i = 0; i < 30; i++) w.post("Bash", { command: "pytest" }, "ok"); // pytest becomes quiet on average
  w.tuner();
  assert.ok(!("pytest" in w.tuning().bash.noisy_families));
});

// @req TUNE-2
test("a noisy family needs three samples", () => {
  const w = new Wit();
  for (let i = 0; i < 2; i++) w.post("Bash", { command: "pytest" }, { stdout: ".".repeat(50000) });
  w.tuner();
  assert.deepEqual(w.tuning().bash.noisy_families, {});
});

// @req TUNE-3
test("changes are logged with their reason", () => {
  const w = new Wit();
  overrides(w);
  w.tuner();
  const h = w.tuning().history.at(-1);
  assert.equal(h.change, "read_guard.mode: nudge -> warn");
  assert.match(h.reason, /overridden/);
});

// @req TUNE-3
test("tuning history is capped at 50", () => {
  const w = new Wit();
  overrides(w);
  w.setTuning({ read_guard: { mode: "nudge", max_lines: 800 }, history: Array.from({ length: 60 }, (_, i) => ({ change: String(i) })) });
  w.tuner();
  assert.equal(w.tuning().history.length, 50);
});

// @req TUNE-3
test("pinned freezes the settings but updates savings", () => {
  const w = new Wit();
  overrides(w);
  w.setTuning({ ...w.tuning(), read_guard: { mode: "nudge", max_lines: 800 }, pinned: true });
  w.appendEvents({ e: "saved", s: "s", k: "read", tok: 500 });
  const out = JSON.parse(w.tuner().stdout);
  assert.ok(out.proposed.length);
  const after = w.tuning();
  assert.equal(after.read_guard.mode, "nudge");
  assert.equal(after.savings.last_30d, 500);
});

// @req TUNE-3
test("a dry run writes nothing", () => {
  const w = new Wit();
  overrides(w);
  const before = readFileSync(join(w.home, "tuning.json"), "utf8");
  const out = JSON.parse(w.tuner("--dry-run").stdout);
  assert.ok(out.proposed.length);
  assert.equal(readFileSync(join(w.home, "tuning.json"), "utf8"), before);
});

// @req TUNE-5
test("the transcript summary counts each reply once", () => {
  const w = new Wit();
  const p = transcript(w, [
    msg("a", { input_tokens: 10, output_tokens: 5, cache_read_input_tokens: 100 }),
    msg("a", { input_tokens: 10, output_tokens: 5, cache_read_input_tokens: 100 }),
    msg("b", { input_tokens: 1, output_tokens: 7, cache_creation_input_tokens: 50 }, "claude-sonnet-5-5"),
    { type: "user", message: { content: "SECRET prompt" } },
    "not json",
  ]);
  w.tuner("--session=x", "--transcript", p, "--cwd", w.work);
  const s = w.events().find((e) => e.e === "session")!;
  assert.deepEqual([s.turns, s.in, s.out, s.cr, s.cc], [2, 11, 12, 100, 50]);
  assert.deepEqual(s.models, { "claude-opus-5-5": 5, "claude-sonnet-5-5": 7 });
  assert.ok(!w.rawMetrics().includes("SECRET"));
});

// @req TUNE-5 HOOK-6
test("a missing transcript is harmless", () => {
  const w = new Wit();
  w.tuner("--session", "x", "--transcript", "/nonexistent.jsonl");
  assert.deepEqual(w.events().filter((e) => e.e === "session"), []);
});

// @req TUNE-5
test("the session end hook runs the tuner in the background", async () => {
  const w = new Wit();
  const p = transcript(w, [msg("a", { input_tokens: 1, output_tokens: 1 })]);
  w.hook("session_end", { session_id: "x", transcript_path: p, cwd: w.work });
  assert.ok(await waitFor(() => existsSync(join(w.home, "tuning.json")), 5000));
});

// @req TUNE-4
test("no tips without signal", () => {
  assert.equal(tips(new Wit()), "");
});

// @req TUNE-4
test("tips for a dominant tool and a heavy MCP tool", () => {
  const w = new Wit();
  for (let i = 0; i < 3; i++) w.appendEvents({ e: "tool", s: "a", t: "mcp__docs__search", b: 30000 }, { e: "tool", s: "a", t: "Read", b: 1000 });
  const t = tips(w);
  assert.match(t, /`mcp__docs__search` produces 97%/);
  assert.match(t, /averages 30KB per call/);
});

// @req TUNE-4 MODEL-8
test("tips for a low cache rate, Opus-heavy output on light questions and frequent compaction", () => {
  const w = new Wit();
  for (let i = 0; i < 3; i++)
    w.appendEvents({ e: "session", s: `s${i}`, in: 900, cr: 100, cc: 0, out: 10, models: { "claude-opus-5-5": 100 } }, { e: "compact", s: `s${i}` });
  // Opus on hard work earns no tip: only once most prompts here are light questions.
  assert.doesNotMatch(tips(w), /Opus/);
  for (let i = 0; i < 6; i++) w.appendEvents({ e: "prompt", s: "s0", b: 20, l: i < 4 ? 1 : 0 });
  const t = tips(w);
  assert.match(t, /Cache hit rate is 10%/);
  assert.match(t, /67% of prompts here are light questions, yet nearly all output is on Opus; Haiku handles those/);
  assert.match(t, /compaction/);
  assert.ok(w.tuning().tips.length <= 4);
});

// @req TUNE-4
test("healthy sessions produce no tips", () => {
  const w = new Wit();
  for (let i = 0; i < 3; i++) w.appendEvents({ e: "session", s: `s${i}`, in: 10, cr: 900, cc: 90, out: 10, models: { "claude-sonnet-5-5": 100 } });
  assert.equal(tips(w), "");
});

// @req PERF-1
test("the metrics file is trimmed", () => {
  const w = new Wit();
  const line = JSON.stringify({ e: "tool", t: "Read", b: 1, s: "s", ts: Math.floor(Date.now() / 1000) }) + "\n";
  writeFileSync(join(w.home, "metrics.jsonl"), line.repeat(25000));
  w.tuner();
  assert.ok(readFileSync(join(w.home, "metrics.jsonl"), "utf8").split("\n").filter(Boolean).length <= 20000);
});

// @req PERF-1
test("old state files are removed", () => {
  const w = new Wit();
  const state = join(w.home, "state");
  mkdirSync(state);
  const [old, fresh] = [join(state, "old.json"), join(state, "new.json")];
  for (const p of [old, fresh]) writeFileSync(p, "{}");
  const then = Date.now() / 1000 - 3 * 86400;
  utimesSync(old, then, then);
  w.tuner();
  assert.ok(!existsSync(old));
  assert.ok(existsSync(fresh));
});
