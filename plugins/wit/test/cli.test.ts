import assert from "node:assert/strict";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import type { Server } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { PassThrough } from "node:stream";
import { after, before, test } from "node:test";
import { type Io, main, parseArgs, report } from "../src/surfaces/cli.ts";
import { closeHistories } from "../src/surfaces/evolution.ts";
import { project } from "../src/surfaces/api.ts";
import { buildCached } from "./sim/build/scenario.ts";
import { releases } from "./sim/scenarios/releases.ts";
import { handle, type Message, serveMcp, VERSION } from "../src/surfaces/mcp.ts";
import { slug } from "../src/core/paths.ts";

const ENV = ["WIT_HOME", "WIT_DB", "WIT_PROJECT", "CLAUDE_CONFIG_DIR", "WIT_PORT", "CLAUDE_PROJECT_DIR"] as const;
const saved = Object.fromEntries(ENV.map((k) => [k, process.env[k]]));
const tmp = realpathSync(mkdtempSync(join(tmpdir(), "wit-cli-")));
const home = join(tmp, "claude");

before(() => {
  process.env.WIT_HOME = join(tmp, "data");
  process.env.WIT_DB = ":memory:";
  process.env.CLAUDE_CONFIG_DIR = home;
  for (const k of ["WIT_PROJECT", "WIT_PORT", "CLAUDE_PROJECT_DIR"]) delete process.env[k];
});

after(() => {
  for (const k of ENV) if (saved[k] === undefined) delete process.env[k];
  else process.env[k] = saved[k];
  rmSync(tmp, { recursive: true, force: true });
});

/** Captures what a command prints. */
function io(extra: Partial<Io> = {}) {
  const out: string[] = [];
  const err: string[] = [];
  const opened: string[] = [];
  const codes: number[] = [];
  return {
    out,
    err,
    opened,
    codes,
    io: {
      log: (l: string) => void out.push(l),
      error: (l: string) => void err.push(l),
      status: (t: string) => void err.push(t),
      open: (u: string) => void opened.push(u),
      exit: (c: number) => void codes.push(c),
      ...extra,
    } satisfies Partial<Io>,
  };
}

const ago = (s: number) => new Date(Date.now() - s * 1000).toISOString();

/** A project with transcripts: a prompt hint, a timed hook, a skill load and a reply of `tokens`. */
function repo(name: string, tokens: number, hooks = true) {
  const root = join(tmp, name);
  mkdirSync(join(root, ".claude"), { recursive: true });
  if (hooks)
    writeFileSync(
      join(root, ".claude", "settings.json"),
      JSON.stringify({ hooks: { PreToolUse: [{ hooks: [{ type: "command", command: "bash .claude/hooks/guard.sh" }] }] } }),
    );
  const dir = join(home, "projects", slug(root));
  mkdirSync(dir, { recursive: true });
  const base = (s: number) => ({ sessionId: `${name}-s`, cwd: root, gitBranch: "main", timestamp: ago(600 - s), uuid: `${name}${s}` });
  const lines = [
    { ...base(0), type: "user", message: { role: "user", content: "ship it" } },
    {
      ...base(1),
      type: "attachment",
      attachment: { type: "hook_additional_context", hookEvent: "UserPromptSubmit", toolUseID: "h1", content: ["ship; tdd"] },
    },
    {
      ...base(2),
      type: "assistant",
      message: {
        id: "m1",
        usage: { input_tokens: tokens, output_tokens: 10 },
        content: [{ type: "tool_use", id: "t1", name: "Bash", input: { command: "make" } }],
      },
    },
    {
      ...base(3),
      type: "attachment",
      attachment: { type: "hook_success", hookName: "PreToolUse:Bash", toolUseID: "t1", command: "bash guard.sh", durationMs: 40, stdout: "ok" },
    },
  ];
  writeFileSync(join(dir, "s.jsonl"), `${lines.map((l) => JSON.stringify(l)).join("\n")}\n`);
  return root;
}

// @req UI-6 UI-35
test("the CLI prints its version and help, and refuses an unknown command with exit code 2", async () => {
  const c = io();
  await main(["--version"], c.io);
  await main(["help"], c.io);
  await main(["--help"], c.io);
  assert.equal(c.out[0], VERSION);
  assert.match(c.out[1]!, /^wit .*\n\nUsage:/);
  assert.equal(c.out[2], c.out[1]);
  // 2.16 (UI-35): the help names the commands, never a removed tab; Discover's recommendations are Improvements' and its scan the Catalogue's.
  assert.doesNotMatch(c.out[1]!, /\b(Discover|Setup|Flow|Quality)\b/);
  await main(["bogus", "--project", tmp], c.io);
  assert.deepEqual(c.codes, [2]);
  assert.match(c.err[0]!, /^Unknown command bogus\n\nwit/);
  // By default the exit code is the process's.
  const before = process.exitCode;
  await main(["bogus", "--project", tmp], { error: () => {} });
  assert.equal(process.exitCode, 2);
  process.exitCode = before;
});

// @req UI-6
test("wit report sums up the numbers and the next improvements, or says none are needed", async () => {
  const busy = repo("busy", 2_000_000);
  const c = io();
  await main(["report", "--project", busy, "--range", "all"], c.io);
  const text = c.out.join("\n");
  assert.match(text, new RegExp(`^Wit: ${busy} \\(all\\)`));
  assert.match(text, /hook runs 1 \(p95 40 ms\)/);
  assert.match(text, /Hints followed 0% \(0\/1\)/);
  assert.match(text, /of 2\.0M new/);
  assert.match(text, /1\. Time every hook run \(ROI \d/);
  // The range defaults to 7 days, also when --range has no value.
  const mid = repo("mid", 50_000, false);
  const d = io();
  await main(["report", "--project", mid, "--range"], d.io);
  assert.match(d.out[0]!, /\(7d\)/);
  assert.match(d.out[0]!, /of 50k new/);
  assert.match(d.out[0]!, /None: nothing in the numbers needs attention/);
  const quiet = join(tmp, "quiet");
  mkdirSync(quiet);
  const q = report(quiet);
  assert.match(q, /\(7d\)/);
  assert.match(q, /p95 – ms/);
  assert.match(q, /Hints followed – \(0\/0\)/);
  assert.match(q, /of 0 new/);
});

// @req UI-6
test("wit ingest reads new transcripts; projects lists them, newest first", async () => {
  const root = repo("ingested", 100);
  const c = io();
  await main(["ingest", "--project", root], c.io);
  assert.match(c.out[0]!, /^Read 4 new lines in \d+ ms$/);
  await main(["ingest", "--project", root], c.io);
  assert.match(c.out[1]!, /^Read 0 new lines/, "a second read finds nothing new");
  const s = io();
  await main(["snapshot", "--project", root], s.io);
  assert.match(s.out[0]!, /^Checked the toolset of .*ingested: 1 snapshot\.$/, "the SessionStart hook's job (INV-2)");
  // The project defaults to CLAUDE_PROJECT_DIR, else the folder it runs in.
  process.env.CLAUDE_PROJECT_DIR = root;
  await main(["ingest"], c.io);
  assert.match(c.out[2]!, /^Read 0 new lines/);
  delete process.env.CLAUDE_PROJECT_DIR;
  const p = io();
  await main(["projects"], p.io);
  const today = new Date().toISOString().slice(0, 10);
  assert.ok(p.out.some((l) => l === `${today}      1 session   ${root}`), p.out.join("\n"));
});

// @req UI-7 UI-6
test("wit init times the project's hooks; --dry-run only says so and --undo restores them", async () => {
  const root = join(tmp, "timed");
  mkdirSync(join(root, ".claude"), { recursive: true });
  const settings = { hooks: { Stop: [{ hooks: [{ type: "command", command: "bash .claude/hooks/x.sh" }] }] } };
  writeFileSync(join(root, ".claude", "settings.json"), JSON.stringify(settings));
  const dry = io();
  await main(["init", "--dry-run", "--project", root], dry.io);
  assert.deepEqual(dry.out, ["settings.json: timing 1 hook command(s)"]);
  assert.equal(existsSync(join(root, ".claude", "hooks")), false, "a dry run writes nothing");
  const on = io();
  await main(["init", "--project", root], on.io);
  assert.match(on.out[0]!, /^Copied the hook timer to .*wit-time\.sh$/);
  assert.match(readFileSync(join(root, ".claude", "settings.json"), "utf8"), /wit-time\.sh bash/);
  // After an update: an older Wit's copy of the timer is replaced, and no hook is wrapped twice.
  const timer = join(root, ".claude", "hooks", "wit-time.sh");
  const shipped = readFileSync(timer, "utf8");
  writeFileSync(timer, "# an older Wit's\n");
  const again = io();
  await main(["init", "--project", root], again.io);
  assert.equal(readFileSync(timer, "utf8"), shipped);
  assert.match(again.out[1]!, /^settings\.json: nothing to wrap/);
  const off = io();
  await main(["init", "--undo", "--project", root], off.io);
  assert.deepEqual(off.out, [
    "settings.json: restored 1 hook command(s)",
    "Restart Claude Code sessions in this project: hooks load when a session starts.",
  ]);
  assert.deepEqual(JSON.parse(readFileSync(join(root, ".claude", "settings.json"), "utf8")), settings);
});

// @req UI-5 UI-6
test("wit mcp answers JSON-RPC lines on the streams it's given", async () => {
  const root = repo("mcp", 10);
  const input = new PassThrough();
  const output = new PassThrough();
  const c = io({ input, output });
  const rl = (await main(["mcp", "--project", root], c.io)) as { close(): void };
  const replies: any[] = [];
  let buf = "";
  output.on("data", (d) => {
    buf += d;
    for (let i = buf.indexOf("\n"); i !== -1; i = buf.indexOf("\n")) {
      replies.push(JSON.parse(buf.slice(0, i)));
      buf = buf.slice(i + 1);
    }
  });
  input.write("\n");
  input.write("not json\n");
  input.write(`${JSON.stringify({ jsonrpc: "2.0", method: "notifications/initialized" })}\n`);
  input.write(`${JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/call", params: { name: "wit_inventory" } })}\n`);
  for (let i = 0; i < 100 && replies.length < 2; i++) await new Promise((r) => setTimeout(r, 10));
  rl.close();
  assert.equal(replies.length, 2, "blank lines and notifications get no answer");
  assert.deepEqual(replies[0], { jsonrpc: "2.0", id: null, error: { code: -32700, message: "Parse error" } });
  assert.equal(replies[1].id, 1);
  assert.equal(replies[1].result.structuredContent.root, root);
});

// @req UI-36
test("a line that is JSON but not a request object gets Invalid Request, and the next request is answered", async () => {
  const input = new PassThrough();
  const output = new PassThrough();
  const called: string[] = [];
  const rl = serveMcp("/nowhere", input, output, { call: (name) => (called.push(name), {}) });
  const replies: unknown[] = [];
  let buf = "";
  output.on("data", (d) => {
    buf += d;
    for (let i = buf.indexOf("\n"); i !== -1; i = buf.indexOf("\n")) {
      replies.push(JSON.parse(buf.slice(0, i)));
      buf = buf.slice(i + 1);
    }
  });
  const ping = { jsonrpc: "2.0", id: 7, method: "ping" };
  // None is a request object: null, a number, a string, a boolean, an empty list, and a batch (the protocol has none).
  const lines = ["null", "5", '"ping"', "true", "[]", JSON.stringify([ping])];
  for (const l of lines) input.write(`${l}\n`);
  input.write(`${JSON.stringify(ping)}\n`);
  for (let i = 0; i < 100 && replies.length < lines.length + 1; i++) await new Promise((r) => setTimeout(r, 10));
  rl.close();
  const invalid = { jsonrpc: "2.0", id: null, error: { code: -32600, message: "Invalid Request" } };
  assert.deepEqual(replies, [...lines.map(() => invalid), { jsonrpc: "2.0", id: 7, result: {} }]);
  assert.deepEqual(called, [], "no tool ran");
  // The handler itself, as its other callers reach it (the tests, the desktop app's host).
  const ctx = { call: () => assert.fail("no tool is called") };
  for (const not of [null, 5, "ping", [ping]]) assert.deepEqual(handle(not as unknown as Message, ctx), invalid);
});

// @req UI-36
test("a request whose method or tool name isn't text is answered as an error, never thrown, and the next request is answered", async () => {
  const input = new PassThrough();
  const output = new PassThrough();
  // The server's own call: a tool name that names no tool is refused before any store is opened.
  const rl = serveMcp("/nowhere", input, output);
  const replies: unknown[] = [];
  let buf = "";
  output.on("data", (d) => {
    buf += d;
    for (let i = buf.indexOf("\n"); i !== -1; i = buf.indexOf("\n")) {
      replies.push(JSON.parse(buf.slice(0, i)));
      buf = buf.slice(i + 1);
    }
  });
  // An object that can't be turned into text: String() and a template both throw on it.
  const untext = { toString: 1 };
  const lines = [
    { jsonrpc: "2.0", id: 1, method: untext },
    { jsonrpc: "2.0", id: 2, method: 5 },
    { jsonrpc: "2.0", id: 3 },
    { jsonrpc: "2.0", id: 4, method: "tools/call", params: { name: untext } },
    { jsonrpc: "2.0", id: 5, method: "tools/call", params: { name: 5 } },
    // Not a request either way, and a notification: no answer.
    { jsonrpc: "2.0", method: untext },
    { jsonrpc: "2.0", id: 6, method: "ping" },
  ];
  for (const l of lines) input.write(`${JSON.stringify(l)}\n`);
  for (let i = 0; i < 100 && replies.length < 6; i++) await new Promise((r) => setTimeout(r, 10));
  rl.close();
  const invalid = (id: number) => ({ jsonrpc: "2.0", id, error: { code: -32600, message: "Invalid Request" } });
  const noTool = (id: number) => ({ jsonrpc: "2.0", id, result: { content: [{ type: "text", text: "No tool " }], isError: true } });
  assert.deepEqual(replies, [invalid(1), invalid(2), invalid(3), noTool(4), noTool(5), { jsonrpc: "2.0", id: 6, result: {} }]);
});

// @req PRIV-5 UI-6 PERF-5
test("wit serve reads the transcripts, listens, and opens the browser with --open", async () => {
  const root = repo("served", 10);
  const c = io();
  const s = (await main(["serve", "--project", root, "--port", "0", "--open"], c.io)) as Server;
  assert.match(c.err.join(""), /Reading .*'s transcripts…\nRead 4 lines in \d+ ms\n/);
  assert.deepEqual(c.out, ["Wit is live at http://localhost:0/ (Ctrl+C to stop)"]);
  assert.deepEqual(c.opened, ["http://localhost:0/"]);
  // Its slow answers are shared: the second read within the window is the first one's.
  const url = `http://127.0.0.1:${(s.address() as { port: number }).port}/api/overview?range=7d`;
  assert.equal((await fetch(url)).headers.get("x-wit-cache"), "miss");
  assert.equal((await fetch(url)).headers.get("x-wit-cache"), "hit");
  s.closeAllConnections();
  s.close();
  // The port comes from WIT_PORT too; without --open no browser starts.
  process.env.WIT_PORT = "0";
  const d = io();
  const t = (await main(["--project", root], d.io)) as Server;
  delete process.env.WIT_PORT;
  assert.deepEqual(d.opened, []);
  t.close();
  // And defaults to 4673, which may be taken by a running Wit.
  const e = io();
  try {
    const u = (await main(["serve", "--project", root], e.io)) as Server;
    assert.equal((u.address() as { port: number }).port, 4673);
    u.close();
  } catch (err) {
    assert.equal((err as NodeJS.ErrnoException).code, "EADDRINUSE");
  }
});

// @req SNAP-6 SNAP-5
test("wit export takes --from and --to as values (--from v2.10 is --from=v2.10; a bare --from is refused with exit 2), and --md writes History's summary as Markdown", async () => {
  assert.deepEqual(parseArgs(["export", "--from", "v2.10", "--to=v2.11", "--md"]), parseArgs(["export", "--from=v2.10", "--to", "v2.11", "--md"]));
  assert.deepEqual(parseArgs(["export", "--from", "v2.10"]).flags, { from: "v2.10" });
  for (const bad of [["--from"], ["--to"], ["--from", "--md"]]) {
    const c = io();
    await main(["export", ...bad], c.io);
    assert.deepEqual([c.err.at(-1), c.codes], ["Usage: wit export [--md] [--from <ref>] [--to <ref>] [--out <file>] [--with-prompts] [--with-authors]", [2]], bad.join(" "));
  }
  const { dir, shas } = buildCached(releases);
  // A prompt whose task is linked to c13, in the store the CLI opens.
  const ASKED = "make the invoices total right";
  const store = project(dir).db;
  store.prepare("insert into prompts (session, at, text) values ('cli', 1000, ?)").run(ASKED);
  store.prepare("insert into task_commits (task, sha, confidence, rule) values ('cli:1000', ?, 0.9, 'seeded')").run(shas.c13!);
  const c = io();
  const file = join(tmp, "v2.11.md");
  await main(["export", "--md", "--from", "v2.10", "--to", "v2.11", "--out", file, "--with-authors", "--project", dir], c.io);
  assert.deepEqual(c.codes, []);
  assert.match(c.out.at(-1)!, /^Wrote .*v2\.11\.md: History v2\.10\.1 → v2\.11\.1 \(10 commits\) as Markdown, home shown as ~, without prompt text, with authors\.$/);
  const md = readFileSync(file, "utf8");
  assert.match(md, /^# v2\.10\.1 → v2\.11\.1 \(10 commits\)\n/);
  assert.match(md, new RegExp(`\\(${shas.c13!.slice(0, 7)}, AI \\(Claude Code\\), by Ada\\)`), "marked by the linked task's session");
  assert.ok(!md.includes(ASKED), "no prompt text without --with-prompts");
  // Without --out it goes to Wit's data home; without --with-authors no one is named; --with-prompts adds each commit's prompt excerpt.
  const d = io();
  await main(["export", "--md", "--with-prompts", "--from", "v2.10", "--to", "v2.11", "--project", dir], d.io);
  assert.match(d.out.at(-1)!, /with prompt text\.$/);
  const wrote = /^Wrote (.*\.md):/.exec(d.out.at(-1)!)![1]!;
  const told = readFileSync(wrote, "utf8");
  assert.ok(wrote.startsWith(join(process.env.WIT_HOME!, "exports")) && !/\bAda\b/.test(told));
  assert.match(told, new RegExp(`\\(${shas.c13!.slice(0, 7)}, [^)]*\\).*; prompt “${ASKED}”$`, "m"));
  closeHistories();
});
