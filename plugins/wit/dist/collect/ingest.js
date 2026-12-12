/**
 * Reads what changed since last time into the store: every AI product's activity for the project
 * (products/registry.ts: Claude Code's transcripts first, then the others'), and the optional hook
 * logs. Each file's read position is kept, so a refresh reads only new lines.
 */
import { existsSync } from "node:fs";
import { homedir } from "node:os";
import { join, resolve } from "node:path";
                                                
import { parseEventLine, parseHookRunLine } from "./parse.js";
import { logDirs } from "../core/paths.js";
import { apply, readNew, stmt } from "./write.js";
import { PRODUCTS } from "./products/registry.js";
import { resolvePlaceholders } from "./hookNames.js";
import {                inventory } from "./inventory.js";
                                                  

export { apply, readNew, stmt } from "./write.js";
export { transcripts } from "./products/claude.js";

                                
               
                                                                 
                       
                                                                     
                     
     
                                                                                               
                                                                                              
     
                
                                                                    
                       
                                                                                                       
                                         
 

/** Reads everything new. Returns how many lines it read. */
export function ingest(db              , opts               )         {
  const root = resolve(opts.root);
  const home = opts.home ?? (opts.projectsDir ? null : homedir());
  const products = (opts.products ?? PRODUCTS).filter((p) => home !== null || !p.needsHome);
  let lines = 0;
  // One writer at a time: the server and a manual ingest can run together.
  db.exec("begin immediate");
  try {
    for (const p of products) lines += p.ingest(db, { root, home: home ?? "", projectsDir: opts.projectsDir });
    // The optional hook logs (paths.ts, logDirs), shared by every worktree.
    for (const state of opts.logDirs ?? logDirs(root)) {
      const events = join(state, "events.jsonl");
      if (existsSync(events))
        lines += readNew(db, events, (line) => {
          const e = parseEventLine(line);
          if (e)
            stmt(
              db,
              "insert or ignore into events (ts, hook, type, branch, detail) values (?, ?, ?, ?, ?)",
            ).run(e.ts, e.hook, e.type, e.branch, e.detail ?? "");
        });
      const timed = join(state, "runs.jsonl");
      if (existsSync(timed))
        lines += readNew(db, timed, (line) => {
          const r = parseHookRunLine(line);
          if (r)
            apply(db, { runs: [r], results: [], prompts: [], usage: [], lastText: null, at: null });
        });
    }
    resolvePlaceholders(db, () => opts.hookOrder ?? inventory(root).hookOrder);
    db.exec("commit");
  } catch (e) {
    db.exec("rollback");
    throw e;
  }
  return lines;
}
