/**
 * Now's entity graph facts (ARCH-39): what `history/graph.ts` draws, read from the main store at HEAD, every fact there.
 * Tables (each with its column count and its foreign keys' targets) and endpoints (by the Map's key, each with the module
 * declaring its route; an OpenAPI operation and its code endpoint one, the code's module kept) from `code_entities`;
 * roles from its type rows; each file's tables named from its `tables` rows; and the resolved internal imports from
 * `code_imports`. Read only.
 */
                                                
                                                                                   
import { mapEntity } from "./map-entities.js";

                                                                             

/** The facts at HEAD. */
export function nowGraphFacts(db              )             {
  const rows = (db.prepare("select kind, eid, path, attrs_json as attrs from code_entities where kind in ('table', 'column', 'endpoint', 'type', 'tables') order by rowid").all()         ).map((r) => ({ ...r, a: JSON.parse(r.attrs)                            }));
  const of = (kind        ) => rows.filter((r) => r.kind === kind);
  // Our own rows: a table's and a column's attrs hold their key and name, an endpoint's its method and route, a type's its name.
  const tables            = of("table").map((t) => {
    const e = mapEntity("table", t.a, null) ;
    return { key: e.key, name: e.label, eid: t.eid, columns: 0, fks: (t.a.fks            ).map((eid) => ({ eid, there: true })) };
  });
  const byKey = new Map(tables.map((t) => [t.key, t]));
  for (const c of of("column")) byKey.get(mapEntity("column", c.a, null) .parent) .columns++;
  // An OpenAPI operation and its code endpoint are one, the code's first (nowEntities writes the code's first) with its module.
  const endpoints = new Map                    ();
  for (const r of of("endpoint")) {
    const e = mapEntity("endpoint", r.a, r.a.route          ) ;
    if (!endpoints.has(e.key)) endpoints.set(e.key, { key: e.key, label: e.label, file: r.a.source === "code" ? (r.a.file          ) : null });
  }
  const types           = of("type").flatMap((t) => (t.a.role === null ? [] : [{ id: `${t.path}#${t.a.name}`, name: t.a.name          , path: t.path , role: t.a.role          , likely: t.a.confidence === "likely" }]));
  const named = of("tables").flatMap((t) => (t.a.tables            ).map((table) => ({ file: t.path , table, there: true })));
  const imports = (db.prepare("select distinct path as 'from', target as 'to' from code_imports where external = 0 and target is not null and target != path order by path, target").all()                                  ).map((r) => ({ from: r.from, to: r.to, there: true }));
  // Every file is there at HEAD: none has a change.
  return { tables, endpoints: [...endpoints.values()], types, imports, named, files: [] };
}
