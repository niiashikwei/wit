/**
 * History's time model (ARCH-25): the default range by its three rules, release names and the range's
 * label, as pure functions over the release tags pinned to main's first-parent line. Positions are
 * History's: a commit's absolute first-parent depth, the root at 0.
 */

/** A release tag (FLOW-2's rule) and the position on main's line it is pinned to (its own, or where it was cut from). */
                                                       
/** One end of a range: its position and the release tag that names it, if one does. */
                                                           
/** Which default-range rule chose it: since the last release, the last release, or the last 50 commits. */
                             
/** Main's line as the default range sees it: B₀'s position, `limits.horizon`, and the first commit History holds (0 when it reaches the root). */
                                                                   
                                                                                                  

                                        
                                                        

/** vX.Y or vX.Y.Z (any prefix): its version, or none for a name such as release-5 or v1.2.3.4. */
const VERSION = /^(\D*?)(\d+)\.(\d+)(?:\.(\d+))?$/;
function parse(name        )                                                              {
  const m = VERSION.exec(name);
  return m ? { prefix: m[1] , version: [Number(m[2]), Number(m[3]), Number(m[4] ?? 0)], patch: m[4] !== undefined } : null;
}
const compare = (x         , y         ) => x[0] - y[0] || x[1] - y[1] || x[2] - y[2];
const minorOf = (v         ) => v[0] * 1e6 + v[1];

/** The releases in line order; at one commit, by version. */
function releasesOf(tags                       )            {
  return tags
    .map((t) => ({ ...t, version: parse(t.name)?.version ?? null }))
    .sort((x, y) => x.pos - y.pos || (x.version && y.version ? compare(x.version, y.version) : 0));
}
const byVersion = (x         , y         ) => compare(x.version , y.version );
/** The last patch of the newest minor before `v`'s. */
const previousMinor = (rel           , v         ) => rel.filter((r) => r.version && minorOf(r.version) < minorOf(v)).sort(byVersion).at(-1);
/** The last patch of `v`'s minor. */
const lastPatch = (rel           , v         ) => rel.filter((r) => r.version && minorOf(r.version) === minorOf(v)).sort(byVersion).at(-1);
const end = (r         )           => ({ pos: r.pos, tag: r.name });

/**
 * A range's label, by the rule that chose it: "Since <A>: n unreleased commits", "What <minor of B>
 * shipped (<A> → <B>, n commits)" (a release with no minor is named as it is) or "Last n commits".
 */
export function rangeLabel(rule      , a        , b        , n        )         {
  const commits = n === 1 ? "commit" : "commits";
  if (rule === 1) return `Since ${a}: ${n} unreleased ${commits}`;
  if (rule === 3) return `Last ${n} ${commits}`;
  const v = parse(b);
  const minor = v ? `${v.prefix}${v.version[0]}.${v.version[1]}` : b;
  return `What ${minor} shipped (${a} → ${b}, ${n} ${commits})`;
}

/**
 * The default range (Time model):
 * 1. the last release → B₀, when that holds at least max(10, 5% of the horizon) commits (the horizon
 *    being the first-parent commits up to B₀, at most `limits.horizon`);
 * 2. otherwise the release before → the last release, skipping back past patch releases to the
 *    previous minor's last patch (v2.10.1 → v2.11.1), or the release before when no minor is earlier;
 * 3. otherwise the last 50 first-parent commits (from the first commit History holds when there are fewer).
 * Releases after B₀ are not counted. Never empty with at least 2 releases.
 */
export function defaultRange(tags                       , { b0, horizon, first }       )               {
  const rel = releasesOf(tags).filter((r) => r.pos <= b0);
  const last = rel.at(-1);
  const span = Math.min(horizon, b0 + 1);
  if (last && b0 - last.pos >= Math.max(10, 0.05 * span)) {
    const n = b0 - last.pos;
    return { rule: 1, from: end(last), to: { pos: b0, tag: null }, n, label: rangeLabel(1, last.name, "", n) };
  }
  if (last && rel.length >= 2) {
    const prev = (last.version && previousMinor(rel, last.version)) || rel.at(-2) ;
    const n = last.pos - prev.pos;
    return { rule: 2, from: end(prev), to: end(last), n, label: rangeLabel(2, prev.name, last.name, n) };
  }
  const from = Math.max(first, b0 - 50);
  const n = b0 - from;
  return { rule: 3, from: { pos: from, tag: null }, to: { pos: b0, tag: null }, n, label: rangeLabel(3, "", "", n) };
}

/**
 * A release name's range: "vX.Y" is (the previous minor's last patch, X.Y's last patch], from the
 * first commit when no minor is earlier; "vX.Y.Z" ends at that release, from the same start; "compare
 * P to Q" is P's end → Q's end, given as asked even when P is after Q. Null for a name no release has.
 */
export function releaseRange(name        , tags                       )                                          {
  const rel = releasesOf(tags);
  const ending = (n        ) => {
    const v = parse(n);
    if (!v) return undefined;
    return v.patch ? rel.find((r) => r.version && compare(r.version, v.version) === 0) : lastPatch(rel, v.version);
  };
  const both = /^compare (\S+) to (\S+)$/.exec(name);
  if (both) {
    const [p, q] = [ending(both[1] ), ending(both[2] )];
    return p && q ? { from: end(p), to: end(q) } : null;
  }
  const to = ending(name);
  if (!to) return null;
  const prev = previousMinor(rel, to.version );
  return { from: prev ? end(prev) : { pos: 0, tag: null }, to: end(to) };
}

/**
 * The minor releases whose last patch (by `releaseRange`) is inside [A, B], oldest first: small
 * multiples' states (ARCH-47). A tag with no version is no minor release.
 */
export function minorReleases(tags                       , A        , B        )                                    {
  const names = new Set(tags.flatMap((t) => {
    const v = parse(t.name);
    return v ? [`${v.prefix}${v.version[0]}.${v.version[1]}`] : [];
  }));
  return [...names]
    .map((name) => ({ name, end: releaseRange(name, tags) .to }))
    .filter((m) => m.end.pos >= A && m.end.pos <= B)
    .sort((x, y) => x.end.pos - y.end.pos);
}
