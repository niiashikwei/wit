// The browser tests' own tooling, checked in Node (test/e2e/fixtures.ts): the visitor a test's pages
// are opened as, the bookkeeping of the paused-clock helpers, and the rule that a spec never waits on
// page timers after it has paused the page's clock.
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { EventEmitter } from "node:events";
import { mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync } from "node:fs";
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
import { answersFor, DESIGN_NOTICE, envFor, homesFor, MERGE_NOTICE, MERGE_NOTICE_216, NOW, nudgeLine, pausedRound, type Round, seedProject, serveSeed, serveWorker, serverEnv, settleRounds, simEnv, stepsWith, visitorScript } from "./e2e/fixtures.ts";
import { type FillCall, fillClient, type FillReply, runCall, serveCalls } from "./e2e/fill-ipc.ts";
import { easeMaxSlope, type Frame, turnProblems } from "./e2e/turn.ts";
import { SAM_EASE, SAM_TURN_MS } from "../web/src/paradigms/samsara.js";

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

// @req QUAL-11 UX-24
test("a returning visitor isn't owed 2.16's line (its standing \"new\", so an old link's variant still shows) and a first visitor has no standing yet", () => {
  assert.equal(MERGE_NOTICE_216, "wit-merge-notice-216");
  assert.equal(runVisitor(visitorScript("returning"), {})[MERGE_NOTICE_216], "new");
  assert.equal(runVisitor(visitorScript("first"), { [MERGE_NOTICE_216]: "1" })[MERGE_NOTICE_216], undefined);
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
test("a paused page's round moves page time a frame only with no API read in flight: with one in flight it waits a frame of real time, so a timer (a play step) can't fire before the read's answer", async () => {
  const log: string[] = [];
  let inflight = 1;
  const clock = { runFor: async (ms: number) => { log.push(`page ${ms}`); } };
  const look = async () => { log.push("look"); return { records: 2, buffering: false }; };
  const wait = async (ms: number) => { log.push(`real ${ms}`); inflight = 0; };
  assert.deepEqual(await pausedRound(clock, look, () => inflight, wait), { records: 2, buffering: false, inflight: 0 }, "the read in flight when it began, done by the look");
  assert.deepEqual(log, ["real 16", "look"]);
  log.length = 0;
  assert.deepEqual(await pausedRound(clock, look, () => inflight, wait), { records: 2, buffering: false, inflight: 0 });
  assert.deepEqual(log, ["page 16", "look"], "nothing in flight: a frame of page time");
  // The real-time wait by default: a frame of the machine's clock, never of the page's.
  const t = Date.now();
  inflight = 1;
  await pausedRound(clock, async () => ({ records: 0, buffering: false }), () => inflight);
  assert.ok(Date.now() - t >= 15, "it waited in real time");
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

/** The turn's timing as Chrome reports it (getTiming(): its easing serialized with leading zeros and spaces, its delay; its playbackRate). */
const TURN = { duration: SAM_TURN_MS, easing: "cubic-bezier(0.65, 0, 0.35, 1)", playbackRate: 1, delay: 0 };

/** A turn of the code wheel as recorded, each [t, rot]: playing on its clock (at t ms) before SAM_TURN_MS, finished from then on. */
const turn = (pts: [number, number][]): Frame[] => pts.map(([t, rot]) => ({ t, v: "code", rot, rim: 0, swap: false, ...(t < SAM_TURN_MS ? { rotAt: t, rotTiming: TURN, rotPending: false } : { rotAt: null, rotDone: true }) }));

// @req UX-6
test("the steepest a CSS cubic-bezier eases, as a multiple of a linear ease: Samsara's in-out turn 2.86, linear 1", () => {
  assert.ok(Math.abs(easeMaxSlope("cubic-bezier(.65,0,.35,1)") - 2.857) < 0.01, String(easeMaxSlope("cubic-bezier(.65,0,.35,1)")));
  assert.ok(Math.abs(easeMaxSlope("cubic-bezier(0,0,1,1)") - 1) < 0.01);
  assert.equal(SAM_EASE, "cubic-bezier(.65,0,.35,1)", "the turn's ease is the one measured");
});

// @req UX-6
test("a turn's jump is a step the turn's ease cannot make in the time between its two frames, so a slow frame (a loaded machine, a software GPU) is not one, and a snap in a normal frame still is", () => {
  // 60° to rest in 900 ms: the ease moves at most 2.86 × 60° / 900 ms ≈ 0.19° a ms.
  assert.deepEqual(turnProblems(turn([[0, 60], [100, 56.5], [260, 22.6], [400, 4], [600, 0]]), "code", 60), [], "34° over 160 ms: the ease");
  assert.deepEqual(turnProblems(turn([[0, 60], [100, 56.5], [117, 22.6], [400, 4], [600, 0]]), "code", 60), ["jumps 56.5° → 22.6° at 117 ms"], "34° in one 17 ms frame: a snap");
  assert.deepEqual(turnProblems(turn([[0, 60], [17, 59], [34, 46]]), "code", 60), ["does not come to rest: ends at 46°"], "13° a frame is always within reach (15°)");
  assert.deepEqual(turnProblems(turn([[0, 60], [17, 30], [600, 50], [1600, 0]]), "code", 60), ["jumps 60° → 30° at 17 ms", "turns back 30° → 50° at 600 ms"], "a step back is a replay, however long the frame");
  assert.deepEqual(turnProblems(turn([[0, 30], [600, 0]]), "code", 60), ["starts at 30°, not near 60°"]);
  assert.deepEqual(turnProblems(turn([]), "code", 60), ["no frame of code"]);
  const rim = [{ t: 0, rim: 32 }, { t: 300, rim: 10 }, { t: 600, rim: 0 }].map((f): Frame => ({ ...f, v: "code", rot: 0, swap: false, rimAt: f.t, rimTiming: TURN, rimPending: false }));
  assert.deepEqual(turnProblems(rim, "code", 32, "rim"), [], "the rim, by its own angle: 22° over 300 ms");
});

// @req UX-6
test("a wheel that starts off rest and is never seen with a turn playing on it did not turn: 120° and 60° to rest, the rim's 32° and a 2° drag let go, at 14° a frame, are each a snap; a wheel held where a drag left it is not, but one that moves before its turn is seen is", () => {
  /** The wheel (or its rim) from `from`° to rest at 14° a frame, after a frame of the old view, with no turn on it. */
  const bare = (from: number, key: "rot" | "rim" = "rot"): Frame[] => {
    const out: Frame[] = [{ t: 0, v: "cost", rot: 0, rim: 0, swap: false }];
    for (let deg = from; ; deg -= Math.sign(deg) * Math.min(14, Math.abs(deg))) {
      out.push({ t: 17 * out.length, v: "code", rot: 0, rim: 0, swap: out.length === 1, rotAt: null, rimAt: null, [key]: deg });
      if (deg === 0) return out;
    }
  };
  for (const [from, key] of [[120, "rot"], [60, "rot"], [32, "rim"], [-2, "rot"]] as const) {
    const next = from - Math.sign(from) * Math.min(14, Math.abs(from));
    assert.deepEqual(turnProblems(bare(from, key), "code", from, key), [`no turn seen playing from ${from}°`, `moves with no turn playing: ${from}° → ${next}° at 34 ms`], `${from}° ${key}`);
  }
  assert.deepEqual(turnProblems([{ t: 0, v: "code", rot: 0, rim: 0, swap: false }, { t: 17, v: "code", rot: 0, rim: 0, swap: true }], "code", 0), [], "a wheel at rest with no turn to play");
  // Held at −20° for three frames where the drag left it, then eased to rest on the turn's clock.
  const held = [0, 17, 34].map((t): Frame => ({ t, v: "code", rot: -20, rim: 0, swap: false, rotAt: null }));
  const eased = recorded(-20, 918, (t) => t - 34).filter((f) => f.t > 34);
  assert.deepEqual(turnProblems(atRest([...held, ...eased], { rotDone: true }), "code", -20), [], "held, then turned");
  // 120° to 8° at 14° a frame with no turn on it, and only then a turn seen, at the end of its clock.
  const early = [...bare(120).slice(0, 10), { t: 170, v: "code", rot: 0, rim: 0, swap: false, rotAt: 899, rimAt: null, rotTiming: TURN, rotPending: false }];
  assert.deepEqual(turnProblems(atRest(early, { rotDone: true }), "code", 120), ["clock runs ahead: 899 ms at 170 ms, past the 117 ms the turn can have played", "moves with no turn playing: 120° → 106° at 34 ms"], "moved before the turn was seen, its clock first read 17 ms after a frame without it");
});

/** Frames of the code wheel, each [t, rot, its clock or null, pending]: a frame with no clock after one with it is the turn finished. */
const clocked = (pts: [number, number, number | null, boolean?][]): Frame[] =>
  pts.map(([t, rot, at, pending = false], n) => ({ t, v: "code", rot, rim: 0, swap: false, rotAt: at, rimAt: null, rotTiming: at == null ? null : TURN, rotPending: pending, rotDone: at == null && pts.slice(0, n).some((p) => p[2] != null) }));

// @req UX-6
test("a step is judged by the turn's own clock when the frames have it (its animation's currentTime): a main thread that learns late that the compositor started the turn holds the start angle and then catches up, which is the ease; a snap on the clock is still a jump", () => {
  // Held at 119.4° for 350 ms of frames, the clock pending at 20 ms (the browser had yet to start the turn), then 47° in one 17 ms frame: the turn's clock went from 20 ms to 300 ms, and runs on from there.
  assert.deepEqual(turnProblems(clocked([[0, 120, 0, true], [17, 119.4, 20, true], [367, 119.4, 20, true], [384, 72.4, 300], [600, 10, 516], [984, 0, null]]), "code", 120), []);
  assert.deepEqual(turnProblems(clocked([[0, 120, 0], [17, 119.4, 20], [34, 60, 37], [900, 0, null]]), "code", 120), ["jumps 119.4° → 60° at 34 ms"], "59° in 17 ms of its clock: a snap");
  assert.deepEqual(turnProblems(clocked([[0, 120, 0, true], [17, 110, 100, true], [34, 60, 50], [900, 0, null]]), "code", 120), ["jumps 110° → 60° at 34 ms"], "a clock that went back moved nothing");
  assert.deepEqual(turnProblems(clocked([[0, 120, null], [17, 60, 500], [900, 0, null]]), "code", 120), ["clock runs ahead: 500 ms at 17 ms, past the 117 ms the turn can have played", "jumps 120° → 60° at 17 ms"], "no clock on the first: the frames' own time");
});

// @req UX-6
test("a turn's clock is never let run ahead of the time since the turn can have started (a re-render that skips the clock is a jump), and a main thread blocked after the turn started (its clock read held at its start, pending) may catch up to that time", () => {
  // 119° to 5° in one frame, the clock from 20 ms to 800 ms, 34 ms after the last frame without the turn.
  assert.deepEqual(turnProblems(clocked([[0, 120, null], [17, 119, 20], [34, 5, 800], [900, 0, null]]), "code", 120), ["clock runs ahead: 800 ms at 34 ms, past the 87 ms the turn can have played", "jumps 119° → 5° at 34 ms"], "a skipped clock moved nothing");
  assert.deepEqual(turnProblems(clocked([[0, 120, 0], [17, 119, 20], [34, 5, 800], [900, 0, null]]), "code", 120), ["clock runs ahead: 800 ms at 34 ms, past the 84 ms the turn can have played", "jumps 119° → 5° at 34 ms"], "nor with the turn on the first frame");
  // The turn started after 0 ms; the first frame that read it, at 700 ms, read its clock still held at 0 (pending); 17 ms later it is at 700 ms.
  assert.deepEqual(turnProblems(clocked([[0, 120, null], [700, 120, 0, true], [717, 8.6, 700], [900, 0, null]]), "code", 120), [], "a clock within the time since the last frame without the turn");
});

// @req UX-6
test("a turn's clock first read more than CLOCK_SLACK_MS past the time since the frame before it skipped its start: 150, 200 or 250 ms skipped of 120° or 60° (each start within 12° and every step within reach) runs ahead; 100 ms is a frame read late, and a turn on the recording's first frame has its first clock taken as given", () => {
  for (const from of [120, 60]) {
    for (const skip of [150, 200, 250]) {
      const fs = recorded(from, 918, (t) => t - 17 + skip).filter((f) => f.rotAt == null || f.rotAt < SAM_TURN_MS);
      assert.deepEqual(turnProblems(atRest(fs, { rotDone: true }), "code", from), [`clock runs ahead: ${skip} ms at 17 ms, past the 117 ms the turn can have played`], `${from}°: ${skip} ms skipped`);
    }
    const late = recorded(from, 918, (t) => t - 17 + 100).filter((f) => f.rotAt == null || f.rotAt < SAM_TURN_MS);
    assert.deepEqual(turnProblems(atRest(late, { rotDone: true }), "code", from), [], `${from}°: 100 ms`);
    assert.deepEqual(turnProblems(atRest(late.slice(1), { rotDone: true }), "code", from), [], `${from}°: no frame before the turn`);
  }
});

// @req UX-6
test("a turn that ended on the same node ran to its clock's end only when it finished (not cancelled) and the time since it was first seen covers the rest; a new node with no turn on it is a snap", () => {
  const f = (t: number, rot: number, at: number | null, swap = false, done = false): Frame => ({ t, v: "code", rot, rim: 0, swap, rotAt: at, rimAt: null, rotTiming: at == null ? null : TURN, rotDone: done });
  assert.deepEqual(turnProblems([f(0, 60, 0), f(17, 60, 0), f(900, 0, null, false, true)], "code", 60), [], "held at 60° on its clock's start, then at rest when it finished: 900 ms of its clock");
  assert.deepEqual(turnProblems([f(0, 119, 0), f(17, 119, 0), f(34, 0, null, false, true)], "code", 119), ["jumps 119° → 0° at 34 ms"], "finished, says the page, 34 ms after it was first seen: a snap");
  assert.deepEqual(turnProblems([f(0, 119, 0), f(250, 100, 250), f(267, 0, null)], "code", 119), ["jumps 100° → 0° at 267 ms"], "cancelled mid-turn: a snap");
  assert.deepEqual(turnProblems([f(0, 60, 0), f(200, 45, 200), f(217, 0, null, true, true)], "code", 60), ["jumps 45° → 0° at 217 ms"], "re-rendered without the turn: a snap");
  // The browser held the turn's clock at its start (pending: it had not started it) for 900 ms; then a re-render, after the turn's time, draws the wheel at rest with no turn on it, as it should.
  const held = (end: number) => [{ ...f(0, 0, null), v: "cost" }, ...Array.from({ length: Math.floor(end / 17) }, (_, i) => ({ ...f(17 + 17 * i, 60, 0), rotPending: true }))];
  assert.deepEqual(turnProblems([...held(918), f(935, 0, null, true)], "code", 60), [], "a new node at rest once the turn's time is over");
  assert.deepEqual(turnProblems([...held(476), f(493, 0, null, true)], "code", 60), ["jumps 60° → 0° at 493 ms"], "a new node at rest before it: a snap");
  const rim = (t: number, deg: number, at: number | null, done = false): Frame => ({ t, v: "code", rot: 0, rim: deg, swap: false, rotAt: null, rimAt: at, rimTiming: at == null ? null : TURN, rimDone: done });
  assert.deepEqual(turnProblems([rim(0, 32, 0), rim(900, 0, null, true)], "code", 32, "rim"), [], "the rim, by its own clock");
});

// @req UX-6
test("a turn plays for SAM_TURN_MS on SAM_EASE (the ease its steps are judged by); any other timing is not the turn", () => {
  const f = (t: number, rot: number, at: number | null, timing: Frame["rotTiming"], done = false): Frame => ({ t, v: "code", rot, rim: 0, swap: false, rotAt: at, rimAt: null, rotTiming: timing, rotDone: done });
  assert.deepEqual(turnProblems([f(0, 60, 0, { duration: 300, easing: "linear", playbackRate: 1, delay: 0 }), f(17, 58, 17, { duration: 300, easing: "linear", playbackRate: 1, delay: 0 }), f(300, 0, null, null, true)], "code", 60), ["plays 300 ms linear, not 900 ms cubic-bezier(.65,0,.35,1)", "jumps 58° → 0° at 300 ms"]);
  assert.deepEqual(turnProblems([f(0, 60, 0, { duration: SAM_TURN_MS, easing: "ease", playbackRate: 1, delay: 0 }), f(900, 0, null, null, true)], "code", 60), ["plays 900 ms ease, not 900 ms cubic-bezier(.65,0,.35,1)"]);
  assert.deepEqual(turnProblems([f(0, 60, 0, null), f(900, 0, null, null, true)], "code", 60), ["plays with no timing read, not 900 ms cubic-bezier(.65,0,.35,1)"], "a clock read without its timing");
  assert.deepEqual(turnProblems([f(0, 60, 0, { duration: SAM_TURN_MS, easing: SAM_EASE, playbackRate: 1, delay: 0 }), f(900, 0, null, null, true)], "code", 60), [], "as written");
  assert.deepEqual(turnProblems([f(0, 60, 0, { duration: 1_800, easing: SAM_EASE, playbackRate: 1, delay: 0 }), f(1_800, 0, null, null, true)], "code", 60), ["plays 1800 ms cubic-bezier(.65,0,.35,1), not 900 ms cubic-bezier(.65,0,.35,1)"], "the turn's ease for twice its time");
});

// @req UX-6
test("a turn starts at once: one held by a delay (200 ms, filled backwards, so the wheel stands still and then plays its 900 ms, 1,100 ms in all) is not the turn, though each step keeps to its ease", () => {
  for (const from of [60, 120, -20]) {
    const late = recorded(from, 1_101, (t) => t - 17, () => ({ rotTiming: { ...TURN, delay: 200 } })).map((f) => (f.rotAt == null ? f : { ...f, rot: angleAt(from, Math.max(0, f.rotAt - 200)) }));
    assert.deepEqual(turnProblems(atRest(late, { rotDone: true }), "code", from), ["plays after a delay of 200 ms, not at once"], `${from}°`);
  }
});

// @req UX-6
test("a turn turns only the ring it was asked to: a view turn that also eases the rim, or a rim let go that also turns the realms, is reported though the ring judged eases smoothly", () => {
  for (const from of [120, -20]) {
    const both = recorded(from, 901, (t) => t - 17, (t) => ({ rim: angleAt(from, t - 17), rimAt: t - 17, rimTiming: TURN, rimPending: false }));
    assert.deepEqual(turnProblems(atRest(both, { rotDone: true, rimDone: true }), "code", from), [`a turn plays on the rim too at 17 ms`, `the rim turns too: at ${from}° at 17 ms`], `${from}°: the rim with the wheel`);
  }
  const rim = recorded(32, 901, (t) => t - 17, (t) => ({ rim: angleAt(32, t - 17), rimAt: t - 17, rimTiming: TURN, rimPending: false })).map((f) => (f.v === "code" ? { ...f, rot: angleAt(-20, f.rotAt!) } : f));
  assert.deepEqual(turnProblems(atRest(rim, { rotDone: true, rimDone: true }), "code", 32, "rim"), [`a turn plays on the wheel too at 17 ms`, `the wheel turns too: at -20° at 17 ms`], "the wheel with the rim");
  const alone = recorded(32, 901, (t) => t - 17, (t) => ({ rot: 0, rotAt: null, rotTiming: null, rim: angleAt(32, t - 17), rimAt: t - 17, rimTiming: TURN, rimPending: false }));
  assert.deepEqual(turnProblems(atRest(alone, { rimDone: true }), "code", 32, "rim"), [], "the rim alone");
});

// @req UX-6
test("a turn turns the ring about the wheel's centre: one about another point (its transform-origin lost, so it swings out of place) is reported though its angle eases smoothly; a centre drawn within 1 px of the wheel's is its rounding", () => {
  /** How far a ring turned `deg`° about the wheel's corner draws its centre from the wheel's, on a 320 px wheel. */
  const swung = (deg: number) => Math.round(2 * Math.hypot(160, 160) * Math.abs(Math.sin((deg * Math.PI) / 360)) * 10) / 10;
  for (const from of [120, -20]) {
    const fs = recorded(from, 901, (t) => t - 17, (t) => ({ rotOff: swung(angleAt(from, t - 17)) }));
    assert.deepEqual(turnProblems(atRest(fs, { rotDone: true, rotOff: 0 }), "code", from), [`turns about another point: its centre drawn ${swung(angleAt(from, 0))} px from the wheel's at 17 ms`], `${from}°`);
    const near = recorded(from, 901, (t) => t - 17, () => ({ rotOff: 1 }));
    assert.deepEqual(turnProblems(atRest(near, { rotDone: true }), "code", from), [], `${from}°: 1 px`);
  }
  const rim = recorded(32, 901, (t) => t - 17, (t) => ({ rot: 0, rotAt: null, rotTiming: null, rim: angleAt(32, t - 17), rimAt: t - 17, rimTiming: TURN, rimPending: false, rotOff: 0, rimOff: swung(angleAt(32, t - 17)) }));
  assert.deepEqual(turnProblems(atRest(rim, { rimDone: true }), "code", 32, "rim"), [`turns about another point: its centre drawn ${swung(32)} px from the wheel's at 17 ms`], "the rim");
});

/** Where a turn of `from`° to rest stands `ms` into its clock on SAM_EASE, to a tenth of a degree. */
function angleAt(from: number, ms: number) {
  const [x1, y1, x2, y2] = SAM_EASE.match(/-?[\d.]+/g)!.map(Number) as [number, number, number, number];
  const bz = (s: number, a: number, b: number) => 3 * (1 - s) ** 2 * s * a + 3 * (1 - s) * s * s * b + s ** 3;
  let [lo, hi] = [0, 1];
  for (let i = 0; i < 50; i++) [lo, hi] = bz((lo + hi) / 2, x1, x2) < Math.min(1, ms / SAM_TURN_MS) ? [(lo + hi) / 2, hi] : [lo, (lo + hi) / 2];
  return Math.round(from * (1 - bz(lo, y1, y2)) * 10) / 10;
}

/**
 * A turn of the code wheel from `from`°, after a frame of the old view at 0 ms, recorded every 17 ms up to `until`
 * ms, drawn where its clock `clock(t)` puts it, playing TURN; `o(t)` sets any other field of a frame.
 */
function recorded(from: number, until: number, clock: (t: number) => number, o: (t: number) => Partial<Frame> = () => ({})): Frame[] {
  const out: Frame[] = [{ t: 0, v: "cost", rot: 0, rim: 0, swap: false }];
  for (let t = 17; t <= until; t += 17) out.push({ t, v: "code", rot: angleAt(from, clock(t)), rim: 0, swap: false, rotAt: clock(t), rimAt: null, rotTiming: TURN, rotPending: false, ...o(t) });
  return out;
}
/** `fs` and then, a frame later, the wheel at rest with no turn on it: `o` says how it ended (a new node, finished). */
const atRest = (fs: Frame[], o: Partial<Frame>): Frame[] => [...fs, { t: fs.at(-1)!.t + 17, v: "code", rot: 0, rim: 0, swap: false, rotAt: null, rimAt: null, rotTiming: null, rotPending: false, ...o }];
/** The angle of the last frame of `fs`. */
const last = (fs: Frame[]) => fs.at(-1)!.rot;

// @req UX-6
test("a new node at rest after the turn's time is the page's own only when the browser never started the turn (its clock pending); a turn started late and then dropped by a re-render is a snap, and so is a clock held by a playbackRate of 0", () => {
  for (const from of [60, 120]) {
    // The browser starts the clock 500 ms late; a re-render at 952 ms, after the page's 900 ms, draws the wheel at rest with the clock at 435 ms.
    const late = recorded(from, 935, (t) => Math.max(0, t - 500), (t) => ({ rotPending: t <= 500 }));
    assert.deepEqual(turnProblems(atRest(late, { swap: true }), "code", from), [`jumps ${last(late)}° → 0° at 952 ms`], `${from}°: started late`);
    const half = recorded(from, 918, (t) => (t - 17) / 2, () => ({ rotTiming: { ...TURN, playbackRate: 0.5 } }));
    assert.deepEqual(turnProblems(atRest(half, { swap: true }), "code", from), ["plays at rate 0.5, not 1", `jumps ${last(half)}° → 0° at 935 ms`], `${from}°: at half speed, dropped`);
  }
  const frozen = recorded(60, 918, () => 0, () => ({ rotTiming: { ...TURN, playbackRate: 0 } }));
  assert.deepEqual(turnProblems(atRest(frozen, { swap: true }), "code", 60), ["plays at rate 0, not 1", "jumps 60° → 0° at 935 ms"], "a clock that never moves, started");
  const slow = recorded(60, 1_817, (t) => (t - 17) / 2, () => ({ rotTiming: { ...TURN, playbackRate: 0.5 } }));
  assert.deepEqual(turnProblems(atRest(slow, { rotDone: true }), "code", 60), ["plays at rate 0.5, not 1"], "the turn at half speed, to its finish");
});

// @req UX-6
test("a re-render mid-turn starts the new node's turn from the time since the turn began: after a late start that is ahead of the old clock and is the page carrying the turn on; past that time it runs ahead", () => {
  for (const from of [60, 120]) {
    // The browser starts the clock 100 ms late; at 204 ms a re-render's new node is set to 187 ms, pending for a frame.
    const on = recorded(from, 901, (t) => (t < 204 ? Math.max(0, t - 117) : t - 17), (t) => ({ rotPending: t <= 117 || t === 204, swap: t === 204 }));
    assert.deepEqual(turnProblems(atRest(on, { rotDone: true }), "code", from), [], `${from}°: carried on`);
    const past = recorded(from, 391, (t) => (t < 204 ? t - 17 : t + 496), (t) => ({ rotPending: t === 204, swap: t === 204 }));
    assert.deepEqual(turnProblems(atRest(past, { rotDone: true }), "code", from), ["clock runs ahead: 700 ms at 204 ms, past the 304 ms the turn can have played", `jumps ${angleAt(from, 170)}° → ${angleAt(from, 700)}° at 204 ms`], `${from}°: set 500 ms ahead`);
  }
});

// @req UX-6
test("a turn that finished on the same node had its whole time only once the turn's time can have passed: finish() mid-turn is a snap; a late turn cancelled after that time is still a snap, and one finished then is not", () => {
  for (const from of [60, 120]) {
    const cut = recorded(from, 425, (t) => t - 17);
    assert.deepEqual(turnProblems(atRest(cut, { rotDone: true }), "code", from), [`jumps ${last(cut)}° → 0° at 442 ms`], `${from}°: finished at 408 ms of its clock`);
  }
  const late = recorded(120, 952, (t) => Math.max(0, t - 500), (t) => ({ rotPending: t <= 500 }));
  assert.deepEqual(turnProblems(atRest(late, {}), "code", 120), [`jumps ${last(late)}° → 0° at 969 ms`], "cancelled at 969 ms with the clock at 452 ms");
  const held = recorded(60, 884, () => 0, () => ({ rotPending: true }));
  assert.deepEqual(turnProblems(atRest(held, { rotDone: true }), "code", 60), [], "read held at its start until it finished: its whole clock");
});

// @req UX-6
test("a turn that stops playing before its whole time can have passed is a snap whatever the step: cancelled or finished at 544 ms of 60° or 629 ms of 120°, with less than a frame's 15° left; run to its end, or stopped with only the angle's rounding left, it is not", () => {
  for (const [from, ms] of [[60, 544], [120, 629]] as const) {
    const cut = recorded(from, ms + 17, (t) => t - 17);
    assert.ok(last(cut) > 0.5 && last(cut) < 15, `${from}°: ${last(cut)}° left`);
    for (const end of [{}, { rotDone: true }]) assert.deepEqual(turnProblems(atRest(cut, end), "code", from), [`jumps ${last(cut)}° → 0° at ${ms + 34} ms`], `${from}° ${JSON.stringify(end)}`);
  }
  // A 20° drag let go, eased back on a clock the browser started 80 ms late; a re-render at 918 ms, after the page's 900 ms, draws the wheel at rest less than half a degree short.
  const short = recorded(-20, 901, (t) => Math.max(0, t - 97), (t) => ({ rotPending: t <= 97 }));
  assert.ok(Math.abs(last(short)) <= 0.5 && last(short) !== 0, `${last(short)}° left`);
  assert.deepEqual(turnProblems(atRest(short, { swap: true }), "code", -20), [], "a step of the angle's rounding (0.5° or less) is no move");
  const whole = recorded(120, 901, (t) => t - 17);
  assert.deepEqual(turnProblems(atRest(whole, { rotDone: true }), "code", 120), [], "finished a frame after its clock last read 884 ms");
});

// @req UX-6
test("a turn's clock, once read playing (not pending) on its node, runs no faster than the document timeline: started 500 ms late and then finished at 952 ms with its clock at 435 ms, or skipped 400 ms after a late start, it ran ahead; a clock stuck at 200 ms and then finished fell behind", () => {
  for (const from of [60, 120]) {
    const late = recorded(from, 935, (t) => Math.max(0, t - 500), (t) => ({ rotPending: t <= 500 }));
    assert.deepEqual(turnProblems(atRest(late, { rotDone: true }), "code", from), [`jumps ${last(late)}° → 0° at 952 ms`], `${from}°: started late, finished`);
    const skip = recorded(from, 986, (t) => (t <= 500 ? 0 : t <= 697 ? t - 500 : t - 100), (t) => ({ rotPending: t <= 500 }));
    assert.deepEqual(turnProblems(atRest(skip, { rotDone: true }), "code", from), ["clock runs ahead: 614 ms at 714 ms, past the 264 ms the turn can have played", `jumps ${angleAt(from, 197)}° → ${angleAt(from, 614)}° at 714 ms`], `${from}°: started late, then skipped 400 ms`);
    // Started 500 ms late and finished at 1292 ms, its clock at 775 ms: a degree or so from rest, still a snap.
    const near = recorded(from, 1_275, (t) => Math.max(0, t - 500), (t) => ({ rotPending: t <= 500 }));
    assert.deepEqual(turnProblems(atRest(near, { rotDone: true }), "code", from), [`jumps ${last(near)}° → 0° at 1292 ms`], `${from}°: started late, finished near the end of its clock`);
    const stuck = recorded(from, 935, (t) => Math.min(t - 17, 200));
    assert.deepEqual(turnProblems(atRest(stuck, { rotDone: true }), "code", from), ["clock falls behind: 200 ms at 323 ms, 106 ms behind the time since it was read playing", `jumps ${last(stuck)}° → 0° at 952 ms`], `${from}°: stuck at 200 ms, then finished`);
  }
});

// @req UX-6
test("a turn's clock that reads past the time the turn can have played is reported, not only capped: a skip from 136 ms to 503 ms, a skip of 80 or 100 ms more than the frame's 17 ms, or a clock at twice the frames' pace runs ahead; 30 ms more is a frame read late", () => {
  for (const from of [60, 120]) {
    const fs = recorded(from, 892, (t) => (t <= 153 ? t - 17 : t + 333)).filter((f) => f.rotAt == null || f.rotAt < SAM_TURN_MS);
    assert.deepEqual(turnProblems(atRest(fs, { rotDone: true }), "code", from), ["clock runs ahead: 503 ms at 170 ms, past the 203 ms the turn can have played", `jumps ${angleAt(from, 136)}° → ${angleAt(from, 503)}° at 170 ms`], `${from}°`);
    const fast = recorded(from, 459, (t) => 2 * (t - 17));
    assert.ok(turnProblems(fast, "code", from).includes("clock runs ahead: 102 ms at 68 ms, past the 101 ms the turn can have played"), `${from}°: at twice the frames' pace, its rate read as 1`);
    for (const more of [30, 80, 100]) {
      const by = recorded(from, 918, (t) => (t <= 289 ? t - 17 : t - 17 + more)).filter((f) => f.rotAt == null || f.rotAt < SAM_TURN_MS);
      const seen = turnProblems(atRest(by, { rotDone: true }), "code", from);
      if (more === 30) assert.deepEqual(seen, [], `${from}°: 30 ms more`);
      else assert.ok(seen.includes(`clock runs ahead: ${289 + more} ms at 306 ms, past the 339 ms the turn can have played`), `${from}°: ${more} ms more: ${seen.join("; ")}`);
    }
  }
});

// @req UX-6
test("a turn's clock that stops while it plays, not pending (frozen, or its animation paused), is reported once it is 100 ms behind its pace on the document timeline since it was read playing", () => {
  for (const from of [60, 120]) {
    const mid = recorded(from, 1_411, (t) => (t < 300 ? t - 17 : t < 800 ? 283 : t - 517));
    assert.deepEqual(turnProblems(atRest(mid, { rotDone: true }), "code", from), ["clock falls behind: 283 ms at 408 ms, 108 ms behind the time since it was read playing"], `${from}°: frozen 500 ms mid-turn, then on`);
  }
  const start = recorded(60, 2_907, (t) => (t < 2_017 ? 0 : t - 2_017));
  assert.deepEqual(turnProblems(atRest(start, { rotDone: true }), "code", 60), ["clock falls behind: 0 ms at 119 ms, 102 ms behind the time since it was read playing"], "held at its start for 2 s, not pending");
});

// @req UX-6
test("a main thread that reads the turn's clock stale for many frames reads the document timeline's time stale with it (Chrome under load): judged on that time, stale reads and then a fresh one neither fall behind nor run ahead, and a turn read stale to its finish had its whole time", () => {
  for (const from of [60, 120]) {
    // Read stale from 153 ms to 510 ms of frames (as Chrome did at load 12, for 370 ms), then fresh; read stale again from 753 ms until it finished.
    const stale = (t: number) => (t > 153 && t <= 510 ? 153 : t > 753 ? 753 : t);
    const fs = recorded(from, 901, (t) => stale(t) - 17, (t) => ({ tl: stale(t) }));
    assert.deepEqual(turnProblems(atRest(fs, { rotDone: true }), "code", from), [], `${from}°`);
  }
});

// @req UX-6
test("a step's time is never less than the frames' own: a clock read stale for a frame while the wheel moved is not a jump", () => {
  // A half turn: at 459 ms, after a slow frame, the frame reads the clock it read at 425 ms (408 ms), but the wheel stands where 442 ms of clock put it.
  assert.ok(angleAt(180, 408) - angleAt(180, 442) > 15, "more than a frame's 15°");
  const fs = recorded(180, 901, (t) => t - 17);
  const stale = [...fs.filter((f) => f.t <= 425), { ...fs.find((f) => f.t === 425)!, t: 459, rot: angleAt(180, 442) }, ...fs.filter((f) => f.t > 459)];
  assert.deepEqual(turnProblems(atRest(stale, { rotDone: true }), "code", 180), [], "0 ms of clock, 34 ms of frames");
});

// @req UX-6
test("samsara.spec's recorder keeps every field of a frame that turnProblems reads, the document timeline's time among them (the base of the turn's clock) and where each ring draws the wheel's centre, and reads a paused turn's clock as well as a running one's", () => {
  const spec = readFileSync(join(import.meta.dirname, "e2e", "samsara.spec.ts"), "utf8");
  const push = spec.match(/w\.__frames\.push\(\{([^}]*)\}\)/)![1]!;
  const fields: Record<keyof Frame, true> = { t: true, tl: true, v: true, rot: true, rim: true, swap: true, rotAt: true, rimAt: true, rotTiming: true, rimTiming: true, rotDone: true, rimDone: true, rotPending: true, rimPending: true, rotOff: true, rimOff: true };
  for (const k of Object.keys(fields)) assert.match(push, new RegExp(`\\b${k}: `), k);
  assert.match(spec, /pending: !!a\?\.pending/);
  assert.match(spec, /playbackRate: a!\.playbackRate/);
  assert.match(spec, /delay: tm\.delay/);
  assert.match(spec, /x\.playState === "running" \|\| x\.playState === "paused"/);
  assert.match(push, /\btl: Math\.round\(Number\(document\.timeline\.currentTime\) - tl0\)/);
  // Where each ring draws the wheel's centre (its viewBox's), against where the wheel itself draws it.
  assert.match(spec, /new DOMPoint\(vb\.x \+ vb\.width \/ 2, vb\.y \+ vb\.height \/ 2\)\.matrixTransform\(el\.getScreenCTM\(\)!\)/);
  assert.match(push, /\brotOff: off\(rot\), rimOff: off\(rim\)/);
});

// @req PRIV-7
test("a browser-test worker has its throwaway homes in its own environment before anything is seeded, and they are the homes its server gets", async () => {
  const tmp = realpathSync(mkdtempSync(join(tmpdir(), "wit-worker-homes-")));
  const homes = homesFor(tmp);
  assert.deepEqual(homes, { HOME: join(tmp, "home"), WIT_TEST_HOME: join(tmp, "home"), WIT_HOME: join(tmp, "data"), CLAUDE_CONFIG_DIR: join(tmp, "claude"), CODEX_HOME: join(tmp, "home", ".codex") });
  const served = envFor(tmp, join(tmp, "work", "proj"));
  assert.deepEqual(Object.fromEntries(Object.keys(homes).map((k) => [k, served[k]])), homes);
  // The worker's own seeding (uiTest): a seed's `extra` runs with the homes already moved. The seed stops there, before any server.
  const was = { ...process.env };
  const seen: Record<string, string | undefined> = {};
  const stop = new Error("seeded");
  try {
    await assert.rejects(serveWorker(tmp, { extra: () => {
      for (const k of Object.keys(homes)) seen[k] = process.env[k];
      throw stop;
    } }), stop);
    assert.deepEqual(seen, homes);
  } finally {
    for (const k of Object.keys(process.env)) if (!(k in was)) delete process.env[k];
    Object.assign(process.env, was);
    rmSync(tmp, { recursive: true, force: true });
  }
});
