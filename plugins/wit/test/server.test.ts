import assert from "node:assert/strict";
import fs, { appendFileSync, chmodSync, existsSync, mkdirSync, mkdtempSync, realpathSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { request, type Server, ServerResponse } from "node:http";
import { syncBuiltinESMExports } from "node:module";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { after, before, test } from "node:test";
import { answer, BAD_PROJECT, project } from "../src/surfaces/api.ts";
import { pagePath, serveWeb } from "../src/surfaces/server.ts";
import { logDir, slug } from "../src/core/paths.ts";
import { settled } from "../src/collect/ensure.ts";
import { fillController } from "../src/collect/fillControl.ts";
import { emitHistory } from "../src/collect/signal.ts";
import { historyPath, openHistory } from "../src/core/history.ts";
import { openStore, raiseOverlay, VERSION } from "../src/core/store.ts";
import { spoilPage } from "./helpers/damage.ts";
import { waitFor } from "./hooks-helpers.ts";
import { Repo } from "./sdlc-helpers.ts";

const ENV = ["WIT_HOME", "WIT_DB", "WIT_PROJECT", "CLAUDE_CONFIG_DIR", "WIT_PORT"] as const;
const saved = Object.fromEntries(ENV.map((k) => [k, process.env[k]]));
const tmp = realpathSync(mkdtempSync(join(tmpdir(), "wit-server-")));
const home = join(tmp, "claude");
const projects = join(home, "projects");

before(() => {
  process.env.WIT_HOME = join(tmp, "data");
  process.env.WIT_DB = ":memory:";
  process.env.CLAUDE_CONFIG_DIR = home;
  delete process.env.WIT_PROJECT;
  delete process.env.WIT_PORT;
});

after(() => {
  for (const k of ENV) if (saved[k] === undefined) delete process.env[k];
  else process.env[k] = saved[k];
  rmSync(tmp, { recursive: true, force: true });
});

const line = (session: string, s: number, extra: Record<string, unknown>) =>
  `${JSON.stringify({
    sessionId: session,
    cwd: "/x",
    gitBranch: "main",
    timestamp: new Date(Date.now() - 60_000 + s * 1000).toISOString(),
    uuid: `${session}-${s}`,
    ...extra,
  })}\n`;

/** A project folder with no transcripts: nothing of its own for the server to watch. */
function bare(name: string) {
  const root = join(tmp, name);
  mkdirSync(root, { recursive: true });
  return root;
}

/** A project with one session that ran a skill. */
function repo(name: string) {
  const root = join(tmp, name);
  mkdirSync(join(root, ".claude", "wit"), { recursive: true });
  const dir = join(projects, slug(root));
  mkdirSync(dir, { recursive: true });
  const file = join(dir, "s1.jsonl");
  writeFileSync(
    file,
    line("s1", 0, {
      type: "assistant",
      message: { content: [{ type: "tool_use", id: "t1", name: "Skill", input: { skill: "ship" } }] },
    }),
  );
  return { root, dir, file };
}

const portOf = (s: Server) => (s.address() as { port: number }).port;

/** A request with a Host header of our choosing (fetch sets its own). */
const get = (port: number, path: string, host: string) => raw(port, path, { headers: { host } });

/** One request exactly as written (fetch tidies a path and sets its own headers): any method, target, headers and body. */
function raw(port: number, path: string, o: { method?: string; headers?: Record<string, string>; body?: string } = {}) {
  return new Promise<{ status: number; body: string; headers: Record<string, unknown> }>((ok, fail) => {
    const req = request({ host: "127.0.0.1", port, path, method: o.method ?? "GET", headers: { host: `127.0.0.1:${port}`, ...o.headers }, timeout: 5000 }, (res) => {
      let body = "";
      res.setEncoding("utf8");
      res.on("data", (c) => (body += c));
      res.on("end", () => ok({ status: res.statusCode!, body, headers: res.headers }));
    });
    req.on("timeout", () => req.destroy(new Error(`no answer to ${o.method ?? "GET"} ${path}`)));
    req.on("error", fail);
    req.end(o.body);
  });
}

/**
 * How long a stream waits for what it is told: file events reach a watcher late when the machine is busy (fseventsd
 * seconds behind), so the budget is generous; it still fails, naming what came, when the event never does.
 */
const EVENT_BUDGET_MS = 30_000;

/** Opens the live stream and reads it until `until` matches what has arrived, or its budget runs out with nothing more to read. */
async function stream(port: number, query = "") {
  const ctl = new AbortController();
  const res = await fetch(`http://127.0.0.1:${port}/api/stream${query}`, { signal: ctl.signal });
  assert.equal(res.headers.get("content-type"), "text/event-stream");
  const reader = res.body!.getReader();
  const dec = new TextDecoder();
  let text = "";
  /** The read waiting for the stream's next chunk: kept across a timed-out wait, since a read can't be taken back. */
  let next: ReturnType<typeof reader.read> | null = null;
  const until = async (re: RegExp, ms = EVENT_BUDGET_MS) => {
    const end = Date.now() + ms;
    while (!re.test(text)) {
      let timer: NodeJS.Timeout | undefined;
      const late = new Promise<"late">((ok) => { timer = setTimeout(() => ok("late"), Math.max(0, end - Date.now())); });
      const got = await Promise.race([(next ??= reader.read()), late]);
      clearTimeout(timer);
      if (got === "late") throw new Error(`timed out waiting for ${re}: ${text}`);
      next = null;
      if (got.done) break;
      text += dec.decode(got.value, { stream: true });
    }
    return text;
  };
  const close = () => {
    ctl.abort();
    return reader.cancel().catch(() => {});
  };
  return { until, close, text: () => text };
}

const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function stop(s: Server) {
  s.closeAllConnections();
  await new Promise((r) => s.close(r));
}

// @req PRIV-5
test("the web server refuses requests not addressed to localhost and anything but GET", async () => {
  const { root } = repo("guard");
  const s = await serveWeb({ root, port: 0 });
  const port = portOf(s);
  const evil = await get(port, "/api/overview", `evil.example:${port}`);
  assert.equal(evil.status, 403);
  assert.deepEqual(JSON.parse(evil.body), { error: "localhost only" });
  assert.equal((await get(port, "/", `[::1]:${port}`)).status, 200, "IPv6 loopback is local");
  const post = await fetch(`http://127.0.0.1:${port}/api/overview`, { method: "POST" });
  assert.equal(post.status, 405);
  assert.deepEqual(await post.json(), { error: "GET only" });
  assert.equal(post.headers.get("x-content-type-options"), "nosniff");
  assert.equal(post.headers.get("cache-control"), "no-store");
  await stop(s);
});

// @req PRIV-5 PKG-2
test("the web server serves the page, the tools under /api, and 404s the rest", async () => {
  const { root } = repo("pages");
  const s = await serveWeb({ root, port: 0 });
  const base = `http://localhost:${portOf(s)}`;
  for (const path of ["/", "/index.html"]) {
    const page = await fetch(base + path);
    assert.equal(page.status, 200);
    assert.match(page.headers.get("content-type")!, /^text\/html/);
    assert.match(await page.text(), /<html/i);
  }
  const short = await fetch(`${base}/api/inventory`);
  assert.equal(short.status, 200);
  assert.equal((await short.json()).root, root);
  const long = await fetch(`${base}/api/wit_items?kind=skill&range=all`);
  assert.deepEqual(
    (await long.json()).map((r: { name: string }) => r.name),
    ["ship"],
  );
  const none = await fetch(`${base}/api/nope`);
  assert.equal(none.status, 404);
  assert.deepEqual(await none.json(), { error: "no such tool" });
  const other = await fetch(`${base}/elsewhere`);
  assert.equal(other.status, 404);
  assert.deepEqual(await other.json(), { error: "not found" });
  await stop(s);
});

// @req ARCH-32 PERF-5
test("a read whose answer is a promise is awaited on GET; a read refused as Invalid is a 400 naming what it takes, thrown or rejected, and any other failure a 500", async () => {
  const { root } = repo("promised");
  const answers: Record<string, () => unknown> = {
    wit_overview: () => Promise.resolve({ later: true }),
    wit_live: () => {
      throw new Error("Invalid: at/from/to are commits (SHA, tag, release or HEAD)");
    },
    wit_items: () => Promise.reject(new Error("Invalid: detail is one of compact, teaser")),
    wit_inventory: () => Promise.reject(new Error("boom")),
  };
  const s = await serveWeb({ root, port: 0, answer: (tool) => answers[tool]!() });
  const base = `http://localhost:${portOf(s)}`;
  const got = async (tool: string) => {
    const r = await fetch(`${base}/api/${tool}`);
    return [r.status, await r.json()];
  };
  try {
    assert.deepEqual(await got("wit_overview"), [200, { later: true }]);
    assert.deepEqual(await got("wit_live"), [400, { error: "Invalid: at/from/to are commits (SHA, tag, release or HEAD)" }]);
    assert.deepEqual(await got("wit_items"), [400, { error: "Invalid: detail is one of compact, teaser" }]);
    assert.deepEqual(await got("wit_inventory"), [500, { error: "boom" }]);
  } finally {
    await stop(s);
  }
});

// @req PRIV-5
test("the page is found next to src/ or dist/, and a missing page is an error", () => {
  assert.match(pagePath(), /web[/\\]dashboard\.html$/);
  const deep = join(tmp, "pkg", "dist", "sub");
  mkdirSync(join(tmp, "pkg", "web"), { recursive: true });
  mkdirSync(deep, { recursive: true });
  writeFileSync(join(tmp, "pkg", "web", "dashboard.html"), "<html></html>");
  assert.equal(pagePath(deep), join(tmp, "pkg", "web", "dashboard.html"));
  assert.throws(() => pagePath(join(tmp, "nowhere", "a")), /dashboard\.html is missing/);
});

let n = 10;
/** Grows a transcript now and every `ms` until stopped: fs.watch can miss the first change after it starts. */
function grow(file: string, ms: number) {
  const add = () =>
    appendFileSync(
      file,
      line("s1", n++, {
        type: "assistant",
        message: { content: [{ type: "tool_use", id: `t${n}`, name: "Skill", input: { skill: "tdd" } }] },
      }),
    );
  add();
  const t = setInterval(add, ms);
  return () => clearInterval(t);
}

// @req DATA-1 PRIV-5
test("the live stream says hello, then pushes a changed event when a transcript grows", async () => {
  const a = repo("live-a");
  const b = repo("live-b");
  // No poll in reach: a changed event can only come from the watcher (after its default 750 ms debounce).
  const s = await serveWeb({ root: a.root, port: 0, pollMs: 60_000, beatMs: 60 });
  const port = portOf(s);
  const one = await stream(port);
  assert.match(await one.until(/event: hello/), new RegExp(`"root":"${a.root}"`));
  // A second page on the same project shares its watchers; a page on another project gets its own.
  const two = await stream(port, `?project=${encodeURIComponent(a.root)}`);
  await two.until(/event: hello/);
  const three = await stream(port, `?project=${encodeURIComponent(b.root)}`);
  assert.match(await three.until(/event: hello/), new RegExp(`"root":"${b.root}"`));
  const stopA = grow(a.file, 1000);
  const got = await one.until(/event: changed\ndata: \{"lines":[1-9]/);
  stopA();
  assert.match(got, /: keep-alive/, "the stream is kept open between events");
  assert.doesNotMatch(three.text(), /event: changed/, "only the project that changed is told");
  await one.close();
  await wait(50);
  await two.close();
  await three.close();
  await wait(50);
  await stop(s);
  // A shorter debounce, as asked for.
  const quick = await serveWeb({ root: b.root, port: 0, debounceMs: 10, pollMs: 60_000 });
  const four = await stream(portOf(quick));
  await four.until(/event: hello/);
  const stopB = grow(b.file, 200);
  await four.until(/event: changed\ndata: \{"lines":[1-9]/);
  stopB();
  await four.close();
  await stop(quick);
});

// @req BUD-11 DATA-1
test("a line appended to Wit's spend log (a hook injection, a judge) pushes a changed event to every open page; other files there don't", async () => {
  // Projects with no transcripts and no poll in reach: a changed event can only come from the spend log's watcher
  // (a transcript folder's late events from its making would tell the page too, without it).
  const a = bare("spend-a");
  const b = bare("spend-b");
  const s = await serveWeb({ root: a, port: 0, debounceMs: 10, pollMs: 600_000, beatMs: 60_000 });
  const port = portOf(s);
  const one = await stream(port);
  const two = await stream(port, `?project=${encodeURIComponent(b)}`);
  await one.until(/event: hello/);
  await two.until(/event: hello/);
  appendFileSync(join(process.env.WIT_HOME!, "notes.txt"), "x\n");
  await wait(300);
  assert.doesNotMatch(one.text() + two.text(), /event: changed/, "only the spend log counts");
  // A line every 500 ms until both pages are told: a busy machine's file events come late, and one made as the
  // watcher starts can be lost.
  const spend = () => appendFileSync(join(process.env.WIT_HOME!, "spend.jsonl"), `${JSON.stringify({ at: Date.now(), part: "inject", usd: null, count: 1, tokens: 12, est: true })}\n`);
  spend();
  const more = setInterval(spend, 500);
  try {
    await one.until(/event: changed/);
    await two.until(/event: changed/);
  } finally {
    clearInterval(more);
  }
  await one.close();
  await two.close();
  await wait(50);
  await stop(s);
  // A data home that can't be watched (it is a file): the page still opens; the poll catches up.
  const saved = process.env.WIT_HOME;
  process.env.WIT_HOME = join(tmp, "data", "spend.jsonl");
  const broken = await serveWeb({ root: a, port: 0, pollMs: 60_000 });
  const three = await stream(portOf(broken));
  await three.until(/event: hello/);
  await three.close();
  await stop(broken);
  process.env.WIT_HOME = saved;
});

// @req DATA-1 PRIV-5
test("a project that can't be read answers 500, and its stream stays quiet instead of failing", async () => {
  const c = repo("broken");
  // A transcript folder that vanished: watching it fails. Reading it fails Claude Code's read alone,
  // which is noted (DATA-17); a hook log that is a folder fails the project's.
  symlinkSync(join(tmp, "gone"), join(projects, `${slug(c.root)}-gone`));
  mkdirSync(join(logDir(c.root), "events.jsonl", "x"), { recursive: true });
  const s = await serveWeb({ root: c.root, port: 0, pollMs: 50 });
  const port = portOf(s);
  const r = await fetch(`http://127.0.0.1:${port}/api/overview`);
  assert.equal(r.status, 500);
  assert.match((await r.json()).error, /EISDIR/);
  const live = await stream(port);
  await live.until(/event: hello/);
  await wait(200); // a few polls, each failing to read
  assert.doesNotMatch(live.text(), /event: changed/);
  // Closing with a page still open stops its watchers too.
  const closed = new Promise((r) => s.close(r));
  s.closeAllConnections();
  await closed;
  await live.close();
});

// @req PRIV-5
test("a request that arrives as the server closes is still checked against its port", async () => {
  const { root } = repo("closing");
  const s = await serveWeb({ root, port: 0 });
  const port = portOf(s);
  // The listening socket goes before the request is answered: its port is the one asked for (0).
  s.prependListener("request", () => s.close());
  const r = await get(port, "/", `localhost:${port}`);
  assert.equal(r.status, 403);
  s.closeAllConnections();
});

// @req COACH-8 PRIV-5
test("changes (judge, feedback, reset) are taken only as a same-origin POST with Wit's header", async () => {
  const { root } = repo("writes");
  const s = await serveWeb({ root, port: 0 });
  const port = portOf(s);
  const url = `http://127.0.0.1:${port}/api/wit_prompts_reset`;
  const hdr = { "content-type": "application/json", "x-wit": "1" };
  const asGet = await fetch(url);
  assert.equal(asGet.status, 405, "a link or an image can't reset anything");
  assert.deepEqual(await asGet.json(), { error: "POST only" });
  assert.equal((await fetch(url, { method: "POST", body: "{}" })).status, 403, "no header: another site's form");
  assert.equal((await fetch(url, { method: "POST", headers: { ...hdr, origin: "https://evil.example" }, body: "{}" })).status, 403);
  const ok = await fetch(url, { method: "POST", headers: { ...hdr, origin: `http://localhost:${port}` }, body: JSON.stringify({ forget: false }) });
  assert.equal(ok.status, 200);
  assert.equal((await ok.json()).forget, false);
  for (const body of ["not json", "[1]"]) {
    const r = await fetch(url, { method: "POST", headers: hdr, body });
    assert.equal((await r.json()).forget, true, "a body that isn't an object is ignored");
  }
  const bad = await fetch(`http://127.0.0.1:${port}/api/wit_prompt_feedback`, { method: "POST", headers: hdr, body: JSON.stringify({ session: "s", at: 1, skill: "vibes" }) });
  assert.equal(bad.status, 500);
  assert.deepEqual(await bad.json(), { error: "No skill vibes" });
  await assert.rejects(fetch(url, { method: "POST", headers: hdr, body: "x".repeat(70_000) }), "an oversized body is cut off");
  await stop(s);
});

// @req PRIV-10
test("no write tool runs unless it is a POST with Wit's header from Wit's own origin, by either spelling of its address", async () => {
  const { root } = repo("writeguard");
  const { TOOLS } = await import("../src/surfaces/api.ts");
  // A recording stub: no real tool runs here (a folder dialog, a scan, a judge), only its name is kept.
  const calls: string[] = [];
  const s = await serveWeb({ root, port: 0, answer: (tool) => (calls.push(tool), { ran: tool }) });
  const port = portOf(s);
  const writes = TOOLS.filter((t) => t.write).map((t) => t.name);
  assert.ok(writes.length >= 25, `every write tool is tried (${writes.length})`);
  const json = { "content-type": "application/json" };
  const wit = { ...json, "x-wit": "1" };
  try {
    for (const name of writes) {
      const short = name.slice("wit_".length);
      for (const path of [`/api/${name}`, `/api/${short}`]) {
        const tries: [string, number, Parameters<typeof raw>[2]][] = [
          ["GET", 405, {}],
          ["GET from another site", 405, { headers: { origin: "https://evil.example" } }],
          ["HEAD", 405, { method: "HEAD" }],
          ["PUT", 405, { method: "PUT", headers: wit, body: "{}" }],
          ["DELETE", 405, { method: "DELETE", headers: wit }],
          ["OPTIONS", 405, { method: "OPTIONS", headers: { origin: "https://evil.example", "access-control-request-method": "POST", "access-control-request-headers": "x-wit" } }],
          ["POST without the header", 403, { method: "POST", headers: json, body: "{}" }],
          ["POST with another header value", 403, { method: "POST", headers: { ...json, "x-wit": "2" }, body: "{}" }],
          ["POST from another site", 403, { method: "POST", headers: { ...wit, origin: "https://evil.example" }, body: "{}" }],
          ["POST from a null origin", 403, { method: "POST", headers: { ...wit, origin: "null" }, body: "{}" }],
          ["POST from another local port", 403, { method: "POST", headers: { ...wit, origin: `http://localhost:${port + 1}` }, body: "{}" }],
        ];
        for (const [what, status, o] of tries) {
          const r = await raw(port, `${path}?id=x&on=true`, o);
          assert.equal(r.status, status, `${what} ${path}`);
          assert.equal(r.headers["access-control-allow-origin"], undefined, `${what} ${path}: no CORS header`);
        }
      }
      // Other ways to write the short address, each a plain GET: a dot segment, a backslash, the absolute form.
      for (const path of [`/api/./${short}`, `/api/y/../${short}`, `/api\\${short}`, `http://evil.example/api/${short}`]) {
        const r = await raw(port, path);
        assert.equal(r.status, 405, `GET ${path}`);
        assert.equal(r.headers["access-control-allow-origin"], undefined, `GET ${path}: no CORS header`);
      }
      assert.deepEqual(calls, [], `${name} never ran`);
      // The one request that is taken: a POST with the header from Wit's own origin (or none, a local process), by either spelling.
      for (const path of [`/api/${name}`, `/api/${short}`]) {
        const ok = await raw(port, path, { method: "POST", headers: { ...wit, origin: `http://localhost:${port}` }, body: "{}" });
        assert.deepEqual([ok.status, JSON.parse(ok.body)], [200, { ran: name }], `POST ${path}`);
        assert.equal(ok.headers["access-control-allow-origin"], undefined);
      }
      assert.deepEqual(calls.splice(0), [name, name], `${name} ran once for each spelling`);
    }
  } finally {
    await stop(s);
  }
});

// @req PRIV-6
test("a project that isn't an existing absolute folder answers 400, for reads, the stream and changes alike", async () => {
  const { root } = repo("pguard");
  const file = join(root, "a-file.txt");
  writeFileSync(file, "x");
  const s = await serveWeb({ root, port: 0 });
  const port = portOf(s);
  for (const bad of [join(tmp, "missing"), "relative/dir", file]) {
    const q = `?project=${encodeURIComponent(bad)}`;
    const r = await fetch(`http://127.0.0.1:${port}/api/overview${q}`);
    assert.equal(r.status, 400, bad);
    assert.match((await r.json()).error, /an existing folder/);
    assert.equal((await fetch(`http://127.0.0.1:${port}/api/stream${q}`)).status, 400);
    const w = await fetch(`http://127.0.0.1:${port}/api/wit_prompt_feedback`, { method: "POST", headers: { "x-wit": "1", "content-type": "application/json" }, body: JSON.stringify({ project: bad }) });
    assert.equal(w.status, 400);
  }
  assert.equal((await fetch(`http://127.0.0.1:${port}/api/overview?project=${encodeURIComponent(root)}`)).status, 200);
  assert.equal((await fetch(`http://127.0.0.1:${port}/api/overview?project=`)).status, 200, "empty means the server's own project");
  await stop(s);
});

// @req PRIV-6
test("a project the system won't even look up (a path too long, a folder that can't be entered) answers 400 as any other that isn't there, over HTTP and MCP", async (t) => {
  const { root } = repo("plookup");
  const shut = join(root, "shut");
  mkdirSync(join(shut, "inside"), { recursive: true });
  chmodSync(shut, 0);
  const s = await serveWeb({ root, port: 0 });
  t.after(async () => {
    chmodSync(shut, 0o700);
    await stop(s);
  });
  for (const bad of [`/${"a".repeat(5000)}`, join(shut, "inside")]) {
    const r = await raw(portOf(s), `/api/overview?project=${encodeURIComponent(bad)}`);
    assert.deepEqual([r.status, JSON.parse(r.body)], [400, { error: BAD_PROJECT }], bad.slice(0, 80));
    assert.throws(() => answer("wit_overview", { project: bad }, { root }), { message: `Invalid: ${BAD_PROJECT}` });
  }
});

// @req PRIV-6
test("a repeated project parameter is checked as the one that is used: the last one that isn't empty, on a read and on the stream", async () => {
  const { root } = repo("prepeat");
  const other = bare("prepeat-other");
  const calls: [string, unknown][] = [];
  const s = await serveWeb({ root, port: 0, answer: (tool, input) => (calls.push([tool, input?.project]), { ok: true }) });
  const port = portOf(s);
  const q = (...projects: string[]) => `?${projects.map((p) => `project=${encodeURIComponent(p)}`).join("&")}`;
  const missing = join(tmp, "prepeat-missing");
  try {
    for (const bad of [q(root, missing), q("", "relative/dir"), q(other, "", missing, "")]) {
      // The two tools that read no project are refused here too (over MCP they answer whatever it is).
      for (const path of ["/api/overview", "/api/stream", "/", "/api/wit_definitions", "/api/projects"]) {
        const r = await raw(port, path + bad);
        assert.deepEqual([r.status, JSON.parse(r.body)], [400, { error: "The project must be an existing folder, given as an absolute path." }], path + bad);
      }
    }
    assert.deepEqual(calls, [], "no refused request reached a tool");
    // The other way round, the last one is a real folder: it is the one answered, by the tool and by the stream.
    assert.equal((await raw(port, `/api/overview${q(missing, other)}`)).status, 200);
    assert.deepEqual(calls, [["wit_overview", other]]);
    const live = await stream(port, q(missing, other, ""));
    assert.match(await live.until(/event: hello\n.*\n/), new RegExp(`data: ${JSON.stringify({ root: other }).replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}`));
    await live.close();
  } finally {
    await stop(s);
  }
});

// @req UI-36
test("no request ends the server: a target it can't read and a project with a NUL byte get 400, and the next request is answered", async () => {
  const { root } = repo("unreadable");
  const calls: string[] = [];
  const s = await serveWeb({ root, port: 0, answer: (tool) => (calls.push(tool), { ok: true }) });
  const port = portOf(s);
  const next = async (after: string) => assert.equal((await raw(port, "/api/wit_status")).status, 200, `the request after ${after} is answered`);
  try {
    // Request targets the URL parser refuses: a browser sends the first for <img src="http://localhost:4673//">.
    for (const target of ["//", "/\\\\", "http://"]) {
      const r = await raw(port, target);
      assert.deepEqual([r.status, JSON.parse(r.body)], [400, { error: "bad request" }], target);
      await next(target);
    }
    // A NUL byte in the project: on a read, on the stream and in a change's body.
    const nul = "/api/overview?project=%2F%00x";
    for (const r of [
      await raw(port, nul),
      await raw(port, "/api/stream?project=%2F%00x"),
      await raw(port, "/api/wit_prompts_reset", { method: "POST", headers: { "x-wit": "1", "content-type": "application/json" }, body: JSON.stringify({ project: "/\0x" }) }),
    ]) {
      assert.equal(r.status, 400);
      assert.match(JSON.parse(r.body).error, /an existing folder/);
      await next("a NUL byte in the project");
    }
    assert.deepEqual(calls, Array(6).fill("wit_status"), "none of the refused requests reached a tool");
  } finally {
    await stop(s);
  }
});

// @req UI-36 DATA-18
test("a project whose store can't be opened: the stream answers 500 and the next request is answered", async () => {
  const root = bare("nostore");
  // A newer Wit's store: refused, never mended (DATA-18).
  const file = join(tmp, "newer.db");
  const newer = new DatabaseSync(file);
  newer.exec(`create table meta (key text primary key, value text); pragma user_version = ${VERSION + 1}`);
  newer.close();
  const s = await serveWeb({ root, port: 0, answer: () => ({ ok: true }) });
  const port = portOf(s);
  process.env.WIT_DB = file;
  try {
    const r = await raw(port, "/api/stream");
    assert.equal(r.status, 500);
    assert.match(JSON.parse(r.body).error, /newer Wit/);
    assert.equal((await raw(port, "/api/wit_status")).status, 200);
  } finally {
    process.env.WIT_DB = ":memory:";
    await stop(s);
  }
});

// @req UI-36
test("a transcripts folder that can't be listed: the stream opens all the same, can be closed, and the next request is answered", async (t) => {
  const { root } = repo("unlisted");
  const s = await serveWeb({ root, port: 0, answer: () => ({ ok: true }) });
  t.after(async () => {
    chmodSync(projects, 0o700);
    await stop(s);
  });
  chmodSync(projects, 0);
  for (const time of ["first", "second"]) {
    const live = await stream(portOf(s));
    await live.until(/event: hello/);
    await live.close();
    assert.equal((await raw(portOf(s), "/api/wit_status")).status, 200, time);
  }
});

// @req UI-36 DATA-1
test("a transcripts folder that can't be watched doesn't stop the project's others being watched", async (t) => {
  const { root, file } = repo("unwatched");
  const shut = join(projects, slug(root)), open = `${shut}-worktree`;
  mkdirSync(open);
  const real = fs.watch;
  const changed: Record<string, () => void> = {};
  const fake = t.mock.method(fs, "watch", ((dir: string, ...rest: any[]) => {
    if (dir === shut) throw new Error("ENOENT: it vanished");
    if (dir === open) changed[dir] = rest.at(-1);
    return (real as any)(dir, ...rest);
  }) as typeof fs.watch);
  syncBuiltinESMExports();
  const s = await serveWeb({ root, port: 0, debounceMs: 10, pollMs: 600_000, beatMs: 60_000 });
  t.after(async () => {
    fake.mock.restore();
    syncBuiltinESMExports();
    await stop(s);
  });
  const live = await stream(portOf(s));
  await live.until(/event: hello/);
  assert.deepEqual(Object.keys(changed), [open]);
  appendFileSync(file, line("s1", 5, { type: "user", message: { content: "more" } }));
  changed[open]!();
  await live.until(/event: changed/);
  await live.close();
});

// @req UI-36
test("a request that fails after its answer began is cut off, and the next request is answered", async (t) => {
  const { root } = repo("cut-off");
  const s = await serveWeb({ root, port: 0, answer: () => ({ ok: true }) });
  t.after(() => stop(s));
  const write = ServerResponse.prototype.write;
  t.mock.method(ServerResponse.prototype, "write", function (this: ServerResponse, ...args: Parameters<typeof write>) {
    if (/event: hello/.test(args[0])) throw new Error("the stream broke");
    return write.apply(this, args);
  });
  await assert.rejects(raw(portOf(s), "/api/stream"), { code: "ECONNRESET" });
  assert.equal((await raw(portOf(s), "/api/wit_status")).status, 200);
});

// @req PRIV-11
test("no answer can be framed: the page, every JSON answer (a refusal and a failure too) and the event stream carry frame-ancestors 'none' and X-Frame-Options: DENY", async () => {
  const { root } = repo("unframed");
  const answers: Record<string, () => unknown> = { wit_status: () => ({ ok: true }), wit_prompts_reset: () => ({ ok: true }), wit_inventory: () => { throw new Error("boom"); } };
  const s = await serveWeb({ root, port: 0, answer: (tool) => answers[tool]!() });
  const port = portOf(s);
  const wit = { "x-wit": "1", "content-type": "application/json" };
  // Every kind of answer the server gives, by its status.
  const asked: [string, number, Parameters<typeof raw>[2]?][] = [
    ["/", 200],
    ["/index.html", 200],
    ["/api/wit_status", 200],
    ["/api/wit_prompts_reset", 200, { method: "POST", headers: wit, body: "{}" }],
    ["//", 400],
    [`/api/wit_status?project=${encodeURIComponent(join(tmp, "unframed-missing"))}`, 400],
    ["/api/wit_status", 403, { headers: { host: `evil.example:${port}` } }],
    ["/api/wit_prompts_reset", 403, { method: "POST", body: "{}" }],
    ["/api/nope", 404],
    ["/elsewhere", 404],
    ["/api/wit_prompts_reset", 405],
    ["/api/wit_status", 405, { method: "POST" }],
    ["/api/wit_inventory", 500],
  ];
  try {
    for (const [path, status, o] of asked) {
      const r = await raw(port, path, o);
      const what = `${o?.method ?? "GET"} ${path} (${status})`;
      assert.equal(r.status, status, what);
      assert.equal(r.headers["content-security-policy"], "frame-ancestors 'none'", what);
      assert.equal(r.headers["x-frame-options"], "DENY", what);
    }
    // The stream writes its own head: it carries them too.
    const ctl = new AbortController();
    const live = await fetch(`http://127.0.0.1:${port}/api/stream`, { signal: ctl.signal });
    assert.deepEqual([live.status, live.headers.get("content-type"), live.headers.get("content-security-policy"), live.headers.get("x-frame-options")], [200, "text/event-stream", "frame-ancestors 'none'", "DENY"]);
    ctl.abort();
  } finally {
    await stop(s);
  }
});

/** A manual timer queue over a fake clock, for the server's warm-up. */
function manual() {
  let t = 1_000_000;
  const q: { at: number; fn: () => void; dead: boolean }[] = [];
  const next = () => {
    const x = q.filter((y) => !y.dead).sort((a, b) => a.at - b.at)[0];
    if (!x) return false;
    x.dead = true;
    t = Math.max(t, x.at);
    x.fn();
    return true;
  };
  return {
    now: () => t,
    tick: (ms: number) => { t += ms; },
    schedule: (fn: () => void, ms: number) => { const x = { at: t + ms, fn, dead: false }; q.push(x); return () => { x.dead = true; }; },
    next,
    drain: () => { let n = 0; while (n < 1000 && next()) n++; return n; },
  };
}

/** A server that keeps slow answers 10 s and warms them, over a fake clock and timers, counting each computation. */
/** The warm servers still open: closed after the file's tests, so a failed assertion before its stop can't keep the process alive. */
const warmOpen = new Set<Server>();
after(async () => {
  for (const s of warmOpen) if (s.listening) await stop(s);
});

async function warmServer(name: string, extra: Partial<Parameters<typeof serveWeb>[0]> = {}) {
  const { root, file } = repo(name);
  const { answer } = await import("../src/surfaces/api.ts");
  const c = manual();
  const calls: string[] = [];
  const counted = (tool: string, input: Record<string, unknown> = {}, o: { root?: string } = {}) => {
    calls.push(tool);
    return tool === "wit_prompts_reset" ? { reset: true } : answer(tool, input, o);
  };
  const s = await serveWeb({ root, port: 0, cacheMs: 10_000, warm: true, answer: counted, now: c.now, schedule: c.schedule, debounceMs: 10, pollMs: 60_000, beatMs: 60_000, ...extra });
  warmOpen.add(s);
  const base = `http://127.0.0.1:${portOf(s)}`;
  return {
    root, file, c, s, base, calls,
    count: (tool: string) => calls.filter((n) => n === tool).length,
    /** Overview's read (as the page sends it), with more of a query string. */
    over: async (q = "") => (await fetch(`${base}/api/overview?range=7d${q}`)).json(),
    /** The x-wit-cache header of a read. */
    hdr: async (path: string) => (await fetch(`${base}${path}`)).headers.get("x-wit-cache"),
    post: () => fetch(`${base}/api/wit_prompts_reset`, { method: "POST", headers: { "content-type": "application/json", "x-wit": "1" }, body: "{}" }),
    /** A write still sending its body: a request in flight (the server has counted it) until `end` is called. */
    async slowPost() {
      const req = request({ host: "127.0.0.1", port: portOf(s), path: "/api/wit_prompts_reset", method: "POST", headers: { host: `127.0.0.1:${portOf(s)}`, "content-type": "application/json", "x-wit": "1" } });
      const answered = new Promise((r) => req.on("response", (res) => { res.resume(); res.on("end", r); }));
      // The server's own handler runs first, so once this listener runs the request is counted in flight.
      const seen = new Promise((r) => s.once("request", r));
      req.write("{");
      await seen;
      return () => { req.end("}"); return answered; };
    },
  };
}

// @req PERF-5 ARCH-32
test("History's reads sit outside PERF-5's kept answers: a cached server sends wit_evolution with no x-wit-cache header, where a slow tool's says miss", async () => {
  const { SLOW_TOOLS } = await import("../src/surfaces/warm.ts");
  const { root } = repo("evolution-uncached");
  const s = await serveWeb({ root, port: 0, cacheMs: 10_000 });
  const base = `http://127.0.0.1:${portOf(s)}`;
  try {
    const hdr = async (path: string) => {
      const r = await fetch(`${base}${path}`);
      assert.equal(r.status, 200, path);
      return r.headers.get("x-wit-cache");
    };
    assert.equal(await hdr(`/api/${SLOW_TOOLS[0]}`), "miss", "the server keeps answers");
    for (const path of ["/api/wit_evolution", "/api/wit_evolution?detail=teaser", "/api/wit_evolution_page", "/api/wit_evolution_frames"]) assert.equal(await hdr(path), null, path);
  } finally {
    await stop(s);
  }
});

// @req PERF-5
test("warm-up never runs inside start, waits while a request is in flight, then warms every slow tool once", { timeout: 60_000 }, async () => {
  const { SLOW_TOOLS, WARM_INPUTS } = await import("../src/surfaces/warm.ts");
  const w = await warmServer("warm-gate");
  // The first request is answered at once: warm-up is only scheduled, never run inside start.
  assert.equal((await fetch(`${w.base}/api/wit_status`)).status, 200);
  assert.deepEqual(w.calls, ["wit_status"]);
  // While a request is in flight (a write still sending its body), warm-up waits.
  const end = await w.slowPost();
  for (let i = 0; i < 5; i++) w.c.next();
  assert.deepEqual(w.calls, ["wit_status"], "nothing warmed while the write is in flight");
  await end();
  w.c.drain();
  for (const name of SLOW_TOOLS) assert.equal(w.count(name), 1, name);
  assert.equal(w.calls.length, 2 + WARM_INPUTS.length, "the status read, the write and one warm-up step per slow tool");
  await stop(w.s);
  assert.equal(w.c.drain(), 0, "closed: no warm-up left");
});

// @req PERF-5
test("warm-up waits 200 ms after the last request", async () => {
  const w = await warmServer("warm-quiet");
  w.c.tick(5_000); // past the first round's start
  await fetch(`${w.base}/api/wit_status`);
  await wait(20);
  w.c.tick(199);
  w.c.next(); // the round starts 199 ms after the request: it waits
  assert.deepEqual(w.calls, ["wit_status"], "199 ms after a request, warm-up still waits");
  // Its next look is 250 ms on: a request 50 ms from now makes that look exactly 200 ms after it.
  w.c.tick(50);
  await fetch(`${w.base}/api/wit_status`);
  await wait(20);
  w.c.next();
  assert.equal(w.count("wit_briefing"), 1, "200 ms after a request, warm-up goes, Overview's briefing first");
  await stop(w.s);
});

// @req PERF-5
test("a slow answer is a cache hit within its window, shared with the warm-up's computation and with or without its project", async () => {
  const w = await warmServer("warm-hit");
  w.c.drain();
  const first = await w.over();
  assert.deepEqual(await w.over(`&project=${encodeURIComponent(w.root)}`), first);
  assert.equal(await w.hdr("/api/wit_overview?range=7d"), "hit");
  assert.equal(w.count("wit_overview"), 1, "shared with the warm-up's computation");
  assert.equal(await w.hdr("/api/wit_status"), null, "a tool that is never kept says nothing");
  await stop(w.s);
});

// @req PERF-5
test("a different input is a cache miss that computes its own; a tool never kept is computed every time", async () => {
  const w = await warmServer("warm-miss");
  w.c.drain();
  assert.equal(await w.hdr("/api/wit_overview?range=7d&branch=main"), "miss");
  assert.equal(w.count("wit_overview"), 2);
  assert.equal(await w.hdr("/api/wit_overview?range=7d&branch=main"), "hit", "then kept");
  await fetch(`${w.base}/api/wit_status`);
  await fetch(`${w.base}/api/wit_status`);
  assert.equal(w.count("wit_status"), 2, "cheap and sampled tools are never kept");
  await stop(w.s);
});

// @req PERF-5
test("a kept answer expires after its 10 s window", async () => {
  const w = await warmServer("warm-expiry");
  w.c.drain();
  const path = "/api/wit_overview?range=7d&branch=main";
  assert.equal(await w.hdr(path), "miss");
  w.c.tick(9_999);
  assert.equal(await w.hdr(path), "hit", "still in its window");
  w.c.tick(1);
  assert.equal(await w.hdr(path), "miss", "after the window, computed again");
  assert.equal(w.count("wit_overview"), 3);
  await stop(w.s);
});

// @req PERF-5
test("a write (POST) drops every kept answer and is never kept itself", async () => {
  const w = await warmServer("warm-post");
  w.c.drain();
  await w.over();
  assert.equal(w.count("wit_overview"), 1);
  await w.post();
  await w.post();
  assert.equal(w.count("wit_prompts_reset"), 2, "never kept");
  await w.over();
  assert.equal(w.count("wit_overview"), 2, "the write dropped the kept answer");
  await stop(w.s);
});

// @req PERF-5
test("a change on disk drops every kept answer and warms them again", async () => {
  const w = await warmServer("warm-change");
  w.c.drain();
  await w.over();
  assert.equal(w.count("wit_overview"), 1);
  const live = await stream(portOf(w.s));
  await live.until(/event: hello/);
  const stopGrow = grow(w.file, 200);
  await live.until(/event: changed\ndata: \{"lines":[1-9]/);
  stopGrow();
  await w.over();
  assert.equal(w.count("wit_overview"), 2, "the change dropped the kept answer");
  w.c.drain();
  assert.equal(w.count("wit_overview"), 2, "warm-up found it already computed");
  assert.equal(w.count("wit_health"), 2, "and warmed the rest again");
  await live.close();
  await wait(50);
  await stop(w.s);
  assert.equal(w.c.drain(), 0, "closed: no warm-up left");
});

// @req PERF-5
test("the tools kept are an option: only those are cached and warmed", async () => {
  const w = await warmServer("warm-only", { cachedTools: ["wit_status", "wit_health"] });
  w.c.drain();
  assert.deepEqual(w.calls, ["wit_health"], "only the kept slow tools are warmed");
  assert.equal(await w.hdr("/api/wit_status"), "miss");
  assert.equal(await w.hdr("/api/wit_status"), "hit");
  assert.equal(w.count("wit_status"), 1);
  assert.equal(await w.hdr("/api/wit_health?range=7d"), "hit", "warmed");
  assert.equal(await w.hdr("/api/wit_overview?range=7d"), null, "a slow tool left out is never kept");
  await w.over();
  assert.equal(w.count("wit_overview"), 2);
  await stop(w.s);
});

// @req DATA-3 DATA-4 DATA-5
test("the server's reads throttle the SDLC sources by its own clock: under a constant Date.now a report is read once that clock passes sdlcMinMs", async (t) => {
  const { project } = await import("../src/surfaces/api.ts");
  const { root } = repo("sdlc-clock");
  let clock = 5_000_000;
  const s = await serveWeb({ root, port: 0, now: () => clock, sdlcMinMs: 1_000, pollMs: 60_000, beatMs: 60_000 });
  t.after(() => stop(s));
  t.mock.method(Date, "now", () => 9_000_000);
  const reports = () => (project(root).db.prepare("select count(*) as n from test_reports").get() as { n: number }).n;
  const status = async () => assert.equal((await fetch(`http://127.0.0.1:${portOf(s)}/api/wit_status`)).status, 200);
  await status();
  assert.equal(reports(), 0);
  writeFileSync(join(root, "junit.xml"), '<testsuite><testcase name="t" time="0.5"/></testsuite>');
  clock += 999;
  await status();
  assert.equal(reports(), 0, "within sdlcMinMs of the last read: not read again");
  clock += 1;
  await status();
  assert.equal(reports(), 1, "the server's clock passed sdlcMinMs: read again, though Date.now never moved");
});

// @req DATA-1 DATA-15
test("new lines still drop the kept answers and tell the page when the SDLC read after them fails", async (t) => {
  const { project } = await import("../src/surfaces/api.ts");
  const w = await warmServer("sdlc-throws", { sdlcMinMs: 0, beatMs: 100 });
  t.after(() => stop(w.s));
  w.c.drain();
  await w.over();
  assert.equal(w.count("wit_overview"), 1);
  project(w.root).git = () => {
    throw new Error("git went away");
  };
  const live = await stream(portOf(w.s));
  t.after(() => live.close());
  await live.until(/event: hello/);
  t.after(grow(w.file, 200));
  await live.until(/event: changed\ndata: \{"lines":[1-9]/);
  await w.over();
  assert.equal(w.count("wit_overview"), 2, "the lines read before the SDLC read failed dropped the kept answer");
});

// ---------- History: ref changes and progress reach the page (DATA-15) ----------

/** A git repository with one commit, named as git names it. */
function gitRepo() {
  const r = new Repo();
  r.commit("feat: a", { "a.ts": "export const a = 1;\n" }, Date.now() - 60_000);
  r.root = realpathSync(r.root);
  return r;
}
/** How many requests the root's in-memory history.db was ever given (ids are never reused). */
const everAsked = (root: string) =>
  (openHistory(root, { path: null })!.db.prepare("select seq from sqlite_sequence where name = 'history_requests'").get() as { seq: number } | undefined)?.seq ?? 0;
/** Runs `fn` with WIT_HISTORY_FILL set to `mode`, as a server process would have it. */
async function withMode<T>(mode: string, fn: () => Promise<T>): Promise<T> {
  process.env.WIT_HISTORY_FILL = mode;
  try {
    return await fn();
  } finally {
    process.env.WIT_HISTORY_FILL = "off";
  }
}

// @req DATA-15
test("with a page open, the server's poll reads the SDLC sources too: a commit and a tag each produce a head-moved request by the next poll", async (t) => {
  const r = gitRepo();
  await withMode("complete", async () => {
    // Each SDLC read asks the server's clock first: what History had been asked before each read, read by read.
    const before: number[] = [];
    const now = () => (before.push(everAsked(r.root)), Date.now());
    const s = await serveWeb({ root: r.root, port: 0, pollMs: 100, sdlcMinMs: 0, beatMs: 60_000, now });
    const page = await stream(portOf(s));
    t.after(async () => {
      await page.close();
      await stop(s);
    });
    /** After `change`, the first read asks History once more: the read after it finds one more request than the read before. */
    const askedByNextRead = async (change: () => void, what: string) => {
      change();
      const k = before.length;
      assert.ok(await waitFor(() => before.length >= k + 2, 5000), `two reads after ${what}`);
      assert.equal(before[k + 1], before[k]! + 1, `${what}: asked by the first read after it (${before.slice(k, k + 2)})`);
    };
    await page.until(/event: hello/);
    assert.ok(await waitFor(() => before.length >= 2, 5000), "two reads with the page open");
    assert.deepEqual(before.slice(0, 2), [0, 1], "History is told of HEAD by the first read");
    await askedByNextRead(() => r.commit("feat: b", { "b.ts": "export const b = 1;\n" }, Date.now() - 30_000), "a commit");
    await askedByNextRead(() => r.tag("v1.0.0", Date.now() - 20_000), "a tag");
    assert.equal(everAsked(r.root), 3);
    // Every poll is a read: each changed event a poll sent came after its own SDLC read.
    const polls = ((await page.until(/(event: changed[^]*){3}/)).match(/event: changed/g) ?? []).length;
    assert.ok(before.length >= polls, `${before.length} reads for ${polls} polls`);
    await settled(r.root);
  });
});

// @req DATA-15
test("an in-process fill tells the open page: event: history with {filled, total, inputs_version, head, folded_pos} after each transaction", async (t) => {
  const r = gitRepo();
  await withMode("complete", async () => {
    // :memory: keeps history.db in this process: no data_version to poll, so every event is the controller's.
    const s = await serveWeb({ root: r.root, port: 0, pollMs: 100, sdlcMinMs: 0, beatMs: 60_000, historyPollMs: 50 });
    emitHistory(r.root); // with no page open: told to no one
    const page = await stream(portOf(s));
    t.after(async () => {
      await page.close();
      await stop(s);
    });
    const text = await page.until(/event: history\ndata: \{"filled":1,"total":1,/);
    const last = JSON.parse(text.split("event: history\ndata: ").at(-1)!.split("\n")[0]!);
    assert.deepEqual(Object.keys(last), ["filled", "total", "inputs_version", "head", "folded_pos"]);
    assert.equal(last.head.sha, r.git("rev-parse", "HEAD").trim());
    assert.equal(last.folded_pos, null);
    await settled(r.root);
  });
});

// @req DATA-15
test("a filler in another process is heard through history.db's data_version, checked on its own interval while a page is open; a history.db that appears or can't be read is no error", async (t) => {
  const saved = process.env.WIT_DB;
  process.env.WIT_DB = join(tmp, "dv", "wit.db");
  t.after(() => void (process.env.WIT_DB = saved));
  const { root } = repo("history-dv");
  const path = historyPath(root)!;
  mkdirSync(join(tmp, "dv"), { recursive: true });
  writeFileSync(path, "not yet a database\n");
  const s = await serveWeb({ root, port: 0, pollMs: 60_000, beatMs: 60_000, historyPollMs: 50 });
  const page = await stream(portOf(s));
  t.after(async () => {
    await page.close();
    await stop(s);
  });
  await page.until(/event: hello/);
  await wait(200);
  rmSync(path);
  await wait(200);
  const other = openHistory(root, { path, filler: true });
  await wait(200);
  assert.doesNotMatch(page.text(), /event: history/, "nothing written yet");
  other.db.prepare("insert into history_requests (kind, payload, at) values ('intent', null, 1)").run();
  await page.until(/event: history\ndata: \{"filled":0,"total":0,/);
  other.db.close();
});

// @req DATA-19 DATA-15
test("a damaged store met while telling the page of History's progress ends nothing: that signal is skipped, the next answer mends the store, and the signals go on", async (t) => {
  const saved = process.env.WIT_DB;
  const file = (process.env.WIT_DB = join(tmp, "spoiled", "wit.db"));
  t.after(() => void (process.env.WIT_DB = saved));
  const { root } = repo("history-spoiled");
  const filler = openHistory(root, { path: historyPath(root)!, filler: true });
  const write = () => filler.db.prepare("insert into history_requests (kind, payload, at) values ('intent', null, 1)").run();
  const s = await serveWeb({ root, port: 0, pollMs: 60_000, beatMs: 60_000, historyPollMs: 20 });
  const page = await stream(portOf(s));
  t.after(async () => {
    await page.close();
    await stop(s);
    filler.db.close();
  });
  const heard = () => page.text().match(/event: history/g)?.length ?? 0;
  await page.until(/event: hello/);
  await wait(200);
  write();
  await page.until(/event: history/);
  // Spoiled under the server's feet; opened again, so that no page of it is still held in memory.
  const p = project(root);
  raiseOverlay(p.db);
  p.db.close();
  spoilPage(file, "meta");
  p.db = openStore(file);
  for (let i = 0; i < 3; i++) {
    write();
    await wait(100);
  }
  assert.equal(heard(), 1);
  assert.equal((await raw(portOf(s), "/api/overview")).status, 200);
  assert.ok(existsSync(`${file}.broken`), "mended by the answer");
  write();
  await page.until(/event: history[^]*event: history/);
});

// @req DATA-15
test("in spawn mode the server checks history.db's data_version once a second by default", async (t) => {
  const saved = process.env.WIT_DB;
  process.env.WIT_DB = join(tmp, "dv2", "wit.db");
  t.after(() => void (process.env.WIT_DB = saved));
  // No repository: ingest leaves History alone, so no filler is spawned.
  const { root } = repo("history-dv-spawn");
  const other = openHistory(root, { path: historyPath(root)!, filler: true });
  await withMode("spawn", async () => {
    const s = await serveWeb({ root, port: 0, pollMs: 60_000, beatMs: 60_000 });
    const page = await stream(portOf(s));
    t.after(async () => {
      await page.close();
      await stop(s);
    });
    await page.until(/event: hello/);
    await wait(1200);
    other.db.prepare("insert into history_requests (kind, payload, at) values ('intent', null, 1)").run();
    await page.until(/event: history/, 5000);
  });
  other.db.close();
});

// @req DATA-15
test("serveWeb({fill}) binds a fill controller to its root while it listens: refs reads HEAD now and tells the page, until and resume move the held fill, and closing stops what it holds", async (t) => {
  const r = gitRepo();
  await withMode("complete", async () => {
    const fill = fillController({ held: true });
    const s = await serveWeb({ root: r.root, port: 0, pollMs: 60_000, beatMs: 60_000, fill });
    const page = await stream(portOf(s));
    t.after(() => page.close());
    await page.until(/event: hello/);
    fill.refs();
    await page.until(/event: changed/);
    await page.until(/event: history\ndata: \{"filled":0,"total":0,/);
    assert.equal(everAsked(r.root), 1, "HEAD asked for by the read refs made now");
    await fill.until({ readiness: "tier0" });
    await page.until(/event: history\ndata: \{"filled":1,"total":1,/);
    const before = (page.text().match(/event: history/g) ?? []).length;
    await fill.resume();
    await page.until(new RegExp(`(event: history[^]*){${before + 1}}`));
    await fill.reset();
    let done = false;
    void settled(r.root).then(() => (done = true));
    await stop(s);
    assert.ok(await waitFor(() => done, 5000), "closed: the fill it held stopped");
  });
});
