// The browser tests' own tooling, checked in Node (test/e2e/fixtures.ts): the visitor a test's pages
// are opened as, the bookkeeping of the paused-clock helpers, and the rule that a spec never waits on
// page timers after it has paused the page's clock.
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { EventEmitter } from "node:events";
import { mkdtempSync, readdirSync, readFileSync, realpathSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { test } from "node:test";
import { readiness } from "../src/analyze/history/readiness.ts";
import { runGit } from "../src/collect/gitrun.ts";
import { currentRange } from "../src/collect/history-tier0.ts";
import { loadConfig } from "../src/core/config.ts";
import { historyPath, openHistory } from "../src/core/history.ts";
import { LIMITS } from "../src/core/limits.ts";
import { getMeta } from "../src/core/store.ts";
import type { FillController } from "../src/collect/fillControl.ts";
import { waitsAfterPause } from "./helpers/pausedClock.ts";
import { answerAll } from "./e2e/answers.ts";
import { answersFor, DESIGN_NOTICE, envFor, MERGE_NOTICE, NOW, nudgeLine, type Round, seedProject, serveSeed, serverEnv, settleRounds, simEnv, stepsWith, visitorScript } from "./e2e/fixtures.ts";
import { type FillCall, fillClient, type FillReply, runCall, serveCalls } from "./e2e/fill-ipc.ts";

/** Runs a visitor script against a stand-in localStorage holding `held`; returns what it holds after. */
function runVisitor(script: string, held: Record<string, string>) {
  const store = new Map(Object.entries(held));
  const localStorage = { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => void store.set(k, String(v)), removeItem: (k: string) => void store.delete(k) };
  new Function("localStorage", script)(localStorage);
  return Object.fromEntries(store);
}

// @req QUAL-11
test("a returning visitor has dismissed the merge notice and a first visitor has not, set once per browser context so the page's own change stands", () => {
  assert.equal(MERGE_NOTICE, "wit-merge-notice");
  const returning = runVisitor(visitorScript("returning"), {});
  assert.equal(returning[MERGE_NOTICE], "1");
  const first = runVisitor(visitorScript("first"), { [MERGE_NOTICE]: "1" });
  assert.equal(first[MERGE_NOTICE], undefined, "a first visit clears a dismissal");
  // The script runs before every document the context loads: after its first run it leaves the key to the page.
  const dismissed = runVisitor(visitorScript("first"), { ...first, [MERGE_NOTICE]: "1" });
  assert.equal(dismissed[MERGE_NOTICE], "1", "a first visitor who dismissed the card keeps it dismissed on reload");
  const cleared = runVisitor(visitorScript("returning"), { ...returning, [MERGE_NOTICE]: "" });
  assert.equal(cleared[MERGE_NOTICE], "", "nor is a returning visitor's key put back once the page changed it");
});

// @req QUAL-11 UX-29
test("a returning visitor has dismissed the removed-design notice too and a first visitor has not, under its own key", () => {
  assert.equal(DESIGN_NOTICE, "wit-design-notice");
  assert.notEqual(DESIGN_NOTICE, MERGE_NOTICE, "its own key");
  assert.equal(runVisitor(visitorScript("returning"), {})[DESIGN_NOTICE], "1");
  const first = runVisitor(visitorScript("first"), { [DESIGN_NOTICE]: "1" });
  assert.equal(first[DESIGN_NOTICE], undefined, "a first visit clears a dismissal");
  assert.equal(runVisitor(visitorScript("first"), { ...first, [DESIGN_NOTICE]: "1" })[DESIGN_NOTICE], "1", "and leaves the page's own dismissal after");
});

/** What Date says in a child process preloaded with the e2e clock, now and 60 ms later, under `mode` (WIT_E2E_CLOCK). */
function clockIn(mode: string | undefined) {
  const code = `const a = Date.now(); const d = new Date().getTime(); const s = Date(); const fixed = new Date(0).getTime();
await new Promise((r) => setTimeout(r, 60));
console.log(JSON.stringify({ a, d, s, fixed, b: Date.now(), e: new Date().getTime() }));`;
  const env: Record<string, string | undefined> = { ...process.env, WIT_E2E_NOW: "2026-06-01T12:00:00Z", WIT_E2E_CLOCK: mode };
  if (mode === undefined) delete env.WIT_E2E_CLOCK;
  const r = spawnSync(process.execPath, ["--no-warnings", "--import", join(import.meta.dirname, "e2e", "clock.ts"), "--input-type=module", "-e", code], { env, encoding: "utf8" });
  return { status: r.status, stderr: r.stderr, out: r.status === 0 ? JSON.parse(r.stdout) : null };
}

// @req DEF-6
test("the e2e server's clock is frozen at WIT_E2E_NOW unless WIT_E2E_CLOCK=running, which starts it there and lets it run on", () => {
  const NOW = Date.parse("2026-06-01T12:00:00Z");
  for (const mode of [undefined, "fixed"]) {
    const { out } = clockIn(mode);
    assert.deepEqual([out.a, out.b, out.d, out.e], [NOW, NOW, NOW, NOW], `frozen (${mode})`);
    assert.equal(out.s, new Date(NOW).toString());
    assert.equal(out.fixed, 0, "a Date with arguments is unchanged");
  }
  const { out } = clockIn("running");
  assert.ok(out.a >= NOW && out.a < NOW + 5_000, "it starts at NOW");
  assert.ok(out.b - out.a >= 50, `and runs on: ${out.b - out.a} ms after a 60 ms wait`);
  assert.ok(out.d >= out.a && out.e >= out.b, "new Date() follows it");
  assert.ok(Date.parse(out.s) >= NOW - 1_000 && Date.parse(out.s) < NOW + 5_000, "and so does Date()");
  assert.equal(out.fixed, 0);
  const bad = clockIn("sideways");
  assert.notEqual(bad.status, 0, "an unknown mode is an error, not a frozen clock");
  assert.match(bad.stderr, /WIT_E2E_CLOCK/);
});

/** A round source that plays `rounds` back in order (the last repeating), on a clock that moves `msEach` per round. */
function played(rounds: Partial<Round>[], msEach = 16) {
  let i = 0;
  let t = 0;
  return {
    round: async (): Promise<Round> => { t += msEach; return { records: 0, inflight: 0, buffering: false, ...rounds[Math.min(i++, rounds.length - 1)] }; },
    now: () => t,
    count: () => i,
  };
}

// @req QUAL-11
test("a paused page is settled after 3 rounds in a row with no mutation, no API read in flight and nothing buffering; any busy round starts the count again", async () => {
  const quiet = {};
  const p = played([quiet, quiet, { records: 2 }, quiet, { inflight: 1 }, quiet, { buffering: true }, quiet, quiet, quiet, { records: 9 }]);
  assert.equal(await settleRounds(p.round, p.now), 10);
  const at = played([quiet]);
  assert.equal(await settleRounds(at.round, at.now), 3, "a page already quiet takes 3 rounds");
});

// @req QUAL-11
test("a paused page that never settles fails after the real-time cap, saying what was still busy", async () => {
  const p = played([{ records: 1, inflight: 2, buffering: true }], 1_000);
  await assert.rejects(settleRounds(p.round, p.now), /not settled after 10000 ms: 1 mutation record, 2 API reads in flight, buffering/);
  assert.equal(p.count(), 10, "it gave up once 10 s had passed");
  const q = played([{ inflight: 1 }], 1_000);
  await assert.rejects(settleRounds(q.round, q.now, 3_000), /not settled after 3000 ms: 0 mutation records, 1 API read in flight$/);
});

// @req QUAL-11
test("stepping n times moves the clock one step, settles, then reads where the page is, and returns what it read at each step", async () => {
  const log: string[] = [];
  let at = 0;
  const seq = await stepsWith(3, {
    advance: async () => { log.push("advance"); at++; },
    settle: async () => { log.push("settle"); },
    at: async () => { log.push("at"); return at === 2 ? null : `c${at}`; },
  });
  assert.deepEqual(seq, ["c1", null, "c3"]);
  assert.deepEqual(log, ["advance", "settle", "at", "advance", "settle", "at", "advance", "settle", "at"]);
  assert.deepEqual(await stepsWith(0, { advance: async () => assert.fail(), settle: async () => assert.fail(), at: async () => assert.fail() }), []);
});

// @req QUAL-11
test("a nudge's transcript line is an assistant reply in the project's session, new each time, so the server reads it as a line", () => {
  const a = JSON.parse(nudgeLine("/w/proj", 1, 1_000));
  const b = JSON.parse(nudgeLine("/w/proj", 2, 2_000));
  assert.equal(a.type, "assistant");
  assert.equal(a.cwd, "/w/proj");
  assert.equal(a.sessionId, "s1");
  assert.equal(a.timestamp, new Date(1_000).toISOString());
  assert.notEqual(a.uuid, b.uuid);
  assert.ok(!nudgeLine("/w/proj", 1, 1_000).includes("\n"), "one line");
});

// @req QUAL-11
test("the paused-clock rule finds settle, ready or stableAria called after pauseAt (or the pauseNow helper) in the same test, and nothing else", () => {
  const spec = [
    'test("drifts", async ({ S }) => {',
    '  await ready(page, "code");',
    "  await page.clock.pauseAt(at + 1);",
    "  await settle(page);",
    "  if (x) { await stableAria(page.locator(\"#main\")); }",
    "  await ready(page, `code`);",
    "});",
    "test(`fine ${n} (paused)`, async ({ S }) => {",
    "  await settle(page);",
    "  await page.clock.pauseAt(at + 1);",
    "  // then settle(page) would hang, and \"ready(\" is only words here",
    "  await settlePaused(page, w);",
    "  const s = `${f({ a: 1 })} settle(`;",
    "});",
    "test.only('again', async () => { await page.clock.pauseAt(1); await stableAria(x); });",
    "test('not paused', async () => { await ready(page, 'x'); });",
    "test('by the helper', async () => { await pauseNow(page); await settle(page); });",
  ].join("\n");
  assert.deepEqual(waitsAfterPause(spec), [
    "line 4: settle( after pauseAt( on line 3",
    "line 5: stableAria( after pauseAt( on line 3",
    "line 6: ready( after pauseAt( on line 3",
    "line 15: stableAria( after pauseAt( on line 15",
    "line 17: settle( after pauseAt( on line 17",
  ]);
  assert.deepEqual(waitsAfterPause('test("clean", async () => { await settle(page); });'), []);
});

// @req QUAL-11
test("no browser test waits on page timers after pausing the page's clock", () => {
  const dir = join(import.meta.dirname, "e2e");
  const specs = readdirSync(dir).filter((f) => f.endsWith(".spec.ts"));
  assert.ok(specs.length > 40);
  for (const f of specs) assert.deepEqual(waitsAfterPause(readFileSync(join(dir, f), "utf8")), [], f);
});

/** A seeded e2e project in a throwaway folder (seedProject), as the suite's workers make one. */
async function seeded(prefix: string) {
  const tmp = realpathSync(mkdtempSync(join(tmpdir(), `${prefix}-`)));
  return { tmp, root: await seedProject(tmp) };
}
/** The default range's readiness in a history.db `db`: null below tier0 or while History can't name it. */
function defaultReady(root: string, db: DatabaseSync) {
  if (!db.prepare("select 1 from sqlite_master where name = 'commits_pos'").get()) return null;
  const range = currentRange({ root, db, git: runGit, cfg: loadConfig(root) }, LIMITS);
  return range && readiness(db, { from: range.from.pos, to: range.to.pos });
}

// @req QUAL-11 DATA-15
test("the e2e server and npm run sim fill History in-process to the end (WIT_HISTORY_FILL=complete), whatever the worker's own setting", () => {
  assert.equal(process.env.WIT_HISTORY_FILL, "off", "the unit tests' setting");
  assert.equal(envFor("/t", "/t/work/proj").WIT_HISTORY_FILL, "complete");
  const sim = simEnv("/t", "/t/work/proj");
  assert.equal(sim.WIT_HISTORY_FILL, "complete");
  assert.equal(sim.WIT_DB, join("/t", "data", "wit.db"), "the sim keeps its store, and History, in a file in its folder");
  assert.equal(sim.WIT_E2E_ROOT, "/t/work/proj");
});

// @req QUAL-11 DATA-15
test("the answers child answers once History has filled to the end, under WIT_HISTORY_FILL=complete whatever the suite's env says", async () => {
  const { tmp, root } = await seeded("wit-answers");
  const env = { ...envFor(tmp, root), WIT_DB: join(tmp, "data", "wit.db"), WIT_HISTORY_FILL: "off" };
  const [status] = answersFor({ env }, [["wit_status", {}]]) as [{ root?: string }];
  assert.ok(status && typeof status === "object", "it answered");
  const db = new DatabaseSync(historyPath(root, env.WIT_DB)!, { readOnly: true });
  try {
    assert.equal(defaultReady(root, db), "tier0", "History filled, though the suite's env said off");
  } finally {
    db.close();
  }
  // In-process, as the child runs it, with a store and History of this process's own: each tool is asked only once the fill has ended.
  const mode = process.env.WIT_HISTORY_FILL;
  process.env.WIT_HISTORY_FILL = "complete";
  try {
    assert.equal(defaultReady(root, openHistory(root)!.db), null, "nothing filled here yet");
    const seen = await answerAll([["a", {}], ["b", { x: 1 }]], root, (name, input) => ({ name, input, ready: defaultReady(root, openHistory(root)!.db) }));
    assert.deepEqual(seen, [{ name: "a", input: {}, ready: "tier0" }, { name: "b", input: { x: 1 }, ready: "tier0" }]);
  } finally {
    process.env.WIT_HISTORY_FILL = mode;
  }
});

/** A stand-in for the server child's IPC channel: what the client sends, and the server's replies and exit to play back. */
function channel() {
  const ee = new EventEmitter();
  const sent: FillCall[] = [];
  let closed = false;
  // As Node's does: a send with a callback is told of a closed channel there (asynchronously), not by an `error` event.
  const send = (m: FillCall, done: (e: Error | null) => void) => {
    if (!closed) sent.push(m);
    setImmediate(() => done(closed ? Object.assign(new Error("Channel closed"), { code: "ERR_IPC_CHANNEL_CLOSED" }) : null));
  };
  const exit = () => {
    closed = true;
    ee.emit("exit", 0);
  };
  return { child: Object.assign(ee, { send }), sent, reply: (r: FillReply) => ee.emit("message", r), exit };
}

// @req QUAL-11 DATA-15
test("S.fill's calls go over the server child's channel, each settled by the reply with its id: a failure is the server's error, and a call left waiting fails when the child exits", async () => {
  const c = channel();
  const fill = fillClient(c.child);
  const until = fill.until({ readiness: "tier0" });
  const resume = fill.resume();
  const reset = fill.reset();
  const refs = fill.refs();
  assert.deepEqual(c.sent, [
    { id: 1, op: "until", at: { readiness: "tier0" } },
    { id: 2, op: "resume" },
    { id: 3, op: "reset" },
    { id: 4, op: "refs" },
  ]);
  c.reply({ id: 2 });
  c.reply({ id: 99 }); // no call of this client's: ignored
  await resume;
  c.reply({ id: 1, error: "Error: boom\n    at gate" });
  await assert.rejects(until, /the e2e server's fill: Error: boom/);
  c.reply({ id: 4 });
  await refs;
  c.exit();
  await assert.rejects(reset, /the e2e server exited during a fill call/);
});

// @req QUAL-11 DATA-15
test("an S.fill call made after the server child has exited fails, rather than waiting for a reply that never comes", async () => {
  const c = channel();
  const fill = fillClient(c.child);
  c.exit();
  const late = fill.resume();
  const settledIn = await Promise.race([late.then(() => "ok", (e: Error) => e.message), new Promise((r) => setTimeout(() => r("still waiting"), 200))]);
  assert.match(String(settledIn), /the e2e server's channel is closed: Channel closed/);
  assert.deepEqual(c.sent, [], "nothing reached the server");
  c.reply({ id: 1 }); // a stray reply for it later changes nothing
});

// @req QUAL-11 DATA-15
test("the e2e server runs each call on its fill controller and replies with its id, or with why it failed; with no channel (npm run sim) it replies to no one", async () => {
  const done: string[] = [];
  const fill: FillController = {
    bind: () => () => {},
    until: async (at) => void done.push(`until ${at.readiness}`),
    resume: async () => void done.push("resume"),
    reset: async () => {
      throw new Error("no history.db");
    },
    refs: () => void done.push("refs"),
  };
  assert.deepEqual(await runCall(fill, { id: 1, op: "until", at: { readiness: "tier2" } }), { id: 1 });
  assert.deepEqual(await runCall(fill, { id: 2, op: "resume" }), { id: 2 });
  assert.deepEqual(await runCall(fill, { id: 3, op: "refs" }), { id: 3 });
  const failed = await runCall(fill, { id: 4, op: "reset" });
  assert.equal(failed.id, 4);
  assert.match(failed.error!, /^Error: no history\.db\n {4}at /, "with its stack");
  assert.deepEqual(done, ["until tier2", "resume", "refs"]);
  const proc = new EventEmitter() as EventEmitter & { send?: (r: FillReply) => void };
  const replies: FillReply[] = [];
  serveCalls(proc, fill);
  proc.emit("message", { id: 5, op: "resume" });
  await new Promise((r) => setImmediate(r));
  proc.send = (r) => void replies.push(r);
  proc.emit("message", { id: 6, op: "refs" });
  await new Promise((r) => setImmediate(r));
  assert.deepEqual(replies, [{ id: 6 }]);
});

// @req QUAL-11 DATA-15
test("S.fill drives the e2e server's fill over IPC: held from the start (fill: 'held'), until fills the default range to tier0 and holds there, refs announces a commit, resume fills on, reset empties History", async () => {
  assert.equal(serverEnv({}, {}).WIT_E2E_FILL, undefined, "not held unless the seed asks");
  assert.equal(serverEnv({}, { fill: "held" }).WIT_E2E_FILL, "held");
  // As a suite's worker serves its seed (uiTest), with the store and History in files to read beside it.
  const tmp = realpathSync(mkdtempSync(join(tmpdir(), "wit-sfill-")));
  const { root, env, child, fill } = await serveSeed(tmp, { fill: "held" }, { WIT_DB: join(tmp, "data", "wit.db") });
  assert.equal(env.WIT_E2E_FILL, undefined, "the suite's env: the hold is the server's alone");
  /** What `fn` reads from the server's history.db, opened read-only beside it. */
  const read = <T>(fn: (db: DatabaseSync) => T): T => {
    const db = new DatabaseSync(historyPath(root, env.WIT_DB)!, { readOnly: true });
    try {
      return fn(db);
    } finally {
      db.close();
    }
  };
  const count = (db: DatabaseSync, table: string) => (db.prepare(`select count(*) as n from ${table}`).get() as { n: number }).n;
  try {
    await fill.refs();
    read((db) => {
      assert.equal(count(db, "history_requests"), 1, "HEAD asked for");
      assert.equal(defaultReady(root, db), null, "held: nothing filled");
    });
    await fill.until({ readiness: "tier0" });
    const asked = read((db) => {
      assert.equal(defaultReady(root, db), "tier0");
      assert.equal(getMeta(db, "background_tier"), null, "held there: the whole-history step waits");
      return count(db, "history_requests");
    });
    const at = new Date(NOW - 5 * 60_000).toISOString();
    execFileSync("git", ["commit", "-q", "--allow-empty", "-m", "feat: just made"], {
      cwd: root,
      env: { ...process.env, HOME: join(tmp, "home"), GIT_CONFIG_NOSYSTEM: "1", GIT_AUTHOR_NAME: "t", GIT_AUTHOR_EMAIL: "t@x", GIT_COMMITTER_NAME: "t", GIT_COMMITTER_EMAIL: "t@x", GIT_AUTHOR_DATE: at, GIT_COMMITTER_DATE: at },
    });
    await fill.refs();
    read((db) => assert.equal(count(db, "history_requests"), asked + 1, "the commit asked for, and held"));
    await fill.resume();
    read((db) => {
      assert.deepEqual([count(db, "history_requests"), count(db, "commits_pos"), getMeta(db, "background_tier")], [0, 5, "0"], "filled on to the end");
    });
    await fill.reset();
    read((db) => assert.equal(defaultReady(root, db), null, "History emptied, the next fill held"));
  } finally {
    child.kill();
  }
});
