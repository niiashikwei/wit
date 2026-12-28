/**
 * SOLID's free layer (PRAC-15): design signals from git that work in any language and for any AI
 * product, because they read only what was committed. Signals, not verdicts; the blind judge
 * (PRAC-9) stays the on-demand layer.
 *   focus (single responsibility): how many source files a commit touches (median).
 *   large-file growth (single responsibility): the share of added lines that went into files
 *     already 400+ lines long.
 *   extension (open/closed): the share of added lines in files the commit created.
 *   survival: the share of added lines not redone within 30 days, AI and everyone else (QUAL-2's
 *     one rework window).
 * A file is "created" by the first commit Wit has for it, when that commit deleted nothing from it.
 */
                                                
import { isSource } from "../core/code.js";
import { median } from "../improve/compare.js";
import { linesIn, rework } from "./quality.js";

/** A file is large from this many lines. */
export const LARGE_FILE = 400;

                                
                  
                                
                              
                                 
                            
                               
 

                                                                                                   

const share = (part        , whole        ) => (whole ? part / whole : null);

/**
 * The changes (`rows`, oldest first) to a file that was LARGE_FILE lines or more before them: sizes
 * before each change, walked back from `sizeOf`'s sizes today undoing each change's net lines.
 */
export function largeChanges                                                            (rows     , sizeOf                          )         {
  const size = new Map                       ();
  const large = new Set   ();
  for (const r of [...rows].reverse()) {
    if (!size.has(r.path)) size.set(r.path, sizeOf(r.path) || null);
    const after = size.get(r.path) ;
    const before = after === null ? null : after - (r.added - r.deleted);
    if (before !== null && before >= LARGE_FILE) large.add(r);
    size.set(r.path, before);
  }
  return large;
}

/**
 * What every window reads from all of history, read once: each non-merge change to a source file (oldest first), each
 * file's first change, and the changes to a file already LARGE_FILE lines long; `sizeOf` gives a file's lines today
 * (0 when gone), asked once a file.
 */
                                
              
                              
                  
 

export function designHistory(db              , root        , sizeOf                           = (p) => linesIn(root, p))                {
  const rows = (db.prepare("select f.sha, f.path, f.added, f.deleted, c.at, c.ai from commit_files f join commits c using (sha) where c.is_merge = 0 order by c.at, f.sha").all()                    ).filter((r) => isSource(r.path));
  const firstSeen = new Map             ();
  for (const r of rows) if (!firstSeen.has(r.path)) firstSeen.set(r.path, r);
  return { rows, firstSeen, large: largeChanges(rows, sizeOf) };
}

/** The proxies over the commits in [from, to] of a history read once. */
export function designIn({ rows, firstSeen, large }               , from        , to        )                {
  const inWindow = rows.filter((r) => r.at >= from && r.at <= to);
  const commits = new Map                                                                          ();
  for (const r of inWindow) {
    const c = commits.get(r.sha) ?? commits.set(r.sha, { files: 0, added: 0, created: 0, large: 0 }).get(r.sha) ;
    c.files++;
    c.added += r.added;
    const first = firstSeen.get(r.path) ;
    if (first === r && r.deleted === 0) c.created += r.added;
    if (large.has(r)) c.large += r.added;
  }
  const all = [...commits.values()];
  const sum = (k                               ) => all.reduce((n, c) => n + c[k], 0);
  const redo = rework(inWindow, from);
  return {
    commits: all.length,
    filesPerCommit: median(all.map((c) => c.files)),
    newFileShare: share(sum("created"), sum("added")),
    largeFileGrowth: share(sum("large"), sum("added")),
    survivalAi: redo.ai.rate === null ? null : 1 - redo.ai.rate,
    survivalOther: redo.human.rate === null ? null : 1 - redo.human.rate,
  };
}

/** The proxies over commits in [from, to]; `sizeOf` gives a file's lines today (0 when gone). */
export function designProxies(db              , root        , from        , to        , sizeOf                           = (p) => linesIn(root, p))                {
  return designIn(designHistory(db, root, sizeOf), from, to);
}
