/**
 * Tier 0 for the default range (DATA-15): what History can say about a range without reading any blob
 * content. Once the metadata pass holds the horizon, the filler works out the default range from the
 * release tags (FLOW-2's rule) and B₀, lists the trees at A, B and HEAD (`ls-tree -l`: every file and
 * its size; each commit's tree once, streamed: history-trees.ts), gives each file untouched since
 * before the horizon its life (the pass's `--raw` read never names it), and sizes every other blob in
 * A..B with `cat-file --batch-check`, which reads object headers only. A blob a partial clone doesn't
 * have is marked missing, never fetched.
 */
import type { DatabaseSync } from "node:sqlite";
import { readiness, unsizedBlobs } from "../analyze/history/readiness.ts";
import { defaultRange, type RangeEnd, type ReleaseTag, type Rule } from "../analyze/history/range.ts";
import type { WitConfig } from "../core/config.ts";
import { gcWindow, type Limits } from "../core/limits.ts";
import { getMeta, setMeta } from "../core/store.ts";
import type { Chunk, Work } from "./fill.ts";
import { isRelease, mainBranch, readRefs, resolveDeploy } from "./git.ts";
import { type GitRun, type GitStream, keptGit, streamGit } from "./gitrun.ts";
import { BEFORE, type Op } from "./history-lives.ts";
import { GitReadFailed, type MetaDeps, metadataPass, mustGit, UNTOUCHED } from "./history-meta.ts";
import { historyRows, TREES } from "./history-rows.ts";
import { type Entry, readTree, type TreeRead } from "./history-trees.ts";
import type { ReadBlobs } from "./history-scan.ts";
import { tier2 } from "./history-tier2.ts";

/** Blob ids one `cat-file --batch-check` is given. */
const BATCH = 10_000;

export interface Tier0Deps {
  root: string;
  /** history.db, as the filler opened it. */
  db: DatabaseSync;
  git: GitRun;
  /** Streams git's longer answers (the trees' listings): streamGit by default. */
  stream?: GitStream;
  cfg: Pick<WitConfig, "mainBranch" | "deploy" | "architecture">;
  /** Blob ids per `cat-file --batch-check`. */
  batch?: number;
  /** Reads blobs' bytes for Tier 2's scans: `cat-file --batch` over the root by default. */
  readBlobs?: ReadBlobs;
  /** The bytes free beside history.db (null: in memory), asked before each Tier 2 piece: statfsSync by default. */
  freeBytes?: () => number | null;
  /** The bytes Tier 2 needs free beside history.db (history-tier2's MIN_FREE_BYTES by default). */
  minFreeBytes?: number;
  /** Commits a flag request's first backward segment folds (history-tier2's BLAME_SPAN by default). */
  blameSpan?: number;
}
/** One end of the default range as History holds it. */
export type HeldEnd = RangeEnd & { sha: string };
export type CurrentRange = { rule: Rule; n: number; label: string; from: HeldEnd; to: HeldEnd };

const posOf = (db: DatabaseSync, sha: string) => (db.prepare("select pos from commits_pos where sha = ?").get(sha) as { pos: number } | undefined)?.pos;
const shaAt = (db: DatabaseSync, pos: number) => (db.prepare("select sha from commits_pos where pos = ?").get(pos) as { sha: string } | undefined)?.sha;

/**
 * The refs History reads a range by (ARCH-25): B₀, every tag and the release tags pinned to the main
 * branch's line, the first commit held, and the main branch's name and HEAD's branch, with how many
 * commits HEAD is past B₀.
 */
export type HeldRefs = { b0: number; tags: ReleaseTag[]; releases: ReleaseTag[]; first: number; refsHash: string; main: string; branch: string | null; aheadOfMain: number };

/**
 * The default range as git and History's rows give it now: B₀ is where HEAD left the main branch (its
 * tip when they share nothing), and each release tag is pinned to the main branch's line, at its own
 * commit or the first one down its first parents that History holds (where it was cut from); a tag
 * that names no commit, or one cut below the horizon, isn't counted. Null when there is no main
 * branch, or B₀ is below what History holds. A git read that fails is never taken as an answer.
 */
export function currentRange(d: Tier0Deps, limits: Limits): CurrentRange | null {
  const held = pinned(d, limits, false);
  if (!held) return null;
  const { db } = d;
  const r = defaultRange(held.releases, { b0: held.b0, horizon: limits.horizon, first: held.first });
  // Both ends are held: B₀ and the tags were pinned to held commits, and the last 50 start no lower than the first.
  return { rule: r.rule, n: r.n, label: r.label, from: { ...r.from, sha: shaAt(db, r.from.pos)! }, to: { ...r.to, sha: shaAt(db, r.to.pos)! } };
}

/** The refs as git and History's rows give them now (currentRange's rule for B₀ and the tags), or null when there is no main branch or B₀ is below what History holds. */
export function heldRefs(d: Tier0Deps, limits: Limits): HeldRefs | null {
  const held = pinned(d, limits, true);
  if (!held) return null;
  const b0 = shaAt(d.db, held.b0)!;
  const head = d.git(d.root, ["symbolic-ref", "--short", "-q", "HEAD"]);
  const ahead = d.git(d.root, ["rev-list", "--count", `${b0}..HEAD`]);
  if (!ahead.ok) throw new GitReadFailed(`git can't count HEAD's commits past ${held.main} (exit ${ahead.code})`);
  return { ...held, branch: head.ok ? head.stdout.trim() : null, aheadOfMain: Number(ahead.stdout.trim()) };
}

/** B₀ and the tags pinned to the main branch's line: every tag when `all`, else the release tags alone (the default range reads no others). */
function pinned(d: Tier0Deps, limits: Limits, all: boolean): Omit<HeldRefs, "branch" | "aheadOfMain"> | null {
  const { root, db } = d;
  const ref = mainBranch(root, d.cfg, d.git);
  if (!ref) return null;
  const window = gcWindow(limits);
  /**
   * The position `sha` is pinned to; undefined when none. git walks a tree or a blob to nothing, so a tag
   * that names no commit is passed over, and a walk git fails is always a failed read.
   */
  const pin = (sha: string) => {
    const at = posOf(db, sha);
    if (at !== undefined) return at;
    const r = d.git(root, ["rev-list", "--first-parent", `--max-count=${window}`, sha]);
    if (!r.ok) throw new GitReadFailed(`git can't walk ${sha}'s first parents (exit ${r.code})`);
    return r.stdout.split("\n").map((s) => posOf(db, s)).find((p) => p !== undefined);
  };
  const base = d.git(root, ["merge-base", "HEAD", ref]);
  if (!base.ok && base.code !== 1) throw new GitReadFailed(`git can't say where HEAD left ${ref} (exit ${base.code})`);
  const b0 = pin(base.ok ? base.stdout.trim() : ref);
  if (b0 === undefined) return null;
  const refs = readRefs(root, d.git);
  if (!refs) throw new GitReadFailed("git can't list the tags");
  const rule = resolveDeploy(d.cfg, refs.tags);
  const tags: ReleaseTag[] = [];
  const releases: ReleaseTag[] = [];
  for (const t of refs.tags) {
    const release = isRelease(t.name, rule);
    if (!all && !release) continue;
    const pos = pin(t.peeled ?? t.sha);
    if (pos === undefined) continue;
    tags.push({ name: t.name, pos });
    if (release) releases.push({ name: t.name, pos });
  }
  const first = (db.prepare("select min(pos) as p from commits_pos").get() as { p: number }).p;
  return { b0, tags, releases, first, refsHash: refs.hash, main: ref };
}

/** Tier 0's pieces for the default range: its trees listed, then its blobs checked in batches; done once the range reads tier0. */
export function tier0(d: Tier0Deps) {
  const { db, root } = d;
  const stream = d.stream ?? streamGit;
  const batch = d.batch ?? BATCH;
  const git = mustGit(d.git, root);
  // Made afresh for each write: the pass's GC deletes blob rows, so ids this run interned earlier may be gone.
  const rows = () => historyRows(db, null, git);

  /** Every regular file at `pos` that no span covers was untouched in the horizon: a life from at or before it, still open. */
  const untouched = (tree: Entry[], pos: number) => {
    const covered = db.prepare("select 1 from file_spans f join paths p on p.id = f.path_id where p.path = ? and f.from_pos <= ? and (f.to_pos is null or f.to_pos > ?) limit 1");
    const ops: Op[] = [];
    const r = rows();
    let id = r.nextId();
    for (const e of tree.filter((e) => !covered.get(e.path, pos, pos))) {
      ops.push({ op: "life", id, born: BEFORE, died: null }, { op: "span", lineage: id, path: e.path, oid: e.oid, from: BEFORE, to: null });
      id++;
    }
    r.writeOps(ops);
    setMeta(db, UNTOUCHED, "1");
  };
  /** Each blob sized once, however many of the trees list it. */
  const sized = (entries: Entry[]) => {
    const r = rows();
    const seen = new Set<string>();
    for (const e of entries) {
      if (e.size === null || seen.has(e.oid)) continue;
      seen.add(e.oid);
      r.sizeBlob(e.oid, e.size);
    }
  };

  /** The trees being listed for `key`, each commit's once however many of A, B and HEAD it is, and how git ended each once all have. */
  type Listing = { key: string; B: HeldEnd; trees: Map<string, TreeRead>; ends: { ok: boolean; code: number | null }[] | null; ended: Promise<void> };
  let listing: Listing | null = null;

  /** Starts listing the trees at `revs` under `key`. */
  const list = (key: string, B: HeldEnd, revs: string[]): Listing => {
    const trees = new Map<string, TreeRead>();
    for (const rev of revs) if (!trees.has(rev)) trees.set(rev, readTree(stream, root, rev));
    const l: Listing = { key, B, trees, ends: null, ended: Promise.resolve() };
    l.ended = Promise.all([...trees.values()].map((t) => t.handle.done)).then((ends) => void (l.ends = ends));
    return l;
  };

  /** Stops the listing in progress, if any, and settles once git has exited. */
  const drop = (): Promise<void> => {
    const l = listing;
    listing = null;
    if (!l) return Promise.resolve();
    for (const t of l.trees.values()) t.handle.stop();
    return l.ended;
  };

  /** The listed trees' writes; a read git failed is never written. */
  const listed = (l: Listing, ends: NonNullable<Listing["ends"]>): Chunk => {
    listing = null;
    const failed = ends.find((end) => !end.ok);
    if (failed) throw new GitReadFailed(`git ls-tree failed (exit ${failed.code})`);
    return {
      done: false,
      write: () => {
        if (getMeta(db, UNTOUCHED) !== "1") untouched(l.trees.get(l.B.sha)!.entries, l.B.pos);
        sized([...l.trees.values()].flatMap((t) => t.entries));
        setMeta(db, TREES, l.key);
      },
    };
  };

  return {
    next(limits: Limits): Chunk {
      const range = currentRange(d, limits);
      if (!range) return { done: true };
      const { from: A, to: B } = range;
      // The trees at A, B and HEAD, listed again whenever one of them moves (and after a GC or a read from the start, which clear the key).
      const head = git(["rev-parse", "--verify", "HEAD"]).trim();
      const key = `${A.sha} ${B.sha} ${head}`;
      if (getMeta(db, TREES) !== key) {
        // Streamed over several steps: a listing that no longer answers (HEAD moved, or B's position did, a read from the start) is stopped for a new one.
        if (listing && (listing.key !== key || listing.B.pos !== B.pos)) void drop();
        listing ??= list(key, B, [A.sha, B.sha, head]);
        return listing.ends ? listed(listing, listing.ends) : { done: false, wait: listing.ended };
      }
      if (readiness(db, { from: A.pos, to: B.pos })) return { done: true };
      const todo = unsizedBlobs(db, { from: A.pos, to: B.pos }, batch);
      const answers = new Map<string, number | null>();
      for (const line of git(["cat-file", "--batch-check"], todo.map((oid) => `${oid}\n`).join("")).split("\n")) {
        const m = /^([0-9a-f]+) (?:missing|\S+ (\d+))$/.exec(line);
        if (m) answers.set(m[1]!, m[2] === undefined ? null : Number(m[2]));
      }
      const missing = todo.find((oid) => !answers.has(oid));
      if (missing) throw new GitReadFailed(`cat-file --batch-check gave no answer for ${missing}`);
      return {
        done: todo.length < batch,
        write: () => {
          const r = rows();
          for (const oid of todo) {
            const n = answers.get(oid)!;
            if (n === null) r.markMissing(oid);
            else r.sizeBlob(oid, n);
          }
        },
      };
    },
    /** Stops a listing in progress and waits for git to exit. */
    close: drop,
  };
}

/**
 * The filler's work (DATA-15): the metadata pass, which every job runs first (each step a piece of it,
 * until History holds every first-parent commit to the tip), then Tier 0 for the default range, then,
 * for a Tier 2 job, the scans and the fold.
 */
export function historyWork(d: MetaDeps & Tier0Deps & { keepGitMs?: number; clock?: () => number }): Work & { close(): Promise<void> } {
  // Git's answers kept for keepGitMs on `clock` (the bin's) within one job (none by default): its pieces share them; a new job, a head moved one among them, asks again.
  const kept = keptGit(d.git, d.keepGitMs ?? 0, d.clock ?? performance.now.bind(performance));
  d = { ...d, git: kept.git };
  const pass = metadataPass(d);
  const t0 = tier0(d);
  const t2 = tier2(d, (limits) => currentRange(d, limits));
  return {
    run: (job, { limits }) => {
      kept.scope(JSON.stringify([job.kind, job.tier, job.ids]));
      const c = pass.next(limits);
      if (!c.done) return c;
      if (job.tier !== 2) return t0.next(limits);
      // Tier 0's pieces (each with writes, or a listing to wait on) are a Tier 2 job's first, never its last.
      const z = t0.next(limits);
      return z.write || z.wait ? { ...z, done: false } : t2.next(job, limits);
    },
    refs: () => readRefs(d.root, d.git)?.hash ?? null,
    close: async () => void (await Promise.all([pass.close(), t0.close()])),
  };
}
