// Blame (ARCH-26, §3): a flag is introduced at the start of its current continuous lifetime. Blame is
// exact when that start is past the lowest position History has folded (or is the repository's first
// commit, or a subject file was born there); a lifetime that starts at the fold's base is only a lower
// bound, "introduced at or before" it, with how much earlier history has been read (k%) and whether a
// filler is reading it now; a commit the fold hasn't reached is pending. A flag request makes the filler
// fold backward from A, a segment at a time, until the flag's blame is exact or the horizon is reached.
import assert from "node:assert/strict";
import type { DatabaseSync } from "node:sqlite";
import { test } from "node:test";
import { blameOf } from "../src/analyze/history/blame.ts";
import { stateAt } from "../src/analyze/history/facts.ts";
import { filesAt } from "../src/analyze/history/fold.ts";
import type { Job } from "../src/collect/fill.ts";
import { runGit } from "../src/collect/gitrun.ts";
import { fillReading, type Holder, type Procs } from "../src/collect/lease.ts";
import { currentRange, historyWork } from "../src/collect/history-tier0.ts";
import { normalise } from "../src/core/config.ts";
import { openHistory } from "../src/core/history.ts";
import { LIMITS } from "../src/core/limits.ts";
import { getMeta } from "../src/core/store.ts";
import { branchy, flagged, foldAll, prepared, RULES_CFG } from "./history-helpers.ts";
import { HOUR } from "./sdlc-helpers.ts";

const T0 = Date.UTC(2026, 3, 1);

/** The fid of the flag at `pos` whose line (rule and subjects' paths) is `want`. */
function fidOf(db: DatabaseSync, pos: number, want: string): string {
  const paths = filesAt(db, pos);
  const found = stateAt(db, pos).find((f) => {
    const s = f.subjects;
    const names = [s.file, ...(s.members ?? []), s.from, s.to].filter((x) => x !== undefined).map((k) => paths.get(k!)!);
    return `${f.rule} ${[...names, ...(s.modules ?? [])].join(",")}` === want;
  });
  assert.ok(found, `no ${want} at ${pos}`);
  return found!.fid;
}
const sha = (db: DatabaseSync, pos: number) => (db.prepare("select sha from commits_pos where pos = ?").get(pos) as { sha: string }).sha;

// @req ARCH-26
test("a lifetime that starts at the fold's base is bounded, never introduced there; past the base, at the first commit, or on a file born at the base it is exact", async () => {
  const { r, c } = flagged();
  r.commit("feat: l5", { "src/util/l5.ts": branchy("h", 12) }, T0 + 10 * HOUR);
  const last = c.length;
  const db = await prepared(r.root);
  foldAll(db, r.root, 3, last, false, RULES_CFG);
  const A = 3;
  const hub = fidOf(db, 5, "hub src/core/hub.ts");
  const l2l3 = fidOf(db, 5, "file-cycle src/lib/l2.ts,src/lib/l3.ts");
  const hubL1 = fidOf(db, 5, "file-cycle src/core/hub.ts,src/lib/l1.ts");
  // The hub (from 1) and l2-l3's cycle (from 2) hold at the base: at or before it, with none of the history before it read.
  for (const fid of [hub, l2l3]) {
    assert.deepEqual(blameOf(db, fid, 5, { A, reading: false }), { blame: "bounded", atOrBefore: { pos: 3, sha: sha(db, 3) }, horizon: false, blame_progress: { k: 0, reading: false } });
  }
  assert.deepEqual(blameOf(db, hubL1, 5, { A, reading: false }), { blame: "exact", introduced: { pos: 5, sha: sha(db, 5) } });
  // A fixed flag is blamed by the lifetime its last span closes: the hub ended at 9.
  assert.equal(blameOf(db, hub, last, { A, reading: false })!.blame, "bounded");
  assert.equal(blameOf(db, "no-such-fid", 5, { A, reading: false }), null);
  // Past what is folded, or below the base: pending.
  assert.deepEqual(blameOf(db, hub, last + 1, { A, reading: false }), { blame: "pending" });
  assert.deepEqual(blameOf(db, hub, 2, { A, reading: false }), { blame: "pending" });

  // l5 is born at the base of a fold from it: its function's complexity can't be older.
  const late = await prepared(r.root);
  foldAll(late, r.root, last, last, false, RULES_CFG);
  assert.equal(blameOf(late, fidOf(late, last, "cyclomatic src/util/l5.ts"), last, { A: last, reading: false })!.blame, "exact");
  assert.equal(blameOf(late, fidOf(late, last, "file-cycle src/util/l2.ts,src/util/l3.ts"), last, { A: last, reading: false })!.blame, "bounded");

  // From the first commit nothing is earlier: exact there.
  const all = await prepared(r.root);
  foldAll(all, r.root, 0, last, false, RULES_CFG);
  assert.deepEqual(blameOf(all, fidOf(all, 0, "cyclomatic src/lib/l0.ts"), 0, { A: 0, reading: false }), { blame: "exact", introduced: { pos: 0, sha: sha(all, 0) } });
  assert.deepEqual(blameOf(all, hub, 5, { A: 0, reading: false }), { blame: "exact", introduced: { pos: 1, sha: sha(all, 1) } });
  // A module cycle is blamed under the module key, and a rule break by its fid too.
  assert.deepEqual(blameOf(all, fidOf(all, 6, "module-cycle src/core,src/util"), 6, { A: 0, reading: false }), { blame: "exact", introduced: { pos: 5, sha: sha(all, 5) } });
});

// @req ARCH-26
test("a bounded flag's progress is the share of history from A down to the horizon read so far, a segment under way included; at the horizon it says so", async () => {
  const { r } = flagged();
  const db = await prepared(r.root);
  foldAll(db, r.root, 6, 9, false, RULES_CFG);
  const hub = fidOf(db, 6, "hub src/core/hub.ts");
  assert.deepEqual(blameOf(db, hub, 6, { A: 6, reading: true }), { blame: "bounded", atOrBefore: { pos: 6, sha: sha(db, 6) }, horizon: false, blame_progress: { k: 0, reading: true } });
  // A segment from 3 has reached 4 (two commits of six read); then it is joined at 6: three of six.
  foldAll(db, r.root, 3, 4, false, RULES_CFG);
  assert.deepEqual(blameOf(db, hub, 6, { A: 6, reading: true }), { blame: "bounded", atOrBefore: { pos: 6, sha: sha(db, 6) }, horizon: false, blame_progress: { k: 33, reading: true } });
  foldAll(db, r.root, 3, 9, false, RULES_CFG);
  assert.equal(getMeta(db, "fold_base"), "3");
  assert.deepEqual(blameOf(db, hub, 6, { A: 6, reading: false })!, { blame: "bounded", atOrBefore: { pos: 3, sha: sha(db, 3) }, horizon: false, blame_progress: { k: 50, reading: false } });
  // A first commit History holds that has a parent beyond the horizon (its files born before it): "before the horizon", all read.
  db.prepare("update commits_pos set parent_sha = 'beyond' where pos = 0").run();
  db.prepare("update lineages set born_pos = -1 where born_pos = 0").run();
  foldAll(db, r.root, 0, 9, false, RULES_CFG);
  assert.deepEqual(blameOf(db, hub, 6, { A: 6, reading: false })!, { blame: "exact", introduced: { pos: 1, sha: sha(db, 1) } });
  const l0 = fidOf(db, 0, "cyclomatic src/lib/l0.ts");
  assert.deepEqual(blameOf(db, l0, 0, { A: 6, reading: false }), { blame: "bounded", atOrBefore: { pos: 0, sha: sha(db, 0) }, horizon: true, blame_progress: { k: 100, reading: false } });
  const atHorizon = blameOf(db, l0, 0, { A: 0, reading: false });
  assert.equal(atHorizon?.blame === "bounded" && atHorizon.blame_progress.k, 100, "A at the horizon: nothing earlier to read");
});

// @req ARCH-26 DATA-15
test("a flag request folds backward from A a segment at a time until the flag's blame is exact or the horizon is reached, and no further", async () => {
  const { r, c } = flagged();
  // Releases at c3 and c6: the default range is v1.0.0 → v1.1.0 (rule 2), so A is 3.
  r.git("tag", "v1.0.0", c[3]!);
  r.git("tag", "v1.1.0", c[6]!);
  let n = 0;
  const fresh = () => openHistory(`/work/blame-${n++}`, { path: null, filler: true }).db;
  let db = fresh();
  let span: number | undefined = 1;
  const runJob = async (j: Job) => {
    const work = historyWork({ root: r.root, db, git: runGit, cfg: RULES_CFG, ...(span ? { blameSpan: span } : {}) });
    try {
      for (;;) {
        const piece = work.run(j, { git: runGit, limits: LIMITS, now: Date.now() });
        db.exec("begin immediate");
        piece.write?.();
        db.exec("commit");
        if (piece.done) return;
        if (piece.wait) await piece.wait;
      }
    } finally {
      await work.close();
    }
  };
  await runJob({ kind: "intent", tier: 2, ids: [], payload: { range: true } });
  const range = currentRange({ root: r.root, db, git: runGit, cfg: RULES_CFG }, LIMITS)!;
  assert.equal(range.from.pos, 3);
  const l2l3 = fidOf(db, 5, "file-cycle src/lib/l2.ts,src/lib/l3.ts");
  assert.equal(blameOf(db, l2l3, 5, { A: 3, reading: false })!.blame, "bounded");
  await runJob({ kind: "priority", tier: 2, ids: [], payload: { flag: l2l3 } });
  // One commit back (2: still the base), then another (1): the cycle starts at 2, past it.
  assert.deepEqual(blameOf(db, l2l3, 5, { A: 3, reading: false }), { blame: "exact", introduced: { pos: 2, sha: sha(db, 2) } });
  assert.equal(getMeta(db, "fold_base"), "1", "and no further back");
  // A flag already exact, or no flag at all, folds nothing more.
  await runJob({ kind: "priority", tier: 2, ids: [], payload: { flag: l2l3 } });
  await runJob({ kind: "priority", tier: 2, ids: [], payload: { flag: "nope" } });
  assert.equal(getMeta(db, "fold_base"), "1");
  // The hub, from 1: back to the first commit, where blame is exact.
  const hub = fidOf(db, 5, "hub src/core/hub.ts");
  await runJob({ kind: "priority", tier: 2, ids: [], payload: { flag: hub } });
  assert.deepEqual(blameOf(db, hub, 5, { A: 3, reading: false }), { blame: "exact", introduced: { pos: 1, sha: sha(db, 1) } });
  assert.equal(getMeta(db, "fold_base"), "0");
  // l0's complexity holds from 0. Made the first commit past a horizon (a parent History doesn't hold, its
  // files born before it), it is still bounded there: a request for it completes, folding nothing more.
  db.prepare("update commits_pos set parent_sha = 'beyond' where pos = 0").run();
  db.prepare("update lineages set born_pos = -1 where born_pos = 0").run();
  const l0 = fidOf(db, 5, "cyclomatic src/lib/l0.ts");
  const atHorizon = { blame: "bounded", atOrBefore: { pos: 0, sha: sha(db, 0) }, horizon: true, blame_progress: { k: 100, reading: false } };
  assert.deepEqual(blameOf(db, l0, 5, { A: 3, reading: false }), atHorizon);
  const folded = getMeta(db, "folded_pos");
  await runJob({ kind: "priority", tier: 2, ids: [], payload: { flag: l0 } });
  assert.deepEqual([getMeta(db, "fold_base"), getMeta(db, "seam_base"), getMeta(db, "folded_pos")], ["0", null, folded]);
  assert.deepEqual(blameOf(db, l0, 5, { A: 3, reading: false }), atHorizon);

  // By default the first segment is BLAME_SPAN (32) commits: here all of them at once.
  db = fresh();
  span = undefined;
  await runJob({ kind: "intent", tier: 2, ids: [], payload: { range: true } });
  await runJob({ kind: "priority", tier: 2, ids: [], payload: { flag: hub } });
  assert.deepEqual([getMeta(db, "fold_base"), blameOf(db, hub, 5, { A: 3, reading: false })!.blame], ["0", "exact"]);
  // A segment under way (a filler stopped inside it) is gone on with, from its own base.
  db = fresh();
  await runJob({ kind: "intent", tier: 2, ids: [], payload: { range: true } });
  foldAll(db, r.root, 0, 1, false, RULES_CFG);
  assert.deepEqual([getMeta(db, "seam_base"), getMeta(db, "seam_pos")], ["0", "1"]);
  span = 1;
  await runJob({ kind: "priority", tier: 2, ids: [], payload: { flag: hub } });
  assert.deepEqual([getMeta(db, "fold_base"), getMeta(db, "seam_base"), blameOf(db, hub, 5, { A: 3, reading: false })!.blame], ["0", null, "exact"]);
});

// @req DATA-15
test("a fill is reading while the fill lease has a live holder: another host's, or a process alive on this one", () => {
  const db = openHistory("/work/blame-lease", { path: null, filler: true }).db;
  const procs = (alive: boolean): Procs => ({ alive: () => alive, stop: () => {} });
  assert.equal(fillReading(db, procs(true), "here"), false, "no holder");
  const put = (h: Holder) => db.prepare("insert or replace into lease (name, pid, started, host_id, token, counter) values ('fill', ?, ?, ?, ?, ?)").run(h.pid, h.started, h.host, h.token, h.counter);
  put({ pid: 42, started: 1, host: "here", token: "t", counter: 0 });
  assert.equal(fillReading(db, procs(true), "here"), true);
  assert.equal(fillReading(db, procs(false), "here"), false, "its process is gone");
  assert.equal(fillReading(db, procs(false), "elsewhere"), true, "another host's: taken as live");
});
