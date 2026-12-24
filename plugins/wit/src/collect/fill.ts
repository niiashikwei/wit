/**
 * The History filler (DATA-15). Every blob read and fold happens here, never in the server or MCP:
 * they only write requests to history.db and read its rows. `fillStep` does one bounded piece of
 * work, chosen by the fill order, and writes it in one lease-checked transaction; the bin and the
 * in-process modes are thin shells around it.
 */
import type { DatabaseSync } from "node:sqlite";
import { env } from "../core/paths.ts";
import type { Limits } from "../core/limits.ts";
import { getMeta, setMeta } from "../core/store.ts";
import type { GitRun } from "./gitrun.ts";

/**
 * How History fills, from WIT_HISTORY_FILL: `off` (no fill and no spawn; the unit tests' setting),
 * `complete` (fillStep in-process until no work is left; e2e and `npm run sim`), else `spawn`, the
 * detached `history-fill` that production starts. Partial fills are the controller's, never a value.
 */
export type FillMode = "off" | "complete" | "spawn";
export function fillMode(value = env("HISTORY_FILL") ?? ""): FillMode {
  return value === "off" || value === "complete" ? value : "spawn";
}

/** The fill order's steps: requests first (priority, then range intents), new commits, tags, then everything else. */
export type JobKind = "priority" | "intent" | "head moved" | "tags" | "background";
/** Tier 0 reads no blob content; Tier 2 folds blobs. */
export type Tier = 0 | 2;
export interface Job {
  kind: JobKind;
  tier: Tier;
  /** The requests it completes. */
  ids: number[];
  /** The first request's payload (a range, a flag, its source); for range-less intents whether any asks for the repo; for tags the refs hash it fills to. */
  payload: Record<string, unknown>;
}
/** One bounded piece of a job: its writes, made with the job's completion (when done) in one lease-checked transaction. */
export interface Chunk {
  done: boolean;
  write?: () => void;
  /** Settles when the work can go on (a streaming git read has more): the fill waits for it, letting timers run, before the next step. */
  wait?: Promise<void>;
}
/** The work itself, injected: slice 3's metadata pass, slice 4's Tier 0 and slice 6's fold plug in here. */
export interface Work {
  /** Does one bounded piece of `job` (its git reads outside any transaction) and returns its writes. */
  run(job: Job, ctx: { git: GitRun; limits: Limits; now: number }): Chunk;
  /** The refs hash as git gives it now, or null when it can't: tags are filled again when it changes. */
  refs(): string | null;
  /** Stops what the work has running (a git stream) once the fill ends, and waits for it. */
  close?(): Promise<void>;
}
/** The filler's lease, bound to its token: a write is one transaction that writes nothing once the lease is lost. */
export interface Lease {
  write(fn: () => void): boolean;
}
export interface FillDeps {
  git: GitRun;
  db: DatabaseSync;
  now: () => number;
  lease: Lease;
  limits: Limits;
  work: Work;
  /** wit.json's history.background: false keeps the whole-history step at Tier 0. */
  background: boolean;
  /** Takes (or says it holds) the machine-wide background.lock, which only the whole-history step needs. */
  backgroundLock: () => boolean;
}
export interface FillState {
  steps: number;
}
export type Stop = "no work" | "lease lost" | "background busy" | "stopping";
export interface StepResult {
  state: FillState;
  job: Job | null;
  stop?: Stop;
  /** The piece's wait, when it asked for one. */
  wait?: Promise<void>;
}

/** The meta flag that says the repo has Tier 2 intent: steps 2 to 4 fold blobs once it is set. */
export const INTENT = "intent";
/** Whether the repo's Tier 2 intent is set. */
export const hasIntent = (db: DatabaseSync): boolean => getMeta(db, INTENT) === "1";
const TAGS_REFS = "tags_refs";
const TAGS_TIER = "tags_tier";
const BACKGROUND_TIER = "background_tier";

type Request = { id: number; kind: string; payload: Record<string, unknown> };

const parse = (text: string | null): Record<string, unknown> => {
  try {
    const v = JSON.parse(text ?? "null");
    return v && typeof v === "object" && !Array.isArray(v) ? v : {};
  } catch {
    return {};
  }
};
const tierOf = (meta: string | null) => (meta === null ? -1 : Number(meta));
/** The tier steps 2 to 4 read at: Tier 2 once the repo's intent is set. */
const intentTier = (db: DatabaseSync): Tier => (hasIntent(db) ? 2 : 0);
/** The tier the whole-history step is owed: the intent's, or Tier 0 with history.background off. */
const wholeTier = (db: DatabaseSync, background: boolean): Tier => (background ? intentTier(db) : 0);

/** The next job by the fill order, or why there is none. */
function next(d: FillDeps): Job | Stop {
  const requests = (d.db.prepare("select id, kind, payload from history_requests order by id").all() as { id: number; kind: string; payload: string | null }[]).map(
    (r): Request => ({ id: r.id, kind: r.kind, payload: parse(r.payload) }),
  );
  const job = (kind: JobKind, tier: Tier, of: Request[]): Job => ({ kind, tier, ids: of.map((r) => r.id), payload: of[0]!.payload });
  const priority = requests.filter((r) => r.kind === "priority").sort((a, b) => Number(b.payload.source === "page") - Number(a.payload.source === "page"));
  if (priority.length) return job("priority", 2, priority.slice(0, 1));
  const intents = requests.filter((r) => r.kind === "intent");
  const ranged = intents.find((r) => r.payload.range);
  if (ranged) return job("intent", 2, [ranged]);
  // Range-less intents are one job: it asks for the repo when any of them does.
  if (intents.length) return { ...job("intent", 2, intents), payload: { repo: intents.some((r) => r.payload.repo) } };
  const tier = intentTier(d.db);
  const moved = requests.filter((r) => r.kind === "head moved");
  if (moved.length) return job("head moved", tier, moved);
  const refs = d.work.refs();
  if (refs !== null && (getMeta(d.db, TAGS_REFS) !== refs || tierOf(getMeta(d.db, TAGS_TIER)) < tier)) return { kind: "tags", tier, ids: [], payload: { refs } };
  const whole = wholeTier(d.db, d.background);
  if (tierOf(getMeta(d.db, BACKGROUND_TIER)) >= whole) return "no work";
  return d.backgroundLock() ? { kind: "background", tier: whole, ids: [], payload: {} } : "background busy";
}

/**
 * What a filler has left here that can be seen without git: a pending request (an unconsumed
 * priority, head moved or intent row), else the whole-history step short of the tier it is owed
 * (Tier 2 once the repo's intent is set and history.background is on, else Tier 0), else nothing.
 * Tags are left out: a refs hash that moved is a head-moved request.
 */
export function workLeft(db: DatabaseSync, background: boolean): "requests" | "background" | null {
  if (db.prepare("select 1 from history_requests limit 1").get()) return "requests";
  return tierOf(getMeta(db, BACKGROUND_TIER)) < wholeTier(db, background) ? "background" : null;
}

/** What completing `job` writes, inside the transaction of its last piece. */
function complete(db: DatabaseSync, job: Job): void {
  for (const id of job.ids) db.prepare("delete from history_requests where id = ?").run(id);
  if (job.kind === "intent" && job.payload.repo) setMeta(db, INTENT, "1");
  if (job.kind === "tags") {
    setMeta(db, TAGS_REFS, String(job.payload.refs));
    setMeta(db, TAGS_TIER, String(job.tier));
  }
  if (job.kind === "background") setMeta(db, BACKGROUND_TIER, String(job.tier));
}

/**
 * One bounded piece of History's fill: the next job by the fill order (priority requests, the
 * page's before MCP's; range intents; new commits after HEAD moved; tags; then everything else),
 * at Tier 0 until the repo's intent is recorded, its piece written with the job's completion in one
 * lease-checked transaction. A repo-only intent is no work: completing it sets the flag.
 */
export function fillStep(state: FillState, d: FillDeps): StepResult {
  const job = next(d);
  if (typeof job === "string") return { state, job: null, stop: job };
  const repoOnly = job.kind === "intent" && !job.payload.range;
  const chunk: Chunk = repoOnly ? { done: true } : d.work.run(job, { git: d.git, limits: d.limits, now: d.now() });
  const wrote = d.lease.write(() => {
    chunk.write?.();
    if (chunk.done) complete(d.db, job);
  });
  if (!wrote) return { state, job: null, stop: "lease lost" };
  return { state: { steps: state.steps + 1 }, job, ...(chunk.wait ? { wait: chunk.wait } : {}) };
}

/**
 * Steps until there is no work or it is told to stop, yielding between steps so timers (the lease's
 * beat, a SIGTERM) run, waiting when a piece asks, and calling `onStep` after each step it writes. A
 * `hold` (a fill controller's gate) is asked before each step and waited on: false stops the fill.
 */
export async function runFill(
  d: FillDeps,
  {
    stopping = () => false,
    pause = () => new Promise<void>((r) => setImmediate(r)),
    onStep = () => {},
    hold,
  }: { stopping?: () => boolean; pause?: () => Promise<void>; onStep?: () => void; hold?: () => Promise<boolean> } = {},
): Promise<{ steps: number; stop: Stop }> {
  let state: FillState = { steps: 0 };
  for (;;) {
    if (stopping() || (hold && !(await hold()))) return { steps: state.steps, stop: "stopping" };
    const r = fillStep(state, d);
    if (r.stop) return { steps: state.steps, stop: r.stop };
    state = r.state;
    // Each step is one transaction written: whoever watches the fill hears of it.
    onStep();
    if (r.wait) await r.wait;
    await pause();
  }
}
