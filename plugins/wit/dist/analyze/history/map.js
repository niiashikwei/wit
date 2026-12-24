/**
 * The Map, Dependencies and Matrix at the playhead (ARCH-29, ARCH-26, §The stage): for a range (A, B] and a playhead C
 * in it, each file's change in (A, C], the outer stroke's states (modified or added: changed; renamed from a path;
 * removed, or moved to a path by a rename: a dashed ghost; not there until later in the range), from Tier 0's spans;
 * the files of A..B that HEAD (B₀) doesn't have, with their bytes (at their latest in the range, up to `cap`), so the
 * layout keeps a place for them over the whole range and never moves while the playhead does; the flags held at C,
 * classified over (A, C] (the "+" pip is introduced, reintroduced or worse there), and those fixed in (A, C], each
 * with its blame, source and AI mark, once the fold holds C; and the range's import edges, each with whether it is
 * there at C (an edge that isn't is ghosted, never dropped). Paths are kept to the Map's universe. Read only.
 */
                                                
import { inUniverse } from "../code/universe.js";
import {                 rangeItems,             } from "./answer.js";
import { fileRowsAt, identities } from "./fold.js";
                                              

/** A file's change in (A, C]; "later" is a file of the range not there yet at C. */
                       
                                                                        
                                                     
                                                  
                          
                       
                                           
                     
                     
                                                   
                                     
                                                                     
                   
  

/** The most edges an answer carries: past it, ghosted ones are left out first, and counted. */
export const MAP_EDGES = 5000;

                                                                                                          
const covers = (s                                 , pos        ) => s.f <= pos && (s.t === null || s.t > pos);

/**
 * The Map at C of (A, B] (`at` is C; `b0` HEAD's position, whose files the page's Map already lays out). `folded`:
 * whether the fold holds C, so its flags can be read; `reading`, whether a filler reads now (bounded blame says so).
 */
export function mapAt(s        , r                                        , opts                                                                       )             {
  const { history } = s;
  const { from: A, to: B, at: C } = r;
  const rows = (history
    .prepare(
      `select p.path, f.lineage, f.from_pos as f, f.to_pos as t, f.blob_id as blob, l.born_pos as born
       from file_spans f join paths p on p.id = f.path_id join lineages l on l.id = f.lineage
       where f.from_pos <= ? and (f.to_pos is null or f.to_pos > ?) order by p.path, f.from_pos`,
    )
    .all(B, A)             ).filter((x) => inUniverse(x.path));
  const byPath = new Map                   ();
  for (const x of rows) (byPath.get(x.path) ?? byPath.set(x.path, []).get(x.path) ).push(x);
  const items = opts.folded === false ? [] : rangeItems(s, { from: A, to: C }, { reading: opts.reading });
  return { changes: changesOf(history, byPath, r), extra: extraOf(history, byPath, r.b0, opts.cap), flags: items.filter((f) => f.class !== "fixed"), fixed: items.filter((f) => f.class === "fixed"), ...edgesOf(history, r, opts.edgeCap ?? MAP_EDGES) };
}

/** Each path's change in (A, C], from its spans over the range: added or renamed (born after A), modified, removed or moved away (ended in (A, C]), or later (not there yet). */
function changesOf(history              , byPath                        , { from: A, at: C }                            )              {
  const renamedFrom = history.prepare("select p.path from renames r join file_spans f on f.lineage = r.from_lineage and f.to_pos = r.pos join paths p on p.id = f.path_id where r.to_lineage = ? and r.pos = ?");
  const movedTo = history.prepare("select p.path from renames r join file_spans f on f.lineage = r.to_lineage and f.from_pos = r.pos join paths p on p.id = f.path_id where r.from_lineage = ? and r.pos = ?");
  const changes              = [];
  for (const [path, spans] of byPath) {
    const now = spans.find((x) => covers(x, C));
    if (now) {
      if (now.born > A) {
        const was = renamedFrom.get(now.lineage, now.born)                                ;
        changes.push(was ? { path, change: "renamed", from: was.path } : { path, change: "added" });
      } else if (spans.some((x) => x.f > A && x.f <= C)) changes.push({ path, change: "modified" });
      continue;
    }
    const gone = spans.filter((x) => x.t !== null && x.t > A && x.t <= C).at(-1);
    if (gone) {
      const to = movedTo.get(gone.lineage, gone.t)                                ;
      changes.push(to ? { path, change: "moved", to: to.path } : { path, change: "removed" });
    } else changes.push({ path, change: "later" });
  }
  return changes;
}

/** The range's files HEAD (`b0`) lacks, each sized by its latest blob in the range (kept to `cap`); a blob git doesn't size is left out. */
function extraOf(history              , byPath                        , b0        , cap        )                      {
  const size = history.prepare("select size from blobs where id = ?");
  const head = new Set(fileRowsAt(history, b0).map((f) => f.path));
  return [...byPath]
    .filter(([path]) => !head.has(path))
    .map(([path, spans]) => ({ path, bytes: (size.get(spans.at(-1) .blob)                           ).size }))
    .filter((f)                                       => f.bytes !== null)
    .map((f) => ({ path: f.path, bytes: Math.min(f.bytes, cap) }));
}

/** The range's import edges by path (each end's path at C, else its latest in the range), each with whether it is there at C; past `cap`, the ghosted ones go first. */
function edgesOf(history              , { from: A, to: B, at: C }                            , cap        )                                         {
  const id = identities(history);
  // Every end of an edge in the range is a file there: its latest path, then its path at C.
  const files = history.prepare("select f.lineage, p.path, f.from_pos as f, f.to_pos as t from file_spans f join paths p on p.id = f.path_id where f.from_pos <= ? and (f.to_pos is null or f.to_pos > ?) order by f.from_pos").all(B, A)                                                                    ;
  const paths = new Map                ();
  for (const f of files) paths.set(id(f.lineage), f.path);
  for (const f of files.filter((x) => covers(x, C))) paths.set(id(f.lineage), f.path);
  const spans = history.prepare("select src, dst, from_pos as f, to_pos as t from edge_spans where from_pos <= ? and (to_pos is null or to_pos > ?)").all(B, A)                                                               ;
  const pairs = new Map                          ();
  const there = new Set        ();
  for (const e of spans) {
    const pair                   = [paths.get(e.src) , paths.get(e.dst) ];
    const key = pair.join("\u0000");
    pairs.set(key, pair);
    if (covers(e, C)) there.add(key);
  }
  const keys = [...pairs.keys()].sort();
  const kept = new Set([...keys.filter((k) => there.has(k)), ...keys.filter((k) => !there.has(k))].slice(0, cap));
  const edges = keys.filter((k) => kept.has(k)).map((k)                            => [...pairs.get(k) , there.has(k)]);
  return { edges, edgesCut: keys.length - edges.length };
}

                                              
/** A flag as the Map's answer carries it: its commit as its index in map.commits (null when it has none). */
                                                                               

/**
 * The Map's answer with each commit once (PERF-8's Payloads row: the large sim's 881 flags named a few hundred commits
 * over 400 KB): `commits`, each different commit once, and each flag's and fixed flag's commit its index there.
 * frames.js puts them back.
 */
export function packCommits(m            )                                                                                                       {
  const commits          = [];
  const index = new Map                ();
  const pack = (f           )             => {
    if (!f.commit) return { ...f, commit: null };
    const key = JSON.stringify(f.commit);
    if (!index.has(key)) index.set(key, commits.push(f.commit) - 1);
    return { ...f, commit: index.get(key)  };
  };
  return { ...m, flags: m.flags.map(pack), fixed: m.fixed.map(pack), commits };
}
