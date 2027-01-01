// Context shaping: session brief, read guard, bash hints (HOOK-1, HOOK-2, HOOK-3, HOOK-4, HOOK-5).
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, utimesSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { HOOK, type Json, Wit } from "./hooks-helpers.ts";

const start = (w: Wit) => w.hook("session_start", { session_id: "s1", cwd: w.work })!.hookSpecificOutput;

const nudging = () => {
  const w = new Wit();
  w.env.WIT_GUARD = "nudge";
  return w;
};

/** Session s1's state file; the hooks run here make it when there is none yet. */
function stateFile(w: Wit) {
  const dir = join(w.home, "state");
  if (!existsSync(dir)) w.read(w.makeFile("first.py", 3000));
  return join(dir, readdirSync(dir)[0]!);
}
/** Session s1's state lock, as another hook left it `age` seconds ago (below zero: it stays held however slow this machine is). */
function lock(w: Wit, age: number) {
  const path = stateFile(w).replace(/json$/, "lock");
  writeFileSync(path, "");
  const at = Date.now() / 1000 - age;
  utimesSync(path, at, at);
  return path;
}
const HELD = -3600;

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

// @req HOOK-3
test("while another hook holds the session's state, the guard allows the read and records no denial", () => {
  const w = nudging();
  const held = lock(w, HELD);
  const before = readFileSync(stateFile(w), "utf8");
  assert.equal(w.read(w.big), null, "a denial that can't be recorded would be repeated");
  assert.equal(readFileSync(stateFile(w), "utf8"), before);
  assert.deepEqual(w.events().filter((e) => e.e === "guard").map((e) => e.d), ["deny"], "only the first file's, from before");
  assert.ok(existsSync(held), "the other hook's lock is left alone");
});

// @req HOOK-3
test("a lock a crashed hook left behind is taken over, and every hook that changes the state lets it go", () => {
  const w = nudging();
  w.env.WIT_MODEL_HINT = "on";
  w.setTuning({ bash: { noisy_families: { pytest: 48000 } } });
  mkdirSync(join(w.home, "practices"), { recursive: true });
  writeFileSync(join(w.home, "practices", "state.json"), JSON.stringify({ tdd: { on: true, since: 1 } }));
  lock(w, 60);
  assert.equal(w.read(w.big)!.hookSpecificOutput.permissionDecision, "deny");
  const only = (what: string) => assert.deepEqual(readdirSync(join(w.home, "state")).filter((f) => !/^[0-9a-f]{12}\.json$/.test(f)), [], what);
  only("pre_read");
  bash(w, "pytest");
  only("pre_bash");
  w.post("Bash", { command: "pytest -q" }, "ok");
  only("post_tool");
  w.hook("session_start", { session_id: "s1", cwd: w.work, model: "claude-opus-5-5" });
  only("session_start");
  w.hook("user_prompt", { session_id: "s1", prompt: "fix the failing test" });
  only("user_prompt");
  const s = JSON.parse(readFileSync(stateFile(w), "utf8"));
  assert.deepEqual([Object.keys(s.denied).length, s.bash_warn, s.saved > 0, s.model, Object.keys(s.arms)], [2, {}, true, "claude-opus-5-5", ["tdd"]], "each hook's change is kept");
});

// @req HOOK-3
test("a file nudged once and then read in part is not denied again", () => {
  const w = nudging();
  assert.notEqual(w.read(w.big), null);
  w.post("Read", { file_path: w.big, offset: 1, limit: 10 }, "y");
  assert.equal(w.read(w.big), null, "the session's first full read was already denied");
});

// @req HOOK-3 TUNE-1
test("only the retry of a denied read is logged as an override, not a full read after the nudge was followed", () => {
  const w = nudging();
  const outcomes = () => w.events().filter((e) => e.e === "guard").map((e) => e.d);
  w.read(w.big);
  w.post("Read", { file_path: w.big, offset: 1, limit: 10 }, "y");
  w.read(w.big);
  assert.deepEqual(outcomes(), ["deny"], "the tuner would loosen the guard for a nudge that worked");
  const other = w.makeFile("other.py", 3000);
  for (let i = 0; i < 3; i++) w.read(other);
  assert.deepEqual(outcomes(), ["deny", "deny", "override"], "one nudge is overridden once at most");
});

// @req HOOK-3
test("eight large files read at once are each denied at most once: every retry is allowed", async () => {
  const start = (w: Wit, event: string, payload: Json) =>
    new Promise<string>((done) => {
      const child = spawn(process.execPath, [HOOK, event], { env: w.env as NodeJS.ProcessEnv, stdio: ["pipe", "pipe", "ignore"] });
      let out = "";
      child.stdout.on("data", (d) => (out += d));
      child.on("close", () => done(out));
      child.stdin.end(JSON.stringify({ session_id: "s1", ...payload }));
    });
  // Extra evidence that the lock holds between real processes; the tests above are the proof.
  for (let round = 0; round < 3; round++) {
    const w = nudging();
    w.env.WIT_MODEL_HINT = "on"; // so that every post_tool changes the state too
    w.hook("pre_compact", {}); // the salt, as a session's start makes it
    const files = Array.from({ length: 8 }, (_, i) => w.makeFile(`big${i}.py`, 3000));
    const reads = () => files.map((file_path) => start(w, "pre_read", { tool_input: { file_path } }));
    const posts = files.map(() => start(w, "post_tool", { tool_name: "Grep", tool_input: {}, tool_response: "y", model: "claude-opus-5-5" }));
    const first = (await Promise.all([...reads(), ...posts])).slice(0, 8);
    const retried = await Promise.all(reads());
    assert.deepEqual(files.filter((_, i) => first[i]!.includes('"deny"') && retried[i]!.includes('"deny"')), [], `round ${round}`);
  }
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

// @req HOOK-5 SAVE-1
test("a bash hint is given even while another hook holds the session's state; only its saving goes uncounted", () => {
  const w = nudging();
  w.setTuning({ bash: { noisy_families: { pytest: 48000 } } });
  const held = lock(w, HELD);
  assert.match(bash(w, "pytest")!.hookSpecificOutput.additionalContext, /~48KB/);
  rmSync(held);
  w.post("Bash", { command: "pytest -q" }, "ok");
  assert.deepEqual(w.events().filter((e) => e.e === "saved"), []);
});
