/**
 * History's entity graph facts (ARCH-39): what `graph.ts` draws at the playhead C of a range (A, B], over the range so
 * the layout holds every node of A..B. Tables, columns and endpoints from `entity_spans` (each once by its eid, keyed as
 * the Map keys it, with its change in (A, C]: a table's column count where it is (at C, else its last span), its foreign
 * keys over the range each there at C or not; an endpoint's module its owner's file); the import edges from
 * `edge_spans`; and, per blob of each file's spans in the range, the scan pass's `tables` (DATA-16) and its types' roles
 * (roles-read.ts: base types and decorators, conventions, likely, and `wit.json "roles"` over both, worked out per
 * request at each span's path, as Now's), so the tables a file names and its types' roles are read over time. Each file
 * is named by its latest path in the range, so a rename moves nothing. Each file with a change in (A, C] is listed with
 * it, for the api graph's modules.
 * Read only.
 */
                                                
import { historyEntity } from "../code/map-entities.js";
import { DETECTORS, EMPTY_OUT } from "./detectors.js";
import { identities } from "./fold.js";
                                                                                                    
import { rolesOver } from "./roles-read.js";
import { changeAt, covers } from "./span-change.js";

                                                      
                                                           
const versionOf = (id        ) => DETECTORS.find((d) => d.id === id) .version;
const withChange =                   (x   , change                    )    => (change ? { ...x, change } : x);
const order =    (key                  ) => (a   , b   ) => (key(a) < key(b) ? -1 : 1);

/** The facts at C of (A, B], with wit.json's `"roles"` (`set`, the current config's). */
export function historyGraphFacts(history              , r       , set                                  )             {
  const id = identities(history);
  const paths = new Map                ();
  for (const f of history.prepare("select f.lineage, p.path from file_spans f join paths p on p.id = f.path_id where f.from_pos <= ? and (f.to_pos is null or f.to_pos > ?) order by f.from_pos").all(r.to, r.from)                                       ) paths.set(id(f.lineage), f.path);
  const pathOf = (lineage        ) => paths.get(id(lineage));
  return { ...entitiesOf(history, r, pathOf), imports: importsOf(history, r, pathOf), named: namedOf(history, r, pathOf), types: rolesOver(history, r, pathOf, set), files: filesOf(history, r, id, pathOf) };
}

/** Each file of the range with a change in (A, C], by its latest path: its spans' bytes compared at A and C (a rename with the same bytes is none). */
function filesOf(history              , { from: A, to: B, at: C }       , id                             , pathOf                                   )           {
  // Each file's spans by its identity (a rename's lineages one), with a lineage of it to name it by.
  const files = new Map                                            ();
  for (const x of history.prepare("select lineage, blob_id as blob, from_pos as f, to_pos as t from file_spans where from_pos <= ? and (to_pos is null or to_pos > ?) order by from_pos").all(B, A)                                                                    ) {
    const file = files.get(id(x.lineage)) ?? files.set(id(x.lineage), { lineage: x.lineage, spans: [] }).get(id(x.lineage)) ;
    file.spans.push({ f: x.f, t: x.t, attrs: String(x.blob) });
  }
  return [...files.values()].flatMap((file)           => {
    const change = changeAt(file.spans, A, C);
    return change ? [{ path: pathOf(file.lineage) , change }] : [];
  }).sort(order((x) => x.path));
}

                                                                             
/** The range's tables (with their columns counted) and endpoints. */
function entitiesOf(history              , { from: A, to: B, at: C }       , pathOf                                   ) {
  const spans = history.prepare("select kind, eid, owner_lineage as owner, attrs_json as attrs, from_pos as f, to_pos as t from entity_spans where kind in ('table', 'column', 'endpoint') and from_pos <= ? and (to_pos is null or to_pos > ?) order by rowid").all(B, A)                ;
  const byEid = new Map                      ();
  for (const x of spans) byEid.set(x.eid, [...(byEid.get(x.eid) ?? []), x]);
  const last = (list              ) => list.reduce((a, b) => (b.f > a.f ? b : a));
  const columns                                           = [];
  const tables                                       = [];
  const endpoints = new Map                                               ();
  for (const [eid, list] of byEid) {
    const end = last(list);
    const attrs = JSON.parse(end.attrs)                           ;
    const e = historyEntity(end.kind, attrs);
    if (!e) continue;
    const change = changeAt(list, A, C);
    if (e.kind === "column") columns.push({ parent: e.parent, list });
    else if (e.kind === "table") {
      const fksOf = (x            ) => (JSON.parse(x.attrs)                     ).fks;
      const at = list.find((x) => covers(x, C));
      const live = new Set(at ? fksOf(at) : []);
      const fks = [...new Set(list.flatMap(fksOf))].sort();
      tables.push(withChange({ key: e.key, name: e.label, eid, columns: 0, fks: fks.map((k) => ({ eid: k, there: live.has(k) })), list }, change));
    } else {
      // One key, several eids (a handler moved out of its route's file): one endpoint, over all their spans.
      const was = endpoints.get(e.key);
      endpoints.set(e.key, { label: e.label, list: [...(was?.list ?? []), ...list] });
    }
  }
  for (const t of tables) {
    // Where the table is: at C, else its last span's start.
    const p = t.list.some((x) => covers(x, C)) ? C : last(t.list).f;
    t.columns = columns.filter((c) => c.parent === t.key && c.list.some((x) => covers(x, p))).length;
  }
  return {
    tables: tables.map(({ list: _, ...t }) => t).sort(order((t) => t.key)),
    // An endpoint's module: its last span's owner, the file declaring its route (a file of the range).
    endpoints: [...endpoints].map(([key, e])             => withChange({ key, label: e.label, file: pathOf(last(e.list).owner )  }, changeAt(e.list, A, C))).sort(order((e) => e.key)),
  };
}

/** The range's import edges by path, each there at C or not. */
function importsOf(history              , { from: A, to: B, at: C }       , pathOf                                   )         {
  // Both ends of an edge of the range are files of the range.
  const pairs = new Map                          ();
  const live = new Set        ();
  for (const e of history.prepare("select src, dst, from_pos as f, to_pos as t from edge_spans where from_pos <= ? and (to_pos is null or to_pos > ?)").all(B, A)                                                               ) {
    const pair                   = [pathOf(e.src) , pathOf(e.dst) ];
    const k = pair.join("\0");
    pairs.set(k, pair);
    if (covers(e, C)) live.add(k);
  }
  return [...pairs].sort(order(([k]) => k)).map(([k, [from, to]]) => ({ from, to, there: live.has(k) }));
}

/** Per blob of the range's file spans: the tables each file names, each there at C or not. */
function namedOf(history              , { from: A, to: B, at: C }       , pathOf                                   )          {
  const rows = (history.prepare(`select f.lineage, f.from_pos as f, f.to_pos as t, d.payload from file_spans f join detector_out d on d.blob_id = f.blob_id and d.detector_id = 'tables' and d.detector_version = ?
       where f.from_pos <= ? and (f.to_pos is null or f.to_pos > ?) and d.payload != ? order by f.from_pos`).all(versionOf("tables"), B, A, EMPTY_OUT.tables )                                                                       );
  const named = new Map               ();
  const live = new Set        ();
  for (const x of rows) {
    const path = pathOf(x.lineage) ;
    for (const table of (JSON.parse(x.payload)                        ).tables) {
      const k = `${path}\0${table}`;
      named.set(k, { file: path, table, there: false });
      if (covers(x, C)) live.add(k);
    }
  }
  return [...named].sort(order(([k]) => k)).map(([k, n]) => ({ ...n, there: live.has(k) }));
}
