// Tier 0 for the default range (DATA-15): with no intent, once the metadata pass holds the horizon,
// the filler works out the default range from the release tags and B₀, lists the trees at A, B and
// HEAD (`ls-tree -l`), gives every file untouched since before the horizon its life, and sizes every
// blob in A..B (`cat-file --batch-check` for those the trees didn't size). It reads no blob content.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { existsSync, readdirSync, rmSync, symlinkSync } from "node:fs";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { test } from "node:test";
import { horizonProgress, readiness } from "../src/analyze/history/readiness.ts";
import { startFill } from "../src/collect/filler.ts";
import { ingestGit, readRefs } from "../src/collect/git.ts";
import { type GitRun, type GitStream, runGit } from "../src/collect/gitrun.ts";
import { BEFORE } from "../src/collect/history-lives.ts";
import { GitReadFailed, metadataPass } from "../src/collect/history-meta.ts";
import { currentRange, historyWork } from "../src/collect/history-tier0.ts";
import type { Job } from "../src/collect/fill.ts";
import { loadConfig, normalise } from "../src/core/config.ts";
import { historyPath, openHistory } from "../src/core/history.ts";
import { LIMITS, type Limits } from "../src/core/limits.ts";
import { dbPath } from "../src/core/paths.ts";
import { openStore } from "../src/core/store.ts";
import { HOUR, Repo, tmp } from "./sdlc-helpers.ts";
import { buildCached } from "./sim/build/scenario.ts";
import { mainLine } from "./sim/lifecycle.ts";
import { rangeRule1 } from "./sim/scenarios/range-rule1.ts";
import { rangeRule2 } from "./sim/scenarios/range-rule2.ts";
import { rangeRule3 } from "./sim/scenarios/range-rule3.ts";
import { releases } from "./sim/scenarios/releases.ts";

const T0 = Date.UTC(2026, 3, 1);
let roots = 0;
const historyDb = () => openHistory(`/work/tier0-${roots++}`, { path: null, filler: true }).db;
const JOB: Job = { kind: "background", tier: 0, ids: [], payload: {} };

/**
 * `run`'s answer as git streams it: handed over in pieces of `size` characters (a tree entry cut anywhere), each
 * on a later turn of the loop, as a pipe gives it; stopped, it hands over no more.
 */
function streamOf(run: GitRun, size = 1 << 16): GitStream {
  return (root, args, onData) => {
    let stopped = false;
    const done = (async () => {
      const r = run(root, args);
      for (let i = 0; i < r.stdout.length && !stopped; i += size) {
        await new Promise((ok) => setImmediate(ok));
        onData(r.stdout.slice(i, i + size));
      }
      return { ok: r.ok, code: r.code };
    })();
    return { done, stop: () => void (stopped = true), pause: () => {}, resume: () => {} };
  };
}

/** Every git call the work makes, with its standard input, and whether it was streamed (`stream`) or answered whole (`git`). */
function recorder(run: GitRun = runGit, size?: number) {
  const calls: { args: string[]; input?: string; streamed?: true }[] = [];
  const git: GitRun = (root, args, opts) => {
    calls.push({ args, ...(opts?.input === undefined ? {} : { input: opts.input }) });
    return run(root, args, opts);
  };
  const stream = streamOf((root, args) => (calls.push({ args, streamed: true }), run(root, args)), size);
  return { git, stream, calls, of: (cmd: string) => calls.filter((c) => c.args[0] === cmd) };
}

/** Runs the filler's work on `db` as the filler would, each piece in a transaction, until it is done. */
async function fill(
  db: DatabaseSync,
  root: string,
  { limits = LIMITS, git = runGit as GitRun, cfg = normalise({}), work = historyWork({ root, db, git, stream: streamOf(git), cfg }) }: { limits?: Limits; git?: GitRun; cfg?: ReturnType<typeof normalise>; work?: ReturnType<typeof historyWork> } = {},
) {
  try {
    for (;;) {
      const c = work.run(JOB, { git, limits, now: Date.now() });
      db.exec("begin immediate");
      try {
        c.write?.();
        db.exec("commit");
      } catch (e) {
        db.exec("rollback");
        throw e;
      }
      if (c.done) return;
      if (c.wait) await c.wait;
    }
  } finally {
    await work.close();
  }
}

const all = <T>(db: DatabaseSync, sql: string, ...args: (string | number)[]) => db.prepare(sql).all(...args).map((r) => ({ ...r })) as T[];
/** Each path's lives: birth, death and spans (from, to, blob). */
const livesAt = (db: DatabaseSync, path: string) =>
  all<{ born: number; died: number | null; from: number; to: number | null; oid: string }>(
    db,
    `select l.born_pos as born, l.died_pos as died, f.from_pos as "from", f.to_pos as "to", b.oid from file_spans f join paths p on p.id = f.path_id
     join lineages l on l.id = f.lineage join blobs b on b.id = f.blob_id where p.path = ? order by f.from_pos`,
    path,
  );
/** Every blob of a span in [A, B], with its size and availability. */
const blobsIn = (db: DatabaseSync, a: number, b: number) =>
  all<{ oid: string; size: number | null; available: string }>(
    db,
    "select distinct b.oid, b.size, b.available from file_spans f join blobs b on b.id = f.blob_id where f.from_pos <= ? and (f.to_pos is null or f.to_pos > ?) order by b.oid",
    b,
    a,
  );

/** 14 commits: keep.ts and README.md written once at c0, src/a.ts changed by every commit, a symlink, and v1.0.0 at c2. */
function project() {
  const r = new Repo();
  symlinkSync("keep.ts", join(r.root, "link.ts"));
  const c = [r.commit("feat: start", { "keep.ts": "keep\n", "README.md": "readme\n", "src/a.ts": "a0\n" }, T0)];
  for (let i = 1; i < 14; i++) {
    c.push(r.commit(`feat: a${i}`, { "src/a.ts": `a${i}\n`.repeat(i + 1) }, T0 + i * HOUR));
    if (i === 2) r.tag("v1.0.0", T0 + i * HOUR);
  }
  return { r, c };
}
const size = (r: Repo, oid: string) => Number(r.git("cat-file", "-s", oid).trim());

// @req DATA-15
test("Tier 0 for the default range: once the pass holds the horizon it lists the trees at A, B and HEAD, gives each file untouched since before the horizon its life and sizes every blob in A..B, reading no blob content", async () => {
  const { r, c } = project();
  const db = historyDb();
  const limits = { ...LIMITS, horizon: 12 };
  const rec = recorder();
  await fill(db, r.root, { limits, git: rec.git, work: historyWork({ root: r.root, db, git: rec.git, stream: rec.stream, cfg: normalise({}) }) });
  // Since v1.0.0 (c2): 11 commits, at least max(10, 5% of 12).
  const range = currentRange({ root: r.root, db, git: runGit, cfg: normalise({}) }, limits)!;
  assert.deepEqual(range, {
    rule: 1, n: 11, label: "Since v1.0.0: 11 unreleased commits",
    from: { pos: 2, sha: c[2], tag: "v1.0.0" }, to: { pos: 13, sha: c[13], tag: null },
  });
  assert.equal(readiness(db, { from: 2, to: 13 }), "tier0");
  // Files untouched in the horizon: one life each, begun at or before it and still open; a symlink is never one.
  for (const path of ["keep.ts", "README.md"]) assert.deepEqual(livesAt(db, path), [{ born: BEFORE, died: null, from: BEFORE, to: null, oid: r.git("rev-parse", `${c[0]}:${path}`).trim() }], path);
  assert.deepEqual(livesAt(db, "link.ts"), []);
  // Every blob in A..B sized: a2 to a13, keep.ts and README.md.
  const blobs = blobsIn(db, 2, 13);
  assert.equal(blobs.length, 14);
  for (const b of blobs) assert.deepEqual([b.size, b.available], [size(r, b.oid), "unread"], b.oid);
  // The trees at A, B and HEAD, each commit's listed once (B is HEAD here) and streamed; then one batch-check for the ten blobs between them; no content read.
  assert.deepEqual(rec.of("ls-tree").map((x) => [x.args.at(-1), x.streamed]), [[c[2], true], [c[13], true]], "HEAD by its commit, the same as B's: read once");
  assert.deepEqual(rec.of("cat-file").map((x) => [x.args.slice(1), x.input!.trim().split("\n").length]), [[["--batch-check"], 10]]);
  const reads = new Set(rec.calls.map((x) => x.args[0]));
  for (const cmd of ["show", "diff", "blame", "archive", "checkout"]) assert.equal(reads.has(cmd), false, cmd);
  // The tags are filled again when the refs hash changes.
  assert.equal(historyWork({ root: r.root, db, git: runGit, cfg: normalise({}) }).refs(), readRefs(r.root)!.hash);
  // Done: a second run lists nothing and checks nothing.
  const again = recorder();
  await fill(db, r.root, { limits, git: again.git });
  assert.deepEqual([again.of("ls-tree").length, again.of("cat-file").length], [0, 0]);
});

// @req DATA-15 PERF-8
test("Tier 0 reads each tree as git streams it, its entries parsed as they come (one cut anywhere), never as one whole answer: xl's listing is 8.5 MB, and read whole its buffers stayed in the filler's RSS", async () => {
  const { r, c } = project();
  const db = historyDb();
  const limits = { ...LIMITS, horizon: 12 };
  const rec = recorder(runGit, 7);
  await fill(db, r.root, { limits, git: rec.git, work: historyWork({ root: r.root, db, git: rec.git, stream: rec.stream, cfg: normalise({}) }) });
  assert.deepEqual(rec.of("ls-tree").map((x) => [x.args.at(-1), x.streamed]), [[c[2], true], [c[13], true]]);
  const blobs = blobsIn(db, 2, 13);
  assert.equal(blobs.length, 14);
  for (const b of blobs) assert.deepEqual([b.size, b.available], [size(r, b.oid), "unread"], b.oid);
  for (const path of ["keep.ts", "README.md"]) assert.deepEqual(livesAt(db, path).map((l) => [l.born, l.to]), [[BEFORE, null]], path);
  assert.deepEqual(livesAt(db, "link.ts"), []);
  // Streamed over several steps: HEAD moving meanwhile stops the listing for one of the new HEAD's; the work closed
  // while git lists (the fill ending: SIGTERM, the lease lost) stops it and waits for git; nothing is written.
  const held: { rev: string; stopped: boolean }[] = [];
  const hanging: GitStream = (root, args, onData) => {
    if (args[0] !== "ls-tree") return streamOf(runGit)(root, args, onData);
    const h = { rev: args.at(-1)!, stopped: false };
    held.push(h);
    let end!: (e: { ok: boolean; code: number | null }) => void;
    const done = new Promise<{ ok: boolean; code: number | null }>((ok) => (end = ok));
    return { done, stop: () => ((h.stopped = true), end({ ok: false, code: null })), pause: () => {}, resume: () => {} };
  };
  const work = historyWork({ root: r.root, db, git: runGit, stream: hanging, cfg: normalise({}) });
  /** Runs the work's steps until it waits on `n` trees' listings in all. */
  const untilListing = async (n: number) => {
    for (;;) {
      const piece = work.run({ ...JOB, tier: 2 }, { git: runGit, limits, now: Date.now() });
      assert.equal(piece.done, false);
      if (held.length === n && !piece.write) return;
      db.exec("begin immediate");
      piece.write?.();
      db.exec("commit");
      if (piece.wait) await piece.wait;
    }
  };
  const c14 = r.commit("feat: a14", { "src/b.ts": "b\n" }, T0 + 14 * HOUR);
  await untilListing(2);
  assert.deepEqual(held, [{ rev: c[2], stopped: false }, { rev: c14, stopped: false }], "A at v1.0.0, B and HEAD the new commit: its tree listed once");
  const c15 = r.commit("feat: a15", { "src/c.ts": "c\n" }, T0 + 15 * HOUR);
  await untilListing(4);
  assert.deepEqual(held, [{ rev: c[2], stopped: true }, { rev: c14, stopped: true }, { rev: c[2], stopped: false }, { rev: c15, stopped: false }], "HEAD moved: listed again");
  await work.close();
  assert.ok(held.every((h) => h.stopped));
  for (const [sha, path] of [[c14, "src/b.ts"], [c15, "src/c.ts"]]) {
    const b = db.prepare("select size from blobs where oid = ?").get(r.git("rev-parse", `${sha}:${path}`).trim()) as { size: number | null } | undefined;
    assert.equal(b?.size ?? null, null, `nothing written: ${path}`);
  }
});

// @req DATA-15 PERF-8
test("Tier 0 sizes each blob once, however many of A, B and HEAD list it, and prepares the statement once a write, however many blobs (xl: 300,000 entries in three trees)", async () => {
  const { r } = project();
  const db = historyDb();
  const limits = { ...LIMITS, horizon: 12 };
  const sizing = /^insert into blobs \(oid, size, available\) values \(\?, \?, 'unread'\) on conflict/;
  let prepared = 0;
  let runs = 0;
  const counted = new Proxy(db, {
    get: (t, k) => {
      const v = Reflect.get(t, k, t);
      if (k !== "prepare") return typeof v === "function" ? v.bind(t) : v;
      return (sql: string) => {
        const st = t.prepare(sql);
        if (!sizing.test(sql)) return st;
        prepared++;
        return { run: (...a: (string | number)[]) => (runs++, st.run(...a)) };
      };
    },
  });
  await fill(db, r.root, { limits, work: historyWork({ root: r.root, db: counted, git: runGit, cfg: normalise({}) }) });
  // The trees' write: keep.ts, README.md, a2 at A and a13 at B and HEAD; then batch-check's: a3 to a12.
  assert.deepEqual({ prepared, runs }, { prepared: 2, runs: 4 + 10 });
});

// @req DATA-15
test("readiness is per range, worked out from the rows: below tier0 until the pass holds both ends, the untouched files have their lives and every blob in A..B is sized or known missing; horizon progress is reported apart", async () => {
  const { r, c } = project();
  const db = historyDb();
  const limits = { ...LIMITS, horizon: 12 };
  assert.equal(readiness(db, { from: 2, to: 13 }), null, "nothing read");
  assert.deepEqual(horizonProgress(db, limits), { filled: 0, total: 0 });
  // The pass alone, part-way down: the newest commits first.
  const pass = metadataPass({ root: r.root, db, git: runGit, cfg: { mainBranch: null }, piece: 4 });
  for (let wrote = 0; wrote < 1; ) {
    const p = pass.next(limits);
    if (p.write) (p.write(), wrote++);
    else await p.wait;
  }
  await pass.close();
  const held = (db.prepare("select count(*) as n from commits_pos").get() as { n: number }).n;
  assert.ok(held > 0 && held < 12, `${held} held`);
  assert.deepEqual(horizonProgress(db, limits), { filled: held, total: 12 });
  assert.equal(readiness(db, { from: 10, to: 13 }), null, "the pass isn't done");
  await fill(db, r.root, { limits });
  assert.deepEqual(horizonProgress(db, limits), { filled: 12, total: 12 });
  assert.deepEqual(horizonProgress(db, { ...limits, horizon: 20 }), { filled: 12, total: 12 }, "done: what git has is the whole of it");
  assert.equal(readiness(db, { from: 2, to: 13 }), "tier0");
  assert.equal(readiness(db, { from: 5, to: 9 }), "tier0", "a range inside the default one");
  assert.equal(readiness(db, { from: 13, to: 13 }), "tier0");
  assert.equal(readiness(db, { from: 1, to: 13 }), null, "an end History doesn't hold");
  assert.equal(readiness(db, { from: 2, to: 14 }), null);
  // A blob in the range with no size, then known missing.
  const a7 = r.git("rev-parse", `${c[7]}:src/a.ts`).trim();
  db.prepare("update blobs set size = null where oid = ?").run(a7);
  assert.equal(readiness(db, { from: 2, to: 13 }), null);
  assert.equal(readiness(db, { from: 8, to: 13 }), "tier0", "a range it isn't in");
  db.prepare("update blobs set available = 'missing' where oid = ?").run(a7);
  assert.equal(readiness(db, { from: 2, to: 13 }), "tier0");
  // Without the untouched files' lives.
  db.prepare("delete from meta where key = 'meta_untouched'").run();
  assert.equal(readiness(db, { from: 2, to: 13 }), null);
});

// @req DATA-15
test("B₀ is where HEAD left the main branch (its tip when they share nothing); a release tag cut from a side commit is pinned where it was cut from, and a tag on no commit, or cut below the horizon, isn't counted", async () => {
  // No main branch: no default range, nothing to fill.
  const none = new Repo("dev");
  none.commit("feat: x", { "x.ts": "x\n" }, T0);
  const empty = historyDb();
  await fill(empty, none.root);
  assert.equal(currentRange({ root: none.root, db: empty, git: runGit, cfg: normalise({}) }, LIMITS), null);
  assert.equal(empty.prepare("select count(*) as n from blobs").get()!.n, 0);

  const { r, c } = project();
  // v1.1.0 on a side commit cut from c8; a tag naming a tree.
  r.git("checkout", "-q", "-b", "side", c[8]!);
  r.commit("feat: side", { "side.ts": "s\n" }, T0 + 20 * HOUR);
  r.tag("v1.1.0", T0 + 20 * HOUR);
  r.git("tag", "v2.0.0", `${c[13]}^{tree}`);
  // HEAD on a feature branch cut from c11, with a file of its own.
  r.git("checkout", "-q", "-b", "feature", c[11]!);
  r.commit("feat: f", { "feature.ts": "feature\n" }, T0 + 21 * HOUR);
  const db = historyDb();
  const limits = { ...LIMITS, horizon: 20 };
  const d = { root: r.root, db, git: runGit, cfg: normalise({}) };
  await fill(db, r.root, { limits });
  // B₀ = c11, 3 commits after v1.1.0: the last release, from the previous minor's.
  assert.deepEqual(currentRange(d, limits), {
    rule: 2, n: 6, label: "What v1.1 shipped (v1.0.0 → v1.1.0, 6 commits)",
    from: { pos: 2, sha: c[2], tag: "v1.0.0" }, to: { pos: 8, sha: c[8], tag: "v1.1.0" },
  });
  assert.equal(readiness(db, { from: 2, to: 8 }), "tier0");
  assert.equal(currentRange({ ...d, cfg: normalise({ deploy: "tag:release-*" }) }, limits)!.rule, 3, "a deploy rule in wit.json names the releases");
  // HEAD's own file is sized from its tree, but it is no lineage of main's.
  const feature = r.git("rev-parse", "HEAD:feature.ts").trim();
  assert.deepEqual({ ...db.prepare("select size, available from blobs where oid = ?").get(feature) }, { size: 8, available: "unread" });
  assert.deepEqual([livesAt(db, "feature.ts"), livesAt(db, "side.ts")], [[], []]);
  // One release left: the last 50 commits up to B₀.
  r.git("tag", "-d", "v1.1.0");
  assert.deepEqual(currentRange(d, limits), { rule: 3, n: 11, label: "Last 11 commits", from: { pos: 0, sha: c[0], tag: null }, to: { pos: 11, sha: c[11], tag: null } });
  // HEAD sharing nothing with main: B₀ is main's tip.
  r.git("checkout", "-q", "--orphan", "lone");
  r.git("rm", "-rq", "--cached", ".");
  r.commit("feat: lone", { "lone.ts": "l\n" }, T0 + 22 * HOUR);
  assert.deepEqual(currentRange(d, limits)!.to, { pos: 13, sha: c[13], tag: null });
  // HEAD cut from below the horizon: B₀ isn't History's, so there is no default range.
  r.git("checkout", "-q", "-f", "-b", "old", c[1]!);
  r.commit("feat: old", { "o.ts": "o\n" }, T0 + 23 * HOUR);
  const short = historyDb();
  await fill(short, r.root, { limits: { ...LIMITS, horizon: 12 } });
  assert.equal(currentRange({ ...d, db: short }, { ...LIMITS, horizon: 12 }), null);
  assert.equal(short.prepare("select count(*) as n from blobs where size is not null").get()!.n, 0, "nothing listed");
});

// @req DATA-15 PRIV-5
test("in a partial clone a blob git doesn't have is known missing and never fetched: its tree lists it with no size and batch-check says so, and the range still reads tier0", async () => {
  const { r } = project();
  r.git("config", "uploadpack.allowFilter", "true");
  const dir = tmp("wit-tier0-clone-");
  execFileSync("git", ["clone", "-q", "--filter=blob:none", "--no-checkout", `file://${r.root}`, dir], { stdio: "ignore" });
  const packs = () => readdirSync(join(dir, ".git", "objects", "pack")).sort();
  const before = packs();
  const db = historyDb();
  const limits = { ...LIMITS, horizon: 12 };
  await fill(db, dir, { limits });
  assert.equal(readiness(db, { from: 2, to: 13 }), "tier0");
  const blobs = blobsIn(db, 2, 13);
  assert.equal(blobs.length, 14);
  assert.ok(blobs.every((b) => b.size === null && b.available === "missing"), JSON.stringify(blobs));
  assert.deepEqual(packs(), before, "nothing fetched");
});

// @req DATA-15 DATA-3
test("a git read that fails stops Tier 0's step with nothing written, to be tried again: a tree, batch-check or an answer it leaves out, where HEAD left main, and a first-parent walk", async () => {
  const { r, c } = project();
  const limits = { ...LIMITS, horizon: 12 };
  const failing = (when: (args: string[]) => boolean, out?: (stdout: string) => string): GitRun => (root, args, opts) => {
    if (when(args)) return out ? { ...runGit(root, args, opts), stdout: out(runGit(root, args, opts).stdout) } : { ok: false, code: 128, stdout: "" };
    return runGit(root, args, opts);
  };
  const sized = (db: DatabaseSync) => db.prepare("select count(*) as n from blobs where size is not null").get()!.n;
  const marked = (db: DatabaseSync) => db.prepare("select count(*) as n from meta where key = 'meta_untouched'").get()!.n;
  let db = historyDb();
  await assert.rejects(fill(db, r.root, { limits, git: failing((a) => a[0] === "ls-tree" && a.at(-1) === c[13]) }), GitReadFailed);
  assert.deepEqual([marked(db), sized(db)], [0, 0], "a tree that can't be listed");
  db = historyDb();
  await assert.rejects(fill(db, r.root, { limits, git: failing((a) => a[0] === "cat-file") }), GitReadFailed);
  assert.deepEqual([marked(db), sized(db)], [1, 4], "the trees listed, then batch-check failing: a2, a13, keep.ts and README.md only");
  db = historyDb();
  await assert.rejects(fill(db, r.root, { limits, git: failing((a) => a[0] === "cat-file", (out) => out.split("\n").slice(1).join("\n")) }), /no answer/);
  assert.equal(sized(db), 4, "an answer left out");
  db = historyDb();
  await assert.rejects(fill(db, r.root, { limits, git: failing((a) => a[0] === "merge-base" && a[1] === "HEAD") }), GitReadFailed);
  assert.equal(marked(db), 0, "where HEAD left main");
  db = historyDb();
  const noTags = failing((a) => a[0] === "for-each-ref");
  await assert.rejects(fill(db, r.root, { limits, git: noTags }), /can't list the tags/);
  assert.equal(marked(db), 0, "the tags");
  assert.equal(historyWork({ root: r.root, db, git: noTags, cfg: normalise({}) }).refs(), null, "and no refs hash: tags wait");
  // B₀ on a side commit main merged: pinned down its first parents to where it was cut from, unless git can't walk them.
  const m = new Repo();
  m.commit("feat: start", { "a.ts": "a\n" }, T0);
  m.git("checkout", "-q", "-b", "side");
  const s1 = m.commit("feat: side", { "s.ts": "s\n" }, T0 + HOUR);
  m.git("checkout", "-q", "main");
  m.merge("side", "Merge side", T0 + 2 * HOUR);
  m.git("checkout", "-q", "-b", "feature", s1);
  m.commit("feat: f", { "f.ts": "f\n" }, T0 + 3 * HOUR);
  db = historyDb();
  await fill(db, m.root);
  assert.deepEqual(currentRange({ root: m.root, db, git: runGit, cfg: normalise({}) }, LIMITS)!.to.pos, 0, "B₀ is the merged side commit, cut from c0");
  db = historyDb();
  await assert.rejects(fill(db, m.root, { git: failing((a) => a[0] === "rev-list" && a.at(-1) === s1) }), GitReadFailed);
  assert.equal(marked(db), 0);
});

// @req DATA-15 DATA-14
test("Tier 0 follows History: a new commit to an untouched file closes its life where the catch-up joins it, the range that moved is read again, and a history read again from the start lists its untouched files again", async () => {
  const { r, c } = project();
  const db = historyDb();
  const limits = { ...LIMITS, horizon: 12 };
  await fill(db, r.root, { limits });
  const old = r.git("rev-parse", `${c[0]}:keep.ts`).trim();
  const c14 = r.commit("fix: keep", { "keep.ts": "kept\n" }, T0 + 14 * HOUR);
  await fill(db, r.root, { limits });
  const kept = r.git("rev-parse", `${c14}:keep.ts`).trim();
  assert.deepEqual(livesAt(db, "keep.ts"), [{ born: BEFORE, died: null, from: BEFORE, to: 14, oid: old }, { born: BEFORE, died: null, from: 14, to: null, oid: kept }], "one life, its span closed at 14");
  const range = currentRange({ root: r.root, db, git: runGit, cfg: normalise({}) }, limits)!;
  assert.deepEqual([range.rule, range.from.pos, range.to.pos], [1, 2, 14]);
  assert.equal(readiness(db, { from: 2, to: 14 }), "tier0");
  assert.equal(db.prepare("select size from blobs where oid = ?").get(kept)!.size, 5);
  // History rewritten below the base: read from the start, its untouched files listed again.
  r.git("checkout", "-q", "--orphan", "new");
  r.git("rm", "-rqf", ".");
  const n = [r.commit("feat: again", { "old.ts": "old\n", "b.ts": "b0\n" }, T0 + 30 * HOUR)];
  for (let i = 1; i < 14; i++) n.push(r.commit(`feat: b${i}`, { "b.ts": `b${i}\n` }, T0 + (30 + i) * HOUR));
  r.git("branch", "-f", "main", "new");
  r.git("checkout", "-q", "main");
  await fill(db, r.root, { limits });
  assert.deepEqual(livesAt(db, "old.ts"), [{ born: BEFORE, died: null, from: BEFORE, to: null, oid: r.git("rev-parse", `${n[0]}:old.ts`).trim() }]);
  assert.deepEqual(livesAt(db, "keep.ts"), []);
  const again = currentRange({ root: r.root, db, git: runGit, cfg: normalise({}) }, limits)!;
  assert.deepEqual([again.rule, again.from.pos, again.to.pos, again.label], [3, 2, 13, "Last 11 commits"], "no release in it: the last 50 commits, from the first History holds");
  assert.equal(readiness(db, { from: 2, to: 13 }), "tier0");
});

// @req DATA-15 ARCH-25
test("integration: a store with no history.db reaches tier0 for its default range with no page open, filled in-process (WIT_HISTORY_FILL=complete), for each default-range seed", async () => {
  const mode = process.env.WIT_HISTORY_FILL;
  process.env.WIT_HISTORY_FILL = "complete";
  try {
    for (const s of [rangeRule1, rangeRule2, rangeRule3, releases]) {
      const { dir, shas } = buildCached(s);
      // The main store, read by ingest; no history.db yet.
      const store = openStore(dbPath(dir));
      assert.ok(ingestGit(store, dir, loadConfig(dir)) > 0, s.name);
      store.close();
      const path = historyPath(dir)!;
      assert.equal(existsSync(path), false, s.name);
      assert.equal(await startFill(dir), "complete", s.name);
      const db = new DatabaseSync(path, { readOnly: true });
      try {
        const range = currentRange({ root: dir, db, git: runGit, cfg: loadConfig(dir) }, LIMITS)!;
        const want = s.expect.defaultRange!;
        assert.deepEqual([range.rule, range.from.sha, range.to.sha], [want.rule, shas[want.from], shas[want.to]], s.name);
        assert.equal(readiness(db, { from: range.from.pos, to: range.to.pos }), "tier0", s.name);
        assert.deepEqual(horizonProgress(db, LIMITS), { filled: mainLine(s).steps.length, total: mainLine(s).steps.length }, s.name);
        // No page open: nothing was asked for, no intent recorded, and no blob's content read.
        assert.deepEqual([db.prepare("select count(*) as n from history_requests").get()!.n, db.prepare("select count(*) as n from meta where key = 'intent'").get()!.n], [0, 0], s.name);
        assert.equal(db.prepare("select count(*) as n from scans").get()!.n, 0, s.name);
        for (const b of blobsIn(db, range.from.pos, range.to.pos)) assert.equal(b.size, Number(execFileSync("git", ["cat-file", "-s", b.oid], { cwd: dir, encoding: "utf8" }).trim()), `${s.name} ${b.oid}`);
      } finally {
        db.close();
      }
    }
  } finally {
    process.env.WIT_HISTORY_FILL = mode;
  }
});

// @req DATA-15 DATA-14
test("one filler's Tier 0 reads blob ids from the rows each time: a blob the horizon's GC collected is interned again when a history read from the start lists it as untouched", async () => {
  const { r, c } = project();
  const db = historyDb();
  const limits = { ...LIMITS, horizon: 12 };
  const work = historyWork({ root: r.root, db, git: runGit, cfg: normalise({}) });
  await fill(db, r.root, { limits, work });
  const keep = r.git("rev-parse", `${c[0]}:keep.ts`).trim();
  // keep.ts changed at 14, then enough commits that GC collects below 14: its first blob goes with its span.
  r.commit("fix: keep", { "keep.ts": "kept\n" }, T0 + 14 * HOUR);
  for (let i = 15; i < 26; i++) r.commit(`feat: a${i}`, { "src/a.ts": `a${i}\n` }, T0 + i * HOUR);
  await fill(db, r.root, { limits, work });
  assert.equal(db.prepare("select count(*) as n from blobs where oid = ?").get(keep)!.n, 0, "collected");
  // History rewritten below the base, keep.ts as it was at c0 and untouched in the horizon.
  r.git("checkout", "-q", "--orphan", "new");
  r.git("rm", "-rqf", ".");
  r.commit("feat: again", { "keep.ts": "keep\n", "b.ts": "b0\n" }, T0 + 30 * HOUR);
  for (let i = 1; i < 14; i++) r.commit(`feat: b${i}`, { "b.ts": `b${i}\n` }, T0 + (30 + i) * HOUR);
  r.git("branch", "-f", "main", "new");
  r.git("checkout", "-q", "main");
  await fill(db, r.root, { limits, work });
  assert.deepEqual(livesAt(db, "keep.ts"), [{ born: BEFORE, died: null, from: BEFORE, to: null, oid: keep }]);
  assert.deepEqual({ ...db.prepare("select size, available from blobs where oid = ?").get(keep) }, { size: 5, available: "unread" });
});

// @req DATA-15
test("batch-check sizes every blob in A..B however many batches it takes: ten blobs in batches of three are four checks, and the range reads tier0 only after the last", async () => {
  const { r } = project();
  const db = historyDb();
  const limits = { ...LIMITS, horizon: 12 };
  const rec = recorder();
  await fill(db, r.root, { limits, git: rec.git, work: historyWork({ root: r.root, db, git: rec.git, cfg: normalise({}), batch: 3 }) });
  assert.deepEqual(rec.of("cat-file").map((x) => x.input!.trim().split("\n").length), [3, 3, 3, 1]);
  assert.equal(readiness(db, { from: 2, to: 13 }), "tier0");
  for (const b of blobsIn(db, 2, 13)) assert.equal(b.size, size(r, b.oid), b.oid);
  // A batch that is exactly full is not the last: nine blobs in threes are three checks, then done.
  const nine = historyDb();
  const again = recorder();
  await fill(nine, r.root, { limits: { ...limits, horizon: 11 }, git: again.git, work: historyWork({ root: r.root, db: nine, git: again.git, cfg: normalise({}), batch: 3 }) });
  assert.deepEqual(again.of("cat-file").map((x) => x.input!.trim().split("\n").length), [3, 3, 3]);
  assert.equal(readiness(nine, { from: 3, to: 13 }), "tier0");
});

// @req DATA-15 DATA-3
test("a release tag whose first parents git fails to walk is a failed read, not a tag left out: only a tag on no commit, which git walks to nothing, is passed over", async () => {
  const { r, c } = project();
  r.git("checkout", "-q", "-b", "side", c[8]!);
  const side = r.commit("feat: side", { "side.ts": "s\n" }, T0 + 20 * HOUR);
  r.tag("v1.1.0", T0 + 20 * HOUR);
  r.git("tag", "v2.0.0", `${c[13]}^{tree}`);
  r.git("tag", "v2.0.1", r.git("rev-parse", `${c[13]}:keep.ts`).trim());
  r.git("checkout", "-q", "main");
  const limits = { ...LIMITS, horizon: 20 };
  const failing = (when: (args: string[]) => boolean): GitRun => (root, args, opts) => (when(args) ? { ok: false, code: 128, stdout: "" } : runGit(root, args, opts));
  const walk = (a: string[]) => a[0] === "rev-list" && a.at(-1) === side;
  let db = historyDb();
  await assert.rejects(fill(db, r.root, { limits, git: failing(walk) }), GitReadFailed);
  assert.equal(db.prepare("select count(*) as n from meta where key = 'meta_untouched'").get()!.n, 0, "nothing written");
  // Read as it should be, v1.1.0 is pinned where it was cut from and the tags on a tree and a blob are passed over.
  db = historyDb();
  await fill(db, r.root, { limits });
  const range = currentRange({ root: r.root, db, git: runGit, cfg: normalise({}) }, limits)!;
  assert.deepEqual([range.from, range.to], [{ pos: 2, sha: c[2], tag: "v1.0.0" }, { pos: 8, sha: c[8], tag: "v1.1.0" }]);
});

// @req DATA-15
test("HEAD's tree is listed again whenever HEAD moves, in the same filler or a new one, so a feature branch's new files are sized though B₀ and the range stay put", async () => {
  const { r, c } = project();
  r.git("checkout", "-q", "-b", "feature");
  const f1 = r.commit("feat: f1", { "f1.ts": "f1\n" }, T0 + 20 * HOUR);
  const db = historyDb();
  const limits = { ...LIMITS, horizon: 12 };
  const rec = recorder();
  const work = historyWork({ root: r.root, db, git: rec.git, stream: rec.stream, cfg: normalise({}) });
  await fill(db, r.root, { limits, git: rec.git, work });
  assert.deepEqual(rec.of("ls-tree").map((x) => x.args.at(-1)), [c[2], c[13], f1]);
  const sizeOf = (path: string) => (db.prepare("select size from blobs where oid = ?").get(r.git("rev-parse", `HEAD:${path}`).trim()) as { size: number } | undefined)?.size;
  assert.equal(sizeOf("f1.ts"), 3);
  // HEAD moves on the feature branch: the same filler lists A, B and the new HEAD again.
  const f2 = r.commit("feat: f2", { "f2.ts": "f2 f2\n" }, T0 + 21 * HOUR);
  await fill(db, r.root, { limits, git: rec.git, work });
  assert.deepEqual(rec.of("ls-tree").map((x) => x.args.at(-1)).slice(3), [c[2], c[13], f2]);
  assert.equal(sizeOf("f2.ts"), 6);
  // And again, read by a new filler.
  r.commit("feat: f3", { "f3.ts": "f3 f3 f3\n" }, T0 + 22 * HOUR);
  await fill(db, r.root, { limits });
  assert.equal(sizeOf("f3.ts"), 9);
  const range = currentRange({ root: r.root, db, git: runGit, cfg: normalise({}) }, limits)!;
  assert.deepEqual([range.from.pos, range.to.pos], [2, 13], "B₀ and the range never moved");
  // HEAD where it was: nothing listed.
  const still = recorder();
  await fill(db, r.root, { limits, git: still.git });
  assert.equal(still.of("ls-tree").length, 0);
});

// @req DATA-15 DATA-14
test("trees Tier 0 listed are listed again after the horizon's GC, which collects the blobs only HEAD's tree held, and after a read from the start, whose positions are new though A, B and HEAD are the same commits", async () => {
  // GC: HEAD on a feature branch, main moving on far enough to collect below 3, B₀ and the range unmoved.
  const r = new Repo();
  const c: string[] = [];
  for (let i = 0; i < 20; i++) {
    c.push(r.commit(`feat: a${i}`, { "src/a.ts": `a${i}\n`, ...(i === 0 ? { "keep.ts": "keep\n" } : {}) }, T0 + i * HOUR));
    if (i === 6) r.tag("v1.0.0", T0 + i * HOUR);
  }
  r.git("checkout", "-q", "-b", "feature");
  r.commit("feat: f", { "f.ts": "f\n" }, T0 + 30 * HOUR);
  const feature = r.git("rev-parse", "HEAD:f.ts").trim();
  const db = historyDb();
  const limits = { ...LIMITS, horizon: 20 };
  await fill(db, r.root, { limits });
  const sized = () => (db.prepare("select size from blobs where oid = ?").get(feature) as { size: number } | undefined)?.size;
  assert.equal(sized(), 2);
  r.git("checkout", "-q", "main");
  for (let i = 20; i < 23; i++) r.commit(`feat: a${i}`, { "src/a.ts": `a${i}\n` }, T0 + i * HOUR);
  r.git("checkout", "-q", "feature");
  await fill(db, r.root, { limits });
  assert.equal(db.prepare("select min(pos) as p from commits_pos").get()!.p, 3, "collected below 3");
  const range = currentRange({ root: r.root, db, git: runGit, cfg: normalise({}) }, limits)!;
  assert.deepEqual([range.from.sha, range.to.sha], [c[6], c[19]]);
  assert.equal(sized(), 2, "HEAD's own file sized again");

  // A read from the start: a shallow clone deepened, the same A, B and HEAD at new positions.
  const { r: origin, c: oc } = project();
  const clone = new Repo();
  rmSync(join(clone.root, ".git"), { recursive: true });
  clone.git("clone", "-q", "--depth", "13", `file://${origin.root}`, ".");
  const shallow = historyDb();
  await fill(shallow, clone.root, { limits });
  const before = currentRange({ root: clone.root, db: shallow, git: runGit, cfg: normalise({}) }, limits)!;
  assert.deepEqual([before.from.sha, before.from.pos, before.to.sha, before.to.pos], [oc[2], 1, oc[13], 12]);
  clone.git("fetch", "-q", "--unshallow");
  await fill(shallow, clone.root, { limits });
  const after = currentRange({ root: clone.root, db: shallow, git: runGit, cfg: normalise({}) }, limits)!;
  assert.deepEqual([after.from.sha, after.from.pos, after.to.sha, after.to.pos], [oc[2], 2, oc[13], 13]);
  assert.equal(readiness(shallow, { from: 2, to: 13 }), "tier0");
});

// @req DATA-15 DATA-14
test("a tree listing under way when a read from the start moves B's position (A, B and HEAD the same commits) is stopped for a new one, and the untouched files are judged at B's new position", async () => {
  // c14 adds new.ts: at B's old position (one below its commit's new one) no span covers it, so judged there it would get a second, untouched life.
  const { r: origin, c: oc } = project();
  const c14 = origin.commit("feat: new", { "new.ts": "new\n" }, T0 + 14 * HOUR);
  const clone = new Repo();
  rmSync(join(clone.root, ".git"), { recursive: true });
  clone.git("clone", "-q", "--depth", "14", `file://${origin.root}`, ".");
  const db = historyDb();
  const limits = { ...LIMITS, horizon: 20 };
  /** Each ls-tree held until released, then answered whole; stopped, it answers nothing. */
  const held: { rev: string; stopped: boolean; release: () => void }[] = [];
  const holding: GitStream = (root, args, onData) => {
    if (args[0] !== "ls-tree") return streamOf(runGit)(root, args, onData);
    let end!: (e: { ok: boolean; code: number | null }) => void;
    const done = new Promise<{ ok: boolean; code: number | null }>((ok) => (end = ok));
    const h = {
      rev: args.at(-1)!,
      stopped: false,
      release: () => {
        const a = runGit(root, args);
        onData(a.stdout);
        end({ ok: a.ok, code: a.code });
      },
    };
    held.push(h);
    return { done, stop: () => ((h.stopped = true), end({ ok: false, code: null })), pause: () => {}, resume: () => {} };
  };
  let tier0Steps = 0;
  const git: GitRun = (root, args, opts) => {
    if (args[0] === "rev-parse" && args[1] === "--verify" && args[2] === "HEAD") tier0Steps++;
    return runGit(root, args, opts);
  };
  const work = historyWork({ root: clone.root, db, git, stream: holding, cfg: normalise({}) });
  /** Runs the work's steps until Tier 0 answers one (it asks for HEAD) with no write: it waits on the listing. */
  const untilTier0Waits = async () => {
    for (;;) {
      const before = tier0Steps;
      const piece = work.run(JOB, { git, limits, now: Date.now() });
      assert.equal(piece.done, false);
      if (tier0Steps > before && !piece.write) return;
      db.exec("begin immediate");
      piece.write?.();
      db.exec("commit");
      if (piece.wait) await piece.wait;
    }
  };
  await untilTier0Waits();
  const shallow = currentRange({ root: clone.root, db, git: runGit, cfg: normalise({}) }, limits)!;
  assert.deepEqual([shallow.from.sha, shallow.from.pos, shallow.to.sha, shallow.to.pos], [oc[2], 1, c14, 13]);
  assert.deepEqual(held.map((h) => [h.rev, h.stopped]), [[oc[2], false], [c14, false]]);
  clone.git("fetch", "-q", "--unshallow");
  await untilTier0Waits();
  const deep = currentRange({ root: clone.root, db, git: runGit, cfg: normalise({}) }, limits)!;
  assert.deepEqual([deep.from.sha, deep.from.pos, deep.to.sha, deep.to.pos], [oc[2], 2, c14, 14], "the same commits, a position on");
  for (const h of held) if (!h.stopped) h.release();
  await fill(db, clone.root, { limits, git, work });
  const newTs = origin.git("rev-parse", `${c14}:new.ts`).trim();
  assert.deepEqual(livesAt(db, "new.ts"), [{ born: 14, died: null, from: 14, to: null, oid: newTs }], "one life, from its commit: judged at B's new position");
  assert.deepEqual(held.map((h) => [h.rev, h.stopped]), [[oc[2], true], [c14, true], [oc[2], false], [c14, false]], "the listing at the old positions stopped, the same trees listed again");
  assert.equal(readiness(db, { from: 2, to: 14 }), "tier0");
});

// @req DATA-15
test("horizon progress never counts past the horizon: a catch-up holding one commit more than it is still the whole horizon, and part-way down a history shorter than the horizon the total is what the history has", async () => {
  const { r } = project();
  const db = historyDb();
  const limits = { ...LIMITS, horizon: 12 };
  await fill(db, r.root, { limits });
  r.commit("feat: one more", { "src/a.ts": "more\n" }, T0 + 14 * HOUR);
  await fill(db, r.root, { limits });
  assert.equal(db.prepare("select count(*) as n from commits_pos").get()!.n, 13, "within the GC slack, nothing collected");
  assert.deepEqual(horizonProgress(db, limits), { filled: 12, total: 12 });
  // 15 commits, a horizon of 20, the pass part-way down.
  const part = historyDb();
  const pass = metadataPass({ root: r.root, db: part, git: runGit, cfg: { mainBranch: null }, piece: 4 });
  for (let wrote = 0; wrote < 1; ) {
    const p = pass.next({ ...LIMITS, horizon: 20 });
    if (p.write) (p.write(), wrote++);
    else await p.wait;
  }
  await pass.close();
  const held = (part.prepare("select count(*) as n from commits_pos").get() as { n: number }).n;
  assert.ok(held < 15, `${held} held`);
  assert.deepEqual(horizonProgress(part, { horizon: 20 }), { filled: held, total: 15 });
});
