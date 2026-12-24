/**
 * What starts History's filler (DATA-15). `ensureFiller(root)` runs on every refreshSdlc, every
 * ingest that moves HEAD and every History read, and starts the filler (by WIT_HISTORY_FILL's mode)
 * only when there is something for it to do: history.db is missing, can't be opened, is older than
 * this Wit, holds a pending request, or its whole-history step is short of its tier. It never starts
 * one for a history.db a newer Wit wrote, nor while a live filler holds the lease.
 *
 * It is the long-lived reader that sees a lease stuck: a holder's counter that stands still for 120 s
 * on its own clock is handed to the filler it starts (`--take`), which alone takes it over.
 */
import { existsSync } from "node:fs";
import { hostname } from "node:os";
import type { DatabaseSync } from "node:sqlite";
import { type History, historyPath, openHistory } from "../core/history.ts";
import { addRequest } from "../core/historyAccess.ts";
import { getMeta, setMeta } from "../core/store.ts";
import { type FillMode, fillMode, workLeft } from "./fill.ts";
import { failuresPath, mayStart, readRecord } from "./fillBlocked.ts";
import { startFill, type Take } from "./filler.ts";
import type { Refs } from "./git.ts";
import { type GitRun, headSha, runGit } from "./gitrun.ts";
import { type Holder, holderOf, lockHolder, lockPath, PROCS, type Procs, type Seen, stale } from "./lease.ts";
import { emitHistory, HEAD_KEY, type HeadMark } from "./signal.ts";

/** What ensureFiller did: started the filler (`spawned`, or `filling` in-process), or why it started none. */
export type Ensured = "not started" | "spawned" | "filling" | "running" | "starting" | "no work" | "newer" | "lease held" | "background busy" | "backing off";

/** How long a filler just started is given to take its lease before another may be started. */
export const START_GRACE_MS = 10_000;

export interface EnsureDeps {
  mode: FillMode;
  /** history.db's file, or null under :memory:. */
  path: string | null;
  /** A server, MCP or ingest open of history.db (never the filler's): null or a throw when it can't be opened. */
  open: () => History | null;
  /** wit.json's history.background. */
  background: boolean;
  /** Wall-clock time, for the failure record's backoff. */
  now: () => number;
  /** The monotonic clock leases are judged on (`performance.now`). */
  clock: () => number;
  procs: Procs;
  host: string;
  /** background.lock's file. */
  lockPath: string;
  /** HEAD as git names it now, for the backoff past its last wait. */
  head: () => string | null;
  /** Starts the filler by the mode, handing it the leases seen stuck. */
  start: (take: Take[]) => Promise<unknown>;
}

/** What this process has seen of each root: lease counters (on its clock), when it last started a filler, the in-process fill running. */
const roots = new Map<string, { seen: Seen; started?: number; running?: Promise<void> }>();
const watched = (root: string) => roots.get(root) ?? roots.set(root, { seen: new Map() }).get(root)!;

/** Settles once the in-process fill running for `root`, if any, has ended. */
export function settled(root: string): Promise<void> {
  return roots.get(root)?.running ?? Promise.resolve();
}

function defaults(root: string, mode: FillMode, path: string | null): Omit<EnsureDeps, "background"> {
  return {
    mode,
    path,
    open: () => openHistory(root, { path }),
    now: Date.now,
    clock: performance.now.bind(performance),
    procs: PROCS,
    host: hostname(),
    lockPath: lockPath(),
    head: () => headSha(runGit, root),
    start: (take) => startFill(root, { mode, take, onStep: () => emitHistory(root) }),
  };
}

/** Starts History's filler for `root` when it has work, and says what it did. */
export function ensureFiller(root: string, over: Partial<EnsureDeps> & Pick<EnsureDeps, "background">): Ensured {
  const mode = over.mode ?? fillMode();
  if (mode === "off") return "not started";
  const w = watched(root);
  if (w.running) return "running";
  const d: EnsureDeps = { ...defaults(root, mode, over.path === undefined ? historyPath(root) : over.path), ...over };
  const take = need(d, w.seen);
  if (typeof take === "string") return take;
  if (w.started !== undefined && d.clock() - w.started < START_GRACE_MS) return "starting";
  if (d.path !== null) {
    const r = readRecord(failuresPath(d.path));
    if (r.failures > 0 && !mayStart(r, d.now(), d.head())) return "backing off";
  }
  // A fill that fails is counted in its failure file and tried again on a later trigger.
  const fill = d.start(take).then(
    () => {},
    () => {},
  );
  if (mode === "spawn") {
    w.started = d.clock();
    return "spawned";
  }
  // In-process: one fill at a time per root.
  w.running = fill.finally(() => delete w.running);
  return "filling";
}

/** The leases to hand the filler when it is needed, or why it isn't. */
function need(d: EnsureDeps, seen: Seen): Ensured | Take[] {
  if (d.path !== null && !existsSync(d.path)) return [];
  let h: History | null = null;
  try {
    h = d.open();
  } catch {
    // Damaged: the filler's own open sets it aside and starts again.
  }
  if (!h) return [];
  try {
    if (h.state === "newer") return "newer";
    const take: Take[] = [];
    if (!free(holderOf(h.db, "fill"), d, seen, take)) return "lease held";
    if (h.state === "rebuilding") return take;
    const left = workLeft(h.db, d.background);
    if (!left) return "no work";
    // Only the whole-history step left: it needs background.lock, which another repo's filler may hold.
    if (left === "background" && !free(lockHolder(d.lockPath), d, seen, take)) return "background busy";
    return take;
  } finally {
    if (d.path !== null) h.db.close();
  }
}

/** Whether a lease is free to the filler: no holder, a dead one (it takes it over), or one seen stuck (added to `take`). */
function free(h: Holder | undefined, d: EnsureDeps, seen: Seen, take: Take[]): boolean {
  if (!h) return true;
  const why = stale(h, d, seen, d.clock(), d.procs);
  if (why === "stuck") take.push({ token: h.token, counter: h.counter });
  return why !== null;
}

/**
 * After ingest: when HEAD, the main branch's tip (as ingest left it) or the refs hash moved since
 * History was last told, writes a head-moved request to history.db and marks the move in the main
 * store; says whether it marked one, or null when git couldn't name HEAD or the refs (a failed read
 * is never an answer). The write is best-effort: when it doesn't land, nothing is marked and the next
 * read tries again. A history.db a newer Wit wrote is never written into, but the move is marked.
 */
export function noteHead(
  store: DatabaseSync,
  root: string,
  {
    run,
    refs,
    path = historyPath(root),
    open = () => openHistory(root, { path }),
    now = Date.now,
  }: { run: GitRun; refs: Refs | null; path?: string | null; open?: () => History | null; now?: () => number },
): boolean | null {
  if (!refs) return null;
  const sha = headSha(run, root);
  if (sha === null) return null;
  const mark = JSON.stringify({ sha, main: getMeta(store, "git:head"), refsHash: refs.hash } satisfies HeadMark);
  if (getMeta(store, HEAD_KEY) === mark) return false;
  try {
    const h = open();
    if (!h) return false;
    try {
      if (h.state !== "newer") addRequest(h.db, "head moved", mark, now());
    } finally {
      if (path !== null) h.db.close();
    }
  } catch {
    return false;
  }
  setMeta(store, HEAD_KEY, mark);
  emitHistory(root);
  return true;
}

/**
 * History's part of an SDLC read (DATA-15): a head-moved request when HEAD or the refs moved, then
 * the filler when it has work, HEAD read through the read's own git runner. With filling off, or
 * where git can't name HEAD (no repository, no commit yet), History is left alone. It never fails
 * the read.
 */
export function afterIngest(
  store: DatabaseSync,
  root: string,
  { run, refs, ...over }: { run: GitRun; refs: Refs | null } & Partial<EnsureDeps> & Pick<EnsureDeps, "background">,
): void {
  const mode = over.mode ?? fillMode();
  if (mode === "off") return;
  if (noteHead(store, root, { run, refs, path: over.path, open: over.open, now: over.now }) === null) return;
  try {
    ensureFiller(root, { head: () => headSha(run, root), ...over, mode });
  } catch {
    // history.db's lease or requests couldn't be read (busy, a table damaged): the next read tries again.
  }
}
