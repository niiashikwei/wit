/**
 * The toolset over time: what was set up (hooks, skills, agents and AI products, each with where it
 * applies) is snapshotted on each refresh when it differs from the last snapshot. Snapshots live in
 * the store's `inventory_snapshots`, which a store rebuild keeps: they can't be read again from
 * anywhere. The timeline (analyze/timeline.ts) diffs them into what changed.
 */
                                                
                                                            

/** One thing set up, at one moment. */
                           
                                                         
             
                
                
                         
 

                           
             
                    
 

/** Everything set up, in a stable order. */
export function toolset(def         , products                )             {
  const where = def.where ?? {};
  const items             = [];
  for (const [kind, names] of [["hook", def.hooks], ["skill", def.skills], ["agent", def.agents]]         )
    for (const n of names) items.push({ id: `${kind}:${n}`, label: n, scope: where[`${kind}:${n}`] ?? "project", version: null });
  for (const p of products) items.push({ id: `product:${p.family}`, label: p.label, scope: p.scope, version: null });
  return items.sort((a, b) => a.id.localeCompare(b.id));
}

/** Every snapshot, oldest first. */
export function readSnapshots(db              )             {
  return (db.prepare("select at, items from inventory_snapshots order by at").all()                                   ).map((r) => ({ at: r.at, items: JSON.parse(r.items) }));
}

/** Records the toolset if it differs from the last snapshot; says whether it did. */
export function recordSnapshot(db              , at        , items            )          {
  const json = JSON.stringify(items);
  const last = db.prepare("select items from inventory_snapshots order by at desc limit 1").get()                                 ;
  if (last?.items === json) return false;
  db.prepare("insert or replace into inventory_snapshots (at, items) values (?, ?)").run(at, json);
  return true;
}
