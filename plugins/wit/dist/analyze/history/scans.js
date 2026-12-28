/**
 * Tier 2's stored blob scans (DATA-15, DATA-16), as the fold reads them: the scan version, how a path's
 * blob is scanned (its scan key: its language, a root config file, or from 2.14 a path class whose
 * reader has shipped), a blob's stored scan under a key, and whether a blob is read at this scan pass
 * (its scan current and its detectors' output stored). No git and no scanner: history-scan.ts reads and
 * scans blobs into the `scans` and `detector_out` rows this reads.
 */
                                                
import { excludedPath } from "../../core/code.js";
                                                          
                                                
import { languageOf } from "../code/languages.js";
import { isHeader } from "../code/symbols.js";
import { inUniverse, pathClassOf, released } from "../code/universe.js";
import {                detectorsFor, HISTORY_SCAN_VERSION } from "./detectors.js";

/**
 * The scan pass's version (detectors.ts): raise it when a scan reads something new. A key's stored scan
 * is current from the version its scan last changed in (`sinceOf`), so a raise for some keys leaves the
 * others' scans: config scans are read as 3 left them, path classes as 4 did, and code scans from 5,
 * which keeps each line's hash (ARCH-45) and ARCH-9's owner as each function's type (ARCH-46).
 */
export { HISTORY_SCAN_VERSION };
/** The version a key's scan last changed in: a stored scan at or above it is current. */
export const sinceOf = (key        )         => (Object.values(CONFIG_KEYS).includes(key) ? 3 : key.startsWith("class:") ? 4 : 5);

/** A blob to scan, and the path it is read at. */
                                                               
/** A blob that isn't scanned as code, and why. */
                                                                
/** What resolution reads from the root's tsconfig.json (its paths) or go.mod (its module); null when it gives none. */
                                                                               
/**
 * A code blob's scan, with what History's events read from the blob (§3): its physical lines (each
 * newline-ended line, and a last line without one), the lines that skip or disable a test
 * (guardrails' SKIP_PATTERNS), and its shape, a hash of its text with each import's path blanked, so
 * an edit to import paths alone leaves it as it was; and from 2.15 one 32-bit hash per line (hunks.ts's
 * `lineHashes`, base64), from which the fold works out a commit's line hunks: figures, never a line.
 */
                                                                                                  
/** A path-class blob's scan (no scanner reads it): its class and physical lines. */
                                                         
                                                                  

/** The root files resolution reads, and their scan keys. */
export const CONFIG_KEYS                         = { "tsconfig.json": "tsconfig", "go.mod": "gomod" };

/**
 * How a path's blob is scanned: the root's tsconfig.json and go.mod by their own keys, code by its
 * language (a C or C++ header apart), any other path in the universe by its path class once the class's
 * reader has shipped (`class:<name>`, OpenAPI's JSON as `class:openapi:json`, read by its format); null
 * when nothing reads it, or for an excluded path (vendored, built, generated, lockfile or minified),
 * which History leaves out as Now does.
 */
export function scanKey(path        )                {
  if (Object.hasOwn(CONFIG_KEYS, path)) return CONFIG_KEYS[path] ;
  if (excludedPath(path)) return null;
  const language = languageOf(path);
  if (language) return (language === "c" || language === "cpp") && isHeader(path) ? `${language}:header` : language;
  const c = pathClassOf(path);
  if (!c || !released(c) || !inUniverse(path)) return null;
  return `class:${c.name}${c.name === "openapi" && /\.json$/i.test(path) ? ":json" : ""}`;
}

/** A blob's current scan under `key` (stored at or above the key's `sinceOf`); undefined when it hasn't been scanned so. */
export function scanOf(db              , blob        , key        )                         {
  const rows = db.prepare("select payload from scans where blob_id = ? and history_scan_version >= ? order by history_scan_version desc").all(blob, sinceOf(key))                         ;
  for (const r of rows) {
    const scan = (JSON.parse(r.payload)                              )[key];
    if (scan !== undefined) return scan;
  }
  return undefined;
}

/**
 * What reading a blob under `key` at this scan pass still needs, or null when it is read: its scan (when
 * none is current) and the detectors of the key whose output at their version isn't stored. A blob the
 * scan skipped (binary, large, minified) needs no detector.
 */
export function staleOf(db              , blob        , key        )                                                  {
  const scan = scanOf(db, blob, key);
  if (scan !== undefined && "skipped" in scan) return null;
  const have = new Set(
    (db.prepare("select detector_id as id, detector_version as v from detector_out where blob_id = ? and path_class = ?").all(blob, key)                               ).map((r) => `${r.id}@${r.v}`),
  );
  const detectors = detectorsFor(key).filter((d) => !have.has(`${d.id}@${d.version}`));
  return scan === undefined || detectors.length ? { scan: scan === undefined, detectors } : null;
}

/** Drops the scans older than every key's, and detector output no detector's version names: what a completed fill leaves no use for. */
export function dropStale(db              , detectors                     )       {
  // A row older than this version is kept while it holds a scan still current under its key.
  const drop = db.prepare("delete from scans where blob_id = ? and history_scan_version = ?");
  for (const r of db.prepare("select blob_id as blob, history_scan_version as v, payload from scans where history_scan_version < ?").all(HISTORY_SCAN_VERSION)                                                  )
    if (!Object.keys(JSON.parse(r.payload)).some((k) => r.v >= sinceOf(k))) drop.run(r.blob, r.v);
  const live = JSON.stringify(detectors.map((d) => `${d.id}@${d.version}`));
  db.prepare("delete from detector_out where detector_id || '@' || detector_version not in (select value from json_each(?))").run(live);
}
