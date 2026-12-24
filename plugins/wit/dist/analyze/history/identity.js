/**
 * Symbol identity across one commit (DATA-14 §Identity): which function after the commit is which one
 * before it, over the functions of the files the commit touched (a file's identity is the fold's, kept
 * across renames). Matched in two stages:
 *
 * 1. Within each (file, owner, name) group (anonymous functions by file, owner and kind): a minimum-cost
 *    assignment. The cost is the start-line delta after the commit's shifts, plus the nloc and twice the
 *    parameter-count difference, plus 20 × (1 − the bodies' Jaccard); the ordinal within the group only
 *    breaks ties. The shifts are read from the functions that match by name alone (a group of one before
 *    and one after): a line takes the shift of the nearest such function at or above it, none above it
 *    none. A group too large for the exact assignment (more than 24 on a side) is matched greedily by cost.
 * 2. Across the commit: what is still unmatched is matched one-to-one by body-fingerprint Jaccard ≥ 0.6,
 *    with the same kind and parameter count, best first, so a method renamed, a function moved in a file
 *    split and an extracted class keep their identity (the fold records each as the same symbol lineage
 *    under its new name, owner or file).
 *
 * Pure and deterministic.
 */
                                                

                                                                                                                                                                  
                                                               

const ANON = "(anonymous)";
/** Stage 2's least Jaccard. */
export const JACCARD = 0.6;
/** The largest group side the exact assignment takes. */
const EXACT_MAX = 24;
const BODY = 20;
const TIE = 1e-3;

/** A scan's functions as identity sees them, in file `file`. */
export function symbolsOf(file        , scan                             )        {
  return scan.functions.map((f) => ({ file, owner: f.owner, name: f.name, kind: f.name === ANON ? "anonymous" : "function", start: f.startLine, nloc: f.nloc, params: f.params, fp: f.fp }));
}

/** Jaccard of two sorted sets of hashes; 0 when both are empty (nothing to compare). */
function jaccard(a          , b          )         {
  if (!a.length && !b.length) return 0;
  let inter = 0;
  for (let i = 0, j = 0; i < a.length && j < b.length; ) {
    if (a[i] === b[j]) {
      inter++;
      i++;
      j++;
    } else if (a[i]  < b[j] ) i++;
    else j++;
  }
  return inter / (a.length + b.length - inter);
}

/**
 * A minimum-cost assignment (the Hungarian method with potentials): for each row, its column, or -1 when
 * there are more rows than columns and it got none.
 */
export function assign(cost            )           {
  const n = cost.length;
  const m = n ? cost[0] .length : 0;
  if (n > m) {
    const cols = assign(Array.from({ length: m }, (_, c) => cost.map((row) => row[c] )));
    const rows = new Array        (n).fill(-1);
    cols.forEach((r, c) => (rows[r] = c));
    return rows;
  }
  const u = new Array        (n + 1).fill(0);
  const v = new Array        (m + 1).fill(0);
  const p = new Array        (m + 1).fill(0);
  const way = new Array        (m + 1).fill(0);
  for (let i = 1; i <= n; i++) {
    p[0] = i;
    let j0 = 0;
    const minv = new Array        (m + 1).fill(Infinity);
    const used = new Array         (m + 1).fill(false);
    do {
      used[j0] = true;
      const i0 = p[j0] ;
      let delta = Infinity;
      let j1 = 0;
      for (let j = 1; j <= m; j++) {
        if (used[j]) continue;
        const cur = cost[i0 - 1] [j - 1]  - u[i0]  - v[j] ;
        if (cur < minv[j] ) {
          minv[j] = cur;
          way[j] = j0;
        }
        if (minv[j]  < delta) {
          delta = minv[j] ;
          j1 = j;
        }
      }
      for (let j = 0; j <= m; j++) {
        if (used[j]) {
          u[p[j] ]  += delta;
          v[j]  -= delta;
        } else minv[j]  -= delta;
      }
      j0 = j1;
    } while (p[j0] !== 0);
    do {
      const j1 = way[j0] ;
      p[j0] = p[j1] ;
      j0 = j1;
    } while (j0);
  }
  const out = new Array        (n).fill(-1);
  for (let j = 1; j <= m; j++) if (p[j]) out[p[j]  - 1] = j - 1;
  return out;
}

/** Pairs by cost, cheapest first (a stable sort: ties in row, then column order), each side once. */
function greedy(cost            )                     {
  const pairs = cost.flatMap((row, r) => row.map((c, k) => ({ r, k, c }))).sort((a, b) => a.c - b.c);
  const rows = new Set        ();
  const cols = new Set        ();
  const out                     = [];
  for (const { r, k } of pairs) {
    if (rows.has(r) || cols.has(k)) continue;
    rows.add(r);
    cols.add(k);
    out.push([r, k]);
  }
  return out;
}

/** Which of `old` each of `now` is: the matches, the new ones born, the old ones gone. */
export function matchSymbols(old       , now       )                                                       {
  const key = (s     ) => `${s.file}\0${s.owner ?? ""}\0${s.kind === "anonymous" ? "\0" : s.name}`;
  const groups = new Map                                          ();
  const group = (k        ) => groups.get(k) ?? groups.set(k, { old: [], now: [] }).get(k) ;
  old.forEach((s, i) => group(key(s)).old.push(i));
  now.forEach((s, i) => group(key(s)).now.push(i));

  // The commit's shifts per file, from the functions that match by name alone.
  const anchors = new Map                                        ();
  for (const g of groups.values()) {
    if (g.old.length !== 1 || g.now.length !== 1 || old[g.old[0] ] .kind === "anonymous") continue;
    const [o, n] = [old[g.old[0] ] , now[g.now[0] ] ];
    anchors.set(o.file, [...(anchors.get(o.file) ?? []), { from: o.start, by: n.start - o.start }]);
  }
  for (const list of anchors.values()) list.sort((a, b) => a.from - b.from);
  const shifted = (s     ) => {
    let by = 0;
    for (const a of anchors.get(s.file) ?? []) {
      if (a.from > s.start) break;
      by = a.by;
    }
    return s.start + by;
  };

  const matched          = [];
  const usedOld = new Set        ();
  const usedNew = new Set        ();
  const take = (o        , n        , stage       ) => {
    matched.push({ old: o, new: n, stage });
    usedOld.add(o);
    usedNew.add(n);
  };
  for (const g of groups.values()) {
    if (!g.old.length || !g.now.length) continue;
    const cost = g.old.map((oi, a) => {
      const o = old[oi] ;
      const at = shifted(o);
      return g.now.map((ni, b) => {
        const n = now[ni] ;
        return Math.abs(at - n.start) + Math.abs(o.nloc - n.nloc) + 2 * Math.abs(o.params - n.params) + BODY * (1 - jaccard(o.fp, n.fp)) + TIE * Math.abs(a - b);
      });
    });
    const pairs                     =
      Math.max(g.old.length, g.now.length) <= EXACT_MAX ? assign(cost).flatMap((k, r)                     => (k < 0 ? [] : [[r, k]])) : greedy(cost);
    for (const [r, k] of pairs) take(g.old[r] , g.now[k] , 1);
  }

  // Stage 2: what is left, across the commit, best Jaccard first (a stable sort: ties in old, then new order).
  const left = (n        , used             ) => [...Array(n).keys()].filter((i) => !used.has(i));
  const candidates                                        = [];
  for (const o of left(old.length, usedOld))
    for (const n of left(now.length, usedNew)) {
      const [a, b] = [old[o] , now[n] ];
      if (a.kind !== b.kind || a.params !== b.params) continue;
      const j = jaccard(a.fp, b.fp);
      if (j >= JACCARD) candidates.push({ o, n, j });
    }
  candidates.sort((x, y) => y.j - x.j);
  for (const c of candidates) if (!usedOld.has(c.o) && !usedNew.has(c.n)) take(c.o, c.n, 2);

  return { matched, born: left(now.length, usedNew), died: left(old.length, usedOld) };
}
