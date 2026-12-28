/**
 * The `migrations-dotnet` detector (CODE-26, plan §5 Detectors): the schema operations EF Core migrations
 * make, read from a project's C# files without running anything, as the `sql` family's `SqlOp`s keyed by
 * its `sqlKey`. Pure, linear in its input and never throwing; it reads the code scanner's tokens through
 * `models-dotnet-read.ts` (so comments and strings are never code) and keeps only names and SQL types.
 *
 * - **Migrations.** A top-level class with a `[Migration]` attribute on one of its partial parts (the
 *   scaffolded Designer's counts), whose `override void Up` takes one `MigrationBuilder`. Its operations
 *   are the calls on that parameter anywhere in the body, in source order, each with its file and the
 *   attribute's id (null when that isn't a literal of at most `MAX_NAME` characters). Down, BuildTargetModel and BuildModel are never read.
 * - **Operations.** CreateTable (its table, each column as its anonymous member or `Column(name:)`, each
 *   `ForeignKey` of its constraints), AddColumn, DropColumn, RenameColumn, RenameTable, DropTable,
 *   CreateIndex and AddForeignKey, their arguments by name or by position as EF Core's signatures place
 *   them. A literal schema qualifies a table as `<schema>.<name>`.
 * - **Names** are string literals (regular or verbatim), `nameof(…)`'s last name, or a `const string`
 *   declared in the same file, non-empty and at most `MAX_NAME` characters; a SQL type is kept to the same
 *   length, else null.
 * - **Partly read.** `Sql(…)`, a call EF Core doesn't define, the `Operations` list, a call that takes the
 *   builder as an argument (by the called method's name), and an operation with a name it needs that can't
 *   be read are reported once each and give no key (a CreateTable whose
 *   columns or foreign keys can't all be read keeps what it could read). EF Core's other operations
 *   (`NO_KEYS`) give nothing and are not reported.
 */
import { languageOf } from "../code/languages.js";
import { ID, STR,           } from "../code/tokenize.js";
import { args, closeAngle,                                      readFile, value } from "./models-dotnet-read.js";
import { MAX_NAME,             sqlKey } from "./sql.js";

                                                    
/** An operation with the file it was read from and its migration's id. */
                                                                      
/** A call whose effect on the schema wasn't read, by its method name. */
                                                                                
                                                         

/** EF Core's MigrationBuilder calls that add, rename or drop no table, column, index or foreign key. */
const NO_KEYS = new Set(
  "AddCheckConstraint AddPrimaryKey AddUniqueConstraint AlterColumn AlterDatabase AlterSequence AlterTable CreateSequence DeleteData DropCheckConstraint DropForeignKey DropIndex DropPrimaryKey DropSchema DropSequence DropUniqueConstraint EnsureSchema InsertData RenameIndex RenameSequence RestartSequence UpdateData IsSqlServer IsSqlite IsNpgsql IsMySql IsOracle IsCosmos IsInMemory IsRelational".split(" "),
);
/** Each read call's parameters in EF Core's order (a Map, so a call named like an object's property is unknown), `column` and `principalColumn` standing for their list forms too. */
const PARAMS = new Map                  ([
  ["CreateTable", ["name", "columns", "schema", "constraints", "comment"]],
  ["AddColumn", ["name", "table", "type", "unicode", "maxLength", "rowVersion", "schema"]],
  ["DropColumn", ["name", "table", "schema"]],
  ["RenameColumn", ["name", "table", "newName", "schema"]],
  ["RenameTable", ["name", "schema", "newName", "newSchema"]],
  ["DropTable", ["name", "schema"]],
  ["CreateIndex", ["name", "table", "column", "schema", "unique", "filter", "descending"]],
  ["AddForeignKey", ["name", "table", "column", "principalTable", "schema", "principalSchema", "principalColumn", "onUpdate", "onDelete"]],
  ["ForeignKey", ["name", "column", "principalTable", "principalColumn", "principalSchema", "onUpdate", "onDelete"]],
  ["Column", ["type", "unicode", "maxLength", "rowVersion", "name"]],
]);
const ALIAS = new Map([["columns", "column"], ["principalColumns", "principalColumn"]]);
/** What may stand before the builder when it is passed as an argument, and the keywords that look like calls. */
const ARG_BEFORE = new Set(["(", ",", ":", "ref", "in", "out"]);
const NOT_CALLS = new Set("nameof typeof sizeof default checked unchecked if while switch lock using fixed foreach for catch when return".split(" "));
/** How far back a generic call's type arguments are read to find its name. */
const MAX_TYPE_ARGS = 32;
const MODIFIERS = new Set("public protected private internal override sealed new virtual unsafe extern async".split(" "));

                                        
/** One Up method: its file's reader and tokens, the builder's name, where it was read from and its migration. */
                                                                                                                    
/** What reading an Up needs beside it: the answer, and each file's constants. */
                                                               

/** A name, SQL type or migration id as kept: non-empty and at most MAX_NAME characters, else null. */
const capped = (v                           )                => (v && v.length <= MAX_NAME ? v : null);

/** Read the operations of a project's EF Core migrations; `opts.work.n` gains every step. */
export function readEfMigrations(files          , opts                  = {})         {
  const work = opts.work ?? { n: 0 };
  const classes = new Map                                                                         ();
  for (const f of Array.isArray(files) ? files : []) {
    if (!f || typeof f.path !== "string" || typeof f.text !== "string" || languageOf(f.path) !== "csharp") continue;
    const C         = { work, decls: [], byName: new Map(), byNs: new Map() };
    readFile(C, f.text, new Map());
    for (const d of C.decls) {
      if (d.kind !== "class") continue;
      const key = `${d.ns}\0${d.name}`;
      const c = classes.get(key) ?? classes.set(key, { id: undefined, ups: [] }).get(key) ;
      const attr = d.attrs.get("Migration");
      if (attr && c.id === undefined) c.id = capped(attr.pos[0]);
      for (const m of d.methods) {
        const builder = upBuilder(C, m);
        if (builder) c.ups.push({ C, F: m.file, from: m.from, to: m.to, builder, file: f.path });
      }
    }
  }
  const out      = { ops: [], partly: [], consts: new Map() };
  for (const c of classes.values()) if (c.id !== undefined) for (const u of c.ups) readUp(out, { ...u, migration: c.id });
  return { ops: out.ops, partly: out.partly };
}

/** The accuracy match keys of a read: each operation's `sqlKey`. */
export function efMigrationKeys(r        )           {
  return r.ops.map(sqlKey);
}

/** The builder parameter's name when `m` is `override void Up(MigrationBuilder <name>)`, else null. */
function upBuilder(C        , m        )                {
  const { toks, match } = m.file;
  const close = m.from - 1;
  const open = match[close] ;
  if (m.name !== "Up" || open < 1 || close - open < 3) return null;
  for (let j = open + 1; j < close - 2; j++) {
    C.work.n++;
    if (toks[j] .k !== ID && toks[j] .t !== "." && toks[j] .t !== "::") return null;
  }
  const type = toks[close - 2] ;
  const name = toks[close - 1] ;
  if (type.t !== "MigrationBuilder" || type.k !== ID || name.k !== ID || toks[open - 2]?.t !== "void") return null;
  for (let j = open - 3; j >= 0 && toks[j] .k === ID && MODIFIERS.has(toks[j] .t); j--) {
    C.work.n++;
    if (toks[j] .t === "override") return name.t;
  }
  return null;
}

/** Each call on the builder in an Up body, and each call the builder is passed to, in source order. */
function readUp(out     , u    ) {
  const { C, F } = u;
  const { toks, match } = F;
  const heads           = []; // the open parentheses around `i`, innermost last
  for (let i = u.from; i < u.to; i++) {
    C.work.n++;
    const t = toks[i] ;
    if (t.t === "(") heads.push(i);
    else if (t.t === ")") heads.pop();
    if (t.k !== ID || t.t !== u.builder || toks[i - 1] .t === ".") continue;
    if (toks[i + 1]?.t !== ".") {
      passed(out, u, i, heads[heads.length - 1]);
      continue;
    }
    if (toks[i + 2]?.k !== ID) continue;
    const call = toks[i + 2] .t;
    let open = i + 3;
    if (toks[open]?.t === "<") open = closeAngle(C, F, open, u.to);
    if (toks[open]?.t !== "(" || match[open]  < 0) {
      if (call === "Operations") partly(out, u, call);
      continue;
    }
    if (!NO_KEYS.has(call) && !operation(out, u, call, open)) partly(out, u, call);
    i = match[open] ;
  }
}

/** The builder at `i` passed as an argument to the call whose `(` is `open`: that call is partly read. */
function passed(out     , u    , i        , open                    ) {
  const { toks } = u.F;
  if (open === undefined || !ARG_BEFORE.has(toks[i - 1] .t) || (toks[i + 1]?.t !== ")" && toks[i + 1]?.t !== ",")) return;
  let j = open - 1;
  if (toks[j] .t === ">") {
    let depth = 0;
    for (const stop = Math.max(u.from, j - MAX_TYPE_ARGS); j >= stop; j--) {
      u.C.work.n++;
      if (toks[j] .t === ">") depth++;
      else if (toks[j] .t === "<" && --depth === 0) break;
    }
    if (depth !== 0) return;
    j--;
  }
  if (toks[j] .k === ID && !NOT_CALLS.has(toks[j] .t)) partly(out, u, toks[j] .t);
}

function partly(out     , u    , call        ) {
  out.partly.push({ call, file: u.file, migration: u.migration });
}

/** A call's arguments by parameter name (positional ones by `params`' order). */
function bind(u    , open        , params          )                   {
  const by = new Map             ();
  let at = 0;
  for (const a of args(u.C, u.F, open)) {
    const name = a.name === null ? params[at++] : params.includes(a.name) ? a.name : (ALIAS.get(a.name) ?? a.name);
    if (name !== undefined) by.set(name, a);
  }
  return by;
}

/** A name: a literal, `nameof(…)` or a same-file `const string`, non-empty and at most MAX_NAME long; null if not. */
function nameOf(out     , u    , a     )                {
  const t = u.F.toks[a.from] ;
  let v = value(u.C, u.F, a.from, a.to);
  if (v === null && a.to === a.from + 1 && t.k === ID) v = constsOf(out, u).get(t.t) ?? null;
  return capped(v);
}

/** An optional name: undefined when absent or written `null`, null when it can't be read. */
function optional(out     , u    , a                 )                            {
  if (!a || (a.to === a.from + 1 && u.F.toks[a.from] .t === "null")) return undefined;
  return nameOf(out, u, a);
}

/** A list of names: one name, or `new[] { … }`, `new string[] { … }` or `[ … ]` of names; null if not. */
function namesOf(out     , u    , a     )                  {
  const { toks, match } = u.F;
  const one = nameOf(out, u, a);
  if (one !== null) return [one];
  let open = a.from;
  if (toks[open] .t === "new") for (open++; open < a.to && open < a.from + 6 && toks[open] .t !== "{"; open++) u.C.work.n++;
  if ((toks[open] .t !== "{" && toks[open] .t !== "[") || match[open] !== a.to - 1) return null;
  const names           = [];
  for (const e of args(u.C, u.F, open)) {
    const n = e.name === null ? nameOf(out, u, e) : null;
    if (n === null) return null;
    names.push(n);
  }
  return names.length ? names : null;
}

/** The `const string` values a file declares, by name (the first of each), read once a file. */
function constsOf(out     , u    )                      {
  const known = out.consts.get(u.F);
  if (known) return known;
  const { toks } = u.F;
  const consts = new Map                ();
  for (let i = 0; i < toks.length; i++) {
    u.C.work.n++;
    if (toks[i] .t !== "const" || toks[i] .verb || toks[i + 1]?.t !== "string") continue;
    for (i += 2; toks[i]?.k === ID && toks[i + 1]?.t === "=" && toks[i + 2]?.k === STR; i += 4) {
      u.C.work.n++;
      const v = value(u.C, u.F, i + 2, i + 3);
      if (v !== null && !consts.has(toks[i] .t)) consts.set(toks[i] .t, v);
      if (toks[i + 3]?.t !== ",") break;
    }
  }
  out.consts.set(u.F, consts);
  return consts;
}

const q = (schema                    , name        ) => (schema ? `${schema}.${name}` : name);

/** Read one call; false when it is partly read (or isn't an operation EF Core defines). */
function operation(out     , u    , call        , open        )          {
  const params = PARAMS.get(call);
  if (!params || call === "ForeignKey" || call === "Column") return false;
  const by = bind(u, open, params);
  const name = (p        ) => {
    const a = by.get(p);
    return a ? nameOf(out, u, a) : null;
  };
  const schema = optional(out, u, by.get("schema"));
  if (schema === null) return false;
  const emit = (op       ) => out.ops.push({ ...op, file: u.file, migration: u.migration });
  if (call === "CreateTable") return createTable(out, u, by, schema, emit);
  if (call === "RenameTable") {
    const from = name("name");
    const to = optional(out, u, by.get("newName"));
    const toSchema = optional(out, u, by.get("newSchema"));
    if (from === null || to === null || toSchema === null) return false;
    emit({ op: "rename table", table: q(schema, from), to: q(toSchema, to ?? from) });
    return true;
  }
  if (call === "DropTable") {
    const table = name("name");
    if (table === null) return false;
    emit({ op: "drop table", table: q(schema, table) });
    return true;
  }
  const table = name("table");
  if (table === null) return false;
  const t = q(schema, table);
  if (call === "CreateIndex" || call === "AddForeignKey") {
    const col = by.get("column");
    const columns = col ? namesOf(out, u, col) : null;
    if (columns === null) return false;
    if (call === "CreateIndex") {
      const unique = by.get("unique");
      emit({ op: "index", table: t, columns, name: name("name"), unique: !!unique && unique.to === unique.from + 1 && u.F.toks[unique.from] .t === "true" });
      return true;
    }
    return foreignKey(out, u, by, t, columns, emit);
  }
  const column = name("name");
  if (column === null) return false;
  if (call === "AddColumn") {
    const type = by.get("type");
    emit({ op: "column", table: t, column, type: type ? capped(value(u.C, u.F, type.from, type.to)) : null });
  } else if (call === "DropColumn") emit({ op: "drop column", table: t, column });
  else {
    const to = name("newName");
    if (to === null) return false;
    emit({ op: "rename column", table: t, column, to });
  }
  return true;
}

/** A foreign key's principal (table, schema and columns) from bound arguments; false when it can't be read. */
function foreignKey(out     , u    , by                  , table        , columns          , emit                     )          {
  const principal = by.get("principalTable");
  const references = principal ? nameOf(out, u, principal) : null;
  const schema = optional(out, u, by.get("principalSchema"));
  const pc = by.get("principalColumn");
  const refColumns = pc ? namesOf(out, u, pc) : [];
  if (references === null || schema === null || refColumns === null) return false;
  emit({ op: "fk", table, columns, references: q(schema, references), refColumns });
  return true;
}

/** The tokens after a lambda's parameters (`a => b => …`), or -1 when `a` isn't a lambda. */
function lambdaBody(u    , a     )         {
  const { toks } = u.F;
  let i = a.from;
  while (i + 1 < a.to && toks[i] .k === ID && toks[i + 1] .t === "=>") (u.C.work.n++, (i += 2));
  return i === a.from ? -1 : i;
}

/** CreateTable: its table, then each column, then each foreign key of its constraints. */
function createTable(out     , u    , by                  , schema                    , emit                     )          {
  const { toks, match } = u.F;
  const nameArg = by.get("name");
  const name = nameArg ? nameOf(out, u, nameArg) : null;
  if (name === null) return false;
  const table = q(schema, name);
  emit({ op: "table", table });
  let whole = true;
  // Columns: `t => new { Member = t.Column<T>(…)…, … }`, a column named by its member or Column(name:).
  const members = new Map                ();
  const cols = by.get("columns");
  const body = cols ? lambdaBody(u, cols) : -1;
  if (body < 0 || toks[body] .t !== "new" || toks[body + 1]?.t !== "{" || match[body + 1]  < 0) whole = false;
  else
    for (const e of args(u.C, u.F, body + 1)) {
      let open = e.from + 3;
      if (toks[open]?.t === "<") open = closeAngle(u.C, u.F, open, e.to);
      const isColumn = e.name !== null && toks[e.from + 1] .t === "." && toks[e.from + 2]?.t === "Column" && toks[open]?.t === "(" && match[open]  > 0 && match[open]  < e.to;
      const col = isColumn ? bind(u, open, PARAMS.get("Column") ) : null;
      const named = col?.get("name");
      const column = !col ? null : named ? nameOf(out, u, named) : e.name .length <= MAX_NAME ? e.name : null;
      if (column === null) {
        whole = false;
        continue;
      }
      members.set(e.name , column);
      const type = col .get("type");
      emit({ op: "column", table, column, type: type ? capped(value(u.C, u.F, type.from, type.to)) : null });
    }
  // Constraints: `t => { t.ForeignKey(…); … }` or `t => t.ForeignKey(…)`.
  const cons = by.get("constraints");
  if (!cons || (cons.to === cons.from + 1 && toks[cons.from] .t === "null")) return whole;
  const start = lambdaBody(u, cons);
  if (start < 0) return false;
  const p = toks[start - 2] .t;
  for (let i = start; i < cons.to; i++) {
    u.C.work.n++;
    if (toks[i] .t !== p || toks[i + 1]?.t !== "." || toks[i + 2]?.t !== "ForeignKey" || toks[i + 3]?.t !== "(") continue;
    const fk = bind(u, i + 3, PARAMS.get("ForeignKey") );
    const columns = fkColumns(u, fk.get("column"), members);
    if (!columns || !foreignKey(out, u, fk, table, columns, emit)) whole = false;
    i = match[i + 3] ;
  }
  return whole;
}

/** A ForeignKey's columns from `x => x.A` or `x => new { x.A, x.B }`, each member mapped to its column. */
function fkColumns(u    , a                 , members                     )                  {
  if (!a) return null;
  const { toks, match } = u.F;
  const at = lambdaBody(u, a);
  if (at < 0) return null;
  const x = toks[at - 2] .t;
  const member = (from        , to        ) => (to === from + 3 && toks[from] .t === x && toks[from + 1] .t === "." && toks[from + 2] .k === ID ? toks[from + 2] .t : null);
  const one = member(at, a.to);
  if (one !== null) return [members.get(one) ?? one];
  if (toks[at] .t !== "new" || toks[at + 1]?.t !== "{" || match[at + 1] !== a.to - 1) return null;
  const out           = [];
  for (const e of args(u.C, u.F, at + 1)) {
    const m = e.name === null ? member(e.from, e.to) : null;
    if (m === null) return null;
    out.push(members.get(m) ?? m);
  }
  return out.length ? out : null;
}
