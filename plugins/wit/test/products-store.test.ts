// Every product adapter reads its sources into the one store (PROD-8, PROD-10).
import assert from "node:assert/strict";
import { appendFileSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { ingest } from "../src/collect/ingest.ts";
import { PRODUCTS } from "../src/collect/products/registry.ts";
import { appConfigDir, codexDir, sourceProduct, toParsed, vscodeStorage } from "../src/collect/products/sink.ts";
import { projectHash } from "../src/collect/products/gemini-cli/source.ts";
import { headLines } from "../src/collect/products/files.ts";
import type { ParsedEvent } from "../src/collect/products/port.ts";
import { openStore } from "../src/core/store.ts";
import { fixture } from "./products-helpers.ts";

const T = "2026-07-21T09:40:00.000Z";
const AT = Date.parse(T);
const rec = (type: string, payload: object, at = T) => JSON.stringify({ timestamp: at, type, payload });

/** A home whose Codex keeps one rollout in `root`: a prompt, a shell call and its output, and a reply. */
const ROLLOUT = ".codex/sessions/2026/07/21/rollout-2026-07-21T09-40-00-s1.jsonl";
function codexHome(root: string) {
  return fixture({
    [ROLLOUT]: [
      rec("session_meta", { id: "s1", cwd: root }),
      rec("turn_context", { model: "gpt-5" }),
      rec("response_item", { type: "message", role: "user", content: [{ text: "add a test" }] }),
      rec("response_item", { type: "function_call", call_id: "c1", name: "shell", arguments: JSON.stringify({ cmd: ["npm", "test"] }) }),
      rec("response_item", { type: "function_call_output", call_id: "c1", output: "Process exited with code 1" }, "2026-07-21T09:40:05.000Z"),
      rec("event_msg", { type: "token_count", info: { last_token_usage: { input_tokens: 100, cached_input_tokens: 40, output_tokens: 7 }, total_token_usage: { total_tokens: 147 } } }),
      "",
    ].join("\n"),
  });
}
const product = (family: string) => PRODUCTS.find((p) => p.family === family)!;

// @req PROD-8
test("every product in the registry reads nothing, and never fails, for a project it has no data for", () => {
  const root = fixture({});
  const home = fixture({});
  const db = openStore(":memory:");
  for (const p of PRODUCTS) {
    assert.equal(p.ingest(db, { root, home, projectsDir: fixture({}) }), 0, p.family);
    assert.equal(p.ingest(db, { root, home, projectsDir: fixture({}) }), 0, `${p.family} again`);
  }
  assert.equal(db.prepare("select count(*) as n from usage").get()!.n, 0);
});

// @req PROD-10
test("a product's log is read into the store tagged with it, then read on from where it stopped", () => {
  const root = fixture({ "README.md": "x" });
  const home = codexHome(root);
  const db = openStore(":memory:");
  const read = () => ingest(db, { root, projectsDir: fixture({}), logDirs: [], home, products: [product("codex")] });
  assert.equal(read(), 6);
  assert.deepEqual(db.prepare("select product, model, tokens_in, tokens_out, tokens_cached, at from usage").all().map((u) => ({ ...u })), [{ product: "codex", model: "gpt-5", tokens_in: 60, tokens_out: 7, tokens_cached: 40, at: AT }]);
  assert.deepEqual(db.prepare("select product, text from prompts").all().map((r) => ({ ...r })), [{ product: "codex", text: "add a test" }]);
  const run = db.prepare("select product, kind, name, detail, outcome, duration_ms from runs").get()!;
  assert.deepEqual({ ...run }, { product: "codex", kind: "tool", name: "shell", detail: "product:codex", outcome: "error", duration_ms: 5000 });
  assert.equal(read(), 0, "nothing new");
  appendFileSync(join(home, ROLLOUT), `${rec("event_msg", { type: "token_count", info: { last_token_usage: { input_tokens: 5, output_tokens: 1 }, total_token_usage: { total_tokens: 153 } } })}\n`);
  assert.equal(read(), 1, "only the new line");
  assert.equal(db.prepare("select count(*) as n from usage where product = 'codex'").get()!.n, 2);
});

// @req PROD-10
test("a product's document is read whole when it changes, without counting anything twice", () => {
  const root = "/Users/me/projects/app";
  const chat = (n: number) => JSON.stringify({ sessionId: "g1", projectHash: "x", startTime: T, lastUpdated: T, messages: Array.from({ length: n }, (_, i) => ({ id: `m${i}`, timestamp: T, type: "gemini", content: "", model: "gemini-2.5-pro", tokens: { input: 10, output: 1 } })) });
  const file = `.gemini/tmp/${projectHash(root)}/chats/session-1.json`;
  const home = fixture({ [file]: chat(1) });
  const db = openStore(":memory:");
  const read = () => ingest(db, { root, projectsDir: fixture({}), logDirs: [], home, products: [product("gemini-cli")] });
  assert.equal(read(), 1);
  assert.equal(read(), 0, "unchanged: not read");
  writeFileSync(join(home, file), chat(2));
  assert.equal(read(), 1);
  assert.deepEqual(db.prepare("select product, count(*) as n, sum(tokens_in) as t from usage group by product").all().map((r) => ({ ...r })), [{ product: "gemini-cli", n: 2, t: 20 }]);
});

// @req PROD-10
test("a document the product holds locked, or that is gone, is read on a later refresh", () => {
  const db = openStore(":memory:");
  let busy = true;
  let mark: string | null = null;
  const events: ParsedEvent[] = [{ type: "prompt", session: "c1", at: AT, chars: 2, text: "hi" }];
  const p = sourceProduct("cursor", () => ({ family: "cursor", sources: () => [{ kind: "snapshot", path: "/x/state.vscdb", mark: () => mark, read: () => { if (busy) throw new Error("SQLITE_BUSY"); return events; } }] }));
  const ctx = { root: "/x", home: "/h" };
  assert.equal(p.ingest(db, ctx), 0, "gone");
  mark = "1";
  assert.equal(p.ingest(db, ctx), 0, "busy");
  busy = false;
  assert.equal(p.ingest(db, ctx), 1);
  assert.equal(db.prepare("select product from prompts").get()!.product, "cursor");
});

// @req PROD-10
test("events become Wit's rows: a result takes its batch's latest time, and only titled sessions are kept", () => {
  const usage = { session: "s", messageId: "m", at: 5, model: null, input: 1, output: 2, cacheRead: 3, cacheWrite: 4, cacheWrite1h: 1, toolId: null };
  const rows = toParsed([
    { type: "call", call: { id: "c", session: "s", at: 3, toolId: "product:x", component: "Read", ok: true, resultChars: 0 } },
    { type: "usage", usage },
    { type: "result", callId: "c", chars: 9, ok: true },
    { type: "edit", edit: { id: "e", session: "s", at: 4, path: "a.ts", kind: "code" } },
    { type: "testrun", run: { id: "t", session: "s", at: 4, passed: true } },
    { type: "session", session: { id: "s", startedAt: 7 } },
    { type: "session", session: { id: "s", title: "Fix it" } },
  ]);
  assert.deepEqual(rows.map((r) => r.at), [3, 5, 7, 7]);
  assert.equal(rows[0]!.runs[0]!.outcome, "ok");
  assert.deepEqual(rows[1]!.usage[0], { messageId: "m", session: "s", branch: null, model: null, tokensIn: 5, tokensOut: 2, tokensCached: 3, tokensWrite: 4, tokensWrite1h: 1, work: 0, orchestration: 0, text: 0 });
  assert.deepEqual(rows[2]!.results, [{ toolUseId: "c", at: 7, isError: false, agentId: null, chars: 9 }]);
  assert.deepEqual(rows[3]!.titles, [{ session: "s", title: "Fix it" }]);
  assert.equal(toParsed([{ type: "result", callId: "c", chars: 0, ok: false }])[0]!.at, 0, "no time at all");
  assert.equal(toParsed([{ type: "call", call: { id: "c", session: "s", at: 1, toolId: "x", component: "y", ok: false, resultChars: 0 } }])[0]!.runs[0]!.outcome, "error");
});

// @req PROD-10
test("each product's data is looked for where it keeps it on each system", () => {
  assert.equal(appConfigDir("/h", {}, "darwin"), "/h/Library/Application Support");
  assert.equal(appConfigDir("/h", { APPDATA: "C:/A" }, "win32"), "C:/A");
  assert.equal(appConfigDir("/h", {}, "win32"), "/h/AppData/Roaming");
  assert.equal(appConfigDir("/h", { XDG_CONFIG_HOME: "/c" }, "linux"), "/c");
  assert.equal(appConfigDir("/h", {}, "linux"), "/h/.config");
  assert.equal(appConfigDir("/h"), appConfigDir("/h", process.env, process.platform));
  assert.equal(codexDir("/h", { CODEX_HOME: "/cx" }), "/h/.codex", "a test's own home ignores CODEX_HOME");
  assert.equal(codexDir(homedir(), { CODEX_HOME: "/cx" }), "/cx");
  assert.equal(codexDir(homedir(), {}), join(homedir(), ".codex"));
  assert.equal(codexDir("/h"), "/h/.codex");
  assert.deepEqual(headLines("/no/such/file"), [], "a log that can't be opened has no header");
  assert.deepEqual(vscodeStorage("/c").map((d) => d.split("/")[2]), ["Code", "Code - Insiders", "VSCodium"]);
});
