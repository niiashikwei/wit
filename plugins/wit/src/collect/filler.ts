/**
 * The filler as a process (DATA-15): the detached `filler-bin.js history-fill` that production starts, and the
 * in-process modes. A thin shell around runFill: it renices itself, takes the repo's lease, checks
 * git, fills until there is no work, and gives everything back; a failure is counted and classed in
 * the file beside history.db. It opens the main store read-only, for the work's line counts, and
 * stops cleanly when another Wit's version wrote it; it reads no git in itself: the work does.
 */
import { type ChildProcess, spawn, type SpawnOptions } from "node:child_process";
import { setPriority } from "node:os";
import { extname, join } from "node:path";
import type { DatabaseSync } from "node:sqlite";
import { loadConfig, type WitConfig } from "../core/config.ts";
import { type History, historyPath, openHistory } from "../core/history.ts";
import { LIMITS, type Limits } from "../core/limits.ts";
import { dbPath } from "../core/paths.ts";
import { openStoreReadOnly } from "../core/store.ts";
import { type FillMode, fillMode, runFill, type Work } from "./fill.ts";
import { classify, failuresPath, fixOf, noteClean, noteFailure, noteStart, preflight } from "./fillBlocked.ts";
import { type GitRun, headSha, runGit } from "./gitrun.ts";
import { historyWork } from "./history-tier0.ts";
import { acquire, beat, BEAT_MS, type Holder, holds, keepAlive, lockPath, openLock, PROCS, type Procs, release, type Seen, self, STUCK_MS, write } from "./lease.ts";

/** How long the filler keeps git's answers within a job: a second, inside PERF-8's 2 s for a HEAD move (which comes as a new job). */
export const KEEP_GIT_MS = 1000;

/** dist/collect/filler-bin.js (src/…/filler-bin.ts when run from source): the filler's own entry, which loads the fill alone. */
const BIN = join(import.meta.dirname, `filler-bin${extname(import.meta.filename)}`);

/**
 * The filler's arguments: Node's experimental warning off, a 384 MB heap, a 1 MB semi-space and V8 sized for memory, then
 * its entry and the command. Never this process's own flags (execArgv). V8's young generation, at its default size, was
 * some 190 MB of the filler's RSS at xl (430 MB at the fold against PERF-8's 256); at 1 MB it is 240, for some 20% more of
 * the fold's CPU in collections. Without `--optimize-for-size` V8 kept every heap page the fold's base had used (some
 * 100 MB at xl) to the end of the fill; with it, freed pages go back to the system, and the full fill took no longer.
 */
export function fillerArgv(root: string, bin = BIN, take: Take[] = []): string[] {
  const argv = ["--disable-warning=ExperimentalWarning", "--max-old-space-size=384", "--max-semi-space-size=1", "--optimize-for-size", bin, "history-fill", "--project", root];
  return take.length ? [...argv, `--take=${take.map((t) => `${t.token}:${t.counter}`).join(",")}`] : argv;
}

/** A lease ensureFiller saw stuck: its holder's token and the counter that stood still. */
export type Take = { token: string; counter: number };

/** The `--take` value the filler is started with: `token:counter`, comma-separated; anything else is left out. */
export function parseTake(v: unknown): Take[] {
  if (typeof v !== "string") return [];
  return v.split(",").flatMap((t) => {
    const m = /^([^:]+):(\d+)$/.exec(t);
    return m ? [{ token: m[1]!, counter: Number(m[2]) }] : [];
  });
}

type Start = (cmd: string, args: string[], options: SpawnOptions) => ChildProcess;

/** Starts the detached filler for `root`, handing it the leases seen stuck, and returns its pid; a filler that can't start is left to the next trigger. */
export function spawnFiller(root: string, take: Take[] = [], start: Start = spawn): number | undefined {
  try {
    const child = start(process.execPath, fillerArgv(root, BIN, take), { detached: true, stdio: "ignore", windowsHide: true });
    child.on("error", () => {});
    child.unref();
    return child.pid;
  } catch {
    return undefined;
  }
}

/** Idle priority, where the system allows it. */
export function renice(set: (priority: number) => void = setPriority): void {
  try {
    set(19);
  } catch {
    // Not allowed here: fill at normal priority.
  }
}

export interface BinDeps {
  /** history.db's file, or null under :memory:, where no failure file is kept. */
  path: string | null;
  open: () => History;
  preflight: () => void;
  git: GitRun;
  /** Wall-clock time, for requests and the failure record. */
  now: () => number;
  /** The monotonic clock the lease is judged on (`performance.now`). */
  clock: () => number;
  procs: Procs;
  me: Holder;
  nice: () => void;
  onTerm: (fn: () => void) => void;
  lock: () => DatabaseSync;
  config: () => WitConfig;
  /** The main store, read-only: none when there is none, "mismatch" when another Wit's version wrote it. */
  store: () => DatabaseSync | null | "mismatch";
  /** The fill's work on history.db `db`, reading line counts from `store`; git's answers it keeps are timed on `clock` (the bin's). */
  work: (root: string, git: GitRun, db: DatabaseSync, store: DatabaseSync | null, cfg: WitConfig, clock: () => number) => Work;
  /** History's scale constants: production's, or a scenario's smaller ones. */
  limits: Readonly<Limits>;
  beatMs: number;
  /** Leases the controller saw stuck for 120 s (each holder's token and counter), the repo's or background.lock's: taken over at once if they still stand. */
  take?: Take[];
  /** Called after each transaction the fill writes (the in-process controller's progress). */
  onStep?: () => void;
  /** In-process only: a fill controller's gate, asked before each step (see holdFill). */
  hold?: Gate;
}

/** Where an in-process fill is, as a fill controller's gate reads it: the default range is worked out from it. */
export type GateContext = { root: string; db: DatabaseSync; git: GitRun; cfg: WitConfig; limits: Readonly<Limits> };
/** Asked before each step of an in-process fill and waited on: true takes the step, false stops the fill. */
export type Gate = (at: GateContext) => Promise<boolean>;

/** The gate each root's in-process fills ask, while a fill controller is bound to it. */
const gates = new Map<string, Gate>();
/** Has `root`'s in-process fills ask `gate` before each step (a fill controller's seam, never production's) until the returned function is called, which leaves a gate bound since alone. */
export function holdFill(root: string, gate: Gate): () => void {
  gates.set(root, gate);
  return () => {
    if (gates.get(root) === gate) gates.delete(root);
  };
}

/**
 * Empties `root`'s history.db as its filler does its writes, under the fill lease: every table dropped
 * and its version cleared, in one transaction, so the next filler builds it from nothing. The file is
 * kept (a server's read-only watch and the in-memory connection stay valid). False, with nothing
 * dropped, while another filler holds the lease.
 */
export function emptyHistory(root: string, path = historyPath(root)): boolean {
  const { db } = openHistory(root, { path, filler: true });
  try {
    const me = self();
    if (!acquire(db, "fill", me, { procs: PROCS, now: performance.now(), seen: new Map() })) return false;
    return write(db, "fill", me.token, () => {
      const tables = db.prepare("select name from sqlite_master where type = 'table' and name not like 'sqlite_%'").all() as { name: string }[];
      // The lease goes with the rest: the next filler takes it afresh.
      for (const { name } of tables) db.exec(`drop table "${name}"`);
      db.exec("pragma user_version = 0");
    });
  } finally {
    // The in-memory one is this process's only connection to it: kept open.
    if (path !== null) db.close();
  }
}

function defaults(root: string, path: string | null): BinDeps {
  return {
    path,
    open: () => openHistory(root, { path, filler: true }),
    preflight: () => preflight(root),
    git: runGit,
    now: Date.now,
    clock: () => performance.now(),
    procs: PROCS,
    me: self(),
    nice: renice,
    onTerm: (fn) => void process.once("SIGTERM", fn),
    lock: () => openLock(lockPath()),
    config: () => loadConfig(root),
    store: () => openStoreReadOnly(dbPath(root)),
    work: (root, git, db, store, cfg, clock) => historyWork({ root, git, db, store, cfg, keepGitMs: KEEP_GIT_MS, clock }),
    limits: LIMITS,
    beatMs: BEAT_MS,
  };
}

/**
 * `filler-bin.js history-fill --project <root>`: fills History for one repo, under its lease, until there is no
 * work left (or SIGTERM, after the piece it is writing). Exits 0 when it filled, found another
 * filler holding the lease, or found history.db written by a newer Wit; 1 when it couldn't fill.
 */
export async function historyFill(root: string, over: Partial<BinDeps> = {}): Promise<number> {
  const d = { ...defaults(root, over.path === undefined ? historyPath(root) : over.path), ...over };
  const failures = d.path === null ? null : failuresPath(d.path);
  const head = () => headSha(d.git, root);
  const token = d.me.token;
  // What the controller saw stuck, for both leases: the repo's and background.lock.
  const seen: Seen = new Map((d.take ?? []).map((t) => [t.token, { counter: t.counter, at: d.clock() - STUCK_MS }]));
  const opened: { h?: History; store?: DatabaseSync } = {};
  let counted = false;
  const attempt = async () => {
    d.nice();
    const h = (opened.h = d.open());
    if (h.state === "newer") return;
    const store = d.store();
    // A store another Wit's version wrote: that Wit's filler fills, this one stops cleanly.
    if (store === "mismatch") return;
    if (store) opened.store = store;
    if (!acquire(h.db, "fill", d.me, { procs: d.procs, now: d.clock(), seen })) return;
    if (failures) noteStart(failures, d.now(), head());
    counted = true;
    d.preflight();
    await fill(root, h.db, store, d, token, seen);
    // A filler that lost its lease (or was stopped by its taker) leaves the taker's record alone.
    if (failures && holds(h.db, "fill", token)) noteClean(failures);
  };
  const code = await attempt().then(
    () => 0,
    (e: unknown) => {
      if (failures) {
        if (!counted) noteStart(failures, d.now(), head());
        noteFailure(failures, classify(e), fixOf(e));
      }
      return 1;
    },
  );
  if (opened.h) {
    const db = opened.h.db;
    quietly(() => release(db, "fill", token));
    // An in-process fill leaves no connection behind; the in-memory one is the process's only connection to it: kept open.
    if (d.path !== null) quietly(() => db.close());
  }
  if (opened.store) opened.store.close();
  return code;
}

/** Gives back what it can on the way out: a lease whose database is gone lapses with its holder's pid. */
function quietly(fn: () => void): void {
  try {
    fn();
  } catch {
    // Nothing more to give back.
  }
}

/** runFill under the lease: the timer beats it (and background.lock once held), SIGTERM stops it between pieces. */
async function fill(root: string, db: DatabaseSync, store: DatabaseSync | null, d: BinDeps, token: string, seen: Seen): Promise<void> {
  let lock: DatabaseSync | null = null;
  let locked = false;
  const backgroundLock = () => {
    lock ??= d.lock();
    locked ||= acquire(lock, "background", d.me, { procs: d.procs, now: d.clock(), seen });
    return locked;
  };
  const stop = keepAlive(() => {
    beat(db, "fill", token);
    if (locked) beat(lock!, "background", token);
  }, d.beatMs);
  let stopping = false;
  d.onTerm(() => {
    stopping = true;
  });
  const cfg = d.config();
  const work = d.work(root, d.git, db, store, cfg, d.clock);
  try {
    const lease = { write: (fn: () => void) => write(db, "fill", token, fn) };
    const gate = d.hold;
    const hold = gate && (() => gate({ root, db, git: d.git, cfg, limits: d.limits }));
    await runFill({ git: d.git, db, now: d.now, lease, limits: d.limits, work, background: cfg.history.background, backgroundLock }, { stopping: () => stopping, onStep: d.onStep, hold });
  } finally {
    // git stopped and waited for: a filler leaves no reader behind.
    await work.close?.();
    stop();
    if (lock) {
      const held = lock as DatabaseSync;
      quietly(() => release(held, "background", token));
      quietly(() => held.close());
    }
  }
}

/**
 * Starts History's fill for `root` by the mode: `off` starts nothing; `spawn` the detached filler;
 * `complete` fills in-process until there is no work, without renicing the server or taking its
 * SIGTERM, asking the root's gate before each step when a fill controller holds one.
 */
export async function startFill(
  root: string,
  {
    mode = fillMode(),
    take = [],
    onStep,
    spawn = spawnFiller,
    fill = historyFill,
  }: {
    mode?: FillMode;
    take?: Take[];
    /** In-process only: called after each transaction the fill writes. */
    onStep?: () => void;
    spawn?: (root: string, take: Take[]) => unknown;
    fill?: (root: string, d?: Partial<BinDeps>) => Promise<number>;
  } = {},
): Promise<"not started" | "spawned" | "complete"> {
  if (mode === "off") return "not started";
  if (mode === "spawn") {
    spawn(root, take);
    return "spawned";
  }
  await fill(root, { nice: () => {}, onTerm: () => {}, take, onStep, hold: gates.get(root) });
  return "complete";
}
