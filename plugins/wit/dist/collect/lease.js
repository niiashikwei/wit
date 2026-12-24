/**
 * The filler's lease (DATA-15): one filler per repo across `wit serve` and every MCP process. It is a
 * row in history.db's `lease` table (never in the main store, so a fill can't invalidate storeMemo),
 * holding the filler's pid, start time, host id, token and a counter its 2 s timer bumps. A reader
 * takes it over only from a holder whose pid is gone on this host (ESRCH), or whose counter stood
 * still for 120 s on the reader's own monotonic clock (then stops it); the takeover is a
 * compare-and-swap inside `begin immediate`, and every filler write first checks the token is its own.
 * The machine-wide `background.lock` is a lease with the same rules, in a small file of its own.
 */
import { randomUUID } from "node:crypto";
import { chmodSync, existsSync, mkdirSync } from "node:fs";
import { hostname } from "node:os";
import { dirname, join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { leaseTable } from "../core/history.js";
import { witHome } from "../core/paths.js";

                         
              
                                                       
                  
               
                
                  
 

/** What a reader can do about a process on its own host: see whether it is alive, and stop it. */
                        
                              
                                           
                          
 

/** How often a holder bumps its counter. */
export const BEAT_MS = 2_000;
/** How long a counter may stand still, on the reader's clock, before its holder is taken to be stuck. */
export const STUCK_MS = 120_000;
/** How long a stop waits for the process to exit. */
const STOP_WAIT_MS = 10_000;

/**
 * What a reader has seen of each holder's counter, and when on its own monotonic clock
 * (`performance.now`): a counter that moved starts its 120 s again.
 */
                                                                

/** This process as a lease holder, with a fresh token. */
export function self()         {
  return { pid: process.pid, started: Math.round(performance.timeOrigin), host: hostname(), token: randomUUID(), counter: 0 };
}

const sleeper = new Int32Array(new SharedArrayBuffer(4));

/** The processes of this host, as the OS sees them. */
export const PROCS        = {
  alive(pid) {
    try {
      process.kill(pid, 0);
      return true;
    } catch (e) {
      // EPERM: it exists, it just isn't ours to signal.
      return (e                         ).code === "EPERM";
    }
  },
  stop(pid) {
    try {
      process.kill(pid, "SIGTERM");
    } catch {
      return;
    }
    const end = performance.now() + STOP_WAIT_MS;
    while (PROCS.alive(pid) && performance.now() < end) Atomics.wait(sleeper, 0, 0, 20);
  },
};

const read = (db              , name        ) =>
  db.prepare("select pid, started, host_id as host, token, counter from lease where name = ?").get(name)                      ;

/**
 * The holder of the lease `name`, if any, in a database that may have no lease table yet (a
 * history.db only a server, MCP or ingest has opened).
 */
export function holderOf(db              , name        )                     {
  return db.prepare("select 1 from sqlite_master where type = 'table' and name = 'lease'").get() ? read(db, name) : undefined;
}

/** Whether a filler is reading now: the fill lease has a holder, on another host or alive on this one (`host`). */
export function fillReading(db              , procs        = PROCS, host = hostname())          {
  const h = holderOf(db, "fill");
  return !!h && (h.host !== host || procs.alive(h.pid));
}

/** Whether `h` may be taken over by a reader on `me`'s host: gone from this host, or stuck by the reader's clock. */
export function stale(h        , me                      , seen      , now        , procs       )                          {
  if (h.host === me.host && !procs.alive(h.pid)) return "dead";
  const s = seen.get(h.token);
  if (!s || s.counter !== h.counter) {
    seen.set(h.token, { counter: h.counter, at: now });
    return null;
  }
  return now - s.at >= STUCK_MS ? "stuck" : null;
}

/** Runs `fn` inside `begin immediate`, committing what it did, rolling back if it throws. */
function immediate   (db              , fn         )    {
  db.exec("begin immediate");
  try {
    const out = fn();
    db.exec("commit");
    return out;
  } catch (e) {
    db.exec("rollback");
    throw e;
  }
}

/**
 * Takes the lease `name` for `me` when it is free, already `me`'s, or stale; says whether `me` holds
 * it. A stuck holder on this host is stopped once the swap has committed, so its next write finds the
 * token changed and writes nothing.
 */
export function acquire(db              , name        , me        , { procs, now, seen }                                           )          {
  const taken = immediate(db, () => {
    const h = read(db, name);
    if (!h) {
      db.prepare("insert into lease (name, pid, started, host_id, token, counter) values (?, ?, ?, ?, ?, ?)").run(name, me.pid, me.started, me.host, me.token, me.counter);
      return { held: true, stop: null };
    }
    if (h.token === me.token) return { held: true, stop: null };
    const why = stale(h, me, seen, now, procs);
    if (!why) return { held: false, stop: null };
    const swap = db
      .prepare("update lease set pid = ?, started = ?, host_id = ?, token = ?, counter = ? where name = ? and token = ? and counter = ?")
      .run(me.pid, me.started, me.host, me.token, me.counter, name, h.token, h.counter);
    return { held: swap.changes === 1, stop: why === "stuck" && h.host === me.host ? h.pid : null };
  });
  if (taken.stop !== null) procs.stop(taken.stop);
  return taken.held;
}

/** A filler write: one `begin immediate` transaction that first checks the lease is still `token`'s, and writes nothing when it isn't. */
export function write(db              , name        , token        , fn            )          {
  return immediate(db, () => {
    if (!holds(db, name, token)) return false;
    fn();
    return true;
  });
}

/** The timer's bump, outside any filler transaction; false once the lease is someone else's. */
export function beat(db              , name        , token        )          {
  return db.prepare("update lease set counter = counter + 1 where name = ? and token = ?").run(name, token).changes === 1;
}

/** Whether the lease `name` is still `token`'s. */
export function holds(db              , name        , token        )          {
  return read(db, name)?.token === token;
}

/** Gives the lease up, if it is still `token`'s. */
export function release(db              , name        , token        )       {
  db.prepare("delete from lease where name = ? and token = ?").run(name, token);
}

/** Calls `fn` every `every` ms until stopped, without keeping the process alive. */
export function keepAlive(fn            , every = BEAT_MS)             {
  const t = setInterval(fn, every);
  t.unref();
  return () => clearInterval(t);
}

/** Where the machine-wide background.lock is kept. */
export const lockPath = () => join(witHome(), "background.lock");

/** background.lock's holder, read without making or changing the file; none when it isn't there or can't be read (the filler then says why). */
export function lockHolder(path        )                     {
  if (!existsSync(path)) return undefined;
  try {
    const db = new DatabaseSync(path, { readOnly: true });
    try {
      return holderOf(db, "background");
    } finally {
      db.close();
    }
  } catch {
    return undefined;
  }
}

/** The machine-wide lock file (`background.lock`): a lease table of its own, made only you can read. */
export function openLock(path        )               {
  mkdirSync(dirname(path), { recursive: true, mode: 0o700 });
  const db = new DatabaseSync(path);
  db.exec(`pragma busy_timeout = 5000; ${leaseTable(["background"])}`);
  chmodSync(path, 0o600);
  return db;
}
