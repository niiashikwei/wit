/**
 * The code scan collector (CODE-5): lists the project's tracked files through git (so .gitignore is
 * honoured), reads each file whose git blob changed since the last run, runs the token scanner on it
 * and stores per-file and per-function figures in code_files and code_functions, each file's imports
 * and declared symbols in code_imports and code_symbols (ARCH-4), its clone fingerprints in
 * code_fingerprints (ARCH-15; test files' too, the reader leaves them out), each class's cohesion in
 * code_classes (ARCH-18), each method's owner in code_function_owners (ARCH-9, by the function's index; free
 * functions have no row) and its assertion count in code_files.asserts (ARCH-19), all in one pass and one
 * transaction. Never source text: names, import specifiers, hashes, lines and counts only.
 *
 * Imports resolve (ARCH-3) against every tracked file, not only the scanned ones, with the root
 * tsconfig.json's baseUrl and paths, go.mod's module and the Python source roots ("" and "src" when it
 * exists). A file's resolution can change without the file changing (its target appears or goes), so
 * whenever the set of tracked files or that config changes, every stored import is resolved again: one
 * pass over code_imports, no file read. A scan version in meta (`code_scan_version`) clears the cached
 * figures once when the scanner learns something new, so every file is read again within the budget.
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
import { getMeta, setMeta } from "../core/store.js";
                                                                              
import { resolveContext, resolveImport } from "../analyze/code/resolve.js";
import { languageOf, scanSource,               } from "../analyze/code/scan.js";
import { generatedTest } from "../analyze/quality.js";
import { excludedPath } from "../analyze/code/universe.js";
import { runGit,             } from "./gitrun.js";
import { goModulePath } from "./testreports.js";

/** A tracked file and its blob in the index; null when the working copy differs (it is hashed once read). */
                         
               
                      
 
/** Where files come from: git in the product, an in-memory project in tests. */
                             
                                                                    
                          
                                                                                          
                                                                                 
 
                              
                      
                                                    
                     
                    
                    
                    
                                                                                           
                                        
                                                         
 
                             
                                       
                 
                  
                  
                 
                  
                                                     
                  
                    
 

export const MAX_FILES = 20_000;
export const MAX_BYTES = 1024 * 1024;
export const BUDGET_MS = 1500;
/** Raise when the scanner reads something new from files whose blob has not changed: 2 added imports and symbols,
 *  3 methods' owners. */
export const SCAN_VERSION = 3;
/** The most of a config file (tsconfig.json, go.mod) that is read. */
const CONFIG_BYTES = 256 * 1024;


/** git's id for a blob: sha1 of "blob <size>\0" and the bytes. */
export function blobHash(bytes        )         {
  return createHash("sha1").update(`blob ${bytes.length}\0`).update(bytes).digest("hex");
}

const split = (out        ) => out.split("\0").filter(Boolean);

/** The project's tracked files through `git ls-files`; symlinks and submodules left out, deleted files dropped. */
export function gitSource(root        , run         = runGit)             {
  return {
    list() {
      const staged = run(root, ["ls-files", "-s", "-z"]);
      // One pass over the working tree: a modified path that is gone from disk is a deletion.
      const modified = staged.ok ? run(root, ["ls-files", "-m", "-z"]) : staged;
      if (!modified.ok) return null;
      const changed = new Set(split(modified.stdout));
      const deleted = new Set([...changed].filter((p) => !existsSync(join(root, p))));
      const out = new Map                ();
      for (const e of split(staged.stdout)) {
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
  const all = listAll(source);
  if (!all) return res;
  const files = all.filter((f) => languageOf(f.path)).sort((a, b) => (a.path < b.path ? -1 : 1));
  res.listed = files.length;
  const ctx = contextFor(source, all.map((f) => f.path));
  const now = opts.now ?? Date.now;
  const run      = {
    source, now, start: now(), budget: opts.budgetMs ?? BUDGET_MS, maxFiles: opts.maxFiles ?? MAX_FILES, maxBytes: opts.maxBytes ?? MAX_BYTES,
    generated: opts.generated ?? generatedTest(root), scan: opts.scan ?? scanSource, done: 0, res,
  };
  writeScan(db, () => {
    upgrade(db);
    const store = codeStore(db, ctx);
    res.removed = store.removeGone(new Set(files.map((f) => f.path)));
    for (const [i, f] of files.entries()) scanFile(run, store, f, i);
    res.complete = res.pending === 0;
    const sig = signature(ctx);
    if (getMeta(db, "code.resolve") !== sig) {
      store.resolveAll();
      setMeta(db, "code.resolve", sig);
    }
    setMeta(db, "code.scan", JSON.stringify({ at: run.start, pending: res.pending, listed: res.listed }));
  });
  return res;
}

/** Every tracked file; null when there is no list. */
function listAll(source            )                  {
  try {
    return source.list();
  } catch {
    return null;
  }
}

/** An older scan's figures are cleared once, so every file is read again (see the header). */
function upgrade(db              ) {
  if (Number(getMeta(db, "code_scan_version") ?? 0) >= SCAN_VERSION) return;
  db.exec("delete from code_files; delete from code_functions; delete from code_imports; delete from code_symbols; delete from code_fingerprints; delete from code_classes; delete from code_function_owners");
  setMeta(db, "code_scan_version", String(SCAN_VERSION));
}

/** What resolution depends on: the tracked files and the config read from them. */
const signature = (ctx                ) =>
  createHash("sha1").update([...ctx.files].sort().join("\0")).update(JSON.stringify([ctx.tsPaths, ctx.goModule, ctx.pythonRoots])).digest("hex");

/** The resolver's context: the tracked files, the root tsconfig.json and go.mod when tracked, the Python roots. */
function contextFor(source            , paths          )                 {
  const files = new Set(paths);
  const text = (path        ) => {
    const got = files.has(path) ? source.read(path, CONFIG_BYTES) : null;
    return got?.bytes ? got.bytes.toString("utf8") : null;
  };
  const ts = text("tsconfig.json");
  const mod = text("go.mod");
  return resolveContext(files, {
    tsPaths: ts === null ? null : tsPathsOf(ts),
    goModule: mod === null ? null : goModulePath(mod),
    pythonRoots: paths.some((p) => p.startsWith("src/")) ? ["", "src"] : [""],
  });
}

/** A tsconfig's `baseUrl` (repository-relative, "" for the root) and `paths`; null when it sets neither or
 *  cannot be read. tsconfig is JSON with comments and trailing commas. `extends` is not followed. */
export function tsPathsOf(text        )                            {
  let cfg         ;
  try {
    cfg = JSON.parse(jsonc(text));
  } catch {
    return null;
  }
  const opts = (cfg                                        )?.compilerOptions;
  if (!opts || typeof opts !== "object") return null;
  const { baseUrl, paths } = opts                                          ;
  const base = typeof baseUrl === "string" ? normalize(baseUrl) : "";
  const map                           = {};
  if (paths && typeof paths === "object" && !Array.isArray(paths))
    for (const [k, v] of Object.entries(paths)) if (Array.isArray(v)) map[k] = v.filter((x)              => typeof x === "string");
  if (base === null || (typeof baseUrl !== "string" && !Object.keys(map).length)) return null;
  return { baseUrl: base, paths: map };
}

/** A relative folder made repository-relative ("./src" -> "src", "." -> ""); null above the root. */
function normalize(dir        )                {
  const out           = [];
  for (const part of dir.split("/")) {
    if (part === "" || part === ".") continue;
    if (part === "..") return null;
    out.push(part);
  }
  return out.join("/");
}

/** JSON with comments and trailing commas made plain JSON: comments and a comma before } or ] go, strings stay. */
function jsonc(text        )         {
  let out = "";
  for (let i = 0; i < text.length; i++) {
    const c = text[i] ;
    if (c === '"') {
      const start = i;
      for (i++; i < text.length && text[i] !== '"'; i++) if (text[i] === "\\") i++;
      out += text.slice(start, i + 1);
    } else if (c === "/" && text[i + 1] === "/") {
      while (i < text.length && text[i] !== "\n") i++;
    } else if (c === "/" && text[i + 1] === "*") {
      const end = text.indexOf("*/", i + 2);
      i = end < 0 ? text.length : end + 1;
    } else out += c;
  }
  return out.replace(/,(\s*[}\]])/g, "$1");
}

/** The store's code tables: what they hold, and the run's writes. */
                                              

function codeStore(db              , ctx                ) {
  const stored = new Map((db.prepare("select path, blob, skipped from code_files").all()                                 ).map((r) => [r.path, r]));
  const dropFile = db.prepare("delete from code_files where path = ?");
  const dropFns = db.prepare("delete from code_functions where path = ?");
  const dropOwners = db.prepare("delete from code_function_owners where path = ?");
  const putOwner = db.prepare("insert into code_function_owners (path, idx, owner) values (?, ?, ?)");
  const putFile = db.prepare(
    `insert or replace into code_files (path, blob, language, is_test, nloc, functions, max_cyclomatic, mean_cyclomatic, max_cognitive, max_nesting, skipped, scanned_at, asserts)
     values (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  );
  const putFn = db.prepare(
    "insert into code_functions (path, idx, name, start_line, end_line, nloc, params, cyclomatic, cognitive, nesting, halstead) values (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
  );
  const dropPrints = db.prepare("delete from code_fingerprints where path = ?");
  const putPrint = db.prepare("insert into code_fingerprints (path, hash, start_line, end_line) values (?, ?, ?, ?)");
  const dropClasses = db.prepare("delete from code_classes where path = ?");
  const putClass = db.prepare("insert into code_classes (path, name, line, methods, pairs, connected) values (?, ?, ?, ?, ?, ?)");
  const dropImports = db.prepare("delete from code_imports where path = ?");
  const dropSymbols = db.prepare("delete from code_symbols where path = ?");
  // the same import twice on one line, or two symbols of one name on a line, is one row
  const putImport = db.prepare("insert or ignore into code_imports (path, line, spec, kind, target, external) values (?, ?, ?, ?, ?, ?)");
  const putSymbol = db.prepare("insert or ignore into code_symbols (path, line, name, kind, exported) values (?, ?, ?, ?, ?)");
  /** Everything stored for a file but its code_files row. */
  const dropRows = (path        ) => {
    dropFns.run(path);
    dropOwners.run(path);
    dropImports.run(path);
    dropSymbols.run(path);
    dropPrints.run(path);
    dropClasses.run(path);
  };
  return {
    stored,
    /** Drops the files no longer listed; returns how many. */
    removeGone(keep             )         {
      let removed = 0;
      for (const path of stored.keys())
        if (!keep.has(path)) {
          dropFile.run(path);
          dropRows(path);
          removed++;
        }
      return removed;
    },
    /** A file left out, with the reason. */
    skip(path        , blob        , reason        , at        ) {
      dropRows(path);
      putFile.run(path, blob, languageOf(path), isTestFile(path) ? 1 : 0, 0, 0, null, null, null, null, reason, at, 0);
    },
    /** A scanned file's figures and its functions. */
    put(path        , blob        , r          , at        ) {
      const fns = r.functions;
      const cyc = fns.map((x) => x.cyclomatic);
      dropRows(path);
      putFile.run(
        path, blob, r.language, isTestFile(path) ? 1 : 0, r.nloc, fns.length,
        fns.length ? Math.max(...cyc) : null,
        fns.length ? cyc.reduce((s, c) => s + c, 0) / fns.length : null,
        fns.length ? Math.max(...fns.map((x) => x.cognitive)) : null,
        fns.length ? Math.max(...fns.map((x) => x.nesting)) : null,
        null, at, r.asserts,
      );
      for (const [idx, x] of fns.entries()) {
        putFn.run(path, idx, x.name, x.startLine, x.endLine, x.nloc, x.params, x.cyclomatic, x.cognitive, x.nesting, x.halstead);
        if (x.owner !== null) putOwner.run(path, idx, x.owner);
      }
      for (const imp of r.imports) {
        const to = resolveImport(path, imp, ctx);
        putImport.run(path, imp.line, imp.spec, imp.kind, to?.target ?? null, to?.external ? 1 : 0);
      }
      for (const s of r.symbols) putSymbol.run(path, s.line, s.name, s.kind, s.exported ? 1 : 0);
      for (const p of r.fingerprints) putPrint.run(path, p.hash, p.startLine, p.endLine);
      for (const c of r.classes) putClass.run(path, c.name, c.line, c.methods, c.pairs, c.connected);
    },
    /** Every stored import resolved again (the files or the config changed); rows that did not change are left. */
    resolveAll() {
      const rows = db.prepare("select rowid as id, path, spec, kind, target, external from code_imports").all()     
                                                                                                          
         ;
      const set = db.prepare("update code_imports set target = ?, external = ? where rowid = ?");
      for (const row of rows) {
        const to = resolveImport(row.path, row, ctx);
        const target = to?.target ?? null;
        const ext = to?.external ? 1 : 0;
        if (target !== row.target || ext !== row.external) set.run(target, ext, row.id);
      }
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
