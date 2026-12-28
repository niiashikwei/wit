/**
 * Replay TDD's runner (PRAC-31, §7): one run per repository under history.db's `replay` lease (never
 * the filler's, so folding and HEAD-moved requests carry on), its command in two fresh clones under
 * Wit's data home (the parent with the commit's test files laid over it, then the commit), each in its
 * own process group with an allowlisted environment and the working tree's dependencies linked in.
 * Each run is a `replay_runs` row, by commit, command hash and lockfile hash (the cache key); a
 * finished one is the answer until asked again. A run ends done, cancelled or failed; its clones are
 * removed whatever happens, and at the first use in a process (startup) what a dead process left is
 * cleaned up. History is told when a run ends.
 */
import { mkdirSync, rmSync } from "node:fs";
import { hostname } from "node:os";
import { join } from "node:path";
                                                
import { NOT_RUNNABLE } from "../../analyze/tdd-replay.js";
import { runGit } from "../../collect/gitrun.js";
import { acquire, beat, BEAT_MS, holderOf, keepAlive, PROCS, release,            self } from "../../collect/lease.js";
import { emitHistory } from "../../collect/signal.js";
                                                         
import {               historyPath, leaseTable, openHistory } from "../../core/history.js";
import { slug } from "../../core/paths.js";
import { abandonRuns, endRun, newestRun,                              runOf, startRun } from "../../core/replayRuns.js";
import { allowedEnv, gitSandbox, linkDeps,                    } from "../bench/sandbox.js";
import {                prepare } from "./plan.js";
import { outcome, runSide,           } from "./side.js";

/** What a run needs: the process runner, where clones go, Wit's environment (to allowlist from), the clock, and how often it bumps its lease (BEAT_MS). */
                                                                                                                           

/** What the dialog shows before and during a run. */
                                                                                                                                                                                    

const NAME = "replay";
/** The runs in flight in this process, by root: how to stop each. */
const live = new Map                         ();
/** The roots this process has cleaned up after (startup's prune). */
const pruned = new Set        ();
/** What this process has seen of other holders' counters (the lease's staleness rule). */
const seen       = new Map();

/** history.db for a replay, its lease table made; `Refused: …` when it can't be written. */
function historyFor(root        )          {
  const h = openHistory(root);
  if (!h) throw new Error("Refused: History's file can't be written now: try again in a moment");
  if (h.state === "newer") throw new Error("Refused: a newer Wit wrote History's file");
  h.db.exec(leaseTable(["fill", "replay"]));
  return h;
}
/** Closes a history.db connection, unless it is the process's in-memory one. */
const done = (root        , h         ) => {
  if (historyPath(root) !== null) h.db.close();
};

/** Where `root`'s clones go. */
const folderOf = (root        , d            ) => join(d.base, slug(root));

/** What a replay of `ref` would run, and the commit's newest run. */
export function replayStatus(root        , ref        , cfg              , d            )               {
  const p = prepare(root, ref, cfg);
  const h = historyFor(root);
  try {
    prune(root, h.db, d);
    return { sha: p.sha, argv: p.plan.argv, argvHash: p.argvHash, folder: folderOf(root, d), timeoutS: cfg.timeoutS, runnable: p.why === null, why: p.why, run: newestRun(h.db, p.sha) };
  } finally {
    done(root, h);
  }
}

/**
 * Starts a replay of `ref`, whose argv the dialog showed as `hash`: `Refused: …` when the argv changed
 * since (wit.json changed in between) or a replay is running here. A finished run of the same key is
 * the answer unless `again`; a commit that can't run records its verdict without running.
 */
export function startReplay(root        , ref        , hash        , cfg              , d            , { again = false }                      = {})                                               {
  const p = prepare(root, ref, cfg);
  if (hash !== p.argvHash) throw new Error("Refused: the replay command changed: read the dialog again");
  const key         = { sha: p.sha, commandHash: p.argvHash, lockfileHash: p.lockfileHash };
  const h = historyFor(root);
  let handed = false;
  try {
    prune(root, h.db, d);
    const cached = runOf(h.db, key);
    if (!again && cached?.state === "done") return { run: cached, done: Promise.resolve(cached) };
    const me = self();
    if (!acquire(h.db, NAME, me, { procs: PROCS, now: performance.now(), seen })) throw new Error("Refused: a replay is already running in this project");
    const run = startRun(h.db, key, d.now());
    const stop = new AbortController();
    live.set(root, stop);
    handed = true;
    return { run, done: finish(root, h, key, me.token, d, () => execute(root, p, cfg, d, stop.signal)) };
  } finally {
    if (!handed) done(root, h);
  }
}

/** Stops `root`'s run in flight, killing its process group; whether there was one. */
export function cancelReplay(root        )          {
  const stop = live.get(root);
  stop?.abort();
  return stop !== undefined;
}

                                        

/** Ends the run with what `work` gave (failed when it threw), then lets go: the lease, the connection, the registry; History is told. */
async function finish(root        , h         , key        , token        , d            , work                    )                     {
  const stopBeat = keepAlive(() => beat(h.db, NAME, token), d.beatMs ?? BEAT_MS);
  try {
    let end     ;
    try {
      end = await work();
    } catch {
      end = { state: "failed" };
    }
    return endRun(h.db, key, end, d.now());
  } finally {
    stopBeat();
    release(h.db, NAME, token);
    live.delete(root);
    done(root, h);
    emitHistory(root);
  }
}

let runs = 0;

/** The run itself: its verdict without running when it can't run, else both sides in their clones, removed after. */
async function execute(root        , p          , cfg              , d            , signal             )               {
  if (p.why !== null) return { state: "done", verdict: p.why, red: 0, green: 0, tests: 0 };
  const name = `${p.sha.slice(0, 12)}-${process.pid}-${++runs}`;
  const dir = join(folderOf(root, d), name);
  const box = gitSandbox(root, folderOf(root, d), d.proc);
  try {
    const overlay = Object.fromEntries(p.plan.files.map((f) => [f, runGit(root, ["show", `${p.sha}:${f}`]).stdout]));
    const clones = [await box.create(p.parent , `${name}/parent`, overlay), await box.create(p.sha, `${name}/commit`, {})];
    if (!clones.every((c) => linkDeps(root, c.dir, p.plan.deps))) return { state: "done", verdict: NOT_RUNNABLE("dependencies differ"), red: 0, green: 0, tests: 0 };
    const o = { timeoutMs: cfg.timeoutS * 1000, env: allowedEnv(d.env, cfg.env), signal };
    const sides         = [];
    for (const [i, c] of clones.entries()) {
      if (signal.aborted) return { state: "cancelled" };
      const out = join(dir, `out-${i}`);
      mkdirSync(out, { recursive: true });
      const s = await runSide(d.proc, p.plan.argv , p.plan.report, c.dir, out, o);
      if (s.cancelled) return { state: "cancelled" };
      if (s.failed) return { state: "done", verdict: NOT_RUNNABLE("the command could not start"), red: 0, green: 0, tests: 0 };
      sides.push(s);
    }
    return { state: "done", ...outcome(sides[0] , sides[1] , p.plan.files) };
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

/**
 * Startup's cleanup, once per root in a process: unless a live process holds the replay lease, the
 * clones a dead run left are removed and its runs still marked running end as failed.
 */
function prune(root        , db              , d            )       {
  if (pruned.has(root)) return;
  pruned.add(root);
  const h = holderOf(db, NAME);
  if (h && h.host === hostname() && PROCS.alive(h.pid)) return;
  rmSync(folderOf(root, d), { recursive: true, force: true });
  abandonRuns(db, d.now());
}

/** Startup's cleanup of `root`, run on its own (status and start run it first too). */
export function pruneReplays(root        , d            )       {
  const h = historyFor(root);
  try {
    prune(root, h.db, d);
  } finally {
    done(root, h);
  }
}
