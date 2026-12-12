/**
 * The code scan collector (CODE-5): lists the project's tracked files through git (so .gitignore is
 * honoured), reads each file whose git blob changed since the last run, runs the token scanner on it
 * and stores per-file and per-function figures in code_files and code_functions. Never source text:
 * names, lines and counts only.
 *
 * Incremental: a file whose blob is the one stored is not read again (skipped files included). A
 * working copy that differs from the index is read and hashed the way git hashes a blob, so an
 * unchanged edit is not rescanned either. Bounded: each run stops after `budgetMs` (having done at
 * least one file); the cache is the cursor, so the next run carries on with the files still to do,
 * in path order, even if files changed in between. Left out: languages the scanner does not analyse;
 * skipped with a reason: vendored, built, generated, minified and lockfile paths and `.gitattributes`
 * linguist-generated files ("excluded"), files over `maxBytes` ("large"), binary files, minified text,
 * unreadable files, files past the `maxFiles` cap ("cap") and any the scanner fails on ("error").
 * Test files are scanned and tagged is_test. Never throws. Local only: runs `git`, never a shell.
 */
import { createHash } from "node:crypto";
import { existsSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
                                                
import { isTestFile } from "../core/code.js";
import { setMeta } from "../core/store.js";
import { languageOf, scanSource,               } from "../analyze/code/scan.js";
import { GENERATED, generatedTest } from "../analyze/quality.js";
import { git, gitOut } from "./git.js";

/** A tracked file and its blob in the index; null when the working copy differs (it is hashed once read). */
                         
               
                      
 
/** Where files come from: git in the product, an in-memory project in tests. */
                             
                                                                    
                          
                                                                                          
                                                                                 
 
                              
                      
                                                    
                     
                    
                    
                    
                                                                                           
                                        
                                                         
 
                             
                                       
                 
                  
                  
                 
                  
                                                     
                  
                    
 

export const MAX_FILES = 20_000;
export const MAX_BYTES = 1024 * 1024;
export const BUDGET_MS = 1500;

/** Dependencies, build output and bundles, on top of the generated files quality.ts knows. */
const EXCLUDED = /(^|\/)(node_modules|vendor|vendors|third[_-]party|bower_components|Pods|\.venv|venv|site-packages|dist|build|out|target|coverage|\.next|\.nuxt|\.git)\/|[.-]min\.(js|css)$|\.bundle\.js$/;
export const excludedPath = (path        ) => EXCLUDED.test(path) || GENERATED.test(path);

/** git's id for a blob: sha1 of "blob <size>\0" and the bytes. */
export function blobHash(bytes        )         {
  return createHash("sha1").update(`blob ${bytes.length}\0`).update(bytes).digest("hex");
}

const split = (out        ) => out.split("\0").filter(Boolean);

/** The project's tracked files through `git ls-files`; symlinks and submodules left out, deleted files dropped. */
export function gitSource(root        )             {
  return {
    list() {
      const staged = git(root, ["ls-files", "-s", "-z"]);
      if (staged == null) return null;
      // One pass over the working tree: a modified path that is gone from disk is a deletion.
      const changed = new Set(split(gitOut(root, ["ls-files", "-m", "-z"])));
      const deleted = new Set([...changed].filter((p) => !existsSync(join(root, p))));
      const out = new Map                ();
      for (const e of split(staged)) {
        const m = e.match(/^(\d+) ([0-9a-f]+) \d\t([\s\S]+)$/) ;
        if (m[1] === "120000" || m[1] === "160000" || deleted.has(m[3] )) continue;
        out.set(m[3] , { path: m[3] , blob: changed.has(m[3] ) ? null : m[2]  });
      }
      return [...out.values()];
    },
    read(path, max) {
      try {
        const full = join(root, path);
        const st = statSync(full);
        if (!st.isFile()) return null;
        return st.size > max ? { size: st.size, bytes: null } : { size: st.size, bytes: readFileSync(full) };
      } catch {
        return null;
      }
    },
  };
}

/** Text that is one long line, or nearly: a bundle or minified file, not code a person keeps. */
const minified = (text        ) => text.length >= 1000 && text.length / (text.split("\n").length) > 500;

                                                       
const RULES = new Set(["excluded", "cap"]);

/** One scan run's settings and running counts. */
            
                     
                    
                                                                              
                
                 
                   
                   
                                       
                                                        
                                                              
               
                  
  

/** Scans what changed in the project's tracked files into the store. See the header. */
export function scanCode(db              , root        , opts              = {})             {
  const res             = { listed: 0, scanned: 0, skipped: 0, cached: 0, removed: 0, pending: 0, complete: true };
  const source = opts.source ?? gitSource(root);
  const files = selectCandidates(source);
  if (!files) return res;
  res.listed = files.length;
  const now = opts.now ?? Date.now;
  const run      = {
    source, now, start: now(), budget: opts.budgetMs ?? BUDGET_MS, maxFiles: opts.maxFiles ?? MAX_FILES, maxBytes: opts.maxBytes ?? MAX_BYTES,
    generated: opts.generated ?? generatedTest(root), scan: opts.scan ?? scanSource, done: 0, res,
  };
  const store = codeStore(db);
  writeScan(db, () => {
    res.removed = store.removeGone(new Set(files.map((f) => f.path)));
    for (const [i, f] of files.entries()) scanFile(run, store, f, i);
    res.complete = res.pending === 0;
    setMeta(db, "code.scan", JSON.stringify({ at: run.start, pending: res.pending, listed: res.listed }));
  });
  return res;
}

/** The tracked files in an analysed language, in path order; null when there is no list. */
function selectCandidates(source            )                  {
  let listed                 ;
  try {
    listed = source.list();
  } catch {
    listed = null;
  }
  return listed && listed.filter((f) => languageOf(f.path)).sort((a, b) => (a.path < b.path ? -1 : 1));
}

/** The store's code tables: what they hold, and the run's writes. */
                                              

function codeStore(db              ) {
  const stored = new Map((db.prepare("select path, blob, skipped from code_files").all()                                 ).map((r) => [r.path, r]));
  const dropFile = db.prepare("delete from code_files where path = ?");
  const dropFns = db.prepare("delete from code_functions where path = ?");
  const putFile = db.prepare(
    `insert or replace into code_files (path, blob, language, is_test, nloc, functions, max_cyclomatic, mean_cyclomatic, max_cognitive, max_nesting, skipped, scanned_at)
     values (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  );
  const putFn = db.prepare(
    "insert into code_functions (path, idx, name, start_line, end_line, nloc, params, cyclomatic, cognitive, nesting) values (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
  );
  return {
    stored,
    /** Drops the files no longer listed; returns how many. */
    removeGone(keep             )         {
      let removed = 0;
      for (const path of stored.keys())
        if (!keep.has(path)) {
          dropFile.run(path);
          dropFns.run(path);
          removed++;
        }
      return removed;
    },
    /** A file left out, with the reason. */
    skip(path        , blob        , reason        , at        ) {
      dropFns.run(path);
      putFile.run(path, blob, languageOf(path), isTestFile(path) ? 1 : 0, 0, 0, null, null, null, null, reason, at);
    },
    /** A scanned file's figures and its functions. */
    put(path        , blob        , r          , at        ) {
      const fns = r.functions;
      const cyc = fns.map((x) => x.cyclomatic);
      dropFns.run(path);
      putFile.run(
        path, blob, r.language, isTestFile(path) ? 1 : 0, r.nloc, fns.length,
        fns.length ? Math.max(...cyc) : null,
        fns.length ? cyc.reduce((s, c) => s + c, 0) / fns.length : null,
        fns.length ? Math.max(...fns.map((x) => x.cognitive)) : null,
        fns.length ? Math.max(...fns.map((x) => x.nesting)) : null,
        null, at,
      );
      for (const [idx, x] of fns.entries()) putFn.run(path, idx, x.name, x.startLine, x.endLine, x.nloc, x.params, x.cyclomatic, x.cognitive, x.nesting);
    },
  };
}

/** Runs the writes in one transaction: a failing store undoes them all and the error goes on. */
function writeScan(db              , writes            ) {
  db.exec("begin");
  try {
    writes();
    db.exec("commit");
  } catch (e) {
    // Only the store itself can fail here (a file's own trouble is caught before it): undo the run's writes.
    db.exec("rollback");
    throw e;
  }
}

/** The stored row still answers for this blob (a skip by a rule is re-decided every run). */
const isFresh = (was                    , blob        ) => !!was && was.blob === blob && !RULES.has(was.skipped ?? "");

/** The rule that leaves a file out unread: past the file cap, or excluded (vendored, built, generated). */
function ruleFor(run     , path        , i        )                {
  if (i >= run.maxFiles) return "cap";
  return excludedPath(path) || run.generated(path) ? "excluded" : null;
}

/** The budget is spent (after at least one file read). */
const overBudget = (run     ) => run.done > 0 && run.now() - run.start >= run.budget;

/** One listed file: left out by a rule, cached, left for the next run, skipped with a reason, or scanned. */
function scanFile(run     , store           , f        , i        ) {
  const { res } = run;
  const was = store.stored.get(f.path);
  const known = f.blob ?? "";
  const rule = ruleFor(run, f.path, i);
  if (rule && was?.skipped === rule) res.cached++;
  else if (rule) skip(run, store, f.path, known, rule);
  else if (f.blob && isFresh(was, f.blob)) res.cached++;
  else if (overBudget(run)) res.pending++;
  else readFile(run, store, f, was, known);
}

function skip(run     , store           , path        , blob        , reason        ) {
  store.skip(path, blob, reason, run.start);
  run.res.skipped++;
}

/** Reads a file and stores what it is: skipped with a reason, cached (an unchanged edit), or scanned. */
function readFile(run     , store           , f        , was                    , known        ) {
  run.done++;
  const got = run.source.read(f.path, run.maxBytes);
  if (!got || !got.bytes) {
    skip(run, store, f.path, known, got ? "large" : "unreadable");
    return;
  }
  const blob = f.blob ?? blobHash(got.bytes);
  if (isFresh(was, blob)) {
    run.res.cached++;
    return;
  }
  const out = classify(run, f.path, got.bytes);
  if (typeof out === "string") skip(run, store, f.path, blob, out);
  else {
    store.put(f.path, blob, out, run.start);
    run.res.scanned++;
  }
}

/** A file's bytes: the scan, or why there is none (binary, minified, or the scanner failed). */
function classify(run     , path        , bytes        )                    {
  if (bytes.subarray(0, 8000).includes(0)) return "binary";
  const text = bytes.toString("utf8");
  if (minified(text)) return "minified";
  try {
    return run.scan(path, text) ?? "error";
  } catch {
    return "error";
  }
}
