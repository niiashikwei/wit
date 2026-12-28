/**
 * Replay TDD's runs (PRAC-31, §3, §7): history.db's `replay_runs`, outside HISTORY_VERSION, one row per
 * commit, command hash and lockfile hash (the cache key). The runner alone inserts and updates them;
 * every write takes the next `seq`, which inputs_version reads, so a run's start and end each move
 * what the overlay reads. Fork-point step 1 deletes the rows of commits that left the chain (FORK).
 */
import type { DatabaseSync } from "node:sqlite";

export type RunKey = { sha: string; commandHash: string; lockfileHash: string };
/** Running until it ends: done (with a verdict), cancelled, or failed (the runner itself broke, or its process died). */
export type RunState = "running" | "done" | "cancelled" | "failed";
/** A run as kept: its verdict and counts once done (tdd-replay.ts's verdicts), its times in ms. */
export type ReplayRun = RunKey & {
  verdict: string | null;
  red: number | null;
  green: number | null;
  tests: number | null;
  startedAt: number;
  endedAt: number | null;
  state: RunState;
  seq: number;
};
/** How a run ended. */
export type RunEnd = { state: Exclude<RunState, "running">; verdict?: string; red?: number; green?: number; tests?: number };

const COLS = `sha, command_hash as commandHash, lockfile_hash as lockfileHash, verdict, red, green, tests, started_at as startedAt, ended_at as endedAt, state, seq`;
const KEY = "sha = ? and command_hash = ? and lockfile_hash = ?";
const NEXT = "(select coalesce(max(seq), 0) + 1 from replay_runs)";
const keyOf = (k: RunKey) => [k.sha, k.commandHash, k.lockfileHash];
/** A row as a plain object (SQLite's have no prototype), or null. */
const row = (r: unknown): ReplayRun | null => (r ? { ...(r as ReplayRun) } : null);

/** The run of a key, or null. */
export function runOf(db: DatabaseSync, k: RunKey): ReplayRun | null {
  return row(db.prepare(`select ${COLS} from replay_runs where ${KEY}`).get(...keyOf(k)));
}

/** Starts a run of the key, replacing any earlier one of it. */
export function startRun(db: DatabaseSync, k: RunKey, at: number): ReplayRun {
  db.prepare(`insert or replace into replay_runs (sha, command_hash, lockfile_hash, verdict, red, green, tests, started_at, ended_at, state, seq) values (?, ?, ?, null, null, null, null, ?, null, 'running', ${NEXT})`).run(...keyOf(k), at);
  return runOf(db, k)!;
}

/** Ends the key's run. */
export function endRun(db: DatabaseSync, k: RunKey, end: RunEnd, at: number): ReplayRun {
  db.prepare(`update replay_runs set state = ?, verdict = ?, red = ?, green = ?, tests = ?, ended_at = ?, seq = ${NEXT} where ${KEY}`).run(
    end.state, end.verdict ?? null, end.red ?? null, end.green ?? null, end.tests ?? null, at, ...keyOf(k),
  );
  return runOf(db, k)!;
}

/** A commit's newest run, whatever its command and lockfile. */
export function newestRun(db: DatabaseSync, sha: string): ReplayRun | null {
  return row(db.prepare(`select ${COLS} from replay_runs where sha = ? order by seq desc limit 1`).get(sha));
}

/** Ends as failed every run still marked running (at startup, when no runner holds the lease); how many. */
export function abandonRuns(db: DatabaseSync, at: number): number {
  return Number(db.prepare(`update replay_runs set state = 'failed', ended_at = ?, seq = ${NEXT} where state = 'running'`).run(at).changes);
}

/** What the overlay reads: per commit on History's line in (from, to], its newest finished run's verdict, by position. */
export function decidedRuns(db: DatabaseSync, from: number, to: number): { pos: number; sha: string; verdict: string }[] {
  return db
    .prepare(
      `select c.pos, r.sha, r.verdict from replay_runs r join commits_pos c on c.sha = r.sha
        where c.pos > ? and c.pos <= ? and r.state = 'done' and r.seq = (select max(seq) from replay_runs x where x.sha = r.sha and x.state = 'done')
        order by c.pos`,
    )
    .all(from, to)
    .map((r) => ({ ...(r as { pos: number; sha: string; verdict: string }) }));
}
