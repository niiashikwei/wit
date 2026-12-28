/**
 * Entities on the Map (ARCH-36, ARCH-37, ARCH-41): what an entity row (Now's `code_entities`, History's `entity_spans`)
 * draws as, its focus key the display key `focus=` names (plan §5: `<METHOD> <resolved path>` after `api:`,
 * `<namespace>.<table>[.<column>]` after `db:`, `<file>#<key>` after `ci:`: a CI job by its id, a Docker stage by its
 * name or `#<ordinal>`, a compose service by its key, a Terraform resource as `<type>.<name>`, each under its file's own
 * cell); Now's entities and a file's types' roles read from the main store; and an entity focus's level, from the
 * entities there are, never from the key's look. Names, methods, routes and types only (PRIV-9).
 */
                                                
                                                                     
                                               

const str = (v         )                => (typeof v === "string" ? v : null);

/** The entity roots, in the Map's order after the source root (ARCH-36; ci: holds all of Infra, ARCH-41). */
export const MAP_ROOTS = ["api", "db", "ci"]         ;

/** A table's or a column's entity: its key the schema replay's, its parent the db: root or its table. */
function dbEntity(kind                    , attrs                         )                   {
  const key = str(attrs.key), name = str(attrs.name);
  if (!key || !name) return null;
  const parent = kind === "table" ? "db:" : `db:${key.slice(0, key.length - name.length - 1)}`;
  return { key: `db:${key}`, root: "db", kind, label: name, parent };
}

/** An Infra entity (ARCH-41): under its file's cell, `ci:<file>#<label>`; null without its file or label. */
function infraEntity(kind                                          , label               , file               )                   {
  if (label === null || file === null) return null;
  return { key: `ci:${file}#${label}`, root: "ci", kind, label, parent: `ci:${file}` };
}
const both = (a               , b               ) => (a !== null && b !== null ? `${a}.${b}` : null);

/**
 * Each kind the Map draws, and its entity from a row's attrs (null: attrs without what its key needs). `path` is an
 * endpoint's resolved path (Now's route, History's first resolved path, else its template); `file` the file an Infra
 * entity is read from.
 */
const KINDS                                                                                                                 = {
  endpoint: (attrs, path) => {
    const method = str(attrs.method);
    if (!method || path === null) return null;
    const label = `${method} ${path}`;
    return { key: `api:${label}`, root: "api", kind: "endpoint", label, parent: "api:" };
  },
  table: (attrs) => dbEntity("table", attrs),
  column: (attrs) => dbEntity("column", attrs),
  job: (attrs, _, file) => infraEntity("job", str(attrs.id), file),
  stage: (attrs, _, file) => infraEntity("stage", str(attrs.name), file),
  service: (attrs, _, file) => infraEntity("service", str(attrs.key), file),
  resource: (attrs, _, file) => infraEntity("resource", both(str(attrs.type), str(attrs.name)), file),
};
/** The kinds the Map draws, as the queries ask for them (`kind in (select value from json_each(?))`). */
export const MAP_KINDS = JSON.stringify(Object.keys(KINDS));

/** An entity row as the Map draws it, or null for a kind it doesn't draw or attrs without what its key needs. */
export function mapEntity(kind        , attrs                         , path               , file                = null)                   {
  return Object.hasOwn(KINDS, kind) ? KINDS[kind] (attrs, path, file) : null;
}

/** A History row (`entity_spans`) as the Map draws it: an endpoint by its first resolved path, else its router-local template; an Infra entity by its owner's path (`file`). */
export function historyEntity(kind        , attrs                         , file                = null)                   {
  return mapEntity(kind, attrs, ((attrs.paths                        ) ?? [])[0] ?? (attrs.template          ), file);
}

/** An Infra file's own cell (ARCH-41), the ci: root's: it holds the file's jobs, stages, services or resources. */
const infraFile = (key        )            => ({ key, root: "ci", kind: "infra-file", label: key.slice(3), parent: "ci:" });

/**
 * The Map's order: each root's entities by key, in MAP_ROOTS' order, each followed by those under it in their own
 * order (a table's columns, an Infra file's entities); each key once. An Infra entity's file gets its own cell; any
 * other entity whose parent isn't there (a column without its table) isn't drawn.
 */
export function orderEntities(given             )              {
  const files = [...new Set(given.filter((e) => e.root === "ci").map((e) => e.parent))].map(infraFile);
  const list = [...given, ...files];
  const seen = new Set        ();
  const under = new Map                     ();
  for (const e of list) if (!seen.has(e.key) && seen.add(e.key)) (under.get(e.parent) ?? under.set(e.parent, []).get(e.parent) ).push(e);
  const tree = (e           )              => [e, ...(under.get(e.key) ?? []).flatMap(tree)];
  return MAP_ROOTS.flatMap((r) => [...(under.get(`${r}:`) ?? [])].sort((a, b) => (a.key < b.key ? -1 : 1)).flatMap(tree));
}

/** Now's entities: `code_entities`' endpoints, tables, columns and Infra entities at HEAD, in the Map's order. */
export function nowMapEntities(db              )              {
  const rows = db.prepare("select kind, path, attrs_json as attrs from code_entities where kind in (select value from json_each(?)) order by rowid").all(MAP_KINDS)                                                          ;
  return orderEntities(rows.map((r) => {
    const attrs = JSON.parse(r.attrs)                           ;
    return mapEntity(r.kind, attrs, str(attrs.route), r.path);
  }).filter((e)                 => e !== null));
}

/** The DDD role of each of a file's types that has one, by name (code_entities' type rows, ARCH-37). */
export function typeRoles(db              , path        )                       {
  const rows = db.prepare("select attrs_json as attrs from code_entities where kind = 'type' and path = ?").all(path)                       ;
  const out = new Map                 ();
  for (const r of rows) {
    const a = JSON.parse(r.attrs)                           ;
    const role = str(a.role), name = str(a.name), confidence = str(a.confidence);
    if (role && name && confidence) out.set(name, { role, confidence });
  }
  return out;
}

/** The kinds that hold others, a file's level: a table (its columns) and an Infra file (its entities). */
const HOLDERS = new Set(["table", "infra-file"]);
/** An entity focus's level: a root is a module, a table or an Infra file a file, any other entity (or a key no entity has) a function. */
export function entityLevel(at             , entities             )        {
  if (!at.key) return "module";
  return HOLDERS.has(entities.find((e) => e.key === `${at.root}:${at.key}`)?.kind ?? "") ? "file" : "function";
}
