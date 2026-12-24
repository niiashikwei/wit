/**
 * Tier 2's blob scans (DATA-15): the filler reads blobs' bytes (one `cat-file --batch` per piece, never
 * fetching what a partial clone lacks) and scans each with `scanBlob`, which adds to the scanner's figures
 * each function's owner, decorators and fingerprint and each type's bases, members and decorators.
 *
 * Scans are content-addressed: one `scans` row per blob and HISTORY_SCAN_VERSION, so a blob any number of
 * paths and commits share is read once, and a fill run again reads nothing. What a blob scans to depends on
 * the language its path is read as, so the row's payload holds one scan per scan key (`scanKey`: the
 * language, and for C and C++ whether the path is a header, which decides what a header exports): the same
 * bytes renamed from `.js` to `.ts` are scanned again under the new key into the same row. Path facts
 * (tests, generated, excluded) are the fold's, never the scan's.
 *
 * What isn't code is recorded rather than scanned: a binary (a NUL byte), a blob over the size cap (known
 * from its size when Tier 0 sized it, so it is never read), minified text. CRLF reads as LF. A blob git
 * doesn't have is marked missing and never asked for again.
 *
 * A piece reads at most `max` blobs (200), `chunk` (25) per `cat-file`, and stops reading once `budgetMs`
 * (50 ms) is spent, so each piece and its transaction stay short; what it didn't scan is the next piece's. It
 * looks at no more of what it is asked for than that, and one more.
 */
import { createHash } from "node:crypto";
import type { DatabaseSync } from "node:sqlite";
import { scanBlob } from "../analyze/code/scan.ts";
import { type ConfigScan, HISTORY_SCAN_VERSION, type Need, scanKey, scanOf, type StoredScan } from "../analyze/history/scans.ts";
import { MAX_BYTES, minified, tsPathsOf } from "./codescan.ts";
import { GitReadFailed } from "./history-meta.ts";
import { markBlobs } from "./history-rows.ts";
import { SKIP_PATTERNS } from "../improve/guardrails.ts";
import { goModulePath } from "./testreports.ts";

/** Blobs' bytes by id (null: git doesn't have it), or null when the read failed. */
export type ReadBlobs = (oids: string[]) => Map<string, Buffer | null> | null;
export { HISTORY_SCAN_VERSION, type Need, scanKey, scanOf, type StoredScan };

/** How each root config file is read, by its path. */
const CONFIGS: Record<string, (text: string) => ConfigScan["config"]> = { "tsconfig.json": tsPathsOf, "go.mod": goModulePath };

/**
 * The first `most` blobs still to scan (each once, with every key it is wanted under), in the order asked. Only
 * as far into `needs` as that: a commit at xl asks for 20,000 blobs, and every piece of its scan for the same list.
 */
function todo(db: DatabaseSync, needs: Need[], most: number) {
  const missing = db.prepare("select available = 'missing' as gone, size from blobs where id = ?");
  const by = new Map<number, { oid: string; size: number | null; keys: Map<string, string> }>();
  for (const n of needs) {
    if (by.size === most) break;
    const key = scanKey(n.path);
    if (key === null || scanOf(db, n.blob, key) !== undefined) continue;
    const row = missing.get(n.blob) as { gone: number; size: number | null };
    if (row.gone) continue;
    const b = by.get(n.blob) ?? { oid: n.oid, size: row.size, keys: new Map<string, string>() };
    // One path per key is enough: the key decides the scan.
    if (!b.keys.has(key)) b.keys.set(key, n.path);
    by.set(n.blob, b);
  }
  return [...by.entries()].map(([blob, b]) => ({ blob, ...b }));
}

/** What one blob's bytes scan to under `path`'s key. */
function scanBytes(bytes: Buffer, path: string, maxBytes: number): StoredScan {
  if (bytes.length > maxBytes) return { skipped: "large" };
  if (bytes.subarray(0, 8000).includes(0)) return { skipped: "binary" };
  const text = bytes.toString("utf8").replace(/\r\n/g, "\n");
  if (Object.hasOwn(CONFIGS, path)) return { config: CONFIGS[path]!(text) };
  if (minified(text)) return { skipped: "minified" };
  // The key came from the path's language, so the scanner reads it.
  const scan = scanBlob(path, text)!;
  const lines = text.split("\n");
  const skips = lines.filter((l) => SKIP_PATTERNS.some((p) => p.test(l))).length;
  for (const i of scan.imports) lines[i.line - 1] = lines[i.line - 1]!.replace(i.spec, "");
  const shape = createHash("sha256").update(lines.join("\n")).digest("hex").slice(0, 16);
  const newlines = text.length - text.replaceAll("\n", "").length;
  return { ...scan, lines: newlines + (text && !text.endsWith("\n") ? 1 : 0), skips, shape };
}

/**
 * One piece of Tier 2's scanning: the next blobs `needs` asks for that have no scan yet (at most `max`),
 * read `chunk` at a time and scanned until `budgetMs` is spent (checked between chunks, so nothing read
 * is thrown away), and the writes; done when nothing is left. A read that fails, or leaves a blob
 * unanswered, is a failed git read: nothing is written.
 */
export function scanPiece(
  db: DatabaseSync,
  needs: Need[],
  read: ReadBlobs,
  { max = 200, chunk = 25, budgetMs = 50, now = () => performance.now(), maxBytes = MAX_BYTES }: { max?: number; chunk?: number; budgetMs?: number; now?: () => number; maxBytes?: number } = {},
): { done: boolean; write: () => void } {
  // One past the piece's most, to know whether anything is left after it.
  const left = todo(db, needs, max + 1);
  const batch = left.slice(0, max);
  const known = (b: (typeof batch)[number]) => b.size !== null && b.size > maxBytes;
  const scanned: { blob: number; scans: [string, StoredScan][] }[] = [];
  const gone: number[] = [];
  const start = now();
  for (let i = 0; i < batch.length && (i === 0 || now() - start < budgetMs); i += chunk) {
    const part = batch.slice(i, i + chunk);
    const ask = part.filter((b) => !known(b)).map((b) => b.oid);
    const bytes = read(ask);
    if (!bytes) throw new GitReadFailed("cat-file --batch failed");
    const unanswered = ask.find((oid) => !bytes.has(oid));
    if (unanswered) throw new GitReadFailed(`cat-file --batch gave no answer for ${unanswered}`);
    for (const b of part) {
      const got = known(b) ? undefined : bytes.get(b.oid)!;
      if (got === null) gone.push(b.blob);
      else scanned.push({ blob: b.blob, scans: [...b.keys].map(([key, path]) => [key, got ? scanBytes(got, path, maxBytes) : { skipped: "large" }]) });
    }
  }
  return {
    done: scanned.length + gone.length === left.length,
    write: () => {
      const get = db.prepare("select payload from scans where blob_id = ? and history_scan_version = ?");
      const put = db.prepare("insert or replace into scans (blob_id, history_scan_version, payload) values (?, ?, ?)");
      for (const s of scanned) {
        const old = get.get(s.blob, HISTORY_SCAN_VERSION) as { payload: string } | undefined;
        put.run(s.blob, HISTORY_SCAN_VERSION, JSON.stringify({ ...(old ? JSON.parse(old.payload) : {}), ...Object.fromEntries(s.scans) }));
      }
      markBlobs(db, scanned.map((s) => s.blob), "read");
      markBlobs(db, gone, "missing");
    },
  };
}

/** Once a fill under this HISTORY_SCAN_VERSION completes, the scans older versions left are dropped. */
export function dropOldScans(db: DatabaseSync): void {
  db.prepare("delete from scans where history_scan_version < ?").run(HISTORY_SCAN_VERSION);
}
