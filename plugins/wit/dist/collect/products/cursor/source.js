/**
 * Cursor's activity for one project. Cursor is built on VS Code, so each opened folder has
 * User/workspaceStorage/<hash>/ with a workspace.json naming it and a state.vscdb (SQLite) whose
 * ItemTable key composer.composerData lists that workspace's conversations. The conversations
 * themselves live in User/globalStorage/state.vscdb, table cursorDiskKV: composerData:<id> and
 * bubbleId:<id>:<bubble>, JSON stored as text or as a BLOB.
 *
 * Both databases are opened read-only. Cursor may be writing them: a locked database throws, and so
 * does one that can't be opened or is damaged, so the ingest tries again on the next refresh; one
 * without Cursor's tables gives nothing.
 */
import { existsSync } from "node:fs";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
                                                      
                                                                
import { fileMark } from "../files.js";
import { projectWorkspaces } from "../workspace-storage.js";
import { composerEvents } from "./composer.js";

                                

export class CursorSource                          {
           family         = "cursor";
                   root        ;
                   user        ;

  /** @param user Cursor's User folder, holding workspaceStorage and globalStorage */
  constructor(root        , user        ) {
    this.root = root;
    this.user = user;
  }

  sources()                   {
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
function markOf(db        , global        )                {
  const g = fileMark(global), w = fileMark(db);
  if (g === null || w === null) return null;
  return [g, fileMark(`${global}-wal`), w, fileMark(`${db}-wal`)].join("|");
}

/** The conversations a workspace lists; none when it never chatted. Throws when it can't be read now, or the list isn't JSON. */
export function workspaceComposers(db        )           {
  return readOnly(db, (d) => {
    const stored = d.prepare("select value from ItemTable where key = 'composer.composerData'").get();
    const list = stored && JSON.parse(textOf(stored.value))?.allComposers;
    return Array.isArray(list) ? list.map((c      ) => c?.composerId).filter((id)               => typeof id === "string") : [];
  });
}

function workspaceEvents(db        , global        )                {
  const ids = workspaceComposers(db);
  if (!ids.length) return [];
  return readOnly(global, (d) => {
    const get = d.prepare("select value from cursorDiskKV where key = ?");
    const value = (key        ) => decode(get.get(key)?.value);
    return ids.flatMap((id) => composerEvents(value(`composerData:${id}`), (bubble) => value(`bubbleId:${id}:${bubble}`)));
  });
}

/** Runs a query on a database opened read-only. One without the table asked for gives nothing; anything else wrong throws. */
function readOnly   (path        , query                           )      {
  const db = new DatabaseSync(path, { readOnly: true });
  let rows      = [];
  try {
    rows = query(db);
  } catch (e) {
    if (!/^no such table/.test(String(Object(e).message))) throw e;
  } finally {
    db.close();
  }
  return rows;
}

/** A stored value's text: kept as a BLOB or as text. */
const textOf = (value         )         => (value instanceof Uint8Array ? new TextDecoder().decode(value) : String(value));

/** One conversation or message as JSON; junk is undefined, so the others are still read. */
function decode(value         )                   {
  try {
    const v = JSON.parse(textOf(value));
    return v && typeof v === "object" ? v : undefined;
  } catch {
    return undefined;
  }
}
