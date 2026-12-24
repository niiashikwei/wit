/**
 * Tier 2's stored blob scans (DATA-15), as the fold reads them: the scan version, how a path's blob is
 * scanned (its scan key), and a blob's stored scan under a key. No git and no scanner: history-scan.ts
 * reads and scans blobs into the `scans` rows this reads.
 */
import type { DatabaseSync } from "node:sqlite";
import { excludedPath } from "../../core/code.ts";
import type { ResolveContext } from "../codebaseTypes.ts";
import type { BlobScan } from "../code/scan.ts";
import { languageOf } from "../code/languages.ts";
import { isHeader } from "../code/symbols.ts";

/** Raise when a blob scan reads something new: every blob is scanned again, and older rows are dropped once a fill completes. */
export const HISTORY_SCAN_VERSION = 3;

/** A blob to scan, and the path it is read at. */
export type Need = { blob: number; oid: string; path: string };
/** A blob that isn't scanned as code, and why. */
export type Skip = { skipped: "binary" | "large" | "minified" };
/** What resolution reads from the root's tsconfig.json (its paths) or go.mod (its module); null when it gives none. */
export type ConfigScan = { config: ResolveContext["tsPaths"] | string | null };
/**
 * A code blob's scan, with what History's events read from the blob (§3): its physical lines (each
 * newline-ended line, and a last line without one), the lines that skip or disable a test
 * (guardrails' SKIP_PATTERNS), and its shape, a hash of its text with each import's path blanked, so
 * an edit to import paths alone leaves it as it was.
 */
export type CodeScan = BlobScan & { lines: number; skips: number; shape: string };
export type StoredScan = CodeScan | Skip | ConfigScan;

/** The root files resolution reads, and their scan keys. */
export const CONFIG_KEYS: Record<string, string> = { "tsconfig.json": "tsconfig", "go.mod": "gomod" };

/**
 * How a path's blob is scanned: the root's tsconfig.json and go.mod by their own keys, code by its
 * language (a C or C++ header apart); null when no scanner reads it, or for an excluded path (vendored,
 * built, generated, lockfile or minified), which History leaves out as Now does.
 */
export function scanKey(path: string): string | null {
  if (Object.hasOwn(CONFIG_KEYS, path)) return CONFIG_KEYS[path]!;
  const language = excludedPath(path) ? null : languageOf(path);
  if (!language) return null;
  return (language === "c" || language === "cpp") && isHeader(path) ? `${language}:header` : language;
}

/** A blob's scan under `key` at this HISTORY_SCAN_VERSION; undefined when it hasn't been scanned so. */
export function scanOf(db: DatabaseSync, blob: number, key: string): StoredScan | undefined {
  const row = db.prepare("select payload from scans where blob_id = ? and history_scan_version = ?").get(blob, HISTORY_SCAN_VERSION) as { payload: string } | undefined;
  return row ? (JSON.parse(row.payload) as Record<string, StoredScan>)[key] : undefined;
}
