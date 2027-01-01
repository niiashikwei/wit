/**
 * Reads what changed since last time into the store: every AI product's activity for the project
 * (products/registry.ts: Claude Code's transcripts first, then the others'), and the optional hook
 * logs. Each file's read position is kept, so a refresh reads only new lines.
 */
import { existsSync } from "node:fs";
import { homedir } from "node:os";
import { join, resolve } from "node:path";
import type { DatabaseSync } from "node:sqlite";
import { parseEventLine, parseHookRunLine } from "./parse.ts";
import { logDirs } from "../core/paths.ts";
import { apply, readNew, stmt } from "./write.ts";
import { PRODUCTS } from "./products/registry.ts";
import { resolvePlaceholders } from "./hookNames.ts";
import { type HookSlot, inventory } from "./inventory.ts";
import type { Product, ProductContext } from "./products/port.ts";
import { unreadable } from "../core/damaged.ts";
import { refuseUpgraded } from "../core/store.ts";
import { forgetRecent } from "../analyze/coach.ts";
import { LineRefused, productFailed, productRead } from "./unread.ts";

export { apply, readNew, stmt } from "./write.ts";
export { transcripts } from "./products/claude.ts";

export interface IngestOptions {
  root: string;
  /** Claude Code's transcripts folder (tests pass their own). */
  projectsDir?: string;
  /** Folders holding the hook logs; by default paths.ts, logDirs. */
  logDirs?: string[];
  /**
   * The user's home folder, where the other products keep their data. By default the real one,
   * unless a test passed its own projectsDir: then only products that don't need it are read.
   */
  home?: string;
  /** The products to read; by default every one in the registry. */
  products?: Product[];
  /** Each event's hooks in Claude Code's order (inventory.ts); read from the project when left out. */
  hookOrder?: Record<string, HookSlot[]>;
}

/** Reads everything new. Returns how many lines it read. */
export function ingest(db: DatabaseSync, opts: IngestOptions): number {
  const root = resolve(opts.root);
  const home = opts.home ?? (opts.projectsDir ? null : homedir());
  const products = (opts.products ?? PRODUCTS).filter((p) => home !== null || !p.needsHome);
  let lines = 0;
  // One writer at a time: the server and a manual ingest can run together.
  db.exec("begin immediate");
  try {
    // Nothing else can upgrade it from here to the commit (DATA-18).
    refuseUpgraded(db);
    for (const p of products) lines += readProduct(db, p, { root, home: home ?? "", projectsDir: opts.projectsDir });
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
    forgetRecent(db);
    throw e;
  }
  return lines;
}

/**
 * Reads one product inside a savepoint, so its failure is its own (DATA-17): what it wrote before it
 * failed is undone, the failure is noted, and the products after it are still read. It is tried again
 * on the next refresh, from where its last good read stopped. A read that met a log line it could
 * not take is undone and done again at once, with care: that line is then skipped and counted. A
 * damaged store fails the whole ingest, so its caller mends it (DATA-19): products read their own
 * databases without throwing that.
 */
function readProduct(db: DatabaseSync, p: Product, ctx: ProductContext, careful = false): number {
  db.exec("savepoint product");
  try {
    const lines = p.ingest(db, { ...ctx, careful });
    productRead(db, p.family);
    db.exec("release product");
    return lines;
  } catch (e) {
    if (unreadable(e)) throw e;
    db.exec("rollback to product");
    forgetRecent(db);
    db.exec("release product");
    if (!careful && e instanceof LineRefused) return readProduct(db, p, ctx, true);
    productFailed(db, p.family, e);
    return 0;
  }
}
