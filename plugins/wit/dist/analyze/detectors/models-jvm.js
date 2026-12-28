/**
 * JVM models (CODE-23): JPA entities in Java and Kotlin as tables, columns and foreign keys, keyed
 * `table <name>`, `column <table>.<column>` and `fk <table>.<column> -> <table>`. Each file is read alone
 * (`readJvmModels`, in `models-jvm-read.ts`) and a project's reads are joined here, purely, so that a
 * superclass, an embeddable or a relation's target in another file counts.
 *
 * - **Types** are found in their own file, by import (an alias too), in their package, by a star import,
 *   or as the only class of their name; a dotted name by its qualified name or its outer class.
 * - **Tables**: an entity's is `@Table(name)`, else its entity name, else its class's simple name. A
 *   subclass follows its root's `@Inheritance`: `SINGLE_TABLE` (the default) puts its columns on the
 *   root's table, which gains a discriminator column (`@DiscriminatorColumn`'s, else `DTYPE`) when it
 *   declares one or has a subclass; `JOINED` gives it a table keyed by `@PrimaryKeyJoinColumn` or its
 *   parent's id column, with a foreign key to its parent's table; `TABLE_PER_CLASS` a table with every
 *   inherited column. `@MappedSuperclass`es give their attributes to the entities below them.
 * - **Columns**: a basic attribute's `@Column` name or its own; a `@ManyToOne` or owning `@OneToOne`'s
 *   `@JoinColumn` name or `<attribute>_<target's id column>` (`<attribute>_id` when the target isn't
 *   found), with a foreign key to the target's table; a `@OneToMany` `@JoinColumn` on its element's table;
 *   an embeddable's columns (to 32 levels), renamed by `@AttributeOverride`s. Property access (an `@Id`
 *   on a getter) reads the getters instead of the fields.
 * - **Linear work**: the classes are indexed once, inheritance is ordered once with an explicit stack (a
 *   chain of any depth can't overflow the call stack, and a cycle is cut), each class's id column and
 *   table are worked out once, and what inherited and embedded columns add is charged to a budget that
 *   is a multiple of the input.
 */
                                                
                                                    
import {                                               readJvmModels } from "./models-jvm-read.js";

export {                     readJvmModels } from "./models-jvm-read.js";

                                                    

const NAME = /^[\p{L}_][\p{L}\p{N}_$]{0,127}$/u;
/** What a walk step or an emitted column costs from the budget, beside its key's length. */
const COPY = 16;
const MAX_EMBED = 32;
const MAX_PARTS = 32;
const MAX_CANDIDATES = 16;

             
             
              
                      
                                                                                          
              
                                                                               
                     
                      
                
                           
                    
                               
                
                       
                          
                         
                  
                  
  

            
             
                 
                                  
                                
                                                  
                     
                    
  

/** One file's JPA tables, columns and foreign keys, read alone. */
export function jvmModels(path        , text        , work       = { n: 0 })                {
  return resolveJvmModels([readJvmModels(path, text, work)], work);
}

/** A project's JPA tables, columns and foreign keys from its files' reads, in the order the entities are written. */
export function resolveJvmModels(reads                 , work       = { n: 0 })                {
  const R      = { work, budget: 4096, byKey: new Map(), bySimple: new Map(), byFile: new Map(), out: [], seen: new Set() };
  const nodes = index(R, reads);
  for (const n of nodes) {
    work.n++;
    for (const s of n.c.supers) {
      const p = find(R, n.read, s);
      if (p && p !== n) {
        n.parent = p;
        break;
      }
    }
  }
  for (const n of order(R, nodes)) settle(R, n);
  for (const n of nodes) if (n.c.kind === "entity" && n.root && n.root !== n) n.root.hasSub = true;
  for (const n of nodes) {
    work.n++;
    if (R.budget <= 0) break;
    if (n.c.kind === "entity") emitEntity(R, n);
  }
  return R.out;
}

// ---- the index ------------------------------------------------------------------------------------

/** Every class of every read, keyed by qualified name, simple name and file. */
function index(R     , reads                 )         {
  const nodes         = [];
  for (const read of reads) {
    R.budget += 4 * read.size;
    const local = new Map                ();
    R.byFile.set(read, local);
    const mine         = [];
    for (const c of read.classes) {
      R.work.n++;
      const outer = c.outer >= 0 ? mine[c.outer] : undefined;
      const key = outer ? `#${outer.id}.${c.name}` : read.pkg ? `${read.pkg}.${c.name}` : c.name;
      const n       = { id: nodes.length, c, read, key, pkg: outer ? null : read.pkg, parent: null, state: 0, entityAbove: null, root: null, access: "field", attrs: [], idCol: null, ownTable: null, tableOf: null, hasOwn: false, hasSub: false };
      R.byKey.set(key, R.byKey.has(key) ? null : n);
      push(R.bySimple, c.name, n);
      push(local, c.name, n);
      nodes.push(n);
      mine.push(n);
    }
  }
  return nodes;
}

function push(map                     , key        , n      ) {
  const list = map.get(key);
  if (list) list.push(n);
  else map.set(key, [n]);
}

/** The class a type name written in `read` names, or null when none or more than one could be meant. */
function find(R     , read               , name        )              {
  R.work.n++;
  if (name.includes(".")) return qualified(R, read, name);
  const own = R.byFile.get(read)?.get(name);
  if (own?.length === 1) return own[0] ;
  const imported = read.imports.get(name);
  if (imported !== undefined) return qualified(R, read, imported, true);
  const inPackage = R.byKey.get(read.pkg ? `${read.pkg}.${name}` : name);
  if (inPackage) return inPackage;
  const candidates = R.bySimple.get(name) ?? [];
  if (candidates.length > MAX_CANDIDATES) return null;
  const starred = candidates.filter((n) => {
    R.work.n++;
    return n.pkg !== null && read.stars.has(n.pkg);
  });
  if (starred.length === 1) return starred[0] ;
  return candidates.length === 1 ? candidates[0]  : null;
}

/**
 * The class a dotted name names: a qualified top-level class and its nested ones, or (unless the name
 * is an import's) a name found in `read` and its nested ones.
 */
function qualified(R     , read               , name        , imported = false)              {
  const parts = name.split(".");
  R.work.n += parts.length;
  if (parts.length > MAX_PARTS) return null;
  const nested = (n                         , from        )              => {
    for (let k = from; n && k < parts.length; k++) n = R.byKey.get(`#${n.id}.${parts[k]}`);
    return n ?? null;
  };
  for (let p = parts.length; p >= 1; p--) {
    R.work.n++;
    const top = R.byKey.get(parts.slice(0, p).join("."));
    if (top) return nested(top, p);
  }
  const head = parts.length > 1 && !imported ? find(R, read, parts[0] ) : null;
  return head ? nested(head, 1) : null;
}

// ---- inheritance ----------------------------------------------------------------------------------

/** The nodes with every parent before its children, each cycle cut where it closes. */
function order(R     , nodes        )         {
  const out         = [];
  for (const start of nodes) {
    const path         = [];
    let x              = start;
    while (x && x.state === 0) {
      R.work.n++;
      x.state = 1;
      path.push(x);
      x = x.parent;
    }
    if (x?.state === 1) path[path.length - 1] .parent = null;
    for (let k = path.length - 1; k >= 0; k--) {
      path[k] .state = 2;
      out.push(path[k] );
    }
  }
  return out;
}

/** Works out a node's place in its hierarchy, its attributes, id column and table, its parent's done first. */
function settle(R     , n      ) {
  R.work.n++;
  const { c } = n;
  const p = n.parent;
  const persistent = c.kind !== "plain";
  n.entityAbove = p ? (p.c.kind === "entity" ? p : p.entityAbove) : null;
  n.root = c.kind === "entity" ? (n.entityAbove ? n.entityAbove.root : n) : null;
  n.access = (persistent && c.idOn) || (p ? p.access : "field");
  n.attrs = persistent ? (n.access === "property" ? c.getters : c.fields) : [];
  const root = n.root;
  const strategy = root?.c.inheritance ?? "SINGLE_TABLE";
  if (root && root !== n && strategy === "JOINED") n.idCol = c.pkJoin === undefined ? n.entityAbove .idCol : c.pkJoin;
  else {
    const ids = n.attrs.filter((a) => a.id);
    if (ids.length === 1 && !ids[0] .composite && ids[0] .map === "basic") n.idCol = ids[0] .column === undefined ? ids[0] .name : ids[0] .column;
    else if (!ids.length) n.idCol = p ? p.idCol : null;
  }
  if (!root) return;
  const entity = c.entityName === undefined ? c.name : c.entityName;
  n.ownTable = c.table === undefined ? entity : c.table;
  if (n.ownTable !== null && !NAME.test(n.ownTable)) n.ownTable = null;
  n.hasOwn = root === n || strategy === "JOINED" || strategy === "TABLE_PER_CLASS";
  n.tableOf = n.hasOwn ? n.ownTable : root.tableOf;
}

// ---- emitting -------------------------------------------------------------------------------------

/** An entity's table (when it has its own) and every column it puts anywhere, with their foreign keys. */
function emitEntity(R     , n      ) {
  const T = n.tableOf;
  if (T === null) return;
  const root = n.root ;
  const strategy = root.c.inheritance ?? "SINGLE_TABLE";
  if (n.hasOwn) add(R, { kind: "table", framework: "jpa", table: T, key: `table ${T}` });
  const above         = [];
  if (n !== root && strategy === "TABLE_PER_CLASS") {
    // Every persistent class above it, entities too.
    for (let x = n.parent; x && spend(R, COPY); x = x.parent) if (x.c.kind !== "plain") above.push(x);
  } else {
    if (n !== root && strategy === "JOINED") {
      column(R, T, n.idCol);
      if (n.idCol !== null) fk(R, T, n.idCol, n.entityAbove .tableOf);
    }
    for (let x = n.parent; x && x.c.kind !== "entity" && spend(R, COPY); x = x.parent) if (x.c.kind === "mapped") above.push(x);
  }
  for (let k = above.length - 1; k >= 0; k--) for (const a of above[k] .attrs) emitAttr(R, above[k] .read, a, T, [], 0, new Set());
  for (const a of n.attrs) emitAttr(R, n.read, a, T, [], 0, new Set());
  if (n === root && strategy !== "TABLE_PER_CLASS") {
    const d = n.c.discriminator;
    if (d !== undefined || (strategy === "SINGLE_TABLE" && n.hasSub)) column(R, T, d === undefined ? "DTYPE" : d);
  }
}

/**
 * One attribute's columns on table `T`, as written in `read`. `frames` are the overrides of the attributes
 * that embed it, outermost first, each with the path from its attribute to this one.
 */
function emitAttr(R     , read               , a      , T        , frames                                        , depth        , visiting           ) {
  if (!spend(R, COPY)) return;
  if (a.map === "one") {
    const target = entityOf(R, read, a.target ?? a.type);
    const name = a.column !== undefined ? a.column : target ? (target.idCol === null ? null : `${a.name}_${target.idCol}`) : `${a.name}_id`;
    column(R, T, name);
    if (target && name !== null) fk(R, T, name, target.tableOf);
    return;
  }
  if (a.map === "many") {
    const target = entityOf(R, read, a.target ?? a.elem);
    if (target?.tableOf && a.column) {
      column(R, target.tableOf, a.column);
      fk(R, target.tableOf, a.column, T);
    }
    return;
  }
  const embeddable = a.type ? find(R, read, a.type) : null;
  if (embeddable?.c.kind === "embeddable") {
    if (depth >= MAX_EMBED || visiting.has(embeddable)) return;
    visiting.add(embeddable);
    const inner                                         = frames.map(([m, p]) => [m, `${p}${a.name}.`]);
    inner.push([a.overrides, ""]);
    for (const b of embeddable.attrs) emitAttr(R, embeddable.read, b, T, inner, depth + 1, visiting);
    visiting.delete(embeddable);
    return;
  }
  if (a.embedded) return;
  let name                           ;
  for (const [m, p] of frames) {
    R.work.n++;
    if (m.has(p + a.name)) {
      name = m.get(p + a.name);
      break;
    }
  }
  if (name === undefined) name = a.column === undefined ? a.name : a.column;
  column(R, T, name);
}

/** The entity a type name names, or null. */
function entityOf(R     , read               , name               )              {
  const n = name ? find(R, read, name) : null;
  return n?.c.kind === "entity" ? n : null;
}

function column(R     , table        , name               ) {
  if (name === null || !NAME.test(name)) return;
  add(R, { kind: "column", framework: "jpa", table, column: name, key: `column ${table}.${name}` });
}

function fk(R     , table        , name        , target               ) {
  if (target === null || !NAME.test(name)) return;
  add(R, { kind: "fk", framework: "jpa", table, column: name, target, key: `fk ${table}.${name} -> ${target}` });
}

/** Adds an entity once, charging its key to the budget. */
function add(R     , e             ) {
  if (R.seen.has(e.key) || !spend(R, e.key.length)) return;
  R.seen.add(e.key);
  R.out.push(e);
}

/** Charges the budget; false once it is spent. */
function spend(R     , cost        )          {
  R.work.n++;
  R.budget -= cost;
  return R.budget > 0;
}
