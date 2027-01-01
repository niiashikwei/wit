/** One Gemini CLI chat file (~/.gemini/tmp/<project hash>/chats/session-*.json), read whole. */
import { test } from "node:test";
import assert from "node:assert/strict";
import { chatEvents } from "../src/collect/products/gemini-cli/chat.ts";
import type { ParsedEvent } from "../src/collect/products/port.ts";
import { oddContent } from "./products-contract.ts";

const T0 = "2026-07-21T09:40:00.000Z", T1 = "2026-07-21T09:41:00.000Z", T2 = "2026-07-21T09:45:00.000Z";
const S = "5a1f0c3e-2b7d-4e55-9a3c-1f2e3d4c5b6a";
const chat = (messages: unknown[], o: object = {}) => ({ sessionId: S, projectHash: "abc", startTime: T0, lastUpdated: T2, messages, ...o });
const user = (content: unknown, o: object = {}) => ({ id: "u1", timestamp: T0, type: "user", content, ...o });
const gemini = (o: object = {}) => ({ id: "g1", timestamp: T1, type: "gemini", content: "", model: "gemini-2.5-pro", ...o });
const reply = (response: object) => [{ functionResponse: { id: "x", name: "x", response } }];
const tool = (id: string, name: string, args: object, status: string, result: unknown, o: object = {}) => ({ id, name, args, status, result, timestamp: T1, ...o });
const of = <K extends ParsedEvent["type"]>(events: ParsedEvent[], type: K) => events.filter((e): e is Extract<ParsedEvent, { type: K }> => e.type === type);

// @req PROD-4
test("a reply's tokens: cached input is counted apart, thoughts are output, tool-use prompts are input", () => {
  const [u] = of(chatEvents(chat([gemini({ tokens: { input: 1200, output: 80, cached: 1000, thoughts: 20, tool: 50, total: 1350 } })])), "usage");
  assert.deepEqual(u?.usage, { session: S, messageId: `gemini:${S}:g1`, at: Date.parse(T1), model: "gemini-2.5-pro", input: 250, output: 100, cacheRead: 1000, cacheWrite: 0, cacheWrite1h: 0, toolId: null });
});

// @req PROD-4
test("a reply without tokens or a model still counts as a reply", () => {
  const [u] = of(chatEvents(chat([gemini({ tokens: null, model: undefined })])), "usage");
  assert.deepEqual([u?.usage.model, u?.usage.input, u?.usage.output], [null, 0, 0]);
  const [v] = of(chatEvents(chat([gemini({ tokens: { input: 10 } })])), "usage");
  assert.deepEqual([v?.usage.input, v?.usage.output, v?.usage.cacheRead], [10, 0, 0]);
});

// @req PROD-4
test("the person's prompts count, as typed: a string, text parts, or what was displayed", () => {
  const prompts = (m: unknown) => of(chatEvents(chat([m])), "prompt").map((p) => p.text);
  assert.deepEqual(prompts(user("fix the login in src/auth.ts")), ["fix the login in src/auth.ts"]);
  assert.deepEqual(prompts(user([{ text: "fix the login" }, { text: " in src/auth.ts" }, { inlineData: {} }])), ["fix the login in src/auth.ts"]);
  assert.deepEqual(prompts(user({ text: "one part" })), ["one part"]);
  assert.deepEqual(prompts(user("@src/auth.ts expanded file text…", { displayContent: "explain @src/auth.ts" })), ["explain @src/auth.ts"]);
  assert.deepEqual(prompts(user("  ")), []);
  assert.deepEqual(prompts(user(42)), []);
  const [p] = of(chatEvents(chat([user("hi there")])), "prompt");
  assert.deepEqual([p?.session, p?.at, p?.chars], [S, Date.parse(T0), 8]);
});

// @req PROD-4
test("a built-in tool is a call to Gemini CLI; an MCP tool is a call to its server, named in its display name", () => {
  const events = chatEvents(chat([gemini({ toolCalls: [
    tool("r1", "read_file", { absolute_path: "/p/src/a.ts" }, "success", reply({ output: "x".repeat(400) })),
    tool("m1", "list_prs", {}, "error", reply({ error: "rate limited" }), { displayName: "list_prs (github MCP Server)" }),
  ] })]));
  assert.deepEqual(of(events, "call").map((c) => [c.call.id, c.call.toolId, c.call.component, c.call.session, c.call.ok]), [
    [`gemini:${S}:r1`, "product:gemini-cli", "read_file", S, null],
    [`gemini:${S}:m1`, "mcp:github", "list_prs", S, null],
  ]);
  assert.deepEqual(of(events, "result").map((r) => [r.callId, r.chars, r.ok]), [[`gemini:${S}:r1`, 400, true], [`gemini:${S}:m1`, 12, false]]);
});

// @req PROD-4
test("a call still running has no result yet; a cancelled one failed", () => {
  const events = chatEvents(chat([gemini({ toolCalls: [tool("a", "glob", {}, "executing", undefined), tool("b", "glob", {}, "cancelled", null)] })]));
  assert.deepEqual(of(events, "call").length, 2);
  assert.deepEqual(of(events, "result").map((r) => [r.callId, r.ok, r.chars]), [[`gemini:${S}:b`, false, 0]]);
});

// @req PROD-4 PROD-9
test("writing or replacing in a file edits it, once it succeeded", () => {
  const events = chatEvents(chat([gemini({ toolCalls: [
    tool("w", "write_file", { file_path: "/p/src/a.ts", content: "x" }, "success", reply({ output: "ok" })),
    tool("e", "replace", { file_path: "/p/test/a.test.ts", old_string: "a", new_string: "b" }, "success", reply({ output: "ok" })),
    tool("f", "replace", { file_path: "/p/src/b.ts" }, "error", reply({ error: "no match" })),
    tool("n", "write_file", {}, "success", reply({ output: "ok" })),
  ] })]));
  // The path as recorded, unclassified: it may be absolute, and only the analysis knows the project (PROD-9).
  assert.deepEqual(of(events, "edit").map((e) => [e.edit.id, e.edit.path, "kind" in e.edit, e.edit.at]), [
    [`gemini:${S}:w`, "/p/src/a.ts", false, Date.parse(T1)],
    [`gemini:${S}:e`, "/p/test/a.test.ts", false, Date.parse(T1)],
  ]);
});

// @req PROD-4
test("a shell command's test run passes or fails by its exit code and output; files it writes are edits", () => {
  const shell = (id: string, command: string, output: string, status = "success") => tool(id, "run_shell_command", { command }, status, reply({ output }));
  const events = chatEvents(chat([gemini({ toolCalls: [
    shell("t1", "npm test", "Command: npm test\nStdout: ok\nExit Code: 0"),
    shell("t2", "npm test", "Command: npm test\nStdout: 1 failing\nExit Code: 1"),
    shell("t3", "pytest", "", "error"),
    shell("w1", "cat > src/x.ts <<EOF\nx\nEOF\ntee src/y.ts < /dev/null", "Exit Code: 0"),
    tool("t4", "run_shell_command", undefined as unknown as object, "success", reply({ output: "" })),
  ] })]));
  assert.deepEqual(of(events, "testrun").map((r) => [r.run.id, r.run.passed]), [[`gemini:${S}:t1`, true], [`gemini:${S}:t2`, false], [`gemini:${S}:t3`, false]]);
  assert.deepEqual(of(events, "result").map((r) => r.ok), [true, false, false, true, true], "a non-zero exit code is a failed call");
  assert.deepEqual(of(events, "edit").map((e) => [e.edit.id, e.edit.path]), [[`gemini:${S}:w1#0`, "src/x.ts"], [`gemini:${S}:w1#1`, "src/y.ts"]], "one edit per file it wrote");
});

// @req PROD-4
test("a result's text: its parts' text, a response's output or error, or the response itself", () => {
  const chars = (result: unknown) => of(chatEvents(chat([gemini({ toolCalls: [tool("x", "glob", {}, "success", result)] })])), "result")[0]?.chars;
  assert.equal(chars("plain"), 5);
  assert.equal(chars([{ text: "abc" }, "de"]), 5);
  assert.equal(chars(reply({ files: [1] })), '{"files":[1]}'.length);
  assert.equal(chars([{ functionResponse: {} }, { inlineData: {} }, 7]), 0);
});

// @req PROD-4
test("the session runs from the chat's start to its last update; info and error lines are not events", () => {
  const events = chatEvents(chat([{ id: "i", timestamp: T1, type: "info", content: "Switched model" }, user("go")]));
  assert.deepEqual(of(events, "session").map((s) => s.session), [{ id: S, family: "gemini-cli", startedAt: Date.parse(T0), endedAt: Date.parse(T2) }]);
  assert.equal(events.length, 2);
});

// @req PROD-4 PROD-8
test("a reply whose tool calls hold something that is not a call still gives its tokens and its other calls", () => {
  const e = chatEvents(chat([gemini({ tokens: { input: 10, output: 2 }, toolCalls: [null, 7, "x", undefined, [], tool("c1", "read_file", {}, "success", "ok")] })]));
  assert.deepEqual(of(e, "usage").map((u) => u.usage.input), [10]);
  assert.deepEqual(of(e, "call").map((c) => c.call.id), [`gemini:${S}:c1`]);
});

// @req PROD-4
test("junk gives nothing", () => {
  for (const junk of [null, 42, "x", [], {}, { sessionId: S }, { sessionId: S, messages: "x" }, chat([null, 7, { type: "user" }, user("hi", { timestamp: "never" })])]) {
    assert.deepEqual(chatEvents(junk), [], JSON.stringify(junk));
  }
  const noTimes = chatEvents(chat([user("hi")], { startTime: undefined, lastUpdated: "bad" }));
  assert.deepEqual(of(noTimes, "session").map((s) => [s.session.startedAt, s.session.endedAt]), [[Date.parse(T0), Date.parse(T0)]], "falls back to the messages' times");
});

// @req PROD-8 DATA-17
test("Gemini CLI's chat: a well-formed chat with odd content is never thrown on, and never stops the read", oddContent([chat([user([{ text: "hi" }]), gemini({ tokens: { input: 10, output: 2, cached: 1, thoughts: 1, tool: 0 }, toolCalls: [tool("c", "run_shell_command", { command: "npm test" }, "success", reply({ output: "Exit Code: 0" }), { displayName: "Shell" }), tool("w", "write_file", { file_path: "a.ts" }, "success", "ok")] })])], chatEvents, { family: "gemini-cli" }));
