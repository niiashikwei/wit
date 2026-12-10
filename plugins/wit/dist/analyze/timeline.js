/**
 * What changed, and when: one timeline of the toolset (things added, removed or updated between
 * snapshots), each tool's and product's first recorded use, the tuner's changes to the hooks, and
 * the practices switched on. Comparisons are anchored to these moments.
 */
                                                
import { readSnapshots,               } from "../collect/snapshots.js";
import { PRODUCT_LABEL,             } from "../collect/products/port.js";
import { readState,                    } from "../hooks/practices.js";
import { loadTuning } from "../hooks/store.js";

const DAY = 86_400_000;

                                                                                                   

                                
             
                     
             
                
                        
 

                                
                      
                        
                                                        
                                                                                 
                                                            
                           
 

/** Every change, newest first; the same change seen twice on one day is one event. */
export function timeline(x               )                  {
  const events                  = [];
  const push = (at        , kind              , id        , label        , detail                = null) => events.push({ at, kind, id, label, detail });
  for (let n = 1; n < x.snapshots.length; n++) {
    const before = new Map(x.snapshots[n - 1] .items.map((i) => [i.id, i]));
    const after = new Map(x.snapshots[n] .items.map((i) => [i.id, i]));
    const at = x.snapshots[n] .at;
    for (const [id, i] of after) {
      const was = before.get(id);
      if (!was) push(at, "added", id, i.label, i.version);
      else if (was.version !== i.version) push(at, "updated", id, i.label, `${was.version ?? "?"} → ${i.version ?? "?"}`);
    }
    for (const [id, i] of before) if (!after.has(id)) push(at, "removed", id, i.label);
  }
  for (const f of x.firstUse) push(f.at, "first-use", f.id, f.label);
  for (const t of x.tuning) push(t.ts * 1000, "tuned", `tune:${t.change.split(":")[0]}`, t.change, t.reason ?? null);
  for (const [id, s] of Object.entries(x.practices)) if (s.since) push(s.since, "practice-on", `practice:${id}`, id);
  const unique = new Map                       ();
  for (const e of events) {
    const key = `${e.kind}|${e.id}|${e.label}|${Math.floor(e.at / DAY)}`;
    if (!unique.has(key)) unique.set(key, e);
  }
  return [...unique.values()].sort((a, b) => b.at - a.at || a.kind.localeCompare(b.kind) || a.id.localeCompare(b.id));
}

/** When each skill, agent, MCP server and AI product was first used, from what the store recorded. */
export function firstUse(db              )                                              {
  const runs = db.prepare(`
    select kind, case when kind = 'tool' then substr(name, 6, instr(substr(name, 6), '__') - 1) else name end as name, min(started_at) as at
    from runs where kind in ('skill', 'agent') or (kind = 'tool' and name like 'mcp\\_\\_%\\_\\_%' escape '\\')
    group by 1, 2`).all()                                                ;
  const products = db.prepare("select product, min(at) as at from usage group by product").all()                                     ;
  return [
    ...runs.map((r) => ({ at: r.at, id: `${r.kind === "tool" ? "mcp" : r.kind}:${r.name}`, label: r.name })),
    ...products.map((p) => ({ at: p.at, id: `product:${p.product}`, label: PRODUCT_LABEL[p.product] ?? p.product })),
  ];
}

/** The whole timeline for a project's store, with the tuner's and the practices' own records. */
export function whatChanged(db              )                  {
  const history = loadTuning().history;
  return timeline({ snapshots: readSnapshots(db), firstUse: firstUse(db), tuning: Array.isArray(history) ? history : [], practices: readState() });
}
