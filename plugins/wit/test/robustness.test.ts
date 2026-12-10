// Hooks never break a session (HOOK-6).
import assert from "node:assert/strict";
import { chmodSync, mkdirSync, readdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { HOOK, type Json, Wit } from "./hooks-helpers.ts";

const EVENTS = ["session_start", "pre_read", "pre_bash", "post_tool", "pre_compact", "user_prompt", "session_end", "snapshot"];

function assertSilentSuccess(w: Wit, stdin: string, env: Json = {}, event?: string) {
  for (const ev of event ? [event] : EVENTS) {
    const r = w.run(HOOK, [ev], { stdin, env, check: false });
    assert.equal(r.status, 0, `${ev}: ${r.stderr}`);
    assert.equal(r.stderr, "", ev);
  }
}

// @req HOOK-6
test("malformed and empty input exit 0 silently", () => {
  const w = new Wit();
  for (const stdin of ["", "not json", "[]", "null", '{"tool_input": "string"}', '{"tool_input": null}']) assertSilentSuccess(w, stdin);
});

// @req HOOK-6
test("an unknown event exits 0 silently", () => {
  const w = new Wit();
  assertSilentSuccess(w, "{}", {}, "bogus_event");
  assertSilentSuccess(w, "{}", {}, "constructor");
  assert.equal(w.run(HOOK, [], { stdin: "{}" }).stdout, "");
});

// @req HOOK-6
test("an unwritable data folder exits 0 silently", () => {
  const w = new Wit();
  const blocker = join(w.work, "afile");
  writeFileSync(blocker, "x");
  const stdin = JSON.stringify({ session_id: "s", cwd: w.work, tool_name: "Read", tool_input: { file_path: w.big } });
  assertSilentSuccess(w, stdin, { WIT_HOME: join(blocker, "wit"), WIT_GUARD: "nudge" });
});

// @req HOOK-6
test("corrupt tuning and state exit 0 silently", () => {
  const w = new Wit();
  writeFileSync(join(w.home, "tuning.json"), "{corrupt");
  mkdirSync(join(w.home, "state"));
  w.env.WIT_GUARD = "nudge";
  w.read(w.big); // creates state for this session...
  for (const name of readdirSync(join(w.home, "state"))) writeFileSync(join(w.home, "state", name), "[]"); // ...then the old list format
  assertSilentSuccess(w, JSON.stringify({ session_id: "s1", tool_input: { file_path: w.big } }), {}, "pre_read");
  w.tuner();
  writeFileSync(join(w.home, "tuning.json"), "[]"); // not an object at all
  assertSilentSuccess(w, "{}");
});

// @req HOOK-6
test("an unreadable file exits 0 silently", () => {
  const w = new Wit();
  const p = w.makeFile("locked.py", 3000);
  chmodSync(p, 0);
  try {
    assertSilentSuccess(w, JSON.stringify({ session_id: "s", tool_input: { file_path: p } }), {}, "pre_read");
  } finally {
    chmodSync(p, 0o600);
  }
});
