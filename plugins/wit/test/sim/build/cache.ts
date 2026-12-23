/**
 * Scenario builds cached by content hash, under the repository's test-results/sim-cache (gitignored).
 * A build is made in a temporary folder beside its final place and renamed into it, so a cached
 * folder is always whole, and two runs building the same scenario at once keep whichever finished
 * first. Playwright empties test-results/ when it starts, so the cache lasts one run of a suite.
 * A cached build is shared: a test that changes the repository copies it first.
 */
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, mkdtempSync, renameSync, rmSync } from "node:fs";
import { join, resolve } from "node:path";

export const CACHE_DIR = resolve(import.meta.dirname, "../../../../../test-results/sim-cache");

/** The sha-256 of the parts, kept apart so ("ab") and ("a", "b") differ. */
export function contentKey(...parts: string[]): string {
  const h = createHash("sha256");
  for (const p of parts) h.update(`${Buffer.byteLength(p)}:`).update(p);
  return h.digest("hex");
}

/** The folder built for `key` under `base`: made by `make` the first time, then reused. */
export function cached(key: string, make: (dir: string) => void, base = CACHE_DIR): string {
  const dir = join(base, key);
  if (existsSync(dir)) return dir;
  mkdirSync(base, { recursive: true });
  const tmp = mkdtempSync(join(base, `.${key}-`));
  try {
    make(tmp);
    renameSync(tmp, dir);
  } catch (e) {
    rmSync(tmp, { recursive: true, force: true });
    // Another run renamed the same build into place first.
    if (existsSync(dir) && ["ENOTEMPTY", "EEXIST"].includes((e as NodeJS.ErrnoException).code!)) return dir;
    throw e;
  }
  return dir;
}
