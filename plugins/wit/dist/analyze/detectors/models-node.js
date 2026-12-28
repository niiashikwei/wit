/**
 * Node models (CODE-22): TypeORM entities in a project's TypeScript and JavaScript files read as tables,
 * columns and foreign keys, keyed `table <name>`, `column <table>.<column>` and
 * `fk <table>.<column> -> <table>`, a literal schema written `<schema>.<name>`. Pure, linear and never
 * throwing; `models-node-read.ts` reads each file's tokens, and this file resolves classes across the
 * project and names what TypeORM's default naming strategy would create.
 *
 * - **Decorators** count only when the class's file imports them from `typeorm`, by name, alias or
 *   namespace.
 * - **Tables**: an `@Entity` class, named by its literal name (with its schema) or its class name in
 *   snake case. A `@ChildEntity` puts its columns in its root entity's table, beside the root's
 *   `@TableInheritance` column.
 * - **Columns**: the column decorators' properties, bases first, named by `name` or the property; an
 *   embedded `@Column(() => T)` adds T's columns, prefixed; an owning `@ManyToOne` or `@OneToOne` adds
 *   join columns paired with the columns they reference, as TypeORM pairs them; an owning `@ManyToMany`
 *   adds a join table.
 * - **Resolution**: a target or base is the referring file's class, else the class its import names
 *   (relative paths, with extensions and index files), else the one class of that name in the project's
 *   TypeORM files.
 * - **Linear work**: classes' roots, bases and primary columns, members' decorators, each file's import
 *   paths and each key list's index are worked out once each; what bases, embeddeds and keys add to each
 *   entity, and every key, is charged to a budget that is a multiple of the input, so a long chain of
 *   entities each extending the last stops there.
 */
                                                
                                                    
import { argsOf,                                                    NAME, readFile,                    } from "./models-node-read.js";

/** What a chain step, a member read for another class or a key costs from the budget, beside its length. */
const COPY = 16;
const COLUMNS = new Set(["Column", "PrimaryColumn", "PrimaryGeneratedColumn", "CreateDateColumn", "UpdateDateColumn", "DeleteDateColumn", "VersionColumn", "ObjectIdColumn"]);
const PRIMARY = new Set(["PrimaryColumn", "PrimaryGeneratedColumn", "ObjectIdColumn"]);
const RELATIONS = new Set(["ManyToOne", "OneToOne", "OneToMany", "ManyToMany"]);
const EXTENSIONS = [".ts", ".tsx", ".js", ".jsx", ".mts", ".cts", ".mjs", ".cjs"];
const SWAP                         = { ".js": ".ts", ".jsx": ".tsx", ".mjs": ".mts", ".cjs": ".cts" };

/** A table's name: its schema (null: none) and name. */
                                                     
/** What a class is to TypeORM: an entity (with its table, null when that isn't a literal name), a child entity, or neither. */
                                                                                                   
                                        
/** A join column's options: its name and the column it references (undefined: not given; null: not a literal name). */
                                                                                   
                                                                                         
                                                 
/** A member's column decorator, its relation decorator, and its `@JoinColumn` and `@JoinTable`. */
                                                                                                      

            
             
                 
                               
                                                               
                               
                          
                                  
                                  
                          
                                             
                                 
                                                                    
                                                     
                                                 
                                      
                     
                    
  

/** The tables, columns and foreign keys a project's TypeORM entities declare, file by file in the order given. */
export function nodeModels(files                                  , opts                  = {})                {
  const work = opts.work ?? { n: 0 };
  const C      = { work, budget: 4096, files: new Map(), byName: new Map(), kinds: new Map(), bases: new Map(), roots: new Map(), keys: new Map(), decos: new Map(), paths: new Map(), props: new Map(), out: [], seen: new Set() };
  const list             = [];
  for (const f of Array.isArray(files) ? files : []) {
    if (!f || typeof f.path !== "string" || typeof f.text !== "string") continue;
    const path = normal(f.path);
    const F = readFile(path, f.text, work);
    if (!F) continue;
    C.budget += 4 * f.text.length;
    list.push(F);
    if (!C.files.has(path)) C.files.set(path, F);
    if (F.typeorm.size || F.ns.size) for (const k of F.list) (C.byName.get(k.name) ?? C.byName.set(k.name, []).get(k.name) ).push(k);
  }
  const children = new Map                ();
  for (const F of list)
    for (const k of F.list) {
      work.n++;
      if (!kindOf(C, k).child) continue;
      const root = rootOf(C, k);
      if (root) (children.get(root) ?? children.set(root, []).get(root) ).push(k);
    }
  for (const F of list) for (const k of F.list) if (C.budget > 0) entity(C, k, children.get(k) ?? []);
  return C.out;
}

const normal = (path        ) => path.replace(/\\/g, "/").replace(/^(\.\/)+/, "");
const charge = (C     , n        ) => ((C.work.n += n), (C.budget -= n));
const named = (s                           )                => (typeof s === "string" && NAME.test(s) ? s : null);
/** TypeORM's `snakeCase`. */
const snake = (s        ) => s.replace(/([A-Z])([A-Z])([a-z])/g, "$1_$2$3").replace(/([a-z0-9])([A-Z])/g, "$1_$2").toLowerCase();
/** TypeORM's `camelCase`. */
const camel = (s        ) => s.replace(/^([A-Z])|[\s\-_](\w)/g, (_m, p1                    , p2                    ) => (p2 ? p2.toUpperCase() : p1 .toLowerCase()));
/** TypeORM's `titleCase`. */
const title = (s        ) => s.replace(/\w\S*/g, (w) => w.charAt(0).toUpperCase() + w.slice(1).toLowerCase());
const tableName = (t       ) => (t.schema ? `${t.schema}.${t.name}` : t.name);

// ---- output ---------------------------------------------------------------------------------------

function emit(C     , table        , column         , target         ) {
  const key = column === undefined ? `table ${table}` : target === undefined ? `column ${table}.${column}` : `fk ${table}.${column} -> ${target}`;
  charge(C, COPY + key.length);
  if (C.seen.has(key) || C.budget <= 0) return;
  C.seen.add(key);
  const framework = "typeorm"         ;
  if (column === undefined) C.out.push({ kind: "table", framework, table, key });
  else if (target === undefined) C.out.push({ kind: "column", framework, table, column, key });
  else C.out.push({ kind: "fk", framework, table, column, target, key });
}

// ---- resolving ------------------------------------------------------------------------------------

/** The name typeorm exports that a decorator of file `F` is, or null when it isn't typeorm's. */
function typeormName(F          , d      )                {
  if (d.ref.ns !== null) return F.ns.has(d.ref.ns) ? d.ref.name : null;
  return F.typeorm.get(d.ref.name) ?? null;
}

/** The file a relative import names, trying TypeScript and JavaScript extensions and index files, resolved once per file and path. */
function fileAt(C     , from          , spec        )                  {
  if (!spec.startsWith(".")) return null;
  const memo = C.paths.get(from) ?? C.paths.set(from, new Map()).get(from) ;
  let found = memo.get(spec);
  if (found === undefined) memo.set(spec, (found = findFile(C, from, spec)));
  return found;
}

function findFile(C     , from          , spec        )                  {
  const parts = from.path.split("/").slice(0, -1);
  for (const p of spec.split("/")) {
    C.work.n++;
    if (p === "..") parts.pop();
    else if (p !== "." && p !== "") parts.push(p);
  }
  const path = parts.join("/");
  const dot = path.lastIndexOf(".");
  const swap = dot > path.lastIndexOf("/") ? SWAP[path.slice(dot)] : undefined;
  const tries = [path, ...(swap ? [path.slice(0, dot) + swap] : []), ...EXTENSIONS.map((e) => path + e), ...EXTENSIONS.map((e) => `${path}/index${e}`)];
  for (const p of tries) {
    C.work.n += 1 + p.length;
    const F = C.files.get(p);
    if (F) return F;
  }
  return null;
}

/** The one class of this name in the project's TypeORM files. */
function unique(C     , name        )               {
  const all = C.byName.get(name);
  return all && all.length === 1 ? all[0]  : null;
}

/** The class `ref` names in file `F`: its own, else the one its import names, else the one of that name. */
function resolve(C     , F          , ref     )               {
  C.work.n++;
  if (ref.ns !== null) {
    const imp = F.imports.get(ref.ns);
    const G = imp && imp.name === "*" ? fileAt(C, F, imp.spec) : null;
    return G?.classes.get(ref.name) ?? null;
  }
  const own = F.classes.get(ref.name);
  if (own) return own;
  const imp = F.imports.get(ref.name);
  if (!imp) return unique(C, ref.name);
  if (imp.name === "*") return null;
  const G = fileAt(C, F, imp.spec);
  const found = G ? (imp.name === "default" ? G.dflt : (G.classes.get(imp.name) ?? null)) : null;
  return found ?? unique(C, imp.name === "default" ? ref.name : imp.name);
}

/** A class's base, resolved once. */
function baseOf(C     , k       )               {
  let b = C.bases.get(k);
  if (b === undefined) C.bases.set(k, (b = k.base ? resolve(C, k.file, k.base) : null));
  return b;
}

/** The decorator of `decos` that is typeorm's `name`. */
function find(F          , decos        , names             )                                      {
  for (const d of decos) {
    const name = typeormName(F, d);
    if (name !== null && names.has(name)) return { name, deco: d };
  }
  return null;
}

const ENTITY = new Set(["Entity", "ChildEntity", "ViewEntity"]);
const INHERITANCE = new Set(["TableInheritance"]);

/** What class `k` is to TypeORM, worked out once. */
function kindOf(C     , k       )       {
  const known = C.kinds.get(k);
  if (known) return known;
  const F = k.file;
  const d = find(F, k.decos, ENTITY);
  const kind       = { entity: d?.name === "Entity", child: d?.name === "ChildEntity", table: null, discriminator: null };
  if (kind.entity) {
    kind.table = entityTable(C, k, argsOf(F, d .deco, C.work));
    const inh = find(F, k.decos, INHERITANCE);
    if (inh) kind.discriminator = discriminator(argsOf(F, inh.deco, C.work)[0]);
  }
  C.kinds.set(k, kind);
  return kind;
}

/** An `@Entity`'s table: its literal name or the class's in snake case, with its literal schema; null when either is written but isn't a literal name. */
function entityTable(C     , k       , args       )               {
  const [a, b] = args;
  let name                = null;
  let schema                 ;
  if (a === undefined) name = named(snake(k.name));
  else if (a.k === "str") {
    name = named(a.s);
    schema = b?.k === "obj" ? b.entries.get("schema") : undefined;
  } else if (a.k === "obj") {
    const n = a.entries.get("name");
    name = n ? (n.k === "str" ? named(n.s) : null) : named(snake(k.name));
    schema = a.entries.get("schema");
  }
  charge(C, k.name.length);
  if (name === null) return null;
  if (schema === undefined) return { schema: null, name };
  const s = schema.k === "str" ? named(schema.s) : null;
  return s === null ? null : { schema: s, name };
}

/** `@TableInheritance`'s discriminator column: its `column`'s literal name, `type` when it names none, or null when there is no column. */
function discriminator(arg                 )                {
  const column = arg?.k === "obj" ? arg.entries.get("column") : undefined;
  if (!column) return null;
  if (column.k === "str") return named(column.s);
  if (column.k !== "obj") return null;
  const n = column.entries.get("name");
  return n === undefined ? "type" : n.k === "str" ? named(n.s) : null;
}

/** The entity whose table a class's columns go in: itself for an entity, the nearest entity base for a child entity or another class, else null. */
function rootOf(C     , k       )               {
  const path          = [];
  const onPath = new Set       ();
  let cur               = k;
  let root               = null;
  while (cur) {
    charge(C, 1);
    const known = C.roots.get(cur);
    if (known !== undefined) {
      root = known;
      break;
    }
    if (onPath.has(cur)) break;
    const kind = kindOf(C, cur);
    if (kind.entity) {
      root = cur;
      break;
    }
    path.push(cur);
    onPath.add(cur);
    cur = baseOf(C, cur);
  }
  for (const p of path) C.roots.set(p, root);
  return root;
}

/** `k` and its bases, top first (stopping before a class seen twice, or before an entity when `toEntity`). */
function chain(C     , k       , toEntity         )          {
  const out          = [];
  const seen = new Set       ();
  for (let cur               = k; cur && !seen.has(cur) && C.budget > 0; cur = baseOf(C, cur)) {
    charge(C, COPY);
    if (toEntity && cur !== k) {
      const kind = kindOf(C, cur);
      if (kind.entity || kind.child) break;
    }
    seen.add(cur);
    out.push(cur);
  }
  return out.reverse();
}

/** A member's decorators (`F` the file of its class), read once. */
function decorators(C     , F          , m        )             {
  const known = C.decos.get(m);
  if (known) return known;
  charge(C, m.decos.length);
  let column        = null;
  let relation        = null;
  let joinColumn              = null;
  let joinTable              = null;
  for (const d of m.decos) {
    const name = typeormName(F, d);
    if (name === null) continue;
    if (!column && !relation && COLUMNS.has(name)) column = { name, deco: d };
    else if (!column && !relation && RELATIONS.has(name)) relation = { name, deco: d };
    else if (name === "JoinColumn") joinColumn ??= d;
    else if (name === "JoinTable") joinTable ??= d;
  }
  const out = { column, relation, joinColumn, joinTable };
  C.decos.set(m, out);
  return out;
}

const optionsOf = (args       ) => {
  for (const a of args) if (a.k === "obj") return a.entries;
  return null;
};

/** A plain column's name: its options' literal `name`, else the property; null when `name` isn't a literal name. */
function columnName(args       , prop        )                {
  const n = optionsOf(args)?.get("name");
  return n === undefined ? prop : n.k === "str" ? named(n.s) : null;
}

/** A class's primary columns, its bases' first, worked out once. */
function keysOf(C     , k       )        {
  const known = C.keys.get(k);
  if (known) return known;
  const out        = [];
  C.keys.set(k, out);
  for (const cls of chain(C, k, false))
    for (const m of cls.members) {
      charge(C, 1);
      if (m.name === null) continue;
      const { column } = decorators(C, cls.file, m);
      if (!column) continue;
      const args = argsOf(cls.file, column.deco, C.work);
      const primary = PRIMARY.has(column.name) || (column.name === "Column" && optionsOf(args)?.get("primary")?.k === "bool" && (optionsOf(args) .get("primary")                  ).b);
      const db = primary ? columnName(args, m.name) : null;
      if (db !== null) out.push({ prop: m.name, db });
    }
  return out;
}

/** The table a relation to `k` points at, and its primary columns; null when `k` isn't an entity. */
function targetOf(C     , k       )                                              {
  const kind = kindOf(C, k);
  if (!kind.entity && !kind.child) return null;
  const root = kind.entity ? k : rootOf(C, k);
  return { table: root ? kindOf(C, root).table : null, keys: keysOf(C, k) };
}

/** The class a relation's first argument names (`() => T`, `"T"`, `T`), or undefined when it names none. */
function relationTarget(C     , F          , arg                 )                           {
  if (arg?.k === "arrow") return arg.target ? resolve(C, F, arg.target) : undefined;
  if (arg?.k === "str") return arg.s !== null && NAME.test(arg.s) ? unique(C, arg.s) : undefined;
  if (arg?.k === "id") return resolve(C, F, arg.ref);
  return undefined;
}

/** `@JoinColumn`'s or a join table's join column options: one object or an array of them; null when unreadable. */
function joinArgs(v                 )                   {
  if (v === undefined) return [];
  const items = v.k === "obj" ? [v] : v.k === "arr" ? v.items : null;
  if (!items) return null;
  const out            = [];
  for (const item of items) {
    if (item.k !== "obj") return null;
    const n = item.entries.get("name");
    const r = item.entries.get("referencedColumnName");
    out.push({ name: n === undefined ? undefined : n.k === "str" ? named(n.s) : null, ref: r === undefined ? undefined : r.k === "str" ? named(r.s) : null });
  }
  return out;
}

/**
 * The join columns TypeORM makes: one per referenced column (the options' `referencedColumnName`s, else
 * the target's primary columns), named by the first option with a name that references it or none, else
 * by `fallback`; null names are dropped. With no target known, only a named column is given.
 */
function joinColumns(C     , args           , keys              , fallback                    )           {
  let anyRef = false;
  // The first option with a name and no referenced column, and the first with a name for each referenced column.
  let loose = -1;
  const byRef = new Map                ();
  for (let i = 0; i < args.length; i++) {
    const a = args[i] ;
    if (a.ref !== undefined) anyRef = true;
    if (a.name === undefined) continue;
    if (a.ref === undefined) loose = loose < 0 ? i : loose;
    else if (a.ref !== null && !byRef.has(a.ref)) byRef.set(a.ref, i);
  }
  // A referenced column that isn't a literal name gives no column; with no target known, one named column.
  const refs                 = [];
  if (anyRef) {
    const byProp = keys ? propsOf(C, keys) : new Map             ();
    for (const a of args) if (a.ref) refs.push(byProp.get(a.ref) ?? { prop: a.ref, db: a.ref });
  } else if (keys) for (const k of keys) refs.push(k);
  else refs.push(null);
  charge(C, args.length + refs.length);
  const out           = [];
  for (const ref of refs) {
    const at = ref ? byRef.get(ref.prop) : undefined;
    const pick = at === undefined ? loose : loose < 0 ? at : Math.min(at, loose);
    const name = pick >= 0 ? args[pick] .name : ref ? fallback(ref) : null;
    if (name) out.push(name);
  }
  return out;
}

/** A key list by property (the first key of each), indexed once. */
function propsOf(C     , keys       )                   {
  const known = C.props.get(keys);
  if (known) return known;
  const byProp = new Map             ();
  charge(C, keys.length);
  for (const k of keys) if (!byProp.has(k.prop)) byProp.set(k.prop, k);
  C.props.set(keys, byProp);
  return byProp;
}

// ---- entities -------------------------------------------------------------------------------------

/** Emits an entity's table: its columns and its bases', its children's, its discriminator and its join tables. */
function entity(C     , k       , children         ) {
  const kind = kindOf(C, k);
  if (!kind.entity || !kind.table) return;
  const t = tableName(kind.table);
  emit(C, t);
  const junctions             = [];
  for (const cls of chain(C, k, false)) members(C, k, t, cls, junctions);
  if (kind.discriminator) emit(C, t, kind.discriminator);
  for (const child of children) for (const cls of chain(C, child, true)) members(C, k, t, cls, junctions);
  for (const j of junctions) junction(C, kind.table, j);
}

/** Emits the columns and join columns `cls`'s members give table `t` of entity `owner`, and keeps its join tables for later. */
function members(C     , owner       , t        , cls       , junctions            ) {
  const F = cls.file;
  for (const m of cls.members) {
    if (C.budget <= 0) return;
    charge(C, 1);
    if (m.name === null) continue;
    const { column, relation, joinColumn, joinTable } = decorators(C, F, m);
    if (column) {
      const args = argsOf(F, column.deco, C.work);
      if (column.name === "Column" && args[0]?.k === "arrow") embedded(C, t, F, m.name, args);
      else {
        const name = columnName(args, m.name);
        if (name !== null) emit(C, t, name);
      }
    } else if (relation && (relation.name === "ManyToOne" || (relation.name === "OneToOne" && joinColumn))) {
      reference(C, t, F, m.name, relation.deco, joinColumn);
    } else if (relation?.name === "ManyToMany" && joinTable) junctions.push({ owner, member: m, file: F, rel: relation.deco, table: joinTable });
  }
}

/** An embedded's columns: the embeddable's own plain columns, `<prefix><Name>`. */
function embedded(C     , t        , F          , prop        , args       ) {
  const target = (args[0]                          ).target;
  const cls = target ? resolve(C, F, target) : null;
  if (!cls) return;
  const p = args[1]?.k === "obj" ? args[1].entries.get("prefix") : undefined;
  const prefix = p === undefined ? prop : p.k === "str" ? named(p.s) : null;
  if (prefix === null) return;
  const head = camel(prefix);
  for (const part of chain(C, cls, false))
    for (const m of part.members) {
      charge(C, COPY);
      if (m.name === null || C.budget <= 0) continue;
      const { column } = decorators(C, part.file, m);
      if (!column) continue;
      const cargs = argsOf(part.file, column.deco, C.work);
      if (column.name === "Column" && cargs[0]?.k === "arrow") continue;
      const name = columnName(cargs, m.name);
      if (name !== null && named(head + title(name))) emit(C, t, head + title(name));
    }
}

/** A ManyToOne's or an owning OneToOne's join columns and their foreign keys. */
function reference(C     , t        , F          , prop        , rel      , joinColumn             ) {
  const relArgs = argsOf(F, rel, C.work);
  const tk = relationTarget(C, F, relArgs[0]);
  if (tk === undefined) return;
  const target = tk ? targetOf(C, tk) : null;
  if (tk && !target) return;
  const jargs = joinColumn ? argsOf(F, joinColumn, C.work) : [];
  if (joinColumn && jargs.length > 1) return;
  const args = joinArgs(jargs[0]);
  if (!args) return;
  const fkOff = optionsOf(relArgs)?.get("createForeignKeyConstraints");
  const fk = target?.table && !(fkOff?.k === "bool" && !fkOff.b) ? tableName(target.table) : undefined;
  for (const c of joinColumns(C, args, target ? target.keys : null, (k) => camel(`${prop}_${k.prop}`))) {
    emit(C, t, c);
    if (fk) emit(C, t, c, fk);
  }
}

/** An owning ManyToMany's join table: named or `<table>_<relation>_<target>`, with its columns and foreign keys. */
function junction(C     , ownerTable       , j          ) {
  const tk = relationTarget(C, j.file, argsOf(j.file, j.rel, C.work)[0]);
  const target = tk ? targetOf(C, tk) : null;
  if (!target?.table) return;
  const targetTable = target.table;
  const opt = argsOf(j.file, j.table, C.work)[0];
  if (opt !== undefined && opt.k !== "obj") return;
  const e = opt?.entries ?? new Map             ();
  const n = e.get("name");
  const name = n === undefined ? named(snake(`${ownerTable.name}_${j.member.name}_${targetTable.name}`)) : n.k === "str" ? named(n.s) : null;
  const s = e.get("schema");
  const schema = s === undefined ? ownerTable.schema : s.k === "str" ? named(s.s) : null;
  if (name === null || (s !== undefined && schema === null)) return;
  const own = joinArgs(e.get("joinColumns") ?? e.get("joinColumn"));
  const inverse = joinArgs(e.get("inverseJoinColumns") ?? e.get("inverseJoinColumn"));
  if (!own || !inverse) return;
  const jt = tableName({ schema, name });
  emit(C, jt);
  const ownerName = tableName(ownerTable);
  for (const c of joinColumns(C, own, keysOf(C, j.owner), (k) => camel(`${ownerTable.name}_${k.db}`))) (emit(C, jt, c), emit(C, jt, c, ownerName));
  const targetName = tableName(targetTable);
  for (const c of joinColumns(C, inverse, target.keys, (k) => camel(`${targetTable.name}_${k.db}`))) (emit(C, jt, c), emit(C, jt, c, targetName));
}
