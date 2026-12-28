/**
 * The metadata pass's git log (DATA-14): its arguments, its records parsed as git streams them, and
 * the read itself, held back while it is far ahead of the writes.
 */
import { MACHINE_LOG } from "./git.js";
                                                           

export const RS = "\x1e";
export const US = "\x1f";
/** Explicit separators, so no config or locale changes how a commit reads. */
const FORMAT = `--format=${RS}%H${US}%P${US}%ct${US}%an${US}%s${US}%b${US}`;
/** git's own default: above it a commit's renames read as deletes and adds. */
const RENAME_LIMIT = 1000;

/** One `--raw` entry: a file's mode, blob and path before and after a commit (zeros when absent). */
                                                                                                                                                                    
                                                                                                                                           

/**
 * `s` as a string of its own. The log's paths and oids are slices of the chunk git streamed, and a slice holds its
 * whole chunk (megabytes) while it lives: one kept past the chunk (interned for the job) is copied first.
 */
export const owned = (s        )         => Buffer.from(s).toString();

/** The `--raw -z` entries after a commit's header. */
function rawEntries(text        )             {
  const t = text.split("\0");
  const out             = [];
  for (let i = 0; i < t.length; i++) {
    const m = /^\n?:(\d{6}) (\d{6}) ([0-9a-f]+) ([0-9a-f]+) ([A-Z])(\d*)$/.exec(t[i] );
    if (!m) continue;
    const two = m[5] === "R" || m[5] === "C";
    const oldPath = t[i + 1] ;
    const newPath = two ? t[i + 2]  : oldPath;
    i += two ? 2 : 1;
    out.push({ status: m[5] , score: m[6] ? Number(m[6]) : null, oldMode: m[1] , newMode: m[2] , oldOid: m[3] , newOid: m[4] , oldPath, newPath });
  }
  return out;
}

/** One commit's record: its header fields up to the body (which may hold the separator), then its entries. */
function record(rec        )                   {
  const end = rec.indexOf(`${US}\0`);
  // The format ends with the separator: a last record with no files has no NUL after it.
  const head = (end < 0 ? rec.replace(/\x1f$/, "") : rec.slice(0, end)).split(US);
  if (head.length < 6 || !/^[0-9a-f]{40,64}$/.test(head[0] )) return null;
  return {
    sha: head[0] ,
    parents: head[1] .split(" ").filter(Boolean),
    at: Number(head[2]) * 1000,
    author: head[3] ,
    subject: head[4] ,
    body: head.slice(5).join(US),
    entries: end < 0 ? [] : rawEntries(rec.slice(end + 2)),
  };
}

/** The whole commits in a stretch of the pass's output, and the unfinished record left over (none once git has ended). */
export function parseRecords(text        , ended         )                                         {
  const cut = ended ? text.length : text.lastIndexOf(RS);
  if (cut <= 0) return { commits: [], rest: text };
  const commits = text.slice(0, cut).split(RS).map(record).filter((c)                 => c !== null);
  return { commits, rest: text.slice(cut) };
}

/** The log of `count` first-parent commits from `revs`, newest first, with each commit's files; `exact`: exact renames only (a partial clone). */
export function logArgs(count        , revs          , exact         )           {
  return ["log", "--first-parent", "-m", `--max-count=${count}`, "--raw", "-z", exact ? "-M100%" : "-M", `-l${RENAME_LIMIT}`, "--no-abbrev", ...MACHINE_LOG, FORMAT, "--end-of-options", ...revs];
}

/** A log read in progress: git's output parsed into commits as it comes. */
                          
                       
                                                           
                     
                                                               
                                                     
                                              
                         
                                                                                             
                               
 

/** Starts git's log; the queue fills as it comes, and git is held back while more than four pieces are queued. */
export function readLog(stream           , root        , args          , piece        )          {
  let rest = "";
  let paused = false;
  let wake             ;
  const r = {
    queue: [],
    ended: null,
    take(n        ) {
      const out = r.queue.splice(0, n);
      if (paused && r.queue.length < piece) {
        paused = false;
        r.handle.resume();
      }
      return out;
    },
  }                      ;
  const arm = () => (r.waiting = new Promise      ((res) => (wake = res)));
  arm();
  const parse = (ended         ) => {
    const p = parseRecords(rest, ended);
    rest = p.rest;
    r.queue.push(...p.commits);
    if (!paused && r.queue.length > 4 * piece) {
      paused = true;
      r.handle.pause();
    }
    const woken = wake;
    arm();
    woken();
  };
  r.handle = stream(root, args, (text) => {
    rest += text;
    parse(false);
  });
  void r.handle.done.then((end) => {
    r.ended = end;
    parse(true);
  });
  return r;
}
