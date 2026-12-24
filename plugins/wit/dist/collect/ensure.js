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
                                                
import {               historyPath, openHistory } from "../core/history.js";
import { addRequest } from "../core/historyAccess.js";
import { getMeta, setMeta } from "../core/store.js";
import {                fillMode, workLeft } from "./fill.js";
import { failuresPath, mayStart, readRecord } from "./fillBlocked.js";
import { startFill,           } from "./filler.js";
                                     
import {              headSha, runGit } from "./gitrun.js";
import {              holderOf, lockHolder, lockPath, PROCS,                        stale } from "./lease.js";
import { emitHistory, HEAD_KEY,               } from "./signal.js";

/** What ensureFiller did: started the filler (`spawned`, or `filling` in-process), or why it started none. */
                                                                                                                                                              

/** How long a filler just started is given to take its lease before another may be started. */
export const START_GRACE_MS = 10_000;

                             
                 
                                                   
                      
                                                                                                                  
                             
                                       
                      
                                                           
                    
                                                                      
                      
               
               
                                
                   
                                                                      
                            
                                                                         
                                            
 

/** What this process has seen of each root: lease counters (on its clock), when it last started a filler, the in-process fill running. */
const roots = new Map                                                                   ();
const watched = (root        ) => roots.get(root) ?? roots.set(root, { seen: new Map() }).get(root) ;

/** Settles once the in-process fill running for `root`, if any, has ended. */
export function settled(root        )                {
  return roots.get(root)?.running ?? Promise.resolve();
}

function defaults(root        , mode          , path               )                                 {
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
export function ensureFiller(root        , over                                                      )          {
  const mode = over.mode ?? fillMode();
  if (mode === "off") return "not started";
  const w = watched(root);
  if (w.running) return "running";
  const d             = { ...defaults(root, mode, over.path === undefined ? historyPath(root) : over.path), ...over };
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
function need(d            , seen      )                   {
  if (d.path !== null && !existsSync(d.path)) return [];
  let h                 = null;
  try {
    h = d.open();
  } catch {
    // Damaged: the filler's own open sets it aside and starts again.
  }
  if (!h) return [];
  try {
    if (h.state === "newer") return "newer";
    const take         = [];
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
function free(h                    , d            , seen      , take        )          {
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
  store              ,
  root        ,
  {
    run,
    refs,
    path = historyPath(root),
    open = () => openHistory(root, { path }),
    now = Date.now,
  }                                                                                                           ,
)                 {
  if (!refs) return null;
  const sha = headSha(run, root);
  if (sha === null) return null;
  const mark = JSON.stringify({ sha, main: getMeta(store, "git:head"), refsHash: refs.hash }                   );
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
  store              ,
  root        ,
  { run, refs, ...over }                                                                                           ,
)       {
  const mode = over.mode ?? fillMode();
  if (mode === "off") return;
  if (noteHead(store, root, { run, refs, path: over.path, open: over.open, now: over.now }) === null) return;
  try {
    ensureFiller(root, { head: () => headSha(run, root), ...over, mode });
  } catch {
    // history.db's lease or requests couldn't be read (busy, a table damaged): the next read tries again.
  }
}
