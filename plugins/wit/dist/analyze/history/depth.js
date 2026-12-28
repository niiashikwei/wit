/**
 * History's depth answers (2.15), wit_evolution_page's `seesoft` and `multiples` details.
 *
 * Seesoft (ARCH-46): each line of the files in focus at `at`, by the commit that last changed it, read
 * from `line_age` (the fold's runs, git blame's by the histogram diff), with an As-table twin and, for
 * one file, each function's changes in (A, at] from `symbol_changes`. Figures only, never a line. A focus is
 * read by focus.ts as the Map writes it: `path#name` is the first function of that name, `path#Owner.name` the
 * first that owner has, the owner being ARCH-9's (the type alone, as the Map names it) or History's (DATA-15's,
 * every enclosing type and named function).
 *
 * Small multiples (ARCH-47): one state per minor release inside A..B, the latest MULTIPLES_MAX.
 */
                                                
import { parseFocus } from "../focus.js";
import { fileRowsAt, symbolsAt } from "./fold.js";
                                             
                                           
import {                scanKey, scanOf } from "./scans.js";

/** Seesoft's most bytes (PERF-8's Payloads row), the frame and range echo included. */
export const SEESOFT_MAX = 64 * 1024;
/** Room kept for the frame and range echo around the Seesoft answer. */
const ECHO_ROOM = 4 * 1024;
/** The most runs a file keeps: past them, neighbouring runs merge (the newest age kept). */
export const SEESOFT_RUNS = 200;
/** The most changes listed per function: past them, the oldest are counted as `earlier`. */
export const FN_CHANGES = 20;
/** The most minor releases small multiples draws. */
export const MULTIPLES_MAX = 12;

/** One function's change in the range: the commit, its lines added and deleted, and its ranges (figures). */
                                                                                               
                                                                                                                                                                 
                       
                
                                                                                                   
                                             
                                                                            
                                                            
                                         
                                                                                                   
                                                                                   
                                                                           
                                
                                             
                                                  
                  
  

const sha12 = (db              ) => {
  const get = db.prepare("select sha from commits_pos where pos = ?");
  return (pos        ) => (get.get(pos)                   ).sha.slice(0, 12);
};
/** Whether `path` is in focus: the file itself, or under the folder or module named. */
const under = (path        , focus        ) => path === focus || path.startsWith(`${focus.replace(/\/$/, "")}/`);

/** The Seesoft answer for `focus` at `at` (the range starting at `from`), fitted to SEESOFT_MAX. */
export function seesoftOf(db              , { from, at }                              , focus        )          {
  // A focus focus.ts can't read (a `..` part) names no file.
  const { path: file, fn } = parseFocus(focus) ?? { path: focus, fn: null };
  const rows = fileRowsAt(db, at)
    .filter((f) => under(f.path, file))
    .sort((x, y) => x.path.localeCompare(y.path));
  const age = db.prepare("select runs from line_age where lineage = ? and pos_b <= ? order by pos_b desc limit 1");
  const files                   = [];
  const ids           = [];
  for (const f of rows) {
    const row = age.get(f.id, at)                                ;
    const runs = row ? (JSON.parse(row.runs)         ) : [];
    if (runs.length) (files.push({ path: f.path, runs }), ids.push(f.id));
  }
  const sha = sha12(db);
  const first = (db.prepare("select min(pos_b) as p from line_age").get()                        ).p;
  const one = files.length === 1 && files[0] .path === file;
  const s          = {
    focus,
    floor: first ? { pos: first, sha: sha(first) } : null,
    commits: [],
    files,
    table: [],
    functions: one ? functionsOf(db, { from, at }, ids[0] , file, fn, sha) : null,
    more: { files: 0, functions: 0 },
    coarse: false,
  };
  return fitSeesoft(withAges(s, from, sha));
}

/** The commits the lines' ages name, and the As-table twin, from the files' runs. */
function withAges(s         , from        , sha                         )          {
  const ages = [...new Set(s.files.flatMap((f) => f.runs.map((r) => r[1])))].sort((a, b) => a - b);
  const table = s.files.map((f) => {
    const newest = Math.max(...f.runs.map((r) => r[1]));
    return { path: f.path, lines: f.runs.reduce((n, r) => n + r[0], 0), inRange: f.runs.reduce((n, r) => n + (r[1] > from ? r[0] : 0), 0), newest: sha(newest) };
  });
  return { ...s, commits: ages.map((pos) => ({ pos, sha: sha(pos), inRange: pos > from })), table };
}

                                                 

/** A file's functions at `at` (the first `fn` names, when it names one), each with its changes in (from, at]. */
function functionsOf(db              , { from, at }                              , file        , path        , fn           , sha                         )              {
  const key = scanKey(path) ;
  const spans = db.prepare("select symbol_lineage as lineage, blob_id as blob, fn_idx as idx from symbol_spans where symbol_lineage = ? and from_pos <= ? and (to_pos is null or to_pos > ?)");
  // A dead lineage's row keeps no ranges (null): read as JSON null.
  const changes = db.prepare("select pos, added, deleted, coalesce(ranges, 'null') as ranges from symbol_changes where symbol_lineage = ? and pos > ? and pos <= ? order by pos desc");
  // Each blob's scan read once.
  const blobs = new Map                  ();
  const blobOf = (id        ) => {
    if (!blobs.has(id)) blobs.set(id, scanOf(db, id, key)            );
    return blobs.get(id) ;
  };
  const all = symbolsAt(db, at)
    .filter((y) => y.file === file)
    .map((y) => {
      const span = spans.get(y.lineage, at, at)                                 ;
      return { y, f: blobOf(span.blob).functions[span.idx]  };
    })
    .sort((x, y) => x.f.startLine - y.f.startLine);
  const picked = fn === null ? all : all.filter(({ y, f }) => y.name === fn.name && (fn.owner === null || fn.owner === y.owner || fn.owner === f.type)).slice(0, 1);
  return picked.map(({ y, f }) => {
    const list = (changes.all(y.lineage, from, at)                                                                     ).map((c) => ({
      sha: sha(c.pos),
      added: c.added,
      deleted: c.deleted,
      ranges: JSON.parse(c.ranges)                  ,
    }));
    const sum = (k                     ) => list.reduce((n, c) => n + c[k], 0);
    return { name: y.name, owner: y.owner, start: f.startLine, end: f.endLine, added: sum("added"), deleted: sum("deleted"), changes: list.slice(0, FN_CHANGES), earlier: Math.max(0, list.length - FN_CHANGES) };
  });
}

/** Merges neighbouring runs in pairs until at most SEESOFT_RUNS are left, the newer age kept; runs of one age join. */
function coarsen(runs       )        {
  let out = runs;
  while (out.length > SEESOFT_RUNS) {
    const next        = [];
    for (let i = 0; i < out.length; i += 2) {
      const [a, b] = [out[i] , out[i + 1]];
      const run      = b ? [a[0] + b[0], Math.max(a[1], b[1])] : a;
      const last = next.at(-1);
      if (last && last[1] === run[1]) last[0] += run[0];
      else next.push([...run]       );
    }
    out = next;
  }
  return out;
}

const size = (v         ) => Buffer.byteLength(JSON.stringify(v)) + 1;

/**
 * Fits Seesoft to SEESOFT_MAX (with room for the frame and range): each file's runs past SEESOFT_RUNS
 * merge, then files (with their twin rows) and then functions are cut from the end and counted in `more`;
 * the commits listed are those the kept lines name.
 */
export function fitSeesoft(s         )          {
  const coarse = s.files.some((f) => f.runs.length > SEESOFT_RUNS);
  const files = s.files.map((f) => ({ path: f.path, runs: coarsen(f.runs) }));
  let room = SEESOFT_MAX - ECHO_ROOM - size({ ...s, files: [], table: [], functions: s.functions && [] });
  let n = 0;
  for (const [i, f] of files.entries()) {
    const cost = size(f) + size(s.table[i]);
    if (cost > room) break;
    room -= cost;
    n++;
  }
  let k = 0;
  for (const fn of s.functions ?? []) {
    const cost = size(fn);
    if (cost > room) break;
    room -= cost;
    k++;
  }
  const kept = files.slice(0, n);
  const ages = new Set(kept.flatMap((f) => f.runs.map((r) => r[1])));
  return {
    ...s,
    commits: s.commits.filter((c) => ages.has(c.pos)),
    files: kept,
    table: s.table.slice(0, n),
    functions: s.functions && s.functions.slice(0, k),
    more: { files: s.files.length - n, functions: (s.functions?.length ?? 0) - k },
    coarse: s.coarse || coarse,
  };
}

/** One minor release's state in small multiples. */
                                                                         

/** The latest MULTIPLES_MAX minor releases, oldest first, each with its state; the rest counted as `earlier`. */
export function multiplesOf   (minors                                            , state                      )                                                {
  const latest = minors.slice(-MULTIPLES_MAX);
  return { multiples: latest.map((m) => ({ name: m.name, tag: m.end.tag , pos: m.end.pos, ...state(m.end) })), earlier: minors.length - latest.length };
}
