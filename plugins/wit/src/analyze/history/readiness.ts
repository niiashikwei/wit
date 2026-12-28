/**
 * How far History has read a range (§0 Readiness), one of tier0 < tier1 < tier2 < complete, the names
 * every answer, spec and bench row uses. Worked out from history.db's rows alone, so it is the same
 * whoever asks and however the answer travels.
 */
import type { DatabaseSync } from "node:sqlite";
import { PASS, UNTOUCHED } from "../../collect/history-meta.ts";
import { getMeta } from "../../core/store.ts";
import { SCAN_PASS } from "./detectors.ts";
import { FOLD_BASE, FOLDED, MODULE_KEY } from "./fold-rows.ts";

export type Readiness = "tier0" | "tier1" | "tier2" | "complete";

/**
 * A range (A, B]'s readiness, by position, or null below tier0. tier0: the metadata pass holds the
 * horizon and both ends, every file untouched in it has its life, and every blob of a span in [A, B]
 * is sized or known missing; no blob content is read. From there the fold: tier2 once it has folded
 * from at or below A to past A, complete once it has reached B (its spans then hold every flag of the
 * range). Tier 1 (sized and classified without the fold) is not used: tier0 goes straight to tier2.
 * The fold reads a commit only once every blob it needs is read at this scan pass (DATA-16), so a fold
 * made under another scan pass (its module key names another, or none: a 2.13 store) counts as no fold:
 * the range reads below complete until it is folded again.
 */
export function readiness(db: DatabaseSync, { from, to }: { from: number; to: number }): Readiness | null {
  // Set by Tier 0 once the pass holds the horizon; a read from the start clears it.
  if (getMeta(db, UNTOUCHED) !== "1") return null;
  const held = db.prepare("select min(pos) as lo, max(pos) as hi from commits_pos").get() as { lo: number | null; hi: number | null };
  if (held.lo === null || from < held.lo || to > held.hi!) return null;
  const folded = foldedFrom(db, from);
  if (folded !== null) {
    if (folded >= to) return "complete";
    if (folded > from) return "tier2";
  }
  return unsizedBlobs(db, { from, to }, 1).length ? null : "tier0";
}

/** How far the fold has read from `from` under this scan pass; null when it hasn't (no fold, one from above `from`, or one under another scan pass). */
function foldedFrom(db: DatabaseSync, from: number): number | null {
  const [base, folded, key] = [getMeta(db, FOLD_BASE), getMeta(db, FOLDED), getMeta(db, MODULE_KEY)];
  const current = key !== null && (JSON.parse(key) as unknown[])[3] === SCAN_PASS;
  return current && base !== null && folded !== null && Number(base) <= from ? Number(folded) : null;
}

/** The share of (A, B] the fold has read under this scan pass, 0 to 100 (an empty range is read): "reading… k%" until complete. */
export function readShare(db: DatabaseSync, { from, to }: { from: number; to: number }): number {
  if (to <= from) return 100;
  const folded = foldedFrom(db, from);
  return folded === null ? 0 : Math.floor((100 * Math.min(Math.max(folded - from, 0), to - from)) / (to - from));
}

/** Up to `limit` blobs of a span in [A, B] that are neither sized nor known missing: what keeps the range below tier0, and what Tier 0 checks next. */
export function unsizedBlobs(db: DatabaseSync, { from, to }: { from: number; to: number }, limit: number): string[] {
  const rows = db
    .prepare("select distinct b.oid from file_spans f join blobs b on b.id = f.blob_id where f.from_pos <= ? and (f.to_pos is null or f.to_pos > ?) and b.size is null and b.available = 'unread' limit ?")
    .all(to, from, limit) as { oid: string }[];
  return rows.map((r) => r.oid);
}

/**
 * Whole-horizon progress (`horizon: {filled, total}`), apart from any range's readiness: the
 * first-parent commits History holds of the ones it covers, up to `limits.horizon` from the main
 * branch's tip. Once the pass is done, what it holds is the whole of it (a shallow or partial clone
 * may give fewer).
 */
export function horizonProgress(db: DatabaseSync, limits: { horizon: number }): { filled: number; total: number } {
  const r = db.prepare("select count(*) as n, max(pos) as top from commits_pos").get() as { n: number; top: number | null };
  const filled = Math.min(r.n, limits.horizon);
  if (getMeta(db, PASS) === "done") return { filled, total: filled };
  return { filled, total: r.top === null ? 0 : Math.min(limits.horizon, r.top + 1) };
}
