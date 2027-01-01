/**
 * What ingest could not read (DATA-17), kept in the store so that nothing is passed over in silence
 * and one odd record never stops the rest:
 * - a product whose whole read failed: undone, and tried again on the next refresh;
 * - a log line that could not be read or stored: skipped for good (the lines after it are read),
 *   and counted;
 * - a document that could not be read, for any reason but its product holding it busy, or stored:
 *   tried again on every refresh, and counted meanwhile.
 * A record is taken whole or not at all (`taken`): a document always, a line once a read without
 * care has met one it could not take (`takeLine`). The store's own fault (a full disk, an I/O error)
 * is no record's: it fails the product's read, so no line is skipped for it.
 * Only the kind of error is kept (its class's name, or the system's code for a file that can't be
 * opened), never its message, which can quote what was being read or name a path. It is one `meta`
 * value, written only when it changes, so a failure that repeats on every refresh writes nothing
 * new. wit_products answers it (surfaces/tools.ts).
 */
import type { DatabaseSync } from "node:sqlite";
import { forgetRecent } from "../analyze/coach.ts";
import { getMeta, setMeta, stmt } from "../core/store.ts";
import { productLabel } from "./products/port.ts";

const KEY = "ingest:unread";

/** What one product has unread, as it is kept. */
interface Entry {
  /** The kind of error that stopped its last read; null when it read. */
  failed: string | null;
  /** Skipped lines: log → kind of error → how many. */
  lines: Record<string, Record<string, number>>;
  /** Unread documents: document → kind of error. */
  documents: Record<string, string>;
}

/** What a product has unread, as wit_products answers it: counts and kinds of error, no paths. */
export interface Unread {
  family: string;
  label: string;
  /** Its last read failed whole and was undone: nothing new from this product until it reads again. */
  failed: boolean;
  /** Log lines its reader threw on: skipped for good. */
  lines: number;
  /** Documents that could not be read: tried again on every refresh. */
  documents: number;
  /** The kinds of error behind all three, by name. */
  errors: string[];
}

/** The kind of error: the system's code for one of its own (ENOENT, EACCES), else its class's name. */
function kind(e: unknown): string {
  const code = String(Object(e).code);
  return /^E[A-Z0-9]+$/.test(code) ? code : e instanceof Error ? e.name : "Error";
}

const load = (db: DatabaseSync) => getMeta(db, KEY) ?? "{}";

/** Changes what one product has unread, writing the store only when that changed it. */
function update(db: DatabaseSync, family: string, change: (e: Entry) => void): void {
  const was = load(db);
  const state = JSON.parse(was) as Record<string, Entry>;
  const entry = state[family] ?? { failed: null, lines: {}, documents: {} };
  change(entry);
  if (entry.failed || Object.keys(entry.lines).length || Object.keys(entry.documents).length) state[family] = entry;
  else delete state[family];
  const now = JSON.stringify(state);
  if (now !== was) setMeta(db, KEY, now);
}

/** A product's whole read failed, and was undone. */
export function productFailed(db: DatabaseSync, family: string, error: unknown): void {
  update(db, family, (e) => (e.failed = kind(error)));
}

/** A product's read went through. */
export function productRead(db: DatabaseSync, family: string): void {
  update(db, family, (e) => (e.failed = null));
}

/** SQLite's result codes for a row it will not take as it is: too big, against a constraint, of the wrong type, a parameter out of range. */
const REFUSED = new Set([18, 19, 20, 25]);

/** Whether an error is the store's own fault (a full disk, an I/O error, a damaged file), not that of what was being stored: any error of SQLite's but a refused row. */
const storesOwn = (e: unknown): boolean => Object(e).code === "ERR_SQLITE_ERROR" && !REFUSED.has(Number(Object(e).errcode) & 0xff);

/**
 * Takes one record whole or not at all: runs `take`, which reads it and stores its rows, and if that
 * throws, undoes what it wrote and gives what it threw. The store's own fault is thrown on.
 */
export function taken(db: DatabaseSync, take: () => void): { error: unknown } | null {
  stmt(db, "savepoint record").run();
  try {
    take();
  } catch (error) {
    stmt(db, "rollback to record").run();
    stmt(db, "release record").run();
    forgetRecent(db);
    if (storesOwn(error)) throw error;
    return { error };
  }
  stmt(db, "release record").run();
  return null;
}

/**
 * A read without care met a line it could not take. Nothing can undo one line there, so the product's
 * read is undone whole and done again with care (ingest.ts).
 */
export class LineRefused extends Error {}

/**
 * Takes a log's line (`take` reads it and stores its rows). A line that cannot be read or stored is
 * counted and skipped for good, with nothing of it kept, so one odd line costs one line and the
 * lines after it are read. That takes a savepoint a line, which a long first read cannot afford, so
 * a read starts without care: there such a line stops it (LineRefused), to be read again with care.
 */
export function takeLine(db: DatabaseSync, family: string, log: string, take: () => void, careful: boolean): void {
  if (!careful) {
    try {
      return take();
    } catch (error) {
      throw storesOwn(error) ? error : new LineRefused("read again with care", { cause: error });
    }
  }
  const refused = taken(db, take);
  if (!refused) return;
  update(db, family, (e) => {
    const by = (e.lines[log] ??= {});
    by[kind(refused.error)] = (by[kind(refused.error)] ?? 0) + 1;
  });
}

/** A log is read again from the top (it was replaced, or got shorter): its skipped lines are counted afresh. */
export function logRestarted(db: DatabaseSync, family: string, log: string): void {
  update(db, family, (e) => delete e.lines[log]);
}

/** The documents a product could not read or store in this refresh, each with what was thrown; every other one was read, is unchanged or is gone. */
export function documentsUnread(db: DatabaseSync, family: string, failed: Record<string, unknown>): void {
  update(db, family, (e) => (e.documents = Object.fromEntries(Object.entries(failed).map(([path, error]) => [path, kind(error)]))));
}

/** Every product with something unread, in the order they were first noted. */
export function unread(db: DatabaseSync): Unread[] {
  const state = JSON.parse(load(db)) as Record<string, Entry>;
  return Object.entries(state).map(([family, e]) => {
    const skipped = Object.values(e.lines).flatMap((by) => Object.entries(by));
    const errors = [...(e.failed ? [e.failed] : []), ...skipped.map(([name]) => name), ...Object.values(e.documents)];
    return { family, label: productLabel(family), failed: e.failed !== null, lines: skipped.reduce((n, [, count]) => n + count, 0), documents: Object.keys(e.documents).length, errors: [...new Set(errors)].sort() };
  });
}
