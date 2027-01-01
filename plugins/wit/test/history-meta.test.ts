// The metadata pass (DATA-14): one streaming git log over the horizon gives History its positions,
// subjects, products, parents, renames, lineage and side commits, and every rewrite follows one
// fork-point procedure.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { chmodSync, existsSync, mkdirSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { test } from "node:test";
import { forkPoint, ingestGit } from "../src/collect/git.ts";
import { type GitRun, type GitStream, runGit, streamGit } from "../src/collect/gitrun.ts";
import { type BinDeps, historyFill } from "../src/collect/filler.ts";
import { GitReadFailed, metadataPass } from "../src/collect/history-meta.ts";
import { historyWork } from "../src/collect/history-tier0.ts";
import { BEFORE } from "../src/collect/history-lives.ts";
import { parseRecords } from "../src/collect/history-log.ts";
import { openLock } from "../src/collect/lease.ts";
import { redact } from "../src/collect/parse.ts";
import { HISTORY_VERSION, openHistory } from "../src/core/history.ts";
import { normalise } from "../src/core/config.ts";
import { LIMITS, type Limits } from "../src/core/limits.ts";
import { LINES_KEY, openStore, openStoreReadOnly, VERSION } from "../src/core/store.ts";
import { spoilPage } from "./helpers/damage.ts";
import { HOUR, Repo, tmp } from "./sdlc-helpers.ts";

const T0 = Date.UTC(2026, 2, 2);

/** What forkPoint is told is stored: the chain's commits, oldest first, at positions from `base`. */
const stored = (shas: string[], base = 0) => {
  const pos = new Map(shas.map((s, i) => [s, base + i]));
  return { top: shas.length ? { sha: shas.at(-1)!, pos: base + shas.length - 1 } : null, posOf: (sha: string) => pos.get(sha) };
};

// @req DATA-14
test("forkPoint finds F, the newest stored commit still on the ref's first-parent chain, and how many chain commits sit above it", () => {
  const r = new Repo();
  const c = [0, 1, 2].map((i) => r.commit(`c${i}`, { [`f${i}.txt`]: `${i}\n` }, T0 + i * HOUR));
  assert.deepEqual(forkPoint(r.root, "main", stored([])), { tip: c[2], F: null, above: 0 }, "nothing stored: read from the start");
  assert.deepEqual(forkPoint(r.root, "main", stored(c)), { tip: c[2], F: 2, above: 0 }, "nothing new");
  const d = [3, 4].map((i) => r.commit(`c${i}`, { [`f${i}.txt`]: `${i}\n` }, T0 + i * HOUR));
  assert.deepEqual(forkPoint(r.root, "main", stored(c)), { tip: d[1], F: 2, above: 2 }, "new commits on top");
  // A merge of a side branch keeps the old tip as its first parent.
  r.git("checkout", "-q", "-b", "side", c[1]!);
  r.commit("side", { "s.txt": "s\n" }, T0 + 5 * HOUR);
  r.git("checkout", "-q", "main");
  const m = r.merge("side", "Merge side", T0 + 6 * HOUR);
  assert.deepEqual(forkPoint(r.root, "main", stored([...c, ...d])), { tip: m, F: 4, above: 1 });
  // An amend: the old tip left the chain; its parent is F.
  r.git("commit", "-q", "--amend", "-m", "amended");
  const amended = r.git("rev-parse", "HEAD").trim();
  assert.deepEqual(forkPoint(r.root, "main", stored([...c, ...d, m])), { tip: amended, F: 4, above: 1 });
  // Main moved back: the new tip is itself stored.
  r.git("reset", "-q", "--hard", d[0]!);
  assert.deepEqual(forkPoint(r.root, "main", stored([...c, ...d, m])), { tip: d[0], F: 3, above: 0 });
});

// @req DATA-14
test("forkPoint follows the first parent, so a foxtrot merge (the old tip brought in as a second parent) forks at the shared base, and a tip built on a side commit walks down to a stored one", () => {
  const r = new Repo();
  const c = [0, 1, 2, 3].map((i) => r.commit(`c${i}`, { [`f${i}.txt`]: `${i}\n` }, T0 + i * HOUR));
  // Someone else's line from c1, then a merge of main into it, pushed as main.
  r.git("checkout", "-q", "-b", "theirs", c[1]!);
  r.commit("x1", { "x1.txt": "x\n" }, T0 + 5 * HOUR);
  r.commit("x2", { "x2.txt": "x\n" }, T0 + 6 * HOUR);
  const fox = r.merge("main", "Merge main into theirs", T0 + 7 * HOUR);
  assert.deepEqual(forkPoint(r.root, "theirs", stored(c)), { tip: fox, F: 1, above: 3 }, "c2 and c3 are ancestors, but no longer on the first-parent line");
  // A tip built on a side commit that a stored merge brought in: the side commit isn't stored, its first parent is.
  const s = new Repo();
  const a = s.commit("a", { "a.txt": "a\n" }, T0);
  s.git("checkout", "-q", "-b", "side");
  const side = s.commit("side", { "s.txt": "s\n" }, T0 + HOUR);
  s.git("checkout", "-q", "main");
  const b = s.commit("b", { "b.txt": "b\n" }, T0 + 2 * HOUR);
  const m = s.merge("side", "Merge side", T0 + 3 * HOUR);
  s.git("checkout", "-q", "-b", "rebuilt", side);
  const t = s.commit("on the side", { "t.txt": "t\n" }, T0 + 4 * HOUR);
  assert.deepEqual(forkPoint(s.root, "rebuilt", stored([a, b, m])), { tip: t, F: 0, above: 2 });
  s.git("branch", "-f", "back-to-side", side);
  assert.deepEqual(forkPoint(s.root, "back-to-side", stored([a, b, m])), { tip: side, F: 0, above: 1 }, "an ancestor of the stored tip, but not on its first-parent line");
});

// @req DATA-14
test("forkPoint answers F null for a history rewritten below what is stored, and null (no answer) whenever git fails: a failed command is never 'not on the chain'", () => {
  const r = new Repo();
  const c = [0, 1].map((i) => r.commit(`c${i}`, { [`f${i}.txt`]: `${i}\n` }, T0 + i * HOUR));
  r.git("checkout", "-q", "--orphan", "fresh");
  const f = r.commit("fresh start", { "z.txt": "z\n" }, T0 + 3 * HOUR);
  assert.deepEqual(forkPoint(r.root, "fresh", stored(c)), { tip: f, F: null, above: 0 }, "a force-push of unrelated history");
  r.commit("fresh 2", { "z.txt": "zz\n" }, T0 + 4 * HOUR);
  // A stored set whose newest commit is unrelated and whose others aren't on the chain either.
  assert.deepEqual(forkPoint(r.root, "main", { top: { sha: f, pos: 5 }, posOf: () => undefined }), { tip: c[1], F: null, above: 0 }, "nothing stored is on it, down to the root");
  const notStored = { top: { sha: c[0]!, pos: 0 }, posOf: () => undefined };
  assert.deepEqual(forkPoint(r.root, "main", notStored, runGit, 1), { tip: c[1], F: null, above: 0 }, "nor within the window walked");
  const failing = (fail: (args: string[]) => boolean): GitRun => (root, args) => (fail(args) ? { ok: false, code: 128, stdout: "" } : runGit(root, args));
  assert.equal(forkPoint(r.root, "main", stored(c), failing((a) => a[0] === "rev-parse")), null);
  assert.equal(forkPoint(r.root, "no-such-ref", stored(c)), null, "an unknown ref is no answer either");
  r.git("checkout", "-q", "main");
  r.commit("c2", { "f2.txt": "2\n" }, T0 + 5 * HOUR);
  assert.equal(forkPoint(r.root, "main", stored(c), failing((a) => a[0] === "rev-list")), null);
  let lists = 0;
  assert.equal(forkPoint(r.root, "main", notStored, failing((a) => a[0] === "rev-list" && ++lists === 2)), null, "the walk's read failing too");
});

// ---------- The pass: positions, subjects, products, files, lineage, renames, side commits ----------

let roots = 0;
/** A fresh in-memory history.db, as the filler opens it. */
const historyDb = () => openHistory(`/work/meta-${roots++}`, { path: null, filler: true }).db;
type Pass = ReturnType<typeof metadataPass>;
type FillOpts = { limits?: Limits; git?: GitRun; stream?: GitStream; piece?: number; pieces?: number; store?: DatabaseSync; pass?: Pass };
/** Runs the pass on `db` as the filler would (a new one unless `pass` is given), each piece in a transaction, until it is done (or `pieces` pieces have written); says how many wrote. */
async function fill(db: DatabaseSync, root: string, { limits = LIMITS, git = runGit, stream, piece, pieces = Infinity, store, pass: given }: FillOpts = {}) {
  const pass = given ?? metadataPass({ root, db, git, cfg: { mainBranch: null }, ...(stream ? { stream } : {}), ...(piece ? { piece } : {}), ...(store ? { store } : {}) });
  try {
    for (let n = 0; n < pieces; ) {
      const p = pass.next(limits);
      if (p.write) n++;
      db.exec("begin immediate");
      try {
        p.write?.();
        db.exec("commit");
      } catch (e) {
        db.exec("rollback");
        throw e;
      }
      if (p.done) return n;
      if (p.wait) await p.wait;
    }
    return pieces;
  } finally {
    await pass.close();
  }
}
const all = <T>(db: DatabaseSync, sql: string) => db.prepare(sql).all().map((r) => ({ ...r })) as T[];
const positions = (db: DatabaseSync) => all<Record<string, unknown>>(db, "select pos, sha, at, parent_sha, products, via_merge, subject, added, deleted, files from commits_pos order by pos");
/** Each lineage by its path, birth, death and spans (from, to, blob): ids are opaque, so they are left out. */
function lives(db: DatabaseSync) {
  const rows = all<{ id: number; born: number; died: number | null; path: string | null; from: number | null; to: number | null; oid: string | null }>(
    db,
    `select l.id, l.born_pos as born, l.died_pos as died, p.path, f.from_pos as "from", f.to_pos as "to", b.oid
     from lineages l left join file_spans f on f.lineage = l.id left join paths p on p.id = f.path_id left join blobs b on b.id = f.blob_id order by l.id, f.from_pos`,
  );
  const by = new Map<number, { path: string | null; born: number; died: number | null; spans: [number, number | null, string][] }>();
  for (const r of rows) {
    const l = by.get(r.id) ?? by.set(r.id, { path: r.path, born: r.born, died: r.died, spans: [] }).get(r.id)!;
    if (r.oid) l.spans.push([r.from!, r.to, r.oid]);
  }
  return [...by.values()].sort((a, b) => String(a.path).localeCompare(String(b.path)) || a.born - b.born);
}
const pathOf = (db: DatabaseSync, lineage: number) => (db.prepare("select p.path from file_spans f join paths p on p.id = f.path_id where f.lineage = ?").get(lineage) as { path: string } | undefined)?.path ?? null;
const renames = (db: DatabaseSync) => all<{ pos: number; from_lineage: number; to_lineage: number; score: number }>(db, "select * from renames order by pos").map((r) => ({ pos: r.pos, from: pathOf(db, r.from_lineage), to: pathOf(db, r.to_lineage), score: r.score }));
const sides = (db: DatabaseSync) => all<Record<string, unknown>>(db, "select sha, merge_pos, products from side_commits order by sha");
const dump = (db: DatabaseSync) => ({ positions: positions(db), lives: lives(db), renames: renames(db), sides: sides(db) });
const oid = (r: Repo, rev: string) => r.git("rev-parse", rev).trim();

/** a.ts changed, b.ts renamed, a symlink and a submodule, a side branch merged, a.ts deleted and added again. */
function history() {
  const r = new Repo();
  r.write("a.ts", "a0\n");
  symlinkSync("a.ts", join(r.root, "link"));
  // A submodule not checked out: a gitlink in the index over an empty folder.
  mkdirSync(join(r.root, "vendor"));
  r.git("update-index", "--add", "--cacheinfo", `160000,${"1".repeat(40)},vendor`);
  const c0 = r.commit("feat: a and b", { "b.ts": "b0\n" }, T0);
  const subject = `feat: a1 with token ghp_${"A".repeat(30)} and a subject that runs on well past the seventy-two characters a line gets`;
  const c1 = r.commit(`${subject}\n\nWhy it changed.\n\nCo-Authored-By: Claude <noreply@anthropic.com>`, { "a.ts": "a1\n" }, T0 + HOUR);
  mkdirSync(join(r.root, "lib"));
  r.git("mv", "b.ts", "lib/b.ts");
  const c2 = r.commit("refactor: b moves to lib", {}, T0 + 2 * HOUR);
  r.git("checkout", "-q", "-b", "side");
  const s1 = r.commit("feat: s\n\nCo-Authored-By: GitHub Copilot <copilot@github.com>", { "s.ts": "s1\n" }, T0 + 3 * HOUR);
  const s2 = r.commit("fix: s", { "s.ts": "s2\n" }, T0 + 4 * HOUR);
  r.git("checkout", "-q", "main");
  chmodSync(join(r.root, "a.ts"), 0o755);
  const c3 = r.commit("chore: a runs", {}, T0 + 5 * HOUR);
  const m = r.merge("side", "Merge branch 'side'", T0 + 6 * HOUR);
  rmSync(join(r.root, "a.ts"));
  const c4 = r.commit("chore: a goes", {}, T0 + 7 * HOUR);
  const c5 = r.commit("feat: a again", { "a.ts": "a5\n" }, T0 + 8 * HOUR);
  return { r, subject, c: [c0, c1, c2, c3, m, c4, c5], s1, s2 };
}

// @req DATA-14
test("the pass gives each first-parent commit its pos, time, first parent, masked 72-character subject, products and files, each file its lineage and spans, each rename its row, and each merge its side commits", async () => {
  const { r, subject, c, s1, s2 } = history();
  const db = historyDb();
  await fill(db, r.root);
  const at = (i: number) => T0 + i * HOUR + (i >= 3 ? 2 * HOUR : 0);
  const files = [4, 1, 1, 1, 1, 1, 1];
  assert.deepEqual(positions(db), c.map((sha, pos) => ({
    pos, sha, at: at(pos), parent_sha: pos ? c[pos - 1]! : null,
    products: pos === 1 ? "claude-code" : "", via_merge: pos === 4 ? 1 : 0,
    subject: pos === 1 ? redact(subject, 72) : oneLine(r, sha), added: null, deleted: null, files: files[pos],
  })));
  const masked = positions(db)[1]!.subject as string;
  assert.ok(masked.length <= 72 && !masked.includes("ghp_"), masked);
  assert.equal(db.prepare("select count(*) as n from commits_pos where subject like '%Why it changed%'").get()!.n, 0, "the body is never stored");
  assert.deepEqual(lives(db), [
    { path: "a.ts", born: 0, died: 5, spans: [[0, 1, oid(r, `${c[0]}:a.ts`)], [1, 5, oid(r, `${c[1]}:a.ts`)]] },
    { path: "a.ts", born: 6, died: null, spans: [[6, null, oid(r, `${c[6]}:a.ts`)]] },
    { path: "b.ts", born: 0, died: 2, spans: [[0, 2, oid(r, `${c[0]}:b.ts`)]] },
    { path: "lib/b.ts", born: 2, died: null, spans: [[2, null, oid(r, `${c[0]}:b.ts`)]] },
    { path: "s.ts", born: 4, died: null, spans: [[4, null, oid(r, `${s2}:s.ts`)]] },
  ], "a chmod keeps the blob, a symlink or a submodule is never a lineage, and a deleted path added again is a new life");
  assert.deepEqual(renames(db), [{ pos: 2, from: "b.ts", to: "lib/b.ts", score: 100 }]);
  assert.deepEqual(sides(db), [{ sha: s1, merge_pos: 4, products: "copilot" }, { sha: s2, merge_pos: 4, products: "" }].sort((x, y) => x.sha.localeCompare(y.sha)));
  assert.equal(all<{ available: string; size: null }>(db, "select available, size from blobs").every((b) => b.available === "unread" && b.size === null), true, "blobs known by id only: nothing read yet");
  assert.equal(db.prepare("select value from meta where key = 'meta_pass'").get()!.value, "done");
  assert.equal(db.prepare("select count(*) as n from meta where key = 'meta_renames_exact'").get()!.n, 0, "renames are scored, not exact only");
  assert.equal(await fill(db, r.root), 0, "nothing new: done at once");
});
const oneLine = (r: Repo, sha: string) => r.git("log", "-1", "--format=%s", sha).trim();

// @req DATA-14
test("the pass covers the horizon only: lives and spans that began before it read as at or before its oldest commit, and merges in it keep their side commits", async () => {
  const { r, c, s1, s2 } = history();
  const db = historyDb();
  await fill(db, r.root, { limits: { ...LIMITS, horizon: 3 } });
  assert.deepEqual(positions(db).map((p) => p.pos), [4, 5, 6], "positions stay absolute");
  assert.deepEqual(lives(db), [
    { path: "a.ts", born: BEFORE, died: 5, spans: [[BEFORE, 5, oid(r, `${c[1]}:a.ts`)]] },
    { path: "a.ts", born: 6, died: null, spans: [[6, null, oid(r, `${c[6]}:a.ts`)]] },
    { path: "s.ts", born: 4, died: null, spans: [[4, null, oid(r, `${s2}:s.ts`)]] },
  ], "lib/b.ts, untouched in the horizon, has no rows yet");
  assert.deepEqual(sides(db).map((s) => s.sha).sort(), [s1, s2].sort());
  assert.deepEqual(renames(db), []);
});

// @req DATA-14
test("the pass writes in pieces as git streams, newest first, so a recent range can be read before it ends; a pass stopped part-way goes on from its oldest commit to the same rows", async () => {
  const { r } = history();
  const whole = historyDb();
  await fill(whole, r.root);
  const early = historyDb();
  assert.equal(await fill(early, r.root, { piece: 2, pieces: 2 }), 2);
  const read = positions(early).map((p) => p.pos);
  assert.deepEqual(read, Array.from({ length: read.length }, (_, i) => 7 - read.length + i), "the newest commits first");
  assert.ok(read.length >= 2 && read.length <= 4, String(read));
  assert.equal(early.prepare("select count(*) as n from meta where key = 'meta_pass'").get()!.n, 0, "before the pass ends");
  for (let pieces = 1; pieces < 8; pieces++) {
    const db = historyDb();
    await fill(db, r.root, { piece: 1, pieces });
    await fill(db, r.root, { piece: 3 });
    assert.deepEqual(dump(db), dump(whole), `stopped after ${pieces} pieces`);
  }
  // git far ahead of the writes is held back, then let go.
  const held = historyDb();
  let paused = 0;
  let resumed = 0;
  // git's whole output at once: far ahead of one-commit pieces.
  const watched: GitStream = (root, args, onData) => {
    const done = new Promise<{ ok: boolean; code: number | null }>((res) => setImmediate(() => (onData(runGit(root, args).stdout), res({ ok: true, code: 0 }))));
    return { done, stop: () => {}, pause: () => void paused++, resume: () => void resumed++ };
  };
  await fill(held, r.root, { piece: 1, stream: watched });
  assert.deepEqual([paused, resumed], [1, 1], "held back, then let go");
  assert.deepEqual(dump(held), dump(whole));
});

/** A stream that gives git's output up to the `n`-th commit, then fails as git would. */
const cut = (n: number, seen: string[][] = []): GitStream => (root, args, onData) => {
  seen.push(args);
  const text = runGit(root, args).stdout;
  const at = text.split("\x1e").slice(0, n + 1).join("\x1e").length;
  const done = new Promise<{ ok: boolean; code: number | null }>((res) => setImmediate(() => (onData(text.slice(0, at)), res({ ok: false, code: 128 }))));
  return { done, stop: () => {}, pause: () => {}, resume: () => {} };
};

// @req DATA-14 DATA-3
test("git reads fail loudly: a fork point git can't read stops the step with nothing deleted, and a stream that fails keeps what it read and goes on from there next time", async () => {
  const { r } = history();
  const whole = historyDb();
  await fill(whole, r.root);
  const db = historyDb();
  await fill(db, r.root);
  const before = dump(db);
  r.commit("feat: more", { "m.ts": "m\n" }, T0 + 9 * HOUR);
  const failing: GitRun = (root, args) => (args[0] === "rev-list" ? { ok: false, code: 128, stdout: "" } : runGit(root, args));
  await assert.rejects(fill(db, r.root, { git: failing }), GitReadFailed);
  assert.deepEqual(dump(db), before, "nothing deleted, nothing moved");
  r.git("reset", "-q", "--hard", "HEAD~1");
  const broken = historyDb();
  await assert.rejects(fill(broken, r.root, { stream: cut(3) }), GitReadFailed);
  assert.deepEqual(positions(broken).map((p) => p.pos), [4, 5, 6], "what it read is kept");
  assert.equal(broken.prepare("select count(*) as n from meta where key = 'meta_pass'").get()!.n, 0, "and the pass isn't done");
  await fill(broken, r.root);
  assert.deepEqual(dump(broken), dump(whole), "the next run goes on from there");
  await assert.rejects(fill(historyDb(), r.root, { stream: cut(0) }), GitReadFailed, "nothing read at all");
  // Resumed on a commit that isn't the one it stopped at (main rewritten in between).
  const moved = historyDb();
  await assert.rejects(fill(moved, r.root, { stream: cut(3) }), GitReadFailed);
  const skipFirst: GitStream = (root, args, onData) => {
    const done = new Promise<{ ok: boolean; code: number | null }>((res) => setImmediate(() => (onData(runGit(root, args).stdout.split("\x1e").slice(2).map((rec) => `\x1e${rec}`).join("")), res({ ok: true, code: 0 }))));
    return { done, stop: () => {}, pause: () => {}, resume: () => {} };
  };
  const kept = dump(moved);
  await assert.rejects(fill(moved, r.root, { stream: skipFirst }), GitReadFailed);
  assert.deepEqual(dump(moved), kept);
  // New commits that git fails to give: nothing written.
  r.commit("feat: more", { "m.ts": "m\n" }, T0 + 9 * HOUR);
  await assert.rejects(fill(broken, r.root, { stream: cut(1) }), GitReadFailed);
  assert.deepEqual(dump(broken), dump(whole));
  const nothing = historyDb();
  await assert.rejects(fill(nothing, r.root, { git: (root, args) => (args[0] === "rev-parse" && args[1] === "--is-shallow-repository" ? { ok: false, code: 128, stdout: "" } : runGit(root, args)) }), GitReadFailed);
  assert.deepEqual(positions(nothing), []);
});

// @req DATA-14
test("a repository with no main branch has nothing to read", async () => {
  const r = new Repo("dev");
  r.commit("c0", { "a.ts": "a\n" }, T0);
  const db = historyDb();
  assert.equal(await fill(db, r.root), 0);
  assert.deepEqual(positions(db), []);
  await assert.rejects(fill(db, r.root, { git: () => ({ ok: false, code: 128, stdout: "" }) }), GitReadFailed, "but git that fails is no answer: it is tried again");
});

// @req DATA-14 PRIV-5
test("in a partial clone the pass reads exact renames only and says so, and when git can't give older history it keeps what it read, stops there and says so", async () => {
  const { r } = history();
  r.git("config", "remote.origin.promisor", "true");
  const seen: string[][] = [];
  const db = historyDb();
  await fill(db, r.root, { stream: cut(4, seen) });
  assert.ok(seen[0]!.includes("-M100%") && !seen[0]!.includes("-M"), seen[0]!.join(" "));
  assert.deepEqual(positions(db).map((p) => p.pos), [3, 4, 5, 6]);
  const meta = (k: string) => (db.prepare("select value from meta where key = ?").get(k) as { value: string } | undefined)?.value ?? null;
  assert.deepEqual(["meta_pass", "meta_unavailable", "meta_renames_exact"].map(meta), ["done", "1", "1"], "renames not detected beyond exact ones");
  await assert.rejects(fill(historyDb(), r.root, { stream: cut(0) }), GitReadFailed, "nothing read at all is a failed read, even here");
  // No longer a partial clone, and History rewritten below the base: read again from the start, and what the cut read said goes with it.
  r.git("config", "--unset", "remote.origin.promisor");
  r.git("checkout", "-q", "--orphan", "new");
  r.git("rm", "-rq", "--cached", ".");
  r.commit("feat: start again", { "n.ts": "n\n" }, T0 + 30 * HOUR);
  r.git("branch", "-f", "main", "new");
  await fill(db, r.root);
  assert.deepEqual(positions(db).map((p) => p.pos), [0]);
  assert.deepEqual(["meta_unavailable", "meta_renames_exact"].map(meta), [null, null]);
  // A catch-up read in a partial clone says so too.
  r.git("config", "remote.origin.promisor", "true");
  r.git("checkout", "-q", "main");
  r.commit("feat: more", { "m.ts": "m\n" }, T0 + 31 * HOUR);
  await fill(db, r.root);
  assert.deepEqual(positions(db).map((p) => p.pos), [0, 1]);
  assert.equal(meta("meta_renames_exact"), "1");
});

// @req DATA-14 DATA-3
test("a catch-up that git ends early, exit 0 with a new commit missing, is a failed read that writes nothing", async () => {
  const { r } = history();
  const db = historyDb();
  await fill(db, r.root);
  const before = dump(db);
  r.commit("feat: m", { "m.ts": "m\n" }, T0 + 9 * HOUR);
  r.commit("feat: n", { "n.ts": "n\n" }, T0 + 10 * HOUR);
  // Only the newest of the two new records.
  const short: GitStream = (root, args, onData) => {
    const done = new Promise<{ ok: boolean; code: number | null }>((res) => setImmediate(() => (onData(runGit(root, args).stdout.split("\x1e").slice(0, 2).join("\x1e")), res({ ok: true, code: 0 }))));
    return { done, stop: () => {}, pause: () => {}, resume: () => {} };
  };
  await assert.rejects(fill(db, r.root, { stream: short }), GitReadFailed);
  assert.deepEqual(dump(db), before);
});

// @req DATA-14
test("closing the pass stops git's stream in progress and waits for it to exit; with nothing in progress there is nothing to stop", async () => {
  const { r } = history();
  let stopped = 0;
  let exited = false;
  const hanging: GitStream = () => {
    let exit!: () => void;
    const done = new Promise<{ ok: boolean; code: number | null }>((res) => (exit = () => res({ ok: false, code: null })));
    return { done: done.then((e) => ((exited = true), e)), stop: () => (stopped++, exit()), pause: () => {}, resume: () => {} };
  };
  const pass = metadataPass({ root: r.root, db: historyDb(), git: runGit, stream: hanging, cfg: { mainBranch: null } });
  const p = pass.next(LIMITS);
  assert.ok(p.wait && !p.write, "waiting on git");
  const closing = pass.close();
  assert.equal(stopped, 1, "git is stopped");
  await closing;
  assert.ok(exited, "and waited for");
  await pass.close();
  assert.equal(stopped, 1);
});

// @req DATA-14
test("a commit's record is read whatever its body holds, with or without files, and anything that isn't a commit is skipped", () => {
  const sha = "a".repeat(40);
  const text = `junk\x1e${sha}\x1f\x1f1\x1fA\x1fs\x1fbody with \x1f in it\x1f\0\n:000000 100644 ${"0".repeat(40)} ${"b".repeat(40)} A\0p q\0\x1enot-a-sha\x1f\x1f\x1e${"c".repeat(40)}\x1f${sha}\x1f2\x1fB\x1fempty\x1f\x1f`;
  const { commits, rest } = parseRecords(text, true);
  assert.equal(rest, "");
  assert.deepEqual(commits.map((c) => [c.sha.slice(0, 1), c.parents, c.at, c.body, c.entries.map((e) => [e.status, e.newPath])]), [
    ["a", [], 1000, "body with \x1f in it", [["A", "p q"]]],
    ["c", [sha], 2000, "", []],
  ]);
  assert.deepEqual(parseRecords(text, false).commits.length, 1, "an unfinished last record waits for more");
  assert.deepEqual(parseRecords("no record yet", false), { commits: [], rest: "no record yet" });
});

/** The rows a fresh pass over the repo as it is now would write. */
async function fresh(root: string, limits = LIMITS) {
  const db = historyDb();
  await fill(db, root, { limits });
  return dump(db);
}

// @req DATA-14
test("new commits each take one pos more, joined to the lives open at the old tip, and give the rows a fresh pass would; checking out a branch reads nothing", async () => {
  const { r } = history();
  const db = historyDb();
  await fill(db, r.root);
  r.write("lib/b.ts", "b1\n");
  rmSync(join(r.root, "s.ts"));
  r.git("mv", "a.ts", "lib/a.ts");
  r.commit("feat: b changes, s goes, a moves", {}, T0 + 9 * HOUR);
  r.git("checkout", "-q", "-b", "two");
  r.commit("feat: c\n\nCo-Authored-By: Codex <codex@openai.com>", { "c.ts": "c\n" }, T0 + 10 * HOUR);
  r.git("checkout", "-q", "main");
  r.commit("feat: d", { "d.ts": "d\n", "lib/b.ts": "b2\n" }, T0 + 11 * HOUR);
  r.merge("two", "Merge branch 'two'", T0 + 12 * HOUR);
  const counts: string[] = [];
  await fill(db, r.root, { git: (root, args) => (args.includes("--count") && counts.push(args.join(" ")), runGit(root, args)) });
  assert.deepEqual(counts, [], "positions after the first read come from one more per commit, not a count");
  assert.deepEqual(positions(db).map((p) => p.pos), [0, 1, 2, 3, 4, 5, 6, 7, 8, 9]);
  assert.deepEqual(dump(db), await fresh(r.root));
  // A feature branch checked out is not main: nothing to read, nothing rewritten.
  r.git("checkout", "-q", "-b", "feature");
  r.commit("wip", { "w.ts": "w\n" }, T0 + 13 * HOUR);
  const before = dump(db);
  assert.equal(await fill(db, r.root), 0);
  r.git("checkout", "-q", "main");
  assert.equal(await fill(db, r.root), 0);
  assert.deepEqual(dump(db), before);
});

// @req DATA-14
test("every rewrite follows the fork-point procedure (rows after F deleted, spans across F reopened, then read up from F) and gives the rows a fresh pass would: an amend, main moved back, a foxtrot merge and a force-push", async () => {
  const { r, c } = history();
  const db = historyDb();
  await fill(db, r.root);
  r.git("commit", "-q", "--amend", "-m", "feat: a again, amended");
  await fill(db, r.root);
  assert.deepEqual(dump(db), await fresh(r.root), "an amend");
  r.git("reset", "-q", "--hard", c[3]!);
  await fill(db, r.root);
  assert.deepEqual(dump(db), await fresh(r.root), "main moved back: the merge's side commits and the lives it began are gone, a.ts is open again");
  assert.equal(lives(db).find((l) => l.path === "a.ts")!.died, null);
  r.git("checkout", "-q", "-b", "theirs", c[1]!);
  r.commit("feat: theirs", { "t.ts": "t\n", "a.ts": "theirs\n" }, T0 + 20 * HOUR);
  r.merge("main", "Merge branch 'main' into theirs", T0 + 21 * HOUR);
  r.git("checkout", "-q", "main");
  r.git("reset", "-q", "--hard", "theirs");
  await fill(db, r.root);
  assert.deepEqual(dump(db), await fresh(r.root), "a foxtrot merge forks at c1");
  r.git("checkout", "-q", "--orphan", "new");
  r.git("rm", "-rq", "--cached", ".");
  r.commit("feat: start again", { "n.ts": "n\n" }, T0 + 30 * HOUR);
  r.git("branch", "-f", "main", "new");
  await fill(db, r.root);
  assert.deepEqual(dump(db), await fresh(r.root), "a force-push of new history is read again from the start");
});

// @req DATA-14
test("a new commit that changes a file untouched since before the horizon gives it a life that began at or before it", async () => {
  const r = new Repo();
  const g0 = r.commit("c0", { "g.ts": "g0\n" }, T0);
  for (let i = 1; i < 5; i++) r.commit(`c${i}`, { "f.ts": `${i}\n` }, T0 + i * HOUR);
  const db = historyDb();
  const limits = { ...LIMITS, horizon: 4 };
  await fill(db, r.root, { limits });
  assert.deepEqual(lives(db).filter((l) => l.path === "g.ts"), [], "not touched in the horizon");
  const g5 = r.commit("c5", { "g.ts": "g5\n" }, T0 + 5 * HOUR);
  await fill(db, r.root, { limits });
  assert.deepEqual(lives(db).filter((l) => l.path === "g.ts"), [{ path: "g.ts", born: BEFORE, died: null, spans: [[BEFORE, 5, oid(r, `${g0}:g.ts`)], [5, null, oid(r, `${g5}:g.ts`)]] }]);
});

// @req DATA-14
test("once the window passes the horizon by the GC slack, rows below the new floor are collected and positions don't change", async () => {
  const r = new Repo();
  for (let i = 0; i < 4; i++) r.commit(`c${i}`, { [`f${i % 2}.ts`]: `${i}\n` }, T0 + i * HOUR);
  const limits = { ...LIMITS, horizon: 4, gcSlack: 0.5 };
  const db = historyDb();
  await fill(db, r.root, { limits });
  for (let i = 4; i < 6; i++) r.commit(`c${i}`, { [`f${i % 2}.ts`]: `${i}\n` }, T0 + i * HOUR);
  await fill(db, r.root, { limits });
  assert.deepEqual(positions(db).map((p) => p.pos), [0, 1, 2, 3, 4, 5], "6 commits: within the slack");
  r.commit("c6", { "f0.ts": "6\n" }, T0 + 6 * HOUR);
  await fill(db, r.root, { limits });
  assert.deepEqual(positions(db), (await fresh(r.root, limits)).positions, "7 commits: past it, collected down to the horizon, at the same positions");
  assert.deepEqual(positions(db).map((p) => p.pos), [3, 4, 5, 6]);
  for (const l of lives(db)) for (const [, to] of l.spans) assert.ok(to === null || to > 3, JSON.stringify(l));
  assert.equal(db.prepare("select count(*) as n from blobs where id not in (select blob_id from file_spans)").get()!.n, 0, "and the blobs only they named");
});

// @req DATA-14
test("more new commits than the horizon are read again from the start, giving the rows a fresh pass would", async () => {
  const { r } = history();
  const limits = { ...LIMITS, horizon: 3, gcSlack: 1 };
  const db = historyDb();
  await fill(db, r.root, { limits });
  for (let i = 0; i < 4; i++) r.commit(`feat: n${i}`, { "a.ts": `n${i}\n`, [`n${i}.ts`]: "n\n" }, T0 + (9 + i) * HOUR);
  await fill(db, r.root, { limits });
  assert.deepEqual(dump(db), await fresh(r.root, limits));
});

// @req DATA-14
test("a pass stopped part-way down a horizon shorter than the history goes on only as far as the horizon", async () => {
  const { r } = history();
  const limits = { ...LIMITS, horizon: 4 };
  const db = historyDb();
  await assert.rejects(fill(db, r.root, { limits, stream: cut(2) }), GitReadFailed);
  assert.deepEqual(positions(db).map((p) => p.pos), [5, 6]);
  await fill(db, r.root, { limits });
  assert.deepEqual(positions(db).map((p) => p.pos), [3, 4, 5, 6]);
  assert.deepEqual(dump(db), await fresh(r.root, limits));
});

// @req DATA-14
test("one pass that collects a blob below the floor and then sees it again writes it anew", async () => {
  const r = new Repo();
  const g = r.commit("c0", { "g.ts": "g\n" }, T0);
  rmSync(join(r.root, "g.ts"));
  r.commit("c1", {}, T0 + HOUR);
  for (let i = 2; i < 4; i++) r.commit(`c${i}`, { "f.ts": `${i}\n` }, T0 + i * HOUR);
  const limits = { ...LIMITS, horizon: 4, gcSlack: 0.5 };
  const db = historyDb();
  const pass = metadataPass({ root: r.root, db, git: runGit, cfg: { mainBranch: null } });
  await fill(db, r.root, { limits, pass });
  for (let i = 4; i < 7; i++) r.commit(`c${i}`, { "f.ts": `${i}\n` }, T0 + i * HOUR);
  await fill(db, r.root, { limits, pass });
  assert.equal(db.prepare("select count(*) as n from blobs where oid = ?").get(oid(r, `${g}:g.ts`))!.n, 0, "g.ts's blob is collected");
  const back = r.commit("c7", { "g.ts": "g\n" }, T0 + 7 * HOUR);
  await fill(db, r.root, { limits, pass });
  assert.deepEqual(lives(db).filter((l) => l.path === "g.ts"), [{ path: "g.ts", born: 7, died: null, spans: [[7, null, oid(r, `${back}:g.ts`)]] }]);
});

// @req DATA-14
test("a side commit that two merges bring in is the oldest one's", async () => {
  const r = new Repo();
  r.commit("c0", { "a.ts": "a\n" }, T0);
  r.git("checkout", "-q", "-b", "side");
  const s1 = r.commit("s1", { "s.ts": "1\n" }, T0 + HOUR);
  r.git("checkout", "-q", "main");
  r.merge("side", "Merge side", T0 + 2 * HOUR);
  r.git("checkout", "-q", "side");
  const s2 = r.commit("s2\n\nCo-Authored-By: Claude <noreply@anthropic.com>", { "s.ts": "2\n" }, T0 + 3 * HOUR);
  r.git("checkout", "-q", "main");
  r.merge("side", "Merge side again", T0 + 4 * HOUR);
  const db = historyDb();
  await fill(db, r.root);
  assert.deepEqual(sides(db), [{ sha: s1, merge_pos: 1, products: "" }, { sha: s2, merge_pos: 2, products: "claude-code" }].sort((x, y) => x.sha.localeCompare(y.sha)));
  assert.deepEqual(positions(db).map((p) => p.via_merge), [0, 0, 1]);
});

// @req DATA-14 DATA-3
test("the pass's log pins its own flags (renames scored up to git's default limit, never copies), and a copy git reports anyway reads as an add: its source lives on", async () => {
  const r = new Repo();
  r.commit("c0", { "a.ts": "same\n" }, T0);
  r.commit("c1", { "b.ts": "same\n" }, T0 + HOUR);
  const seen: string[][] = [];
  const plain = historyDb();
  await fill(plain, r.root, { stream: (root, args, onData) => (seen.push(args), streamGit(root, args, onData)) });
  for (const flag of ["--first-parent", "-m", "--raw", "-z", "-M", "-l1000", "--no-abbrev", "--no-color", "--no-decorate", "--no-notes", "--no-show-signature", "--no-ext-diff", "--no-textconv", "--end-of-options"]) assert.ok(seen[0]!.includes(flag), flag);
  assert.equal(seen[0]!.indexOf("--end-of-options"), seen[0]!.length - 2, "the rev comes last, after --end-of-options");
  const copies: GitStream = (root, args, onData) => {
    const i = args.indexOf("--end-of-options");
    return streamGit(root, [...args.slice(0, i), "-C", "--find-copies-harder", ...args.slice(i)], onData);
  };
  assert.match(r.git("log", "-1", "--raw", "-C", "--find-copies-harder", "--format="), / C100\ta\.ts\tb\.ts/, "git reports the copy");
  const copied = historyDb();
  await fill(copied, r.root, { stream: copies });
  assert.deepEqual(dump(copied), dump(plain));
  assert.deepEqual(lives(plain).map((l) => [l.path, l.born, l.died]), [["a.ts", 0, null], ["b.ts", 1, null]]);
});

// @req DATA-14
test("a shallow clone deepened since it was read has new positions: it is read again from the start", async () => {
  const origin = new Repo();
  for (let i = 0; i < 5; i++) origin.commit(`c${i}`, { [`f${i}.ts`]: `${i}\n` }, T0 + i * HOUR);
  const clone = new Repo();
  rmSync(join(clone.root, ".git"), { recursive: true });
  clone.git("clone", "-q", "--depth", "2", `file://${origin.root}`, ".");
  const db = historyDb();
  await fill(db, clone.root);
  assert.deepEqual(positions(db).map((p) => p.pos), [0, 1], "as deep as the clone");
  clone.git("fetch", "-q", "--deepen", "2");
  await fill(db, clone.root);
  assert.deepEqual(positions(db).map((p) => p.pos), [0, 1, 2, 3]);
  assert.deepEqual(dump(db), await fresh(clone.root));
  clone.git("fetch", "-q", "--unshallow");
  await fill(db, clone.root);
  assert.deepEqual(dump(db), await fresh(clone.root), "and once whole");
  assert.equal(db.prepare("select value from meta where key = 'meta_shallow'").get()!.value, "0");
});

// ---------- Lines from the main store, read-only ----------

/** The main store as ingest leaves it in a file: version 15, the history read, then closed. */
function ingested(root: string) {
  const file = join(tmp("wit-meta-store-"), "wit.db");
  const store = openStore(file);
  assert.ok(ingestGit(store, root, normalise({})) > 0);
  store.close();
  return file;
}

// @req DATA-14
test("the main store is read read-only: none when there is none, and a store another Wit's version wrote is a mismatch the filler stops at", () => {
  assert.equal(openStoreReadOnly(":memory:"), null);
  assert.equal(openStoreReadOnly(join(tmp("wit-meta-none-"), "wit.db")), null);
  const file = join(tmp("wit-meta-ro-"), "wit.db");
  openStore(file).close();
  const ro = openStoreReadOnly(file);
  assert.ok(ro && ro !== "mismatch");
  assert.throws(() => ro.exec("insert into meta (key, value) values ('x', 'y')"), /readonly/);
  ro.close();
  for (const version of [VERSION - 1, VERSION + 1]) {
    const db = new DatabaseSync(file);
    db.exec(`pragma user_version = ${version}`);
    db.close();
    assert.equal(openStoreReadOnly(file), "mismatch", `version ${version}`);
  }
});

// @req DATA-14
test("lines added and deleted are copied from the main store for the same SHA, else none; products equal the store's; and the pass fills History for a store ingest had already read (version 15)", async () => {
  const { r } = history();
  const file = ingested(r.root);
  const again = openStore(file);
  assert.equal(ingestGit(again, r.root, normalise({})), 0, "ingest's shortcut: nothing new for it to read");
  const commits = new Map((again.prepare("select sha, added, deleted, products from commits").all() as { sha: string; added: number; deleted: number; products: string }[]).map((c) => [c.sha, c]));
  again.close();
  const store = openStoreReadOnly(file) as DatabaseSync;
  const db = historyDb();
  await fill(db, r.root, { store });
  for (const p of positions(db)) {
    const c = commits.get(p.sha as string)!;
    assert.deepEqual([p.added, p.deleted, p.products], [c.added, c.deleted, c.products], p.sha as string);
  }
  // A store that holds only some of the horizon (its own cap): the rest read as "lines not counted", every pos with its subject.
  const partial = openStore(file);
  partial.exec(`delete from commits where sha in (select sha from commits order by at limit 3)`);
  partial.close();
  const fewer = historyDb();
  await fill(fewer, r.root, { store: openStoreReadOnly(file) as DatabaseSync });
  assert.deepEqual(positions(fewer).map((p) => p.added === null), [true, true, true, false, false, false, false]);
  assert.ok(positions(fewer).every((p) => typeof p.subject === "string" && p.subject.length > 0));
  // Zeros from a partial clone are not counts.
  const zeros = openStore(file);
  zeros.prepare("insert into meta (key, value) values (?, 'not counted')").run(LINES_KEY);
  zeros.close();
  const none = historyDb();
  await fill(none, r.root, { store: openStoreReadOnly(file) as DatabaseSync });
  assert.ok(positions(none).every((p) => p.added === null && p.deleted === null));
});

// @req DATA-14 DATA-19
test("a main store with a damaged page is read as none: its commits are stored with lines not counted, and the fill doesn't fail; any other failure to read it does", async () => {
  const { r } = history();
  for (const table of ["commits", "meta"]) {
    const file = ingested(r.root);
    const store = openStore(file);
    if (table === "meta") store.prepare("insert into meta (key, value) values (?, 'not counted')").run(LINES_KEY);
    store.close();
    spoilPage(file, table);
    const d = binDeps({ store: () => openStoreReadOnly(file) });
    assert.equal(await historyFill(r.root, d), 0, table);
    const h = readHistory(d.path);
    const rows = positions(h);
    h.close();
    assert.equal(rows.length, 7);
    assert.ok(rows.every((p) => p.added === null && p.deleted === null && p.subject !== null), table);
    assert.equal(existsSync(`${file}.broken`), false, "left for the store's own opener");
  }
  const closed = openStore(":memory:");
  closed.close();
  await assert.rejects(async () => fill(historyDb(), r.root, { store: closed }), /not open/);
});

// ---------- In the filler ----------

/** The bin's dependencies for a test: history.db and background.lock in their own folder, no renice, no SIGTERM handler. */
const binDeps = (over: Partial<BinDeps> = {}): Partial<BinDeps> & { path: string } => {
  const dir = tmp("wit-meta-bin-");
  return { nice: () => {}, onTerm: () => {}, lock: () => openLock(join(dir, "background.lock")), ...over, path: join(dir, "h.history.db") };
};
const readHistory = (path: string) => new DatabaseSync(path, { readOnly: true });

// @req DATA-14 DATA-15
test("the filler's work is the metadata pass: history-fill reads the main store read-only for line counts and fills History, and stops git when it ends", async () => {
  const { r } = history();
  const file = ingested(r.root);
  const d = binDeps({ store: () => openStoreReadOnly(file) });
  assert.equal(await historyFill(r.root, d), 0);
  const h = readHistory(d.path);
  assert.deepEqual(positions(h).map((p) => p.pos), [0, 1, 2, 3, 4, 5, 6]);
  assert.ok(positions(h).every((p) => typeof p.added === "number"), "lines from the store");
  assert.equal(lives(h).length, 5);
  // The work's stream is stopped (and git waited for) when the fill ends, even part-way.
  let closed = 0;
  const term: { fn?: () => void } = {};
  const stopping = binDeps({
    store: () => null,
    onTerm: (fn) => void (term.fn = fn),
    work: (root, git, db, store, cfg) => {
      const w = historyWork({ root, git, db, store, cfg, piece: 1 });
      return { ...w, run: (job, ctx) => (term.fn!(), w.run(job, ctx)), close: () => (closed++, w.close()) };
    },
  });
  assert.equal(await historyFill(r.root, stopping), 0);
  assert.ok(positions(readHistory(stopping.path)).length < 7, "stopped part-way");
  assert.equal(closed, 1);
});

// @req DATA-14 DATA-15
test("a main store written by another Wit's version stops the filler cleanly, filling nothing; without a store the pass fills with no line counts", async () => {
  const { r } = history();
  const file = ingested(r.root);
  const db = new DatabaseSync(file);
  db.exec(`pragma user_version = ${VERSION + 1}`);
  db.close();
  const d = binDeps({ store: () => openStoreReadOnly(file) });
  assert.equal(await historyFill(r.root, d), 0);
  const h = readHistory(d.path);
  assert.deepEqual(positions(h), []);
  assert.equal(h.prepare("select count(*) as n from lease").get()!.n, 0, "no lease taken");
  const none = binDeps({ store: () => null });
  assert.equal(await historyFill(r.root, none), 0);
  assert.ok(positions(readHistory(none.path)).every((p) => p.added === null));
});

// @req DATA-14 QUAL-14
test("History's version is raised for the pass, so what slice 2's empty work marked done is read again", async () => {
  const { r } = history();
  const d = binDeps({ store: () => null });
  const old = new DatabaseSync(d.path);
  old.exec("create table meta (key text primary key, value text); insert into meta values ('background_tier', '0'), ('tags_tier', '0'); pragma user_version = 1");
  old.close();
  assert.ok(HISTORY_VERSION > 1);
  assert.equal(await historyFill(r.root, d), 0);
  assert.equal(positions(readHistory(d.path)).length, 7);
});

// ---------- A hostile git config ----------

// @req DATA-14 DATA-3 PRIV-5
test("golden: a hostile global git config changes none of the metadata pass's rows, and no signature is checked (gpg never runs)", async () => {
  const { r } = history();
  r.commit("feat: café é", { "é x.ts": "é\n" }, T0 + 9 * HOUR);
  // A commit with a signature header: `git log --show-signature` runs gpg.program on it.
  const tree = r.git("rev-parse", "HEAD^{tree}").trim();
  const head = r.git("rev-parse", "HEAD").trim();
  const at = (T0 + 10 * HOUR) / 1000;
  const signed = execFileSync("git", ["hash-object", "-t", "commit", "-w", "--stdin"], {
    cwd: r.root,
    input: `tree ${tree}\nparent ${head}\nauthor Dev <dev@example.com> ${at} +0000\ncommitter Dev <dev@example.com> ${at} +0000\ngpgsig -----BEGIN PGP SIGNATURE-----\n \n iQEzBAABCAAdFiEE\n -----END PGP SIGNATURE-----\n\nfeat: signed\n`,
  }).toString().trim();
  r.git("update-ref", "refs/heads/main", signed);
  r.write("x.ts", "x\n");
  r.commit("feat: after", { "x.ts": "x\n" }, T0 + 11 * HOUR);
  const clean = historyDb();
  await fill(clean, r.root);
  const dir = tmp("wit-meta-hostile-");
  const marker = join(dir, "gpg-ran");
  const gpg = join(dir, "gpg");
  writeFileSync(gpg, `#!/bin/sh\ntouch '${marker}'\nexit 1\n`);
  chmodSync(gpg, 0o755);
  const mailmap = join(dir, "mailmap");
  writeFileSync(mailmap, "Dev (aider) <dev@example.com>\n");
  const conf = join(dir, "gitconfig");
  writeFileSync(
    conf,
    [
      "[color]\n\tui = always\n\tdiff = always\n",
      "[log]\n\tshowSignature = true\n\tdecorate = full\n\tabbrevCommit = true\n\tshowRoot = false\n\tmailmap = true\n\tdate = relative\n",
      `[mailmap]\n\tfile = ${mailmap}\n`,
      `[gpg]\n\tprogram = ${gpg}\n`,
      "[core]\n\tquotepath = on\n\tabbrev = 12\n",
      "[diff]\n\texternal = /nonexistent/difftool\n\tnoprefix = true\n\trenames = copies\n\trenameLimit = 1\n\trelative = true\n",
      "[format]\n\tpretty = oneline\n",
      "[notes]\n\tdisplayRef = refs/notes/*\n",
      "[i18n]\n\tlogOutputEncoding = ISO-8859-1\n",
    ].join(""),
  );
  const was = process.env.GIT_CONFIG_GLOBAL;
  process.env.GIT_CONFIG_GLOBAL = conf;
  const hostile = historyDb();
  try {
    await fill(hostile, r.root);
  } finally {
    if (was === undefined) delete process.env.GIT_CONFIG_GLOBAL;
    else process.env.GIT_CONFIG_GLOBAL = was;
  }
  assert.deepEqual(dump(hostile), dump(clean));
  assert.equal(positions(clean).length, 10);
  assert.ok(!existsSync(marker), "no signature checked");
  // The config is hostile: git left to it does run gpg, and maps the author.
  execFileSync("git", ["log", "-1", "--format=%aN", "HEAD~1"], { cwd: r.root, env: { ...process.env, GIT_CONFIG_GLOBAL: conf }, stdio: "ignore" });
  assert.ok(existsSync(marker), "unpinned, git runs gpg.program");
  assert.match(execFileSync("git", ["log", "-1", "--format=%aN"], { cwd: r.root, env: { ...process.env, GIT_CONFIG_GLOBAL: conf } }).toString(), /aider/);
});

// @req DATA-14 PERF-8
test("the paths and blobs the rows intern hold only themselves, never the log's chunk they were sliced from: at xl an 11 MB chunk stayed for the whole job through them (PERF-8's filler RSS)", () => {
  // Measured in a fresh process (test/helpers/rowsKept.ts). Read again and again in one process, the heap after gc()
  // now and then still counted a chunk nothing held (1 to 2 reads in 40); a read over 5 MB is taken again, up to three
  // times, each in a fresh process: rows that hold the chunk keep it in every one.
  const read = () => Number(execFileSync(process.execPath, ["--expose-gc", "--no-warnings", join(import.meta.dirname, "helpers", "rowsKept.ts")]).toString().split(" ")[0]);
  let kept = read();
  for (let i = 1; i < 3 && kept >= 5e6; i++) kept = read();
  assert.ok(kept < 5e6, `the rows keep ${(kept / 1e6).toFixed(1)} MB after the chunk is gone`);
});

// @req DATA-14 PERF-8
test("a read done lets go of the ids it interned: the next read asks history.db for each path's and blob's id again (at xl the pass's 100,000 paths and 120,000 blobs stayed in memory for the whole job, 18 MB, PERF-8's filler RSS)", async () => {
  const r = new Repo();
  r.commit("c0", { "a.ts": "a0\n" }, T0);
  const db = historyDb();
  const pass = metadataPass({ root: r.root, db, git: runGit, cfg: { mainBranch: null } });
  await fill(db, r.root, { pass });
  // The ids move under the pass, as any write it didn't make might move them: a kept id would be the old one.
  const id = (sql: string) => (db.prepare(sql).get() as { id: number }).id;
  const [path, blob] = [id("select id from paths where path = 'a.ts'"), id("select blob_id as id from file_spans")];
  db.exec(`update paths set id = 100 where id = ${path}; update file_spans set path_id = 100; update blobs set id = 200 where id = ${blob}; update file_spans set blob_id = 200`);
  r.commit("c1", { "a.ts": "a1\n" }, T0 + HOUR);
  r.commit("c2", { "a.ts": "a0\n" }, T0 + 2 * HOUR);
  await fill(db, r.root, { pass });
  assert.deepEqual(all(db, "select path_id, blob_id from file_spans order by from_pos"), [
    { path_id: 100, blob_id: 200 },
    { path_id: 100, blob_id: id("select id from blobs where oid = '" + oid(r, "HEAD~1:a.ts") + "'") },
    { path_id: 100, blob_id: 200 },
  ]);
});

// @req DATA-14 PERF-8
test("a read up to new commits lets go of the ids it interned too: the next read up asks history.db for each path's and blob's id again (PERF-8's filler RSS)", async () => {
  const r = new Repo();
  r.commit("c0", { "a.ts": "a0\n" }, T0);
  const db = historyDb();
  const pass = metadataPass({ root: r.root, db, git: runGit, cfg: { mainBranch: null } });
  await fill(db, r.root, { pass });
  // A read up: a.ts's path and a1's blob interned by it.
  r.commit("c1", { "a.ts": "a1\n" }, T0 + HOUR);
  await fill(db, r.root, { pass });
  const id = (sql: string) => (db.prepare(sql).get() as { id: number }).id;
  const a1 = oid(r, "HEAD:a.ts");
  const [path, blob] = [id("select id from paths where path = 'a.ts'"), id(`select id from blobs where oid = '${a1}'`)];
  db.exec(`update paths set id = 100 where id = ${path}; update file_spans set path_id = 100 where path_id = ${path}; update blobs set id = 200 where id = ${blob}; update file_spans set blob_id = 200 where blob_id = ${blob}`);
  // The next read up meets both again: a.ts changed, b.ts added with a1's content.
  r.commit("c2", { "a.ts": "a2\n", "b.ts": "a1\n" }, T0 + 2 * HOUR);
  await fill(db, r.root, { pass });
  assert.deepEqual(all(db, "select p.path, s.path_id, s.blob_id = 200 as a1 from file_spans s join paths p on p.id = s.path_id order by p.path, s.from_pos"), [
    { path: "a.ts", path_id: 100, a1: 0 },
    { path: "a.ts", path_id: 100, a1: 1 },
    { path: "a.ts", path_id: 100, a1: 0 },
    { path: "b.ts", path_id: id("select id from paths where path = 'b.ts'"), a1: 1 },
  ]);
});
