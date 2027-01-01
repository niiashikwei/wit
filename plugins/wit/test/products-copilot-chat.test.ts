/** One Copilot chat session in VS Code (workspaceStorage/<hash>/chatSessions/<id>.json), read whole. */
import { test } from "node:test";
import assert from "node:assert/strict";
import { chatEvents } from "../src/collect/products/copilot/chat.ts";
import type { ParsedEvent } from "../src/collect/products/port.ts";
import { oddContent } from "./products-contract.ts";

const of = <K extends ParsedEvent["type"]>(events: ParsedEvent[], type: K) => events.filter((e): e is Extract<ParsedEvent, { type: K }> => e.type === type);
const S = "4d28ebb7-67c4-438b-ae44-e33b36b1617c";
const T0 = 1_784_000_000_000, T1 = T0 + 60_000;
const session = (requests: unknown[], o: object = {}) => ({ version: 3, sessionId: S, creationDate: T0, lastMessageDate: T1, requests, ...o });
const request = (text: string, response: unknown[] = [], o: object = {}) => ({ requestId: `request_${text.length}`, message: { text, parts: [{ kind: "text", text }] }, response, result: {}, timestamp: T0, modelId: "copilot/claude-sonnet-4", ...o });
const tool = (toolId: string, o: object = {}) => ({ kind: "toolInvocationSerialized", toolId, toolCallId: `call-${toolId}`, invocationMessage: "Running", isConfirmed: true, isComplete: true, ...o });
const edit = (path: string) => ({ kind: "textEditGroup", uri: { $mid: 1, fsPath: path, path, scheme: "file" }, edits: [[]], done: true });

// @req PROD-6
test("each request is a prompt at its time; the session runs from its creation to its last message", () => {
  const events = chatEvents(session([request("fix the login in src/auth.ts"), request("/explain this", [], { timestamp: T1 })]));
  assert.deepEqual(of(events, "prompt").map((p) => [p.session, p.at, p.text, p.chars]), [[S, T0, "fix the login in src/auth.ts", 28], [S, T1, "/explain this", 13]]);
  assert.deepEqual(of(events, "session").map((s) => s.session), [{ id: S, family: "copilot", startedAt: T0, endedAt: T1 }]);
});

// @req PROD-6
test("Copilot records no tokens, so a request gives no reply to count", () => {
  assert.deepEqual(of(chatEvents(session([request("hi", [{ value: "Hello" }])])), "usage"), []);
});

// @req PROD-6
test("a tool it ran is a call to Copilot, or to an MCP server for mcp_<server>_<tool>; it settles once complete", () => {
  const events = chatEvents(session([request("go", [
    tool("copilot_readFile"),
    tool("mcp_github_list_pull_requests"),
    tool("copilot_runInTerminal", { isConfirmed: false }),
    tool("copilot_findFiles", { isComplete: false }),
    tool("copilot_searchCodebase", { resultDetails: { isError: true } }),
  ])]));
  assert.deepEqual(of(events, "call").map((c) => [c.call.id, c.call.toolId, c.call.component, c.call.ok]), [
    [`copilot:${S}:call-copilot_readFile`, "product:copilot", "copilot_readFile", null],
    [`copilot:${S}:call-mcp_github_list_pull_requests`, "mcp:github", "list_pull_requests", null],
    [`copilot:${S}:call-copilot_runInTerminal`, "product:copilot", "copilot_runInTerminal", null],
    [`copilot:${S}:call-copilot_findFiles`, "product:copilot", "copilot_findFiles", null],
    [`copilot:${S}:call-copilot_searchCodebase`, "product:copilot", "copilot_searchCodebase", null],
  ]);
  assert.deepEqual(of(events, "result").map((r) => [r.callId.split(":").at(-1), r.ok]), [["call-copilot_readFile", true], ["call-mcp_github_list_pull_requests", true], ["call-copilot_runInTerminal", false], ["call-copilot_searchCodebase", false]]);
  const times = of(events, "call").map((c) => c.call.at);
  assert.deepEqual(times, [T0 + 1, T0 + 2, T0 + 3, T0 + 4, T0 + 5], "in order, after the prompt");
});

// @req PROD-6 PROD-9
test("an edit group edits its file", () => {
  const events = chatEvents(session([request("go", [edit("/p/src/a.ts"), { kind: "textEditGroup", uri: { path: "/p/test/a.test.ts" } }, { kind: "textEditGroup" }])]));
  // The path as recorded, unclassified: it may be absolute, and only the analysis knows the project (PROD-9).
  assert.deepEqual(of(events, "edit").map((e) => [e.edit.id, e.edit.path, "kind" in e.edit]), [[`copilot:${S}:request_2:0`, "/p/src/a.ts", false], [`copilot:${S}:request_2:1`, "/p/test/a.test.ts", false]]);
});

// @req PROD-6
test("a request without a time, or with no text, is skipped; a session with nothing in it, and junk, give nothing", () => {
  for (const junk of [null, 7, [], {}, { sessionId: S }, { sessionId: S, requests: {} }, session([null, request("hi", [], { timestamp: "x" }), request("   "), request("x", [], { message: undefined })])]) {
    assert.deepEqual(chatEvents(junk), [], JSON.stringify(junk));
  }
  const odd = chatEvents(session([request("hi", "not a list" as unknown as unknown[], { message: { text: "hi" } }), request("yo", [null, 3, { kind: "markdownContent" }])], { creationDate: undefined, lastMessageDate: undefined }));
  assert.deepEqual(of(odd, "prompt").length, 2);
  assert.deepEqual(of(odd, "session").map((s) => [s.session.startedAt, s.session.endedAt]), [[T0, T0]], "falls back to the requests' times");
});

// @req PROD-8 DATA-17
test("Copilot's chat: a well-formed session with odd content is never thrown on, and never stops the read", oddContent([session([request("hi", [tool("copilot_readFile", { invocationMessage: { value: "x" } }), tool("mcp_github_get_issue"), edit("/p/a.ts")], { result: { metadata: { toolCallRounds: [{ toolCalls: [{ id: "t", name: "x", arguments: "{}" }] }], promptTokens: 3, outputTokens: 4 }, timings: { totalElapsed: 5 } } })])], chatEvents, { family: "copilot" }));
