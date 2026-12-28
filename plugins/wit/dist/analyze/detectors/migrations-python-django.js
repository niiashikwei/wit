/**
 * The Django reading of the migrations-python detector (CODE-25): a migration's top-level `Migration`
 * class's `operations` list (`SeparateDatabaseAndState`'s database operations opened, 32 deep at most),
 * read against the project's model state, which follows each model's table and fields from migration to
 * migration so a foreign key's `_id` column and a join table are named right. Each operation has its own
 * handler; `RunPython`, `RunSQL` and names it can't read are partly read.
 */
import {           arg, argVal,            emit, isTrue, items, listOf, NAME, named, nameOf,           partly,                     val } from "./migrations-python-read.js";

const MAX_DEPTH = 32;

/** The app a migration's path gives (the folder above its `migrations/` folder, "" at the root), or null when it is in none. */
export function appOf(path        )                {
  const dirs = path.split("/").slice(0, -1);
  const at = dirs.lastIndexOf("migrations");
  return at < 0 ? null : at > 0 ? dirs[at - 1]  : "";
}

/** One operation of a migration: its class name and call, read later against the project's model state
 *  (`bad`: a `SeparateDatabaseAndState` whose database operations can't be read). */
                                                                            
                                                          

/** A migration's operations, `SeparateDatabaseAndState`'s database operations opened in place. */
export function djangoFile(S     , top     , app        )                {
  const { toks, match } = S;
  const alias = top.migrations ;
  const cls = top.classes.find((c) => c.name === "Migration");
  const first = cls ? toks[cls.body] : undefined;
  if (!cls || !first) return null;
  const ops         = [];
  // The class body's logical lines at its first line's indentation (or the inline body), split at `;`.
  const inline = !first.bol;
  for (let i = cls.body; i < cls.end; ) {
    let b = i + 1;
    while (b < cls.end && !toks[b] .bol) b++;
    if (inline || toks[i] .col === first.col) {
      let s = i;
      for (let j = i; j <= b; j++) {
        S.work.n++;
        if (j < b && toks[j] .t !== ";") {
          if (match[j]  > j && match[j]  < b) j = match[j] ;
          continue;
        }
        if (s < j && toks[s] .t === "operations" && toks[s + 1]?.t === "=" && toks[s + 2]?.t === "[") collect(items(S, s + 2, j), 0);
        s = j + 1;
      }
    } else S.work.n += b - i;
    if (inline) break;
    i = b;
  }
  return { S, app, ops };

  function collect(list       , depth        ) {
    for (const x of list) {
      const v = val(S, x.from, x.to);
      if (v.k !== "call" || v.callee.length !== 2 || v.callee[0] !== alias) continue;
      const name = v.callee[1] ;
      const line = toks[x.from] .line;
      if (name !== "SeparateDatabaseAndState") {
        ops.push({ name, open: v.open, line });
        continue;
      }
      const db = arg(S, items(S, v.open), 0, "database_operations");
      if (!db) continue;
      const l = listOf(S, db);
      if (!l || depth >= MAX_DEPTH) ops.push({ name, open: v.open, line, bad: true });
      else collect(l, depth + 1);
    }
  }
}

                                                                                                                                                                          
                                                                                                                                      

                  
           
                              
                                                                                                                    
                                       
  

const modelKey = (app        , name        ) => `${app}\0${name}`;
const defaultTable = (app        , name        ) => (app ? `${app}_${name}` : name);

/** The project's model state, with every table a `CreateModel` sets explicitly. */
export function djangoTables(files          , out     )     {
  const D     = { out, state: new Map(), explicit: new Map() };
  for (const f of files)
    for (const o of f.ops) {
      if (o.name !== "CreateModel") continue;
      const args = items(f.S, o.open);
      const name = nameOf(f.S, arg(f.S, args, 0, "name"), null);
      const options = optionsOf(f.S, arg(f.S, args, 2, "options"));
      const key = name === null ? "" : modelKey(f.app, name.toLowerCase());
      if (name !== null && options.table !== undefined && !D.explicit.has(key)) D.explicit.set(key, options.table);
    }
  return D;
}

                                                                                      

/** A `CreateModel`'s options: `db_table` (undefined: none; null: unreadable), whether it is managed (not proxy, not `managed: False`), and its `indexes`. */
function optionsOf(S     , x                 )          {
  const o          = { table: undefined, managed: true, indexes: [] };
  const v = argVal(S, x);
  if (v.k !== "dict") return o;
  for (const e of items(S, v.open)) {
    let colon = e.from + 1;
    while (colon < e.to && S.toks[colon] .t !== ":") colon++;
    const k = val(S, e.from, colon);
    if (k.k !== "str" || colon >= e.to) continue;
    const value      = { kw: null, from: colon + 1, to: e.to };
    if (k.s === "db_table") o.table = isTrue(S, value, "None") ? undefined : nameOf(S, value, null);
    else if (k.s === "proxy" && isTrue(S, value, "True")) o.managed = false;
    else if (k.s === "managed" && isTrue(S, value, "False")) o.managed = false;
    else if (k.s === "indexes") o.indexes = listOf(S, value) ?? [];
  }
  return o;
}

/** A model's state, made from the project's explicit table or the default name when the project never created it. */
function modelOf(D    , app        , name        )          {
  const key = modelKey(app, name);
  let m = D.state.get(key);
  if (!m) {
    const t = D.explicit.get(key);
    m = { app, name, table: t === undefined ? defaultTable(app, name) : t, explicit: t !== undefined, managed: true, fields: new Map() };
    D.state.set(key, m);
  }
  return m;
}

/** A field call's kind and column (null when `db_column` can't be read), or null when it isn't a call. */
function fieldOf(S     , name        , x                 )                 {
  const v = argVal(S, x);
  if (v.k !== "call") return null;
  const last = v.callee[v.callee.length - 1] ;
  const args = items(S, v.open);
  const to = arg(S, args, 0, "to");
  if (last === "ManyToManyField") {
    const db = arg(S, args, -1, "db_table");
    return { kind: "m2m", column: null, explicit: false, through: arg(S, args, -1, "through") !== undefined, join: db ? nameOf(S, db, null) : undefined, to, src: S };
  }
  const kind = last === "ForeignKey" || last === "OneToOneField" ? "fk" : "col";
  const dbc = arg(S, args, -1, "db_column");
  return { kind, column: dbc ? nameOf(S, dbc, null) : kind === "fk" ? `${name}_id` : name, explicit: !!dbc, through: false, join: undefined, to, src: S };
}

/** The table a foreign key's `to` names (`"app.Model"`, `"Model"` of the same app, or `"self"`), or null. */
function targetOf(D    , m         , f         )                {
  const v = argVal(f.src, f.to);
  if (v.k !== "str" || v.s === null) return null;
  if (v.s === "self") return m.table;
  const parts = v.s.split(".");
  const [app, model] = parts.length === 2 ? parts : [m.app, v.s];
  return NAME.test(model ) && (app === "" || NAME.test(app )) ? modelOf(D, app , model .toLowerCase()).table : null;
}

/** The join table of a many-to-many field without `through` on a model's table: its `db_table` or `<table>_<field>` (null when it can't be read). */
const joinOf = (table        , field        , f         ) => (f.join !== undefined ? f.join : `${table}_${field}`);

/** A model field's creation: a column (and its foreign key), or a join table. */
function createField(D    , F        , line        , what        , m         , name        , f         , op                         ) {
  const add = (o      ) => emit(D.out, F.S, "django", line, o);
  if (f.kind === "m2m") {
    if (f.through) return;
    const join = joinOf(m.table , name, f);
    if (join === null) return partly(D.out, F.S, "django", line, what);
    return add({ op: "create_table", table: join });
  }
  if (f.column === null) return partly(D.out, F.S, "django", line, what);
  add({ op, table: m.table , column: f.column });
  const target = f.kind === "fk" ? targetOf(D, m, f) : null;
  if (target !== null) add({ op: "fk", table: m.table , columns: [f.column], target });
}

/** An index's columns: its fields as their columns (`-` dropped), then `?` for each expression; null when it has neither. */
function djIndex(F        , m         , x                 )                  {
  const { S } = F;
  const v = argVal(S, x);
  if (v.k !== "call") return null;
  const args = items(S, v.open);
  const cols           = [];
  for (const i of listOf(S, arg(S, args, -1, "fields")) ?? []) {
    const f = val(S, i.from, i.to);
    const name = f.k === "str" && f.s !== null ? named(f.s.replace(/^-/, "")) : null;
    const field = name === null ? undefined : m.fields.get(name);
    cols.push(name === null ? "?" : field ? (field.column ?? "?") : name);
  }
  for (const a of args) if (a.kw === null) (S.work.n++, cols.push("?"));
  return cols.length ? cols : null;
}


// ---- operations -----------------------------------------------------------------------------------

/** What an operation's handler reads: the project's model state, the migration, the operation and its arguments. */
                                                                           
                                

const nameAt = (c     , pos        , kw        ) => nameOf(c.S, arg(c.S, c.args, pos, kw), null);
/** The model an argument names, in the migration's app. */
const modelAt = (c     , pos        , kw        )                 => {
  const n = nameAt(c, pos, kw);
  return n === null ? null : modelOf(c.D, c.app, n.toLowerCase());
};
const fail          = (c) => partly(c.D.out, c.S, "django", c.o.line, c.o.name);
const add = (c     , e      ) => emit(c.D.out, c.S, "django", c.o.line, e);

/** `CreateModel`: the model's state, then (when managed) its table, its fields' columns, foreign keys and join tables, and its indexes. */
function createModel(c     ) {
  const { S, app, args } = c;
  const n = nameAt(c, 0, "name");
  if (n === null) return fail(c);
  const opts = optionsOf(S, arg(S, args, 2, "options"));
  const lower = n.toLowerCase();
  const table = opts.table === undefined ? defaultTable(app, lower) : opts.table;
  const m          = { app, name: lower, table, explicit: opts.table !== undefined, managed: opts.managed, fields: new Map() };
  c.D.state.set(modelKey(app, lower), m);
  if (!m.managed) return;
  if (table === null) return fail(c);
  add(c, { op: "create_table", table });
  const fields = arg(S, args, 1, "fields");
  const list = fields ? listOf(S, fields) : [];
  if (!list) fail(c);
  for (const x of list ?? []) {
    const pair = listOf(S, x);
    const fname = pair && pair.length === 2 ? nameOf(S, pair[0], null) : null;
    const f = fname === null ? null : fieldOf(S, fname, pair [1]);
    if (!f) {
      fail(c);
      continue;
    }
    m.fields.set(fname , f);
    createField(c.D, c.F, c.o.line, c.o.name, m, fname , f, "column");
  }
  for (const x of opts.indexes) {
    const cols = djIndex(c.F, m, x);
    if (cols) add(c, { op: "create_index", table, columns: cols });
    else fail(c);
  }
}

/** `AddField` (a column, its foreign key or a join table) and `AlterField` (a column altered). */
function addOrAlterField(c     ) {
  const m = modelAt(c, 0, "model_name");
  const n = nameAt(c, 1, "name");
  const f = n === null ? null : fieldOf(c.S, n, arg(c.S, c.args, 2, "field"));
  if (!m || !f) return fail(c);
  m.fields.set(n , f);
  if (!m.managed) return;
  if (m.table === null) return fail(c);
  if (c.o.name === "AddField") return createField(c.D, c.F, c.o.line, c.o.name, m, n , f, "add_column");
  if (f.kind === "m2m") return;
  if (f.column === null) return fail(c);
  add(c, { op: "alter_column", table: m.table, column: f.column });
}

/** `RemoveField`: its column dropped, or its join table. */
function removeField(c     ) {
  const m = modelAt(c, 0, "model_name");
  const n = nameAt(c, 1, "name");
  if (!m || n === null) return fail(c);
  const f = m.fields.get(n);
  m.fields.delete(n);
  if (!m.managed) return;
  if (m.table === null) return fail(c);
  if (f?.kind === "m2m") {
    if (f.through) return;
    const join = joinOf(m.table, n, f);
    return join === null ? fail(c) : add(c, { op: "drop_table", table: join });
  }
  const column = f ? f.column : n;
  return column === null ? fail(c) : add(c, { op: "drop_column", table: m.table, column });
}

/** `RenameField`: its column renamed (unless `db_column` keeps it), or its default join table. */
function renameField(c     ) {
  const m = modelAt(c, 0, "model_name");
  const from = nameAt(c, 1, "old_name");
  const to = nameAt(c, 2, "new_name");
  if (!m || from === null || to === null) return fail(c);
  const f          = m.fields.get(from) ?? { kind: "col", column: from, explicit: false, through: false, join: undefined, to: undefined, src: c.S };
  m.fields.delete(from);
  const renamed          = { ...f, column: f.explicit || f.kind === "m2m" ? f.column : f.kind === "fk" ? `${to}_id` : to };
  m.fields.set(to, renamed);
  if (!m.managed) return;
  if (m.table === null) return fail(c);
  if (f.kind === "m2m") {
    if (!f.through && f.join === undefined) add(c, { op: "rename_table", table: `${m.table}_${from}`, to: `${m.table}_${to}` });
    return;
  }
  if (!f.explicit) add(c, { op: "rename_column", table: m.table, column: f.column , to: renamed.column  });
}

/** `RenameModel`: its default table renamed; an explicit table stays. */
function renameModel(c     ) {
  const { D, app } = c;
  const from = nameAt(c, 0, "old_name");
  const to = nameAt(c, 1, "new_name");
  if (from === null || to === null) return fail(c);
  const m = modelOf(D, app, from.toLowerCase());
  D.state.delete(modelKey(app, m.name));
  const lower = to.toLowerCase();
  const next          = { ...m, name: lower, table: m.explicit ? m.table : defaultTable(app, lower) };
  D.state.set(modelKey(app, lower), next);
  if (m.managed && !m.explicit && m.table !== next.table) add(c, { op: "rename_table", table: m.table , to: next.table  });
}

/** `AlterModelTable`: the model's table renamed to the one given, or back to its default for `None`. */
function alterModelTable(c     ) {
  const m = modelAt(c, 0, "name");
  if (!m) return fail(c);
  const x = arg(c.S, c.args, 1, "table");
  const none = !x || isTrue(c.S, x, "None");
  const table = none ? defaultTable(c.app, m.name) : nameOf(c.S, x, null);
  const old = m.table;
  m.table = table;
  m.explicit = !none;
  if (!m.managed) return;
  if (table === null || old === null) return fail(c);
  if (old !== table) add(c, { op: "rename_table", table: old, to: table });
}

/** `DeleteModel`: its table dropped, then its default and `db_table` join tables. */
function deleteModel(c     ) {
  const m = modelAt(c, 0, "name");
  if (!m) return fail(c);
  c.D.state.delete(modelKey(c.app, m.name));
  if (!m.managed) return;
  if (m.table === null) return fail(c);
  add(c, { op: "drop_table", table: m.table });
  for (const [n, f] of m.fields) {
    c.D.out.work.n++;
    if (f.kind !== "m2m" || f.through) continue;
    const join = joinOf(m.table, n, f);
    if (join === null) fail(c);
    else add(c, { op: "drop_table", table: join });
  }
}

/** `AddIndex`: an index on the model's table. */
function addIndex(c     ) {
  const m = modelAt(c, 0, "model_name");
  if (!m) return fail(c);
  if (!m.managed) return;
  const cols = djIndex(c.F, m, arg(c.S, c.args, 1, "index"));
  if (m.table === null || !cols) return fail(c);
  add(c, { op: "create_index", table: m.table, columns: cols });
}

/** Each operation's handler, by class name; a Map, so an operation named like a prototype member has none. */
const HANDLERS = new Map                 ([
  ["RunPython", fail],
  ["RunSQL", fail],
  ["CreateModel", createModel],
  ["AddField", addOrAlterField],
  ["AlterField", addOrAlterField],
  ["RemoveField", removeField],
  ["RenameField", renameField],
  ["RenameModel", renameModel],
  ["AlterModelTable", alterModelTable],
  ["DeleteModel", deleteModel],
  ["AddIndex", addIndex],
]);

/** One operation of a migration, read against the project's model state; other operations give nothing. */
export function djangoOp(D    , F        , o      ) {
  const c      = { D, F, o, S: F.S, app: F.app, args: items(F.S, o.open) };
  if (o.bad) return fail(c);
  HANDLERS.get(o.name)?.(c);
}
