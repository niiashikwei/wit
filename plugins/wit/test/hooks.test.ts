// Context shaping: session brief, read guard, bash hints (HOOK-1, HOOK-2, HOOK-3, HOOK-4, HOOK-5).
import assert from "node:assert/strict";
import { join } from "node:path";
import { test } from "node:test";
import { Wit } from "./hooks-helpers.ts";

const start = (w: Wit) => w.hook("session_start", { session_id: "s1", cwd: w.work })!.hookSpecificOutput;

const nudging = () => {
  const w = new Wit();
  w.env.WIT_GUARD = "nudge";
  return w;
};

const bash = (w: Wit, cmd: string) => w.hook("pre_bash", { session_id: "s1", tool_input: { command: cmd } });

// @req HOOK-1
test("session start injects a short brief", () => {
  const out = start(new Wit());
  assert.equal(out.hookEventName, "SessionStart");
  assert.match(out.additionalContext, /Token etiquette/);
  assert.ok(out.additionalContext.length <= 1200);
});

// @req HOOK-1
test("session start includes at most three learned tips", () => {
  const w = new Wit();
  w.setTuning({ tips: [0, 1, 2, 3, 4, 5].map((i) => `tip ${i}`) });
  const ctx = start(w).additionalContext;
  assert.match(ctx, /Learned: tip 2/);
  assert.doesNotMatch(ctx, /tip 3/);
});

// @req HOOK-1
test("session start warns on an oversized CLAUDE.md", () => {
  const w = new Wit();
  w.makeFile("CLAUDE.md", 250, "rule\n");
  assert.match(start(w).additionalContext, /CLAUDE.md is 250 lines/);
  w.makeFile("CLAUDE.md", 50, "rule\n");
  assert.doesNotMatch(start(w).additionalContext, /CLAUDE.md is/);
});

// @req HOOK-2
test("a small file passes the read guard silently", () => {
  const w = new Wit();
  assert.equal(w.read(w.small), null);
});

// @req HOOK-2
test("a ranged read of a big file passes silently", () => {
  const w = new Wit();
  assert.equal(w.read(w.big, "s1", { offset: 1, limit: 50 }), null);
  assert.equal(w.read(w.big, "s1", { limit: 50 }), null);
});

// @req HOOK-2
test("the read guard triggers just above its line threshold", () => {
  const w = new Wit();
  assert.equal(w.read(w.makeFile("at.py", 800)), null);
  assert.notEqual(w.read(w.makeFile("over.py", 801)), null);
});

// @req HOOK-2
test("binary and notebook files are not guarded", () => {
  const w = new Wit();
  for (const ext of [".ipynb", ".pdf", ".png"]) assert.equal(w.read(w.makeFile(`big${ext}`, 3000)), null);
});

// @req HOOK-2 HOOK-4
test("warn is the default guard mode and never denies", () => {
  const w = new Wit();
  const out = w.read(w.big)!.hookSpecificOutput;
  assert.ok(!("permissionDecision" in out));
  assert.match(out.additionalContext, /3000 lines/);
});

// @req HOOK-2 HOOK-6
test("a missing file and a read without a path pass", () => {
  const w = new Wit();
  assert.equal(w.read(join(w.work, "nope.py")), null);
  assert.equal(w.hook("pre_read", { session_id: "s1", tool_input: {} }), null);
});

// @req HOOK-3
test("nudge denies the first full read, then always allows it", () => {
  const w = nudging();
  const first = w.read(w.big)!.hookSpecificOutput;
  assert.equal(first.permissionDecision, "deny");
  assert.match(first.permissionDecisionReason, /request the same Read again/);
  for (let i = 0; i < 3; i++) assert.equal(w.read(w.big), null);
});

// @req HOOK-3
test("nudges are scoped per session and per file", () => {
  const w = nudging();
  const other = w.makeFile("other.py", 3000);
  assert.notEqual(w.read(w.big, "a"), null);
  assert.notEqual(w.read(other, "a"), null);
  assert.notEqual(w.read(w.big, "b"), null);
});

// @req HOOK-3
test("nudge logs deny and override outcomes", () => {
  const w = nudging();
  w.read(w.big);
  w.read(w.big);
  assert.deepEqual(
    w.events().filter((e) => e.e === "guard").map((e) => e.d),
    ["deny", "override"],
  );
});

// @req HOOK-4
test("WIT_GUARD=off disables the read guard", () => {
  const w = new Wit();
  assert.equal(w.hook("pre_read", { session_id: "s1", tool_input: { file_path: w.big } }, { WIT_GUARD: "off" }), null);
});

// @req HOOK-4
test("tuning.json sets the guard mode and WIT_GUARD overrides it", () => {
  const w = new Wit();
  w.setTuning({ read_guard: { mode: "nudge" } });
  assert.equal(w.read(w.big, "x")!.hookSpecificOutput.permissionDecision, "deny");
  const out = w.hook("pre_read", { session_id: "y", tool_input: { file_path: w.big } }, { WIT_GUARD: "warn" })!;
  assert.ok(!("permissionDecision" in out.hookSpecificOutput));
});

// @req HOOK-4
test("the tuned line threshold is respected", () => {
  const w = new Wit();
  w.setTuning({ read_guard: { max_lines: 5000 } });
  assert.equal(w.read(w.big), null);
});

// @req HOOK-5
test("bash hints come only for a learned noisy family", () => {
  const w = new Wit();
  w.setTuning({ bash: { noisy_families: { pytest: 48000 } } });
  const out = bash(w, "pytest tests/")!.hookSpecificOutput;
  assert.ok(!("permissionDecision" in out));
  assert.match(out.additionalContext, /~48KB/);
  assert.equal(bash(w, "ls -la"), null);
});

// @req HOOK-5
test("no bash hint when the output is already limited", () => {
  const w = new Wit();
  w.setTuning({ bash: { noisy_families: { pytest: 48000 } } });
  for (const cmd of ["pytest -q tests", "pytest tests | tail -n 20", "pytest tests | head"]) assert.equal(bash(w, cmd), null, cmd);
});

// @req HOOK-5
test("command families skip env assignments and know subcommands", () => {
  const w = new Wit();
  w.setTuning({ bash: { noisy_families: { "npm test": 30000 } } });
  assert.notEqual(bash(w, "CI=1 npm test"), null);
  assert.equal(bash(w, "npm install"), null);
});
