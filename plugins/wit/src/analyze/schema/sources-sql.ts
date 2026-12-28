// The schema replay's reader of SQL-based tools (ARCH-35): Liquibase through its leaf (CODE-27), and
// Flyway, Prisma Migrate, Drizzle and plain numbered SQL files through the `sql` leaf (CODE-13) in their
// order keys (CODE-28), with Prisma schemas (CODE-14) and other SQL files as models. The tools are a
// table read in order, each taking the files it claims from those after it (`TOOLS`): Liquibase first,
// so a file it runs is never read again as another tool's, and plain SQL last, taking the remainder.
//
// - **Liquibase**: a namespace per master changelog; its migrations are the files it runs, in run order,
//   a `sqlFile` its own migration.
// - **Flyway**: a namespace per module (the path before a `src/` folder; the root without one); Java and
//   Kotlin migrations are partly read.
// - **Prisma Migrate**: a namespace per Prisma folder (the one holding `migrations/`); its schema
//   (`schema.prisma`, or a `schema/` folder of `.prisma` files) beside it is its model.
// - **Drizzle**: a namespace per output folder, ordered by its journal.
// - **Plain SQL**: a namespace per folder of files whose names start with a number (golang-migrate,
//   goose, dbmate, sqlx), ordered by that number then name; Diesel's `<version>/up.sql` is keyed by its
//   folder in the folder above. Down files and the down section of a goose, sql-migrate or dbmate file
//   are left out. Any other SQL file is a schema, a model paired with plain SQL migrations.
import type { Work } from "../code/tokenize.ts";
import { readLiquibase } from "../detectors/liquibase.ts";
import { readPrisma } from "../detectors/prisma.ts";
import { readSql } from "../detectors/sql.ts";
import type { MigrationTool } from "./order.ts";
import { baseOf, dirOf, type Migration, type ModelRead, type NamespaceRead, namespacesOf, orderPer, ordinal, type Partly, push, type Reader, type SourceFile, type SourceRead } from "./source-types.ts";
import type { SchemaOp } from "./state.ts";

const LIQUIBASE = /\.(?:xml|ya?ml|sql|properties)$/;
/** A Flyway file name: versioned, repeatable or undo (`V1__x`, `R__x`, `U1__x`). */
const FLYWAY = /^[VRU][^/]*__/;
const JOURNAL = "meta/_journal.json";
const PRISMA_MIGRATION = /^(?:(.*)\/)?migrations\/[^/]+\/migration\.sql$/;
const DOWN = /(?:^|[._-])down\.sql$/i;
/** The line that starts a goose, sql-migrate or dbmate file's down section. */
const DOWN_SECTION = /^[ \t]*--[ \t]*(?:\+goose[ \t]+down|\+migrate[ \t]+down|migrate:down)\b/im;

/**
 * Liquibase: the leaf runs every changelog no other includes, in one order, so the project is one
 * namespace; each file that gives operations is a migration, in the order it first runs.
 */
function liquibase(files: SourceFile[], work: Work): { namespaces: NamespaceRead[]; ran: Set<string> } {
  const r = readLiquibase(files.filter((f) => LIQUIBASE.test(f.path)), work);
  const units = new Map<string, SchemaOp[]>();
  for (const { file, ...o } of r.ops) push(units, file, o as SchemaOp);
  const ran = new Set([...units.keys(), ...r.order.flatMap((o) => [o.root, ...o.files])]);
  const migrations = [...units].map(([id, ops]): Migration => ({ id, ops, partly: [] }));
  return { namespaces: migrations.length ? [{ tool: "liquibase", context: "", migrations, partly: [] }] : [], ran };
}

/** One SQL-file tool: its order over `files`, each ordered `.sql` file's operations, and other files partly read as `other`. */
function sqlTool(tool: MigrationTool, files: SourceFile[], contextOf: (p: string) => string, work: Work, other = ""): NamespaceRead[] {
  const text = new Map(files.map((f) => [f.path, f.text]));
  const order = orderPer(tool, files, contextOf, work);
  const ops = new Map<string, SchemaOp[]>();
  const partly = new Map<string, Partly[]>();
  for (const p of order.order)
    if (p.endsWith(".sql")) ops.set(p, readSql(text.get(p)!, { work }));
    else push(partly, p, { path: p, what: other });
  return namespacesOf(tool, order, contextOf, ops, partly);
}

const flywayContext = (p: string) => {
  const at = p.startsWith("src/") ? 0 : p.indexOf("/src/");
  return at <= 0 ? "" : p.slice(0, at);
};
const prismaContext = (p: string) => PRISMA_MIGRATION.exec(p)?.[1] ?? "";
const isJournal = (p: string) => p === JOURNAL || p.endsWith(`/${JOURNAL}`);
/** A Drizzle file's output folder: its journal's grandparent, or its SQL file's folder. */
const drizzleContext = (p: string) => (isJournal(p) ? dirOf(dirOf(p)) : dirOf(p));

/** A plain SQL file's order key and namespace: its name in its folder, or a Diesel `up.sql`'s folder in the folder above. */
function plainKey(p: string): { key: string; context: string } {
  return baseOf(p) === "up.sql" ? { key: baseOf(dirOf(p)), context: dirOf(dirOf(p)) } : { key: baseOf(p), context: dirOf(p) };
}
const lead = (k: string) => /^\d+/.exec(k)![0].replace(/^0+/, "");

/** Plain numbered SQL migrations per folder, and every other SQL file as a schema model. */
function plain(files: SourceFile[], work: Work): SourceRead {
  const groups = new Map<string, { path: string; key: string; text: string }[]>();
  const models: ModelRead[] = [];
  for (const f of files) {
    if (DOWN.test(baseOf(f.path))) continue;
    const k = plainKey(f.path);
    if (/^\d/.test(k.key)) push(groups, k.context, { path: f.path, key: k.key, text: f.text });
    else {
      const ops = readSql(f.text, { work });
      if (ops.length) models.push({ framework: "sql", context: dirOf(f.path), pair: { tools: ["sql"] }, ops });
    }
  }
  const namespaces = [...groups].map(([context, ms]): NamespaceRead => {
    ms.sort((a, b) => {
      work.n++;
      const x = lead(a.key);
      const y = lead(b.key);
      return x.length - y.length || ordinal(x, y) || ordinal(a.key, b.key);
    });
    const migrations = ms.map((m): Migration => {
      const down = DOWN_SECTION.exec(m.text);
      return { id: m.path, ops: readSql(down ? m.text.slice(0, down.index) : m.text, { work }), partly: [] };
    });
    return { tool: "sql", context, migrations, partly: [] };
  });
  return { namespaces, models };
}

/** A Prisma schema's tables, columns, foreign keys and indexes, a model of the Prisma folder it is in. */
function prismaModel(f: SourceFile, work: Work): ModelRead {
  const s = readPrisma(f.text, { work });
  // Each table's rows (named, as the leaf names them, with the table's schema), so they follow their table.
  const rows = new Map<string, SchemaOp[]>();
  for (const c of s.columns) push(rows, c.table, { op: "column", table: c.table, column: c.name, type: c.type });
  for (const k of s.fks) push(rows, k.table, { op: "fk", table: k.table, columns: k.columns, references: k.refTable, refColumns: k.refColumns });
  for (const i of s.indexes) push(rows, i.table, { op: "index", table: i.table, columns: i.columns, name: null, unique: i.unique });
  const ops: SchemaOp[] = [];
  for (const t of s.tables) {
    const table = t.schema ? `${t.schema}.${t.name}` : t.name;
    ops.push({ op: "table", table });
    for (const o of rows.get(table) ?? []) ops.push(o);
  }
  const dir = dirOf(f.path);
  const context = baseOf(dir) === "schema" ? dirOf(dir) : dir;
  return { framework: "prisma", context, pair: { tools: ["prisma-migrate"], context }, ops };
}

/**
 * One SQL-file tool: what it reads of the files no tool before it claimed, and the paths it claims
 * (taken from the files the tools after it see).
 */
type SqlTool = (files: SourceFile[], work: Work) => { got: SourceRead; claimed: ReadonlySet<string> };
const NONE: ModelRead[] = [];

/** A tool that claims the files `mine` picks and reads them as its namespaces. */
const claiming =
  (mine: (files: SourceFile[]) => SourceFile[], read: (mine: SourceFile[], work: Work) => NamespaceRead[]): SqlTool =>
  (files, work) => {
    const m = mine(files);
    return { got: { namespaces: read(m, work), models: NONE }, claimed: new Set(m.map((f) => f.path)) };
  };

/** Drizzle's files: each journal and the SQL files in its output folder. */
function drizzleFiles(files: SourceFile[]): SourceFile[] {
  const outs = new Set(files.filter((f) => isJournal(f.path)).map((f) => drizzleContext(f.path)));
  return files.filter((f) => isJournal(f.path) || (f.path.endsWith(".sql") && outs.has(dirOf(f.path))));
}

/** The SQL tools, in the order they claim files: a new tool is a new row; plain SQL takes the remainder. */
const TOOLS: readonly SqlTool[] = [
  (files, work) => {
    const lb = liquibase(files, work);
    return { got: { namespaces: lb.namespaces, models: NONE }, claimed: lb.ran };
  },
  claiming((fs) => fs.filter((f) => FLYWAY.test(baseOf(f.path))), (m, work) => sqlTool("flyway", m, flywayContext, work, "Java migration")),
  claiming((fs) => fs.filter((f) => PRISMA_MIGRATION.test(f.path)), (m, work) => sqlTool("prisma-migrate", m, prismaContext, work)),
  claiming(drizzleFiles, (m, work) => sqlTool("drizzle", m, drizzleContext, work)),
  (files, work) => {
    const mine = files.filter((f) => f.path.endsWith(".prisma"));
    return { got: { namespaces: [], models: mine.map((f) => prismaModel(f, work)) }, claimed: new Set(mine.map((f) => f.path)) };
  },
  (files, work) => {
    const mine = files.filter((f) => f.path.endsWith(".sql"));
    return { got: plain(mine, work), claimed: new Set(mine.map((f) => f.path)) };
  },
];

function read(files: SourceFile[], work: Work): SourceRead {
  const out: SourceRead = { namespaces: [], models: [] };
  let rest = files;
  for (const tool of TOOLS) {
    const { got, claimed } = tool(rest, work);
    out.namespaces.push(...got.namespaces);
    out.models.push(...got.models);
    rest = rest.filter((f) => !claimed.has(f.path));
  }
  return out;
}

export const sqlReader: Reader = {
  id: "sql",
  claims: (p) => LIQUIBASE.test(p) || p.endsWith(".prisma") || isJournal(p) || (FLYWAY.test(baseOf(p)) && /\.(?:java|kt)$/.test(p)),
  keeps: () => true,
  read,
};
