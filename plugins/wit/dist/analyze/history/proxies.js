/**
 * SOLID L and I in History (ARCH-30, ARCH-33, ARCH-34): state flags worked out per request, never stored. The proxies
 * join across files, so no blob's scan holds a flag: each commit's flags are the one join (design-proxies.ts, Now's
 * too) over the stored solid-l and solid-i reads (`detector_out`) of the files there, at their real paths (the scan
 * pass reads no vendored or generated file, so it stores none of theirs).
 *
 * - **Classes.** The join runs at A and at B: a flag at B and not A is introduced, at both carried, at A and not B
 *   fixed (a flag that came and went inside the range is at neither end, and isn't listed). Its fid is a hash of its
 *   family and key, so a moved file moves its flag and fixes nothing.
 * - **Blame.** The commit that introduced (or fixed) a flag is found by bisection over the commits in between that
 *   changed a file (the join can only change there), the join run at each commit it needs: a commit where the flag
 *   flips. A carried flag is looked for between the fold's base and A; one there at the base is bounded at it (as
 *   blame.ts reads a span starting there), unless the base is the repository's first commit. Past `JOINS_MAX` joins
 *   a request stops looking (`joins` sets it lower): what is left is bounded at the end it knows, `stopped: "joins"`
 *   (the history is read, so it carries no read progress or horizon, and no read of earlier history is asked for it).
 * - **Kept.** A commit's join is kept per connection by its SHA (the files at a commit and a blob's reads never
 *   change), the most recent `CACHE_MAX` (or `max`), so the Map's playhead and the summary share them.
 *
 * Each flag is "likely", source proxy, in the Design section (summary.ts's FAMILY), with its evidence sentence. Read only.
 */
                                                
import {                  designFlags,                } from "../design-proxies.js";
import { boundedAt, foldWindow } from "./blame.js";
import { DETECTORS } from "./detectors.js";
import { hashFid } from "./findings.js";
                                                                     

/** A commit's flags, by family and key. */
                                             
/** The most joins a request runs past A and B's to blame its flags. */
export const JOINS_MAX = 64;
/** The most commits' joins kept per connection. */
export const CACHE_MAX = 256;

const READS = [["solid-l", "l"], ["solid-i", "i"]]         ;
const versionOf = (id        ) => DETECTORS.find((d) => d.id === id) .version;
const KEPT = new WeakMap                                   ();

/** Each commit's join over its code files' stored reads, by position: read once per commit and kept (see the header). */
export function joinsAt(history              , max = CACHE_MAX)                          {
  const kept = KEPT.get(history) ?? KEPT.set(history, new Map()).get(history) ;
  const sha = history.prepare("select sha from commits_pos where pos = ?");
  const read = history.prepare(
    `select p.path, d.payload from file_spans f join paths p on p.id = f.path_id join detector_out d on d.blob_id = f.blob_id and d.detector_id = ? and d.detector_version = ?
     where f.from_pos <= ? and (f.to_pos is null or f.to_pos > ?) order by p.path`,
  );
  return (pos) => {
    const at = (sha.get(pos)                   ).sha;
    const hit = kept.get(at);
    if (hit) return hit;
    const reads = new Map                   ();
    for (const [id, field] of READS)
      for (const r of read.all(id, versionOf(id), pos, pos)                                       ) {
        const one = reads.get(r.path) ?? reads.set(r.path, { path: r.path, l: null, i: null }).get(r.path) ;
        one[field] = (JSON.parse(r.payload)                    ).types;
      }
    const joined         = new Map(designFlags([...reads.values()]).map((f) => [`${f.family}\0${f.key}`, f]));
    while (kept.size >= max) kept.delete(kept.keys().next().value );
    kept.set(at, joined);
    return joined;
  };
}

                                                                                       

/** The L and I flags of (A, B], classified and blamed (see the header); none until the fold holds A and B. `shown` names a commit as History shows it. */
export function proxyItems(
  s                           ,
  { from, to }                              ,
  { reading, joins = JOINS_MAX }                                      ,
  shown                        ,
)              {
  const { history } = s;
  const w = foldWindow(history);
  if (!w || from < w.base || to > w.folded) return [];
  const at = joinsAt(history);
  const changes = history.prepare("select pos from (select from_pos as pos from file_spans where from_pos > ?1 and from_pos <= ?2 union select to_pos from file_spans where to_pos > ?1 and to_pos <= ?2) order by pos");
  let budget = joins;
  /** A commit in (lo, hi] where flag `k` turns `there` (it isn't at lo and is at hi, or the other way): null once the joins run out. */
  const flips = (k        , lo        , hi        , there         )                => {
    const cs = (changes.all(lo, hi)                     ).map((r) => r.pos);
    let [l, r] = [-1, cs.length - 1];
    while (r - l > 1) {
      if (budget-- <= 0) return null;
      const m = (l + r) >> 1;
      if (at(cs[m] ).has(k) === there) r = m;
      else l = m;
    }
    return cs[r] ;
  };
  const exact = (pos        )         => ({ blame: "exact", commit: shown(pos) });
  // The history is read: the joins ran out, so it is bounded for its own reason, with no read progress or horizon.
  const bounded = (pos        )         => ({ blame: "bounded", commit: shown(pos), stopped: "joins" });
  const found = (pos               , end        ) => (pos === null ? bounded(end) : exact(pos));
  /** A carried flag's blame: where it came between the base and A, else at the base (bounded unless the base is the first commit). */
  const carried = (k        )         => {
    if (!at(w.base).has(k)) return found(flips(k, w.base, from, true), from);
    const first = history.prepare("select sha, parent_sha as parent from commits_pos where pos = ?").get(w.base)                                          ;
    if (first.parent === null) return exact(w.base);
    const b = boundedAt(history, { pos: w.base, sha: first.sha }, { A: from, reading })                                                               ;
    return { blame: "bounded", commit: shown(w.base), horizon: b.horizon, progress: b.blame_progress };
  };
  const item = (f            , cls                , blamed        )            => ({
    fid: hashFid(f.family, f.key), class: cls, family: f.family, rule: f.family, severity: 1, event: false, subjects: [f.path],
    source: "proxy", confidence: "likely", evidence: f.evidence, ...blamed,
  });
  const [a, b] = [at(from), at(to)];
  const out              = [];
  for (const [k, f] of b) out.push(a.has(k) ? item(f, "carried", carried(k)) : item(f, "introduced", found(flips(k, from, to, true), to)));
  for (const [k, f] of a) if (!b.has(k)) out.push(item(f, "fixed", found(flips(k, from, to, false), to)));
  return out;
}
