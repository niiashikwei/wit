/**
 * The `migrations-python` detector (CODE-25, plan §5 Detectors): the forward schema operations of a
 * project's Alembic revisions and Django migrations, read from the code scanner's Python tokens without
 * running anything (so comments, docstrings and strings are never code), one project's files in path
 * order. Pure, linear in its input and never throwing; it keeps only names that read as identifiers.
 *
 * - **Keys.** `create_table <t>`, `column <t>.<c>` (created with its table), `add_column <t>.<c>`,
 *   `drop_column <t>.<c>`, `alter_column <t>.<c>`, `rename_column <t>.<c> -> <d>`, `rename_table <t> -> <u>`,
 *   `create_index <t>(<columns>)`, `fk <t>.<columns> -> <table>` and `drop_table <t>`; a schema is written
 *   `<schema>.<t>`. A rename is one operation, never a drop and an add; drops are `destructive`.
 * - **Alembic**: a file importing `op` from `alembic` at the top level (by any alias). The calls on `op`
 *   anywhere in the body of a top-level `def upgrade()` or `def upgrade_<engine>()`, and the same
 *   operations on the alias of a `with op.batch_alter_table(t) as b:` inside that block. Names are string
 *   literals or module-level string constants.
 * - **Django**: a file under a `migrations/` folder importing `migrations` from `django.db` (by any alias):
 *   its top-level `Migration` class's `operations` list, `SeparateDatabaseAndState`'s
 *   `database_operations` opened. A model's table is its `db_table` (known project-wide, whichever file
 *   sets it) or `<app>_<model>`, the app the folder above `migrations/`; the models' fields are followed
 *   from migration to migration, so a foreign key's `_id` column and a join table are named right.
 * - **Partly read.** `RunPython`, `RunSQL`, `op.execute`, and an operation whose names can't be read are
 *   reported in `partly`, never as an operation and never as a drop.
 * - **Linear work.** One pass pairs brackets and finds the top-level statements; each body or list is
 *   walked once, each argument list split once (memoised), and each literal read when used. Django's
 *   model state costs a constant per operation, beside a deleted model's fields, each read once.
 *   `SeparateDatabaseAndState` is opened 32 deep at most.
 *
 * `migrations-python-read.ts` reads each file's tokens, `migrations-python-alembic.ts` its revisions and
 * `migrations-python-django.ts` its migrations against the project's model state; this file reads the
 * project's files in path order through them.
 */
import { languageOf } from "../code/languages.js";
                                                
import { alembicFile } from "./migrations-python-alembic.js";
import { appOf,              djangoFile, djangoOp, djangoTables } from "./migrations-python-django.js";
import {                                                      source,                     topLevel } from "./migrations-python-read.js";

                                                                                                                                                 

/** The forward operations of a project's Alembic revisions and Django migrations, files in path order. */
export function pythonMigrations(files                 , work       = { n: 0 })                   {
  const out      = { ops: [], partly: [], work };
  const list = (Array.isArray(files) ? files : [])
    .filter((f) => f && typeof f.path === "string" && typeof f.text === "string")
    .map((f) => ({ path: f.path.replace(/\\/g, "/"), text: f.text }))
    .filter((f) => languageOf(f.path) === "python")
    .sort((a, b) => (a.path < b.path ? -1 : a.path > b.path ? 1 : 0));
  // Django's tables are known project-wide before any operation is read, so every file is read first.
  const read                                                = [];
  for (const f of list) {
    const S = source(f.path, f.text, work);
    const top = topLevel(S);
    const app = appOf(f.path);
    const django = app !== null && top.migrations ? djangoFile(S, top, app) : null;
    if (top.alembic.size || django) read.push({ S, top, django });
  }
  const D = djangoTables(read.flatMap((r) => (r.django ? [r.django] : [])), out);
  for (const r of read) {
    if (r.top.alembic.size) alembicFile(r.S, r.top, out);
    if (r.django) for (const o of r.django.ops) djangoOp(D, r.django, o);
  }
  return { ops: out.ops, partly: out.partly };
}
