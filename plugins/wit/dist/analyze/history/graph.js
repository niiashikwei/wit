/**
 * Entity graphs (ARCH-39, plan §5 "Entities are graphs too"): what Dependencies and Matrix draw at `focus=db:`, at
 * `focus=api:` and as Layers by role, from what a commit holds (Now) or a range at its playhead (History). Pure: the
 * facts in (`GraphFacts`: Now's from `code/now-graph.ts`, History's from `graph-read.ts`), three graphs out, each node
 * with its change at the playhead and each edge ghosted when it isn't there, so History draws the range's union in one
 * layout pinned over A..B and Now (every fact there) the same picture at HEAD.
 *
 * - **ER** (`db`): every table, about its column count; an edge to each table one of its foreign keys references (live
 *   when the key and both tables are there).
 * - **API** (`api`): endpoint → handler module (the file declaring its route) → … → table: a module to each module it
 *   imports on a path to a table, the import graph giving the middle hops, and a module to each table it names in SQL
 *   (by name, any case; a name every namespace's table of that name). Only modules on a path from an endpoint's module
 *   to a table are drawn (its own module always), and only the tables they reach; a module has its file's change.
 * - **Layers by role** (`roles`): one band per role there is (`ROLE_BANDS`), endpoints first and tables last. The import
 *   graph is contracted onto the typed files: from a type's (or an endpoint's module's) file, through files that declare
 *   no role, to the first typed files, a type then using each of theirs, and naming the tables its file and the files it
 *   passed name. An aggregate's members are the entities and value objects in its root's folder, placed right after it.
 *
 * Union and playhead: reachability, and so what is drawn, is over every fact of the range; an edge is live when the walk
 * over the facts there at the playhead also finds it, else ghosted. Every list is sorted, so a playhead changes no order.
 */

/** A node's change at the playhead, as a file's on the Map: added or changed (solid), removed (a ghost), not yet added (dotted). */
                                                                     
/** A table: its focus key, name and eid, its column count, the tables its foreign keys reference (eids) each there at the playhead or not. */
                                                                                                                                                
/** An endpoint: its focus key and label, and the module declaring its route (null: none, as an OpenAPI operation's). */
                                                                                                   
/** A type with a DDD role: `path#Name`, its role, whether only conventions give it ("likely"). */
                                                                                                                     
/** A file importing a file, there at the playhead or not. */
                                                                
/** A file naming a table (lower case) in SQL, there at the playhead or not. */
                                                                    
/** A file's change at the playhead, by its path (none listed: unchanged; Now lists none). */
                                                           
                                                                                                                                           

/** What an edge says: a foreign key, an endpoint's module, an import, a table named, a type using a type. */
                                                                               
/**
 * A node as the page draws it: its id (`path`, a focus), name, kind and the words about it; its change; in Layers by role
 * its band, the file it links to (a type's), an aggregate member's root (`group`) and a root's members by name.
 */
                                                                                                                                                                                                              
                                                                                                  
                                                                                       
                                                                                     

/** Layers by role's bands, top to bottom: which roles each holds (endpoints and tables are kinds, not roles). */
export const ROLE_BANDS                                                         = [
  { label: "Endpoints", roles: ["endpoint"] },
  { label: "Application services", roles: ["application-service"] },
  { label: "Domain services", roles: ["domain-service"] },
  { label: "Aggregates, entities and value objects", roles: ["aggregate-root", "entity", "value-object"] },
  { label: "Repositories", roles: ["repository"] },
  { label: "Tables", roles: ["table"] },
];
const ROLE_WORDS                         = { "aggregate-root": "aggregate root", entity: "entity", "value-object": "value object", repository: "repository", "domain-service": "domain service", "application-service": "application service" };

const there = (x                          ) => x.change !== "removed" && x.change !== "later";
const byPath = (a                  , b                  ) => (a.path < b.path ? -1 : 1);
const plural = (n        , one        ) => `${n} ${one}${n === 1 ? "" : "s"}`;
const withChange =                   (n   , change                         )    => (change ? { ...n, change } : n);

/** Edges kept once per (from, to, rel), live when any copy is, sorted by from, to and rel. */
function edgeList(list                                                              )              {
  const pairs = new Map                                                     ();
  const live = new Set        ();
  for (const e of list) {
    const k = `${e.from}\0${e.to}\0${e.rel}`;
    pairs.set(k, { from: e.from, to: e.to, rel: e.rel });
    if (e.live) live.add(k);
  }
  return [...pairs].sort((a, b) => (a[0] < b[0] ? -1 : 1)).map(([k, e]) => ({ ...e, weight: 1, ...(live.has(k) ? {} : { ghost: true          }) }));
}

const tableNode = (t         )            => withChange({ path: t.key, name: t.name, kind: "table"         , about: `table, ${plural(t.columns, "column")}` }, t.change);

/** The ER graph: see the header. */
function erGraph(f            )              {
  const byEid = new Map(f.tables.map((t) => [t.eid, t]));
  const edges = f.tables.flatMap((t) => t.fks.filter((k) => byEid.has(k.eid)).map((k) => ({ from: t.key, to: byEid.get(k.eid) .key, rel: "references"         , live: k.there && there(t) && there(byEid.get(k.eid) ) })));
  return { nodes: f.tables.map(tableNode).sort(byPath), edges: edgeList(edges) };
}

/** Each table's keys by lower-case name. */
function tablesByName(tables           ) {
  const out = new Map                   ();
  for (const t of tables) out.set(t.name.toLowerCase(), [...(out.get(t.name.toLowerCase()) ?? []), t]);
  return out;
}
/** Each file's imports, over the range (every link) or at the playhead (the live ones). */
function importsOf(links        , live         ) {
  const out = new Map                     ();
  for (const l of links) if (!live || l.there) out.set(l.from, (out.get(l.from) ?? new Set()).add(l.to));
  return out;
}
/** Each file's tables named, by key, over the range or at the playhead. */
function namedOf(named         , names                        , live         ) {
  const out = new Map                     ();
  for (const n of named) for (const t of names.get(n.table.toLowerCase()) ?? []) if (!live || (n.there && there(t))) out.set(n.file, (out.get(n.file) ?? new Set()).add(t.key));
  return out;
}

/** The api graph: see the header. */
function apiGraph(f            )              {
  const names = tablesByName(f.tables);
  const [imports, named] = [importsOf(f.imports, false), namedOf(f.named, names, false)];
  // The files that reach a table, by the reverse of the union's imports from the files naming one.
  const reaches = new Set(named.keys());
  const back = new Map                  ();
  for (const [a, bs] of imports) for (const b of bs) back.set(b, [...(back.get(b) ?? []), a]);
  for (const queue = [...reaches]; queue.length; ) for (const a of back.get(queue.pop() ) ?? []) if (!reaches.has(a) && reaches.add(a)) queue.push(a);
  // The files an endpoint's module reaches that reach a table, its module always.
  const handlers = f.endpoints.flatMap((e) => (e.file ? [e.file] : []));
  const keep = new Set(handlers);
  for (const queue = [...handlers]; queue.length; ) for (const b of imports.get(queue.pop() ) ?? []) if (reaches.has(b) && !keep.has(b) && keep.add(b)) queue.push(b);
  const liveImports = importsOf(f.imports, true);
  const liveNamed = namedOf(f.named, names, true);
  const edges = [
    ...f.endpoints.flatMap((e) => (e.file ? [{ from: e.key, to: e.file, rel: "handled"         , live: there(e) }] : [])),
    ...[...keep].flatMap((a) => [...(imports.get(a) ?? [])].filter((b) => keep.has(b)).map((b) => ({ from: a, to: b, rel: "imports"         , live: !!liveImports.get(a)?.has(b) }))),
    ...[...keep].flatMap((a) => [...(named.get(a) ?? [])].map((t) => ({ from: a, to: t, rel: "names"         , live: !!liveNamed.get(a)?.has(t) }))),
  ];
  const tables = new Set(edges.filter((e) => e.rel === "names").map((e) => e.to));
  const fileChange = new Map(f.files.map((x) => [x.path, x.change]));
  const nodes = [
    ...f.endpoints.map((e) => withChange({ path: e.key, name: e.label, kind: "endpoint"         , about: "endpoint" }, e.change)),
    ...f.tables.filter((t) => tables.has(t.key)).map(tableNode),
    ...[...keep].map((p)            => withChange({ path: p, name: p, kind: "module"         , about: "module" }, fileChange.get(p))),
  ];
  return { nodes: nodes.sort(byPath), edges: edgeList(edges) };
}

/**
 * The import graph contracted onto typed files: from each source file, through files that type nothing, the first typed
 * files reached and the tables named on the way (the source's own and the untyped files'). Over the range, or (live)
 * the playhead's imports, names and types.
 */
function contract(sources          , typed             , imports                          , named                          ) {
  const out = new Map                                                     ();
  for (const s of new Set(sources)) {
    const r = { types: new Set        (), tables: new Set(named.get(s) ?? []) };
    const seen = new Set([s]);
    for (const queue = [s]; queue.length; ) {
      for (const b of imports.get(queue.pop() ) ?? []) {
        if (seen.has(b)) continue;
        seen.add(b);
        if (typed.has(b)) r.types.add(b);
        else {
          for (const t of named.get(b) ?? []) r.tables.add(t);
          queue.push(b);
        }
      }
    }
    out.set(s, r);
  }
  return out;
}

/** Layers by role: see the header. */
function roleGraph(f            )              {
  const band = (role        ) => ROLE_BANDS.findIndex((b) => b.roles.includes(role));
  const types = f.types.filter((t) => band(t.role) >= 0);
  const edges = roleEdges(f, types);
  const reached = new Set(edges.map((e) => e.from));
  const tables = new Set(edges.filter((e) => e.rel === "names").map((e) => e.to));
  const rootOf = aggregateRoots(types);
  const nodes = [
    ...f.endpoints.filter((e) => reached.has(e.key)).map((e) => withChange({ path: e.key, name: e.label, kind: "endpoint"         , about: "endpoint", band: 0 }, e.change)),
    ...types.map((t) => typeNode(t, types, rootOf, band(t.role))),
    ...f.tables.filter((t) => tables.has(t.key)).map((t) => ({ ...tableNode(t), band: ROLE_BANDS.length - 1 })),
  ];
  return { ...inBands(nodes), edges: edgeList(edges) };
}

/**
 * Layers by role's edges: a type (or an endpoint's module) to each typed file's types it reaches through untyped files
 * (`contract`) and the tables named on the way, over the range's facts, each live when the walk over the playhead's finds it.
 */
function roleEdges(f            , types          ) {
  const names = tablesByName(f.tables);
  const walk = (live         ) => {
    const ts = types.filter((t) => !live || there(t));
    const typed = new Set(ts.map((t) => t.path));
    const sources = [...ts.map((t) => t.path), ...f.endpoints.filter((e) => e.file && (!live || there(e))).map((e) => e.file )];
    return { typed: ts, reach: contract(sources, typed, importsOf(f.imports, live), namedOf(f.named, names, live)) };
  };
  const [all, live] = [walk(false), walk(true)];
  const typesIn = (path        , list          ) => list.filter((t) => t.path === path).map((t) => t.id);
  const outs = (w            , path        ) => {
    const r = w.reach.get(path) ;
    return [...[...r.types].flatMap((p) => typesIn(p, w.typed).map((to) => ({ to, rel: "uses"          }))), ...[...r.tables].map((to) => ({ to, rel: "names"          }))];
  };
  const liveSet = new Set        ();
  for (const x of [...live.typed.map((t) => ({ id: t.id, path: t.path })), ...f.endpoints.filter((e) => e.file && there(e)).map((e) => ({ id: e.key, path: e.file  }))]) for (const o of outs(live, x.path)) liveSet.add(`${x.id}\0${o.to}`);
  return [
    ...types.flatMap((t) => outs(all, t.path).filter((o) => o.to !== t.id).map((o) => ({ from: t.id, ...o }))),
    ...f.endpoints.flatMap((e) => (e.file ? outs(all, e.file).filter((o) => o.rel === "uses").map((o) => ({ from: e.key, ...o })) : [])),
  ].map((e) => ({ ...e, live: liveSet.has(`${e.from}\0${e.to}`) }));
}

/** Each aggregate member's root: the entities and value objects in a root's folder (the first root by id holding one). */
function aggregateRoots(types          )                      {
  const folder = (p        ) => p.slice(0, Math.max(0, p.lastIndexOf("/")));
  const roots = types.filter((t) => t.role === "aggregate-root").sort(byId);
  const rootOf = new Map                ();
  for (const t of types.filter((x) => x.role === "entity" || x.role === "value-object").sort(byId)) {
    const r = roots.find((x) => folder(x.path) === folder(t.path));
    if (r) rootOf.set(t.id, r);
  }
  return rootOf;
}

/** A typed node in its band: its role in words (likely apart), the aggregate a member is in, a root's members by name, the file it links to. */
function typeNode(t        , types          , rootOf                     , band        )            {
  const words = (x        ) => `${ROLE_WORDS[x.role]}${x.likely ? " (likely)" : ""}`;
  const members = types.filter((m) => rootOf.get(m.id) === t).sort(byId).map((m) => m.name);
  const root = rootOf.get(t.id);
  const about = root ? `${words(t)}, in the ${root.name} aggregate` : words(t);
  return withChange({ path: t.id, name: t.name, kind: "type"         , about, band, link: t.path, ...(root ? { group: root.id } : {}), ...(members.length ? { members } : {}) }, t.change);
}

/**
 * Nodes in their bands, top to bottom; in a band each group (a root and its members, or a node alone) by its root's id,
 * the root first and its members by id; the bands there are, renumbered, with their labels.
 */
function inBands(nodes             )                                          {
  const groupKey = (n           ) => `${n.group ?? n.path}\0${n.group ? n.path : ""}`;
  const sorted = [...nodes].sort((a, b) => a.band  - b.band  || (groupKey(a) < groupKey(b) ? -1 : 1));
  const used = [...new Set(sorted.map((n) => n.band ))];
  return { nodes: sorted.map((n) => ({ ...n, band: used.indexOf(n.band ) })), bands: used.map((b) => ROLE_BANDS[b] .label) };
}
const byId = (a        , b        ) => (a.id < b.id ? -1 : 1);

/** The three entity graphs from a commit's (or a playhead's) facts. */
export function entityGraphs(f            )               {
  return { db: erGraph(f), api: apiGraph(f), roles: roleGraph(f) };
}
