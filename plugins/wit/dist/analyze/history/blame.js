/**
 * Blame (ARCH-26, §3): when a flag was introduced, read from its spans. A flag is introduced at the
 * start of its current continuous lifetime (its spans joined end to start). History knows that only
 * from the lowest position it has folded, the fold's base: a lifetime that starts there may have begun
 * earlier, so it is a lower bound, "introduced at or before" the base, never "introduced in" it, unless
 * nothing can be earlier (the base is the repository's first commit, or a file the flag is about was
 * born there). A bounded flag carries how much of the history from the range's A down to the horizon has
 * been read (a segment under way included) and whether a filler is reading now; at the horizon it says
 * so. A commit the fold hasn't reached, or below its base, is pending. A segment's rows below the base
 * aren't the fold's until its seam is made, and are never read here.
 */
                                                
import { getMeta } from "../../core/store.js";
import { FOLD_BASE, FOLDED, MODULE_KEY, SEAM_BASE, SEAM_POS } from "./fold-rows.js";

                                                  
                   
                        
                                          
                                                                                                                

const num = (db              , key        ) => {
  const v = getMeta(db, key);
  return v === null ? null : Number(v);
};

/** The file lineages a finding's attrs name (none for a module finding). */
const lineagesOf = (attrs        )           => {
  const a = JSON.parse(attrs)                                                                                        ;
  return [a.file, ...(a.members ?? []), a.from, a.to].filter((x)              => typeof x === "number");
};

/**
 * The blame of flag `fid` at commit `at` (its lifetime holding at `at`, or the last one before it): null
 * when History holds no such flag by then. `A` is the range's start, from which the share read is
 * counted; `reading` whether a filler is reading now (a live fill lease).
 */
export function blameOf(db              , fid        , at        , { A, reading }                                 )               {
  const folded = num(db, FOLDED);
  const base = num(db, FOLD_BASE);
  if (folded === null || base === null || at > folded || at < base) return { blame: "pending" };
  // A fold's base and its module key are set together; the key's root, depth and config hash (then the scan pass's signature).
  const key = (JSON.parse(getMeta(db, MODULE_KEY) )                            ).slice(0, 3);
  const spans = db
    .prepare(
      `select from_pos as f, to_pos as t, attrs_json as attrs from finding_spans where fid = ? and from_pos between ? and ?
       union all select from_pos, to_pos, attrs_json from module_finding_spans where fid = ? and from_pos between ? and ? and root is ? and depth is ? and config_hash is ?
       order by f`,
    )
    .all(fid, base, at, fid, base, at, ...key)                                                    ;
  if (!spans.length) return null;
  let i = spans.length - 1;
  while (i > 0 && spans[i - 1] .t === spans[i] .f) i--;
  const start = spans[i] ;
  const commit = (pos        ) => db.prepare("select pos, sha, parent_sha as parent from commits_pos where pos = ?").get(pos)                                      ;
  const first = commit(start.f);
  const bornHere = () => lineagesOf(start.attrs).some((l) => (db.prepare("select born_pos from lineages where id = ?").get(l)                                    )?.born_pos === base);
  if (start.f > base || first.parent === null || bornHere()) return { blame: "exact", introduced: { pos: first.pos, sha: first.sha } };
  return boundedAt(db, { pos: first.pos, sha: first.sha }, { A, reading });
}

/** The fold's window: the lowest and highest positions it holds (null: no fold yet). */
export function foldWindow(db              )                                          {
  const [base, folded] = [num(db, FOLD_BASE), num(db, FOLDED)];
  return base === null || folded === null ? null : { base, folded };
}

/**
 * A blame bounded at the fold's base (`first`, its commit): how much of the history from the range's A down to the
 * horizon is read (a segment under way included), whether a filler reads now, and whether the base is the horizon.
 */
export function boundedAt(db              , first        , { A, reading }                                 )        {
  const base = num(db, FOLD_BASE) ;
  const floor = (db.prepare("select min(pos) as n from commits_pos").get()                 ).n;
  const seam = num(db, SEAM_BASE);
  const seamPos = num(db, SEAM_POS);
  const read = A - base + (seam !== null && seamPos !== null ? seamPos - seam + 1 : 0);
  const k = A > floor ? Math.min(100, Math.floor((100 * read) / (A - floor))) : 100;
  return { blame: "bounded", atOrBefore: first, horizon: base === floor, blame_progress: { k, reading } };
}
