// Each migration tool's order key (CODE-28, plan §5 Detectors › Schema replay › Order): the order a
// tool runs its migrations in, from their paths and small header extracts alone. Flyway by version
// (numeric parts), repeatables after by description, undo ignored; Alembic and Django topologically
// over their revision and dependency DAG, ties by filename, a cycle or a missing parent partly read;
// EF Core by migration id; Drizzle by its journal's idx; Prisma Migrate by folder; TypeORM by
// timestamp. It is no detector (no corpus, no gate): it is pure, linear and never throws.
import assert from "node:assert/strict";
import { test } from "node:test";
import { type MigrationTool, type OrderFile, type PartlyRead, migrationOrder } from "../src/analyze/schema/order.ts";
import { seeded } from "../src/improve/compare.ts";

const run = (tool: MigrationTool, files: OrderFile[]) => migrationOrder(tool, files);
const order = (tool: MigrationTool, files: OrderFile[]) => run(tool, files).order;
const paths = (...ps: string[]): OrderFile[] => ps.map((path) => ({ path }));
const byPath = (ps: PartlyRead[]) => [...ps].sort((a, b) => (a.path < b.path ? -1 : a.path > b.path ? 1 : a.why < b.why ? -1 : 1));

// ---- Flyway ----

// @req CODE-28
test("Flyway: versioned migrations by their numeric version parts, wherever they are, then repeatables by description; undo and other files ignored", () => {
  const files = paths(
    "db/migration/V1.10__ten.sql",
    "db/migration/V1.2__two.sql",
    "db/migration/V2__c.sql",
    "db/migration/V1_1__one.sql",
    "db/migration/V1__init.sql",
    "db/migration/R__views.sql",
    "db/migration/R__Audit_funcs.sql",
    "db/migration/U1.2__two.sql",
    "db/migration/README.md",
    "db/migration/V1.2.1__patch.sql",
    "other/V1.3__elsewhere.sql",
    "src/main/java/db/migration/V3__Seed.java",
    "src/main/kotlin/db/migration/V4__Kotlin.kt",
    "db/migration/V20240101120000__big.sql",
    "db/migration/v9__lower.sql",
    "db/migration/V4_no_separator.sql",
    "db/migration/V5__notes.txt",
  );
  const r = run("flyway", files);
  assert.equal(r.tool, "flyway");
  assert.deepEqual(r.order, [
    "db/migration/V1__init.sql",
    "db/migration/V1_1__one.sql",
    "db/migration/V1.2__two.sql",
    "db/migration/V1.2.1__patch.sql",
    "other/V1.3__elsewhere.sql",
    "db/migration/V1.10__ten.sql",
    "db/migration/V2__c.sql",
    "src/main/java/db/migration/V3__Seed.java",
    "src/main/kotlin/db/migration/V4__Kotlin.kt",
    "db/migration/V20240101120000__big.sql",
    "db/migration/R__Audit_funcs.sql",
    "db/migration/R__views.sql",
  ]);
  assert.deepEqual(r.partly, []);
});

// @req CODE-28
test("Flyway: equal versions (1, 1.0, 01) are duplicates kept in path order; unreadable versions are partly read and left out; repeatables tie by path", () => {
  const r = run("flyway", paths("V1__a.sql", "V1.0__b.sql", "V01__c.sql", "V1a__x.sql", "V__x.sql", "V1..2__x.sql", "V.1__x.sql", "R1__x.sql", "b/R__same.sql", "a/R__same.sql", "V2__.sql", "V12345678901234567890123__huge.sql", "V12345678901234567890124__huger.sql"));
  assert.deepEqual(r.order, ["V01__c.sql", "V1.0__b.sql", "V1__a.sql", "V2__.sql", "V12345678901234567890123__huge.sql", "V12345678901234567890124__huger.sql", "a/R__same.sql", "b/R__same.sql"]);
  assert.deepEqual(byPath(r.partly), [
    { path: "R1__x.sql", why: "unreadable" },
    { path: "V.1__x.sql", why: "unreadable" },
    { path: "V1..2__x.sql", why: "unreadable" },
    { path: "V1.0__b.sql", why: "duplicate", ref: "1.0" },
    { path: "V1__a.sql", why: "duplicate", ref: "1" },
    { path: "V1a__x.sql", why: "unreadable" },
    { path: "V__x.sql", why: "unreadable" },
  ]);
});

// ---- Alembic ----

/** An Alembic revision file as `alembic revision` writes it; `down` and `extra` are Python source. */
const alembic = (file: string, rev: string, down: string, extra = ""): OrderFile => ({
  path: `alembic/versions/${file}.py`,
  head: [`"""${file}`, "", `Revision ID: ${rev}`, "Revises: ", "", '"""', "from alembic import op", "import sqlalchemy as sa", "", "# revision identifiers, used by Alembic.", `revision = "${rev}"`, `down_revision = ${down}`, "branch_labels = None", extra, ""].join("\n"),
});
const v = (f: string) => `alembic/versions/${f}.py`;

// @req CODE-28
test("Alembic: topologically over down_revision and depends_on, merge revisions with tuple down_revision, ties by filename", () => {
  const files = [
    alembic("0003_c", "c3", '"b2"'),
    alembic("0001_a", "a1", "None"),
    alembic("0002_b", "b2", "'a1'"),
    alembic("zz_branch", "x9", '"a1"'),
    alembic("0004_merge", "m4", '("c3", "x9")'),
    alembic("0005_after", "f5", '"m4"', 'depends_on = "b2"'),
    { path: "alembic/env.py", head: "from alembic import context\nconfig = context.config\n" },
    { path: "alembic/script.py.mako" },
    { path: "alembic/versions/no_head.py" },
  ];
  const r = run("alembic", files);
  assert.deepEqual(r.order, [v("0001_a"), v("0002_b"), v("0003_c"), v("zz_branch"), v("0004_merge"), v("0005_after")]);
  assert.deepEqual(r.partly, []);
  assert.deepEqual(order("alembic", [alembic("a_dep", "d", "None", "depends_on = ('z',)"), alembic("b_z", "z", "None")]), [v("b_z"), v("a_dep")], "depends_on orders across branches");
  assert.deepEqual(order("alembic", [alembic("b", "b", '["a"]'), alembic("a", "a", "[]")]), [v("a"), v("b")], "lists read as tuples");
});

// @req CODE-28
test("Alembic: annotated and multi-line headers are read, docstrings, comments and nested statements are not", () => {
  const users: OrderFile = {
    path: "migrations/versions/a_users.py",
    head: [
      '"""Add users',
      "",
      "Revision ID: 1f2e",
      "Revises: 0a0a",
      'revision = "fake"',
      '"""',
      "from typing import Sequence, Union",
      "from alembic import op",
      "",
      "# revision = 'comment'",
      "revision: str = '1f2e'",
      "down_revision: Union[str, Sequence[str], None] = (",
      '    "0a0a",  # the base',
      '    r"0b0b",',
      ")",
      "branch_labels = None",
      "depends_on: Union[str, Sequence[str], None] = None",
      "def upgrade() -> None:",
      '    revision = "inner"',
      "    op.add_column('t', sa.Column('c', sa.Integer()))",
      "",
    ].join("\n"),
  };
  const z = { path: "migrations/versions/z_a.py", head: "revision = '0a0a'\ndown_revision = None\n" };
  const y = { path: "migrations/versions/y_b.py", head: 'revision = """0b0b"""\ndown_revision = None; branch_labels = None\n' };
  const r = run("alembic", [users, z, y]);
  assert.deepEqual(r.order, ["migrations/versions/y_b.py", "migrations/versions/z_a.py", "migrations/versions/a_users.py"]);
  assert.deepEqual(r.partly, []);
  const joined = { path: "j.py", head: 'revision = "a" "b"\ndown_revision = \\\n  None\n' };
  assert.deepEqual(run("alembic", [joined, { path: "k.py", head: "revision = 'k'\ndown_revision = 'ab'\n" }]).order, ["j.py", "k.py"], "implicit concatenation and line continuation");
  const escaped = { path: "e.py", head: "revision = 'it\\'s'\ndown_revision = None\n" };
  const after = { path: "a.py", head: 'revision = u"x"\ndown_revision = "it\'s"\n' };
  assert.deepEqual(run("alembic", [escaped, after]).order, ["e.py", "a.py"], "escapes and string prefixes");
  const raw = { path: "r.py", head: "revision = r'a\\b'\ndown_revision = None  # the root, no newline after" };
  const child = { path: "c.py", head: "revision = 'c'\ndown_revision = 'a\\\\b'\n" };
  assert.deepEqual(run("alembic", [child, raw]), { tool: "alembic", order: ["r.py", "c.py"], partly: [] }, "a raw string keeps its backslash; a comment may end the header");
});

// @req CODE-28
test("Alembic: a missing parent, an unreadable parent and a cycle are partly read and kept; an unreadable or duplicate revision is partly read and left out", () => {
  const f = (path: string, head: string): OrderFile => ({ path, head });
  const r = run("alembic", [
    f("a.py", "revision = 'a'\ndown_revision = 'gone'\n"),
    f("b.py", "revision = 'b'\ndown_revision = 'c'\n"),
    f("c.py", "revision = 'c'\ndown_revision = 'b'\n"),
    f("d.py", "revision = 'd'\ndown_revision = 'b'\n"),
    f("e.py", "revision = REV\ndown_revision = None\n"),
    f("f.py", "revision = 'a'\ndown_revision = None\n"),
    f("g.py", "revision = 'g'\ndown_revision = f'{x}'\n"),
    f("h.py", "revision = 'h'\ndown_revision = 'a'\ndepends_on = ('a', 'nope')\n"),
    f("i.py", "revision = 'i'\ndown_revision = 'a' + 'b'\n"),
    f("j.py", "revision = 'j'\ndown_revision = ('a', x)\n"),
    f("k.py", "revision = 'k'\ndown_revision = ('a' 'b'\n"),
    f("l.py", "revision = 'l'\ndown_revision = ('a', 'b' 'c' d)\n"),
    f("m.py", "revision = 'm'\ndown_revision\nrevision.x = 1\nrevision == 'q'\n"),
    f("n.py", "revision = 'n'\ndown_revision = 'n'\n"),
    f("o.py", "revision = 'o'\ndown_revision = ('a',"),
  ]);
  assert.deepEqual(r.order, ["a.py", "g.py", "h.py", "i.py", "j.py", "k.py", "l.py", "m.py", "o.py", "b.py", "c.py", "d.py", "n.py"]);
  assert.deepEqual(byPath(r.partly), [
    { path: "a.py", why: "missing parent", ref: "gone" },
    { path: "b.py", why: "cycle" },
    { path: "c.py", why: "cycle" },
    { path: "d.py", why: "cycle" },
    { path: "e.py", why: "unreadable" },
    { path: "f.py", why: "duplicate", ref: "a" },
    { path: "g.py", why: "unreadable" },
    { path: "h.py", why: "missing parent", ref: "nope" },
    { path: "i.py", why: "unreadable" },
    { path: "j.py", why: "unreadable" },
    { path: "k.py", why: "unreadable" },
    { path: "l.py", why: "unreadable" },
    { path: "n.py", why: "cycle" },
    { path: "o.py", why: "unreadable" },
  ]);
});

// ---- Django ----

/** A Django migration file in `<app>/migrations/<name>.py` with the given `dependencies` source. */
const dj = (app: string, name: string, deps: string): OrderFile => ({
  path: `${app}/migrations/${name}.py`,
  head: ["from django.conf import settings", "from django.db import migrations, models", "", "", "class Migration(migrations.Migration):", "    initial = True", "", `    dependencies = ${deps}`, "", "    operations = [", ""].join("\n"),
});
const m = (app: string, name: string) => `${app}/migrations/${name}.py`;

// @req CODE-28
test("Django: topologically over dependencies across apps, merge migrations, __first__ and __latest__, ties by filename; external apps and swappable dependencies ignored", () => {
  const files = [
    dj("blog", "0001_initial", "[]"),
    dj("blog", "0002_post", '[("blog", "0001_initial"), ("auth", "0012_alter_user"), migrations.swappable_dependency(settings.AUTH_USER_MODEL)]'),
    dj("shop", "0001_initial", "[\n        ('blog', '0002_post'),\n    ]"),
    dj("shop", "0002_a", "[('shop', '0001_initial')]"),
    dj("shop", "0002_b", "[('shop', '0001_initial')]"),
    dj("shop", "0003_merge", "[('shop', '0002_a'), ('shop', '0002_b')]"),
    dj("blog", "0003_late", "[('blog', '0002_post')]"),
    dj("tags", "0001_initial", "[('shop', '__first__'), ('payments', '__first__')]"),
    dj("tags", "0002_x", "[('tags', '0001_initial'), ('blog', '__latest__')]"),
    { path: "blog/migrations/__init__.py", head: "" },
    { path: "blog/models.py", head: "class Migration: pass\n" },
    { path: "blog/migrations/helpers.py", head: "def f():\n    dependencies = [('blog', 'zzz')]\n" },
    { path: "blog/migrations/~0009_tmp.py", head: "class Migration(migrations.Migration):\n    dependencies = []\n" },
    { path: "blog/migrations/0009_no_head.py" },
  ];
  const r = run("django", files);
  assert.deepEqual(r.order, [
    m("blog", "0001_initial"),
    m("blog", "0002_post"),
    m("shop", "0001_initial"),
    m("tags", "0001_initial"),
    m("shop", "0002_a"),
    m("shop", "0002_b"),
    m("blog", "0003_late"),
    m("tags", "0002_x"),
    m("shop", "0003_merge"),
  ]);
  assert.deepEqual(r.partly, []);
  assert.deepEqual(order("django", [{ path: "src/apps/blog/migrations/0002_b.py", head: "class Migration(migrations.Migration):\n    dependencies = [('blog', '0001_a')]\n" }, { path: "src/apps/blog/migrations/0001_a.py", head: "class Migration(migrations.Migration):\n    dependencies\n    dependencies += [('x', 'y')]\n" }]), ["src/apps/blog/migrations/0001_a.py", "src/apps/blog/migrations/0002_b.py"], "the app is the folder above migrations/, and a migration may declare no dependencies");
});

// @req CODE-28
test("Django: a missing parent, an unreadable dependency, a duplicate and a cycle with a migration after it are partly read", () => {
  const r = run("django", [
    dj("x/a", "0001_initial", "[('a', '0000_gone')]"),
    dj("x/a", "0002_x", "[('a', NAME), ('a', '0001_initial', 'extra')]"),
    dj("y/a", "0001_initial", "[]"),
    dj("b", "0001_initial", "[('b', '0002_y')]"),
    dj("b", "0002_y", "[('b', '0001_initial')]"),
    dj("d", "0001_initial", "some_function()"),
    dj("e", "0001_initial", "[('b', '__first__'), ('b', '__latest__')]"),
    dj("b", "0003_z", "[('b', '0002_y')]"),
    { path: "c/migrations/0001_initial.py", head: "from django.db import migrations\n" },
  ]);
  // b's cycle has no root, so e's __first__ is missing; its leaf 0003_z is b's __latest__, so e runs after the cycle too.
  assert.deepEqual(r.order, [m("d", "0001_initial"), m("x/a", "0001_initial"), m("x/a", "0002_x"), m("b", "0001_initial"), m("e", "0001_initial"), m("b", "0002_y"), m("b", "0003_z")]);
  assert.deepEqual(byPath(r.partly), [
    { path: m("b", "0001_initial"), why: "cycle" },
    { path: m("b", "0002_y"), why: "cycle" },
    { path: m("b", "0003_z"), why: "cycle" },
    { path: m("d", "0001_initial"), why: "unreadable" },
    { path: m("e", "0001_initial"), why: "cycle" },
    { path: m("e", "0001_initial"), why: "missing parent", ref: "b.__first__" },
    { path: m("x/a", "0001_initial"), why: "missing parent", ref: "a.0000_gone" },
    { path: m("x/a", "0002_x"), why: "unreadable" },
    { path: m("y/a", "0001_initial"), why: "duplicate", ref: "a.0001_initial" },
  ]);
});

// ---- Property: a linear extension of the declared DAG ----

/** The reference order: repeatedly the smallest (filename, path) whose parents have all run. */
function reference(nodes: { path: string; parents: string[] }[]): string[] {
  const key = (p: string) => [p.slice(p.lastIndexOf("/") + 1), p] as const;
  const less = (a: string, b: string) => {
    const [x, y] = [key(a), key(b)];
    return x[0] < y[0] || (x[0] === y[0] && x[1] < y[1]);
  };
  const done = new Set<string>();
  const out: string[] = [];
  while (out.length < nodes.length) {
    let best: string | undefined;
    for (const n of nodes) if (!done.has(n.path) && n.parents.every((p) => done.has(p)) && (best === undefined || less(n.path, best))) best = n.path;
    done.add(best!);
    out.push(best!);
  }
  return out;
}

// @req CODE-28
test("property (seeded mulberry32): every Alembic and Django order is a linear extension of the declared DAG, ties by filename", () => {
  const rnd = seeded(2814);
  const int = (n: number) => Math.floor(rnd() * n);
  for (let round = 0; round < 300; round++) {
    const n = 1 + int(12);
    const names = Array.from({ length: n }, (_, i) => `${String.fromCharCode(97 + int(4))}${int(10)}_${i}`);
    const parents = names.map((_, i) => [...new Set(Array.from({ length: i === 0 ? 0 : int(3) }, () => int(i)))]);
    // Alembic: one versions folder, revision ids unrelated to the filenames.
    const rev = (i: number) => `r${(i * 7919 + round) % 100003}x${i}`;
    const lit = (ps: number[]) => (ps.length === 0 ? "None" : ps.length === 1 ? `"${rev(ps[0]!)}"` : `(${ps.map((p) => `"${rev(p)}"`).join(", ")})`);
    const af = names.map((nm, i) => ({ path: `versions/${nm}.py`, head: `revision = "${rev(i)}"\ndown_revision = ${lit(parents[i]!)}\n` }));
    const ar = run("alembic", [...af].sort(() => rnd() - 0.5));
    const anodes = names.map((nm, i) => ({ path: `versions/${nm}.py`, parents: parents[i]!.map((p) => `versions/${names[p]}.py`) }));
    assert.deepEqual(ar.partly, []);
    assert.deepEqual(ar.order, reference(anodes), `alembic round ${round}`);
    const at = new Map(ar.order.map((p, i) => [p, i]));
    for (const nd of anodes) for (const p of nd.parents) assert.ok(at.get(p)! < at.get(nd.path)!, `alembic round ${round}: ${p} before ${nd.path}`);
    // Django: three apps, dependencies across them.
    const app = names.map(() => ["core", "shop", "blog"][int(3)]!);
    const df = names.map((nm, i) => dj(app[i]!, nm, `[${parents[i]!.map((p) => `("${app[p]}", "${names[p]}")`).join(", ")}]`));
    const dr = run("django", [...df].sort(() => rnd() - 0.5));
    const dnodes = names.map((nm, i) => ({ path: m(app[i]!, nm), parents: parents[i]!.map((p) => m(app[p]!, names[p]!)) }));
    assert.deepEqual(dr.partly, []);
    assert.deepEqual(dr.order, reference(dnodes), `django round ${round}`);
  }
});

// ---- EF Core, Drizzle, Prisma Migrate, TypeORM ----

// @req CODE-28
test("EF Core: by migration id, the [Migration] attribute over the filename; Designer, snapshot and other files ignored; a duplicate id partly read", () => {
  const r = run("efcore", [
    { path: "Migrations/20240102000000_AddUsers.cs" },
    { path: "Migrations/20240102000000_AddUsers.Designer.cs", head: '[DbContext(typeof(AppDb))]\n[Migration("20240102000000_AddUsers")]\npartial class AddUsers' },
    { path: "Migrations/20231231235959_Init.cs", head: "public partial class Init : Migration" },
    { path: "Migrations/AppDbModelSnapshot.cs", head: "[DbContext(typeof(AppDb))]\npartial class AppDbModelSnapshot : ModelSnapshot" },
    { path: "Migrations/Custom.cs", head: '[Migration( "20240101000000_Renamed" )]\npublic class Renamed : Migration' },
    { path: "Migrations/20250101000000_Late.cs", head: '[Migration("20230101000000_Early")]' },
    { path: "Data/Helpers.cs", head: "static class Helpers" },
    { path: "Migrations/20240101000000_Renamed.cs" },
    { path: "Migrations/20240103000000_Notes.txt" },
  ]);
  assert.deepEqual(r.order, ["Migrations/20250101000000_Late.cs", "Migrations/20231231235959_Init.cs", "Migrations/20240101000000_Renamed.cs", "Migrations/Custom.cs", "Migrations/20240102000000_AddUsers.cs"]);
  assert.deepEqual(r.partly, [{ path: "Migrations/Custom.cs", why: "duplicate", ref: "20240101000000_Renamed" }]);
});

// @req CODE-28
test("Drizzle: by the journal entries' idx; a missing file and a duplicate entry (partly read at the journal, naming the tag), a file not in the journal and unreadable entries are partly read", () => {
  const journal = JSON.stringify({
    version: "7",
    dialect: "postgresql",
    entries: [
      { idx: 1, version: "7", when: 2, tag: "0001_b", breakpoints: true },
      { idx: 0, version: "7", when: 1, tag: "0000_a", breakpoints: true },
      { idx: 2, version: "7", when: 3, tag: "0002_c", breakpoints: true },
      { idx: 3, tag: "0000_a" },
    ],
  });
  const r = run("drizzle", [
    { path: "drizzle/0001_b.sql" },
    { path: "drizzle/0000_a.sql" },
    { path: "drizzle/meta/_journal.json", head: journal },
    { path: "drizzle/0003_stray.sql" },
    { path: "drizzle/meta/0000_snapshot.json", head: "{}" },
    { path: "elsewhere/0000_a.sql" },
  ]);
  assert.deepEqual(r.order, ["drizzle/0000_a.sql", "drizzle/0001_b.sql"]);
  assert.deepEqual(byPath(r.partly), [
    { path: "drizzle/0003_stray.sql", why: "not in journal" },
    { path: "drizzle/meta/_journal.json", why: "duplicate", ref: "0000_a" },
    { path: "drizzle/meta/_journal.json", why: "missing file", ref: "0002_c" },
  ]);
  const bad = run("drizzle", [
    { path: "other/meta/_journal.json", head: "{not json" },
    { path: "other/0001_x.sql" },
    { path: "other/0000_y.sql" },
    { path: "meta/_journal.json", head: JSON.stringify({ entries: [null, 3, "x", { idx: "1", tag: "x" }, { idx: 1.5, tag: "y" }, { idx: 0, tag: 7 }, { idx: -1, tag: "z" }, { idx: 0, tag: "" }, { idx: 0, tag: "__proto__" }] }) },
    { path: "__proto__.sql" },
    { path: "p/meta/_journal.json", head: JSON.stringify({ entries: {} }) },
    { path: "q/meta/_journal.json", head: "null" },
    { path: "r/meta/_journal.json" },
  ]);
  assert.deepEqual(bad.order, ["__proto__.sql", "other/0000_y.sql", "other/0001_x.sql"]);
  assert.deepEqual(byPath(bad.partly), [
    ...Array.from({ length: 8 }, () => ({ path: "meta/_journal.json", why: "unreadable" as const })),
    { path: "other/meta/_journal.json", why: "unreadable journal" },
    { path: "p/meta/_journal.json", why: "unreadable journal" },
    { path: "q/meta/_journal.json", why: "unreadable journal" },
    { path: "r/meta/_journal.json", why: "unreadable journal" },
  ]);
});

// @req CODE-28
test("Prisma Migrate: by migration folder name, ordinally; only migrations/<folder>/migration.sql counts", () => {
  assert.deepEqual(
    order("prisma-migrate", paths(
      "prisma/migrations/20240102000000_add/migration.sql",
      "prisma/migrations/20231201000000_init/migration.sql",
      "prisma/migrations/migration_lock.toml",
      "prisma/migrations/20240101000000_x/README.md",
      "prisma/migrations/20240103000000_deep/sub/migration.sql",
      "prisma/schema.prisma",
      "prisma/migrations/0_init/migration.sql",
      "migration.sql",
      "other/20240104000000_y/migration.sql",
      "b/migrations/20240102000000_add/migration.sql",
      "migrations/20240105000000_é/migration.sql",
      "migrations/20240105000000_z/migration.sql",
    )),
    [
      "prisma/migrations/0_init/migration.sql",
      "prisma/migrations/20231201000000_init/migration.sql",
      "b/migrations/20240102000000_add/migration.sql",
      "prisma/migrations/20240102000000_add/migration.sql",
      "migrations/20240105000000_z/migration.sql",
      "migrations/20240105000000_é/migration.sql",
    ],
  );
});

// @req CODE-28
test("TypeORM: by the timestamp ending the name of the class that implements MigrationInterface (after a base class or other interfaces too), else the <timestamp>-Name filename, numerically, in .ts, .js, .mjs, .cjs, .mts and .cts files; a migration class without one is partly read", () => {
  const r = run("typeorm", [
    { path: "src/migrations/1700000000000-CreateUsers.ts", head: 'import { MigrationInterface, QueryRunner } from "typeorm";\n\nexport class CreateUsers1700000000000 implements MigrationInterface {\n  name = "CreateUsers1700000000000";' },
    { path: "src/migrations/1690000000000-Init.ts" },
    { path: "src/migrations/AddIndex.ts", head: "export class AddIndex1695000000000 implements MigrationInterface {" },
    { path: "src/migrations/1600000000000-Renamed.ts", head: "export class Renamed1710000000000 implements MigrationInterface {" },
    { path: "src/migrations/999-Short.js", head: "module.exports = class Short999 {" },
    { path: "src/migrations/0001690000000000-Padded.mjs" },
    { path: "src/migrations/1680000000000-Common.cjs" },
    { path: "src/migrations/1685000000000-Module.mts" },
    { path: "src/migrations/1686000000000-CommonTs.cts" },
    { path: "src/migrations/Extended.ts", head: "export class AddX1697000000000 extends BaseMigration implements MigrationInterface {" },
    { path: "src/migrations/Many.ts", head: "export class Many1698000000000 extends Base\n  implements Logged, typeorm.Audited ,MigrationInterface {" },
    { path: "src/migrations/helpers.ts", head: "export const x = 1;" },
    { path: "src/migrations/BadName.ts", head: "export class BadName implements MigrationInterface {" },
    { path: "src/migrations/1700000000001-Types.d.ts" },
    { path: "src/migrations/1700000000002-Notes.md" },
    { path: "src/migrations/-Dash.ts" },
    { path: "src/migrations/123.ts" },
    { path: "src/entity/User.ts", head: "export class User {" },
  ]);
  assert.deepEqual(r.order, [
    "src/migrations/999-Short.js",
    "src/migrations/1680000000000-Common.cjs",
    "src/migrations/1685000000000-Module.mts",
    "src/migrations/1686000000000-CommonTs.cts",
    "src/migrations/0001690000000000-Padded.mjs",
    "src/migrations/1690000000000-Init.ts",
    "src/migrations/AddIndex.ts",
    "src/migrations/Extended.ts",
    "src/migrations/Many.ts",
    "src/migrations/1700000000000-CreateUsers.ts",
    "src/migrations/1600000000000-Renamed.ts",
  ]);
  assert.deepEqual(r.partly, [{ path: "src/migrations/BadName.ts", why: "unreadable" }]);
});

// ---- Robustness ----

// @req CODE-28
test("an unknown tool orders nothing, and no input makes any tool throw (poisoned, Unicode, deep and unterminated)", () => {
  assert.deepEqual(migrationOrder("liquibase" as MigrationTool, paths("a.sql")), { tool: "liquibase", order: [], partly: [] });
  assert.deepEqual(migrationOrder("constructor" as MigrationTool, paths("a.sql")).order, [], "an inherited name is no tool");
  const poison: OrderFile[] = [
    { path: "" },
    { path: "/" },
    { path: "versions/ü.py", head: "revision = 'ñ'\ndown_revision = None\n" },
    { path: "versions/nul.py", head: "revision = '\u0000'\ndown_revision = '\uD800'\n" },
    { path: "versions/deep.py", head: `revision = 'deep'\ndown_revision = ${"(".repeat(100_000)}'a'${")".repeat(100_000)}\n` },
    { path: "versions/open.py", head: `revision = 'open'\ndown_revision = ${"[(".repeat(50_000)}` },
    { path: "versions/close.py", head: `revision = 'close'\ndown_revision = 'a'${"))]]}".repeat(1000)}\n` },
    { path: "versions/unterminated.py", head: "revision = 'abc\ndown_revision = \"\"\"never" },
    { path: "versions/eof.py", head: "revision =" },
    { path: "versions/ann.py", head: "revision:" },
    { path: "versions/proto.py", head: "revision = '__proto__'\ndown_revision = 'constructor'\ndepends_on = ('toString', 'hasOwnProperty')\n" },
    { path: "versions/cont.py", head: "revision = 'x' \\" },
    { path: "versions/esc.py", head: "revision = 'x\\" },
    { path: "versions/rb.py", head: "revision = rb'x'\ndown_revision = Rb'y' + B'z'\n" },
    { path: "app/migrations/0001_p.py", head: `class Migration(migrations.Migration):\n    dependencies = [${"(".repeat(10_000)}\n` },
    { path: "app/migrations/0002_q.py", head: "class Migration(migrations.Migration):\n    dependencies = [('__proto__', 'constructor'), ('app', '__proto__')]\n" },
    { path: "meta/_journal.json", head: '{"entries":[{"idx":0,"tag":"constructor"},{"idx":1,"tag":"../../etc/passwd"}],"__proto__":{"entries":1}}' },
    { path: "V1__é😀.sql" },
    { path: "R__😀.sql" },
    { path: "Migrations/x.cs", head: `[Migration("${"9".repeat(10_000)}")]` },
    { path: "migrations/1-x.ts", head: `export class X${"1".repeat(10_000)}y implements MigrationInterface {` },
    { path: `migrations/${"1".repeat(5000)}-Long.ts` },
  ];
  const tools: MigrationTool[] = ["flyway", "alembic", "django", "efcore", "drizzle", "prisma-migrate", "typeorm"];
  for (const t of tools) {
    const r = migrationOrder(t, poison);
    const all = new Set(poison.map((p) => p.path));
    for (const p of r.order) assert.ok(all.has(p), `${t}: ${p} is an input path`);
    for (const p of r.partly) assert.equal(typeof p.path, "string");
  }
  const a = run("alembic", poison);
  assert.ok(a.order.includes("versions/proto.py") && a.order.includes("versions/ü.py"), "prototype names and Unicode are ids like any other");
  assert.ok(a.partly.some((p) => p.path === "versions/proto.py" && p.why === "missing parent" && p.ref === "constructor"));
  assert.deepEqual(order("flyway", paths("V1__é😀.sql", "R__😀.sql", "R__z.sql")), ["V1__é😀.sql", "R__z.sql", "R__😀.sql"], "descriptions compare ordinally");
});

// @req CODE-28
test("only paths and identifier-like ids are kept: a secret in a header never reaches the result", () => {
  const r = run("alembic", [
    { path: "versions/a.py", head: 'revision = "a"\ndown_revision = "postgresql://app:hunter2@db/prod"\nsqlalchemy_url = "postgresql://app:hunter2@db/prod"\n' },
    { path: "versions/b.py", head: `revision = "b"\ndown_revision = "${"x".repeat(200)}"\n` },
  ]);
  assert.deepEqual(r.order, ["versions/a.py", "versions/b.py"]);
  assert.deepEqual(r.partly, [{ path: "versions/a.py", why: "missing parent" }, { path: "versions/b.py", why: "missing parent" }]);
  assert.doesNotMatch(JSON.stringify(r), /hunter2/);
  const d = run("drizzle", [{ path: "d/meta/_journal.json", head: JSON.stringify({ dbCredentials: { password: "hunter2" }, entries: [] }) }]);
  assert.doesNotMatch(JSON.stringify(d), /hunter2/);
  const tag = "postgresql://app:hunter2@db/prod";
  const t = run("drizzle", [{ path: "d/meta/_journal.json", head: JSON.stringify({ entries: [{ idx: 0, tag }, { idx: 1, tag }] }) }]);
  assert.deepEqual(t.partly, [{ path: "d/meta/_journal.json", why: "missing file" }, { path: "d/meta/_journal.json", why: "missing file" }], "a journal tag that isn't identifier-like is never kept");
  assert.doesNotMatch(JSON.stringify(t), /hunter2/);
});

// ---- Linear work ----

const size = (fs: OrderFile[]) => fs.reduce((a, f) => a + f.path.length + (f.head?.length ?? 0), 0);
const workOf = (tool: MigrationTool, fs: OrderFile[]) => {
  const work = { n: 0 };
  migrationOrder(tool, fs, { work });
  return work.n;
};

/** The linear-work budget: steps per input character (path and header together). */
const STEPS_PER_CHAR = 4;

// @req CODE-28
test("linear work: doubling the input at most doubles the steps, pathological inputs included, within the per-character budget", () => {
  const chain = (k: number) => Array.from({ length: 40 * k }, (_, i) => ({ path: `versions/${String(i).padStart(6, "0")}_m.py`, head: `revision = "r${i}"\ndown_revision = ${i ? `"r${i - 1}"` : "None"}\n` }));
  const units: [MigrationTool, string, (k: number) => OrderFile[]][] = [
    ["flyway", "many versions", (k) => Array.from({ length: 40 * k }, (_, i) => ({ path: `db/V${(i * 7919) % 100_000}.${i}__m.sql` }))],
    ["flyway", "many repeatables", (k) => Array.from({ length: 40 * k }, (_, i) => ({ path: `db/R__${(i * 7919) % 100_000}.sql` }))],
    ["flyway", "long version", (k) => [{ path: `V${"1.".repeat(200 * k)}1__x.sql` }, { path: `V${"1.".repeat(200 * k)}2__x.sql` }]],
    ["alembic", "a long chain", chain],
    ["alembic", "a reversed chain", (k) => chain(k).reverse()],
    ["alembic", "many roots", (k) => Array.from({ length: 40 * k }, (_, i) => ({ path: `versions/${(i * 7919) % 100_003}.py`, head: `revision = "r${i}"\ndown_revision = None\n` }))],
    ["alembic", "one wide merge", (k) => [...chain(k), { path: "versions/zz.py", head: `revision = "zz"\ndown_revision = (${Array.from({ length: 40 * k }, (_, i) => `"r${i}"`).join(", ")})\n` }]],
    ["alembic", "a long cycle", (k) => Array.from({ length: 40 * k }, (_, i) => ({ path: `versions/${i}.py`, head: `revision = "r${i}"\ndown_revision = "r${(i + 1) % (40 * k)}"\n` }))],
    ["alembic", "deep brackets", (k) => [{ path: "versions/d.py", head: `revision = "d"\ndown_revision = ${"(".repeat(200 * k)}"a"${")".repeat(200 * k)}\n` }]],
    ["alembic", "unclosed brackets", (k) => [{ path: "versions/d.py", head: `revision = "d"\ndown_revision = ${"[(".repeat(200 * k)}` }]],
    ["alembic", "unterminated strings", (k) => [{ path: "versions/d.py", head: "revision = 'x\n".repeat(100 * k) }]],
    ["alembic", "many statements", (k) => [{ path: "versions/d.py", head: "revision = 'a'; down_revision = None\n".repeat(100 * k) }]],
    ["alembic", "many missing parents", (k) => Array.from({ length: 40 * k }, (_, i) => ({ path: `versions/${i}.py`, head: `revision = "r${i}"\ndown_revision = "gone${i}"\n` }))],
    ["django", "many apps", (k) => Array.from({ length: 40 * k }, (_, i) => dj(`app${i % 7}`, `${String(i).padStart(4, "0")}_m`, i < 7 ? "[]" : `[("app${(i - 1) % 7}", "${String(i - 1).padStart(4, "0")}_m"), ("app${i % 7}", "__first__"), ("app${(i + 3) % 7}", "__latest__")]`))],
    ["django", "deep dependencies", (k) => [{ path: "a/migrations/0001_x.py", head: `class Migration(migrations.Migration):\n    dependencies = [${"(".repeat(200 * k)}\n` }]],
    ["efcore", "many migrations", (k) => Array.from({ length: 40 * k }, (_, i) => ({ path: `Migrations/${String(20240101000000 + ((i * 7919) % 100_000))}_M${i}.cs`, head: `[Migration("${20240101000000 + i}_M${i}")]` }))],
    ["efcore", "many attribute lookalikes", (k) => [{ path: "Migrations/x.cs", head: '[Migration("'.repeat(100 * k) }]],
    ["drizzle", "a long journal", (k) => {
      const n = 40 * k;
      const entries = Array.from({ length: n }, (_, i) => ({ idx: (i * 7919) % n, tag: `${String(i).padStart(4, "0")}_m` }));
      return [{ path: "drizzle/meta/_journal.json", head: JSON.stringify({ entries }) }, ...entries.map((e) => ({ path: `drizzle/${e.tag}.sql` }))];
    }],
    ["prisma-migrate", "many folders", (k) => Array.from({ length: 40 * k }, (_, i) => ({ path: `prisma/migrations/${20240101000000 + ((i * 7919) % 100_000)}_m${i}/migration.sql` }))],
    ["typeorm", "many classes", (k) => Array.from({ length: 40 * k }, (_, i) => ({ path: `migrations/M${i}.ts`, head: `export class M${1700000000000 + ((i * 7919) % 100_000)} implements MigrationInterface {` }))],
    ["typeorm", "long digit names", (k) => [{ path: `migrations/${"1".repeat(200 * k)}-x.ts`, head: `export class X${"1".repeat(200 * k)}x implements MigrationInterface {` }]],
  ];
  for (const [tool, what, make] of units) {
    const w1 = workOf(tool, make(10));
    const w2 = workOf(tool, make(20));
    assert.ok(w1 > 0, `${tool} ${what}: the counter passed in is counted`);
    assert.ok(w2 <= 2.2 * w1, `${tool} ${what}: ${w1} -> ${w2}`);
    assert.ok(w2 <= STEPS_PER_CHAR * size(make(20)), `${tool} ${what}: ${w2} steps for ${size(make(20))} chars`);
  }
});
