/** One Cursor conversation (a "composer") and its messages ("bubbles"), as Cursor stores them. */
import { test } from "node:test";
import assert from "node:assert/strict";
import { composerEvents } from "../src/collect/products/cursor/composer.ts";
import type { ParsedEvent } from "../src/collect/products/port.ts";
import { oddContent } from "./products-contract.ts";

const of = <K extends ParsedEvent["type"]>(events: ParsedEvent[], type: K) => events.filter((e): e is Extract<ParsedEvent, { type: K }> => e.type === type);
const C = "c0ffee00-1111-2222-3333-444455556666";
const T0 = 1_784_000_000_000, T1 = T0 + 600_000;
type Json = Record<string, any>;
const composer = (bubbles: Json[], o: Json = {}) => ({
  composer: { _v: 3, composerId: C, name: "Fix login", createdAt: T0, lastUpdatedAt: T1, fullConversationHeadersOnly: bubbles.map((b) => ({ bubbleId: b.bubbleId, type: b.type })), modelConfig: { modelName: "claude-4.5-sonnet" }, ...o },
  bubbles: new Map(bubbles.map((b) => [b.bubbleId, b])),
});
const user = (id: string, text: string, o: Json = {}) => ({ _v: 2, bubbleId: id, type: 1, text, ...o });
const ai = (id: string, o: Json = {}) => ({ _v: 2, bubbleId: id, type: 2, text: "", ...o });
const tool = (name: string, args: object, status: string, result: unknown = "{}") => ({ tool: 15, name, status, rawArgs: JSON.stringify(args), result: typeof result === "string" ? result : JSON.stringify(result) });
const events = (c: { composer: Json; bubbles: Map<string, Json> }) => composerEvents(c.composer, (id) => c.bubbles.get(id));

// @req PROD-7
test("a user message is a prompt; the conversation is a session from its creation to its last update", () => {
  const e = events(composer([user("b1", "fix the login in src/auth.ts", { createdAt: new Date(T0 + 5000).toISOString() }), user("b2", "  ")]));
  assert.deepEqual(of(e, "prompt").map((p) => [p.session, p.at, p.text, p.chars]), [[C, T0 + 5000, "fix the login in src/auth.ts", 28]]);
  assert.deepEqual(of(e, "session").map((s) => s.session), [{ id: C, family: "cursor", startedAt: T0, endedAt: T1 }]);
});

// @req PROD-7
test("a reply with tokens counts, with its own model or the conversation's; a reply with none recorded doesn't", () => {
  const e = events(composer([
    ai("b1", { tokenCount: { inputTokens: 1200, outputTokens: 300 }, createdAt: T0 + 1 }),
    ai("b2", { tokenCount: { inputTokens: 10, outputTokens: 0 }, modelInfo: { modelName: "gpt-5" } }),
    ai("b3", { tokenCount: { inputTokens: 0, outputTokens: 0 } }),
    ai("b4"),
  ]));
  assert.deepEqual(of(e, "usage").map((u) => [u.usage.messageId, u.usage.model, u.usage.input, u.usage.output, u.usage.at]), [
    [`cursor:${C}:b1`, "claude-4.5-sonnet", 1200, 300, T0 + 1],
    [`cursor:${C}:b2`, "gpt-5", 10, 0, T0 + 2],
  ]);
  const none = events(composer([ai("b1", { tokenCount: { inputTokens: 5 } })], { modelConfig: undefined }));
  assert.equal(of(none, "usage")[0]?.usage.model, null);
});

// @req PROD-7 PROD-9
test("a tool it ran is a call to Cursor, or to an MCP server; it settles once done, and edits what it wrote", () => {
  const e = events(composer([
    ai("b1", { toolFormerData: tool("read_file", { target_file: "src/a.ts" }, "completed", { contents: "x".repeat(40) }) }),
    ai("b2", { toolFormerData: tool("edit_file", { target_file: "src/a.ts" }, "completed") }),
    ai("b3", { toolFormerData: tool("search_replace", { file_path: "test/a.test.ts" }, "completed") }),
    ai("b4", { toolFormerData: tool("edit_file", { target_file: "src/b.ts" }, "error", "boom") }),
    ai("b5", { toolFormerData: tool("mcp_github_list_pull_requests", {}, "completed") }),
    ai("b6", { toolFormerData: { name: "write", status: "completed", params: JSON.stringify({ file_path: "src/c.ts" }) } }),
    ai("b7", { toolFormerData: { name: "write", status: "cancelled", rawArgs: "null" } }),
    ai("b8", { toolFormerData: { name: "read_file", status: "loading" } }),
  ]));
  assert.deepEqual(of(e, "call").map((c) => [c.call.toolId, c.call.component]), [
    ["product:cursor", "read_file"], ["product:cursor", "edit_file"], ["product:cursor", "search_replace"], ["product:cursor", "edit_file"],
    ["mcp:github", "list_pull_requests"], ["product:cursor", "write"], ["product:cursor", "write"], ["product:cursor", "read_file"],
  ]);
  assert.deepEqual(of(e, "result").map((r) => [r.callId.split(":").at(-1), r.ok, r.chars]), [
    ["b1", true, '{"contents":"'.length + 42], ["b2", true, 2], ["b3", true, 2], ["b4", false, 4], ["b5", true, 2], ["b6", true, 0], ["b7", false, 0],
  ]);
  assert.deepEqual(of(e, "edit").map((x) => [x.edit.path, "kind" in x.edit]), [["src/a.ts", false], ["test/a.test.ts", false], ["src/c.ts", false]], "arguments in rawArgs or params, unclassified (PROD-9)");
});

// @req PROD-7
test("a terminal command's test run passes or fails; files it writes are edits", () => {
  const run = (id: string, command: string, status: string, result: object) => ai(id, { toolFormerData: tool("run_terminal_cmd", { command }, status, result) });
  const e = events(composer([
    run("t1", "npm test", "completed", { output: "ok", exitCode: 0 }),
    run("t2", "npm test", "completed", { output: "1 failing", exitCode: 1 }),
    run("t3", "pytest", "error", { output: "" }),
    run("w1", "cat > src/x.ts <<EOF\nx\nEOF\ntee src/y.ts < /dev/null", "completed", { output: "" }),
  ]));
  assert.deepEqual(of(e, "testrun").map((r) => [r.run.id.split(":").at(-1), r.run.passed]), [["t1", true], ["t2", false], ["t3", false]]);
  assert.deepEqual(of(e, "result").map((r) => r.ok), [true, false, false, true], "a non-zero exit code failed");
  assert.deepEqual(of(e, "edit").map((x) => [x.edit.id.split(":").at(-1), x.edit.path]), [["w1#0", "src/x.ts"], ["w1#1", "src/y.ts"]], "one edit per file it wrote");
});

// @req PROD-7
test("older conversations keep their messages inline; messages without a time follow the conversation's start in order", () => {
  const c = { composerId: C, conversation: [user("b1", "hi"), ai("b2", { tokenCount: { inputTokens: 3, outputTokens: 4 } })], createdAt: T0 };
  const e = composerEvents(c, () => undefined);
  assert.deepEqual(of(e, "prompt").map((p) => p.at), [T0 + 1]);
  assert.deepEqual(of(e, "usage").map((u) => u.usage.at), [T0 + 2]);
  assert.deepEqual(of(e, "session").map((s) => [s.session.startedAt, s.session.endedAt]), [[T0, T0 + 2]]);
  const undated = composerEvents({ composerId: C, conversation: [user("b1", "hi", { createdAt: T0 + 5 })] }, () => undefined);
  assert.deepEqual(of(undated, "session").map((s) => [s.session.startedAt, s.session.endedAt]), [[T0 + 5, T0 + 5]], "without its own times, the messages' times");
});

// @req PROD-7
test("a message that's missing, or a conversation without an id, a time or messages, gives nothing", () => {
  assert.deepEqual(events(composer([])), []);
  assert.deepEqual(composerEvents({ composerId: C, fullConversationHeadersOnly: [{ bubbleId: "gone" }, null], createdAt: T0 }, () => undefined), []);
  assert.deepEqual(composerEvents({ composerId: C, conversation: [user("b1", "hi")] }, () => undefined), [], "no time to place it at");
  for (const junk of [null, 7, {}, { composerId: 5 }, { composerId: C, createdAt: T0 }]) assert.deepEqual(composerEvents(junk, () => undefined), []);
});

// A conversation with odd content, and then each of its messages with odd content.
const ODD = composer([user("b1", "hi", { createdAt: T0 }), ai("b2", { createdAt: T1, tokenCount: { inputTokens: 3, outputTokens: 4 }, modelInfo: { modelName: "gpt-5" }, toolFormerData: tool("run_terminal_cmd", { command: "npm test" }, "completed", { output: "ok", exitCodeV2: 0 }) })]);
// @req PROD-8 DATA-17
test("Cursor's conversation: a well-formed one with odd content is never thrown on, and never stops the read", oddContent([ODD.composer, { composerId: C, createdAt: T0, conversation: [...ODD.bubbles.values()] }], (c) => composerEvents(c, (id) => ODD.bubbles.get(id)), { family: "cursor" }));
// @req PROD-8 DATA-17
test("Cursor's message: a well-formed one with odd content is never thrown on, and never stops the read", oddContent([...ODD.bubbles.values()], (b) => composerEvents(ODD.composer, (id) => (id === b.bubbleId ? b : ODD.bubbles.get(id))), { family: "cursor" }));
