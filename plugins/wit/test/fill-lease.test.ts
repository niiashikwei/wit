// The filler's lease (DATA-15): one filler per repo across `wit serve` and every MCP process, kept in
// history.db; taken over only from a dead holder on this host or one whose counter stood still for
// 120 s on the reader's clock, by a compare-and-swap inside `begin immediate`; every write checks it.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { hostname } from "node:os";
import { existsSync, statSync } from "node:fs";
import { dirname, join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { test } from "node:test";
import { openHistory } from "../src/core/history.ts";
import { acquire, BEAT_MS, beat, type Holder, keepAlive, openLock, PROCS, type Procs, release, type Seen, self, STUCK_MS, write } from "../src/collect/lease.ts";
import { tempDir } from "./hooks-helpers.ts";

/** Two connections to one fresh history.db: two fillers' views of it. */
function two() {
  const path = join(tempDir("wit-lease-"), "h.history.db");
  const a = openHistory("/work/p", { path, filler: true }).db;
  const b = new DatabaseSync(path);
  b.exec("pragma busy_timeout = 5000");
  return { a, b, path };
}
const holder = (token: string, over: Partial<Holder> = {}): Holder => ({ pid: 1000, started: 5, host: "here", token, counter: 0, ...over });
/** Processes as a test says they are: alive unless named dead; every stop noted. */
function procs(dead: number[] = []) {
  const stopped: number[] = [];
  const p: Procs = { alive: (pid) => !dead.includes(pid), stop: (pid) => void stopped.push(pid) };
  return { p, stopped };
}
const row = (db: DatabaseSync, name = "fill") => db.prepare("select pid, started, host_id as host, token, counter from lease where name = ?").get(name) as Holder | undefined;

// @req DATA-15
test("a free lease is taken; a live holder's is not, and nothing about it changes", () => {
  const { a, b } = two();
  const { p, stopped } = procs();
  const one = holder("one", { pid: 11 });
  assert.equal(acquire(a, "fill", one, { procs: p, now: 0, seen: new Map() }), true);
  assert.deepEqual({ ...row(b) }, { ...one }, "pid, start time, host id, token and counter");
  assert.equal(acquire(a, "fill", one, { procs: p, now: 1, seen: new Map() }), true, "the holder may ask again");
  assert.equal(acquire(b, "fill", holder("two", { pid: 22 }), { procs: p, now: 0, seen: new Map() }), false);
  assert.deepEqual({ ...row(a) }, { ...one });
  assert.deepEqual(stopped, []);
});

// @req DATA-15
test("a holder whose pid is gone on this host is taken over at once; one on another host only once its counter stands still", () => {
  const { a, b } = two();
  const { p, stopped } = procs([11]);
  acquire(a, "fill", holder("one", { pid: 11, host: "elsewhere" }), { procs: p, now: 0, seen: new Map() });
  assert.equal(acquire(b, "fill", holder("two", { host: "here" }), { procs: p, now: 0, seen: new Map() }), false, "another host's pid says nothing here");
  a.exec("delete from lease");
  acquire(a, "fill", holder("one", { pid: 11 }), { procs: p, now: 0, seen: new Map() });
  assert.equal(acquire(b, "fill", holder("two"), { procs: p, now: 0, seen: new Map() }), true, "ESRCH on the same host");
  assert.equal(row(a)!.token, "two");
  assert.deepEqual(stopped, [], "nothing to stop");
});

// @req DATA-15
test("a filler parked for 30 s keeps its lease; one whose counter stood still for 120 s on the reader's clock is taken over, then stopped", () => {
  const { a, b } = two();
  const { p, stopped } = procs();
  const seen: Seen = new Map();
  const two_ = holder("two", { pid: 22 });
  acquire(a, "fill", holder("one", { pid: 11 }), { procs: p, now: 0, seen: new Map() });
  const at = (now: number) => acquire(b, "fill", two_, { procs: p, now, seen });
  assert.equal(at(1_000), false, "first seen");
  assert.equal(at(31_000), false, "parked (or SIGSTOPped) for 30 s");
  assert.equal(beat(a, "fill", "one"), true, "its timer bumps the counter");
  assert.equal(at(40_000), false, "the counter moved: the 120 s start again");
  assert.equal(at(1_000 + STUCK_MS), false, "120 s after it was first seen, but not since it moved");
  assert.equal(at(40_000 + STUCK_MS - 1), false);
  assert.equal(at(40_000 + STUCK_MS), true, "120 s with no change");
  assert.equal(row(a)!.token, "two");
  assert.deepEqual(stopped, [11], "SIGTERM, then wait for it to exit");
  // On another host it is taken over but not stopped: its pid means nothing here.
  b.exec("delete from lease");
  acquire(a, "fill", holder("far", { pid: 33, host: "elsewhere" }), { procs: p, now: 0, seen: new Map() });
  const fresh: Seen = new Map();
  acquire(b, "fill", two_, { procs: p, now: 0, seen: fresh });
  assert.equal(acquire(b, "fill", two_, { procs: p, now: STUCK_MS, seen: fresh }), true);
  assert.deepEqual(stopped, [11]);
});

// @req DATA-15
test("after a takeover the old filler's next transaction writes nothing, its timer stops counting and its release leaves the new lease", () => {
  const { a, b } = two();
  const { p } = procs([11]);
  acquire(a, "fill", holder("one", { pid: 11 }), { procs: p, now: 0, seen: new Map() });
  const put = (db: DatabaseSync, v: string) => () => void db.prepare("insert into meta (key, value) values ('k', ?) on conflict (key) do update set value = excluded.value").run(v);
  assert.equal(write(a, "fill", "one", put(a, "old")), true, "the holder writes");
  acquire(b, "fill", holder("two"), { procs: p, now: 0, seen: new Map() });
  assert.equal(write(a, "fill", "one", put(a, "lost")), false, "not the holder: no write");
  assert.equal(beat(a, "fill", "one"), false);
  assert.equal(write(b, "fill", "two", put(b, "new")), true);
  assert.equal((a.prepare("select value from meta where key = 'k'").get() as { value: string }).value, "new");
  release(a, "fill", "one");
  assert.equal(row(b)!.token, "two", "the old filler's release leaves the new holder's lease");
  assert.equal(beat(b, "fill", "two"), true);
  assert.equal(row(a)!.counter, 1);
  release(b, "fill", "two");
  assert.equal(row(a), undefined);
});

// @req DATA-15
test("a write that throws, or a lease read that fails, rolls back and leaves the lease as it was", () => {
  const { a, b } = two();
  const { p } = procs();
  acquire(a, "fill", holder("one"), { procs: p, now: 0, seen: new Map() });
  assert.throws(() => write(a, "fill", "one", () => {
    a.exec("insert into meta (key, value) values ('half', '1')");
    throw new Error("mid-write");
  }), /mid-write/);
  assert.equal(a.prepare("select count(*) as n from meta where key = 'half'").get()!.n, 0, "rolled back");
  const broken: Procs = { alive: () => { throw new Error("ps failed"); }, stop: () => {} };
  b.exec("update lease set host_id = 'here'");
  assert.throws(() => acquire(b, "fill", holder("two"), { procs: broken, now: 0, seen: new Map() }), /ps failed/);
  assert.equal(row(a)!.token, "one");
  assert.equal(write(b, "fill", "two", () => {}), false, "and b holds no open transaction");
});

// @req DATA-15
test("background.lock is a machine-wide lock with the lease's own rules, made only you can read", () => {
  const path = join(tempDir("wit-lock-"), "deep", "background.lock");
  const a = openLock(path);
  const b = openLock(path);
  const { p } = procs([11]);
  assert.equal(acquire(a, "background", holder("one", { pid: 11 }), { procs: p, now: 0, seen: new Map() }), true);
  assert.equal(acquire(b, "background", holder("two", { pid: 22 }), { procs: procs().p, now: 0, seen: new Map() }), false, "busy");
  assert.equal(acquire(b, "background", holder("two", { pid: 22 }), { procs: p, now: 0, seen: new Map() }), true, "its holder is gone");
  assert.equal(statSync(path).mode & 0o777, 0o600);
  assert.equal(statSync(dirname(path)).mode & 0o777, 0o700);
});

// @req DATA-15
test("the 2 s timer bumps the counter on its own, between transactions, and stops when told", async () => {
  assert.equal(BEAT_MS, 2_000);
  assert.equal(STUCK_MS, 120_000);
  let n = 0;
  let twice!: () => void;
  const beaten = new Promise<void>((r) => (twice = r));
  // Waits for the second beat however long a loaded machine takes, rather than counting beats in a fixed time.
  const stop = keepAlive(() => void (++n === 2 && twice()), 5);
  await beaten;
  stop();
  const after = n;
  await new Promise((r) => setTimeout(r, 30));
  assert.equal(n, after, "stopped");
});

// @req DATA-15
test("a process is alive until it is gone (a pid you may not signal is alive), and stopping one sends SIGTERM and waits for it to exit", () => {
  assert.equal(PROCS.alive(process.pid), true);
  assert.equal(PROCS.alive(1), true, "launchd or init: EPERM, alive");
  // A sleeper that isn't this process's child, so the system reaps it the moment it exits; on
  // SIGTERM it finishes what it is doing (100 ms) before it exits, as a filler does.
  const ready = join(tempDir("wit-stop-"), "ready");
  const sleeper = `process.on('SIGTERM', () => setTimeout(() => process.exit(0), 100)); require('fs').writeFileSync('${ready}', ''); setTimeout(() => {}, 60000)`;
  const pid = Number(spawnSync("sh", ["-c", `"${process.execPath}" -e "${sleeper}" >/dev/null 2>&1 & echo $!`], { encoding: "utf8" }).stdout.trim());
  // Started, with its handler in place, before it is stopped.
  const end = Date.now() + 10_000;
  while (!existsSync(ready) && Date.now() < end) spawnSync("sleep", ["0.02"]);
  assert.equal(PROCS.alive(pid), true);
  PROCS.stop(pid);
  assert.equal(PROCS.alive(pid), false, "stopped and gone: no orphan left");
  PROCS.stop(pid);
});

// @req DATA-15
test("a filler's own lease names its pid, its start time, this host and a fresh token, with its counter at 0", () => {
  const a = self();
  const b = self();
  assert.deepEqual({ ...a, token: "" }, { pid: process.pid, started: Math.round(performance.timeOrigin), host: hostname(), token: "", counter: 0 });
  assert.match(a.token, /^[0-9a-f-]{36}$/);
  assert.notEqual(a.token, b.token);
});
