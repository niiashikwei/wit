/**
 * history.db as the server, MCP and ingest reach it besides `openHistory` (DATA-15): the requests
 * they add for the filler (the filler alone reads and deletes them, `collect/fill.ts`), reading a
 * file a filler built without writing to it, and hearing a filler in another process write.
 */
import { existsSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import { HISTORY_VERSION, historyPath, openHistory } from "./history.ts";

/** What a request asks the filler for: a page's or MCP's priority range, a range's intent, or new commits after HEAD or the refs moved. */
export type RequestKind = "priority" | "head moved" | "intent";

/** Adds a request for the filler, of a kind it knows, at `at` (wall-clock ms); ids are never reused. */
export function addRequest(db: DatabaseSync, kind: RequestKind, payload: string | null, at: number): void {
  db.prepare("insert into history_requests (kind, payload, at) values (?, ?, ?)").run(kind, payload, at);
}

/** Adds a request unless one of the same kind and payload is still there (a read asking again adds nothing). */
export function addRequestOnce(db: DatabaseSync, kind: RequestKind, payload: string, at: number): void {
  if (!db.prepare("select 1 from history_requests where kind = ? and payload = ?").get(kind, payload)) addRequest(db, kind, payload, at);
}

const pragma = (db: DatabaseSync, name: "user_version" | "data_version") => (db.prepare(`pragma ${name}`).get() as Record<string, number>)[name]!;

/**
 * `read`'s answer from `root`'s history.db, opened read-only and closed after, or null when there is
 * nothing to read: no file (none is made), one SQLite can't open or read, or one no filler has built
 * at this Wit's version. Under :memory: it reads the process's own connection. A throw from `read`
 * is its own.
 */
export function readHistory<T>(root: string, read: (db: DatabaseSync) => T, { path = historyPath(root) }: { path?: string | null } = {}): T | null {
  if (path !== null && !existsSync(path)) return null;
  let db: DatabaseSync | undefined;
  try {
    let built: boolean;
    try {
      db = path === null ? openHistory(root, { path })!.db : new DatabaseSync(path, { readOnly: true });
      built = pragma(db, "user_version") === HISTORY_VERSION;
    } catch {
      return null;
    }
    return built ? read(db) : null;
  } finally {
    if (path !== null) db?.close();
  }
}

/** Hears writes to history.db made by any other connection (a filler in another process), through its data_version. */
export interface HistoryWatch {
  /**
   * Whether `root`'s history.db was written by another connection since the last look: never on the
   * first look, while there is no file or one it can't read (looked at again next time), or under
   * :memory:, where nothing else writes it.
   */
  moved(root: string, path?: string | null): boolean;
  /** Closes what it holds open for `root`: the next look starts again. */
  forget(root: string): void;
  /** Closes everything it holds open. */
  close(): void;
}

export function watchHistory(): HistoryWatch {
  const held = new Map<string, { db: DatabaseSync; version: number | null }>();
  const forget = (root: string) => {
    held.get(root)?.db.close();
    held.delete(root);
  };
  return {
    moved(root, path = historyPath(root)) {
      if (path === null) return false;
      try {
        let w = held.get(root);
        if (!w) {
          if (!existsSync(path)) return false;
          held.set(root, (w = { db: new DatabaseSync(path, { readOnly: true }), version: null }));
        }
        const v = pragma(w.db, "data_version");
        const moved = w.version !== null && v !== w.version;
        w.version = v;
        return moved;
      } catch {
        forget(root);
        return false;
      }
    },
    forget,
    close: () => {
      for (const root of [...held.keys()]) forget(root);
    },
  };
}
