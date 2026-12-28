// The schema replay's Python reader (ARCH-35): Alembic revisions and Django migrations through the
// `migrations-python` leaf (CODE-25) in their order keys (CODE-28), and Django and SQLAlchemy models
// through `models-python` (CODE-21).
//
// - **Alembic**: a namespace per script folder (a revision's folder, `versions/` dropped), ordered
//   topologically over its own revisions; SQLAlchemy models pair with Alembic.
// - **Django**: a namespace per app (the folder above `migrations/`), ordered over the dependency graph
//   across apps; an app's models (`<app>/models.py` or `<app>/models/…`) pair with its namespace.
                                                
import { appOf } from "../detectors/migrations-python-django.js";
import {                   pythonMigrations } from "../detectors/migrations-python.js";
import { pythonModels } from "../detectors/models-python.js";
import { migrationOrder } from "./order.js";
import { baseOf, dirOf,                 modelOps, namespacesOf, orderPer,              push,                                               } from "./source-types.js";
                                           

/** An Alembic revision's namespace: its folder, a trailing `versions` dropped. */
const alembicContext = (p        ) => dirOf(p).replace(/(?:^|\/)versions$/, "");
/** A Django model file's app: the folder holding `models.py`, or the one above a `models/` folder. */
function modelApp(p        )         {
  const dirs = dirOf(p).split("/");
  if (dirs[dirs.length - 1] === "models") dirs.pop();
  return dirs[dirs.length - 1] ;
}
const isDjangoMigration = (p        ) => baseOf(dirOf(p)) === "migrations";

/** A leaf operation as the `sql` family's; an Alembic rename keeps its table's schema. Alter gives none. */
function toSql(o             )                  {
  switch (o.op) {
    case "create_table":
      return { op: "table", table: o.table };
    case "column":
    case "add_column":
      return { op: "column", table: o.table, column: o.column , type: null };
    case "drop_column":
      return { op: "drop column", table: o.table, column: o.column  };
    case "rename_column":
      return { op: "rename column", table: o.table, column: o.column , to: o.to  };
    case "rename_table": {
      const dot = o.table.lastIndexOf(".");
      return { op: "rename table", table: o.table, to: dot > 0 && !o.to .includes(".") ? `${o.table.slice(0, dot + 1)}${o.to}` : o.to  };
    }
    case "create_index":
      return { op: "index", table: o.table, columns: o.columns , name: null, unique: false };
    case "fk":
      return { op: "fk", table: o.table, columns: o.columns , references: o.target , refColumns: [] };
    case "drop_table":
      return { op: "drop table", table: o.table };
    case "alter_column":
      return null;
  }
}

function read(files              , work      )             {
  const r = pythonMigrations(files, work);
  const ops = { alembic: new Map                    (), django: new Map                    () };
  const partly = { alembic: new Map                  (), django: new Map                  () };
  for (const o of r.ops) {
    const s = toSql(o);
    if (s) push(ops[o.framework], o.file, s);
  }
  for (const p of r.partly) push(partly[p.framework], p.file, { path: p.file, what: p.what, line: p.line });
  // Each script folder is ordered over its own revisions, so two Alembic setups never share a graph.
  const scripts = files.filter((f) => !isDjangoMigration(f.path));
  const alembic = namespacesOf("alembic", orderPer("alembic", scripts, alembicContext, work), alembicContext, ops.alembic, partly.alembic);
  const djangoFiles = files.filter((f) => isDjangoMigration(f.path));
  const django = namespacesOf("django", migrationOrder("django", djangoFiles.map((f) => ({ path: f.path, head: f.text })), { work }), (p) => appOf(p) , ops.django, partly.django);
  const migrations = new Set([...alembic, ...django].flatMap((n) => n.migrations.map((m) => m.id)));
  const models              = [];
  for (const f of files) {
    if (migrations.has(f.path) || isDjangoMigration(f.path) || ops.alembic.has(f.path) || partly.alembic.has(f.path)) continue;
    const ents = pythonModels(f.path, f.text, work);
    for (const framework of ["django", "sqlalchemy"]         ) {
      const mine = ents.filter((e) => e.framework === framework);
      if (!mine.length) continue;
      const context = framework === "django" ? modelApp(f.path) : "";
      models.push({ framework, context, pair: framework === "django" ? { tools: ["django"], context } : { tools: ["alembic"] }, ops: modelOps(mine) });
    }
  }
  return { namespaces: [...alembic, ...django], models };
}

export const pythonReader         = {
  id: "python",
  claims: (p) => p.endsWith(".py"),
  keeps: (t) => t.includes("alembic") || t.includes("django") || t.includes("sqlalchemy"),
  read,
};
