// Replay TDD's runs (PRAC-31, §7): replay_runs in history.db, the runner that fills it, its tools and its flags.
import assert from "node:assert/strict";
import { existsSync, mkdirSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import { join } from "node:path";
import { test } from "node:test";
import { argvHash } from "../src/analyze/replay-command.ts";
import { acquire, fillReading, holderOf, PROCS, release, self } from "../src/collect/lease.ts";
import { onHistory } from "../src/collect/signal.ts";
import { DEFAULTS } from "../src/core/config.ts";
import { HISTORY_VERSION, historyPath, openHistory } from "../src/core/history.ts";
import { addRequest } from "../src/core/historyAccess.ts";
import { slug } from "../src/core/paths.ts";
import { nodeRunner, type ProcessResult, type ProcessRunner, type RunOptions } from "../src/improve/bench/sandbox.ts";
import { cancelReplay, pruneReplays, type ReplayDeps, replayStatus, startReplay } from "../src/improve/replay/runner.ts";
import { TOOLS } from "../src/surfaces/api.ts";
import { SNAPSHOT_TOOLS } from "../src/surfaces/export.ts";
import { handle } from "../src/surfaces/mcp.ts";
import type { Project } from "../src/surfaces/project.ts";
import { setReplayDeps } from "../src/surfaces/replay.ts";
import { Repo, tmp } from "./sdlc-helpers.ts";
import { inputsVersion } from "../src/analyze/history/inputs.ts";
import { abandonRuns, decidedRuns, endRun, newestRun, runOf, startRun } from "../src/core/replayRuns.ts";
import { openStore } from "../src/core/store.ts";

/** Some of an object's fields. */
const pick = <T extends object>(o: T, ...ks: (keyof T)[]) => Object.fromEntries(ks.map((k) => [k, o[k]]));
/** Waits for `ok` to hold, a few ms at a time. */
async function until(ok: () => boolean) {
  for (let i = 0; i < 500 && !ok(); i++) await new Promise((r) => setTimeout(r, 10));
  assert.ok(ok());
}

let n = 0;
/** A fresh history.db in memory, as the filler makes it (replay_runs is every opener's). */
const history = () => openHistory(`/replay-runs/${n++}`, { path: null, filler: true }).db;
const KEY = { sha: "a".repeat(40), commandHash: "c".repeat(64), lockfileHash: "" };

// @req PRAC-31
test("a run is a replay_runs row by commit, command hash and lockfile hash: started, then ended with its verdict and counts, each write a new seq", () => {
  const db = history();
  const started = startRun(db, KEY, 1_000);
  assert.deepEqual(started, { ...KEY, verdict: null, red: null, green: null, tests: null, startedAt: 1_000, endedAt: null, state: "running", seq: 1 });
  const ended = endRun(db, KEY, { state: "done", verdict: "red-then-green", red: 2, green: 3, tests: 3 }, 2_000);
  assert.deepEqual(ended, { ...KEY, verdict: "red-then-green", red: 2, green: 3, tests: 3, startedAt: 1_000, endedAt: 2_000, state: "done", seq: 2 });
  assert.deepEqual(runOf(db, KEY), ended);
  assert.equal(runOf(db, { ...KEY, lockfileHash: "x" }), null, "another lockfile is another run");
  const again = startRun(db, KEY, 3_000);
  assert.deepEqual([again.state, again.verdict, again.seq, again.startedAt], ["running", null, 3, 3_000], "a run again replaces the row");
  endRun(db, KEY, { state: "cancelled" }, 3_500);
  assert.deepEqual([runOf(db, KEY)!.state, runOf(db, KEY)!.verdict, runOf(db, KEY)!.tests], ["cancelled", null, null]);
});

// @req PRAC-31
test("a commit's newest run, by seq, whatever its command; runs left running by a process that died end as failed", () => {
  const db = history();
  startRun(db, KEY, 1);
  endRun(db, KEY, { state: "done", verdict: "no tests", red: 0, green: 0, tests: 0 }, 2);
  const other = { ...KEY, commandHash: "d".repeat(64) };
  startRun(db, other, 3);
  assert.equal(newestRun(db, KEY.sha)!.commandHash, other.commandHash);
  assert.equal(newestRun(db, "b".repeat(40)), null);
  assert.equal(abandonRuns(db, 9), 1);
  assert.deepEqual([runOf(db, other)!.state, runOf(db, other)!.endedAt], ["failed", 9]);
  assert.equal(abandonRuns(db, 10), 0);
});

// @req PRAC-31
test("the overlay's runs: per commit on the line in (from, to], its newest finished run with a verdict, at its position", () => {
  const db = history();
  for (const [pos, sha] of [[1, "1"], [2, "2"], [3, "3"]] as const) db.prepare("insert into commits_pos (pos, sha, at) values (?, ?, 0)").run(pos, sha.repeat(40));
  const k = (sha: string, c = "c") => ({ sha: sha.repeat(40), commandHash: c.repeat(64), lockfileHash: "" });
  const done = (key: ReturnType<typeof k>, verdict: string) => (startRun(db, key, 0), endRun(db, key, { state: "done", verdict: verdict as never, red: 0, green: 0, tests: 1 }, 1));
  done(k("1"), "red-then-green");
  done(k("2"), "tests already passed without the change");
  done(k("2", "d"), "tests did not pass at the commit");
  startRun(db, k("3"), 0);
  done(k("9"), "red-then-green");
  assert.deepEqual(decidedRuns(db, 0, 3), [
    { pos: 1, sha: "1".repeat(40), verdict: "red-then-green" },
    { pos: 2, sha: "2".repeat(40), verdict: "tests did not pass at the commit" },
  ], "running and off-line runs aren't read; the newest run of a commit wins");
  assert.deepEqual(decidedRuns(db, 1, 3).map((r) => r.pos), [2]);
});

// @req PRAC-31
test("a finished run raises inputs_version", () => {
  const store = openStore(":memory:");
  const db = history();
  const before = inputsVersion(store, db);
  startRun(db, KEY, 1);
  const running = inputsVersion(store, db);
  endRun(db, KEY, { state: "done", verdict: "red-then-green", red: 1, green: 1, tests: 1 }, 2);
  assert.notEqual(running, before);
  assert.notEqual(inputsVersion(store, db), running);
});

// ---------------------------------------------------------------- the runner, in a temp repo

const T = Date.UTC(2026, 11, 1);
const PKG = { "package.json": `{"name":"shop","type":"module"}\n`, "package-lock.json": `{"lockfileVersion":3}\n` };
const CART = "export const total = (xs) => xs.reduce((a, b) => a + b, 0);\n";
const CART_TEST = `import { test } from "node:test";\nimport assert from "node:assert/strict";\nimport { total } from "../src/cart.js";\ntest("sums", () => assert.equal(total([2, 3]), 5));\n`;

/** A node project: the cart's code without a test, then the test-first commit (test and code), then a test written after. */
function shop() {
  const r = new Repo();
  const base = r.commit("feat: start", { ...PKG, "src/cart.js": "export const noop = 0;\n" }, T);
  const first = r.commit("feat: total", { "src/cart.js": CART, "test/cart.test.js": CART_TEST }, T + 1000);
  const after = r.commit("test: discount", { "test/discount.test.js": CART_TEST.replace('"sums"', '"sums again"') }, T + 2000);
  return { r, base, first, after };
}

const real = nodeRunner(200);
/** A runner that runs git for real and hands every other program to `other`, recording each. */
function faked(other: (cmd: string, args: string[], o: RunOptions) => Promise<ProcessResult>) {
  const calls: { cmd: string; args: string[]; o: RunOptions }[] = [];
  const proc: ProcessRunner = { run: (cmd, args, o) => (cmd === "git" ? real.run(cmd, args, o) : (calls.push({ cmd, args, o }), other(cmd, args, o))) };
  return { proc, calls };
}
const ok = (stdout = ""): ProcessResult => ({ code: 0, stdout, stderr: "", ms: 1, timedOut: false, cancelled: false });
const deps = (proc: ProcessRunner = real): ReplayDeps => ({ proc, base: join(tmp("wit-replays-"), "replays"), env: process.env, now: () => T });
const NODE_ARGV = (files: string[]) => ["node", "--test", "--test-reporter=junit", "--test-reporter-destination=<tmp>/junit.xml", ...files];

// @req PRAC-31
test("status before a run: the argv the stack's default runs, its hash, the folder, the time limit, whether it is runnable and why not", () => {
  const { r, base, first } = shop();
  const d = deps();
  const s = replayStatus(r.root, first.slice(0, 10), DEFAULTS.replay, d);
  assert.deepEqual(s, { sha: first, argv: NODE_ARGV(["test/cart.test.js"]), argvHash: argvHash(NODE_ARGV(["test/cart.test.js"])), folder: join(d.base, slug(r.root)), timeoutS: 600, runnable: true, why: null, run: null });
  assert.deepEqual(pick(replayStatus(r.root, base, DEFAULTS.replay, d), "runnable", "why", "argv"), { runnable: false, why: "no tests", argv: null }, "a commit with no test file");
  assert.deepEqual(pick(replayStatus(r.root, first, { ...DEFAULTS.replay, timeoutS: 30, command: ["npm", "test"] }, d), "argv", "timeoutS"), { argv: ["npm", "test"], timeoutS: 30 });
  assert.throws(() => replayStatus(r.root, "f".repeat(40), DEFAULTS.replay, d), /^Error: Invalid: no commit f{40} in this project$/);
  r.write("package-lock.json", `{"lockfileVersion":3,"packages":{}}\n`);
  assert.deepEqual(pick(replayStatus(r.root, first, DEFAULTS.replay, d), "runnable", "why"), { runnable: false, why: "not runnable: dependencies differ" }, "the working tree's lockfile isn't the commit's");
});

// @req PRAC-31
test("a run end to end in a real clone (node --test): red against the parent, green at the commit; the row, the folder gone, History told", async () => {
  const { r, first, after } = shop();
  const d = deps();
  const told: string[] = [];
  const off = onHistory((root) => told.push(root));
  try {
    const s = replayStatus(r.root, first, DEFAULTS.replay, d);
    const { run, done } = startReplay(r.root, first, s.argvHash!, DEFAULTS.replay, d);
    assert.deepEqual(pick(run, "sha", "state", "verdict"), { sha: first, state: "running", verdict: null });
    const ended = await done;
    assert.deepEqual(pick(ended, "state", "verdict", "red", "green", "tests", "endedAt"), { state: "done", verdict: "red-then-green", red: 1, green: 1, tests: 1, endedAt: T });
    assert.deepEqual(replayStatus(r.root, first, DEFAULTS.replay, d).run, ended);
    assert.deepEqual(existsSync(d.base) ? readdirSync(join(d.base, slug(r.root))) : [], [], "the clones are removed");
    assert.deepEqual(told, [r.root]);
    const a = replayStatus(r.root, after, DEFAULTS.replay, d);
    const passed = await startReplay(r.root, after, a.argvHash!, DEFAULTS.replay, d).done;
    assert.deepEqual(pick(passed, "verdict", "red", "green"), { verdict: "tests already passed without the change", red: 0, green: 1 });
  } finally {
    off();
  }
});

// @req PRAC-31
test("the run is refused when the argv changed since the dialog showed it, and when a replay is already running here; a cancel kills it", async () => {
  const { r, first, after } = shop();
  let release!: (v: ProcessResult) => void;
  const { proc, calls } = faked((_c, _a, o) => new Promise((done) => {
    release = done;
    o.signal!.addEventListener("abort", () => done({ ...ok(), code: null, cancelled: true }));
  }));
  const d = { ...deps(proc), beatMs: 5 };
  const s = replayStatus(r.root, first, DEFAULTS.replay, d);
  assert.throws(() => startReplay(r.root, first, "0".repeat(64), DEFAULTS.replay, d), /^Error: Refused: the replay command changed/);
  assert.throws(() => startReplay(r.root, first, s.argvHash!, { ...DEFAULTS.replay, command: ["npm", "test"] }, d), /^Error: Refused: the replay command changed/, "wit.json changed between the dialog and the run");
  const { done } = startReplay(r.root, first, s.argvHash!, DEFAULTS.replay, d);
  await until(() => calls.length === 1);
  assert.deepEqual(pick(calls[0]!.o, "group", "cleanEnv", "timeoutMs"), { group: true, cleanEnv: true, timeoutMs: 600_000 });
  assert.equal(calls[0]!.o.env!.CI, "1");
  assert.equal(calls[0]!.o.env!.WIT_HOME, undefined, "an allowlist: nothing of Wit's own");
  assert.match(calls[0]!.args.at(-2)!, /^--test-reporter-destination=\/.+\/junit\.xml$/, "the placeholder stands for the run's folder");
  const other = replayStatus(r.root, after, DEFAULTS.replay, d);
  assert.throws(() => startReplay(r.root, after, other.argvHash!, DEFAULTS.replay, d), /^Error: Refused: a replay is already running in this project$/);
  // It holds only its own lease: History's filler and a HEAD-moved request carry on.
  const h = openHistory(r.root)!;
  assert.equal(fillReading(h.db), false);
  assert.ok(acquire(h.db, "fill", self(), { procs: PROCS, now: 0, seen: new Map() }), "the filler's lease is free");
  addRequest(h.db, "head moved", null, T);
  assert.equal(replayStatus(r.root, first, DEFAULTS.replay, d).run!.state, "running", "the dialog reads it while it runs");
  await until(() => (holderOf(h.db, "replay")?.counter ?? 0) > 1);
  assert.equal(cancelReplay(r.root), true);
  assert.deepEqual(pick(await done, "state", "verdict"), { state: "cancelled", verdict: null });
  assert.equal(cancelReplay(r.root), false, "nothing to cancel");
  void release;
});

// @req PRAC-31
test("what a run can't make mean anything: a timeout is inconclusive, a command that can't start or different dependencies are not runnable, never red", async () => {
  const { r, first } = shop();
  const side = (res: ProcessResult) => faked(async () => res).proc;
  const s = replayStatus(r.root, first, DEFAULTS.replay, deps());
  const timed = await startReplay(r.root, first, s.argvHash!, DEFAULTS.replay, deps(side({ ...ok(), code: null, timedOut: true }))).done;
  assert.equal(timed.verdict, "inconclusive: a test run hung");
  const missing = await startReplay(r.root, first, s.argvHash!, DEFAULTS.replay, deps(side({ ...ok(), code: null, stderr: "spawn node ENOENT" })), { again: true }).done;
  assert.equal(missing.verdict, "not runnable: the command could not start");
  r.write("package-lock.json", `{"lockfileVersion":3,"packages":{}}\n`);
  const { proc, calls } = faked(async () => ok());
  const differ = await startReplay(r.root, first, s.argvHash!, DEFAULTS.replay, deps(proc)).done;
  assert.deepEqual(pick(differ, "state", "verdict"), { state: "done", verdict: "not runnable: dependencies differ" });
  assert.notEqual(differ.lockfileHash, missing.lockfileHash, "keyed by the commit's lockfile against the working tree's");
  assert.equal(calls.length, 0, "nothing ran");
});

// @req PRAC-31
test("a run's clones run no repository hooks, even ones git's own configuration turns on for every repository", async () => {
  const { r, first } = shop();
  const dir = tmp("wit-replay-hooks-");
  const marker = join(dir, "ran");
  const hooks = join(dir, "hooks");
  mkdirSync(hooks);
  for (const name of ["post-checkout", "pre-commit", "post-commit"]) writeFileSync(join(hooks, name), `#!/bin/sh\necho ${name} >> "${marker}"\n`, { mode: 0o755 });
  const config = join(dir, "gitconfig");
  writeFileSync(config, `[core]\n\thooksPath = ${hooks}\n`);
  const was = process.env.GIT_CONFIG_GLOBAL;
  process.env.GIT_CONFIG_GLOBAL = config;
  try {
    const s = replayStatus(r.root, first, DEFAULTS.replay, deps());
    // Both clones are made (the parent's with the commit's test committed over it) and the command runs.
    const { proc, calls } = faked(async () => ok());
    await startReplay(r.root, first, s.argvHash!, DEFAULTS.replay, deps(proc)).done;
    assert.equal(calls.length, 2, "both sides ran");
  } finally {
    if (was === undefined) delete process.env.GIT_CONFIG_GLOBAL;
    else process.env.GIT_CONFIG_GLOBAL = was;
  }
  assert.equal(existsSync(marker), false, "no hook ran");
});

// @req PRAC-31
test("the cache: a finished run of the same commit, command and lockfile is the answer, unless asked again; reports read from a glob or the output", async () => {
  const { r, first } = shop();
  const junit = (pass: boolean) => `<testsuites><testcase classname="cart" name="sums">${pass ? "" : "<failure/>"}</testcase></testsuites>`;
  let side = 0;
  const { proc, calls } = faked(async (_c, _a, o) => {
    mkdirSync(join(o.cwd, "reports"), { recursive: true });
    writeFileSync(join(o.cwd, "reports", "a.xml"), junit(side++ === 1));
    return ok();
  });
  const cfg = { ...DEFAULTS.replay, command: ["make", "test"], report: "reports/*.xml" };
  const s = replayStatus(r.root, first, cfg, deps(proc));
  const d = deps(proc);
  const one = await startReplay(r.root, first, s.argvHash!, cfg, d).done;
  assert.deepEqual(pick(one, "verdict", "commandHash"), { verdict: "red-then-green", commandHash: argvHash(["make", "test"]) });
  const cached = startReplay(r.root, first, s.argvHash!, cfg, d);
  assert.deepEqual(await cached.done, one);
  assert.equal(calls.length, 2, "not run again");
  side = 0;
  await startReplay(r.root, first, s.argvHash!, cfg, d, { again: true }).done;
  assert.equal(calls.length, 4);
  const stdout = { ...cfg, report: null };
  const out = faked(async () => ok('{"Action":"pass","Package":"p","Test":"T"}\n'));
  const piped = await startReplay(r.root, first, argvHash(["make", "test"]), stdout, deps(out.proc), { again: true }).done;
  assert.equal(piped.verdict, "tests already passed without the change", "its output is the report");
  let k = 0;
  const half = faked(async () => (k++ ? ok('{"Action":"pass","Package":"p","Test":"T"}\n') : { ...ok(), code: null, timedOut: true }));
  const stopped = await startReplay(r.root, first, argvHash(["make", "test"]), stdout, deps(half.proc), { again: true }).done;
  assert.deepEqual(pick(stopped, "verdict", "red", "green", "tests"), { verdict: "inconclusive: a test run hung", red: 0, green: 1, tests: 1 }, "a test the stopped parent never reported isn't red");
  const named = faked(async (_c, _a, o) => (writeFileSync(join(o.cwd, "out.xml"), junit(true)), ok()));
  const file = await startReplay(r.root, first, argvHash(["make", "test"]), { ...cfg, report: "out.xml" }, deps(named.proc), { again: true }).done;
  assert.equal(file.verdict, "tests already passed without the change", "a report named by its path in the clone");
});

// @req PRAC-31
test("at startup, clones left behind are removed and runs a dead process left running end as failed; not while a replay holds the lease", () => {
  const { r, first } = shop();
  const d = deps();
  const left = join(d.base, slug(r.root), "x1");
  mkdirSync(left, { recursive: true });
  const h = openHistory(r.root)!;
  startRun(h.db, { sha: first, commandHash: "c".repeat(64), lockfileHash: "" }, 1);
  pruneReplays(r.root, d);
  assert.ok(!existsSync(left));
  assert.equal(newestRun(h.db, first)!.state, "failed");
});

// @req PRAC-31
test("what can't be replayed says why: a project Wit has no command for, the first commit, dependencies the clone already has", async () => {
  const lone = new Repo();
  const root = lone.commit("feat: first", { ...PKG, "src/cart.js": CART, "test/cart.test.js": CART_TEST }, T);
  assert.equal(replayStatus(lone.root, root, DEFAULTS.replay, deps()).why, "not runnable: the first commit has no parent");
  const c = new Repo();
  c.commit("init", { Makefile: "all:\n" }, T);
  const t = c.commit("test: cart", { "t/cart_test.c": "int main(){}\n" }, T + 1000);
  const s = replayStatus(c.root, t, DEFAULTS.replay, deps());
  assert.equal(s.why, "not runnable: no test command");
  assert.deepEqual(pick(await startReplay(c.root, t, s.argvHash, DEFAULTS.replay, deps()).done, "state", "verdict", "tests"), { state: "done", verdict: "not runnable: no test command", tests: 0 }, "recorded without running");
  const v = new Repo();
  v.commit("init", { ...PKG, "node_modules/x/index.js": "", "src/cart.js": "" }, T);
  const w = v.commit("feat: total", { "src/cart.js": CART, "test/cart.test.js": CART_TEST }, T + 1000);
  const ran = faked(async () => ok());
  const vs = replayStatus(v.root, w, DEFAULTS.replay, deps(ran.proc));
  assert.equal((await startReplay(v.root, w, vs.argvHash, DEFAULTS.replay, deps(ran.proc)).done).verdict, "not runnable: dependencies differ", "the clone holds its own node_modules: none can be linked");
  assert.equal(ran.calls.length, 0);
  const gone = new Repo();
  gone.commit("init", { "package.json": PKG["package.json"], "src/cart.js": "" }, T);
  const g = gone.commit("feat: total", { "src/cart.js": CART, "test/cart.test.js": CART_TEST }, T + 1000);
  gone.write("package-lock.json", PKG["package-lock.json"]);
  assert.equal(replayStatus(gone.root, g, DEFAULTS.replay, deps()).why, "not runnable: dependencies differ", "a lockfile the commit doesn't have");
});

// @req PRAC-31
test("a run that breaks ends failed, one cancelled between its sides ends cancelled; History's file unwritable or newer refuses", async () => {
  const { r, first } = shop();
  const s = replayStatus(r.root, first, DEFAULTS.replay, deps());
  const broken: ProcessRunner = { run: async () => ({ code: 1, stdout: "", stderr: "no clone", ms: 1, timedOut: false }) };
  assert.equal((await startReplay(r.root, first, s.argvHash, DEFAULTS.replay, deps(broken), { again: true }).done).state, "failed");
  const between = faked(async () => (cancelReplay(r.root), ok()));
  assert.equal((await startReplay(r.root, first, s.argvHash, DEFAULTS.replay, deps(between.proc), { again: true }).done).state, "cancelled");
  assert.equal(between.calls.length, 1, "the commit's side never started");
  const { r: q, first: f } = shop();
  const path = historyPath(q.root)!;
  mkdirSync(join(path, ".."), { recursive: true });
  writeFileSync(path, "");
  assert.throws(() => replayStatus(q.root, f, DEFAULTS.replay, deps()), /^Error: Refused: History's file can't be written now/);
  rmSync(path);
  const db = new DatabaseSync(path);
  db.exec(`pragma user_version = ${HISTORY_VERSION + 1}`);
  db.close();
  assert.throws(() => startReplay(q.root, f, s.argvHash, DEFAULTS.replay, deps()), /^Error: Refused: a newer Wit wrote History's file$/);
});

// @req PRAC-31
test("startup's cleanup leaves a live run's clones alone; a dead holder's are removed", () => {
  for (const [pid, kept] of [[process.pid, true], [2 ** 22 + 7, false]] as const) {
    const { r } = shop();
    const d = deps();
    const left = join(d.base, slug(r.root), "x1");
    mkdirSync(left, { recursive: true });
    const h = openHistory(r.root)!;
    h.db.exec("create table if not exists lease (name text primary key, pid integer not null, started integer not null, host_id text not null, token text not null, counter integer not null)");
    const me = { ...self(), pid };
    h.db.prepare("insert into lease values ('replay', ?, ?, ?, ?, 0)").run(me.pid, me.started, me.host, me.token);
    pruneReplays(r.root, d);
    assert.equal(existsSync(left), kept, String(pid));
    release(h.db, "replay", me.token);
  }
});

// ---------------------------------------------------------------- the tools

const tool = (name: string) => TOOLS.find((t) => t.name === name)!;

// @req PRAC-31 SNAP-1
test("the tools: status over HTTP only, run and cancel same-origin POST writes; none over MCP or in a snapshot", () => {
  assert.deepEqual(["wit_replay_status", "wit_replay_run", "wit_replay_cancel"].map((n) => [tool(n).write ?? false, tool(n).mcp]), [[false, false], [true, false], [true, false]]);
  const listed = ((handle({ jsonrpc: "2.0", id: 1, method: "tools/list" }, { call: () => null }) as any).result.tools as { name: string }[]).map((t) => t.name);
  for (const n of ["wit_replay_status", "wit_replay_run", "wit_replay_cancel"]) {
    assert.ok(!listed.includes(n), `${n} is never over MCP`);
    assert.ok(!SNAPSHOT_TOOLS.includes(n), `${n} is never in a snapshot`);
  }
});

// @req PRAC-31
test("the tools read wit.json afresh: status, a run refused when the command changed in between, the run, a cancel", async () => {
  const { r, first } = shop();
  let hold = true;
  const { proc, calls } = faked((_c, _a, o) => (hold ? new Promise((done) => o.signal!.addEventListener("abort", () => done({ ...ok(), code: null, cancelled: true }))) : Promise.resolve(ok())));
  setReplayDeps({ proc, base: join(tmp("wit-replays-"), "replays") });
  try {
    const p = { root: r.root } as Project;
    const ask = (name: string, input: Record<string, unknown>) => tool(name).run(p, input, T) as any;
    assert.throws(() => ask("wit_replay_status", { sha: "nope" }), /^Error: Invalid: sha is a commit's sha/);
    assert.throws(() => ask("wit_replay_status", {}), /^Error: Invalid: sha is a commit's sha/);
    const s = ask("wit_replay_status", { sha: first });
    assert.deepEqual([s.argv, s.runnable, s.run], [NODE_ARGV(["test/cart.test.js"]), true, null]);
    for (const bad of [{ sha: first }, { sha: first, argvHash: "x" }, { sha: first, argvHash: 7 }]) assert.throws(() => ask("wit_replay_run", bad), /^Error: Invalid: argvHash is the sha-256 of the argv the dialog showed/);
    r.write(".claude/wit.json", JSON.stringify({ replay: { command: ["npm", "test"] } }));
    assert.throws(() => ask("wit_replay_run", { sha: first, argvHash: s.argvHash }), /^Error: Refused: the replay command changed/);
    const s2 = ask("wit_replay_status", { sha: first });
    assert.deepEqual(s2.argv, ["npm", "test"]);
    const { run } = ask("wit_replay_run", { sha: first, argvHash: s2.argvHash });
    assert.equal(run.state, "running");
    await until(() => calls.length === 1);
    assert.equal(ask("wit_replay_status", { sha: first }).run.state, "running");
    assert.deepEqual(ask("wit_replay_cancel", {}), { cancelled: true });
    await until(() => ask("wit_replay_status", { sha: first }).run.state === "cancelled");
    assert.deepEqual(ask("wit_replay_cancel", {}), { cancelled: false });
    hold = false;
    const again = ask("wit_replay_run", { sha: first, argvHash: s2.argvHash, again: true });
    assert.equal(again.run.state, "running");
    await until(() => ask("wit_replay_status", { sha: first }).run.state === "done");
    assert.equal(calls.length, 3, "the cancelled run's one side, then both of the run asked again");
    // Wit's own: clones under its data home, Node's runner (a commit with no test runs nothing).
    setReplayDeps();
    const { base } = shop();
    const own = ask("wit_replay_status", { sha: base });
    assert.deepEqual([own.folder.startsWith(join(process.env.WIT_HOME!, "replays")), own.why], [true, "no tests"]);
    const none = ask("wit_replay_run", { sha: base, argvHash: own.argvHash });
    assert.equal(none.run.state, "running");
    await until(() => ask("wit_replay_status", { sha: base }).run.verdict === "no tests");
  } finally {
    setReplayDeps();
  }
});
