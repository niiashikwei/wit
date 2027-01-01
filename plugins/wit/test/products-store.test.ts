// Every product adapter reads its sources into the one store (PROD-8, PROD-10).
import assert from "node:assert/strict";
import { appendFileSync, mkdirSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { ingest } from "../src/collect/ingest.ts";
import { PRODUCTS } from "../src/collect/products/registry.ts";
import { appConfigDir, codexDir, sourceProduct, toParsed, vscodeStorage, writeEvents } from "../src/collect/products/sink.ts";
import { CopilotSource } from "../src/collect/products/copilot/source.ts";
import { projectHash } from "../src/collect/products/gemini-cli/source.ts";
import { headLines } from "../src/collect/products/files.ts";
import type { ParsedEvent, Product } from "../src/collect/products/port.ts";
import { LineRefused, productFailed, takeLine, unread } from "../src/collect/unread.ts";
import { openStore } from "../src/core/store.ts";
import { MORE_TOOLS } from "../src/surfaces/tools.ts";
import type { Project } from "../src/surfaces/project.ts";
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
  const p = sourceProduct("cursor", () => ({ family: "cursor", sources: () => [{ kind: "snapshot", path: "/x/state.vscdb", mark: () => mark, read: () => { if (busy) throw Object.assign(new Error("database is locked"), { errcode: 5 }); return events; } }] }));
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
    { type: "edit", edit: { id: "e", session: "s", at: 4, path: "a.ts" } },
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

/** What wit_products says Wit could not read, for a store. */
const answered = (db: ReturnType<typeof openStore>, root: string) => (MORE_TOOLS.find((t) => t.name === "wit_products")!.run({ db, root } as Project, {}, AT) as { unread: unknown[] }).unread;

// @req DATA-17
test("a product whose reader throws leaves the other products' rows written and is noted until it reads again", () => {
  const root = fixture({ "README.md": "x" });
  const home = codexHome(root);
  const db = openStore(":memory:");
  let broken = true;
  // It writes a row, then fails: the row must go with the failure, and Codex's rows must stay.
  const gemini: Product = {
    family: "gemini-cli",
    needsHome: true,
    ingest(d) {
      writeEvents(d, "gemini-cli", [{ type: "prompt", session: "g1", at: AT, chars: 2, text: "hi" }], "/g/chat.json");
      assert.deepEqual({ ...d.prepare("select at, lines from prompt_lines where session = 'g1'").get() }, { at: AT, lines: 1 }, "its lines, for the router's replay (ROUTE-4)");
      if (broken) throw new TypeError("Cannot read properties of null (reading 'id')");
      return 1;
    },
  };
  const read = () => ingest(db, { root, projectsDir: fixture({}), logDirs: [], home, products: [gemini, product("codex")] });
  assert.equal(read(), 6, "Codex's six lines, whatever Gemini CLI's reader did");
  assert.deepEqual(db.prepare("select product, count(*) as n from prompts group by product").all().map((r) => ({ ...r })), [{ product: "codex", n: 1 }], "the failed read left nothing half-written");
  assert.equal(db.prepare("select count(*) as n from usage where product = 'codex'").get()!.n, 1);
  const noted = [{ family: "gemini-cli", label: "Gemini CLI", failed: true, lines: 0, documents: 0, errors: ["TypeError"] }];
  assert.deepEqual(unread(db), noted);
  assert.deepEqual(answered(db, root), noted, "wit_products says so");
  assert.equal(read(), 0);
  assert.deepEqual(unread(db), noted, "still failing: still noted");
  const changes = () => db.prepare("select total_changes() as n").get()!.n;
  const before = changes();
  productFailed(db, "gemini-cli", new TypeError("again"));
  assert.equal(changes(), before, "a failure that repeats writes nothing new, so kept answers stay kept (PERF-5)");
  productFailed(db, "gemini-cli", "not an error");
  assert.deepEqual(unread(db)[0]!.errors, ["Error"], "something thrown that is no error is still noted");
  broken = false;
  assert.equal(read(), 1);
  assert.deepEqual(unread(db), [], "read again: nothing to note");
  assert.equal(db.prepare("select count(*) as n from prompts where product = 'gemini-cli'").get()!.n, 1);
});

// @req DATA-17
test("a log line its parser throws on is skipped and counted, and the lines after it are read", () => {
  const db = openStore(":memory:");
  const dir = fixture({ "a.jsonl": "one\nodd\ntwo\n" });
  const path = join(dir, "a.jsonl");
  const parse = (line: string): ParsedEvent[] => {
    if (line.startsWith("odd")) throw new SyntaxError(`Bad escaped character in ${line}`);
    if (line.startsWith("worse")) throw new RangeError("Maximum call stack size exceeded");
    return [{ type: "prompt", session: "c1", at: AT + ["one", "two", "three"].indexOf(line), chars: line.length, text: line }];
  };
  const codex = sourceProduct("codex", () => ({ family: "codex", sources: () => [{ path, parser: { parse } }] }));
  const read = () => ingest(db, { root: dir, projectsDir: fixture({}), logDirs: [], home: dir, products: [codex] });
  const prompts = () => db.prepare("select text from prompts order by at").all().map((r) => r.text);
  const noted = (lines: number, errors = ["SyntaxError"]) => [{ family: "codex", label: "Codex CLI", failed: false, lines, documents: 0, errors }];

  assert.equal(read(), 3, "every line is passed");
  assert.deepEqual(prompts(), ["one", "two"], "the line after the odd one is read");
  assert.deepEqual(unread(db), noted(1));
  assert.deepEqual(answered(db, dir), noted(1), "wit_products counts it");
  assert.equal(read(), 0);
  assert.deepEqual(unread(db), noted(1), "one odd line costs one line, once");

  appendFileSync(path, "odd again\nworse\nthree\n");
  assert.equal(read(), 3);
  assert.deepEqual(prompts(), ["one", "two", "three"]);
  assert.deepEqual(unread(db), noted(3, ["RangeError", "SyntaxError"]), "each skipped line is counted, whatever it threw");

  // The file is replaced by a shorter one: it is read from the top, so its count starts again.
  writeFileSync(path, "odd\n");
  assert.equal(read(), 1);
  assert.deepEqual(unread(db), noted(1));
  writeFileSync(path, "");
  assert.equal(read(), 0);
  assert.deepEqual(unread(db), [], "nothing skipped in the file as it is now");
});

// @req DATA-17
test("a log line that reads but cannot be stored is skipped whole and counted; a fault of the store's own fails the read, which starts again where the last good one stopped", () => {
  const db = openStore(":memory:");
  const dir = fixture({ "a.jsonl": "one\nodd\nrefused\ntwo\n", "b.jsonl": "" });
  const path = join(dir, "a.jsonl");
  const said = ["one", "half a line", "half of another", "two", "three", "full"];
  const prompt = (text: string): ParsedEvent => ({ type: "prompt", session: "c1", at: AT + said.indexOf(text), chars: text.length, text });
  const reply = (id: string, o: object): ParsedEvent => ({ type: "usage", usage: { session: "c1", messageId: id, at: AT, model: "gpt-5", input: 1, output: 1, cacheRead: 0, cacheWrite: 0, cacheWrite1h: 0, toolId: null, ...o } });
  let full = false;
  const parse = (line: string): ParsedEvent[] => {
    // Each gives a prompt that can be stored, then a reply that cannot: the prompt must go with it.
    if (line === "odd") return [prompt("half a line"), reply("r1", { model: {} })];
    if (line === "refused") return [prompt("half of another"), reply("r2", { output: NaN })];
    if (line === "full" && full) throw Object.assign(new Error("database or disk is full"), { code: "ERR_SQLITE_ERROR", errcode: 13 });
    return [prompt(line)];
  };
  // The second log is read after the first: when it fails, what the first read in that refresh goes too.
  const codex = sourceProduct("codex", () => ({ family: "codex", sources: () => [{ path, parser: { parse } }, { path: join(dir, "b.jsonl"), parser: { parse } }] }));
  const read = () => ingest(db, { root: dir, projectsDir: fixture({}), logDirs: [], home: dir, products: [codex] });
  const prompts = () => db.prepare("select text from prompts order by at").all().map((r) => r.text);
  const noted = (o: object) => [{ family: "codex", label: "Codex CLI", failed: false, lines: 2, documents: 0, errors: ["Error", "TypeError"], ...o }];

  assert.equal(read(), 4, "every line is passed");
  assert.deepEqual(prompts(), ["one", "two"], "nothing of a line that could not be stored is kept, and the line after it is read");
  assert.equal(db.prepare("select count(*) as n from usage").get()!.n, 0);
  assert.deepEqual(unread(db), noted({}), "one for what could not be bound, one for the row the store refused");

  // The store's fault comes in a read that also meets an odd line, so while the lines are read with care.
  full = true;
  appendFileSync(path, "three\n");
  appendFileSync(join(dir, "b.jsonl"), "odd\nfull\n");
  assert.equal(read(), 0, "the store's own fault is not the line's: the product's read fails");
  assert.deepEqual(prompts(), ["one", "two"], "what the first log read in that refresh is undone with it");
  assert.deepEqual(unread(db), noted({ failed: true }), "noted as a failed read, with no line skipped for it or in it");
  full = false;
  assert.equal(read(), 3, "read again from where the last good read stopped, in both logs");
  assert.deepEqual(prompts(), ["one", "two", "three", "full"]);
  assert.deepEqual(unread(db), noted({ lines: 3 }));
  full = true;
  appendFileSync(join(dir, "b.jsonl"), "full\n");
  assert.equal(read(), 0, "the same in a read that meets no odd line");
  assert.deepEqual(unread(db), noted({ lines: 3, failed: true }));
});

// @req DATA-17
test("a log is read with no savepoint a line; only a read that met a line it could not take is undone and done again with care, each line then taken whole or not at all", () => {
  const db = openStore(":memory:");
  const halves = () => db.prepare("select count(*) as n from meta where key = 'half a line'").get()!.n;
  const odd = () => {
    db.prepare("insert into meta (key, value) values ('half a line', 'x')").run();
    throw new TypeError("Provided value cannot be bound to SQLite parameter 7.");
  };
  db.exec("begin");
  assert.throws(() => takeLine(db, "codex", "/a.jsonl", odd, false), LineRefused, "without care, a line that cannot be taken stops the read");
  assert.equal(halves(), 1, "what it wrote is the read's to undo: there is no savepoint to undo it by");
  assert.deepEqual(unread(db), [], "and it is not counted yet");
  db.exec("rollback");
  db.exec("begin");
  takeLine(db, "codex", "/a.jsonl", odd, true);
  assert.equal(halves(), 0, "with care, the line is undone by itself");
  assert.equal(unread(db)[0]!.lines, 1, "and counted");
  const full = Object.assign(new Error("database or disk is full"), { code: "ERR_SQLITE_ERROR", errcode: 13 });
  for (const careful of [false, true]) assert.throws(() => takeLine(db, "codex", "/a.jsonl", () => { throw full; }, careful), (e) => e === full, "the store's own fault is thrown as it is");
  db.exec("rollback");

  // A product is read without care; with care only after a line could not be taken, and then once.
  const told: boolean[] = [];
  let lines = ["fine"];
  const codex: Product = {
    family: "codex",
    needsHome: true,
    ingest(d, ctx) {
      told.push(!!ctx.careful);
      for (const line of lines) takeLine(d, "codex", "/a.jsonl", () => { if (line === "odd") odd(); }, !!ctx.careful);
      return lines.length;
    },
  };
  const read = () => ingest(db, { root: "/x", projectsDir: fixture({}), logDirs: [], home: "/h", products: [codex] });
  assert.equal(read(), 1);
  assert.deepEqual(told, [false], "no odd line: read once, without care");
  lines = ["fine", "odd", "fine"];
  assert.equal(read(), 3);
  assert.deepEqual(told, [false, false, true], "an odd line: read again, with care");
  assert.deepEqual([halves(), unread(db)[0]!.lines], [0, 1], "nothing of the odd line is kept, and it is counted once");
});

// @req DATA-17 PROD-10
test("a document that reads but cannot be stored is noted and tried again, with nothing of it half-written", () => {
  const db = openStore(":memory:");
  const prompt = (session: string): ParsedEvent => ({ type: "prompt", session, at: AT, chars: 2, text: "hi" });
  let model: unknown = {};
  let reads = 0;
  const doc = (name: string, read: () => ParsedEvent[]) => ({ kind: "snapshot" as const, path: `/x/${name}.json`, mark: () => "1", read });
  const gemini = sourceProduct("gemini-cli", () => ({
    family: "gemini-cli",
    sources: () => [
      doc("odd", () => (reads++, [prompt("g1"), { type: "usage", usage: { session: "g1", messageId: "m1", at: AT, model: model as string, input: 1, output: 1, cacheRead: 0, cacheWrite: 0, cacheWrite1h: 0, toolId: null } }])),
      doc("fine", () => [prompt("g2")]),
    ],
  }));
  const read = () => ingest(db, { root: "/x", projectsDir: fixture({}), logDirs: [], home: "/h", products: [gemini] });
  const sessions = () => db.prepare("select session from prompts order by session").all().map((r) => r.session);
  const noted = [{ family: "gemini-cli", label: "Gemini CLI", failed: false, lines: 0, documents: 1, errors: ["TypeError"] }];

  assert.equal(read(), 1, "the document after it is read");
  assert.deepEqual(sessions(), ["g2"], "its prompt is not kept without its reply");
  assert.deepEqual(unread(db), noted);
  assert.equal(read(), 0);
  assert.equal(reads, 2, "tried again on every refresh");
  assert.deepEqual(unread(db), noted, "counted once");
  model = "gemini-2.5-pro";
  assert.equal(read(), 1);
  assert.deepEqual(sessions(), ["g1", "g2"]);
  assert.deepEqual(unread(db), [], "stored at last: nothing to note");
});

// @req PROD-10 DATA-17
test("only a busy or locked document waits for the next refresh in silence; any other failure is noted", () => {
  const db = openStore(":memory:");
  const prompt = (session: string): ParsedEvent[] => [{ type: "prompt", session, at: AT, chars: 2, text: "hi" }];
  let fixed = false;
  const reads = { odd: 0, busy: 0 };
  const doc = (name: string, read: () => ParsedEvent[]) => ({ kind: "snapshot" as const, path: `/x/${name}.json`, mark: () => "1", read });
  const gemini = sourceProduct("gemini-cli", () => ({
    family: "gemini-cli",
    sources: () => [
      doc("odd", () => { reads.odd++; if (!fixed) throw new TypeError("Cannot read properties of null (reading 'id')"); return prompt("g1"); }),
      doc("busy", () => { reads.busy++; if (!fixed) throw Object.assign(new Error("database is locked"), { errcode: 5 }); return prompt("g2"); }),
      doc("locked", () => { if (!fixed) throw Object.assign(new Error("database table is locked"), { errcode: 6 | (1 << 8) }); return prompt("g3"); }),
      doc("fine", () => prompt("g4")),
    ],
  }));
  const read = () => ingest(db, { root: "/x", projectsDir: fixture({}), logDirs: [], home: "/h", products: [gemini] });
  const noted = [{ family: "gemini-cli", label: "Gemini CLI", failed: false, lines: 0, documents: 1, errors: ["TypeError"] }];

  assert.equal(read(), 1, "the document after the failing ones is read");
  assert.deepEqual(unread(db), noted, "the odd one is noted; the busy and the locked one are not");
  assert.equal(read(), 0);
  assert.deepEqual([reads.odd, reads.busy], [2, 2], "each is tried again on every refresh");
  assert.deepEqual(unread(db), noted, "counted once, however often it fails");
  fixed = true;
  assert.equal(read(), 3);
  assert.deepEqual(unread(db), [], "read at last: nothing to note");
  assert.equal(db.prepare("select count(*) as n from prompts").get()!.n, 4);
});

// @req PROD-10 DATA-17
test("a chat caught half-written is noted, not taken for an empty one, and read whole on the next refresh", () => {
  const root = "/Users/me/projects/app";
  const gemini = `.gemini/tmp/${projectHash(root)}/chats/session-1.json`;
  const chat = JSON.stringify({ sessionId: "g1", startTime: T, lastUpdated: T, messages: [{ id: "m1", timestamp: T, type: "user", content: "fix the login" }] });
  const copilot = "ws/aaa/chatSessions/s1.json";
  const session = JSON.stringify({ version: 3, sessionId: "s1", creationDate: AT, lastMessageDate: AT, requests: [{ requestId: "r", message: { text: "fix the login" }, response: [], timestamp: AT }] });
  const home = fixture({ "ws/aaa/workspace.json": { folder: `file://${root}` } });
  for (const [p, file, whole] of [
    [product("gemini-cli"), gemini, chat],
    [sourceProduct("copilot", () => new CopilotSource(root, [join(home, "ws")])), copilot, session],
  ] as const) {
    const db = openStore(":memory:");
    const read = () => ingest(db, { root, projectsDir: fixture({}), logDirs: [], home, products: [p] });
    const write = (text: string) => (mkdirSync(dirname(join(home, file)), { recursive: true }), writeFileSync(join(home, file), text));
    for (const half of ["", whole.slice(0, -20)]) {
      write(half);
      assert.equal(read(), 0, p.family);
      assert.deepEqual(unread(db).map((u) => [u.family, u.failed, u.documents, u.errors]), [[p.family, false, 1, ["SyntaxError"]]]);
    }
    write(whole);
    assert.equal(read(), 1, p.family);
    assert.deepEqual(unread(db), []);
    assert.equal(db.prepare("select text from prompts").get()!.text, "fix the login");
  }
});

// @req DATA-17
test("a read that is undone leaves the Coach no memory of its prompts: read again, by whichever way it was undone, each is scored as in a clean read, not as a repeat of itself", () => {
  const said = ["Add a retry with backoff to the webhook sender in src/hooks/send.ts and test it", "Why does the checkout page render twice after a coupon is applied?", "Rename the Invoice model's total column to amount_cents and write the migration", "Remove the unused telemetry flags from the command line parser"];
  const prompt = (text: string, i: number): ParsedEvent => ({ type: "prompt", session: "c1", at: AT + i, chars: text.length, text });
  const unstorable: ParsedEvent = { type: "usage", usage: { session: "c1", messageId: "m1", at: AT, model: {} as unknown as string, input: 1, output: 1, cacheRead: 0, cacheWrite: 0, cacheWrite1h: 0, toolId: null } };
  const scores = (db: ReturnType<typeof openStore>) => db.prepare("select at, intent, score, skills_json, dup from prompt_scores order by at").all().map((r) => ({ ...r }));
  const read = (db: ReturnType<typeof openStore>, p: Product) => ingest(db, { root: "/x", projectsDir: fixture({}), logDirs: [], home: "/h", products: [p] });
  const logOf = (lines: string[], path = join(fixture({ "a.jsonl": lines.map((l) => `${l}\n`).join("") }), "a.jsonl")) =>
    sourceProduct("codex", () => ({ family: "codex", sources: () => [{ path, parser: { parse: (l: string) => (l === "odd" ? [unstorable] : [prompt(l, said.indexOf(l))]) } }] }));
  const clean = openStore(":memory:");
  read(clean, logOf(said));
  const want = scores(clean);
  assert.deepEqual(want.map((r) => r.dup), [0, 0, 0, 0]);

  const careful = openStore(":memory:");
  read(careful, logOf([...said, "odd"]));
  assert.equal(unread(careful)[0]!.lines, 1);
  assert.deepEqual(scores(careful), want, "a line that can't be stored: the product is read again with care");

  // The product's read fails after its prompts, by its own fault, then by the store's, which fails the whole ingest.
  for (const fault of [new TypeError("not ready"), Object.assign(new Error("database disk image is malformed"), { errcode: 11 })]) {
    const db = openStore(":memory:");
    const log = logOf(said);
    let broken = true;
    const codex: Product = { ...log, ingest: (d, ctx) => { const n = log.ingest(d, ctx); if (broken) throw fault; return n; } };
    if (fault instanceof TypeError) read(db, codex);
    else assert.throws(() => read(db, codex), /malformed/);
    assert.deepEqual(scores(db), []);
    broken = false;
    read(db, codex);
    assert.deepEqual(scores(db), want, fault.message);
  }

  // One document is undone by itself: its prompt was never stored, so the next one's is no repeat of it.
  const docs = openStore(":memory:");
  const doc = (name: string, events: ParsedEvent[]) => ({ kind: "snapshot" as const, path: `/x/${name}.json`, mark: () => "1", read: () => events });
  read(docs, sourceProduct("gemini-cli", () => ({ family: "gemini-cli", sources: () => [doc("odd", [prompt(said[0]!, 0), unstorable]), doc("fine", said.map(prompt))] })));
  assert.equal(unread(docs)[0]!.documents, 1);
  assert.deepEqual(scores(docs), want, "a document that can't be stored");
});

// @req PROD-3 PROD-10
test("Codex: a rollout read in several refreshes stores the same rows as one read", () => {
  const root = fixture({ "README.md": "x" });
  const count = (total: number) => rec("event_msg", { type: "token_count", info: { last_token_usage: { input_tokens: 10, output_tokens: 5 }, total_token_usage: { total_tokens: total } } });
  // Two turns, each with its own model, and two replies in the second.
  const lines = [rec("session_meta", { id: "s1", cwd: root }), rec("turn_context", { model: "gpt-5" }), count(100), rec("turn_context", { model: "gpt-5.2-pro" }), count(200), count(300)];
  /** The replies stored after the rollout is written and read in these steps, each step some more of its lines. */
  const stored = (...steps: number[]) => {
    const home = fixture({ [ROLLOUT]: "" });
    const db = openStore(":memory:");
    let written = 0;
    for (const upTo of steps) {
      appendFileSync(join(home, ROLLOUT), lines.slice(written, upTo).map((l) => `${l}\n`).join(""));
      written = upTo;
      ingest(db, { root, projectsDir: fixture({}), logDirs: [], home, products: [product("codex")] });
    }
    return db.prepare("select message_id, model from usage order by message_id").all().map((u) => `${u.message_id} ${u.model}`);
  };
  const once = stored(lines.length);
  assert.deepEqual(once, ["codex:s1:100 gpt-5", "codex:s1:200 gpt-5.2-pro", "codex:s1:300 gpt-5.2-pro"]);
  for (let split = 1; split < lines.length; split++) assert.deepEqual(stored(split, lines.length), once, `read in two, the first ${split} lines first`);
  assert.deepEqual(stored(1, 3, 5, 6), once, "watched live from its first line, before it names a model");
});

// @req PROD-10
test("a log read again from the top forgets what its reader remembered, and a reader with nothing to remember keeps nothing", () => {
  const db = openStore(":memory:");
  const dir = fixture({ "a.log": "model m1\nreply r1\n" });
  const path = join(dir, "a.log");
  // A reader that remembers the last model named, as Codex's does.
  const remembering = () => {
    let model = "none";
    return {
      parse(line: string): ParsedEvent[] {
        const [what, id] = line.split(" ");
        if (what === "model") model = id!;
        return what === "reply" ? [{ type: "usage", usage: { session: "c1", messageId: id!, at: AT, model, input: 1, output: 1, cacheRead: 0, cacheWrite: 0, cacheWrite1h: 0, toolId: null } }] : [];
      },
      state: () => model,
      resume: (state: string | null) => void (model = state ?? "none"),
    };
  };
  const p = sourceProduct("codex", () => ({ family: "codex", sources: () => [{ path, parser: remembering() }] }));
  const ctx = { root: dir, home: dir };
  const models = () => db.prepare("select message_id, model from usage order by message_id").all().map((u) => `${u.message_id} ${u.model}`);
  p.ingest(db, ctx);
  appendFileSync(path, "reply r2\n");
  p.ingest(db, ctx);
  assert.deepEqual(models(), ["r1 m1", "r2 m1"], "the model carries over to the next read");
  writeFileSync(path, "reply r3\n");
  p.ingest(db, ctx);
  assert.deepEqual(models(), ["r1 m1", "r2 m1", "r3 none"], "a replaced log starts with nothing remembered");
  const kept = () => db.prepare("select count(*) as n from meta where key like 'carry:%'").get()!.n;
  assert.equal(kept(), 1);
  const plain = sourceProduct("codex", () => ({ family: "codex", sources: () => [{ path: join(fixture({ "b.log": "x\n" }), "b.log"), parser: { parse: () => [] } }] }));
  assert.equal(plain.ingest(db, ctx), 1);
  assert.equal(kept(), 1, "nothing kept for a reader that remembers nothing");
});
