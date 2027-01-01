/** Codex rollouts, line by line: replies' tokens, prompts, tool calls, edits and test runs. */
import { test } from "node:test";
import assert from "node:assert/strict";
import { createRolloutParser } from "../src/collect/products/codex/rollout.ts";
import type { ParsedEvent } from "../src/collect/products/port.ts";
import { oddContent } from "./products-contract.ts";

const T = "2026-07-21T09:40:00.000Z";
const AT = Date.parse(T);
const line = (type: string, payload: Record<string, unknown>, timestamp = T) => JSON.stringify({ timestamp, type, payload });
const tokens = (total: number, last: Record<string, number>) =>
  line("event_msg", { type: "token_count", info: { last_token_usage: { cached_input_tokens: 0, cache_write_input_tokens: 0, reasoning_output_tokens: 0, ...last }, total_token_usage: { total_tokens: total } } });
const of = <K extends ParsedEvent["type"]>(events: ParsedEvent[], type: K) => events.filter((e): e is Extract<ParsedEvent, { type: K }> => e.type === type);

// @req PROD-3
test("a reply's tokens: cached input is counted apart, reasoning is output, and the model is the turn's", () => {
  const p = createRolloutParser({ session: "s1", model: "gpt-5.6-sol" });
  const first = p.parse(tokens(1500, { input_tokens: 1200, cached_input_tokens: 1000, cache_write_input_tokens: 100, output_tokens: 300, reasoning_output_tokens: 200 }));
  assert.deepEqual(of(first, "usage").map((e) => e.usage), [
    { session: "s1", messageId: "codex:s1:1500", at: AT, model: "gpt-5.6-sol", input: 100, output: 300, cacheRead: 1000, cacheWrite: 100, cacheWrite1h: 0, toolId: null },
  ]);
  assert.deepEqual(of(first, "session").map((e) => e.session), [{ id: "s1", family: "codex", startedAt: AT, endedAt: AT }]);

  p.parse(line("turn_context", { model: "gpt-5.7", cwd: "/Users/me/projects/app" }));
  const next = of(p.parse(tokens(2000, { input_tokens: 400, output_tokens: 100 })), "usage")[0]!.usage;
  assert.deepEqual([next.messageId, next.model, next.input], ["codex:s1:2000", "gpt-5.7", 400]);
});

// @req PROD-3
test("a total that repeats is the same reply reported again, so it gets the same id", () => {
  const p = createRolloutParser({ session: "s1", model: null });
  const ids = [tokens(900, { input_tokens: 800, output_tokens: 100 }), tokens(900, { input_tokens: 800, output_tokens: 100 })].map((l) => of(p.parse(l), "usage")[0]!.usage.messageId);
  assert.equal(ids[0], ids[1]);
  assert.deepEqual(p.parse(line("event_msg", { type: "token_count", info: null })), [], "a rate-limit update with no usage");
});

// @req PROD-3
test("a subagent's replies count in its parent's session, charged to Codex", () => {
  const p = createRolloutParser({ session: "parent", model: "codex-auto-review", agentToolId: "product:codex" });
  const u = of(p.parse(tokens(10, { input_tokens: 8, output_tokens: 2 })), "usage")[0]!.usage;
  assert.deepEqual([u.session, u.toolId, u.messageId], ["parent", "product:codex", "codex:parent:10"]);
  assert.deepEqual(of(p.parse(line("response_item", { type: "message", role: "user", content: [{ type: "input_text", text: "Review this change" }] })), "prompt"), [], "the parent's instructions aren't the person's prompts");
});

// @req PROD-3
test("the person's prompts count; context Codex adds and its own messages don't", () => {
  const p = createRolloutParser({ session: "s1", model: null });
  const prompt = (role: string, ...texts: string[]) => of(p.parse(line("response_item", { type: "message", role, content: texts.map((text) => ({ type: "input_text", text })) })), "prompt");
  assert.deepEqual(prompt("user", "Add a total to the cart", " please"), [{ type: "prompt", session: "s1", at: AT, chars: 30, text: "Add a total to the cart please" }]);
  assert.deepEqual(prompt("user", "<environment_context>\n  <cwd>/Users/me</cwd>\n</environment_context>"), []);
  assert.deepEqual(prompt("developer", "Follow the rules"), []);
  assert.deepEqual(prompt("assistant", "Done"), []);
});

// @req PROD-3
test("a shell command is a call to Codex; a test command's run passes or fails by its exit code and output", () => {
  const p = createRolloutParser({ session: "s1", model: null });
  const call = p.parse(line("response_item", { type: "function_call", name: "exec_command", call_id: "c1", arguments: JSON.stringify({ cmd: "npm test", workdir: "/Users/me/projects/app" }) }));
  assert.deepEqual(of(call, "call").map((e) => e.call), [{ id: "c1", session: "s1", at: AT, toolId: "product:codex", component: "exec_command", ok: null, resultChars: 0 }]);
  const out = p.parse(line("response_item", { type: "function_call_output", call_id: "c1", output: "Chunk ID: 1\nWall time: 2s\nProcess exited with code 1\nOutput:\n✖ 2 failing" }));
  assert.deepEqual(of(out, "result").map(({ callId, ok }) => [callId, ok]), [["c1", false]]);
  assert.deepEqual(of(out, "testrun").map((e) => e.run), [{ id: "c1", session: "s1", at: AT, passed: false }]);

  p.parse(line("response_item", { type: "function_call", name: "exec_command", call_id: "c2", arguments: JSON.stringify({ cmd: ["pytest", "-q"] }) }));
  const passed = p.parse(line("response_item", { type: "function_call_output", call_id: "c2", output: "Process exited with code 0\n3 passed" }));
  assert.deepEqual(of(passed, "testrun").map((e) => e.run.passed), [true]);
});

// @req PROD-3
test("an MCP server's tool is a call to that server", () => {
  const p = createRolloutParser({ session: "s1", model: null });
  const c = of(p.parse(line("response_item", { type: "function_call", name: "js", namespace: "mcp__node_repl", call_id: "m1", arguments: "{}" })), "call")[0]!.call;
  assert.deepEqual([c.toolId, c.component], ["mcp:node_repl", "js"]);
  assert.deepEqual(of(p.parse(line("response_item", { type: "function_call_output", call_id: "m1", output: "{\"ok\":true}" })), "result").map((e) => e.ok), [true]);
});

// @req PROD-3 PROD-9
test("a patch edits the files it names, once it applied", () => {
  const p = createRolloutParser({ session: "s1", model: null });
  const patch = "*** Begin Patch\n*** Add File: test/cart.test.ts\n+x\n*** Update File: src/cart.ts\n+y\n*** End Patch";
  const call = of(p.parse(line("response_item", { type: "custom_tool_call", name: "apply_patch", call_id: "p1", input: patch, status: "completed" })), "call")[0]!.call;
  assert.deepEqual([call.toolId, call.component], ["product:codex", "apply_patch"]);
  const done = p.parse(line("response_item", { type: "custom_tool_call_output", call_id: "p1", output: "Exit code: 0\nSuccess. Updated the following files:\nA test/cart.test.ts\nM src/cart.ts" }));
  assert.deepEqual(of(done, "edit").map((e) => e.edit), [
    { id: "p1#0", session: "s1", at: AT, path: "test/cart.test.ts" },
    { id: "p1#1", session: "s1", at: AT, path: "src/cart.ts" },
  ]);

  p.parse(line("response_item", { type: "custom_tool_call", name: "apply_patch", call_id: "p2", input: "*** Begin Patch\n*** Update File: src/a.ts\n*** End Patch" }));
  const failed = p.parse(line("response_item", { type: "custom_tool_call_output", call_id: "p2", output: "Exit code: 1\nverification failed" }));
  assert.deepEqual([of(failed, "result")[0]?.ok, of(failed, "edit").length], [false, 0]);
});

// @req PROD-3
test("in code mode, the script's inner tools say what it did: its commands, its patches, and (the first) which tool it was", () => {
  const p = createRolloutParser({ session: "s1", model: null });
  const code = [
    'const patch = "*** Begin Patch\\n*** Update File: src/cart.ts\\n+z\\n*** End Patch";',
    "await tools.apply_patch(patch);",
    'const r = await tools.exec_command({cmd: "npm test -- --grep \\"cart\\"", workdir: "/Users/me/projects/app"});',
    "text(r.output);",
  ].join("\n");
  const call = of(p.parse(line("response_item", { type: "custom_tool_call", name: "exec", call_id: "x1", input: code, status: "completed" })), "call")[0]!.call;
  assert.deepEqual([call.toolId, call.component], ["product:codex", "apply_patch"]);
  const out = p.parse(line("response_item", { type: "custom_tool_call_output", call_id: "x1", output: [{ type: "input_text", text: "Script completed" }, { type: "input_text", text: "exit_code: 0\n# pass 4\n# fail 0" }] }));
  assert.deepEqual(of(out, "edit").map((e) => e.edit.path), ["src/cart.ts"]);
  assert.deepEqual(of(out, "testrun").map((e) => e.run.passed), [true]);
  assert.equal(of(out, "result")[0]?.chars, "Script completed".length + "exit_code: 0\n# pass 4\n# fail 0".length);

  p.parse(line("response_item", { type: "custom_tool_call", name: "exec", call_id: "x2", input: "await tools.exec_command({cmd: `go test ./...`});" }));
  const failed = p.parse(line("response_item", { type: "custom_tool_call_output", call_id: "x2", output: [{ type: "input_text", text: "Script failed" }, { type: "input_text", text: "Error: timeout" }] }));
  assert.deepEqual([of(failed, "result")[0]?.ok, of(failed, "testrun")[0]?.run.passed], [false, false]);

  p.parse(line("response_item", { type: "custom_tool_call", name: "exec", call_id: "x3", input: "const r = await tools.exec_command({cmd: 'cargo test'});" }));
  assert.deepEqual(of(p.parse(line("response_item", { type: "custom_tool_call_output", call_id: "x3", output: [{ type: "input_text", text: "Script completed" }, { type: "input_text", text: "exit_code: 101" }] })), "testrun").map((e) => e.run.passed), [false], "a non-zero exit fails the run");

  const web = of(p.parse(line("response_item", { type: "custom_tool_call", name: "exec", call_id: "x4", input: "await tools.web__run({search_query: [{q: 'x'}]});" })), "call")[0]!.call;
  assert.equal(web.component, "web.run");
  const mcp = of(p.parse(line("response_item", { type: "custom_tool_call", name: "exec", call_id: "x5", input: "await tools.mcp__github__get_issue({n: 1});" })), "call")[0]!.call;
  assert.deepEqual([mcp.toolId, mcp.component], ["mcp:github", "get_issue"]);
  const bare = of(p.parse(line("response_item", { type: "custom_tool_call", name: "exec", call_id: "x6", input: "text('hi')" })), "call")[0]!.call;
  assert.equal(bare.component, "exec");
});

// @req PROD-3
test("an output whose call was read in an earlier refresh still settles the call", () => {
  const p = createRolloutParser({ session: "s1", model: null });
  assert.deepEqual(p.parse(line("response_item", { type: "function_call_output", call_id: "old", output: "Process exited with code 0" })), [
    { type: "result", callId: "old", chars: 26, ok: true },
    { type: "session", session: { id: "s1", family: "codex", startedAt: AT, endedAt: AT } },
  ]);
});

// @req PROD-3
test("records it doesn't use, and junk, give nothing", () => {
  const p = createRolloutParser({ session: "s1", model: null });
  for (const junk of ["", "{", "null", "[]", "42", '{"type":"response_item"}', line("response_item", { type: "reasoning", summary: [] }), line("world_state", { full: true }), line("event_msg", { type: "task_started" }), JSON.stringify({ type: "response_item", payload: { type: "message", role: "user", content: "x" } })]) {
    assert.deepEqual(p.parse(junk).filter((e) => e.type !== "session"), [], junk);
  }
  assert.deepEqual(p.parse(JSON.stringify({ type: "turn_context", payload: {} })), [], "no timestamp, no session span");
});

// @req PROD-3
test("partial records still read: a count without a running total or a side, an image in a prompt or an output", () => {
  const p = createRolloutParser({ session: "s1", model: null });
  const count = (last: Record<string, number>) => of(p.parse(line("event_msg", { type: "token_count", info: { last_token_usage: last } })), "usage")[0]!.usage;
  const out = count({ output_tokens: 5 });
  assert.deepEqual([out.messageId, out.input, out.output, out.cacheRead, out.cacheWrite], [`codex:s1:@${AT}`, 0, 5, 0, 0]);
  assert.deepEqual([count({ input_tokens: 7 }).input, count({ input_tokens: 7 }).output], [7, 0]);

  const prompt = of(p.parse(line("response_item", { type: "message", role: "user", content: [{ type: "input_text", text: "Fix this" }, { type: "input_image", image_url: "data:image/png;base64,AAAA" }] })), "prompt");
  assert.deepEqual(prompt.map((e) => e.chars), [8]);

  const web = of(p.parse(line("response_item", { type: "function_call", name: "run", namespace: "web", call_id: "w1" })), "call")[0]!.call;
  assert.deepEqual([web.toolId, web.component], ["product:codex", "web.run"]);
  const shot = p.parse(line("response_item", { type: "function_call_output", call_id: "w1", output: [{ type: "input_text", text: "Page" }, { type: "input_image", image_url: "data:image/png;base64,AAAA" }] }));
  assert.deepEqual(of(shot, "result").map(({ chars, ok }) => [chars, ok]), [[4, true]]);

  const view = of(p.parse(line("response_item", { type: "custom_tool_call", name: "view_image", call_id: "v1", input: "{\"path\":\"/Users/me/a.png\"}" })), "call")[0]!.call;
  assert.equal(view.component, "view_image");
  const odd = p.parse(line("response_item", { type: "custom_tool_call_output", call_id: "v1", output: { shown: true } }));
  assert.deepEqual(odd.map((e) => e.type), ["result", "session"], "an output that isn't text settles the call, and edits nothing");
  assert.equal(of(odd, "result")[0]?.chars, 0);
});

// @req PROD-3 PROD-8
test("Codex: a code-mode command with escapes JSON does not have is still read, never thrown on", () => {
  const p = createRolloutParser({ session: "s1", model: null });
  const exec = (id: string, input: string) => p.parse(line("response_item", { type: "custom_tool_call", name: "exec", call_id: id, input }));
  const done = (id: string) => p.parse(line("response_item", { type: "custom_tool_call_output", call_id: id, output: "exit_code: 0" }));
  // Each command as the script wrote it, and the file it writes once JavaScript has read its escapes.
  const odd: [string, string][] = [
    [String.raw`"git log --format=\'%h\' | tee log.txt"`, "log.txt"],
    [String.raw`"echo \$HOME | tee home.txt"`, "home.txt"],
    [String.raw`"tee a\x41\X41.txt"`, "aAX41.txt"],
    ['"tee\ttab.txt"', "tab.txt"],
    [String.raw`"tee \u{1F600}.txt"`, "\u{1F600}.txt"],
    [String.raw`"tee \u00e9.txt"`, "é.txt"],
    [String.raw`"tee a\u{FFFFFFF}b.txt"`, "ab.txt"],
    [String.raw`"tee nul.txt\0"`, "nul.txt\0"],
    [String.raw`'tee\tit\'s.txt'`, "it"],
    ["`tee\\nnew.txt`", "new.txt"],
  ];
  odd.forEach(([cmd, path], i) => {
    assert.equal(of(exec(`o${i}`, `await tools.exec_command({cmd: ${cmd}});`), "call").length, 1, cmd);
    assert.deepEqual(of(done(`o${i}`), "edit").map((e) => e.edit.path), [path], cmd);
  });
  exec("t1", String.raw`await tools.exec_command({cmd: "npm test \$X"});`);
  assert.deepEqual(of(done("t1"), "testrun").map((e) => e.run.passed), [true], "still a test run");
});

// @req PROD-3 PROD-10
test("Codex: the model in use is what a reader remembers between reads; without it, the rollout's first", () => {
  const p = createRolloutParser({ session: "s1", model: "gpt-5" });
  const model = () => of(p.parse(tokens(10, { input_tokens: 8, output_tokens: 2 })), "usage")[0]!.usage.model;
  p.parse(line("turn_context", { model: "gpt-5.2-pro" }));
  const kept = p.state!();
  const next = createRolloutParser({ session: "s1", model: "gpt-5" });
  next.resume!(kept);
  assert.equal(of(next.parse(tokens(10, { input_tokens: 8, output_tokens: 2 })), "usage")[0]!.usage.model, "gpt-5.2-pro", "taken up by the next read's reader");
  for (const none of [null, "not json", "7", JSON.stringify({ model: 7 }), JSON.stringify({ model: null })]) {
    p.resume!(none);
    assert.equal(model(), "gpt-5", `nothing usable remembered (${none}): the rollout's first model`);
  }
});

// One of each record a rollout holds. The calls are read first, so an odd output meets a call that is waiting for it.
const CALLS = [
  { timestamp: T, type: "response_item", payload: { type: "function_call", name: "shell", namespace: "mcp__gh__x", call_id: "c1", arguments: JSON.stringify({ cmd: ["npm", "test"] }) } },
  { timestamp: T, type: "response_item", payload: { type: "custom_tool_call", name: "exec", call_id: "c2", input: 'await tools.exec_command({cmd: "npm test"}); tools.apply_patch("*** Begin Patch\\n*** Update File: a.ts\\n*** End Patch")' } },
  { timestamp: T, type: "response_item", payload: { type: "custom_tool_call", name: "apply_patch", call_id: "c3", input: "*** Begin Patch\n*** Update File: a.ts\n*** End Patch" } },
];
const RECORDS = [
  ...CALLS,
  { timestamp: T, type: "turn_context", payload: { model: "gpt-5" } },
  { timestamp: T, type: "event_msg", payload: { type: "token_count", info: { last_token_usage: { input_tokens: 10, cached_input_tokens: 2, output_tokens: 3 }, total_token_usage: { total_tokens: 13 } } } },
  { timestamp: T, type: "response_item", payload: { type: "message", role: "user", content: [{ type: "input_text", text: "hello" }] } },
  { timestamp: T, type: "response_item", payload: { type: "function_call_output", call_id: "c1", output: [{ type: "input_text", text: "exit_code: 0" }] } },
  { timestamp: T, type: "response_item", payload: { type: "custom_tool_call_output", call_id: "c2", output: "Script completed" } },
];
// @req PROD-8 DATA-17
test("Codex's rollout: a well-formed record with odd content is never thrown on, and never stops the read", oddContent(RECORDS, (r) => {
  const p = createRolloutParser({ session: "s", model: null });
  for (const c of CALLS) p.parse(JSON.stringify(c));
  return p.parse(JSON.stringify(r));
}, { family: "codex" }));
