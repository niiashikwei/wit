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
 *
 * The detectors run in the same pass (DATA-16, detectors.ts): each detector the blob's key names, on its
 * text, after the scanner and reading its tokens (`sharingLex`), its output written to `detector_out` in
 * the piece's transaction. A blob whose scan is current but whose detectors haven't run at their version
 * (a store an older Wit filled) is read again for them alone; a path-class blob's scan is its class and
 * lines.
 */
import { createHash } from "node:crypto";
import type { DatabaseSync } from "node:sqlite";
import { scanBlob } from "../analyze/code/scan.ts";
import { lineHashes } from "../analyze/history/hunks.ts";
import { sharingLex } from "../analyze/code/tokenize.ts";
import { type Detector, DETECTORS, detect, type DetectorOut } from "../analyze/history/detectors.ts";
import { type ConfigScan, dropStale, HISTORY_SCAN_VERSION, type Need, scanKey, scanOf, staleOf, type StoredScan } from "../analyze/history/scans.ts";
import { MAX_BYTES, minified, tsPathsOf } from "./codescan.ts";
import { GitReadFailed } from "./history-meta.ts";
import { markBlobs } from "./history-rows.ts";
import { SKIP_PATTERNS } from "../improve/guardrails.ts";
import { READERS } from "../analyze/schema/sources.ts";
import { goModulePath } from "./testreports.ts";

/** Blobs' bytes by id (null: git doesn't have it), or null when the read failed. */
export type ReadBlobs = (oids: string[]) => Map<string, Buffer | null> | null;
export { HISTORY_SCAN_VERSION, type Need, scanKey, scanOf, type StoredScan };

/** How each root config file is read, by its path. */
const CONFIGS: Record<string, (text: string) => ConfigScan["config"]> = { "tsconfig.json": tsPathsOf, "go.mod": goModulePath };

/** What a blob is still read for under one key: the path it is read at, whether its scan is wanted, and the detectors to run. */
type Want = { path: string; scan: boolean; detectors: Detector[] };

/**
 * The first `most` blobs still to read (each once, with every key it is wanted under), in the order asked. Only
 * as far into `needs` as that: a commit at xl asks for 20,000 blobs, and every piece of its scan for the same list.
 */
function todo(db: DatabaseSync, needs: Need[], most: number) {
  const missing = db.prepare("select available = 'missing' as gone, size from blobs where id = ?");
  const by = new Map<number, { oid: string; size: number | null; keys: Map<string, Want> }>();
  for (const n of needs) {
    if (by.size === most) break;
    const key = scanKey(n.path);
    const stale = key === null ? null : staleOf(db, n.blob, key);
    if (!stale) continue;
    const row = missing.get(n.blob) as { gone: number; size: number | null };
    if (row.gone) continue;
    const b = by.get(n.blob) ?? { oid: n.oid, size: row.size, keys: new Map<string, Want>() };
    // One path per key is enough: the key decides the scan.
    if (!b.keys.has(key!)) b.keys.set(key!, { path: n.path, ...stale });
    by.set(n.blob, b);
  }
  return [...by.entries()].map(([blob, b]) => ({ blob, ...b }));
}

/** A blob's text's physical lines: each newline-ended line, and a last line without one. */
const lineCount = (text: string) => text.length - text.replaceAll("\n", "").length + (text && !text.endsWith("\n") ? 1 : 0);

/** What one code blob's text scans to under `path`'s key. */
function codeScan(text: string, path: string): StoredScan {
  // The key came from the path's language, so the scanner reads it.
  const scan = scanBlob(path, text)!;
  const lines = text.split("\n");
  const skips = lines.filter((l) => SKIP_PATTERNS.some((p) => p.test(l))).length;
  for (const i of scan.imports) lines[i.line - 1] = lines[i.line - 1]!.replace(i.spec, "");
  const shape = createHash("sha256").update(lines.join("\n")).digest("hex").slice(0, 16);
  return { ...scan, lines: lineCount(text), skips, shape, hashes: lineHashes(text) };
}

/** What one blob's bytes read to under `key` (at `want.path`): its scan, if wanted, and its detectors' output. */
function readBytes(bytes: Buffer, key: string, want: Want, maxBytes: number): { scan?: StoredScan; out: DetectorOut[] } {
  if (bytes.length > maxBytes) return { scan: { skipped: "large" }, out: [] };
  if (bytes.subarray(0, 8000).includes(0)) return { scan: { skipped: "binary" }, out: [] };
  const text = bytes.toString("utf8").replace(/\r\n/g, "\n");
  if (Object.hasOwn(CONFIGS, want.path)) return { scan: { config: CONFIGS[want.path]!(text) }, out: [] };
  if (minified(text)) return { scan: { skipped: "minified" }, out: [] };
  return sharingLex(() => {
    const scan = !want.scan ? undefined : key.startsWith("class:") ? { class: key.split(":")[1]!, lines: lineCount(text) } : codeScan(text, want.path);
    return { ...(scan ? { scan } : {}), out: detect(key, text, { only: want.detectors }) };
  });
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
  const scanned: { blob: number; scans: [string, StoredScan][]; out: [string, DetectorOut][] }[] = [];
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
      if (got === null) {
        gone.push(b.blob);
        continue;
      }
      const s: (typeof scanned)[number] = { blob: b.blob, scans: [], out: [] };
      for (const [key, want] of b.keys) {
        const r = got ? readBytes(got, key, want, maxBytes) : { scan: { skipped: "large" } as StoredScan, out: [] };
        if (r.scan) s.scans.push([key, r.scan]);
        for (const o of r.out) s.out.push([key, o]);
      }
      scanned.push(s);
    }
  }
  return {
    done: scanned.length + gone.length === left.length,
    write: () => {
      const get = db.prepare("select payload from scans where blob_id = ? and history_scan_version = ?");
      const put = db.prepare("insert or replace into scans (blob_id, history_scan_version, payload) values (?, ?, ?)");
      const putOut = db.prepare("insert or replace into detector_out (blob_id, detector_id, detector_version, path_class, payload) values (?, ?, ?, ?, ?)");
      for (const s of scanned) {
        if (s.scans.length) {
          const old = get.get(s.blob, HISTORY_SCAN_VERSION) as { payload: string } | undefined;
          put.run(s.blob, HISTORY_SCAN_VERSION, JSON.stringify({ ...(old ? JSON.parse(old.payload) : {}), ...Object.fromEntries(s.scans) }));
        }
        for (const [key, o] of s.out) putOut.run(s.blob, o.id, o.version, key, o.payload);
      }
      markBlobs(db, scanned.map((s) => s.blob), "read");
      markBlobs(db, gone, "missing");
    },
  };
}

/** Once a fill under this scan pass completes, the scans no key reads as current and the output of detector versions no detector has are dropped. */
export function dropOldScans(db: DatabaseSync): void {
  dropStale(db, DETECTORS);
}

/** The `schema` detector: which schema readers keep a blob's text. */
const SCHEMA = DETECTORS.find((d) => d.id === "schema")!;

/**
 * The schema replay's text reader for the fold (ARCH-35): a file's text (CRLF read as LF) when a schema
 * reader that claims its path keeps it, by the scan pass's `schema` output, so the filler reads no other;
 * "" for any other file (no reader would keep it, so the replay holds it as one it doesn't keep) and for
 * a blob the pass didn't read as text (binary, large, minified, missing). A read that fails is a failed git read.
 */
export function schemaText(db: DatabaseSync, read: ReadBlobs): (f: { path: string; blob: number; oid: string }) => string {
  const keepsOf = db.prepare("select payload from detector_out where blob_id = ? and detector_id = ? and detector_version = ? and path_class = ?");
  return (f) => {
    const key = scanKey(f.path);
    const row = (key === null ? undefined : keepsOf.get(f.blob, SCHEMA.id, SCHEMA.version, key)) as { payload: string } | undefined;
    const keeps: string[] = row ? JSON.parse(row.payload).keeps : [];
    if (!READERS.some((r) => r.claims(f.path) && keeps.includes(r.id))) return "";
    const bytes = read([f.oid])?.get(f.oid);
    if (!bytes) throw new GitReadFailed(`cat-file --batch gave no text for ${f.oid}`);
    return bytes.toString("utf8").replace(/\r\n/g, "\n");
  };
}
