/**
 * How History's progress reaches the page (DATA-15): a bus this process's changes to a root's
 * History are told on (a head move ingest marked, each transaction of an in-process fill), and the
 * signal `event: history` carries, read without writing anything.
 */
                                                
import { inputsVersion } from "../analyze/history/inputs.js";
import { horizonProgress } from "../analyze/history/readiness.js";
import { historyPath } from "../core/history.js";
import { readHistory } from "../core/historyAccess.js";
import { LIMITS,             } from "../core/limits.js";
import { getMeta } from "../core/store.js";

/** Main-store meta key: the HEAD, main-branch tip and refs hash History was last told about. */
export const HEAD_KEY = "history:head";

const listeners = new Set                        ();

/** Hears of each change to a root's History made in this process (a head move marked, an in-process fill's transaction); returns how to stop. */
export function onHistory(fn                        )             {
  listeners.add(fn);
  return () => void listeners.delete(fn);
}
/** Tells History's listeners that `root`'s History changed. */
export function emitHistory(root        )       {
  for (const fn of listeners) fn(root);
}

/** The head History was last told of: HEAD, the main branch's tip as ingest left it, the refs hash. */
                                                                              
/** What `event: history` carries: whole-horizon progress, what the overlay reads, the head, how far the fold reached. */
                                                                                                                                        

/**
 * `root`'s history signal, read without writing anything: `{filled, total}` is whole-horizon
 * progress, `head` the move History was last told of, `folded_pos` how far the fold reached, and
 * `inputs_version` what the overlay reads (`inputsVersion`), which moves when it does. A history.db no filler has built, or one
 * that can't be read, reads as nothing yet.
 */
export function historySignal(root        , store              , { path = historyPath(root), limits = LIMITS }                                                      = {})                {
  const mark = getMeta(store, HEAD_KEY);
  const out                = { filled: 0, total: 0, inputs_version: inputsVersion(store, null), head: mark ? (JSON.parse(mark)            ) : null, folded_pos: null };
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
