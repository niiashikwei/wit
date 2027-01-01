// Branches the merged coverage report hides: each is taken by exactly one test here.
import assert from "node:assert/strict";
import { chmodSync, mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { agentDefs } from "../src/collect/agentDefs.ts";
import { inventory } from "../src/collect/inventory.ts";
import { parseEventLine, parseHookRunLine, parseTranscriptLine, type Parsed } from "../src/collect/parse.ts";
import { ingestReports } from "../src/collect/testreports.ts";
import { apply } from "../src/collect/write.ts";
import { DEFAULTS } from "../src/core/config.ts";
import { openStore } from "../src/core/store.ts";
import { tmp } from "./sdlc-helpers.ts";

const TS = "2026-11-26T18:00:00.000Z";
const attach = (attachment: Record<string, unknown>) =>
  JSON.stringify({ type: "attachment", sessionId: "s1", timestamp: TS, uuid: "u1", attachment });
const put = (root: string, path: string, text: string) => {
  mkdirSync(join(root, path, ".."), { recursive: true });
  writeFileSync(join(root, path), text);
};

// @req ACT-4
test("a plugin whose plugin.json has no name is named by its folder", () => {
  const home = tmp();
  const plug = join(tmp(), "folder-name");
  put(plug, ".claude-plugin/plugin.json", "{}");
  put(plug, "agents/scout.md", "---\nmodel: haiku\n---\n");
  put(home, "plugins/installed_plugins.json", JSON.stringify({ plugins: { "x@y": [{ installPath: plug }] } }));
  assert.deepEqual(agentDefs(tmp(), home).map((d) => d.name), ["folder-name:scout"]);
});

// @req INV-2
test("hook settings of the wrong shape are skipped, and a hook with no command or type is 'other hook'", () => {
  const root = tmp();
  const home = tmp();
  put(root, ".claude/settings.json", JSON.stringify({
    hooks: {
      Stop: "not a list",
      PreToolUse: [{ hooks: "not a list" }],
      PostToolUse: [{ matcher: "Bash", hooks: [{}, { type: "prompt" }] }],
    },
  }));
  const inv = inventory(root, home);
  assert.deepEqual(inv.hookOrder.Stop ?? [], []);
  assert.deepEqual(inv.hookOrder.PreToolUse ?? [], []);
  assert.deepEqual(inv.hookOrder.PostToolUse!.map((s) => s.name), ["other hook", "prompt hook"]);
});

// @req DATA-1 PROD-8
test("a hook record whose command or output is not text is named by its event, never thrown on", () => {
  for (const command of [42, ["a.sh"], { text: null }]) {
    const r = parseTranscriptLine(attach({ type: "hook_success", hookName: "PreToolUse:Bash", command, exitCode: 0 })).runs[0]!;
    assert.equal(r.name, "PreToolUse:Bash", JSON.stringify(command));
  }
  for (const stderr of [42, ["[b.sh]: failed"], { text: null }]) {
    const r = parseTranscriptLine(attach({ type: "hook_non_blocking_error", hookName: "PostToolUse:Edit", stderr, exitCode: 1 })).runs[0]!;
    assert.equal(r.name, "PostToolUse:Edit", JSON.stringify(stderr));
  }
});

// @req DATA-2 PROD-8
test("a hook log line whose branch, rule or call id is not text is read without it, as a line that can be stored", () => {
  const at = "2026-12-01T10:00:00.000Z";
  for (const odd of [{}, ["main"], 7, true]) {
    assert.equal(parseEventLine(JSON.stringify({ ts: at, hook: "branch-guard", type: "block", branch: odd }))!.branch, null, JSON.stringify(odd));
    const r = parseHookRunLine(JSON.stringify({ ts: at, script: "guard.sh", ms: 5, event: "PreToolUse", session: "s1", tool_use_id: odd, rule: odd }))!;
    assert.deepEqual([r.toolUseId, r.rule, r.id], [null, null, `hook:s1:PreToolUse:guard.sh:${Date.parse(at)}`], JSON.stringify(odd));
  }
  assert.equal(parseEventLine(JSON.stringify({ ts: at, hook: "branch-guard", type: "block", branch: "main" }))!.branch, "main");
  const r = parseHookRunLine(JSON.stringify({ ts: at, script: "guard.sh", ms: 5, event: "PreToolUse", session: "s1", tool_use_id: "t1", rule: "branch-guard" }))!;
  assert.deepEqual([r.toolUseId, r.rule, r.id], ["t1", "branch-guard", "hook:t1:PreToolUse:guard.sh"]);
});

// @req DATA-2
test("a hook record with no name, event or call id falls back to the line's uuid and 'hook'", () => {
  const r = parseTranscriptLine(attach({ type: "hook_success", command: "bash x.sh", exitCode: 0 })).runs[0]!;
  assert.equal(r.detail, "hook");
  assert.equal(r.id, "hook:u1:hook:x");
  assert.equal(r.toolUseId, null);
});

// @req DATA-2
test("a prompt hook's context with no call id is keyed by the line's uuid", () => {
  const r = parseTranscriptLine(attach({ type: "hook_additional_context", hookEvent: "UserPromptSubmit", content: "use skill x" })).runs[0]!;
  assert.equal(r.id, "hint:u1");
  assert.equal(r.kind, "hint");
});

// @req DATA-2
test("added context from a hook on another event is not a run of its own", () => {
  const p = parseTranscriptLine(attach({ type: "hook_additional_context", hookEvent: "PreToolUse", hookName: "PreToolUse:Bash", content: "x" }));
  assert.deepEqual(p.runs, []);
});

// @req DATA-2
test("a non-blocking hook error, and a non-zero exit, are errors", () => {
  const a = parseTranscriptLine(attach({ type: "hook_non_blocking_error", hookEvent: "Stop", command: "bash a.sh", stderr: "bad" })).runs[0]!;
  const b = parseTranscriptLine(attach({ type: "hook_success", hookEvent: "Stop", command: "bash b.sh", exitCode: 2 })).runs[0]!;
  assert.equal(a.outcome, "error");
  assert.equal(b.outcome, "error");
});

// @req DATA-8
test("a tool result that says the person turned the call down is counted as a denial", () => {
  const line = JSON.stringify({
    type: "user", sessionId: "s1", timestamp: TS,
    message: { content: [{ type: "tool_result", tool_use_id: "t1", is_error: true, content: "The user doesn't want to proceed with this tool use." }] },
  });
  assert.deepEqual(parseTranscriptLine(line).marks, [{ session: "s1", at: Date.parse(TS), type: "denied" }]);
});

// @req DATA-5
test("a package.json with no workspaces falls back to the usual package folders", () => {
  const root = tmp();
  put(root, "package.json", "{}");
  put(root, "packages/a/junit.xml", '<testsuite><testcase name="t"/></testsuite>');
  const db = openStore(":memory:");
  assert.equal(ingestReports(db, root, { ...DEFAULTS }), 1);
  assert.equal((db.prepare("select path from test_reports").get() as { path: string }).path, "packages/a/junit.xml");
});

// @req DATA-5
test("a report that cannot be read is skipped", { skip: process.getuid?.() === 0 }, () => {
  const root = tmp();
  put(root, "junit.xml", '<testsuite><testcase name="t"/></testsuite>');
  chmodSync(join(root, "junit.xml"), 0);
  const db = openStore(":memory:");
  assert.equal(ingestReports(db, root, { ...DEFAULTS }), 0);
  chmodSync(join(root, "junit.xml"), 0o644);
});

const parsed = (over: Partial<Parsed>): Parsed => ({ ...parseTranscriptLine("{}"), ...over });

// @req DATA-1
test("a reply with no line time is stored at 0", () => {
  const db = openStore(":memory:");
  const u = parseTranscriptLine(JSON.stringify({
    type: "assistant", sessionId: "s1", timestamp: TS,
    message: { id: "m1", model: "claude-opus-5-5", usage: { input_tokens: 1, output_tokens: 1 }, content: [] },
  })).usage;
  apply(db, parsed({ usage: u, at: null }));
  assert.equal((db.prepare("select at from usage").get() as { at: number }).at, 0);
});

// @req DATA-1
test("a stop notice with no call or task id ends no background work", () => {
  const db = openStore(":memory:");
  db.prepare("insert into bg (tool_use_id, session, kind, started_at) values ('t1', 's1', 'command', 1)").run();
  apply(db, parsed({ notices: [{ session: "s1", at: 5, taskId: null, toolUseId: null, status: "completed", summary: null, event: null }] }));
  assert.equal((db.prepare("select ended_at from bg").get() as { ended_at: number | null }).ended_at, null);
});
