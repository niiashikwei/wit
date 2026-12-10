/** Small, forgiving file readers shared by the product adapters: a missing or broken file is "nothing there". */
import { join } from "node:path";
import { closeSync, existsSync, openSync, readdirSync, readFileSync, readSync, statSync } from "node:fs";
import type { ParsedEvent } from "./port.ts";
import type { SnapshotSource } from "./port.ts";

export function readJson<T = any>(path: string): T | null {
  try {
    return JSON.parse(readFileSync(path, "utf8")) as T;
  } catch {
    return null;
  }
}

export function readText(path: string): string | null {
  try {
    return readFileSync(path, "utf8");
  } catch {
    return null;
  }
}

export function list(dir: string): string[] {
  try {
    return readdirSync(dir);
  } catch {
    return [];
  }
}

/** Every file under a folder, at any depth, as paths inside it. */
export function listDeep(dir: string): string[] {
  try {
    return readdirSync(dir, { recursive: true, withFileTypes: true })
      .filter((e) => e.isFile())
      .map((e) => join(e.parentPath, e.name).slice(dir.length + 1));
  } catch {
    return [];
  }
}

/** The whole lines in a file's first `maxBytes`: enough to read a log's header without reading the log. */
export function headLines(path: string, maxBytes = 1024 * 1024): string[] {
  let fd: number;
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

export const exists = (path: string) => existsSync(path);

/** What changes whenever a file does: its size and modified time; null when it's gone. */
export function fileMark(path: string): string | null {
  try {
    const s = statSync(path);
    return `${s.size}:${s.mtimeMs}`;
  } catch {
    return null;
  }
}

/** Whether a path is the folder itself or inside it. */
export const isInside = (path: string, root: string) => path === root || path.startsWith(`${root}/`);

/** A JSON document a tool rewrites in place, as a source read whole when it changes. Junk gives no events. */
export function jsonDocument(path: string, events: (doc: unknown) => ParsedEvent[]): SnapshotSource {
  return {
    kind: "snapshot",
    path,
    mark: () => fileMark(path),
    read: () => {
      const doc = readJson(path);
      return doc === null ? [] : events(doc);
    },
  };
}
