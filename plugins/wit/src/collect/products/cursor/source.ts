/**
 * Cursor's activity for one project. Cursor is built on VS Code, so each opened folder has
 * User/workspaceStorage/<hash>/ with a workspace.json naming it and a state.vscdb (SQLite) whose
 * ItemTable key composer.composerData lists that workspace's conversations. The conversations
 * themselves live in User/globalStorage/state.vscdb, table cursorDiskKV: composerData:<id> and
 * bubbleId:<id>:<bubble>, JSON stored as text or as a BLOB.
 *
 * Both databases are opened read-only. Cursor may be writing them: a locked database throws, so
 * the ingest tries again on the next refresh; one that isn't a database, or isn't Cursor's, gives nothing.
 */
import { existsSync } from "node:fs";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import type { Family, ParsedEvent } from "../port.ts";
import type { SnapshotSource, SourceAdapter } from "../port.ts";
import { fileMark } from "../files.ts";
import { projectWorkspaces } from "../workspace-storage.ts";
import { composerEvents } from "./composer.ts";

type Json = Record<string, any>;

/** SQLite's result codes for a database another connection holds: SQLITE_BUSY and SQLITE_LOCKED. */
const BUSY = new Set([5, 6]);

export class CursorSource implements SourceAdapter {
  readonly family: Family = "cursor";
  private readonly root: string;
  private readonly user: string;

  /** @param user Cursor's User folder, holding workspaceStorage and globalStorage */
  constructor(root: string, user: string) {
    this.root = root;
    this.user = user;
  }

  sources(): SnapshotSource[] {
    const global = join(this.user, "globalStorage", "state.vscdb");
    return projectWorkspaces(join(this.user, "workspaceStorage"), this.root)
      .map((ws) => join(ws, "state.vscdb"))
      .filter((db) => existsSync(db))
      .map((db) => ({
        kind: "snapshot",
        path: db,
        mark: () => markOf(db, global),
        read: () => workspaceEvents(db, global),
      }));
  }
}

/** Changes when either database does, including writes still in their write-ahead logs. */
function markOf(db: string, global: string): string | null {
  const g = fileMark(global), w = fileMark(db);
  if (g === null || w === null) return null;
  return [g, fileMark(`${global}-wal`), w, fileMark(`${db}-wal`)].join("|");
}

/** The conversations a workspace lists; none when it never chatted. Throws when Cursor holds it locked. */
export function workspaceComposers(db: string): string[] {
  return readOnly(db, (d) => {
    const list = decode(d.prepare("select value from ItemTable where key = 'composer.composerData'").get()?.value)?.allComposers;
    return Array.isArray(list) ? list.map((c: Json) => c?.composerId).filter((id): id is string => typeof id === "string") : [];
  });
}

function workspaceEvents(db: string, global: string): ParsedEvent[] {
  const ids = workspaceComposers(db);
  if (!ids.length) return [];
  return readOnly(global, (d) => {
    const get = d.prepare("select value from cursorDiskKV where key = ?");
    const value = (key: string) => decode(get.get(key)?.value);
    return ids.flatMap((id) => composerEvents(value(`composerData:${id}`), (bubble) => value(`bubbleId:${id}:${bubble}`)));
  });
}

/** Runs a query on a database opened read-only. Busy throws; anything else wrong gives nothing. */
function readOnly<T>(path: string, query: (db: DatabaseSync) => T[]): T[] {
  let db: DatabaseSync | undefined;
  let rows: T[] = [];
  try {
    db = new DatabaseSync(path, { readOnly: true });
    rows = query(db);
  } catch (e) {
    if (BUSY.has(Number((e as { errcode?: number }).errcode) & 0xff)) throw e;
  } finally {
    db?.close();
  }
  return rows;
}

/** A stored value as JSON: a BLOB or text; junk is undefined. */
function decode(value: unknown): Json | undefined {
  try {
    const text = value instanceof Uint8Array ? new TextDecoder().decode(value) : String(value);
    const v = JSON.parse(text);
    return v && typeof v === "object" ? v : undefined;
  } catch {
    return undefined;
  }
}
