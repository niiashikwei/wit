                                                

/** What the store has changed so far: this connection's writes, and other connections'. */
function changes(db              )         {
  const own = (db.prepare("select total_changes() as n").get()                 ).n;
  const others = (db.prepare("pragma data_version").get()                            ).data_version;
  return `${own}:${others}`;
}

/**
 * A value worked out from a store, kept per store and key while the store is unchanged and for
 * `ttlMs` (PERF-5): answers asked together, such as Overview and health on a range change, work it
 * out once. A write to the store after it was worked out, a later window or an earlier clock work it out
 * again. `computed` counts how often it worked a value out.
 */
export function storeMemo   (ttlMs        ) {
  const kept = new WeakMap                                                                      ();
  const memo = (db              , key        , now        , compute         )    => {
    let byKey = kept.get(db);
    if (!byKey) kept.set(db, (byKey = new Map()));
    const hit = byKey.get(key);
    if (hit && hit.changes === changes(db) && now >= hit.at && now - hit.at < ttlMs) return hit.value;
    const value = compute();
    memo.computed++;
    // The store as it is after the working-out, which may itself write (task rows, say).
    byKey.set(key, { at: now, changes: changes(db), value });
    return value;
  };
  memo.computed = 0;
  return memo;
}
