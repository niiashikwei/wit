/**
 * The `liquibase` detector (CODE-27, plan §5 Detectors): the schema operations a project's Liquibase
 * changelogs run, in the order they run them. Pure, linear in its input and never throwing; it stores
 * only names, types and index expressions (their literals read `?`) and changelog paths, never a
 * property value, default, URL or secret.
 *
 * - **Changelogs.** An XML file whose root element is `databaseChangeLog` (read by `liquibase-xml.ts`),
 *   a YAML file whose root mapping has a `databaseChangeLog` key (read by the `openapi` leaf's YAML
 *   reader), or a `.sql` file whose first line is `--liquibase formatted sql`. A plain `.sql` file is
 *   read only when a changelog includes it, as one changeset. SQL is read by the `sql` leaf's reader.
 * - **Operations.** In a changeSet (`changes:` in YAML): `createTable` (with each column's type and inline
 *   foreign key), `addColumn`, `createIndex`, `addForeignKeyConstraint`, `renameColumn`, `renameTable`,
 *   `dropColumn`, `dropTable`, `sql` and `sqlFile` (each file once, at the first change naming it), as
 *   `SqlOp`s keyed by the `sql` family's `sqlKey`.
 *   Rollback blocks, preConditions, comments, prefixed extension changes and every other change give none.
 * - **Order.** The changelogs a `liquibase.properties` or Spring `application.properties` declares run
 *   first, then each one no other includes (in path order), then a cycle's shallowest file; each follows
 *   its `include` and `includeAll` in document order, every file run once. `order` lists, per master, the
 *   files it ran, keyed `include <master> <n> <file>`.
 * - **Filters.** A changeSet, include or includeAll marked `ignore`, or whose `context` fails the declared
 *   contexts or whose `labels` fail the declared label filter, doesn't run; with none declared every one runs.
 *
 * Not read: JSON changelogs, `dbms`, changelog parameters (`${x}` stays as written), formatted SQL
 * `--include`, a file or include path over `MAX_PATH` characters, and a declared label filter over
 * `MAX_FILTER` characters (as if none were declared: it is checked against every labelled changeSet).
 */
                                                
import { readXml,                 } from "./liquibase-xml.js";
import { readYaml,            } from "./openapi-yaml.js";
import { MAX_NAME, readSql,             sqlKey } from "./sql.js";

                                                           
/** An operation with the changelog (or `sqlFile`) it was read from. */
                                                   
                                                                                               

/** The longest file or include path read. */
export const MAX_PATH = 256;
/** The longest declared label filter read. */
export const MAX_FILTER = 256;
/** How deep a context or label expression nests before it reads as true. */
const MAX_EXPR_DEPTH = 64;

const HEADER = /^\s*--\s*liquibase\s+formatted\s+sql/i;
const CHANGESET = /^\s*--\s*changeset\s+\S+(.*)/i;
const SQL_ATTR = /(?<![A-Za-z])([A-Za-z]+):(?:"([^"]*)"|(\S*))/g;
const EXPR_TOKEN = /[()!,]|[^\s()!,]+/g;
const QUOTED = /'[^']*'?|"[^"]*"?/g;
const STRING = /'[^']*'?/g;
const NUMBER = /(?<![\w$])\d[\w.]*/g;

const cap = (s        ) => s.slice(0, MAX_NAME);
const nameOf = (s                    ) => cap((s ?? "").trim().toLowerCase());
const qualified = (schema                    , name                    ) => {
  const t = nameOf(name);
  const s = nameOf(schema);
  return t && s ? cap(`${s}.${t}`) : t;
};
const typeOf = (s                    ) => cap((s ?? "").trim().toLowerCase().replace(QUOTED, "?")) || null;
/** An index column: a name, or an expression with its strings, `"..."` tokens and numbers read `?`, as the `sql` leaf reads one. */
const indexColumn = (s                    ) => {
  const c = nameOf(s);
  return (c.includes("(") ? c.replace(QUOTED, "?").replace(NUMBER, "?") : c.replace(STRING, "?")).replace(/\s+/g, "");
};
const names = (s                    ) => (s ?? "").split(",").map(nameOf).filter(Boolean);
const yes = (s                    ) => (s ?? "").trim().toLowerCase() === "true";
const dirOf = (p        ) => p.slice(0, Math.max(0, p.lastIndexOf("/")));
const depthOf = (p        ) => p.split("/").length;

/** A node's children, with YAML's `changes:` and `columns:` lists opened. */
const kids = (e            ) => e.children.flatMap((c) => (c.name === "changes" || c.name === "columns" ? c.children : [c]));
const columnsOf = (e            ) => kids(e).filter((c) => c.name === "column");

/** A YAML value as the element tree the XML reader gives: scalars as attributes or text, mappings and lists as children. */
function fromYaml(name        , v       , work      )             {
  work.n++;
  const e             = { name, attrs: new Map(), children: [], text: "" };
  if (typeof v === "string") e.text = v;
  else if (Array.isArray(v)) {
    for (const item of v) if (item instanceof Map) for (const [k, x] of item) e.children.push(fromYaml(k, x, work));
  } else if (v instanceof Map)
    for (const [k, x] of v) {
      if (x === null || typeof x === "string") e.attrs.set(k, x ?? "");
      else e.children.push(fromYaml(k, x, work));
    }
  return e;
}

/** `p` with `.` and `..` segments resolved and empty ones dropped. */
function norm(p        , work      )         {
  work.n += p.length;
  const out           = [];
  for (const s of p.replaceAll("\\", "/").split("/")) {
    if (s === "..") out.pop();
    else if (s && s !== ".") out.push(s);
  }
  return out.join("/");
}

/** Whether a context or label expression holds, each name in it true when `has` says so; malformed or too deep reads as true. */
function holds(expr        , has                           , work      )          {
  work.n += expr.length;
  // The callers pass only text that isn't blank, so there is always a token.
  const t = expr.toLowerCase().match(EXPR_TOKEN) ;
  let i = 0;
  let deep = false;
  const any = (d        )          => {
    let v = all(d);
    while (t[i] === "or" || t[i] === ",") (i++, (v = all(d) || v));
    return v;
  };
  const all = (d        )          => {
    let v = one(d);
    while (t[i] === "and") (i++, (v = one(d) && v));
    return v;
  };
  const one = (d        )          => {
    if (d > MAX_EXPR_DEPTH) return (deep = true);
    const w = t[i];
    if (w === "!" || w === "not") return (i++, !one(d + 1));
    if (w === "(") {
      i++;
      const v = any(d + 1);
      if (t[i] === ")") i++;
      return v;
    }
    if (w === undefined || w === ")" || w === "," || w === "and" || w === "or") return true;
    i++;
    return has(w);
  };
  const v = any(0);
  return deep || v;
}

                                                                   
/** A folder of changelogs, for includeAll: its files, its folders, and what has been done with it. */
                                                                                                                                          
                                                                                                                                        
                                                                           
                                                                                                          

const filterOf = (e            )         => ({ context: e.attrs.get("context") || e.attrs.get("contextFilter") || "", labels: e.attrs.get("labels") ?? "", ignore: yes(e.attrs.get("ignore")) });

/** A formatted SQL file's changesets, or a plain one as a single changeset. */
function sqlEntries(text        , formatted         , work      )          {
  if (!formatted) return [{ kind: "set", node: null, sql: text, context: "", labels: "", ignore: false }];
  const sets                       = [];
  for (const line of text.split(/\r?\n/)) {
    work.n += line.length + 1;
    const m = CHANGESET.exec(line);
    if (!m) {
      sets[sets.length - 1]?.[1].push(line);
      continue;
    }
    const f         = { context: "", labels: "", ignore: false };
    for (const [, k, quoted, plain] of m[1] .matchAll(SQL_ATTR)) {
      const key = k .toLowerCase();
      const v = quoted ?? plain ;
      if (key === "context" || key === "contextfilter") f.context ||= v;
      else if (key === "labels") f.labels = v;
      else if (key === "ignore") f.ignore = yes(v);
    }
    sets.push([f, []]);
  }
  return sets.map(([f, lines]) => ({ kind: "set", node: null, sql: lines.join("\n"), ...f }));
}

/** A project's files by path, its changelogs (and SQL files) parsed, and its properties files, in path order. */
                                                                                                          

/** Every file that is one, by its path (the first of a path wins), with the changelogs parsed. */
function readProject(files                 , work      )          {
  const text = new Map                ();
  for (const f of files) {
    work.n++;
    if (!f || typeof f.path !== "string" || typeof f.text !== "string" || f.path.length > MAX_PATH) continue;
    const p = norm(f.path, work);
    if (p && !text.has(p)) text.set(p, f.text);
  }
  const parsed = new Map                ();
  const properties                     = [];
  for (const p of [...text.keys()].sort()) {
    const t = text.get(p) ;
    const ext = p.slice(p.lastIndexOf(".") + 1).toLowerCase();
    const base = p.slice(p.lastIndexOf("/") + 1);
    if (ext === "xml") {
      const root = readXml(t, work).children[0];
      if (root?.name === "databaseChangeLog") parsed.set(p, { node: root, sql: "", formatted: false });
    } else if (ext === "yaml" || ext === "yml") {
      const v = readYaml(t, work);
      if (v instanceof Map && v.has("databaseChangeLog")) parsed.set(p, { node: fromYaml("databaseChangeLog", v.get("databaseChangeLog") , work), sql: "", formatted: false });
    } else if (ext === "sql") parsed.set(p, { node: null, sql: t, formatted: HEADER.test(t) });
    else if (base === "liquibase.properties" || base === "application.properties") properties.push([p, t]);
  }
  return { text, parsed, properties };
}

/** What the properties files declare: the contexts and label filter (the first file by path declaring each wins), and each file's changelog. */
                                                                                                         

function readConfig(properties                    , work      )         {
  const config         = { contexts: null, labelFilter: null, declared: [] };
  for (const [p, t] of properties) {
    const spring = p.endsWith("application.properties");
    let changelog = "";
    for (const line of t.split("\n")) {
      work.n += line.length + 1;
      const s = line.trim();
      const eq = s.search(/[=:]/);
      if (eq < 0 || s[0] === "#" || s[0] === "!") continue;
      let key = s.slice(0, eq).trim().toLowerCase();
      const value = s.slice(eq + 1).trim();
      if (spring) {
        if (!key.startsWith("spring.liquibase.")) continue;
        key = key.slice(17);
      } else key = key.replace(/^liquibase\.(command\.)?/, "");
      key = key.replace(/[-_]/g, "");
      if (!value) continue;
      if ((key === "contexts" || key === "contextfilter") && !config.contexts) config.contexts = new Set(names(value));
      else if ((key === "labels" || key === "labelfilter") && config.labelFilter === null) config.labelFilter = value.length > MAX_FILTER ? "" : value;
      else if ((key === "changelogfile" || key === "changelog") && !changelog) changelog = value;
    }
    if (changelog) config.declared.push([p, changelog]);
  }
  return config;
}

/** Whether a changeSet, include or includeAll with filter `f` runs under what `config` declares. */
function runs(f        , { contexts, labelFilter }        , work      )          {
  if (f.ignore) return false;
  if (contexts && f.context.trim() && !holds(f.context, (c) => contexts.has(c), work)) return false;
  const own = new Set(names(f.labels));
  return !labelFilter || own.size === 0 || holds(labelFilter, (l) => own.has(l), work);
}

/** Where an include's path may be: next to its changelog, else from the nearest resources folder, the root or its own folder. */
function candidates(from        , raw                    , relative         , work      )           {
  const path = (raw ?? "").trim().replace(/^classpath\*?:/i, "");
  if (!path || path.length > MAX_PATH) return [];
  const dir = dirOf(from);
  const s = `/${dir}/`;
  const res = s.lastIndexOf("/resources/");
  const bases = relative ? [dir] : [...(res < 0 ? [] : [s.slice(1, res + 10)]), "", dir];
  return bases.map((b) => norm(`${b}/${path}`, work));
}

/** The changelog an include names, or null. */
const resolve = (parsed                     , from        , raw                    , relative         , work      ) => candidates(from, raw, relative, work).find((p) => parsed.has(p)) ?? null;

/** The folders of the changelogs, for includeAll: the folder at a path, and every changelog under a folder in path order. */
function foldersOf(paths                  , work      ) {
  const newDir = ()      => ({ dirs: new Map(), files: [], list: null, marked: null, claimed: false, expanded: false });
  const tree = newDir();
  for (const p of paths) {
    let d = tree;
    const segs = p.split("/");
    work.n += segs.length;
    for (const s of segs.slice(0, -1)) d = d.dirs.get(s) ?? (d.dirs.set(s, newDir()), d.dirs.get(s) );
    d.files.push(p);
  }
  const dirAt = (p        )             => {
    let d                  = tree;
    for (const s of p ? p.split("/") : []) d = d?.dirs.get(s);
    return d ?? null;
  };
  const listOf = (d     )           => {
    if (d.list) return d.list;
    const out           = [];
    const todo = [d];
    while (todo.length) {
      const x = todo.pop() ;
      work.n += x.files.length + 1;
      for (const f of x.files) out.push(f);
      for (const d of x.dirs.values()) todo.push(d);
    }
    return (d.list = out.sort());
  };
  return { dirAt, listOf };
}

/** Each changelog's changeSets and includes, and the changelogs another one includes. */
                                                                          

function readEntries(parsed                     , work      )          {
  const { dirAt, listOf } = foldersOf(parsed.keys(), work);
  const included = new Set        ();
  const entriesOf = new Map                 ();
  for (const [p, f] of parsed) {
    const entries          = [];
    if (!f.node) for (const e of sqlEntries(f.sql, f.formatted, work)) entries.push(e);
    for (const c of f.node?.children ?? []) {
      work.n++;
      const rel = yes(c.attrs.get("relativeToChangelogFile"));
      if (c.name === "changeSet") entries.push({ kind: "set", node: c, sql: "", ...filterOf(c) });
      else if (c.name === "include") {
        const target = resolve(parsed, p, c.attrs.get("file"), rel, work);
        if (target && target !== p) included.add(target);
        entries.push({ kind: "include", targets: target ? [target] : [], dir: null, ...filterOf(c) });
      } else if (c.name === "includeAll") {
        const dir = candidates(p, c.attrs.get("path"), rel, work).map(dirAt).find((d) => d) ?? null;
        if (dir && dir.marked !== p && dir.marked !== "\0") {
          // Mark every file under the folder as included but the includer itself, so once per folder, and
          // then once more for that includer when another changelog includes the folder too.
          let inside = false;
          if (dir.marked === null) for (const t of listOf(dir)) t === p ? (inside = true) : included.add(t);
          else included.add(dir.marked);
          dir.marked = inside ? p : "\0";
        }
        entries.push({ kind: "include", targets: dir ? listOf(dir) : [], dir, ...filterOf(c) });
      }
    }
    entriesOf.set(p, entries);
  }
  return { entriesOf, included };
}

/** What a change can do: give an operation, read SQL as its changelog's, or read the SQL file a path names from its changelog. */
                                                                                                                                

/** A createTable or addColumn column, with its inline foreign key. */
function column(table        , col            , out            ) {
  const name = nameOf(col.attrs.get("name"));
  if (!name) return;
  out({ op: "column", table, column: name, type: typeOf(col.attrs.get("type")) });
  for (const k of col.children) {
    if (k.name !== "constraints") continue;
    const refs = k.attrs.get("references");
    const open = refs?.indexOf("(") ?? -1;
    const references = refs ? nameOf(open < 0 ? refs : refs.slice(0, open)) : qualified(k.attrs.get("referencedTableSchemaName"), k.attrs.get("referencedTableName"));
    const refColumns = refs ? (open < 0 ? [] : names(refs.slice(open + 1).replace(")", ""))) : names(k.attrs.get("referencedColumnNames"));
    if (references) out({ op: "fk", table, columns: [name], references, refColumns });
  }
}

/** Each change read, by its element name, given the change and what it can do. */
const CHANGES = new Map                                           ([
  [
    "createTable",
    (c, { out }) => {
      const table = qualified(c.attrs.get("schemaName"), c.attrs.get("tableName"));
      if (!table) return;
      out({ op: "table", table });
      for (const col of columnsOf(c)) column(table, col, out);
    },
  ],
  [
    "addColumn",
    (c, { out }) => {
      const table = qualified(c.attrs.get("schemaName"), c.attrs.get("tableName"));
      if (table) for (const col of columnsOf(c)) column(table, col, out);
    },
  ],
  [
    "createIndex",
    (c, { out }) => {
      const table = qualified(c.attrs.get("schemaName"), c.attrs.get("tableName"));
      const columns = columnsOf(c)
        .map((x) => indexColumn(x.attrs.get("name")))
        .filter(Boolean);
      if (table && columns.length) out({ op: "index", table, columns, name: nameOf(c.attrs.get("indexName")) || null, unique: yes(c.attrs.get("unique")) });
    },
  ],
  [
    "addForeignKeyConstraint",
    (c, { out }) => {
      const table = qualified(c.attrs.get("baseTableSchemaName"), c.attrs.get("baseTableName"));
      const columns = names(c.attrs.get("baseColumnNames"));
      const references = qualified(c.attrs.get("referencedTableSchemaName"), c.attrs.get("referencedTableName"));
      if (table && columns.length && references) out({ op: "fk", table, columns, references, refColumns: names(c.attrs.get("referencedColumnNames")) });
    },
  ],
  [
    "renameColumn",
    (c, { out }) => {
      const table = qualified(c.attrs.get("schemaName"), c.attrs.get("tableName"));
      const column = nameOf(c.attrs.get("oldColumnName"));
      const to = nameOf(c.attrs.get("newColumnName"));
      if (table && column && to) out({ op: "rename column", table, column, to });
    },
  ],
  [
    "renameTable",
    (c, { out }) => {
      const table = qualified(c.attrs.get("schemaName"), c.attrs.get("oldTableName"));
      const to = nameOf(c.attrs.get("newTableName"));
      if (table && to) out({ op: "rename table", table, to });
    },
  ],
  [
    "dropColumn",
    (c, { out }) => {
      const table = qualified(c.attrs.get("schemaName"), c.attrs.get("tableName"));
      const columns = [nameOf(c.attrs.get("columnName")), ...columnsOf(c).map((x) => nameOf(x.attrs.get("name")))].filter(Boolean);
      if (table) for (const column of columns) out({ op: "drop column", table, column });
    },
  ],
  [
    "dropTable",
    (c, { out }) => {
      const table = qualified(c.attrs.get("schemaName"), c.attrs.get("tableName"));
      if (table) out({ op: "drop table", table });
    },
  ],
  ["sql", (c, run) => run.sql(c.text || (c.attrs.get("sql") ?? ""))],
  ["sqlFile", (c, run) => run.sqlFile(c.attrs.get("path"), yes(c.attrs.get("relativeToChangelogFile")))],
]);

/** Runs changeSets and SQL into `ops`, each with the file it was read from; a file sqlFile names is read once, at the first change naming it. */
function runner(text                     , ops               , work      ) {
  const sqlFiles = new Set        ();
  const sql = (s        , file        ) => {
    for (const o of readSql(s, { work })) ops.push({ ...o, file });
  };
  const runOf = (file        )      => ({
    out: (o) => ops.push({ ...o, file }),
    sql: (s) => sql(s, file),
    sqlFile: (raw, relative) => {
      const target = candidates(file, raw, relative, work).find((p) => text.has(p));
      if (target && !sqlFiles.has(target)) (sqlFiles.add(target), sql(text.get(target) , target));
    },
  });
  const changeSet = (node            , file        ) => {
    const run = runOf(file);
    for (const c of kids(node)) CHANGES.get(c.name)?.(c, run);
  };
  return { sql, changeSet };
}

/**
 * Run the masters, following includes depth first, each changelog once: the declared ones, then each one
 * no other includes (in path order), then a cycle's shallowest file. Gives, per master, the files it ran.
 */
function runAll(parsed                     , { entriesOf, included }         , config        , run                           , work      )                         {
  const order                         = [];
  const visited = new Set        ();
  const claimed = new Set        ();
  const claim = (e                             ) => {
    if (e.dir?.claimed) return;
    if (e.dir) e.dir.claimed = true;
    for (const t of e.targets) claimed.add(t);
  };
  const visit = (root        ) => {
    if (visited.has(root)) return;
    visited.add(root);
    const reached           = [];
    const stack          = [{ path: root, entries: entriesOf.get(root) , i: 0 }];
    while (stack.length) {
      work.n++;
      const f = stack[stack.length - 1] ;
      if (f.path === null) {
        const t = f.targets[f.i++];
        if (t === undefined) stack.pop();
        else if (!visited.has(t)) (visited.add(t), reached.push(t), stack.push({ path: t, entries: entriesOf.get(t) , i: 0 }));
        continue;
      }
      const e = f.entries[f.i++];
      if (!e) stack.pop();
      else if (e.kind === "include") {
        claim(e);
        if (!runs(e, config, work) || e.dir?.expanded) continue;
        if (e.dir) e.dir.expanded = true;
        stack.push({ path: null, targets: e.targets, i: 0 });
      } else if (runs(e, config, work)) {
        if (e.node) run.changeSet(e.node, f.path);
        else run.sql(e.sql, f.path);
      }
    }
    if (reached.length) order.push({ root, files: reached });
  };
  const rootable = [...parsed].filter(([, f]) => f.node || f.formatted).map(([p]) => p);
  for (const [p, raw] of config.declared) {
    const root = resolve(parsed, p, raw, false, work);
    if (root) visit(root);
  }
  for (const p of rootable) if (!included.has(p)) visit(p);
  // A stable sort of paths already in order: by depth, then path.
  const rest = rootable.filter((p) => !visited.has(p)).sort((a, b) => depthOf(a) - depthOf(b));
  for (const p of rest) if (!visited.has(p) && !claimed.has(p)) visit(p);
  return order;
}

/** Read the operations of a project's Liquibase changelogs, in run order; `work.n` gains every reader's steps. */
export function readLiquibase(files                 , work       = { n: 0 })                {
  const ops                = [];
  if (!Array.isArray(files)) return { ops, order: [] };
  const { text, parsed, properties } = readProject(files, work);
  const order = runAll(parsed, readEntries(parsed, work), readConfig(properties, work), runner(text, ops, work), work);
  return { ops, order };
}

/** The accuracy match keys of a read: each operation's `sqlKey`, then `include <master> <n> <file>` for each file a master ran. */
export function liquibaseKeys(r               )           {
  return [...r.ops.map(sqlKey), ...r.order.flatMap((o) => o.files.map((f, i) => `include ${o.root} ${i + 1} ${f}`))];
}
