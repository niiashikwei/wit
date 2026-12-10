// Wit's own hooks switched off for a project (PRAC-27): the hook reads .claude/wit.json's
// disabled_hooks and does nothing, silently, for a hook listed there.
import assert from "node:assert/strict";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { disabledHere } from "../src/hooks/handlers.ts";
import { tempDir, Wit } from "./hooks-helpers.ts";

const project = (disabled: unknown) => {
  const root = tempDir("wit-items-hook-");
  mkdirSync(join(root, ".claude"), { recursive: true });
  writeFileSync(join(root, ".claude", "wit.json"), JSON.stringify({ disabled_hooks: disabled }));
  return root;
};

// @req PRAC-27
test("a hook listed in disabled_hooks skips: it logs nothing and says nothing", () => {
  const w = new Wit();
  const root = project(["user_prompt"]);
  assert.equal(w.hook("user_prompt", { session_id: "s1", prompt: "hello there", cwd: root }, { CLAUDE_PROJECT_DIR: root }), null);
  assert.deepEqual(w.events(), []);
  w.hook("pre_compact", { session_id: "s1", trigger: "auto", cwd: root }, { CLAUDE_PROJECT_DIR: root });
  assert.deepEqual(w.events().map((e) => e.e), ["compact"], "one not listed still runs");
  w.hook("user_prompt", { session_id: "s1", prompt: "hello there", cwd: root }, { CLAUDE_PROJECT_DIR: undefined });
  assert.deepEqual(w.events().map((e) => e.e), ["compact"], "the project is the event's cwd when Claude Code doesn't say");
});

// @req PRAC-27
test("disabledHere: the project's list, read from CLAUDE_PROJECT_DIR or the event's cwd; anything odd means run", () => {
  const root = project(["snapshot", 3]);
  const prev = process.env.CLAUDE_PROJECT_DIR;
  try {
    delete process.env.CLAUDE_PROJECT_DIR;
    assert.equal(disabledHere("snapshot", { cwd: root }), true);
    assert.equal(disabledHere("post_tool", { cwd: root }), false);
    assert.equal(disabledHere("snapshot", {}), false, "no project");
    assert.equal(disabledHere("snapshot", { cwd: tempDir("wit-none-") }), false, "no wit.json");
    assert.equal(disabledHere("snapshot", { cwd: project("snapshot") }), false, "not a list");
    process.env.CLAUDE_PROJECT_DIR = root;
    assert.equal(disabledHere("snapshot", { cwd: "/nowhere" }), true);
  } finally {
    if (prev === undefined) delete process.env.CLAUDE_PROJECT_DIR;
    else process.env.CLAUDE_PROJECT_DIR = prev;
  }
});
