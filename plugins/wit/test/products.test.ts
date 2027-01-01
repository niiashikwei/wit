// The Product port (PROD): every AI coding product is an adapter that reads its own data into the
// one store, every row tagged with the product it came from. Claude Code is the first adapter.
import assert from "node:assert/strict";
import { mkdirSync, readFileSync, symlinkSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { ingest } from "../src/collect/ingest.ts";
import { parseEventLine, parseHookRunLine, parseTranscriptLine } from "../src/collect/parse.ts";
import { apply } from "../src/collect/write.ts";
import { claudeCodeReading } from "../src/collect/products/claude.ts";
import { PRODUCTS } from "../src/collect/products/registry.ts";
import { PRODUCT_LABEL, type Product } from "../src/collect/products/port.ts";
import { unread } from "../src/collect/unread.ts";
import { slug } from "../src/core/paths.ts";
import { openStore } from "../src/core/store.ts";
import { oddContent, oddRecords } from "./products-contract.ts";
import { tmp } from "./sdlc-helpers.ts";

const NOW = Date.now();
const iso = (ms: number) => new Date(ms).toISOString();
const jsonl = (rows: unknown[]) => `${rows.map((r) => JSON.stringify(r)).join("\n")}\n`;

/** A fake product that records what it was asked for and reads one line. */
function fake(seen: { root: string; home: string }[], needsHome = true): Product {
  return { family: "codex", needsHome, ingest: (_db, ctx) => (seen.push({ root: ctx.root, home: ctx.home }), 1) };
}

// @req PROD-1
test("Claude Code is the first product in the registry, and every product has a name", () => {
  assert.equal(PRODUCTS[0]!.family, "claude-code");
  for (const p of PRODUCTS) assert.ok(PRODUCT_LABEL[p.family]);
  assert.equal(new Set(PRODUCTS.map((p) => p.family)).size, PRODUCTS.length, "one adapter per product");
});

// @req PROD-1
test("ingest reads every product in the registry, each told the project and the user's home", () => {
  const root = tmp();
  const projects = tmp();
  const home = tmp();
  const db = openStore(":memory:");
  const seen: { root: string; home: string }[] = [];
  const products = [PRODUCTS[0]!, fake(seen)];
  assert.equal(ingest(db, { root, projectsDir: projects, logDirs: [], products }), 0, "a test's own projects folder reads only products that need no home");
  assert.equal(seen.length, 0);
  // Which products need the home is each adapter's own capability, not a check on its name.
  assert.deepEqual(PRODUCTS.filter((p) => !p.needsHome).map((p) => p.family), ["claude-code", "aider"]);
  const homeless: { root: string; home: string }[] = [];
  assert.equal(ingest(db, { root, projectsDir: projects, logDirs: [], products: [fake(homeless, false)] }), 1);
  assert.deepEqual(homeless, [{ root, home: "" }]);
  assert.doesNotMatch(readFileSync(join(import.meta.dirname, "..", "src", "collect", "ingest.ts"), "utf8"), /family ===/, "the generic loop names no product");
  assert.equal(ingest(db, { root, projectsDir: projects, logDirs: [], products, home }), 1);
  assert.deepEqual(seen, [{ root, home }]);
  assert.equal(ingest(db, { root, logDirs: [], products: [fake(seen)] }), 1, "without a projects folder, the real home");
  assert.notEqual(seen.at(-1)!.home, "");
});

// @req PROD-2
test("usage, tool runs and prompts carry the product that wrote them; Claude Code's by default", () => {
  const root = tmp();
  const projects = tmp();
  const dir = join(projects, slug(root));
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, "s1.jsonl"), jsonl([
    { sessionId: "s1", timestamp: iso(NOW - 3000), type: "user", message: { content: "fix the bug" } },
    { sessionId: "s1", timestamp: iso(NOW - 2000), type: "assistant", message: { id: "m1", model: "claude-opus-5-5", content: [{ type: "tool_use", id: "t1", name: "Read", input: { file_path: "a.ts" } }], usage: { input_tokens: 10, output_tokens: 5 } } },
  ]));
  const db = openStore(":memory:");
  ingest(db, { root, projectsDir: projects, logDirs: [] });
  apply(db, { runs: [{ id: "c1", kind: "tool", name: "shell", detail: null, session: "x1", branch: null, cwd: null, startedAt: NOW, durationMs: null, outcome: "running", toolUseId: "c1", trigger: null, output: null }], results: [], prompts: [{ session: "x1", at: NOW, text: "add a test" }], usage: [{ session: "x1", messageId: "r1", model: "gpt-5", branch: null, tokensIn: 1, tokensOut: 1, tokensCached: 0, work: 0, orchestration: 0, text: 0 }], lastText: null, at: NOW }, undefined, "rollout.jsonl", "codex");
  const by = (table: string) => db.prepare(`select product, count(*) as n from ${table} group by product order by product`).all().map((r) => `${r.product}:${r.n}`);
  assert.deepEqual(by("usage"), ["claude-code:1", "codex:1"]);
  assert.deepEqual(by("prompts"), ["claude-code:1", "codex:1"]);
  assert.equal(db.prepare("select count(*) as n from prompt_lines where session = 'x1'").get()!.n, 0, "a prompt with no line count (ROUTE-4) keeps none");
  assert.deepEqual(by("runs"), ["claude-code:1", "codex:1"]);
});

// @req DATA-17
test("a transcript line Claude Code's reader throws on is skipped and counted, and the lines after it are read", () => {
  const root = tmp();
  const projects = tmp();
  const dir = join(projects, slug(root));
  mkdirSync(join(dir, "s1", "subagents"), { recursive: true });
  const said = (text: string, at: number) => ({ sessionId: "s1", timestamp: iso(at), type: "user", message: { content: text } });
  writeFileSync(join(dir, "s1.jsonl"), jsonl([said("first", NOW - 3000), said("an odd one", NOW - 2000), said("last", NOW - 1000)]));
  writeFileSync(join(dir, "s1", "subagents", "agent-a1.jsonl"), jsonl([{ ...said("an odd one", NOW - 1500), isSidechain: true }]));
  // A reader with a fault in it: the real one, but for a line it cannot take.
  const faulty = claudeCodeReading((line, opts) => {
    if (line.includes("an odd one")) throw new TypeError("command?.match is not a function");
    return parseTranscriptLine(line, opts);
  });
  const db = openStore(":memory:");
  assert.equal(ingest(db, { root, projectsDir: projects, logDirs: [], products: [faulty] }), 4, "every line is passed");
  assert.deepEqual(db.prepare("select text from prompts order by at").all().map((r) => r.text), ["first", "last"]);
  assert.deepEqual(unread(db), [{ family: "claude-code", label: "Claude Code", failed: false, lines: 2, documents: 0, errors: ["TypeError"] }], "the session's line and its agent's");
  assert.equal(ingest(db, { root, projectsDir: projects, logDirs: [], products: [faulty] }), 0);
  assert.equal(unread(db)[0]!.lines, 2, "counted once");
  // The session moves to a worktree, whose larger copy is read from the top: its odd line is counted afresh, not again.
  const wt = join(projects, `${slug(root)}--claude-worktrees-trunk`);
  mkdirSync(wt);
  writeFileSync(join(wt, "s1.jsonl"), jsonl([said("first", NOW - 3000), said("an odd one", NOW - 2000), said("last", NOW - 1000), said("and one more", NOW - 500)]));
  assert.equal(ingest(db, { root, projectsDir: projects, logDirs: [], products: [faulty] }), 4);
  assert.equal(unread(db)[0]!.lines, 2, "the copy read before no longer counts");
  // The transcript read now is replaced by a shorter one: read from the top, its count starts again.
  writeFileSync(join(wt, "s1.jsonl"), jsonl([said("first", NOW - 3000)]));
  writeFileSync(join(dir, "s1.jsonl"), "");
  assert.equal(ingest(db, { root, projectsDir: projects, logDirs: [], products: [faulty] }), 1);
  assert.equal(unread(db)[0]!.lines, 1, "only the agent's line is still skipped");
});

// @req DATA-17
test("a transcript line that reads but cannot be stored is skipped whole and counted, and the lines after it are read", () => {
  const root = tmp();
  const projects = tmp();
  const dir = join(projects, slug(root));
  mkdirSync(dir, { recursive: true });
  // Each reply reads a file: the call is stored before the reply's tokens.
  const reply = (id: string, at: number, model: unknown) => ({ sessionId: "s1", timestamp: iso(at), type: "assistant", message: { id, model, content: [{ type: "tool_use", id: `t-${id}`, name: "Read", input: { file_path: "a.ts" } }], usage: { input_tokens: 10, output_tokens: 5 } } });
  writeFileSync(join(dir, "s1.jsonl"), jsonl([reply("m1", NOW - 3000, "claude-opus-5-5"), reply("m2", NOW - 2000, { name: "not text" }), reply("m3", NOW - 1000, "claude-opus-5-5")]));
  const db = openStore(":memory:");
  const read = () => ingest(db, { root, projectsDir: projects, logDirs: [] });
  assert.equal(read(), 3, "every line is passed");
  assert.deepEqual(db.prepare("select message_id from usage order by at").all().map((r) => r.message_id), ["m1", "m3"]);
  assert.deepEqual(db.prepare("select tool_use_id from runs order by started_at").all().map((r) => r.tool_use_id), ["t-m1", "t-m3"], "the call of the reply that could not be stored is not kept without it");
  assert.deepEqual(unread(db), [{ family: "claude-code", label: "Claude Code", failed: false, lines: 1, documents: 0, errors: ["TypeError"] }]);
  assert.equal(read(), 0);
  assert.equal(unread(db)[0]!.lines, 1, "counted once");
});

// @req DATA-17
test("a transcripts folder that vanished fails Claude Code's read alone: it is noted by its system error, and the products after it are read", () => {
  const root = tmp();
  const projects = tmp();
  mkdirSync(join(projects, slug(root)));
  symlinkSync(join(projects, "gone"), join(projects, `${slug(root)}-gone`));
  const db = openStore(":memory:");
  const seen: { root: string; home: string }[] = [];
  assert.equal(ingest(db, { root, projectsDir: projects, logDirs: [], products: [PRODUCTS[0]!, fake(seen, false)] }), 1, "the product after it");
  assert.deepEqual(unread(db), [{ family: "claude-code", label: "Claude Code", failed: true, lines: 0, documents: 0, errors: ["ENOENT"] }]);
});

// One of each record Claude Code's transcript reader reads, and of each line of the hook logs.
const AT = "2026-12-01T10:00:00.000Z";
const row = { sessionId: "s", timestamp: AT, uuid: "u1", cwd: "/p", gitBranch: "main" };
const hook = (type: string, o: object) => ({ ...row, type: "attachment", attachment: { type, hookName: "PreToolUse:Bash", hookEvent: "PreToolUse", toolUseID: "t1", ...o } });
const TRANSCRIPT: unknown[] = [
  { ...row, type: "assistant", message: { id: "m", model: "claude-sonnet-4-5", role: "assistant", content: [{ type: "text", text: "hi" }, { type: "tool_use", id: "t1", name: "Bash", input: { command: "npm test", run_in_background: true } }, { type: "tool_use", id: "t2", name: "Task", input: { subagent_type: "x", description: "d", prompt: "p" } }, { type: "tool_use", id: "t3", name: "Skill", input: { skill: "ship" } }], usage: { input_tokens: 1, output_tokens: 2, cache_read_input_tokens: 3, cache_creation_input_tokens: 4, cache_creation: { ephemeral_1h_input_tokens: 1 }, speed: "fast" } } },
  { ...row, type: "user", message: { role: "user", content: [{ type: "tool_result", tool_use_id: "t1", is_error: true, content: [{ type: "text", text: "boom" }] }] }, toolUseResult: { agentId: "a1", backgroundTaskId: "b1", stdout: "x" } },
  { ...row, type: "user", message: { role: "user", content: "fix it" } },
  { ...row, type: "system", subtype: "stop_hook_summary", toolUseID: "t1", hookInfos: [{ command: "x.sh", durationMs: 3 }], hookErrors: ["e"], preventedContinuation: false, hookCount: 1 },
  { ...row, type: "system", subtype: "compact_boundary", compactMetadata: { trigger: "auto", preTokens: 5 } },
  { ...row, type: "system", subtype: "api_error", error: { status: 529 }, retryAttempt: 1 },
  hook("hook_success", { content: "ok", stdout: "", stderr: "", exitCode: 0, command: "a.sh", durationMs: 4 }),
  hook("hook_blocking_error", { blockingError: { blockingError: "[a.sh]: no", command: "a.sh" } }),
  hook("hook_non_blocking_error", { stderr: "[b.sh]: failed", stdout: "", exitCode: 1 }),
  hook("hook_additional_context", { hookEvent: "UserPromptSubmit", content: ["use the ship skill"] }),
  { ...row, type: "attachment", attachment: { type: "queued_command", prompt: "<task-notification><task-id>b1</task-id><status>completed</status><summary>done</summary></task-notification>", commandMode: "task-notification" } },
  { ...row, type: "pr-link", prNumber: 3, prUrl: "https://github.com/a/b/pull/3", prRepository: "a/b" },
  { type: "custom-title", sessionId: "s", customTitle: "t" },
  { type: "cost-state", sessionId: "s", totalCostUSD: 1.5 },
];
// @req PROD-8 DATA-1
test("Claude Code's transcript: a well-formed record with odd content is never thrown on", oddContent(TRANSCRIPT, (r) => parseTranscriptLine(JSON.stringify(r))));
// @req PROD-8 DATA-1
test("Claude Code's agent transcript: a well-formed record with odd content is never thrown on", oddContent(TRANSCRIPT, (r) => parseTranscriptLine(JSON.stringify(r), { agent: "a1" })));

// @req PROD-8 DATA-17
test("Claude Code: a transcript and an agent's transcript of records with odd content are read to their ends, and the line after them is stored", () => {
  const root = tmp();
  const projects = tmp();
  const dir = join(projects, slug(root));
  mkdirSync(join(dir, "s", "subagents"), { recursive: true });
  const odd = oddRecords(TRANSCRIPT);
  const last = { sessionId: "s", timestamp: "2026-12-01T11:00:00.000Z", type: "user", message: { content: "the line after them" } };
  const lastReply = { sessionId: "s", timestamp: "2026-12-01T11:00:00.000Z", type: "assistant", isSidechain: true, message: { id: "after", content: [], usage: { input_tokens: 1, output_tokens: 1 } } };
  writeFileSync(join(dir, "s.jsonl"), jsonl([...odd, last]));
  writeFileSync(join(dir, "s", "subagents", "agent-a1.jsonl"), jsonl([...odd, lastReply]));
  const db = openStore(":memory:");
  assert.equal(ingest(db, { root, projectsDir: projects, logDirs: [] }), 2 * (odd.length + 1), "every line of both is passed");
  assert.deepEqual(unread(db).filter((u) => u.failed), [], "no line fails Claude Code's read whole");
  assert.equal(db.prepare("select count(*) as n from prompts where text = 'the line after them'").get()!.n, 1);
  assert.equal(db.prepare("select count(*) as n from usage where message_id = 'after' and agent_id = 'a1'").get()!.n, 1);
});

// One line of each hook log, as Wit's hooks write them.
const DECISION = { ts: AT, hook: "branch-guard", type: "block", branch: "main", detail: "push to main" };
const TIMING = { ts: AT, script: "bash-guard.sh", event: "PreToolUse", tool: "Bash", ms: 5, exit: 0, session: "s", tool_use_id: "t1", rule: "branch-guard" };

// @req PROD-8 DATA-2
test("the hook logs: a well-formed line with odd content is never thrown on, and never stops the read of the lines after it", () => {
  oddContent([DECISION], (r) => parseEventLine(JSON.stringify(r)), { cases: 500 })();
  oddContent([TIMING], (r) => parseHookRunLine(JSON.stringify(r)), { cases: 500 })();
  const logs = tmp();
  const later = "2026-12-01T11:00:00.000Z";
  writeFileSync(join(logs, "events.jsonl"), jsonl([...oddRecords([DECISION], 500), { ...DECISION, ts: later, hook: "the-rule-after" }]));
  writeFileSync(join(logs, "runs.jsonl"), jsonl([...oddRecords([TIMING], 500), { ...TIMING, ts: later, script: "the-hook-after.sh" }]));
  const db = openStore(":memory:");
  assert.equal(ingest(db, { root: tmp(), projectsDir: tmp(), logDirs: [logs], products: [], hookOrder: {} }), 1002, "every line of both logs is passed");
  assert.equal(db.prepare("select count(*) as n from events where hook = 'the-rule-after'").get()!.n, 1);
  assert.equal(db.prepare("select count(*) as n from runs where name = 'the-hook-after.sh'").get()!.n, 1);
});
