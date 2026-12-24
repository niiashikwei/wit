/**
 * How far History has read a range (§0 Readiness), one of tier0 < tier1 < tier2 < complete, the names
 * every answer, spec and bench row uses. Worked out from history.db's rows alone, so it is the same
 * whoever asks and however the answer travels.
 */
                                                
import { PASS, UNTOUCHED } from "../../collect/history-meta.js";
import { getMeta } from "../../core/store.js";
import { FOLD_BASE, FOLDED } from "./fold-rows.js";

                                                                 

/**
 * A range (A, B]'s readiness, by position, or null below tier0. tier0: the metadata pass holds the
 * horizon and both ends, every file untouched in it has its life, and every blob of a span in [A, B]
 * is sized or known missing; no blob content is read. From there the fold: tier2 once it has folded
 * from at or below A to past A, complete once it has reached B (its spans then hold every flag of the
 * range). Tier 1 (sized and classified without the fold) is not used: tier0 goes straight to tier2.
 */
export function readiness(db              , { from, to }                              )                   {
  // Set by Tier 0 once the pass holds the horizon; a read from the start clears it.
  if (getMeta(db, UNTOUCHED) !== "1") return null;
  const held = db.prepare("select min(pos) as lo, max(pos) as hi from commits_pos").get()                                            ;
  if (held.lo === null || from < held.lo || to > held.hi ) return null;
  const [base, folded] = [getMeta(db, FOLD_BASE), getMeta(db, FOLDED)].map((v) => (v === null ? null : Number(v)));
  if (base !== null && folded !== null && base  <= from) {
    if (folded  >= to) return "complete";
    if (folded  > from) return "tier2";
  }
  return unsizedBlobs(db, { from, to }, 1).length ? null : "tier0";
}

/** Up to `limit` blobs of a span in [A, B] that are neither sized nor known missing: what keeps the range below tier0, and what Tier 0 checks next. */
export function unsizedBlobs(db              , { from, to }                              , limit        )           {
  const rows = db
    .prepare("select distinct b.oid from file_spans f join blobs b on b.id = f.blob_id where f.from_pos <= ? and (f.to_pos is null or f.to_pos > ?) and b.size is null and b.available = 'unread' limit ?")
    .all(to, from, limit)                     ;
  return rows.map((r) => r.oid);
}

/**
 * Whole-horizon progress (`horizon: {filled, total}`), apart from any range's readiness: the
 * first-parent commits History holds of the ones it covers, up to `limits.horizon` from the main
 * branch's tip. Once the pass is done, what it holds is the whole of it (a shallow or partial clone
 * may give fewer).
 */
export function horizonProgress(db              , limits                     )                                    {
  const r = db.prepare("select count(*) as n, max(pos) as top from commits_pos").get()                                     ;
  const filled = Math.min(r.n, limits.horizon);
  if (getMeta(db, PASS) === "done") return { filled, total: filled };
  return { filled, total: r.top === null ? 0 : Math.min(limits.horizon, r.top + 1) };
}
