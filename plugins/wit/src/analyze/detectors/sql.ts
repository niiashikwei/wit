/**
 * The `sql` detector (CODE-13, plan §5 Detectors): the DDL operations in a `.sql` file, in source order,
 * read from `lexSql`'s tokens. Pure, linear in its input and never throwing; it stores only names and
 * types, never defaults, literals or comments: in a type's arguments a string (a MySQL `"..."` one included)
 * reads `?`, and in an index expression a string, a `"..."` token or a number reads `?`.
 *
 * It reads, in postgres, mysql, sqlite and sqlserver:
 * - `CREATE [UNLOGGED] TABLE`: the table, each column with its type (null when none is written), each
 *   foreign key (inline `REFERENCES` or `FOREIGN KEY (...) REFERENCES`) and each MySQL or T-SQL inline
 *   index (`INDEX`, `KEY`, `UNIQUE KEY`, `UNIQUE INDEX`, `FULLTEXT`, `SPATIAL`);
 * - `CREATE [UNIQUE] INDEX ... ON t (...)`: an index over its columns (a prefix length dropped, an
 *   expression written compactly, sort order and collation dropped);
 * - `ALTER TABLE`: `ADD [COLUMN]` (and T-SQL's `ADD a int, b int`), `ADD CONSTRAINT ... FOREIGN KEY`,
 *   MySQL `ADD INDEX`, `DROP [COLUMN]` (and T-SQL's `DROP COLUMN a, b`), `DROP INDEX|KEY`,
 *   `RENAME [COLUMN] a TO b`, `RENAME TO t`, MySQL `CHANGE old new type`;
 * - `DROP TABLE a, b`, `DROP INDEX i`, MySQL `RENAME TABLE a TO b`, T-SQL `sp_rename` of a table or column.
 *
 * Not read: views, temporary tables (`TEMP`, `#t`), virtual tables, table types and variables, DML,
 * constraints other than foreign keys, and anything inside a function, procedure, trigger or event body.
 * Names are unquoted and lowercased, qualified as written (`public.users`), and at most 128 characters.
 */
import { cap, sqlCursor } from "./sql-cursor.ts";
import type { Work } from "./sql-lexer.ts";

export { MAX_NAME } from "./sql-cursor.ts";

export type SqlOp =
  | { op: "table"; table: string }
  | { op: "column"; table: string; column: string; type: string | null }
  | { op: "index"; table: string; columns: string[]; name: string | null; unique: boolean }
  | { op: "fk"; table: string; columns: string[]; references: string; refColumns: string[] }
  | { op: "rename table"; table: string; to: string }
  | { op: "rename column"; table: string; column: string; to: string }
  | { op: "drop table"; table: string }
  | { op: "drop column"; table: string; column: string }
  | { op: "drop index"; name: string };

/** The accuracy match key of an operation: it names the entity, never the file. */
export function sqlKey(o: SqlOp): string {
  switch (o.op) {
    case "table":
    case "drop table":
      return `${o.op} ${o.table}`;
    case "column":
      return `column ${o.table}.${o.column}`;
    case "index":
      return `index ${o.table}(${o.columns.join(",")})`;
    case "fk":
      return `fk ${o.table}.${o.columns.join(",")} -> ${o.references}`;
    case "rename table":
      return `rename table ${o.table} -> ${o.to}`;
    case "rename column":
      return `rename column ${o.table}.${o.column} -> ${o.to}`;
    case "drop column":
      return `drop column ${o.table}.${o.column}`;
    case "drop index":
      return `drop index ${o.name}`;
  }
}

/** Words a CREATE may carry before the kind of object it creates. */
const CREATE_MODIFIERS = new Set(["or", "replace", "alter", "definer", "algorithm", "sql", "security", "invoker", "temp", "temporary", "global", "local", "unlogged", "virtual", "unique", "clustered", "nonclustered", "fulltext", "spatial", "materialized", "recursive", "constraint", "trusted", "procedural", "external", "force", "noforce", "if", "not", "exists"]);
/** Objects whose body is code, skipped to the body's end. */
const ROUTINES = new Set(["function", "procedure", "proc", "trigger", "event", "package"]);
/** Words that end a column's type. */
const TYPE_STOP = new Set(["not", "null", "default", "primary", "unique", "references", "check", "constraint", "collate", "generated", "auto_increment", "autoincrement", "identity", "as", "comment", "on", "after", "first", "charset", "foreign", "key", "rowguidcol", "sparse", "filestream", "masked", "invisible", "visible", "storage", "column_format", "srid", "compression", "encrypted", "hidden"]);
/** Words that start an ALTER TABLE action. */
const ACTIONS = new Set(["add", "drop", "rename", "change", "alter", "modify"]);
/** After a comma in ALTER TABLE, words that are table options rather than another column. */
const OPTIONS = new Set(["algorithm", "lock", "force", "with", "without", "validation", "engine"]);
/** What `DROP` names in ALTER TABLE when it isn't a column. */
const DROP_OTHER = new Set(["constraint", "foreign", "primary", "check", "default", "partition", "period", "unique", "system", "expression", "identity", "not"]);
/** Objects whose DROP or ALTER starts a new statement. */
const STATEMENT_OBJECTS = new Set(["table", "index", "view", "procedure", "proc", "function", "trigger", "schema", "sequence", "type", "database", "user", "statistics", "event"]);
/** Words that start a new statement where T-SQL needs no semicolon. */
const STATEMENT_START = new Set(["create", "insert", "exec", "execute", "begin", "end", "print", "declare", "grant", "revoke", "select", "merge", "truncate", "use", "commit", "rollback"]);
const INDEX_WORDS = new Set(["index", "key"]);
const SORT_WORDS = new Set(["asc", "desc", "nulls", "collate"]);

/** Split a `sp_rename` argument (`[dbo].[T].[c]`, `dbo.T.c`) into its lowercased parts. */
function nameParts(s: string, steps: Work): string[] {
  const parts: string[] = [];
  let cur = "";
  let quote = "";
  for (const ch of s) {
    steps.n++;
    if (quote) {
      if (ch === quote) quote = "";
      else cur += ch;
    } else if (ch === "[") quote = "]";
    else if (ch === '"') quote = '"';
    else if (ch === ".") (parts.push(cur), (cur = ""));
    else cur += ch;
  }
  parts.push(cur);
  return parts.map((p) => cap(p.trim().toLowerCase()));
}

/** Read the DDL operations in `text`, in source order; `opts.work.n` gains the lexer's and reader's steps. */
export function readSql(text: string, opts: { work?: Work } = {}): SqlOp[] {
  if (typeof text !== "string") return [];
  const steps: Work = { n: 0 };
  const { toks, N, low, kw, punct, isEnd, isName, ifExists, ifNotExists, qname, render, group, names } = sqlCursor(text, steps);
  const ops: SqlOp[] = [];
  const goMode = toks.some((t) => t.kind === "end" && t.value.toLowerCase() === "go");

  /** An index's columns: a name (its sort order, collation or prefix length dropped) or an expression. */
  const indexColumns = (p: number, limit: number): string[] =>
    group(p, limit)[0]
      .filter(([a, b]) => a < b)
      .map(([a, b]) => {
        if (isName(a) && (a + 1 === b || !punct(a + 1, "(") || (toks[a + 2]?.kind === "number" && punct(a + 3, ")")))) return low[a]!;
        let e = a;
        while (e < b && !SORT_WORDS.has(kw(e))) (steps.n++, e++);
        return render(a, e, true);
      });

  /** A foreign key whose column list opens at or after `s` (after `FOREIGN KEY`), within [s, b). */
  const foreignKey = (s: number, b: number, table: string) => {
    if (isName(s) && !punct(s, "(")) s++;
    if (!punct(s, "(")) return;
    const [columns, j] = names(s, b);
    const ref = kw(j) === "references" ? qname(j + 1) : null;
    if (!ref) return;
    const refColumns = punct(ref[1], "(") ? names(ref[1], b)[0] : [];
    ops.push({ op: "fk", table, columns, references: ref[0], refColumns });
  };

  /** A MySQL or T-SQL inline index at `j` (after `INDEX`, `KEY`, `UNIQUE KEY`, ...): whether there was one. */
  const inlineIndex = (j: number, b: number, table: string, unique: boolean): boolean => {
    j = ifNotExists(j);
    let name: string | null = null;
    if (isName(j) && !["using", "clustered", "nonclustered"].includes(kw(j))) (name = low[j]!), j++;
    while (j < b && ["using", "clustered", "nonclustered"].includes(kw(j))) j += kw(j) === "using" ? 2 : 1;
    if (j >= b || !punct(j, "(")) return false;
    ops.push({ op: "index", table, columns: indexColumns(j, b), name, unique });
    return true;
  };

  /** A column definition [a, b): its name, its type and an inline foreign key. */
  const column = (a: number, b: number, table: string) => {
    if (!isName(a)) return;
    let depth = 0;
    let j = a + 1;
    for (; j < b; j++) {
      steps.n++;
      if (depth === 0 && (TYPE_STOP.has(kw(j)) || (kw(j) === "character" && kw(j + 1) === "set"))) break;
      if (punct(j, "(")) depth++;
      else if (punct(j, ")")) depth--;
    }
    ops.push({ op: "column", table, column: low[a]!, type: render(a + 1, j, false) || null });
    for (; j < b; j++) {
      steps.n++;
      const ref = kw(j) === "references" ? qname(j + 1) : null;
      if (ref) {
        ops.push({ op: "fk", table, columns: [low[a]!], references: ref[0], refColumns: punct(ref[1], "(") ? names(ref[1], b)[0] : [] });
        return;
      }
    }
  };

  /** One element [a, b) of a table body, or of an ALTER TABLE ADD: a constraint, an inline index or a column. */
  const element = (a: number, b: number, table: string) => {
    if (a >= b) return;
    let s = a;
    if (kw(s) === "constraint") s += isName(s + 1) && !["foreign", "primary", "unique", "check", "default"].includes(kw(s + 1)) ? 2 : 1;
    const w = kw(s);
    if (w === "foreign" && kw(s + 1) === "key") return foreignKey(s + 2, b, table);
    if (s > a || w === "primary" || w === "check" || w === "like" || (w === "period" && kw(s + 1) === "for") || (w === "exclude" && (kw(s + 1) === "using" || punct(s + 1, "(")))) return;
    if (w === "unique" || w === "fulltext" || w === "spatial") {
      if (w !== "unique" || INDEX_WORDS.has(kw(s + 1))) inlineIndex(INDEX_WORDS.has(kw(s + 1)) ? s + 2 : s + 1, b, table, w === "unique");
      return;
    }
    if (INDEX_WORDS.has(w) && inlineIndex(s + 1, b, table, false)) return;
    column(a, b, table);
  };

  /** The elements of the body opening at `p`: the index after it. */
  const body = (p: number, table: string): number => {
    const [parts, after] = group(p, N);
    for (const [a, b] of parts) element(a, b, table);
    return after;
  };

  /**
   * Whether `j` starts a new statement in an ALTER TABLE (T-SQL needs no semicolon). At an action's start
   * (`mid` false) `DROP INDEX` and `ALTER INDEX` are MySQL actions, so only `ALTER TABLE` or `DROP TABLE` start one.
   */
  const boundary = (j: number, mid: boolean): boolean => {
    if (isEnd(j)) return true;
    const w = kw(j);
    if (STATEMENT_START.has(w)) return true;
    if ((w === "alter" || w === "drop") && (mid ? STATEMENT_OBJECTS.has(kw(j + 1)) : kw(j + 1) === "table")) return true;
    if (w === "rename" && kw(j + 1) === "table") return true;
    if ((w === "update" || w === "delete") && kw(j - 1) !== "on") return true;
    if (w === "if") return !((kw(j + 1) === "exists" && !punct(j + 2, "(")) || (kw(j + 1) === "not" && kw(j + 2) === "exists" && !punct(j + 3, "(")));
    return false;
  };

  /** The next depth-0 comma or statement start from `j`. */
  const actionEnd = (j: number): number => {
    let depth = 0;
    for (; j < N; j++) {
      steps.n++;
      if (punct(j, "(")) depth++;
      else if (punct(j, ")")) depth--;
      else if (depth <= 0 && (punct(j, ",") || boundary(j, true))) return j;
    }
    return j;
  };

  /** ALTER TABLE from `k` (after `TABLE`): the index where the statement stopped. */
  const alterTable = (k: number): number => {
    k = ifExists(k);
    if (kw(k) === "only") k++;
    const q = qname(k);
    if (!q) return k;
    const table = q[0];
    let j = q[1];
    let list: "add" | "drop" | null = null;
    while (!boundary(j, false)) {
      steps.n++;
      if (kw(j) === "with" && (kw(j + 1) === "check" || kw(j + 1) === "nocheck")) j += 2;
      const w = kw(j);
      let next = j + 1;
      if (w === "add") {
        let s = j + 1;
        const col = kw(s) === "column";
        s = ifNotExists(col ? s + 1 : s);
        const end = actionEnd(s);
        if (punct(s, "(")) next = body(s, table);
        else if (col) column(s, end, table);
        else element(s, end, table);
        list = punct(s, "(") ? null : "add";
      } else if (w === "drop") {
        let s = j + 1;
        list = null;
        if (INDEX_WORDS.has(kw(s))) {
          const q2 = qname(ifExists(s + 1));
          if (q2) ops.push({ op: "drop index", name: q2[0] });
        } else if (kw(s) === "column" || (isName(s) && !DROP_OTHER.has(kw(s)))) {
          s = ifExists(kw(s) === "column" ? s + 1 : s);
          if (isName(s)) ops.push({ op: "drop column", table, column: low[s]! });
          list = "drop";
        }
      } else if (w === "rename") {
        const s = kw(j + 1) === "column" ? j + 2 : j + 1;
        if (kw(s) === "to" || kw(s) === "as") {
          const to = qname(s + 1);
          if (to) ops.push({ op: "rename table", table, to: to[0] });
        } else if (isName(s) && kw(j + 1) !== "constraint" && kw(j + 1) !== "index" && kw(j + 1) !== "key" && kw(s + 1) === "to" && isName(s + 2))
          ops.push({ op: "rename column", table, column: low[s]!, to: low[s + 2]! });
        list = null;
      } else if (w === "change") {
        const s = kw(j + 1) === "column" ? j + 2 : j + 1;
        if (isName(s) && isName(s + 1) && low[s] !== low[s + 1]) ops.push({ op: "rename column", table, column: low[s]!, to: low[s + 1]! });
        list = null;
      } else if (!ACTIONS.has(w) && !OPTIONS.has(w) && list === "add") element(j, actionEnd(j), table);
      else if (!ACTIONS.has(w) && list === "drop" && isName(j)) ops.push({ op: "drop column", table, column: low[j]! });
      else list = null;
      j = actionEnd(Math.max(next, j + 1));
      if (!punct(j, ",")) return j;
      j++;
    }
    return j;
  };

  /** CREATE INDEX from `k` (after `INDEX`): the index where it stopped. */
  const createIndex = (k: number, unique: boolean): number => {
    if (kw(k) === "concurrently") k++;
    k = ifNotExists(k);
    let name: string | null = null;
    if (kw(k) !== "on") {
      const q = qname(k);
      if (!q) return k;
      [name, k] = q;
    }
    while (kw(k) === "using") k += 2;
    if (kw(k) !== "on") return k;
    k = kw(k + 1) === "only" ? k + 2 : k + 1;
    const t = qname(k);
    if (!t) return k;
    k = kw(t[1]) === "using" ? t[1] + 2 : t[1];
    if (!punct(k, "(")) return k;
    const columns = indexColumns(k, N);
    ops.push({ op: "index", table: t[0], columns, name, unique });
    return k + 1;
  };

  /** A function, procedure, trigger or event from `k`: the index after its body. */
  const skipRoutine = (k: number): number => {
    let depth = 0;
    for (let j = k; j < N; j++) {
      steps.n++;
      if (isEnd(j)) {
        if (toks[j]!.value !== ";" || (!goMode && depth <= 0)) return j + 1;
        continue;
      }
      const w = kw(j);
      if (w === "begin" || w === "case") depth++;
      else if (w === "end") {
        const after = kw(j + 1);
        if (after === "if" || after === "loop" || after === "while" || after === "repeat" || after === "for") j++;
        else {
          depth--;
          if (after === "case") j++;
        }
      }
    }
    return N;
  };

  /** CREATE from `k` (after `CREATE`): the index where it stopped. */
  const create = (k: number): number => {
    let temp = false;
    let unique = false;
    for (let j = k; j < Math.min(N, k + 12) && !isEnd(j); j++) {
      steps.n++;
      const w = kw(j);
      if (toks[j]!.kind !== "word" || punct(j - 1, "=") || w.includes("@") || w === "current_user") continue;
      if (w === "temp" || w === "temporary" || w === "virtual") temp = true;
      else if (w === "unique") unique = true;
      if (CREATE_MODIFIERS.has(w)) continue;
      if (w === "table") return temp ? j + 1 : createTable(j + 1);
      if (w === "index") return createIndex(j + 1, unique);
      if (ROUTINES.has(w)) return skipRoutine(j + 1);
      return j + 1;
    }
    return k;
  };

  /** CREATE TABLE from `k` (after `TABLE`): the index where it stopped. */
  const createTable = (k: number): number => {
    const q = qname(ifNotExists(k));
    if (!q) return k;
    const [table, after] = q;
    if (table.startsWith("#")) return after;
    ops.push({ op: "table", table });
    return punct(after, "(") ? body(after, table) : after;
  };

  /** A comma-separated list of names from `k`, each given to `each`: the index after it. */
  const list = (k: number, each: (name: string, j: number) => number): number => {
    for (;;) {
      steps.n++;
      const q = qname(k);
      if (!q) return k;
      k = each(q[0], q[1]);
      if (!punct(k, ",")) return k;
      k++;
    }
  };

  /** `sp_rename 'old', 'new'[, 'COLUMN']` from `k` (after `sp_rename`): the index where it stopped. */
  const spRename = (k: number): number => {
    const args: string[] = [];
    let j = k;
    for (; j < N && args.length < 3; j++) {
      steps.n++;
      const t = toks[j]!;
      if (t.kind === "string") args.push(t.value);
      else if (!(punct(j, ",") || punct(j, "=") || (t.kind === "word" && (t.value.startsWith("@") || low[j] === "n")))) break;
    }
    const [from, to, kind = ""] = args;
    if (to === undefined) return j;
    const old = nameParts(from!, steps);
    const name = nameParts(to, steps).join(".");
    const type = kind.toLowerCase();
    if (!name || old.includes("")) return j;
    if (type === "") ops.push({ op: "rename table", table: cap(old.join(".")), to: cap(name) });
    else if (type === "column" && old.length >= 2) ops.push({ op: "rename column", table: cap(old.slice(0, -1).join(".")), column: old.at(-1)!, to: cap(name) });
    return j;
  };

  /**
   * Each statement read, keyed by its first word or its first two (`drop table`), to its reader from
   * the statement's first token: a new kind of statement is one more entry here.
   */
  const statements = new Map<string, (i: number) => number>([
    ["create", (i) => create(i + 1)],
    ["alter table", (i) => alterTable(i + 2)],
    [
      "drop table",
      (i) =>
        list(ifExists(i + 2), (table, j) => {
          if (!table.startsWith("#")) ops.push({ op: "drop table", table });
          return j;
        }),
    ],
    ["drop index", (i) => list(ifExists(kw(i + 2) === "concurrently" ? i + 3 : i + 2), (name, j) => (ops.push({ op: "drop index", name }), j))],
    [
      "rename table",
      (i) =>
        list(i + 2, (table, j) => {
          const to = kw(j) === "to" ? qname(j + 1) : null;
          if (!to) return j;
          ops.push({ op: "rename table", table, to: to[0] });
          return to[1];
        }),
    ],
    ["sp_rename", (i) => spRename(i + 1)],
  ]);

  let i = 0;
  while (i < N) {
    steps.n++;
    const w = kw(i);
    const read = statements.get(`${w} ${kw(i + 1)}`) ?? statements.get(w);
    i = Math.max(read ? read(i) : i + 1, i + 1);
  }
  if (opts.work) opts.work.n += steps.n;
  return ops;
}
