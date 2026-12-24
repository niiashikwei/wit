/**
 * How History's progress reaches the page (DATA-15): a bus this process's changes to a root's
 * History are told on (a head move ingest marked, each transaction of an in-process fill), and the
 * signal `event: history` carries, read without writing anything.
 */
import type { DatabaseSync } from "node:sqlite";
import { inputsVersion } from "../analyze/history/inputs.ts";
import { horizonProgress } from "../analyze/history/readiness.ts";
import { historyPath } from "../core/history.ts";
import { readHistory } from "../core/historyAccess.ts";
import { LIMITS, type Limits } from "../core/limits.ts";
import { getMeta } from "../core/store.ts";

/** Main-store meta key: the HEAD, main-branch tip and refs hash History was last told about. */
export const HEAD_KEY = "history:head";

const listeners = new Set<(root: string) => void>();

/** Hears of each change to a root's History made in this process (a head move marked, an in-process fill's transaction); returns how to stop. */
export function onHistory(fn: (root: string) => void): () => void {
  listeners.add(fn);
  return () => void listeners.delete(fn);
}
/** Tells History's listeners that `root`'s History changed. */
export function emitHistory(root: string): void {
  for (const fn of listeners) fn(root);
}

/** The head History was last told of: HEAD, the main branch's tip as ingest left it, the refs hash. */
export type HeadMark = { sha: string; main: string | null; refsHash: string };
/** What `event: history` carries: whole-horizon progress, what the overlay reads, the head, how far the fold reached. */
export type HistorySignal = { filled: number; total: number; inputs_version: string; head: HeadMark | null; folded_pos: number | null };

/**
 * `root`'s history signal, read without writing anything: `{filled, total}` is whole-horizon
 * progress, `head` the move History was last told of, `folded_pos` how far the fold reached, and
 * `inputs_version` what the overlay reads (`inputsVersion`), which moves when it does. A history.db no filler has built, or one
 * that can't be read, reads as nothing yet.
 */
export function historySignal(root: string, store: DatabaseSync, { path = historyPath(root), limits = LIMITS }: { path?: string | null; limits?: Readonly<Limits> } = {}): HistorySignal {
  const mark = getMeta(store, HEAD_KEY);
  const out: HistorySignal = { filled: 0, total: 0, inputs_version: inputsVersion(store, null), head: mark ? (JSON.parse(mark) as HeadMark) : null, folded_pos: null };
  try {
    return (
      readHistory(
        root,
        (db) => {
          const folded = getMeta(db, "folded_pos");
          return {
            ...out,
            ...horizonProgress(db, limits),
            inputs_version: inputsVersion(store, db),
            folded_pos: folded === null ? null : Number(folded),
          };
        },
        { path },
      ) ?? out
    );
  } catch {
    // Built, but a table it reads is missing or damaged: nothing yet, until the filler mends it.
    return out;
  }
}
