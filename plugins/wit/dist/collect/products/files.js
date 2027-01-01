/**
 * Small file readers shared by the product adapters. Those that find what a product keeps are
 * forgiving: a missing or broken file is "nothing there". A document is not: one that can't be read or
 * parsed throws, so that it is noted and tried again (unread.ts, DATA-17).
 */
import { join } from "node:path";
import { closeSync, existsSync, openSync, readdirSync, readFileSync, readSync, statSync } from "node:fs";
                                             
                                                

export function readJson         (path        )           {
  try {
    return JSON.parse(readFileSync(path, "utf8"))     ;
  } catch {
    return null;
  }
}

export function list(dir        )           {
  try {
    return readdirSync(dir);
  } catch {
    return [];
  }
}

/** Every file under a folder, at any depth, as paths inside it. */
export function listDeep(dir        )           {
  try {
    return readdirSync(dir, { recursive: true, withFileTypes: true })
      .filter((e) => e.isFile())
      .map((e) => join(e.parentPath, e.name).slice(dir.length + 1));
  } catch {
    return [];
  }
}

/** The whole lines in a file's first `maxBytes`: enough to read a log's header without reading the log. */
export function headLines(path        , maxBytes = 1024 * 1024)           {
  let fd        ;
  try {
    fd = openSync(path, "r");
  } catch {
    return [];
  }
  try {
    const buf = Buffer.alloc(maxBytes);
    const text = buf.subarray(0, readSync(fd, buf, 0, maxBytes, 0)).toString("utf8");
    return text.slice(0, text.lastIndexOf("\n") + 1).split("\n").slice(0, -1);
  } finally {
    closeSync(fd);
  }
}

export const exists = (path        ) => existsSync(path);

/** What changes whenever a file does: its size and modified time; null when it's gone. */
export function fileMark(path        )                {
  try {
    const s = statSync(path);
    return `${s.size}:${s.mtimeMs}`;
  } catch {
    return null;
  }
}

/** SQLite's result codes for a database another connection holds: SQLITE_BUSY and SQLITE_LOCKED. */
const BUSY = new Set([5, 6]);

/** Whether an error says the product holds its database busy or locked: the one failure to read that is worth waiting out in silence. */
export const isBusy = (e         )          => BUSY.has(Number(Object(e).errcode) & 0xff);

/** Whether a path is the folder itself or inside it. */
export const isInside = (path        , root        ) => path === root || path.startsWith(`${root}/`);

/** A JSON document a tool rewrites in place, as a source read whole when it changes. Throws when it can't be read or isn't JSON (half-written, say). */
export function jsonDocument(path        , events                                 )                 {
  return {
    kind: "snapshot",
    path,
    mark: () => fileMark(path),
    read: () => events(JSON.parse(readFileSync(path, "utf8"))),
  };
}
