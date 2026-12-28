/**
 * The Alembic reading of the migrations-python detector (CODE-25): a revision's top-level `upgrade()` and
 * `upgrade_<engine>()` bodies, the calls on `op` (by any alias) and on the alias of a
 * `with op.batch_alter_table(t) as b:` inside its block, read as operations; `op.execute` and names it
 * can't read are partly read. Each body is walked once and each alias found by name at once.
 */
import { ID } from "../code/tokenize.js";
import {           arg, argVal,                      emit, isTrue, items, listOf, NAME, named, nameOf, names,           partly,                               val } from "./migrations-python-read.js";

/** What a `batch_alter_table` alias can run. */
const BATCH = new Set(["add_column", "drop_column", "alter_column", "create_index", "create_foreign_key", "execute"]);

/** The `upgrade()` and `upgrade_<engine>()` bodies of a revision. */
export function alembicFile(S     , top     , out     ) {
  for (const d of top.defs) if (d.name === "upgrade" || d.name.startsWith("upgrade_")) upgrade(S, d, top, out);
}

/** A `batch_alter_table` alias: its name, its table (null when it can't be read) and its `with`'s indentation. */
                                                                 

/** Each call on `op`, or on a batch alias inside its block, in `[d.body, d.end)`. */
function upgrade(S     , d     , top     , out     ) {
  const { toks, match } = S;
  // The open aliases in the order they were opened (to close them), and each name's, latest last (to find one at once).
  const aliases          = [];
  const byName = new Map                 ();
  let col = toks[d.body - 1] .col;
  for (let i = d.body; i < d.end; i++) {
    S.work.n++;
    const t = toks[i] ;
    if (t.bol) {
      col = t.col;
      while (aliases.length && aliases[aliases.length - 1] .col >= col) {
        S.work.n++;
        byName.get(aliases.pop() .name) .pop();
      }
    }
    if (t.k !== ID || toks[i - 1] .t === "." || toks[i + 1]?.t !== "." || toks[i + 2]?.k !== ID || toks[i + 3]?.t !== "(") continue;
    const open = i + 3;
    if (match[open]  < 0 || match[open]  >= d.end) continue;
    const method = toks[i + 2] .t;
    const alias = byName.get(t.t)?.at(-1);
    if (top.alembic.has(t.t)) {
      const table = alembicOp(S, top, out, null, method, open, t.line);
      const as = match[open]  + 1;
      if (method === "batch_alter_table" && toks[as]?.t === "as" && toks[as + 1]?.k === ID) {
        const a        = { name: toks[as + 1] .t, table, col };
        aliases.push(a);
        const same = byName.get(a.name);
        if (same) same.push(a);
        else byName.set(a.name, [a]);
      }
    } else if (alias) alembicOp(S, top, out, alias, method, open, t.line);
    else continue;
    i = match[open] ;
  }
}

/** A `Column("name", …)` call's name, and the tables its `ForeignKey("t.c")` arguments name. */
function columnOf(S     , v     , consts                     )                                                {
  if (v.k !== "call" || v.callee[v.callee.length - 1] !== "Column") return null;
  const args = items(S, v.open);
  const fks           = [];
  for (const x of args) {
    if (x.kw !== null) continue;
    const c = val(S, x.from, x.to);
    if (c.k !== "call" || c.callee[c.callee.length - 1] !== "ForeignKey") continue;
    const target = refTable(S, arg(S, items(S, c.open), 0, "column"));
    if (target) fks.push(target);
  }
  return { name: nameOf(S, arg(S, args, 0, "name"), consts), fks };
}

/** The table of a `"t.c"` or `"schema.t.c"` reference. */
function refTable(S     , x                 )                {
  const v = argVal(S, x);
  if (v.k !== "str" || v.s === null) return null;
  const parts = v.s.split(".");
  return parts.length >= 2 && parts.every((p) => NAME.test(p)) ? parts.slice(0, -1).join(".") : null;
}

/** An index's columns: names, and `?` for anything else; null when it isn't a list or is empty. */
function indexColumns(S     , x                 )                  {
  const l = listOf(S, x);
  if (!l || !l.length) return null;
  return l.map((i) => {
    const v = val(S, i.from, i.to);
    return v.k === "str" && named(v.s) !== null ? v.s  : "?";
  });
}

/**
 * One call on `op` (`batch` null) or on a batch alias. Returns the table `batch_alter_table` names (null
 * when it can't be read).
 */
function alembicOp(S     , top     , out     , batch              , method        , open        , line        )                {
  const args = items(S, open);
  const consts = top.consts;
  const name = (pos        , kw        ) => nameOf(S, arg(S, args, pos, kw), consts);
  const fail = () => (partly(out, S, "alembic", line, method), null);
  const add = (o      ) => emit(out, S, "alembic", line, o);
  /** The operation's table: the batch's, or argument `pos` with `schema=` (a missing or None schema is none). */
  const tableAt = (pos        )                => (batch ? batch.table : tableKw(pos, "table_name", "schema"));
  const schemaOf = (x                 )                => (!x || isTrue(S, x, "None") ? "" : nameOf(S, x, consts));
  const tableKw = (pos        , kw        , schemaKw        )                => {
    const t = name(pos, kw);
    const s = schemaOf(arg(S, args, -1, schemaKw));
    return t === null || s === null ? null : s ? `${s}.${t}` : t;
  };
  if (batch && !BATCH.has(method)) return null;
  const shift = batch ? 1 : 0;
  switch (method) {
    case "batch_alter_table":
      return tableAt(0);
    case "execute":
      return fail();
    case "create_table": {
      const table = tableAt(0);
      if (table === null) return fail();
      add({ op: "create_table", table });
      const byKw = arg(S, args, -1, "table_name") !== undefined;
      let n = 0;
      for (const x of args) {
        if (x.kw !== null || (!byKw && n++ === 0)) continue;
        const v = val(S, x.from, x.to);
        const c = columnOf(S, v, consts);
        if (c) {
          if (c.name === null) fail();
          else {
            add({ op: "column", table, column: c.name });
            for (const target of c.fks) add({ op: "fk", table, columns: [c.name], target });
          }
        } else if (v.k === "call" && v.callee[v.callee.length - 1] === "ForeignKeyConstraint") {
          const fa = items(S, v.open);
          const cols = names(S, arg(S, fa, 0, "columns"), consts);
          const refs = listOf(S, arg(S, fa, 1, "refcolumns"));
          const target = refs?.length ? refTable(S, refs[0]) : null;
          if (cols && target) add({ op: "fk", table, columns: cols, target });
        }
      }
      return null;
    }
    case "add_column": {
      const table = tableAt(0);
      const c = columnOf(S, argVal(S, arg(S, args, 1 - shift, "column")), consts);
      if (table === null || !c || c.name === null) return fail();
      add({ op: "add_column", table, column: c.name });
      for (const target of c.fks) add({ op: "fk", table, columns: [c.name], target });
      return null;
    }
    case "drop_column":
    case "alter_column": {
      const table = tableAt(0);
      const column = name(1 - shift, "column_name");
      if (table === null || column === null) return fail();
      const rename = arg(S, args, -1, "new_column_name");
      if (method === "drop_column" || !rename) {
        add({ op: method                                  , table, column });
        return null;
      }
      const to = nameOf(S, rename, consts);
      if (to === null) return fail();
      add({ op: "rename_column", table, column, to });
      return null;
    }
    case "rename_table": {
      const table = tableKw(0, "old_table_name", "schema");
      const to = name(1, "new_table_name");
      if (table === null || to === null) return fail();
      add({ op: "rename_table", table, to });
      return null;
    }
    case "create_index": {
      const table = tableAt(1);
      const columns = indexColumns(S, arg(S, args, 2 - shift, "columns"));
      if (table === null || !columns) return fail();
      add({ op: "create_index", table, columns });
      return null;
    }
    case "create_foreign_key": {
      const table = batch ? batch.table : tableKw(1, "source_table", "source_schema");
      const ref = name(2 - shift, "referent_table");
      const rs = schemaOf(arg(S, args, -1, "referent_schema"));
      const cols = names(S, arg(S, args, 3 - shift, "local_cols"), consts);
      if (table === null || ref === null || rs === null || !cols) return fail();
      add({ op: "fk", table, columns: cols, target: rs ? `${rs}.${ref}` : ref });
      return null;
    }
    case "drop_table": {
      const table = tableAt(0);
      if (table === null) return fail();
      add({ op: "drop_table", table });
      return null;
    }
    default:
      return null;
  }
}
