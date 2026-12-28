/**
 * Python models (CODE-21): Django models and SQLAlchemy (declarative, Flask-SQLAlchemy and Core
 * `Table`s) read as tables, columns and foreign keys, keyed `table <name>`, `column <table>.<column>`
 * and `fk <table>.<column> -> <table>`. Pure, linear and never throwing; it reads the code scanner's
 * tokens (so comments and strings are never code) and keeps only names that read as identifiers.
 *
 * - **Statements.** Only top-level classes (not inside a `def` or another class) are models, and only
 *   statements directly in a class body (at its body's indentation, split at `;`) are its attributes;
 *   method bodies, nested blocks and nested classes other than `Meta` are not read.
 * - **Django** (a file that imports `django`): a class whose base is `Model`, `models.Model`,
 *   `….models.Model` or a model of the same file. `Meta.abstract` and `Meta.proxy` models have no table;
 *   an abstract model's fields pass to its subclasses. The table is `Meta.db_table`, or
 *   `<app>_<model in lower case>` with the app `Meta.app_label`, else the folder above a `models/`
 *   folder, else the file's folder. Fields are `name = …(…)` calls to `ForeignKey`, `OneToOneField` or a
 *   name ending in `Field` (not `ManyToManyField`); a column is named by `db_column`, else `<name>_id`
 *   for a foreign key, else the name. An implicit `id` comes first unless a field is
 *   `primary_key=True`, and a subclass of a concrete model of the file has `<parent>_ptr_id` instead.
 * - **SQLAlchemy**: a class with a literal `__tablename__` (and not `__abstract__ = True`) has its own
 *   table; in a file without `django`, a subclass of `db.Model` without one is a Flask-SQLAlchemy table named in
 *   snake case (a peewee `pw.Model` or any other `<x>.Model` is not). A subclass of a mapped class of the file without a table of its own adds its
 *   columns to its parent's table. Columns are `Column(…)` and `mapped_column(…)` calls and
 *   annotation-only `Mapped[…]` attributes, named by a literal first argument or else the attribute,
 *   with those of the class's unmapped bases (mixins, abstract classes) in the file. A top-level
 *   `x = Table("name", …)` is a table with its named `Column("c", …)`s. A `ForeignKey("t.c")`,
 *   `ForeignKey(Model.attr)` or `ForeignKey(table.c.attr)` argument names the target table.
 * - **Linear work**: the tokens are walked a bounded number of times, inheritance is resolved once per
 *   class, bases before the classes built on them, with an explicit stack (a long chain of bases named
 *   before they are written can't overflow the call stack), a foreign key's target is read once
 *   however many classes inherit it, and what inherited fields and keys add is charged to a budget that
 *   is a multiple of the input. String literals and argument lists are charged as they are read.
 */
import { languageOf, SPECS } from "../code/languages.js";
import { ID, lex, OP, STR,                     } from "../code/tokenize.js";
                                                               

                                                               

const NAME = /^[\p{L}_][\p{L}\p{N}_]{0,127}$/u;
const OPEN                         = { "(": ")", "[": "]", "{": "}" };
const CLOSE = new Set([")", "]", "}"]);
/** What an inherited field or column costs from the budget, beside its key's length. */
const COPY = 16;

/** A call: its dotted callee's parts and its arguments, positional (`kw` null) or keyword. */
                                              
                                                           
/** A statement in a class body or at the top level: `name = value` or `name: annotation [= value]`. */
                                                                                                                                             
              
               
                  
                
                             
  
/** An open `class` or `def` block: its header's indentation and, for a class, the body's. */
                                                                   
                                              

                                                                                                  
                                                                            
                                              
                             
                                           
/** What a Django foreign key names: itself, a class of the file, or `<app>.<model>` (`app` null: the
 *  referring model's own app; `local`: a model of the file by that name is meant when the app is its own). */
                                                                                                                  

            
              
               
                    
             
                 
               
                  
                                                                                                        
                                                                                                        
                                                                    
                              
                             
                     
                    
                                                        
                     
                                
                           
                               
                                         
                                    
                              
                                           
                                                                                           
                             
                                                                                                        
                                      
  

/** The tables, columns and foreign keys declared in a Python file, in the order written. */
export function pythonModels(file        , text        , work       = { n: 0 })                {
  if (languageOf(file) !== "python") return [];
  const src = typeof text === "string" ? text : "";
  const toks = lex(src, SPECS.python .lex, work).toks;
  const C      = {
    toks, text: src, match: brackets(toks, work), work, budget: 4 * src.length + 4096, file: file.replace(/\\/g, "/"),
    django: false, imports: new Map(), classes: new Map(), cores: new Map(), out: [], seen: new Set(), app: null, metas: new Map(),
    isModel: new Map(), fields: new Map(), tables: new Map(), mapped: new Map(), columns: new Map(),
    refs: new Map(), targets: new Map(),
  };
  const items = read(C);
  for (const item of items) if ("core" in item) C.cores.set(item.core.name, nameArg(C, positional(C, item.core.call )) ?? "");
  for (const item of items) {
    if (C.budget <= 0) break;
    if ("core" in item) coreTable(C, item.core);
    else if (C.django && djangoModel(C, item.klass)) djangoTable(C, item.klass);
    else saTable(C, item.klass);
  }
  return C.out;
}

// ---- reading --------------------------------------------------------------------------------------

/** Each opening bracket's matching closer (and the reverse), or -1. */
function brackets(toks       , work      )             {
  const match = new Int32Array(toks.length).fill(-1);
  const stack           = [];
  for (let i = 0; i < toks.length; i++) {
    const t = toks[i] ;
    if (t.k !== OP) continue;
    work.n++;
    if (OPEN[t.t]) stack.push(i);
    else if (CLOSE.has(t.t) && stack.length && OPEN[toks[stack[stack.length - 1] ] .t] === t.t) {
      const o = stack.pop() ;
      match[o] = i;
      match[i] = o;
    }
  }
  return match;
}

/** Walks the logical lines: top-level classes and Core tables in order, imports and class bodies. */
function read(C     )         {
  const { toks } = C;
  const items         = [];
  const stack          = [];
  let a = 0;
  while (a < toks.length) {
    let b = a + 1;
    while (b < toks.length && !toks[b] .bol) b++;
    C.work.n += b - a;
    const col = toks[a] .col;
    while (stack.length && stack[stack.length - 1] .col >= col) stack.pop();
    const top = stack[stack.length - 1];
    if (top && top.klass && top.bodyCol < 0) top.bodyCol = col;
    if (!top) line(C, a, b, col, null, stack, items);
    else if (top.klass && top.bodyCol === col) line(C, a, b, col, top.klass, stack, items);
    a = b;
  }
  for (const item of items) if ("klass" in item) C.classes.set(item.klass.name, item.klass);
  return items;
}

/** One logical line `[a, b)` at the top level (`owner` null) or directly in `owner`'s body. */
function line(C     , a        , b        , col        , owner              , stack         , items        ) {
  const t = C.toks[a] ;
  if (t.k === ID && (t.t === "def" || (t.t === "async" && C.toks[a + 1]?.t === "def"))) {
    stack.push({ col, klass: null, bodyCol: -1 });
    return;
  }
  if (t.k === ID && t.t === "class") {
    const k = header(C, a, b);
    if (!k) return;
    stack.push({ col, klass: k.klass, bodyCol: -1 });
    if (owner) owner.nested.set(k.klass.name, k.klass);
    else items.push({ klass: k.klass });
    statements(C, k.body, b, k.klass, items);
    return;
  }
  statements(C, a, b, owner, items);
}

/** `class Name(bases):` at `a`: the class and where its inline body starts. */
function header(C     , a        , b        )                                        {
  const { toks } = C;
  const name = toks[a + 1];
  if (!name || name.k !== ID) return null;
  let i = a + 2;
  const bases           = [];
  if (toks[i]?.t === "(") {
    const close = C.match[i] ;
    if (close < 0 || close >= b) return null;
    for (const arg of args(C, i + 1, close)) {
      const dotted = arg.kw === null ? dottedAt(C, arg.from, arg.to) : null;
      if (dotted && dotted.end === arg.to) bases.push(dotted.parts.join("."));
    }
    i = close + 1;
  }
  if (toks[i]?.t !== ":" || i >= b) return null;
  return { klass: { name: name.t, bases, stmts: [], nested: new Map() }, body: i + 1 };
}

/** The statements of `[a, b)`, split at `;`, read into `owner`'s body or the top level. */
function statements(C     , a        , b        , owner              , items        ) {
  let s = a;
  for (let i = a; i <= b; i++) {
    if (i < b && C.toks[i] .t !== ";") continue;
    if (i > s) statement(C, s, i, owner, items);
    s = i + 1;
  }
}

function statement(C     , a        , b        , owner              , items        ) {
  const { toks } = C;
  const first = toks[a] ;
  if (first.k !== ID) return;
  if (!owner && (first.t === "from" || first.t === "import")) return imports(C, a, b);
  const op = toks[a + 1];
  let ann                          = null;
  let value = -1;
  if (op?.t === "=") value = a + 2;
  else if (op?.t === ":") {
    let eq = a + 2;
    while (eq < b && toks[eq] .t !== "=") eq = C.match[eq]  > eq ? C.match[eq]  + 1 : eq + 1;
    ann = [a + 2, eq];
    if (eq < b) value = eq + 1;
  } else return;
  const v = value >= 0 && value < b ? value : -1;
  const stmt       = {
    name: first.t,
    ann,
    call: v >= 0 ? callAt(C, v, b) : null,
    str: v >= 0 && v === b - 1 && toks[v] .k === STR ? literal(C, toks[v] ) : null,
    isTrue: v === b - 1 && toks[v] .t === "True",
    from: a,
    to: b,
  };
  if (owner) owner.stmts.push(stmt);
  else if (stmt.call && last(stmt.call) === "Table") items.push({ core: stmt });
}

/** `from M import a [as b], …` and `import M`: the names each module gives, and whether Django is used. */
function imports(C     , a        , b        ) {
  const { toks } = C;
  let i = a + 1;
  let dots = 0;
  while (i < b && (toks[i] .t === "." || toks[i] .t === "...")) dots += toks[i++] .t.length;
  const mod = toks[i]?.t === "import" ? null : dottedAt(C, i, b);
  if (mod?.parts[0] === "django") C.django = true;
  if (toks[a] .t !== "from" || toks[mod ? mod.end : i]?.t !== "import") return;
  const parts = mod ? mod.parts : [];
  const at = parts.lastIndexOf("models");
  const app = at > 0 ? (NAME.test(parts[at - 1] ) ? parts[at - 1]  : undefined) : at === 0 || dots > 0 ? null : undefined;
  for (let j = (mod ? mod.end : i) + 1; j < b; j++) {
    const t = toks[j] ;
    if (t.k !== ID) continue;
    const alias = toks[j + 1]?.t === "as" && toks[j + 2]?.k === ID ? toks[j + 2] .t : t.t;
    C.imports.set(alias, app === undefined ? null : { app, name: t.t });
    if (alias !== t.t) j += 2;
  }
}

/** A dotted name `a.b.c` starting at `i`, and the index after it. */
function dottedAt(C     , i        , b        )                                          {
  const { toks } = C;
  if (i >= b || toks[i] .k !== ID) return null;
  const parts = [toks[i] .t];
  let j = i + 1;
  while (j + 1 < b && toks[j] .t === "." && toks[j + 1] .k === ID) {
    parts.push(toks[j + 1] .t);
    j += 2;
  }
  C.work.n += j - i;
  return { parts, end: j };
}

/** `callee(args)` filling exactly `[a, b)`. */
function callAt(C     , a        , b        )              {
  const d = dottedAt(C, a, b);
  if (!d || C.toks[d.end]?.t !== "(" || C.match[d.end] !== b - 1) return null;
  return { callee: d.parts, args: args(C, d.end + 1, b - 1) };
}

/** The arguments in `[a, b)`, split at top-level commas. */
function args(C     , a        , b        )        {
  const { toks } = C;
  const out        = [];
  let s = a;
  for (let i = a; i <= b; i++) {
    if (i < b && toks[i] .t !== ",") {
      if (C.match[i]  > i && C.match[i]  < b) i = C.match[i] ;
      continue;
    }
    if (i > s) {
      const kw = toks[s] .k === ID && toks[s + 1]?.t === "=" && s + 2 <= i ? toks[s] .t : null;
      out.push({ kw, from: kw === null ? s : s + 2, to: i });
    }
    s = i + 1;
  }
  C.work.n += b - a;
  return out;
}

const last = (call      ) => call.callee[call.callee.length - 1] ;
/** The `n`th positional argument, and a keyword argument, charging the arguments looked through. */
function positional(C     , call      , n = 0)                  {
  C.work.n += call.args.length;
  return call.args.filter((x) => x.kw === null)[n];
}
function keyword(C     , call      , kw        )                  {
  C.work.n += call.args.length;
  return call.args.find((x) => x.kw === kw);
}

/** A plain string literal's text (no f-, b- or escape-bearing strings), or null. */
function literal(C     , t     )                {
  C.work.n += t.to - t.at;
  const s = C.text.slice(t.at, t.to);
  let p = 0;
  while (p < s.length && /[rRuU]/.test(s[p] )) p++;
  const q = s[p];
  if (q !== '"' && q !== "'") return null;
  const quote = s.startsWith(q.repeat(3), p) ? q.repeat(3) : q;
  if (s.length < p + 2 * quote.length || !s.endsWith(quote)) return null;
  return s.slice(p + quote.length, s.length - quote.length);
}

/** A name from a string literal argument, when it reads as an identifier. */
function nameArg(C     , arg                 )                {
  if (!arg || arg.to !== arg.from + 1 || C.toks[arg.from] .k !== STR) return null;
  const s = literal(C, C.toks[arg.from] );
  return s !== null && NAME.test(s) ? s : null;
}

const named = (s               ) => (s !== null && NAME.test(s) ? s : null);

// ---- output ---------------------------------------------------------------------------------------

function emit(C     , framework           , kind                     , table        , column         , target         ) {
  const key = kind === "table" ? `table ${table}` : kind === "column" ? `column ${table}.${column}` : `fk ${table}.${column} -> ${target}`;
  if (C.seen.has(key) || C.budget <= 0) return;
  C.seen.add(key);
  C.budget -= key.length;
  const e              = { kind, framework, table, key };
  if (column !== undefined) e.column = column;
  if (target !== undefined) e.target = target;
  C.out.push(e);
}

// ---- inheritance ----------------------------------------------------------------------------------

/** The classes of the file that `k` names as bases, other than itself. */
const localBases = (C     , k       ) => k.bases.map((b) => C.classes.get(b)).filter((b)             => b !== undefined && b !== k);

/**
 * `of(k)`, memoised in `memo`, worked out for `deps(k)` first, depth first with an explicit stack, so
 * `of` reads its bases' values from `memo` and never recurses. A base still being worked out (a cycle)
 * reads as `guard`.
 */
function resolve   (C     , root       , memo               , guard   , deps                       , of                 )    {
  if (memo.has(root)) return memo.get(root) ;
  memo.set(root, guard);
  const stack = [{ k: root, ds: deps(root), i: 0 }];
  while (stack.length) {
    const top = stack[stack.length - 1] ;
    C.work.n++;
    if (top.i < top.ds.length) {
      const d = top.ds[top.i++] ;
      if (!memo.has(d)) {
        memo.set(d, guard);
        stack.push({ k: d, ds: deps(d), i: 0 });
      }
      continue;
    }
    stack.pop();
    memo.set(top.k, of(top.k));
  }
  return memo.get(root) ;
}

// ---- Django ---------------------------------------------------------------------------------------

/** Whether `k` is a Django model: a base is `Model`, `models.Model` or a model of the file. */
function djangoModel(C     , k       )          {
  const bases = (x       ) => localBases(C, x);
  return resolve(C, k, C.isModel, false, bases, (x) =>
    x.bases.some((b) => b === "Model" || b === "models.Model" || b.endsWith(".models.Model")) || bases(x).some((b) => C.isModel.get(b) ),
  );
}

function meta(C     , k       )             {
  const memo = C.metas.get(k);
  if (memo) return memo;
  const m             = { abstract: false, proxy: false, table: null, app: null };
  for (const s of k.nested.get("Meta")?.stmts ?? []) {
    C.work.n++;
    if (s.name === "abstract") m.abstract = s.isTrue;
    else if (s.name === "proxy") m.proxy = s.isTrue;
    else if (s.name === "db_table") m.table = named(s.str);
    else if (s.name === "app_label") m.app = named(s.str);
  }
  C.metas.set(k, m);
  return m;
}

/** The app a model's table is prefixed with: `Meta.app_label`, else from the file's path. */
function appOf(C     , k       )         {
  const label = meta(C, k).app;
  if (label) return label;
  if (C.app !== null) return C.app;
  const dirs = C.file.split("/").filter(Boolean).slice(0, -1);
  const at = dirs.lastIndexOf("models");
  const app = at > 0 ? dirs[at - 1]  : at === 0 ? "" : (dirs[dirs.length - 1] ?? "");
  return (C.app = NAME.test(app) ? app : "");
}

const prefixed = (app        , model        ) => (app ? `${app}_${model.toLowerCase()}` : model.toLowerCase());

/** A Django model's table, or null for an abstract or proxy model or a class that is none. */
function djangoTableOf(C     , k       )                {
  const memo = C.tables.get(k);
  if (memo !== undefined) return memo;
  let table                = null;
  if (djangoModel(C, k)) {
    const m = meta(C, k);
    if (!m.abstract && !m.proxy) table = m.table ?? prefixed(appOf(C, k), k.name);
  }
  C.tables.set(k, table);
  return table;
}

/** A model's fields: its abstract bases' (left to right), then its own, a later one replacing by name. */
function djangoFields(C     , k       )                     {
  const abstractBases = (x       ) => localBases(C, x).filter((b) => djangoModel(C, b) && meta(C, b).abstract);
  return resolve(C, k, C.fields, new Map(), abstractBases, (x) => ownFields(C, x, abstractBases(x)));
}

function ownFields(C     , k       , bases         )                     {
  const out = new Map               ();
  for (const base of bases) {
    for (const [name, f] of C.fields.get(base) ) {
      if (C.budget <= 0) break;
      C.work.n++;
      C.budget -= COPY;
      out.set(name, f);
    }
  }
  for (const s of k.stmts) {
    C.work.n++;
    const call = s.call;
    if (!call) continue;
    const callee = last(call);
    const fk = callee === "ForeignKey" || callee === "OneToOneField";
    if (!fk && (!callee.endsWith("Field") || callee === "ManyToManyField")) continue;
    const pk = keyword(C, call, "primary_key");
    out.set(s.name, {
      name: s.name,
      column: nameArg(C, keyword(C, call, "db_column")) ?? (fk ? `${s.name}_id` : s.name),
      fk: fk ? call : null,
      pk: pk !== undefined && pk.to === pk.from + 1 && C.toks[pk.from] .t === "True",
    });
  }
  return out;
}

/** The table a Django foreign key points at, or null when it can't be known from this file. */
function djangoTarget(C     , k       , own        , call      )                {
  const ref = djangoRef(C, call);
  if (!ref) return null;
  if ("self" in ref) return own;
  if ("klass" in ref) return djangoModel(C, ref.klass) ? djangoTableOf(C, ref.klass) : null;
  const app = appOf(C, k);
  const label = ref.app ?? app;
  const local = ref.local && label === app ? C.classes.get(ref.model) : undefined;
  return local && djangoModel(C, local) ? djangoTableOf(C, local) : prefixed(label, ref.model);
}

/** What a foreign key's `to` (or first argument) names, read once per call: `"self"`, `"app.Model"` or
 *  `"Model"`, a class of the file, or an imported name. */
function djangoRef(C     , call      )            {
  if (C.refs.has(call)) return C.refs.get(call) ;
  let ref            = null;
  const arg = keyword(C, call, "to") ?? positional(C, call);
  const t = arg && arg.to === arg.from + 1 ? C.toks[arg.from]  : null;
  if (t?.k === STR) {
    const s = literal(C, t);
    const parts = (s ?? "").split(".");
    if (s === "self") ref = { self: true };
    else if (parts.length <= 2 && parts.every((p) => NAME.test(p))) ref = { app: parts.length === 2 ? parts[0]  : null, model: parts[parts.length - 1] , local: true };
  } else if (t?.k === ID) {
    const klass = C.classes.get(t.t);
    const imported = C.imports.get(t.t);
    if (klass) ref = { klass };
    else if (imported) ref = { app: imported.app, model: imported.name, local: false };
  }
  C.refs.set(call, ref);
  return ref;
}

function djangoTable(C     , k       ) {
  const table = djangoTableOf(C, k);
  if (!table) return;
  emit(C, "django", "table", table);
  const parent = k.bases.map((b) => C.classes.get(b)).find((b) => b !== undefined && b !== k && djangoTableOf(C, b) !== null);
  const fields = djangoFields(C, k);
  if (parent) {
    const ptr = `${parent.name.toLowerCase()}_ptr_id`;
    emit(C, "django", "column", table, ptr);
    emit(C, "django", "fk", table, ptr, djangoTableOf(C, parent) );
  } else if (![...fields.values()].some((f) => f.pk)) emit(C, "django", "column", table, "id");
  for (const f of fields.values()) {
    if (C.budget <= 0) return;
    emit(C, "django", "column", table, f.column);
    const target = f.fk && djangoTarget(C, k, table, f.fk);
    if (target) emit(C, "django", "fk", table, f.column, target);
  }
}

// ---- SQLAlchemy -----------------------------------------------------------------------------------

const snake = (name        ) => name.replace(/((?<=[a-z0-9])[A-Z]|(?!^)[A-Z](?=[a-z]))/g, "_$1").toLowerCase().replace(/^_+/, "");

/** Where a class's columns go: its own table, its mapped parent's (single-table), or nowhere. */
function mapping(C     , k       )          {
  return resolve(C, k, C.mapped, null, (x) => localBases(C, x), (x) => ownMapping(C, x));
}

function ownMapping(C     , k       )          {
  let m          = null;
  const own = k.stmts.filter((s) => s.name === "__tablename__").pop();
  const abstract = k.stmts.some((s) => s.name === "__abstract__" && s.isTrue);
  if (!abstract) {
    const parent = localBases(C, k).map((b) => C.mapped.get(b)).find((b)              => b != null);
    if (own) m = named(own.str) === null ? null : { table: own.str , own: true };
    else if (parent) m = { table: parent.table, own: false };
    else if (!C.django && k.bases.includes("db.Model")) m = { table: snake(k.name), own: true };
  }
  return m;
}

/** A class's columns: those of its unmapped bases in the file (left to right), then its own. */
function saColumns(C     , k       )                      {
  const unmapped = (x       ) => localBases(C, x).filter((b) => mapping(C, b) === null);
  return resolve(C, k, C.columns, new Map(), unmapped, (x) => ownColumns(C, x, unmapped(x)));
}

function ownColumns(C     , k       , bases         )                      {
  const out = new Map                ();
  for (const base of bases) {
    for (const [name, c] of C.columns.get(base) ) {
      if (C.budget <= 0) break;
      C.work.n++;
      C.budget -= COPY;
      out.set(name, c);
    }
  }
  for (const s of k.stmts) {
    C.work.n++;
    if (s.name.startsWith("__") && s.name.endsWith("__")) continue;
    const callee = s.call && last(s.call);
    if (callee === "Column" || callee === "mapped_column") {
      out.set(s.name, { name: nameArg(C, positional(C, s.call )) ?? s.name, fks: s.call .args.filter((x) => x.kw === null) });
    } else if (s.ann && s.call === null && s.to === s.ann[1] && isMapped(C, s.ann)) out.set(s.name, { name: s.name, fks: [] });
  }
  return out;
}

/** Whether an annotation is `Mapped[…]` (or `x.Mapped[…]`). */
function isMapped(C     , [a, b]                  )          {
  const d = dottedAt(C, a, b);
  return d !== null && d.parts[d.parts.length - 1] === "Mapped" && C.toks[d.end]?.t === "[";
}

/** The table a `ForeignKey(…)` among `args` names, or null. */
function saTarget(C     , args       )                {
  for (const arg of args) {
    const call = callAt(C, arg.from, arg.to);
    if (!call || last(call) !== "ForeignKey") continue;
    const first = positional(C, call);
    if (!first) return null;
    const t = C.toks[first.from] ;
    if (t.k === STR && first.to === first.from + 1) {
      const parts = (literal(C, t) ?? "").split(".");
      return parts.length >= 2 && parts.every((p) => NAME.test(p)) ? parts.slice(0, -1).join(".") : null;
    }
    const d = dottedAt(C, first.from, first.to);
    if (!d || d.end !== first.to) return null;
    if (d.parts.length === 2) {
      const k = C.classes.get(d.parts[0] );
      return (k && mapping(C, k)?.table) ?? null;
    }
    return d.parts.length === 3 && d.parts[1] === "c" ? C.cores.get(d.parts[0] ) || null : null;
  }
  return null;
}

function saTable(C     , k       ) {
  const m = mapping(C, k);
  if (!m) return;
  if (m.own) emit(C, "sqlalchemy", "table", m.table);
  for (const c of saColumns(C, k).values()) {
    if (C.budget <= 0) return;
    emit(C, "sqlalchemy", "column", m.table, c.name);
    if (!C.targets.has(c)) C.targets.set(c, saTarget(C, c.fks));
    const target = C.targets.get(c);
    if (target) emit(C, "sqlalchemy", "fk", m.table, c.name, target);
  }
}

/** A top-level `x = Table("name", …, Column("c", …), …)`. */
function coreTable(C     , s      ) {
  const call = s.call ;
  const table = nameArg(C, positional(C, call));
  if (!table) return;
  emit(C, "sqlalchemy", "table", table);
  for (const arg of call.args) {
    C.work.n++;
    if (arg.kw !== null) continue;
    const col = callAt(C, arg.from, arg.to);
    const name = col && last(col) === "Column" ? nameArg(C, positional(C, col)) : null;
    if (!col || !name) continue;
    emit(C, "sqlalchemy", "column", table, name);
    const target = saTarget(C, col.args.filter((x) => x.kw === null));
    if (target) emit(C, "sqlalchemy", "fk", table, name, target);
  }
}
