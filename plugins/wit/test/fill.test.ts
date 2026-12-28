// The History filler (DATA-15): fillStep and its schedule, the lease, the fill modes, the one limits
// object, failures and their backoff, and the detached history-fill bin.
import assert from "node:assert/strict";
import { execFileSync, spawn, spawnSync } from "node:child_process";
import { EventEmitter } from "node:events";
import { existsSync, mkdirSync, readdirSync, readFileSync, realpathSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { pathToFileURL } from "node:url";
import { DatabaseSync } from "node:sqlite";
import { test } from "node:test";
import { LIMITS } from "../src/core/limits.ts";
import { MAX_FILES } from "../src/collect/codescan.ts";
import { HX_LIMITS } from "../web/src/history/lod.js";
import { DEFAULTS, normalise } from "../src/core/config.ts";
import { type FillDeps, fillMode, type FillState, fillStep, type Lease, runFill, type Work } from "../src/collect/fill.ts";
import { acquire, openLock, PROCS, type Procs, self, write } from "../src/collect/lease.ts";
import { type BinDeps, fillerArgv, type Gate, historyFill, holdFill, KEEP_GIT_MS, renice, spawnFiller, startFill } from "../src/collect/filler.ts";
import { fillerMain } from "../src/collect/filler-bin.ts";
import { failuresPath, FillBlocked, noteStart, readRecord } from "../src/collect/fillBlocked.ts";
import { readRefs } from "../src/collect/git.ts";
import { type GitRun, KEEP_MAX, keptGit, runGit } from "../src/collect/gitrun.ts";
import { projectRoot, slug } from "../src/core/paths.ts";
import { type History, openHistory } from "../src/core/history.ts";
import { REPO, tempDir, waitFor, Wit } from "./hooks-helpers.ts";

/** A requirement's row text in REQUIREMENTS.md. */
const row = (id: string) => readFileSync(join(REPO, "REQUIREMENTS.md"), "utf8").split("\n").find((l) => l.startsWith(`| ${id} |`))!;

// @req DATA-15
test("every scale constant is a field of one limits object, whose production defaults are the ones the requirement names", () => {
  const named = /`limits` object[^:]*: ([^.]+)\./.exec(row("DATA-15"))![1]!;
  const value = (label: string) => {
    const m = new RegExp(`${label} ([\\d,]+)(%?)`).exec(named);
    assert.ok(m, `the requirement names ${label}`);
    return Number(m[1]!.replace(/,/g, "")) / (m[2] ? 100 : 1);
  };
  assert.deepEqual(LIMITS, {
    horizon: value("horizon"),
    scopeCap: value("scope cap"),
    gcSlack: value("GC slack"),
    frameBuckets: value("frame buckets"),
    aggregate3d: value("3D aggregate"),
    couplingSkip: value("coupling skip"),
    SVG_MAX_NODES: value("SVG_MAX_NODES"),
  });
  assert.ok(Object.isFrozen(LIMITS), "one object, never changed in place: a scenario passes its own");
});

// @req DATA-15 PERF-8
test("the limits object's Map fields are the ones the page draws by and the bench measures: SVG_MAX_NODES and the 3D aggregate are lod.js's HX_LIMITS, the scope cap the scan's MAX_FILES", () => {
  assert.deepEqual(
    { SVG_MAX_NODES: LIMITS.SVG_MAX_NODES, aggregate3d: LIMITS.aggregate3d, scopeCap: LIMITS.scopeCap },
    { SVG_MAX_NODES: HX_LIMITS.SVG_MAX_NODES, aggregate3d: HX_LIMITS.d3Aggregate, scopeCap: MAX_FILES },
  );
});

// @req DATA-15
test("WIT_HISTORY_FILL picks the fill mode: off (the unit tests' setting), complete in-process, else the detached filler", () => {
  assert.equal(fillMode(), "off", "the test preload turns filling off");
  assert.equal(process.env.WIT_HISTORY_FILL, "off");
  assert.equal(new Wit().env.WIT_HISTORY_FILL, "off", "and the harness passes it to the processes it starts");
  assert.equal(fillMode("off"), "off");
  assert.equal(fillMode("complete"), "complete");
  assert.equal(fillMode(""), "spawn", "unset: production's detached filler");
  assert.equal(fillMode("partial"), "spawn", "an unknown value is production's, never a partial fill: the controller drives those");
  delete process.env.WIT_HISTORY_FILL;
  try {
    assert.equal(fillMode(), "spawn", "unset");
  } finally {
    process.env.WIT_HISTORY_FILL = "off";
  }
});

// @req DATA-15
test("history.background in wit.json limits the whole-history fill to Tier 0 when false; it is on by default and a value of the wrong shape keeps it on", () => {
  assert.deepEqual(DEFAULTS.history, { background: true });
  assert.equal(normalise({ history: { background: false } }).history.background, false);
  assert.equal(normalise({ history: { background: true } }).history.background, true);
  for (const history of [{ background: "no" }, "off", null, [], {}]) assert.equal(normalise({ history }).history.background, true, JSON.stringify(history));
  assert.notEqual(normalise({}).history, DEFAULTS.history, "a fresh object every time");
});

// ---------- fillStep: the order, the tiers, the lease ----------

let roots = 0;
/** A fresh in-memory history.db, as the filler opens it. */
const historyDb = () => openHistory(`/work/fill-${roots++}`, { path: null, filler: true }).db;
const ask = (db: DatabaseSync, kind: string, payload: unknown = null) =>
  Number(db.prepare("insert into history_requests (kind, payload, at) values (?, ?, 0)").run(kind, payload === null ? null : typeof payload === "string" ? payload : JSON.stringify(payload)).lastInsertRowid);
const pending = (db: DatabaseSync) => (db.prepare("select id from history_requests order by id").all() as { id: number }[]).map((r) => r.id);
const meta = (db: DatabaseSync, key: string) => (db.prepare("select value from meta where key = ?").get(key) as { value: string } | undefined)?.value;
/** Work that records each job and finishes it at once (or after `parts` pieces), writing a note per piece. */
function recorder(db: DatabaseSync, { refs = "r1" as string | null, parts = 1 } = {}) {
  const jobs: { kind: string; tier: number; ids: number[] }[] = [];
  const ctxs: unknown[] = [];
  let piece = 0;
  const work: Work = {
    run(job, ctx) {
      jobs.push({ kind: job.kind, tier: job.tier, ids: job.ids });
      ctxs.push(ctx);
      const n = ++piece;
      return { done: n % parts === 0, write: () => void db.prepare("insert or replace into meta (key, value) values (?, ?)").run(`piece:${n}`, job.kind) };
    },
    refs: () => refs,
  };
  return { work, jobs, ctxs };
}
const anyone: Lease = { write: (fn) => (fn(), true) };
function deps(db: DatabaseSync, work: Work, over: Partial<FillDeps> = {}): FillDeps {
  return { git: () => ({ ok: true, code: 0, stdout: "" }), db, now: () => 1_000, lease: anyone, limits: LIMITS, work, background: true, backgroundLock: () => true, ...over };
}
/** Steps until there is no work, returning why it stopped. */
function drain(d: FillDeps) {
  let state: FillState = { steps: 0 };
  for (;;) {
    const r = fillStep(state, d);
    if (r.stop) return { stop: r.stop, state: r.state };
    state = r.state;
  }
}

// @req DATA-15
test("the fill order: priority requests (the page's before MCP's), range intents, new commits after HEAD moved, tags, then everything else", () => {
  const db = historyDb();
  const moved1 = ask(db, "head moved");
  const mcp = ask(db, "priority", { source: "mcp", range: { from: "a", to: "b" } });
  const range = ask(db, "intent", { range: { from: "a", to: "b" } });
  const page = ask(db, "priority", { source: "page", range: { from: "c", to: "d" } });
  const moved2 = ask(db, "head moved");
  const { work, jobs, ctxs } = recorder(db);
  const d = deps(db, work);
  const end = drain(d);
  assert.deepEqual(jobs, [
    { kind: "priority", tier: 2, ids: [page] },
    { kind: "priority", tier: 2, ids: [mcp] },
    { kind: "intent", tier: 2, ids: [range] },
    { kind: "head moved", tier: 0, ids: [moved1, moved2] },
    { kind: "tags", tier: 0, ids: [] },
    { kind: "background", tier: 0, ids: [] },
  ]);
  assert.deepEqual(end, { stop: "no work", state: { steps: 6 } });
  assert.deepEqual(pending(db), [], "each request deleted in the transaction that completed it");
  assert.equal(meta(db, "intent"), undefined, "a range intent never sets the repo's flag");
  assert.deepEqual(ctxs[0], { git: d.git, limits: LIMITS, now: 1_000 }, "work gets git, the limits and the clock");
  assert.deepEqual(drain(d), { stop: "no work", state: { steps: 0 } }, "nothing left: the filler exits");
});

// @req DATA-15
test("Tier 0 until intent: new commits, tags and the rest read no blobs until the repo's intent is recorded, a flag that outlives the filler", () => {
  const path = join(tempDir("wit-fill-"), "h.history.db");
  let db = openHistory("/work/p", { path, filler: true }).db;
  const first = recorder(db);
  ask(db, "head moved");
  drain(deps(db, first.work));
  assert.deepEqual(first.jobs.map((j) => `${j.kind}:${j.tier}`), ["head moved:0", "tags:0", "background:0"]);
  const intent = ask(db, "intent", { repo: true });
  const second = recorder(db);
  drain(deps(db, second.work));
  assert.equal(meta(db, "intent"), "1", "copied into the meta flag");
  assert.deepEqual(pending(db), [], "and the intent row consumed with it");
  assert.deepEqual(second.jobs.map((j) => `${j.kind}:${j.tier}`), ["tags:2", "background:2"], "what was read at Tier 0 is read again at Tier 2; a repo-only intent is no work itself");
  assert.ok(intent > 0);
  db.close();
  db = openHistory("/work/p", { path, filler: true }).db;
  ask(db, "head moved");
  const third = recorder(db);
  drain(deps(db, third.work));
  assert.deepEqual(third.jobs.map((j) => `${j.kind}:${j.tier}`), ["head moved:2"], "after a restart, still Tier 2");
  db.close();
});

// @req DATA-15
test("range-less intents are served as one job that sets the repo's flag when any of them asks for it, whichever came first", () => {
  for (const order of [[{ flag: "x" }, {}, { repo: true }], [{ repo: true }, {}]]) {
    const db = historyDb();
    for (const payload of order) ask(db, "intent", payload);
    const { work, jobs } = recorder(db);
    drain(deps(db, work));
    assert.equal(meta(db, "intent"), "1", JSON.stringify(order));
    assert.deepEqual(pending(db), []);
    assert.deepEqual(jobs.map((j) => `${j.kind}:${j.tier}`), ["tags:2", "background:2"], JSON.stringify(order));
  }
  const db = historyDb();
  ask(db, "intent", { flag: "x" });
  ask(db, "intent", {});
  drain(deps(db, recorder(db).work));
  assert.equal(meta(db, "intent"), undefined, "none asked for the repo");
  assert.deepEqual(pending(db), []);
});

// @req DATA-15
test("history.background off keeps the whole-history step at Tier 0: once the asked-for ranges are done it reads no blobs", () => {
  const db = historyDb();
  ask(db, "intent", { repo: true, range: { from: "a", to: "b" } });
  const { work, jobs } = recorder(db);
  drain(deps(db, work, { background: false }));
  assert.deepEqual(jobs.map((j) => `${j.kind}:${j.tier}`), ["intent:2", "tags:2", "background:0"]);
  assert.equal(meta(db, "intent"), "1", "a range intent that also asks for the repo sets the flag when its range is done");
});

// @req DATA-15
test("only the whole-history step takes background.lock: when it is busy the filler finishes steps 1 to 3 and stops", () => {
  const db = historyDb();
  ask(db, "head moved");
  ask(db, "priority", { source: "page" });
  const { work, jobs } = recorder(db);
  let asked = 0;
  const end = drain(deps(db, work, { backgroundLock: () => (asked++, false) }));
  assert.deepEqual(jobs.map((j) => j.kind), ["priority", "head moved", "tags"]);
  assert.equal(end.stop, "background busy");
  assert.equal(asked, 1, "asked for only once steps 1 to 3 had nothing left");
  assert.equal(meta(db, "background_tier"), undefined);
});

// @req DATA-15
test("a job done in pieces writes each piece in its own transaction, and its request is deleted only with the last", () => {
  const db = historyDb();
  const id = ask(db, "priority", { source: "mcp" });
  const { work } = recorder(db, { parts: 3 });
  const d = deps(db, work);
  let state: FillState = { steps: 0 };
  for (const n of [1, 2]) {
    state = fillStep(state, d).state;
    assert.equal(meta(db, `piece:${n}`), "priority");
    assert.deepEqual(pending(db), [id], `still pending after piece ${n}`);
  }
  const last = fillStep(state, d);
  assert.deepEqual([last.job?.kind, last.state.steps, pending(db)], ["priority", 3, []]);
});

// @req DATA-15
test("a filler that lost its lease stops at its next step and writes nothing, its request left for the new holder", () => {
  const db = historyDb();
  const id = ask(db, "head moved");
  const p: Procs = { alive: () => false, stop: () => {} };
  acquire(db, "fill", { ...self(), token: "old" }, { procs: p, now: 0, seen: new Map() });
  acquire(db, "fill", { ...self(), token: "new" }, { procs: p, now: 0, seen: new Map() });
  const { work } = recorder(db);
  const r = fillStep({ steps: 0 }, deps(db, work, { lease: { write: (fn) => write(db, "fill", "old", fn) } }));
  assert.deepEqual([r.stop, r.state.steps], ["lease lost", 0]);
  assert.deepEqual(pending(db), [id]);
  assert.equal(meta(db, "piece:1"), undefined, "its piece was not written");
});

// @req DATA-15
test("a request whose payload can't be read is still served and consumed; tags wait while git can't name the refs", () => {
  const db = historyDb();
  ask(db, "priority", "{not json");
  const { work, jobs } = recorder(db, { refs: null });
  drain(deps(db, work));
  assert.deepEqual(jobs.map((j) => j.kind), ["priority", "background"]);
  assert.deepEqual(pending(db), []);
});

// @req DATA-15
test("runFill steps until there is no work, yielding between steps so the lease's timer can run, and stops between steps when asked", async () => {
  const db = historyDb();
  ask(db, "head moved");
  const { work } = recorder(db);
  let yields = 0;
  const pause = async () => void yields++;
  assert.deepEqual(await runFill(deps(db, work), { pause }), { steps: 3, stop: "no work" });
  assert.equal(yields, 3);
  ask(db, "head moved");
  let asked = 0;
  assert.deepEqual(await runFill(deps(db, work), { pause, stopping: () => asked++ > 0 }), { steps: 1, stop: "stopping" });
  assert.deepEqual(pending(db), []);
  ask(db, "head moved");
  assert.deepEqual(await runFill(deps(db, work)), { steps: 1, stop: "no work" }, "by default it yields to the event loop");
});

// @req DATA-15
test("runFill asks a hold before each step, the first too, and waits on it: true takes the step, false stops the fill there", async () => {
  const db = historyDb();
  ask(db, "head moved");
  const { work, jobs } = recorder(db);
  const asked: number[] = [];
  const hold = async () => (asked.push(jobs.length), asked.length < 3);
  assert.deepEqual(await runFill(deps(db, work), { pause: async () => {}, hold }), { steps: 2, stop: "stopping" });
  assert.deepEqual(asked, [0, 1, 2], "asked before each step, with the step not yet taken");
});

// @req DATA-15 DATA-14
test("a piece can ask the fill to wait while git streams: runFill waits for it, so timers run meanwhile, then steps on", async () => {
  const db = historyDb();
  ask(db, "head moved");
  let streamed = false;
  const seen: boolean[] = [];
  const work: Work = {
    run: () => {
      seen.push(streamed);
      if (streamed) return { done: true };
      // git's next output arrives on a timer, as a stream's does.
      return { done: false, wait: new Promise<void>((r) => setTimeout(() => ((streamed = true), r()), 5)) };
    },
    refs: () => null,
  };
  const first = fillStep({ steps: 0 }, deps(db, work));
  assert.ok(first.wait instanceof Promise, "the step hands the wait on");
  await first.wait;
  ask(db, "head moved");
  streamed = false;
  seen.length = 0;
  assert.deepEqual(await runFill(deps(db, work), { pause: async () => {} }), { steps: 3, stop: "no work" });
  assert.deepEqual(seen, [false, true, true], "the next piece ran only once git had more");
});

// ---------- The bin: history-fill, and the modes that start it ----------

/** A git repository with one commit and one tag, for a filler to read. */
function gitRepo() {
  const d = tempDir("wit-fill-git-");
  const g = (...args: string[]) => execFileSync("git", ["-C", d, ...args], { env: { ...process.env, GIT_AUTHOR_NAME: "a", GIT_AUTHOR_EMAIL: "a@b", GIT_COMMITTER_NAME: "a", GIT_COMMITTER_EMAIL: "a@b" } });
  g("init", "-q", "-b", "main");
  writeFileSync(join(d, "a.ts"), "export const a = 1;\n");
  g("add", ".");
  g("commit", "-qm", "feat: a");
  g("tag", "v1.0.0");
  return realpathSync(d);
}
/** The bin's dependencies for a test: a history.db file in its own folder, no renice, no SIGTERM handler, its work recorded. */
function bin(root: string, over: Partial<BinDeps> = {}) {
  const path = join(tempDir("wit-fill-bin-"), "h.history.db");
  const jobs: string[] = [];
  let term: (() => void) | null = null;
  let niced = 0;
  const d: Partial<BinDeps> = {
    path,
    nice: () => void niced++,
    onTerm: (fn) => void (term = fn),
    work: (_root, git) => ({ run: (job) => (jobs.push(`${job.kind}:${job.tier}`), { done: true }), refs: () => readRefs(root, git)?.hash ?? null }),
    lock: () => openLock(join(dirname(path), "background.lock")),
    ...over,
  };
  return { d, path, jobs, term: () => term, niced: () => niced };
}
const leaseRows = (path: string) => new DatabaseSync(path, { readOnly: true }).prepare("select count(*) as n from lease").get()!.n;

// @req DATA-15
test("the bin renices itself, takes the lease, fills until there is no work, then gives the lease and background.lock back and resets its failures", async () => {
  const root = gitRepo();
  const b = bin(root);
  assert.equal(await historyFill(root, b.d), 0);
  assert.deepEqual(b.jobs, ["tags:0", "background:0"], "nothing asked for: Tier 0 only");
  assert.equal(b.niced(), 1);
  assert.equal(typeof b.term(), "function", "a SIGTERM handler is in place");
  assert.equal(leaseRows(b.path), 0, "the lease given back");
  assert.equal(new DatabaseSync(join(dirname(b.path), "background.lock")).prepare("select count(*) as n from lease").get()!.n, 0, "and background.lock");
  assert.equal(existsSync(failuresPath(b.path)), false, "a clean exit leaves no failure counted");
  const again = bin(root, { path: b.path });
  assert.equal(await historyFill(root, again.d), 0);
  assert.deepEqual(again.jobs, [], "nothing left: it exits at once");
});

// @req DATA-15
test("a second filler finds the lease held and exits at once, counting no failure; a history.db from a newer Wit is never filled", async () => {
  const root = gitRepo();
  const b = bin(root);
  const h = openHistory(root, { path: b.path, filler: true });
  acquire(h.db, "fill", { ...self(), pid: process.pid, token: "live" }, { procs: PROCS, now: 0, seen: new Map() });
  assert.equal(await historyFill(root, b.d), 0);
  assert.deepEqual(b.jobs, []);
  assert.equal(existsSync(failuresPath(b.path)), false);
  h.db.exec("delete from lease; pragma user_version = 99");
  assert.equal(await historyFill(root, b.d), 0);
  assert.deepEqual(b.jobs, [], "needs a newer Wit");
  assert.equal(leaseRows(b.path), 0, "and it took no lease");
});

// @req DATA-15
test("a filler handed a lease its controller saw stuck takes it over at once and stops the stuck holder", async () => {
  const root = gitRepo();
  const stopped: number[] = [];
  const b = bin(root, { procs: { alive: () => true, stop: (pid) => void stopped.push(pid) } });
  const h = openHistory(root, { path: b.path!, filler: true });
  acquire(h.db, "fill", { ...self(), pid: 4242, token: "stuck", counter: 7 }, { procs: PROCS, now: 0, seen: new Map() });
  assert.equal(await historyFill(root, b.d), 0, "not seen stuck: it leaves it");
  assert.deepEqual(b.jobs, []);
  assert.equal(await historyFill(root, { ...b.d, take: [{ token: "stuck", counter: 7 }] }), 0);
  assert.deepEqual(stopped, [4242]);
  assert.deepEqual(b.jobs, ["tags:0", "background:0"]);
});

// @req DATA-15
test("background.lock follows the same rules: a holder the controller saw stuck is taken over and stopped, so the whole-history step isn't blocked for good", async () => {
  const root = gitRepo();
  const stopped: number[] = [];
  const b = bin(root, { procs: { alive: () => true, stop: (pid) => void stopped.push(pid) } });
  const lock = openLock(join(dirname(b.path), "background.lock"));
  acquire(lock, "background", { ...self(), pid: 4243, token: "stuck-lock", counter: 3 }, { procs: PROCS, now: 0, seen: new Map() });
  assert.equal(await historyFill(root, b.d), 0, "busy, and not seen stuck: steps 1 to 3 only");
  assert.deepEqual(b.jobs, ["tags:0"]);
  assert.equal(await historyFill(root, { ...b.d, take: [{ token: "stuck-lock", counter: 3 }] }), 0);
  assert.deepEqual(stopped, [4243]);
  assert.deepEqual(b.jobs, ["tags:0", "background:0"]);
  assert.equal(lock.prepare("select count(*) as n from lease").get()!.n, 0, "taken, then given back");
  lock.close();
});

// @req DATA-15
test("a filler whose lease was taken over (or that was stopped by the taker's SIGTERM) leaves the new holder's failure record alone", async () => {
  const root = gitRepo();
  for (const signalled of [false, true]) {
    let b: ReturnType<typeof bin>;
    b = bin(root, {
      work: () => ({
        run: () => {
          // The taker swaps the lease and counts its own start, then (on this host) sends SIGTERM.
          const other = new DatabaseSync(b.path);
          other.exec("update lease set token = 'taker'");
          other.close();
          noteStart(failuresPath(b.path), 5, "h");
          if (signalled) b.term()!();
          return { done: true };
        },
        refs: () => "r",
      }),
    });
    assert.equal(await historyFill(root, b.d), 0, "not its own failure");
    assert.deepEqual(readRecord(failuresPath(b.path)), { failures: 2, class: null, at: 5, head: "h", fix: null }, `the taker's start still counted (SIGTERM: ${signalled})`);
  }
});

// @req DATA-15
test("the filler closes history.db when it ends, filled, finding the lease held, finding a newer Wit or failing, so an in-process fill leaves no connection behind; under :memory: the process's one connection stays open", async () => {
  const root = gitRepo();
  const opened: DatabaseSync[] = [];
  /** The production open of `path`, each connection it hands out recorded. */
  const opener = (path: string | null) => () => {
    const h = openHistory(root, { path, filler: true });
    opened.push(h.db);
    return h;
  };
  const b = bin(root);
  assert.equal(await historyFill(root, { ...b.d, open: opener(b.path) }), 0, "filled");
  const held = openHistory(root, { path: b.path, filler: true });
  acquire(held.db, "fill", { ...self(), pid: process.pid, token: "live" }, { procs: PROCS, now: 0, seen: new Map() });
  assert.equal(await historyFill(root, { ...b.d, open: opener(b.path) }), 0, "the lease held");
  held.db.exec("delete from lease; pragma user_version = 99");
  held.db.close();
  assert.equal(await historyFill(root, { ...b.d, open: opener(b.path) }), 0, "a newer Wit's");
  const boom = bin(root, { work: () => ({ run: () => { throw new Error("boom"); }, refs: () => "r" }) });
  assert.equal(await historyFill(root, { ...boom.d, open: opener(boom.path) }), 1, "failed");
  assert.deepEqual(opened.map((db) => db.isOpen), [false, false, false, false]);
  const memory = bin(root, { path: null, store: () => null });
  assert.equal(await historyFill(root, { ...memory.d, open: opener(null) }), 0);
  assert.equal(opened.at(-1)!.isOpen, true, "the in-memory one is kept");
});

// @req DATA-15
test("a lease that can't be given back (its database gone) still lets the filler exit with its code: 1 for history.db, 0 for background.lock", async () => {
  const root = gitRepo();
  let h: History;
  const lost = bin(root, {
    open: () => (h = openHistory(root, { path: lost.path, filler: true })),
    work: () => ({ run: () => (h.db.close(), { done: true }), refs: () => "r" }),
  });
  assert.equal(await historyFill(root, lost.d), 1, "history.db failed mid-fill");
  assert.equal(readRecord(failuresPath(lost.path)).class, "internal");
  let lockDb: DatabaseSync;
  const lock = bin(root, {
    lock: () => (lockDb = openLock(join(tempDir("wit-lock-"), "background.lock"))),
    work: () => ({ run: (job) => (job.kind === "background" && lockDb.close(), { done: true }), refs: () => "r" }),
  });
  assert.equal(await historyFill(root, lock.d), 0, "the fill is done; background.lock's row lapses with its holder's pid");
  assert.equal(existsSync(failuresPath(lock.path)), false);
});

// @req DATA-15
test("a filler that can't fill exits 1 with its failure counted and classed, its lease given back", async () => {
  const notGit = realpathSync(tempDir("wit-fill-plain-"));
  const b = bin(notGit);
  assert.equal(await historyFill(notGit, b.d), 1);
  assert.deepEqual({ ...readRecord(failuresPath(b.path)), at: 0 }, { failures: 1, class: "not_git", at: 0, head: null, fix: null });
  assert.equal(leaseRows(b.path), 0);
  const root = gitRepo();
  const damaged = bin(root, { open: () => { throw Object.assign(new Error("file is not a database"), { errcode: 26 }); } });
  assert.equal(await historyFill(root, damaged.d), 1);
  assert.equal(readRecord(failuresPath(damaged.path)).class, "db_damaged");
  assert.match(readRecord(failuresPath(damaged.path)).head!, /^[0-9a-f]{40}$/, "the HEAD it failed at, for the once-per-HEAD-move backoff");
  const boom = bin(root, { work: () => ({ run: () => { throw new Error("boom"); }, refs: () => "r" }) });
  assert.equal(await historyFill(root, boom.d), 1);
  assert.equal(readRecord(failuresPath(boom.path)).class, "internal");
  assert.equal(leaseRows(boom.path), 0, "given back on the way out");
  const fix = `git config --global --add safe.directory '${root}'`;
  const unsafe = bin(root, { preflight: () => { throw new FillBlocked("unsafe_repository", "dubious ownership", fix); } });
  assert.equal(await historyFill(root, unsafe.d), 1);
  assert.deepEqual([readRecord(failuresPath(unsafe.path)).class, readRecord(failuresPath(unsafe.path)).fix], ["unsafe_repository", fix], "the fix command kept for the answer");
  const memory = bin(root, { path: null, open: () => { throw new Error("no file to count in"); } });
  assert.equal(await historyFill(root, memory.d), 1, "under :memory: there is no file to count failures in");
});

// @req DATA-15
test("while git can't name the refs the filler leaves tags for later and reads the metadata, but stops short of Tier 0, whose default range needs the tags: a failed read, counted, tried again", async () => {
  const root = gitRepo();
  const b = bin(root, { git: (at, args) => (args[0] === "for-each-ref" ? { ok: false, code: 128, stdout: "" } : runGit(at, args)), store: () => null });
  delete b.d.work; // the production work, which asks git for the refs
  assert.equal(await historyFill(root, b.d), 1);
  const h = new DatabaseSync(b.path, { readOnly: true });
  assert.equal(h.prepare("select count(*) as n from meta where key = 'tags_refs'").get()!.n, 0);
  assert.ok(Number(h.prepare("select count(*) as n from commits_pos").get()!.n) > 0, "the metadata is read");
  assert.equal(h.prepare("select count(*) as n from meta where key = 'background_tier'").get()!.n, 0, "the step that failed isn't marked done");
  assert.deepEqual([readRecord(failuresPath(b.path)).failures, readRecord(failuresPath(b.path)).class], [1, "internal"]);
});

// @req DATA-15
test("the bin reads history.background from the project's wit.json: off keeps the whole-history step at Tier 0 even with the repo's intent set", async () => {
  for (const background of [false, true]) {
    const root = gitRepo();
    mkdirSync(join(root, ".claude"));
    writeFileSync(join(root, ".claude", "wit.json"), JSON.stringify({ history: { background } }));
    const b = bin(root);
    const h = openHistory(root, { path: b.path, filler: true });
    ask(h.db, "intent", { repo: true });
    h.db.close();
    assert.equal(await historyFill(root, b.d), 0);
    assert.deepEqual(b.jobs, ["tags:2", `background:${background ? 2 : 0}`], `history.background: ${background}`);
  }
});

// @req DATA-15
test("the bin hands its work the limits it is given (a scenario's smaller ones), and production's by default", async () => {
  const root = gitRepo();
  const seen: unknown[] = [];
  const work = () => ({ run: (_job: unknown, ctx: { limits: unknown }) => (seen.push(ctx.limits), { done: true }), refs: () => "r" });
  const small = Object.freeze({ ...LIMITS, horizon: 40 });
  assert.equal(await historyFill(root, bin(root, { work, limits: small }).d), 0);
  assert.equal(await historyFill(root, bin(root, { work }).d), 0);
  assert.deepEqual(seen, [small, small, LIMITS, LIMITS]);
});

// @req DATA-15
test("on SIGTERM the filler finishes the piece it is writing, stops before the next and exits cleanly", async () => {
  const root = gitRepo();
  let b: ReturnType<typeof bin>;
  const jobs: string[] = [];
  b = bin(root, { work: () => ({ run: (job) => (jobs.push(job.kind), b.term()!(), { done: true }), refs: () => "r" }) });
  assert.equal(await historyFill(root, b.d), 0);
  assert.deepEqual(jobs, ["tags"]);
  const h = new DatabaseSync(b.path, { readOnly: true });
  assert.equal(h.prepare("select value from meta where key = 'tags_refs'").get()!.value, "r", "its piece written");
  assert.equal(h.prepare("select count(*) as n from meta where key = 'background_tier'").get()!.n, 0, "the next not started");
});

// @req DATA-15
test("by default the filler renices itself to idle priority and takes SIGTERM as its cue to stop after the piece it is writing, exiting 0", () => {
  const root = gitRepo();
  const dir = tempDir("wit-fill-term-");
  const out = join(dir, "out");
  const script = join(dir, "child.mjs");
  const src = (f: string) => JSON.stringify(pathToFileURL(join(REPO, "plugins", "wit", "src", "collect", f)).href);
  // Its own process: the renice and the SIGTERM handler are process-wide.
  writeFileSync(script, `
    import { appendFileSync } from "node:fs";
    import { getPriority } from "node:os";
    import { historyFill } from ${src("filler.ts")};
    import { openLock } from ${src("lease.ts")};
    const [root, dir, out] = process.argv.slice(2);
    const code = await historyFill(root, {
      path: dir + "/h.history.db",
      lock: () => openLock(dir + "/background.lock"),
      work: () => ({ run: (job) => (appendFileSync(out, job.kind + " at priority " + getPriority() + "\\n"), process.kill(process.pid, "SIGTERM"), { done: true }), refs: () => "r" }),
    });
    appendFileSync(out, "exit " + code + "\\n");
  `);
  const r = spawnSync(process.execPath, ["--disable-warning=ExperimentalWarning", script, root, dir, out], { encoding: "utf8", timeout: 30_000 });
  assert.deepEqual([r.status, r.signal, r.stderr], [0, null, ""], "it handled SIGTERM rather than being killed by it");
  assert.deepEqual(readFileSync(out, "utf8").trim().split("\n"), ["tags at priority 19", "exit 0"], "reniced, and stopped before the next piece");
});

// @req DATA-15
test("the lease's timer beats while the filler works, and background.lock's too once the whole-history step holds it", async () => {
  const root = gitRepo();
  const counters: number[][] = [];
  let lockDb: DatabaseSync | null = null;
  const b = bin(root, {
    beatMs: 2,
    lock: () => (lockDb = openLock(join(tempDir("wit-lock-"), "background.lock"))),
    work: () => ({
      run: (job) => {
        const until = performance.now() + 15;
        while (performance.now() < until);
        const h = new DatabaseSync(b.path, { readOnly: true });
        counters.push([h.prepare("select counter from lease").get()!.counter as number, job.kind === "background" ? (lockDb!.prepare("select counter from lease").get()!.counter as number) : -1]);
        h.close();
        return { done: job.kind !== "background" || counters.length > 3 };
      },
      refs: () => "r",
    }),
  });
  assert.equal(await historyFill(root, b.d), 0);
  assert.ok(counters.at(-1)![0]! > counters[0]![0]!, `the lease's counter moved: ${JSON.stringify(counters)}`);
  assert.ok(counters.at(-1)![1]! > counters[1]![1]!, `and the lock's: ${JSON.stringify(counters)}`);
});

// @req DATA-15
test("renicing is best-effort: a system that refuses it doesn't stop the fill", () => {
  const set: number[] = [];
  renice((n) => void set.push(n));
  assert.deepEqual(set, [19]);
  renice(() => { throw new Error("EACCES"); });
});

// @req DATA-15
test("the modes: off starts nothing, spawn starts the detached filler, complete fills in-process without renicing the server or taking its SIGTERM", async () => {
  const spawned: string[] = [];
  const filled: Partial<BinDeps>[] = [];
  const opts = { spawn: (root: string) => void spawned.push(root), fill: async (_root: string, d: Partial<BinDeps> = {}) => (filled.push(d), 0) };
  assert.equal(await startFill("/r", { ...opts, mode: "off" }), "not started");
  assert.equal(await startFill("/r", { ...opts, mode: "spawn" }), "spawned");
  assert.deepEqual(spawned, ["/r"]);
  assert.equal(await startFill("/r", { ...opts, mode: "complete" }), "complete");
  assert.equal(filled.length, 1);
  const term = process.listenerCount("SIGTERM");
  filled[0]!.nice!();
  filled[0]!.onTerm!(() => assert.fail("never called"));
  assert.equal(process.listenerCount("SIGTERM"), term);
  assert.equal(await startFill("/r"), "not started", "the mode is WIT_HISTORY_FILL's, off in the unit tests");
  const root = gitRepo();
  const saved = process.env.WIT_DB;
  process.env.WIT_DB = join(tempDir("wit-fill-db-"), "wit.db");
  try {
    assert.equal(await startFill(root, { mode: "complete" }), "complete", "the real thing, in-process");
    const h = openHistory(root, { filler: true });
    assert.equal(h.db.prepare("select value from meta where key = 'background_tier'").get()!.value, "0");
  } finally {
    if (saved === undefined) delete process.env.WIT_DB;
    else process.env.WIT_DB = saved;
  }
});

// @req DATA-15
test("a root's in-process fill asks the gate bound to it; unbinding a gate leaves alone one bound after it, as a second controller on the root binds", async () => {
  const seen: unknown[] = [];
  const fill = async (_root: string, d: Partial<BinDeps> = {}) => (seen.push(d.hold), 0);
  const first: Gate = async () => true;
  const second: Gate = async () => false;
  const unbindFirst = holdFill("/gated", first);
  await startFill("/gated", { mode: "complete", fill });
  const unbindSecond = holdFill("/gated", second);
  unbindFirst();
  await startFill("/gated", { mode: "complete", fill });
  unbindSecond();
  await startFill("/gated", { mode: "complete", fill });
  assert.deepEqual(seen, [first, second, undefined], "the second's gate stands until it is unbound itself");
});

// @req DATA-15 PKG-14 PERF-8
test("the detached filler is node with the warning off, a 384 MB heap, a 1 MB semi-space (V8's young generation, at its default some 190 MB of the filler's RSS at xl) and V8 sized for memory (--optimize-for-size: freed heap pages go back to the system, some 100 MB of the filler's RSS at xl held after the fold's base), running its own entry, filler-bin, with history-fill for the project (PERF-8's filler RSS), never this process's own flags; it fills and exits", async () => {
  const root = gitRepo();
  const argv = fillerArgv(root);
  assert.deepEqual(argv, ["--disable-warning=ExperimentalWarning", "--max-old-space-size=384", "--max-semi-space-size=1", "--optimize-for-size", argv[4], "history-fill", "--project", root]);
  assert.ok(existsSync(argv[4]!) && /[/\\]collect[/\\]filler-bin\.(ts|js)$/.test(argv[4]!), argv[4]);
  assert.ok(process.execArgv.length > 0, "the test runner gives this process flags of its own");
  for (const a of process.execArgv) assert.ok(!argv.includes(a) || a === argv[0], `inherits ${a}`);
  const saved = process.env.WIT_DB;
  const db = join(tempDir("wit-fill-db-"), "wit.db");
  process.env.WIT_DB = db;
  let pid: number | undefined;
  const options: unknown[] = [];
  try {
    pid = spawnFiller(root, [], (cmd, args, o) => (options.push(o), spawn(cmd, args, o)));
  } finally {
    if (saved === undefined) delete process.env.WIT_DB;
    else process.env.WIT_DB = saved;
  }
  assert.deepEqual(options, [{ detached: true, stdio: "ignore", windowsHide: true }]);
  assert.ok(pid);
  assert.ok(await waitFor(() => !PROCS.alive(pid!), 20_000), "it exits when there is no work left");
  const h = new DatabaseSync(`${db}.${slug(root)}.history.db`, { readOnly: true });
  assert.equal(h.prepare("select value from meta where key = 'background_tier'").get()!.value, "0", "it filled");
  assert.equal(h.prepare("select count(*) as n from lease").get()!.n, 0);
  assert.equal(existsSync(failuresPath(`${db}.${slug(root)}.history.db`)), false);
  assert.equal(spawnFiller(root, [], () => { throw new Error("no node"); }), undefined, "a filler that can't start is no error to its caller");
  const late = Object.assign(new EventEmitter(), { pid: 7, unref: () => {} });
  assert.equal(spawnFiller(root, [], () => late as never), 7);
  late.emit("error", new Error("ENOENT, after the fact"));
});

// @req DATA-15 PERF-8
test("the filler's entry reads `history-fill --project <root> [--take=…]`, fills the project's main checkout with the leases seen stuck handed on, and exits with the fill's code", async () => {
  const root = gitRepo();
  const calls: unknown[] = [];
  const fill = async (r: string, d?: Partial<BinDeps>) => (calls.push([r, d?.take]), 3);
  assert.equal(await fillerMain(["history-fill", "--project", root, "--take=a:3,b:0"], fill), 3);
  assert.equal(await fillerMain(["history-fill", "--project", join(root, "sub")], fill), 3);
  assert.deepEqual(calls, [[projectRoot(root), [{ token: "a", counter: 3 }, { token: "b", counter: 0 }]], [projectRoot(join(root, "sub")), []]]);
});

// @req PERF-8 DATA-15
test("the filler's entry loads the fill and nothing of the server, MCP, CLI or dashboard: cli.js's whole graph was some 16 MB of the filler's RSS", () => {
  const bin = pathToFileURL(fillerArgv("/r")[4]!).href;
  const out = execFileSync(process.execPath, ["--disable-warning=ExperimentalWarning", "--input-type=module", "-e", `
    import { registerHooks } from "node:module";
    const seen = [];
    registerHooks({ resolve: (s, c, next) => { const r = next(s, c); seen.push(r.url); return r; } });
    await import(${JSON.stringify(bin)});
    console.log(JSON.stringify(seen));
  `], { encoding: "utf8" });
  const loaded = (JSON.parse(out) as string[]).filter((u) => u.startsWith("file:"));
  assert.ok(loaded.some((u) => u.endsWith("/collect/filler.ts")), "the fill itself");
  assert.deepEqual(loaded.filter((u) => /\/(surfaces|web)\//.test(u)), []);
});

// @req PKG-14
test("every place in the sources that starts cli.js, or the filler's own entry, passes Node's experimental warning off and none passes this process's own flags", () => {
  const src = join(REPO, "plugins", "wit", "src");
  const files = (readdirSync(src, { recursive: true }) as string[]).filter((f) => f.endsWith(".ts"));
  const starts = (entry: RegExp) => files.filter((f) => entry.test(readFileSync(join(src, f), "utf8"))).sort();
  assert.deepEqual(starts(/join\(import\.meta\.dirname, "\.\.", "surfaces", `cli\$\{/), [join("hooks", "snapshot.ts")]);
  assert.deepEqual(starts(/join\(import\.meta\.dirname, `filler-bin\$\{/), [join("collect", "filler.ts")]);
  const starters = [join("collect", "filler.ts"), join("hooks", "snapshot.ts")];
  for (const f of starters) {
    const text = readFileSync(join(src, f), "utf8");
    assert.ok(text.includes('"--disable-warning=ExperimentalWarning"'), f);
    assert.ok(!text.includes("process.execArgv"), f);
  }
});

// @req DATA-15 PERF-8
test("keptGit: the same question, asked again within its time and its scope, gets the answer git gave, a no (exit 1) among them; git given input, a failure, a later time or another scope asks git again; no time keeps nothing", () => {
  const asked: string[] = [];
  let code = 0;
  const run: GitRun = (_root, args, opts) => (asked.push(args.join(" ") + (opts?.input ? " <" : "")), { ok: code === 0, code, stdout: String(asked.length) });
  let t = 0;
  const k = keptGit(run, 1000, () => t);
  k.scope("a");
  assert.equal(k.git("/r", ["rev-parse", "HEAD"]).stdout, "1");
  t = 999;
  assert.equal(k.git("/r", ["rev-parse", "HEAD"]).stdout, "1", "kept");
  assert.equal(k.git("/s", ["rev-parse", "HEAD"]).stdout, "2", "another repo is another question");
  assert.equal(k.git("/r", ["cat-file", "--batch-check"], { input: "x\n" }).stdout, "3", "input: never kept");
  assert.equal(k.git("/r", ["cat-file", "--batch-check"], { input: "x\n" }).stdout, "4");
  k.scope("a");
  assert.equal(k.git("/r", ["rev-parse", "HEAD"]).stdout, "1", "the same scope keeps it");
  t = 1000;
  assert.equal(k.git("/r", ["rev-parse", "HEAD"]).stdout, "5", "its time up");
  k.scope("b");
  assert.equal(k.git("/r", ["rev-parse", "HEAD"]).stdout, "6", "another scope");
  code = 128;
  assert.equal(k.git("/r", ["log"]).ok, false);
  code = 1;
  assert.equal(k.git("/r", ["log"]).stdout, "8", "a failure is never kept");
  code = 0;
  assert.equal(k.git("/r", ["log"]).code, 1, "a no (exit 1: --verify --quiet, --is-ancestor) is an answer, kept");
  const none = keptGit(run, 0, () => t);
  none.git("/r", ["status"]);
  none.git("/r", ["status"]);
  assert.deepEqual(asked.slice(-2), ["status", "status"]);
});

// @req DATA-15 PERF-8
test("keptGit keeps short answers only: a longer one (a tree's listing, the side commits' log, megabytes at xl) is git's again when asked again, so the job never holds it (PERF-8's filler RSS)", () => {
  let n = 0;
  const run: GitRun = (_root, args) => ({ ok: true, code: 0, stdout: `${++n}`.padEnd(args[0] === "ls-tree" ? KEEP_MAX + 1 : KEEP_MAX, "x") });
  const k = keptGit(run, 1000, () => 0);
  assert.ok(k.git("/r", ["rev-parse"]).stdout.startsWith("1"));
  assert.ok(k.git("/r", ["rev-parse"]).stdout.startsWith("1"), "an answer of KEEP_MAX characters is kept");
  assert.ok(k.git("/r", ["ls-tree"]).stdout.startsWith("2"));
  assert.ok(k.git("/r", ["ls-tree"]).stdout.startsWith("3"), "a longer one is asked again");
  assert.equal(KEEP_MAX, 64 * 1024);
});

// @req DATA-15 PERF-8
test("the bin's work keeps git's answers for a second within a job, a second on the bin's clock: each piece's metadata pass, Tier 0 and Tier 2 read the main branch and the refs (at xl, some 400 pieces spent 40 s starting gits)", async () => {
  const root = gitRepo();
  const asked: string[] = [];
  // A busy machine: a git after the first main-branch read takes over a second of real time. The bin's clock stands
  // still, so the answers are kept on it whatever the machine's load.
  let slowed = false;
  const git: GitRun = (at, args, opts) => {
    if (!slowed && asked.includes("symbolic-ref --quiet refs/remotes/origin/HEAD")) {
      slowed = true;
      Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, KEEP_GIT_MS + 50);
    }
    asked.push(args.join(" "));
    return runGit(at, args, opts);
  };
  const b = bin(root, { git, store: () => null, config: () => normalise({}), clock: () => 0 });
  delete b.d.work;
  assert.equal(await historyFill(root, b.d), 0);
  const origin = asked.filter((a) => a === "symbolic-ref --quiet refs/remotes/origin/HEAD").length;
  assert.ok(origin >= 1 && origin <= 2, `the main branch read once a job (tags, then the whole history): ${origin}`);
});
