/**
 * What the project's store (store.ts) and History's (history.ts) share about a damaged SQLite file:
 * how SQLite's error names one, and moving it out of the way. When to do so is each store's own rule.
 */
import { existsSync, renameSync } from "node:fs";

/** SQLite's result codes for a file it cannot read as a database: corrupt (CORRUPT) or not a database (NOTADB). */
export const UNREADABLE: readonly number[] = [11, 26];

/** Whether an error says a database file is damaged: never one that is busy, locked or can't be opened. */
export const unreadable = (e: unknown): boolean => UNREADABLE.includes(Number(Object(e).errcode) & 0xff);

/** A database's files, by what follows its path: the file itself last, so no one makes a new one while its old -wal is still there. */
export const FILES = ["-wal", "-shm", ""] as const;

/** Moves a database, with its -wal and -shm, to `aside`, and says where. */
export function setAside(path: string, aside: string): string {
  for (const end of FILES) if (existsSync(path + end)) renameSync(path + end, aside + end);
  return aside;
}
