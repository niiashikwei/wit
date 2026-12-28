import assert from "node:assert/strict";
import { appendFileSync, mkdirSync, mkdtempSync, realpathSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { request, type Server } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, test } from "node:test";
import { pagePath, serveWeb } from "../src/surfaces/server.ts";
import { slug } from "../src/core/paths.ts";
import { settled } from "../src/collect/ensure.ts";
import { fillController } from "../src/collect/fillControl.ts";
import { emitHistory } from "../src/collect/signal.ts";
import { historyPath, openHistory } from "../src/core/history.ts";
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
function get(port: number, path: string, host: string) {
  return new Promise<{ status: number; body: string }>((ok, fail) => {
    const req = request({ host: "127.0.0.1", port, path, headers: { host } }, (res) => {
      let body = "";
      res.setEncoding("utf8");
      res.on("data", (c) => (body += c));
      res.on("end", () => ok({ status: res.statusCode!, body }));
    });
    req.on("error", fail);
    req.end();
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
  // A transcript folder that vanished: watching it fails, and so does reading it.
  symlinkSync(join(tmp, "gone"), join(projects, `${slug(c.root)}-gone`));
  const s = await serveWeb({ root: c.root, port: 0, pollMs: 50 });
  const port = portOf(s);
  const r = await fetch(`http://127.0.0.1:${port}/api/overview`);
  assert.equal(r.status, 500);
  assert.match((await r.json()).error, /ENOENT/);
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
