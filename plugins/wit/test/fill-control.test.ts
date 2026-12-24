// The fill controller (DATA-15), the seam a browser test drives a partial fill through: a server
// bound to one holds its root's in-process fill where the test asks (before the first step when held,
// or once a range reaches a readiness), fills on when resumed, starts History again from nothing on a
// reset, and reads the SDLC sources when a test announces a commit or tag it just made.
import assert from "node:assert/strict";
import { realpathSync } from "node:fs";
import { join } from "node:path";
import type { DatabaseSync } from "node:sqlite";
import { test } from "node:test";
import { type Readiness, readiness } from "../src/analyze/history/readiness.ts";
import { settled } from "../src/collect/ensure.ts";
import { fillController, holds, type Until } from "../src/collect/fillControl.ts";
import type { GateContext } from "../src/collect/filler.ts";
import { type GitRun, runGit } from "../src/collect/gitrun.ts";
import { UNTOUCHED } from "../src/collect/history-meta.ts";
import { acquire, holderOf, PROCS, release, self } from "../src/collect/lease.ts";
import { currentRange } from "../src/collect/history-tier0.ts";
import { onHistory } from "../src/collect/signal.ts";
import { loadConfig } from "../src/core/config.ts";
import { historyPath, openHistory } from "../src/core/history.ts";
import { LIMITS } from "../src/core/limits.ts";
import { getMeta, setMeta } from "../src/core/store.ts";
import { project, refreshSdlc } from "../src/surfaces/api.ts";
import { tempDir } from "./hooks-helpers.ts";
import { Repo } from "./sdlc-helpers.ts";

// History fills in-process here, in this process's in-memory history.db, as the e2e server's does.
process.env.WIT_DB = ":memory:";
process.env.WIT_HISTORY_FILL = "complete";

const HOUR = 3_600_000;
/** A repository with four commits on main and one on a side branch, named as git names it. */
function repo() {
  const r = new Repo();
  const t = Date.now() - 10 * HOUR;
  const c = [0, 1, 2, 3].map((i) => r.commit(`feat: ${i}`, { [`f${i}.ts`]: `export const v${i} = ${i};\n` }, t + i * HOUR));
  r.git("checkout", "-q", "-b", "side");
  const side = r.commit("feat: side", { "side.ts": "export const s = 1;\n" }, t + 5 * HOUR);
  r.git("checkout", "-q", "main");
  r.root = realpathSync(r.root);
  return { root: r.root, c, side, r };
}

/** A controller bound to `root` as a server binds it: a read is the SDLC read a server makes now, and each word to the pages is counted. */
function serving(root: string, held: boolean) {
  const fill = fillController({ held });
  let pushes = 0;
  const unbind = fill.bind(root, { read: () => void refreshSdlc(project(root), Date.now(), 0), push: () => void pushes++ });
  return { fill, unbind, pushes: () => pushes };
}

/** history.db as this process holds it (the shared in-memory one, or the file under a file WIT_DB). */
const history = (root: string): DatabaseSync => openHistory(root, { path: historyPath(root) })!.db;
const count = (db: DatabaseSync, table: string) => {
  const made = db.prepare("select 1 from sqlite_master where type = 'table' and name = ?").get(table);
  return made ? (db.prepare(`select count(*) as n from ${table}`).get() as { n: number }).n : 0;
};
/** The default range's readiness, null below tier0 or while History can't name it yet. */
function defaultReady(root: string, db = history(root)) {
  if (!count(db, "commits_pos")) return null;
  const range = currentRange({ root, db, git: runGit, cfg: loadConfig(root) }, LIMITS);
  return range && readiness(db, { from: range.from.pos, to: range.to.pos });
}
const posOf = (db: DatabaseSync, sha: string) => (db.prepare("select pos from commits_pos where sha = ?").get(sha) as { pos: number }).pos;
/** Whether an in-process fill of `root` is running: settled(root) hasn't settled within a few turns of the event loop. */
async function running(root: string) {
  let done = false;
  void settled(root).then(() => (done = true));
  for (let i = 0; i < 5; i++) await new Promise((r) => setImmediate(r));
  return !done;
}

// @req DATA-15
test("a held controller holds its root's fill before the first step; until fills the default range to a readiness and holds there; resume fills on to the end", async () => {
  const { root } = repo();
  const s = serving(root, true);
  try {
    s.fill.refs();
    assert.equal(s.pushes(), 1, "refs reads the SDLC sources now and tells the pages");
    const db = history(root);
    assert.equal(count(db, "history_requests"), 1, "HEAD is asked for");
    assert.ok(await running(root), "a fill started");
    assert.equal(count(db, "commits_pos"), 0, "and holds before its first step: nothing filled");
    await s.fill.until({ readiness: "tier0" });
    assert.equal(defaultReady(root), "tier0");
    assert.ok(await running(root), "held there");
    assert.equal(getMeta(db, "background_tier"), null, "the whole-history step not taken");
    await s.fill.until({ readiness: "tier0" });
    assert.ok(await running(root), "asked again for a readiness it holds: still held");
    await s.fill.resume();
    assert.equal(await running(root), false, "resume fills on to the end");
    assert.equal(getMeta(db, "background_tier"), "0");
    assert.equal(count(db, "history_requests"), 0);
  } finally {
    s.unbind();
  }
});

// @req DATA-15
test("a gate holds always when held, never when free, and once a named range reads the readiness asked for: never when git can't name an end, an end is off the main line, or History doesn't hold the range yet", () => {
  // An in-memory history.db holding three commits on the main line, its Tier 0 done and no blob left unsized.
  const db = openHistory("/gate-unit", { path: null, filler: true }).db;
  [0, 1, 2].forEach((pos) => db.prepare("insert into commits_pos (pos, sha, at) values (?, ?, ?)").run(pos, `c${pos}`, pos));
  setMeta(db, UNTOUCHED, "1");
  const names: Record<string, string> = { v1: "c0", v2: "c2", side: "s9" };
  const git: GitRun = (_root, args) => {
    const sha = names[args.at(-1)!.replace("^{commit}", "")];
    return sha ? { ok: true, code: 0, stdout: `${sha}\n` } : { ok: false, code: 1, stdout: "" };
  };
  const at: GateContext = { root: "/gate-unit", db, git, cfg: loadConfig("/gate-unit"), limits: LIMITS };
  const until = (from: string, to: string, readiness: Readiness): Until => ({ range: { from, to }, readiness });
  assert.equal(holds("held", at), true);
  assert.equal(holds(null, at), false);
  assert.equal(holds(until("v1", "v2", "tier0"), at), true, "the range reads tier0");
  assert.equal(holds(until("v1", "v2", "tier2"), at), false, "tier0 is below tier2: fill on");
  assert.equal(holds(until("no-such-tag", "v2", "tier0"), at), false, "a name git can't resolve");
  assert.equal(holds(until("v1", "side", "tier0"), at), false, "a commit off the main line");
  setMeta(db, UNTOUCHED, "0");
  assert.equal(holds(until("v1", "v2", "tier0"), at), false, "History doesn't hold the range yet");
});

// @req DATA-15
test("until a named range holds once that range reads the readiness; a readiness not yet reachable fills on to the end", async () => {
  const { root, c } = repo();
  const s = serving(root, true);
  try {
    s.fill.refs();
    await s.fill.until({ range: { from: c[1]!, to: c[2]! }, readiness: "tier0" });
    const db = history(root);
    assert.equal(readiness(db, { from: posOf(db, c[1]!), to: posOf(db, c[2]!) }), "tier0");
    assert.ok(await running(root), "held");
    await s.fill.reset();
    await s.fill.until({ readiness: "tier2" });
    assert.equal(await running(root), false, "tier2 isn't filled yet: filled to the end");
    assert.equal(defaultReady(root), "tier0");
  } finally {
    s.unbind();
  }
});

// @req DATA-15
test("reset stops the fill, empties History and holds the next fill before its first step; resume tells the pages once even with nothing to fill", async () => {
  const { root, r } = repo();
  const s = serving(root, false);
  try {
    s.fill.refs();
    await settled(root);
    assert.equal(defaultReady(root), "tier0", "not held: filled at once");
    await s.fill.reset();
    assert.ok(await running(root), "a fill started again");
    assert.deepEqual([count(history(root), "commits_pos"), defaultReady(root)], [0, null], "History empty, the fill held");
    await s.fill.reset();
    assert.ok(await running(root), "a held fill is stopped, and the next one held");
    await s.fill.resume();
    assert.equal(defaultReady(root), "tier0", "resumed: filled again");
    const heard: string[] = [];
    const stop = onHistory((at) => void heard.push(at));
    await s.fill.resume();
    stop();
    assert.deepEqual(heard, [root], "nothing left to fill: one word to the pages, from the resume itself");
    // A commit the test just made, announced: a head-moved request, filled.
    r.commit("feat: 4", { "f4.ts": "export const v4 = 4;\n" }, Date.now() - HOUR);
    s.fill.refs();
    await settled(root);
    assert.equal(s.pushes(), 2);
    assert.equal(count(history(root), "commits_pos"), 5);
  } finally {
    s.unbind();
  }
});

// @req DATA-15
test("unbinding stops the fill it holds, and leaves the root's later fills alone", async () => {
  const { root } = repo();
  const s = serving(root, true);
  s.fill.refs();
  assert.ok(await running(root), "held");
  s.unbind();
  assert.equal(await running(root), false, "stopped, not left waiting");
  assert.equal(count(history(root), "commits_pos"), 0, "having written nothing");
  refreshSdlc(project(root), Date.now(), 0);
  await settled(root);
  assert.equal(defaultReady(root), "tier0", "the next fill isn't held");
});

// @req DATA-15
test("reset empties a history.db file too, which the next filler builds again", async () => {
  process.env.WIT_DB = join(tempDir("wit-control-"), "wit.db");
  try {
    const { root } = repo();
    const s = serving(root, false);
    try {
      s.fill.refs();
      await settled(root);
      assert.equal(defaultReady(root), "tier0");
      await s.fill.reset();
      assert.equal(count(history(root), "commits_pos"), 0);
      await s.fill.resume();
      assert.equal(defaultReady(root), "tier0");
    } finally {
      s.unbind();
    }
  } finally {
    process.env.WIT_DB = ":memory:";
  }
});

// @req DATA-15
test("reset empties History only under the fill lease: while another filler holds it, reset fails and drops nothing", async () => {
  const { root } = repo();
  const s = serving(root, false);
  try {
    s.fill.refs();
    await settled(root);
    const db = history(root);
    const filled = count(db, "commits_pos");
    assert.ok(filled > 0);
    // Another process's filler, alive on this host (this pid stands in for it), holding the lease.
    const other = { ...self(), pid: process.pid };
    assert.ok(acquire(db, "fill", other, { procs: PROCS, now: 0, seen: new Map() }));
    await assert.rejects(s.fill.reset(), /another filler holds history\.db's fill lease/);
    assert.equal(count(db, "commits_pos"), filled, "nothing dropped under its feet");
    release(db, "fill", other.token);
    await s.fill.reset();
    assert.equal(count(history(root), "commits_pos"), 0, "free again: emptied");
    assert.notEqual(holderOf(history(root), "fill")?.token, other.token, "the lease went with the rest (the next fill, held, has taken it afresh)");
  } finally {
    s.unbind();
  }
});
