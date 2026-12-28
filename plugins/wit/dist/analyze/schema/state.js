// The replayed schema of one namespace (ARCH-35, plan §5 Detectors › Schema replay): the `sql` family's
// operations (every migration reader's common vocabulary) applied in order to tables with their columns,
// foreign keys and indexes. Names match without case and are kept as first written.
//
// - **Lineage.** A table or column is born with its lowercased name as its lineage, and a rename keeps
//   it, so a rename is never a drop and an add. A name created while a renamed one still holds its
//   lineage takes `<name>@<migration>`, then `#2`, `#3`…, so lineages are deterministic and never encode
//   a position. A name dropped and created again is a new lineage, as taken as a live one.
// - **Drops** describe themselves (`drop table t`, `drop column t.c`) whether or not the replay saw what
//   they name, so a destructive migration is a named Data event; what a readable drop removed is kept in
//   `dropped`, which `carry` reads so an unreadable operation never yields a drop.
// - **Entities** are the plan's eids: a table is hash(namespace, table lineage), a column hash(table eid,
//   column lineage); a table's attrs hold its foreign keys' target eids (`?<name>` for a target the replay
//   doesn't know) and its indexes' columns, so adding one reads as the table changed.
import { hashFid } from "../history/findings.js";
                                                 

/** One schema operation: the `sql` family's, which every migration and model reader is mapped to. */
                             
                                                                            
/** A table: its columns by lowercased name with their live lineages, its foreign keys' target lineages and its indexes' columns. */
                                                                                                                                               
/** Tables by lowercased name with their live lineages, each named index's table and columns, and the lineages a readable drop removed (`t` or `t/c`). */
                                                                                                                                                          
                                                                                                                  

export const emptyState = ()              => ({ tables: new Map(), live: new Set(), indexNames: new Map(), dropped: new Set() });
const low = (s        ) => s.toLowerCase();

/**
 * A lineage for `name` that no live one holds and no drop removed (`dropped` holds `<prefix><lineage>`),
 * added to `live`: the name, else `<name>@<migration>`, then `#2`, `#3`….
 */
function born(name        , migration        , live             , dropped             , prefix        )         {
  const taken = (l        ) => live.has(l) || dropped.has(prefix + l);
  let lin = low(name);
  if (taken(lin)) {
    const at = `${lin}@${migration}`;
    lin = at;
    for (let n = 2; taken(lin); n++) lin = `${at}#${n}`;
  }
  live.add(lin);
  return lin;
}

function tableOf(s             , name        , migration        )        {
  const had = s.tables.get(low(name));
  if (had) return had;
  const t        = { lineage: born(name, migration, s.live, s.dropped, ""), name, columns: new Map(), live: new Set(), fks: new Set(), indexes: new Set() };
  s.tables.set(low(name), t);
  return t;
}

/** Move `map`'s entry from `from` to `to` (both lowercased) unless `from` is missing or `to` is taken. */
function moved   (map                , from        , to        )                {
  const x = map.get(low(from));
  if (x === undefined || (map.has(low(to)) && low(to) !== low(from))) return undefined;
  map.delete(low(from));
  map.set(low(to), x);
  return x;
}

/** Apply one operation; a drop returns its description (a destructive operation), anything else null. */
export function applyOp(s             , o          , migration        )                {
  switch (o.op) {
    case "table":
      tableOf(s, o.table, migration);
      return null;
    case "column": {
      const t = tableOf(s, o.table, migration);
      if (!t.columns.has(low(o.column))) t.columns.set(low(o.column), { lineage: born(o.column, migration, t.live, s.dropped, `${t.lineage}/`), name: o.column, type: o.type });
      return null;
    }
    case "index": {
      const table = tableOf(s, o.table, migration);
      const key = o.columns.map(low).join(",");
      table.indexes.add(key);
      if (o.name !== null) s.indexNames.set(low(o.name), { table, key });
      return null;
    }
    case "fk": {
      const t = tableOf(s, o.table, migration);
      const target = s.tables.get(low(o.references));
      t.fks.add(target ? target.lineage : `?${low(o.references)}`);
      return null;
    }
    case "rename table": {
      const t = moved(s.tables, o.table, o.to);
      if (t) t.name = o.to;
      return null;
    }
    case "rename column": {
      const c = s.tables.get(low(o.table)) && moved(s.tables.get(low(o.table)) .columns, o.column, o.to);
      if (c) c.name = o.to;
      return null;
    }
    case "drop index": {
      const ix = s.indexNames.get(low(o.name));
      ix?.table.indexes.delete(ix.key);
      s.indexNames.delete(low(o.name));
      return null;
    }
    case "drop table": {
      const t = s.tables.get(low(o.table));
      if (t) {
        s.tables.delete(low(o.table));
        s.live.delete(t.lineage);
        s.dropped.add(t.lineage);
      }
      return `drop table ${o.table}`;
    }
    case "drop column": {
      const t = s.tables.get(low(o.table));
      const c = t?.columns.get(low(o.column));
      if (t && c) {
        t.columns.delete(low(o.column));
        t.live.delete(c.lineage);
        s.dropped.add(`${t.lineage}/${c.lineage}`);
      }
      return `drop column ${o.table}.${o.column}`;
    }
  }
}

/**
 * After a partly read replay into `next`, keep what `prev` had that no readable operation removed: each
 * table and column whose lineage `next` lacks and didn't drop, under its name unless `next` gave that
 * name to another lineage. A carried table is a copy.
 */
export function carry(prev             , next             )       {
  const byLineage = new Map               ();
  for (const t of next.tables.values()) byLineage.set(t.lineage, t);
  for (const [key, t] of prev.tables) {
    const now = byLineage.get(t.lineage);
    if (now) {
      for (const [ck, c] of t.columns)
        if (!now.live.has(c.lineage) && !next.dropped.has(`${t.lineage}/${c.lineage}`) && !now.columns.has(ck)) {
          now.columns.set(ck, { ...c });
          now.live.add(c.lineage);
        }
    } else if (!next.dropped.has(t.lineage) && !next.tables.has(key)) {
      const columns = new Map                ();
      for (const [ck, c] of t.columns) columns.set(ck, { ...c });
      next.tables.set(key, { ...t, columns, live: new Set(t.live), fks: new Set(t.fks), indexes: new Set(t.indexes) });
      next.live.add(t.lineage);
    }
  }
}

/** The namespace's tables and columns as entities, each table followed by its columns. */
export function entitiesOf(ns        , s             )                 {
  const out                 = [];
  for (const t of s.tables.values()) {
    const eid = hashFid("table", ns, t.lineage);
    const fks = [...t.fks].map((l) => (l.startsWith("?") ? l : hashFid("table", ns, l))).sort();
    out.push({ kind: "table", eid, key: `${ns}.${t.name}`, attrs: { name: t.name, fks, indexes: [...t.indexes].sort() } });
    for (const c of t.columns.values())
      out.push({ kind: "column", eid: hashFid("column", eid, c.lineage), key: `${ns}.${t.name}.${c.name}`, attrs: { name: c.name, type: c.type } });
  }
  return out;
}
