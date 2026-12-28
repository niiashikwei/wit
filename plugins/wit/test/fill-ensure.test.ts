// What starts History's filler (DATA-15): ensureFiller on every refreshSdlc, every ingest that moves
// HEAD and every History read; the head-moved requests ingest writes; and how progress reaches the page.
import assert from "node:assert/strict";
import { spawn as run, spawnSync } from "node:child_process";
import { existsSync, realpathSync, writeFileSync } from "node:fs";
import { hostname } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { test } from "node:test";
import { afterIngest, type EnsureDeps, ensureFiller, noteHead, settled } from "../src/collect/ensure.ts";
import { HEAD_KEY, historySignal, onHistory } from "../src/collect/signal.ts";
import { fillerArgv, parseTake, spawnFiller, startFill, type Take } from "../src/collect/filler.ts";
import { failuresPath, noteFailure, noteStart } from "../src/collect/fillBlocked.ts";
import { type Holder, openLock, PROCS, type Procs } from "../src/collect/lease.ts";
import { readRefs, type Refs } from "../src/collect/git.ts";
import { type GitRun, runGit } from "../src/collect/gitrun.ts";
import { HISTORY_VERSION, historyPath, openHistory } from "../src/core/history.ts";
import { getMeta, openStore, setMeta } from "../src/core/store.ts";
import { project, refreshSdlc } from "../src/surfaces/api.ts";
import { tempDir, waitFor } from "./hooks-helpers.ts";
import { Repo } from "./sdlc-helpers.ts";

let roots = 0;
/** A history.db path of its own for each test's root, and a start that records what it was handed. */
function setup(over: Partial<EnsureDeps> = {}) {
  const root = `/work/ensure-${roots++}`;
  const path = join(tempDir("wit-ensure-"), "h.history.db");
  const starts: Take[][] = [];
  let clock = 0;
  const deps: Partial<EnsureDeps> & { background: boolean } = { mode: "spawn", path, background: true, clock: () => clock, start: async (take) => void starts.push(take), ...over };
  return { root, path, starts, deps, tick: (ms: number) => void (clock += ms) };
}
/** setup() with a request pending in a built history.db: a filler has work. */
function asked(over: Partial<EnsureDeps> = {}) {
  const s = setup(over);
  const db = filled(s.root, s.path);
  db.prepare("insert into history_requests (kind, payload, at) values ('head moved', null, 1)").run();
  return { ...s, db };
}
/** A lease row as a filler writes it. */
const hold = (db: DatabaseSync, h: Partial<Holder> = {}, name = "fill") =>
  db.prepare("insert or replace into lease (name, pid, started, host_id, token, counter) values (?, ?, 0, ?, ?, ?)").run(name, h.pid ?? 4242, h.host ?? hostname(), h.token ?? "theirs", h.counter ?? 7);
const alive = (...pids: number[]): Procs => ({ alive: (pid) => pids.includes(pid), stop: () => assert.fail("ensureFiller stops nothing: the filler it starts does") });
/** history.db as a filler left it: built at this version, its whole-history step done at Tier 0, nothing asked for. */
function filled(root: string, path: string) {
  const h = openHistory(root, { path, filler: true });
  h.db.prepare("insert into meta (key, value) values ('background_tier', '0')").run();
  return h.db;
}

// @req DATA-15
test("ensureFiller starts a filler when history.db is missing, older than this Wit, holds a pending request, or its whole-history step is short of its tier", () => {
  const missing = setup();
  assert.equal(ensureFiller(missing.root, missing.deps), "spawned", "no history.db yet");
  assert.deepEqual(missing.starts, [[]], "with no lease to take over");

  const older = setup();
  const db = filled(older.root, older.path);
  db.exec(`pragma user_version = ${HISTORY_VERSION - 1}`);
  db.close();
  assert.equal(ensureFiller(older.root, older.deps), "spawned", "written by an older Wit: the filler rebuilds it");

  for (const kind of ["priority", "head moved", "intent"]) {
    const asked = setup();
    const db = filled(asked.root, asked.path);
    db.prepare("insert into history_requests (kind, payload, at) values (?, null, 1)").run(kind);
    db.close();
    assert.equal(ensureFiller(asked.root, asked.deps), "spawned", `a pending ${kind} request`);
  }

  const short = setup();
  const s = filled(short.root, short.path);
  s.prepare("insert into meta (key, value) values ('intent', '1')").run();
  s.close();
  assert.equal(ensureFiller(short.root, short.deps), "spawned", "the repo's intent is set and the whole history was read at Tier 0 only");
  assert.equal(ensureFiller(short.root, { ...short.deps, background: false }), "no work", "history.background off keeps the whole history at Tier 0, which is done");

  const killed = setup();
  const k = openHistory(killed.root, { path: killed.path, filler: true });
  k.db.close();
  assert.equal(ensureFiller(killed.root, killed.deps), "spawned", "a filler stopped before the whole-history step finished, with nothing asked for since");
});

// @req DATA-15
test("ensureFiller starts nothing when there is no work, when a newer Wit wrote history.db (version changes only go up), or with filling off", () => {
  const done = setup();
  filled(done.root, done.path).close();
  for (let i = 0; i < 3; i++) assert.equal(ensureFiller(done.root, done.deps), "no work");
  assert.deepEqual(done.starts, []);

  const newer = setup();
  const db = filled(newer.root, newer.path);
  db.prepare("insert into history_requests (kind, payload, at) values ('head moved', null, 1)").run();
  db.exec(`pragma user_version = ${HISTORY_VERSION + 1}`);
  db.close();
  assert.equal(ensureFiller(newer.root, newer.deps), "newer", "History needs a newer Wit: no filler, though a request is pending");
  const again = openHistory(newer.root, { path: newer.path })!;
  assert.equal((again.db.prepare("pragma user_version").get() as { user_version: number }).user_version, HISTORY_VERSION + 1, "and its version is left as it was");
  again.db.close();
  assert.deepEqual(newer.starts, []);

  const off = setup({ mode: "off", open: () => assert.fail("off opens nothing") });
  assert.equal(ensureFiller(off.root, off.deps), "not started");
  assert.equal(ensureFiller(off.root, { background: true, open: off.deps.open! }), "not started", "the mode is WIT_HISTORY_FILL's, off in the unit tests");
  assert.deepEqual(off.starts, []);
});

// @req DATA-15
test("a history.db that can't be opened (damaged, or not a database) starts the filler, whose own open sets it aside and starts again", () => {
  const text = setup();
  writeFileSync(text.path, "not a database at all, just text\n");
  assert.equal(ensureFiller(text.root, text.deps), "spawned");
  for (const open of [() => null, () => { throw Object.assign(new Error("database disk image is malformed"), { errcode: 11 }); }]) {
    const broken = setup({ open });
    filled(broken.root, broken.path).close();
    assert.equal(ensureFiller(broken.root, broken.deps), "spawned");
    assert.deepEqual(broken.starts, [[]]);
  }
});

/** Runs `fn` with WIT_DB set to a file of its own, so history.db is a file beside it. */
async function withDb<T>(fn: () => Promise<T> | T): Promise<T> {
  const saved = process.env.WIT_DB;
  process.env.WIT_DB = join(tempDir("wit-ensure-db-"), "wit.db");
  try {
    return await fn();
  } finally {
    if (saved === undefined) delete process.env.WIT_DB;
    else process.env.WIT_DB = saved;
  }
}

// @req DATA-15
test("in complete mode a trigger fills in-process, one fill at a time per root: a trigger while it runs starts none, and once it has filled there is no work", async () => {
  const repo = new Repo();
  repo.commit("feat: a", { "a.ts": "export const a = 1;\n" }, Date.now());
  await withDb(async () => {
    assert.equal(ensureFiller(repo.root, { mode: "complete", background: true }), "filling");
    assert.equal(ensureFiller(repo.root, { mode: "complete", background: true }), "running", "the fill already running");
    await settled(repo.root);
    const h = openHistory(repo.root, { path: historyPath(repo.root), filler: true });
    assert.equal((h.db.prepare("select value from meta where key = 'background_tier'").get() as { value: string }).value, "0", "filled at Tier 0");
    h.db.close();
    assert.equal(ensureFiller(repo.root, { mode: "complete", background: true }), "no work");
    await settled(repo.root);
  });
  const failing = setup({ mode: "complete", start: () => Promise.reject(new Error("the fill threw")) });
  assert.equal(ensureFiller(failing.root, failing.deps), "filling");
  await settled(failing.root);
  assert.equal(ensureFiller(failing.root, { ...failing.deps, start: async () => {} }), "filling", "a fill that threw is tried again on the next trigger");
  await settled(failing.root);
});

// @req DATA-15
test("ensureFiller starts none while a live filler holds the lease; a holder whose pid is gone from this host is the filler's to take over; one whose counter stood still for 120 s on ensureFiller's clock is handed to the filler", () => {
  const live = asked({ procs: alive(4242) });
  hold(live.db);
  assert.equal(ensureFiller(live.root, live.deps), "lease held");
  live.tick(119_999);
  assert.equal(ensureFiller(live.root, live.deps), "lease held", "not yet 120 s");
  live.db.exec("update lease set counter = counter + 1");
  live.tick(1);
  assert.equal(ensureFiller(live.root, live.deps), "lease held", "it beat: its 120 s start again");
  live.tick(119_999);
  assert.equal(ensureFiller(live.root, live.deps), "lease held");
  live.tick(1);
  assert.equal(ensureFiller(live.root, live.deps), "spawned", "120 s with the counter standing still: stuck");
  assert.deepEqual(live.starts, [[{ token: "theirs", counter: 8 }]], "the filler is handed its token and counter, to take it over if they still stand");

  const dead = asked({ procs: alive() });
  hold(dead.db);
  assert.equal(ensureFiller(dead.root, dead.deps), "spawned", "its pid is gone: the filler takes the lease over itself");
  assert.deepEqual(dead.starts, [[]]);

  const away = asked({ procs: alive() });
  hold(away.db, { host: "another-host" });
  assert.equal(ensureFiller(away.root, away.deps), "lease held", "a pid on another host can't be looked for: only its counter can say it's stuck");

  const quiet = asked({ procs: alive(4242) });
  hold(quiet.db);
  quiet.db.exec("delete from history_requests");
  assert.equal(ensureFiller(quiet.root, quiet.deps), "lease held", "a live lease is checked first, whatever is left to do");

  const fresh = setup();
  openHistory(fresh.root, { path: fresh.path })!.db.close();
  assert.equal(ensureFiller(fresh.root, fresh.deps), "spawned", "a history.db only ingest has opened has no lease table yet");
});

// @req DATA-15
test("when only the whole-history step is left, a live background.lock holder elsewhere starts none; a stuck one is handed to the filler with the repo's", () => {
  const lockPath = join(tempDir("wit-ensure-lock-"), "background.lock");
  const s = setup({ lockPath, procs: alive(4242, 99) });
  filled(s.root, s.path).close();
  const db = new DatabaseSync(s.path);
  db.exec("update meta set value = '-1' where key = 'background_tier'");
  assert.equal(ensureFiller(s.root, s.deps), "spawned", "background.lock not there: free");
  const lock = openLock(lockPath);
  hold(lock, { pid: 99, token: "other-repo", counter: 3 }, "background");
  const t = setup({ path: s.path, lockPath, procs: alive(4242, 99) });
  assert.equal(ensureFiller(t.root, t.deps), "background busy", "another repo's filler is reading its whole history");
  hold(db, { counter: 5 });
  assert.equal(ensureFiller(t.root, t.deps), "lease held");
  t.tick(120_000);
  assert.equal(ensureFiller(t.root, t.deps), "spawned");
  assert.deepEqual(t.starts, [[{ token: "theirs", counter: 5 }, { token: "other-repo", counter: 3 }]], "both leases seen stuck");
  db.prepare("insert into history_requests (kind, payload, at) values ('intent', null, 1)").run();
  db.exec("delete from lease");
  const u = setup({ path: s.path, lockPath, procs: alive(4242, 99) });
  assert.equal(ensureFiller(u.root, u.deps), "spawned", "a request first: steps 1 to 3 don't need background.lock");
  db.exec("delete from history_requests");
  lock.close();
  writeFileSync(lockPath, "not a lock\n");
  const v = setup({ path: s.path, lockPath, procs: alive(4242, 99) });
  assert.equal(ensureFiller(v.root, v.deps), "spawned", "a background.lock that can't be read is the filler's to deal with");
  db.close();
});

// @req DATA-15
test("a filler that keeps failing is started again after 30 s, 1, 2, 5 and 15 minutes, then once per HEAD move, and a filler just started is given time to take its lease", () => {
  const s = asked();
  const failures = failuresPath(s.path);
  let now = 1_000_000;
  const deps = { ...s.deps, now: () => now, head: () => "abc" };
  noteStart(failures, now, "abc");
  noteFailure(failures, "internal");
  now += 29_999;
  assert.equal(ensureFiller(s.root, deps), "backing off", "30 s after the first failure");
  now += 1;
  assert.equal(ensureFiller(s.root, deps), "spawned");
  for (let i = 0; i < 5; i++) noteStart(failures, now, "abc");
  now += 24 * 3_600_000;
  s.tick(60_000);
  assert.equal(ensureFiller(s.root, deps), "backing off", "past the last wait: only when HEAD moves");
  assert.equal(ensureFiller(s.root, { ...deps, head: () => "def" }), "spawned");
  assert.equal(ensureFiller(s.root, { ...deps, head: () => "def" }), "starting", "the filler just started hasn't taken the lease yet");
  s.tick(9_999);
  assert.equal(ensureFiller(s.root, { ...deps, head: () => "def" }), "starting");
  s.tick(1);
  assert.equal(ensureFiller(s.root, { ...deps, head: () => "def" }), "spawned", "10 s on, with work left and no lease: started again");
  assert.equal(s.starts.length, 3);
  const repo = new Repo();
  repo.commit("feat: a", { "a.ts": "export const a = 1;\n" }, Date.now());
  const r = asked();
  noteStart(failuresPath(r.path), 0, "an older HEAD");
  for (let i = 0; i < 5; i++) noteStart(failuresPath(r.path), 0, "an older HEAD");
  assert.equal(ensureFiller(repo.root, { ...r.deps, now: () => 10 ** 13 }), "spawned", "HEAD read from the repo: it moved");
  assert.equal(ensureFiller(r.root, { ...r.deps, now: () => 10 ** 13 }), "backing off", "git can't name HEAD here: no move seen");
});

// @req DATA-15
test("the filler is handed the leases seen stuck as --take: it takes them over, stops the stuck holder, fills and exits", async (t) => {
  assert.deepEqual(fillerArgv("/r", "filler-bin.js", [{ token: "a", counter: 3 }, { token: "b", counter: 0 }]).slice(4), ["filler-bin.js", "history-fill", "--project", "/r", "--take=a:3,b:0"]);
  assert.deepEqual(fillerArgv("/r", "filler-bin.js", []), fillerArgv("/r", "filler-bin.js"), "nothing seen stuck: no --take");
  assert.deepEqual(parseTake("a:3,b:0"), [{ token: "a", counter: 3 }, { token: "b", counter: 0 }]);
  for (const junk of [undefined, true, "", "a", "a:", ":3", "a:-1", "a:3:4"]) assert.deepEqual(parseTake(junk), [], String(junk));
  assert.deepEqual(parseTake("a:1,junk,b:2"), [{ token: "a", counter: 1 }, { token: "b", counter: 2 }]);
  const repo = new Repo();
  repo.commit("feat: a", { "a.ts": "export const a = 1;\n" }, Date.now());
  // The filler finds its project as git names it (macOS's /var is /private/var).
  repo.root = realpathSync(repo.root);
  // The stuck holder: a live process on this host whose counter never moves.
  const stuck = run("sleep", ["30"], { stdio: "ignore" });
  const gone = new Promise((ok) => stuck.once("exit", ok));
  t.after(() => void (stuck.exitCode === null && stuck.signalCode === null && stuck.kill()));
  await withDb(async () => {
    const path = historyPath(repo.root)!;
    const h = openHistory(repo.root, { path, filler: true });
    hold(h.db, { pid: stuck.pid!, token: "stuck", counter: 7 });
    h.db.close();
    let clock = 0;
    let pid: number | undefined;
    const deps = {
      mode: "spawn" as const,
      background: true,
      clock: () => clock,
      start: (take: Take[]) => startFill(repo.root, { mode: "spawn", take, spawn: (root, t) => (pid = spawnFiller(root, t)) }),
    };
    assert.equal(ensureFiller(repo.root, deps), "lease held");
    clock += 120_000;
    assert.equal(ensureFiller(repo.root, deps), "spawned");
    assert.ok(pid);
    assert.ok(await waitFor(() => !PROCS.alive(pid!), 20_000), "the filler exits once it has filled");
    await gone;
    assert.equal(stuck.signalCode, "SIGTERM", "the stuck holder was stopped");
    const after = new DatabaseSync(path, { readOnly: true });
    assert.equal((after.prepare("select count(*) as n from lease").get() as { n: number }).n, 0, "and the lease given back");
    assert.equal((after.prepare("select value from meta where key = 'background_tier'").get() as { value: string }).value, "0", "it filled");
    after.close();
  });
});

// ---------- Ref changes: head-moved requests, and the triggers that start the filler ----------

/** The requests a history.db holds, as kind and payload. */
function requestsIn(path: string) {
  const db = new DatabaseSync(path, { readOnly: true });
  try {
    return (db.prepare("select kind, payload from history_requests order by id").all() as { kind: string; payload: string }[]).map((r) => ({ kind: r.kind, ...JSON.parse(r.payload) }));
  } finally {
    db.close();
  }
}

/** A git runner that names HEAD as `sha` (null: git can't name it). */
const headIs =
  (sha: string | null): GitRun =>
  (_root, args) =>
    args[0] === "rev-parse" && sha !== null ? { ok: true, code: 0, stdout: `${sha}\n` } : { ok: false, code: 128, stdout: "" };
const refsOf = (hash: string): Refs => ({ tags: [], hash });

// @req DATA-15
test("afterIngest judges the filler's backoff by HEAD as the runner it was given names it, and stamps the request with the clock it was given", () => {
  const s = asked();
  for (let i = 0; i < 6; i++) noteStart(failuresPath(s.path), 0, "old");
  const store = openStore(":memory:");
  const ingest = (sha: string, hash: string) => afterIngest(store, s.root, { ...s.deps, run: headIs(sha), refs: refsOf(hash), now: () => 10 ** 13 });
  ingest("old", "r1");
  assert.equal(s.starts.length, 0, "past the last wait, HEAD hasn't moved: backing off");
  ingest("new", "r1");
  assert.equal(s.starts.length, 1, "HEAD moved, as the runner given names it: started");
  assert.deepEqual(
    (s.db.prepare("select at from history_requests where kind = 'head moved' and payload is not null order by id").all() as { at: number }[]).map((r) => r.at),
    [10 ** 13, 10 ** 13],
    "each head move's request, at the clock given",
  );
  s.db.close();
});

// @req DATA-15
test("afterIngest never fails the SDLC read: a history.db whose lease or requests can't be read (busy, or a table damaged) is tried again on the next read", () => {
  const s = setup();
  writeFileSync(s.path, "");
  const busy = Object.assign(new Error("database is locked"), { errcode: 5 });
  let closed = 0;
  const handle = {
    state: "ready" as const,
    db: {
      prepare: () => {
        throw busy;
      },
      close: () => void closed++,
    } as unknown as DatabaseSync,
  };
  const store = openStore(":memory:");
  assert.doesNotThrow(() => afterIngest(store, s.root, { ...s.deps, run: headIs("abc"), refs: refsOf("r1"), open: () => handle }));
  assert.equal(s.starts.length, 0, "no filler started on a read that failed");
  assert.equal(closed, 2, "each handle it opened, closed");
  assert.equal(getMeta(store, HEAD_KEY), null, "the move isn't marked: the next read tells History again");
});

/** noteHead over fakes: git naming HEAD as `head.sha`, the refs hash `head.refs`, and the root's in-memory history.db. */
function noted() {
  const root = `/work/ensure-${roots++}`;
  const store = openStore(":memory:");
  const git = { sha: "a1", refs: "r1" };
  const memory = () => openHistory(root, { path: null })!;
  const note = (over: Partial<Parameters<typeof noteHead>[2]> = {}) => noteHead(store, root, { run: headIs(git.sha), refs: refsOf(git.refs), path: null, now: () => 42, ...over });
  const asked = () => (memory().db.prepare("select kind, payload, at from history_requests order by id").all() as { kind: string; payload: string; at: number }[]).map((r) => ({ kind: r.kind, at: r.at, ...JSON.parse(r.payload) }));
  return { root, store, git, memory, note, asked };
}

// @req DATA-15
test("ingest writes a head-moved request when HEAD, the main branch's tip or the refs hash moved since History was last told, and none when nothing moved", () => {
  const { store, git, note, asked } = noted();
  assert.equal(note(), true, "History hasn't been told anything yet");
  assert.equal(note(), false, "nothing moved");
  git.sha = "b2";
  assert.equal(note(), true, "a commit moves HEAD");
  assert.equal(note(), false);
  git.refs = "r2";
  assert.equal(note(), true, "a tag moves the refs hash");
  setMeta(store, "git:head", "a fetched tip");
  assert.equal(note(), true, "the main branch's tip moved while HEAD stayed");
  assert.deepEqual(asked(), [
    { kind: "head moved", at: 42, sha: "a1", main: null, refsHash: "r1" },
    { kind: "head moved", at: 42, sha: "b2", main: null, refsHash: "r1" },
    { kind: "head moved", at: 42, sha: "b2", main: null, refsHash: "r2" },
    { kind: "head moved", at: 42, sha: "b2", main: "a fetched tip", refsHash: "r2" },
  ]);
  assert.equal(getMeta(store, HEAD_KEY), JSON.stringify({ sha: "b2", main: "a fetched tip", refsHash: "r2" }), "what History was last told, in the main store");
});

// @req DATA-15
test("a failed read is never an answer, history.db's write is best-effort, a newer Wit's history.db is never written into, and each mark is heard by History's listeners", () => {
  const { root, store, git, memory, note, asked } = noted();
  const heard: string[] = [];
  const stop = onHistory((r) => heard.push(r));
  try {
    assert.equal(note(), true);
    git.sha = "b2";
    // A failed read: nothing written, nothing marked.
    assert.equal(note({ refs: null }), null, "the tags couldn't be read");
    assert.equal(note({ run: headIs(null) }), null, "HEAD couldn't be read");
    // The mark waits for a write that lands, so the next read tries again.
    assert.equal(note({ open: () => null }), false, "history.db can't be opened");
    const locked = () => {
      throw Object.assign(new Error("database is locked"), { errcode: 5 });
    };
    assert.equal(note({ open: locked }), false, "history.db is busy");
    assert.equal(asked().length, 1);
    assert.deepEqual(heard, [root], "only a move marked is heard");
    assert.equal(note(), true, "tried again on the next read");
    assert.equal(asked().length, 2);
    // A newer Wit's history.db: never written into; the move is marked, so it isn't tried on every read.
    memory().db.exec(`pragma user_version = ${HISTORY_VERSION + 1}`);
    git.sha = "c3";
    assert.equal(note(), true);
    assert.equal(note(), false);
    memory().db.exec("pragma user_version = 0");
    assert.equal(asked().length, 2);
    assert.deepEqual(heard, [root, root, root]);
  } finally {
    stop();
  }
  git.sha = "d4";
  assert.equal(note(), true);
  assert.equal(heard.length, 3, "a listener that stopped hears nothing more");
});

// @req DATA-15
test("in a real repository, a commit and a tag each move what History is told, read through git", () => {
  const repo = new Repo();
  const t = Date.now();
  repo.commit("feat: a", { "a.ts": "export const a = 1;\n" }, t);
  const store = openStore(":memory:");
  const path = join(tempDir("wit-ensure-head-"), "h.history.db");
  const note = () => noteHead(store, repo.root, { run: runGit, refs: readRefs(repo.root), path });
  assert.equal(note(), true);
  assert.equal(note(), false, "nothing moved");
  repo.commit("feat: b", { "b.ts": "export const b = 1;\n" }, t + 1000);
  assert.equal(note(), true, "a commit");
  repo.tag("v1.0.0", t + 2000);
  assert.equal(note(), true, "a tag");
  assert.equal(note(), false);
  const head = repo.git("rev-parse", "HEAD").trim();
  assert.deepEqual(requestsIn(path).at(-1), { kind: "head moved", sha: head, main: null, refsHash: readRefs(repo.root)!.hash });
  assert.equal(requestsIn(path).length, 3);
});

/** Runs `fn` with WIT_HISTORY_FILL set to `mode`, as a server or MCP process would have it. */
async function withMode<T>(mode: string, fn: () => Promise<T> | T): Promise<T> {
  process.env.WIT_HISTORY_FILL = mode;
  try {
    return await fn();
  } finally {
    process.env.WIT_HISTORY_FILL = "off";
  }
}
/** How many requests a history.db was ever given (ids are never reused). */
const everAsked = (path: string) => {
  const db = new DatabaseSync(path, { readOnly: true });
  try {
    return (db.prepare("select seq from sqlite_sequence where name = 'history_requests'").get() as { seq: number } | undefined)?.seq ?? 0;
  } finally {
    db.close();
  }
};

// @req DATA-15
test("refreshSdlc tells History when HEAD or the refs moved and starts its filler: a store with no history.db is filled, a commit and a tag each ask once, a history.db an older Wit wrote is rebuilt after one trigger", async () => {
  const repo = new Repo();
  const t = Date.now();
  repo.commit("feat: a", { "a.ts": "export const a = 1;\n" }, t - 60_000);
  repo.root = realpathSync(repo.root);
  await withDb(() =>
    withMode("complete", async () => {
      const p = project(repo.root, { db: ":memory:" });
      const path = historyPath(repo.root)!;
      refreshSdlc(p, t);
      await settled(repo.root);
      assert.equal(everAsked(path), 1, "the first read asks once");
      const pos = () => {
        const db = new DatabaseSync(path, { readOnly: true });
        try {
          return (db.prepare("select count(*) as n from commits_pos").get() as { n: number }).n;
        } finally {
          db.close();
        }
      };
      assert.equal(pos(), 1, "and the filler, in-process, read it");
      assert.deepEqual(requestsIn(path), [], "the request done with");
      refreshSdlc(p, t + 15_000);
      await settled(repo.root);
      assert.equal(everAsked(path), 1, "nothing moved: no request");
      repo.commit("feat: b", { "b.ts": "export const b = 1;\n" }, t - 30_000);
      refreshSdlc(p, t + 30_000);
      await settled(repo.root);
      assert.equal(everAsked(path), 2, "a commit asks once");
      assert.equal(pos(), 2);
      repo.tag("v1.0.0", t - 20_000);
      refreshSdlc(p, t + 45_000);
      await settled(repo.root);
      assert.equal(everAsked(path), 3, "a tag asks once");
      // An older Wit's history.db: one trigger rebuilds it, with nothing asked.
      const h = openHistory(repo.root, { path, filler: true });
      h.db.exec(`pragma user_version = ${HISTORY_VERSION - 1}`);
      h.db.close();
      refreshSdlc(p, t + 60_000);
      await settled(repo.root);
      const after = openHistory(repo.root, { path })!;
      assert.equal(after.state, "ready", "rebuilt");
      after.db.close();
      assert.equal(pos(), 2, "and filled again");
      assert.equal(everAsked(path), 3);
    }),
  );
});

// @req DATA-15
test("with filling off, ingest leaves History alone: no history.db, no request, no filler", () => {
  const repo = new Repo();
  repo.commit("feat: a", { "a.ts": "export const a = 1;\n" }, Date.now());
  return withDb(() => {
    const p = project(repo.root, { db: ":memory:" });
    refreshSdlc(p, Date.now());
    assert.equal(existsSync(historyPath(repo.root)!), false);
    assert.equal(getMeta(p.db, HEAD_KEY), null);
  });
});

// @req DATA-15
test("a folder git can't name HEAD in (no repository, or no commit yet) gets no History: no request and no filler, until a read sees HEAD", async () => {
  const plain = realpathSync(tempDir("wit-ensure-plain-"));
  const empty = new Repo();
  empty.root = realpathSync(empty.root);
  await withDb(() =>
    withMode("complete", async () => {
      for (const root of [plain, empty.root]) {
        refreshSdlc(project(root, { db: ":memory:" }), Date.now());
        await settled(root);
        assert.equal(existsSync(historyPath(root)!), false, root);
      }
      empty.commit("feat: a", { "a.ts": "export const a = 1;\n" }, Date.now());
      refreshSdlc(project(empty.root), Date.now() + 15_000);
      await settled(empty.root);
      assert.equal(everAsked(historyPath(empty.root)!), 1, "HEAD seen: History asked and filled");
    }),
  );
});

// ---------- Progress reaches the page ----------

// @req DATA-15
test("History's listeners hear of each transaction an in-process fill writes", async () => {
  const repo = new Repo();
  repo.commit("feat: a", { "a.ts": "export const a = 1;\n" }, Date.now());
  repo.commit("feat: b", { "b.ts": "export const b = 1;\n" }, Date.now());
  const heard: string[] = [];
  const stop = onHistory((root) => heard.push(root));
  try {
    await withDb(async () => {
      assert.equal(ensureFiller(repo.root, { mode: "complete", background: true }), "filling");
      await settled(repo.root);
      const h = new DatabaseSync(historyPath(repo.root)!, { readOnly: true });
      const writes = (h.prepare("select count(*) as n from commits_pos").get() as { n: number }).n;
      h.close();
      assert.ok(writes > 0);
      assert.ok(heard.length >= 2, `one per transaction the fill wrote: ${heard.length}`);
      assert.ok(heard.every((r) => r === repo.root));
    });
  } finally {
    stop();
  }
});

// @req DATA-15
test("the history signal is {filled, total, inputs_version, head, folded_pos}: horizon progress from history.db, the head History was last told, and a version that moves with what the overlay reads", async () => {
  const repo = new Repo();
  repo.commit("feat: a", { "a.ts": "export const a = 1;\n" }, Date.now());
  repo.commit("feat: b", { "b.ts": "export const b = 1;\n" }, Date.now());
  await withDb(async () => {
    const store = openStore(":memory:");
    const path = historyPath(repo.root)!;
    const none = historySignal(repo.root, store);
    assert.deepEqual({ ...none, inputs_version: typeof none.inputs_version }, { filled: 0, total: 0, inputs_version: "string", head: null, folded_pos: null }, "nothing read yet");
    assert.equal(existsSync(path), false, "and reading the signal makes no history.db");
    noteHead(store, repo.root, { run: headIs("a1"), refs: refsOf("r1") });
    const told = historySignal(repo.root, store);
    assert.deepEqual(told.head, { sha: "a1", main: null, refsHash: "r1" });
    assert.deepEqual([told.filled, told.total], [0, 0], "a history.db no filler has built yet");
    ensureFiller(repo.root, { mode: "complete", background: true });
    await settled(repo.root);
    const done = historySignal(repo.root, store);
    assert.deepEqual([done.filled, done.total, done.folded_pos], [2, 2, null], "the whole horizon held; nothing folded yet");
    const versions = new Set([done.inputs_version]);
    const h = openHistory(repo.root, { path, filler: true });
    h.db.prepare("insert into meta (key, value) values ('folded_pos', '1')").run();
    assert.equal(historySignal(repo.root, store).folded_pos, 1);
    assert.equal(historySignal(repo.root, store).inputs_version, done.inputs_version, "folding doesn't move the inputs");
    h.db.prepare("insert into replay_runs (sha, command_hash, lockfile_hash, seq) values ('s', 'c', 'l', 4)").run();
    versions.add(historySignal(repo.root, store).inputs_version);
    h.db.prepare("insert into finding_events (id, rule, family, pos, sha, source, confidence) values ('e', 'r', 'f', 1, 's', 'proxy', 'likely')").run();
    versions.add(historySignal(repo.root, store).inputs_version);
    setMeta(store, "overlay:seq", "7");
    versions.add(historySignal(repo.root, store).inputs_version);
    assert.equal(versions.size, 4, "a replay run, a finding event and the overlay's counter each move it");
    h.db.exec("drop table finding_events");
    assert.deepEqual([historySignal(repo.root, store).filled, historySignal(repo.root, store).total], [0, 0], "a built history.db missing a table it reads");
    h.db.close();
    writeFileSync(path, "damaged\n");
    for (const f of [`${path}-wal`, `${path}-shm`]) writeFileSync(f, "");
    assert.deepEqual([historySignal(repo.root, store).filled, historySignal(repo.root, store).total], [0, 0], "a history.db that can't be read reads as nothing yet");
    assert.equal(historySignal(repo.root, store, { path: tempDir("wit-ensure-dir-") }).filled, 0, "nor one that can't be opened");
  });
  // Under :memory:, the process's own in-memory history.db.
  const root = `/work/ensure-memory-${roots++}`;
  filled(root, null as never);
  assert.deepEqual(historySignal(root, openStore(":memory:"), { path: null }).filled, 0);
});

// @req DATA-15
test("in real spawn mode, 50 reads of a filled History spawn no filler and ask for nothing: the requests stay bounded", async () => {
  const repo = new Repo();
  repo.commit("feat: a", { "a.ts": "export const a = 1;\n" }, Date.now() - 60_000);
  repo.root = realpathSync(repo.root);
  await withDb(async () => {
    const t = Date.now();
    const p = project(repo.root, { db: ":memory:" });
    await withMode("complete", async () => {
      refreshSdlc(p, t);
      await settled(repo.root);
    });
    const path = historyPath(repo.root)!;
    const asked = everAsked(path);
    await withMode("spawn", () => {
      for (let i = 1; i <= 50; i++) {
        assert.equal(ensureFiller(repo.root, { background: true }), "no work", `read ${i}`);
        refreshSdlc(p, t + i * 15_000);
      }
    });
    assert.equal(everAsked(path), asked, "nothing moved: no request");
    assert.deepEqual(requestsIn(path), []);
    const fillers = spawnSync("pgrep", ["-f", `history-fill --project ${repo.root}`], { encoding: "utf8" }).stdout.trim();
    assert.equal(fillers, "", "and no filler running");
  });
});
