/**
 * The metadata pass (DATA-14): one streaming `git log --first-parent -m --raw` over the horizon gives
 * History its positions, subjects, products, files, lineage and renames, and one `rev-list --parents`
 * its side commits. It runs in the filler: it reads git and the main store (read-only) and writes only
 * history.db. Rows get their pos while git streams newest first, so a recent range can be read before
 * the pass ends; new commits then add one pos each, and every rewrite follows the one fork-point
 * procedure (§1). Body and author are read in memory only and never stored.
 */
import type { DatabaseSync } from "node:sqlite";
import type { WitConfig } from "../core/config.ts";
import { forkTo } from "../core/history.ts";
import { gcWindow, type Limits } from "../core/limits.ts";
import { getMeta, setMeta } from "../core/store.ts";
import type { Chunk } from "./fill.ts";
import { forkPoint, mainBranch, partialClone } from "./git.ts";
import { type GitRun, type GitStream, streamGit } from "./gitrun.ts";
import { Lives } from "./history-lives.ts";
import { type LogRead, logArgs, readLog } from "./history-log.ts";
import { historyRows, TREES } from "./history-rows.ts";

/** How many commits one piece writes; git is held back once it has read four pieces ahead of the writes. */
const PIECE = 256;

/**
 * Meta keys: the pass down the horizon is done; the repo was shallow when read; git couldn't give older
 * history; renames were read exact only (a partial clone); every file untouched in the horizon has its
 * life (Tier 0's, from a listed tree), and with `TREES` the trees Tier 0 listed. A read from the start clears them all.
 */
export const PASS = "meta_pass";
const SHALLOW = "meta_shallow";
const UNAVAILABLE = "meta_unavailable";
const EXACT = "meta_renames_exact";
export const UNTOUCHED = "meta_untouched";

/** A git read that failed: the step stops with nothing deleted and nothing moved, and the next trigger tries again. */
export class GitReadFailed extends Error {}

/** Git through `run` at `root`, its output, or a GitReadFailed when it fails; `input` is its standard input. */
export function mustGit(run: GitRun, root: string) {
  return (args: string[], input?: string): string => {
    const r = run(root, args, input === undefined ? undefined : { input });
    if (!r.ok) throw new GitReadFailed(`git ${args[0]} failed (exit ${r.code})`);
    return r.stdout;
  };
}

export interface MetaDeps {
  root: string;
  /** history.db, as the filler opened it. */
  db: DatabaseSync;
  git: GitRun;
  stream?: GitStream;
  /** The main store, read-only, for each commit's line counts; none when there is no store to read. */
  store?: DatabaseSync | null;
  cfg: Pick<WitConfig, "mainBranch">;
  /** Commits per piece. */
  piece?: number;
}

/**
 * The pass as a sequence of pieces for the filler's work: each call to `next` does its git reads
 * outside any transaction and returns the piece's writes, or, while git streams, a promise to wait on.
 * It sequences the reads and writes: the log is `history-log.ts`'s, the lives `history-lives.ts`'s
 * and the rows `history-rows.ts`'s.
 */
export function metadataPass(d: MetaDeps) {
  const { db, root } = d;
  const stream = d.stream ?? streamGit;
  const piece = d.piece ?? PIECE;
  const git = mustGit(d.git, root);
  const count = (sha: string) => Number(git(["rev-list", "--first-parent", "--count", sha]).trim());
  const rows = historyRows(db, d.store, git);
  const { edge } = rows;
  /** The read in progress: down the horizon from `pos` (`replay`: the commit it goes on from, read again), or up from F to `tip`. `exact`: renames exact only. */
  let reading:
    | (LogRead & { exact: boolean; down: true; pos: number; lives: Lives; replay: string | null; shallow: boolean | null })
    | (LogRead & { exact: boolean; down: false; tip: string; F: { sha: string; pos: number }; above: number; lives: Lives })
    | null = null;

  /** Starts git's log of `count` commits from `revs`; in a partial clone git would fetch blobs to score renames, so exact ones only. */
  const read = (count: number, revs: string[]) => {
    const exact = partialClone(root, d.git);
    return Object.assign(readLog(stream, root, logArgs(count, revs, exact), piece), { exact });
  };

  /** Rewrites everything from the start: a history rewritten below the base, or a deepened shallow clone. */
  const wipe = () => {
    forkTo(db, Number.MIN_SAFE_INTEGER);
    for (const k of [PASS, SHALLOW, UNAVAILABLE, EXACT, UNTOUCHED, TREES]) db.prepare("delete from meta where key = ?").run(k);
  };

  /** The pass down the horizon: from the tip on a first read, else on from the lowest commit read (read again to pick up its lives). */
  const down = (tip: string, top: { sha: string; pos: number } | null, limits: Limits, shallow: boolean): Chunk => {
    const low = top ? edge("min")! : null;
    const left = limits.horizon - (top && low ? top.pos - low.pos + 1 : 0);
    if (low && (low.pos === 0 || left <= 0)) return { done: false, write: () => finish(top!.sha, low.parent_sha, false) };
    const lives = new Lives(rows.nextId(), rows.loadLife);
    if (low) for (const r of rows.pendingBelow()) lives.pending.set(r.path, { lineage: r.lineage, oid: r.oid, to: r.to_pos, written: true });
    const start = low ? low.pos : count(tip) - 1;
    reading = Object.assign(read(low ? left + 1 : limits.horizon, [low ? low.sha : tip]), { down: true as const, pos: start, lives, replay: low?.sha ?? null, shallow: top ? null : shallow });
    return pieceDown();
  };

  /** The pass's lineage writes for the commits taken, newest first, and the pending lives that reach into what was read. */
  const pieceDown = (): Chunk => {
    const r = reading as Extract<typeof reading, { down: true }>;
    if (!r.queue.length && !r.ended) return { done: false, wait: r.waiting };
    if (!r.queue.length) {
      reading = null;
      const failed = !r.ended!.ok;
      const low = edge("min");
      // A partial clone can't give what it doesn't have: keep what was read and stop there. Any other failure is tried again.
      if (!low || (failed && !partialClone(root, d.git))) throw new GitReadFailed(`git log failed (exit ${r.ended!.code})`);
      return { done: false, write: () => finish(edge("max")!.sha, low.parent_sha, failed) };
    }
    const take = r.take(piece);
    return {
      done: false,
      write: () => {
        if (r.shallow !== null) setMeta(db, SHALLOW, r.shallow ? "1" : "0");
        if (r.exact) setMeta(db, EXACT, "1");
        r.shallow = null;
        for (const c of take) {
          if (r.replay !== null) {
            if (c.sha !== r.replay) throw new GitReadFailed(`the pass resumed at ${c.sha}, not ${r.replay}`);
            r.lives.apply(r.pos, c.entries, rows.replayAt(r.pos));
            r.replay = null;
          } else {
            rows.putCommit(c, r.pos);
            r.lives.apply(r.pos, c.entries);
          }
          r.pos--;
        }
        r.lives.flush(r.pos + 1);
        rows.writeOps(r.lives.ops.splice(0));
      },
    };
  };

  /** The pass down is done: side commits for what it read, and the mark that says so (and, for a partial clone, that older history isn't here). */
  const finish = (tip: string, below: string | null, unavailable: boolean) => {
    rows.sides(tip, below)();
    setMeta(db, PASS, "done");
    if (unavailable) setMeta(db, UNAVAILABLE, "1");
    rows.release();
  };

  /** New commits above F: read whole (they are few), then written with one pos more each, joined to the lives open at F. */
  const up = (tip: string, F: { sha: string; pos: number }, above: number, limits: Limits): Chunk => {
    reading = Object.assign(read(above, [`${F.sha}..${tip}`]), { down: false as const, tip, F, above, lives: new Lives(rows.nextId(), rows.loadLife) });
    return pieceUp(limits);
  };
  const pieceUp = (limits: Limits): Chunk => {
    const r = reading as Extract<typeof reading, { down: false }>;
    const { tip, F, above } = r;
    if (!r.ended) return { done: false, wait: r.waiting };
    reading = null;
    if (!r.ended.ok || r.queue.length !== above) throw new GitReadFailed(`git log ${F.sha}..${tip} failed (exit ${r.ended.code})`);
    const side = rows.sides(tip, F.sha);
    return {
      done: false,
      write: () => {
        if (r.exact) setMeta(db, EXACT, "1");
        r.queue.forEach((c, i) => {
          rows.putCommit(c, F.pos + above - i);
          r.lives.apply(F.pos + above - i, c.entries);
        });
        rows.writeOps(r.lives.ops, r.lives.join(rows.openAt));
        side();
        // Past the horizon by more than the slack: collect below the new floor. Positions never change.
        const top = F.pos + above;
        if (top - edge("min")!.pos + 1 > gcWindow(limits)) rows.collect(top - limits.horizon + 1);
        rows.release();
      },
    };
  };

  /** Whether `top`'s position has moved: a shallow clone deepened (or unshallowed) since it was read. */
  const deepened = (top: { sha: string; pos: number }, shallow: boolean) => (shallow || getMeta(db, SHALLOW) === "1") && count(top.sha) - 1 !== top.pos;

  return {
    /** The next piece: on with a read in progress, else the fork point first, then down the horizon, then up to the tip. */
    next(limits: Limits): Chunk {
      if (reading) return reading.down ? pieceDown() : pieceUp(limits);
      // No main branch is nothing to read; git failing while it looks is a failed read, tried again.
      let unknown = false;
      const ref = mainBranch(root, d.cfg, (at, args) => {
        const r = d.git(at, args);
        unknown ||= !r.ok && r.code !== 1;
        return r;
      });
      if (!ref && unknown) throw new GitReadFailed("git can't name the main branch");
      if (!ref) return { done: true };
      const top = edge("max");
      const f = forkPoint(root, ref, { top, posOf: rows.posOf }, d.git, gcWindow(limits));
      if (!f) throw new GitReadFailed(`the fork point of ${ref} can't be read`);
      const shallow = git(["rev-parse", "--is-shallow-repository"]).trim() === "true";
      if (top && (f.F === null || f.above > limits.horizon || deepened(top, shallow))) return { done: false, write: wipe };
      // Fork-point steps 1 and 2: every row after F deleted, every span across F reopened. Step 3 is the state the read up from F
      // starts from, rebuilt from the rows open at F (the lives `join` reads); step 4, the refold, is the fold's (slice 6).
      if (top && f.F! < top.pos) return { done: false, write: () => forkTo(db, f.F!) };
      if (!top || getMeta(db, PASS) !== "done") return down(f.tip, top, limits, shallow);
      if (!f.above) return { done: true };
      return up(f.tip, { sha: top.sha, pos: top.pos }, f.above, limits);
    },
    /** Stops a read in progress and waits for git to exit. */
    async close(): Promise<void> {
      const r = reading;
      reading = null;
      if (!r) return;
      r.handle.stop();
      await r.handle.done;
    },
  };
}
