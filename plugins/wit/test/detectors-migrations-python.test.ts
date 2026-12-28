// The migrations-python family (CODE-25, plan §5 Detectors): the forward operations of a project's
// Alembic revisions (`op.*` in `upgrade()`, `batch_alter_table` blocks included) and Django migrations
// (`migrations.*` in a Migration's `operations`), read without running anything and keyed `create_table
// <t>`, `column <t>.<c>`, `add_column <t>.<c>`, `drop_column <t>.<c>`, `alter_column <t>.<c>`,
// `rename_column <t>.<c> -> <d>`, `rename_table <t> -> <u>`, `create_index <t>(<cols>)`, `fk <t>.<cols> ->
// <table>` and `drop_table <t>`. A rename is one operation, never a drop and an add; drops are marked
// destructive. Downgrades, docstrings, comments and strings give nothing, and RunPython, RunSQL,
// op.execute and names it can't read are "partly read", never an operation and never a drop. The
// detector is pure, linear and never throws, and keeps only names. Its accuracy is the sealed
// `migrations-python` corpus's, judged by the one gate (`build/accuracy.ts`).
import assert from "node:assert/strict";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { accuracyGate, type CorpusExpect, scoreCorpus } from "../build/accuracy.ts";
import { scanSource } from "../src/analyze/code/scan.ts";
import { type MigrationFile, pythonMigrations } from "../src/analyze/detectors/migrations-python.ts";

const CORPUS = join(import.meta.dirname, "corpus", "migrations-python");
const corpus = JSON.parse(readFileSync(join(CORPUS, "expect.json"), "utf8")) as CorpusExpect;
const fixtures = [...new Set([...corpus.positives, ...corpus.negatives].map((l) => l.fixture))].sort();

/** Every file under a fixture folder, as paths relative to it. */
function project(fixture: string): MigrationFile[] {
  const out: MigrationFile[] = [];
  const walk = (rel: string) => {
    for (const name of readdirSync(join(CORPUS, fixture, rel)).sort()) {
      const path = rel ? `${rel}/${name}` : name;
      if (statSync(join(CORPUS, fixture, path)).isDirectory()) walk(path);
      else out.push({ path, text: readFileSync(join(CORPUS, fixture, path), "utf8") });
    }
  };
  walk("");
  return out;
}

const files = (o: Record<string, string>): MigrationFile[] => Object.entries(o).map(([path, text]) => ({ path, text }));
const read = (o: Record<string, string>) => pythonMigrations(files(o));
const keys = (o: Record<string, string>) => read(o).ops.map((op) => op.key);
const ALEMBIC = "from alembic import op\nimport sqlalchemy as sa\n";
/** An Alembic revision whose `upgrade()` runs `lines`. */
const rev = (...lines: string[]) => `${ALEMBIC}\ndef upgrade():\n${lines.map((l) => `    ${l}`).join("\n")}\n`;
const alembic = (...lines: string[]) => keys({ "migrations/versions/1_a.py": rev(...lines) });
/** A Django migration whose `operations` are `ops`. */
const mig = (...ops: string[]) =>
  `from django.db import migrations, models\n\n\nclass Migration(migrations.Migration):\n    dependencies = []\n    operations = [\n${ops.map((o) => `        ${o},`).join("\n")}\n    ]\n`;
const django = (...ops: string[]) => keys({ "shop/migrations/0001_initial.py": mig(...ops) });
const partly = (o: Record<string, string>) => read(o).partly.map((p) => `${p.line} ${p.what}`);

// ---- Alembic --------------------------------------------------------------------------------------

// @req CODE-25
test("Alembic: create_table with its columns and foreign keys, add, drop, alter and rename column, rename table, create index, create foreign key and drop table", () => {
  assert.deepEqual(
    alembic(
      'op.create_table("users",',
      '    sa.Column("id", sa.Integer(), primary_key=True),',
      '    sa.Column("org_id", sa.Integer(), sa.ForeignKey("orgs.id", ondelete="CASCADE")),',
      '    sa.Column("email", sa.String(120)),',
      '    sa.ForeignKeyConstraint(["a", "b"], ["auth.pairs.a", "auth.pairs.b"]),',
      '    sa.PrimaryKeyConstraint("id"),',
      '    sa.UniqueConstraint("email"),',
      ")",
      'op.add_column("users", sa.Column("team_id", sa.Integer, sa.ForeignKey("teams.id")))',
      'op.drop_column("users", "legacy")',
      'op.alter_column("users", "name", new_column_name="full_name")',
      'op.alter_column("users", "email", nullable=False)',
      'op.rename_table("people", "persons")',
      'op.create_index("ix_users_email", "users", ["email", sa.text("lower(name)"), "not a name"], unique=True)',
      'op.create_foreign_key("fk_x", "users", "orgs", ["org_id"], ["id"])',
      "op.drop_table('old')",
    ),
    [
      "create_table users", "column users.id", "column users.org_id", "fk users.org_id -> orgs", "column users.email", "fk users.a,b -> auth.pairs",
      "add_column users.team_id", "fk users.team_id -> teams",
      "drop_column users.legacy", "rename_column users.name -> full_name", "alter_column users.email", "rename_table people -> persons",
      "create_index users(email,?,?)", "fk users.org_id -> orgs", "drop_table old",
    ],
  );
});

// @req CODE-25
test("Alembic: keyword arguments, schemas on the table and the referent, schema=None, bare and fully qualified Column, and implicit string concatenation", () => {
  assert.deepEqual(
    keys({
      "alembic/versions/2_b.py": [
        "from alembic import op",
        "import sqlalchemy",
        "from sqlalchemy import Column, Integer",
        "def upgrade() -> None:",
        '    op.create_table(table_name="t", schema="s")',
        '    op.add_column(table_name="t", column=Column("c", Integer), schema="s")',
        '    op.drop_column(table_name="t", column_name="c", schema="s")',
        '    op.alter_column(table_name="t", column_name="c", new_column_name="d", schema="s")',
        '    op.rename_table(old_table_name="t", new_table_name="u", schema="s")',
        '    op.create_index(index_name="ix", table_name="u", columns=["d"], schema="s")',
        '    op.create_foreign_key(constraint_name="fk", source_table="u", referent_table="r", local_cols=["d"], remote_cols=["id"], source_schema="s", referent_schema="p")',
        '    op.drop_table(table_name="u", schema="s")',
        '    op.create_table("v", sqlalchemy.Column("x", Integer), schema=None)',
        '    op.add_column("v", sqlalchemy.Column("y" "z", Integer, sqlalchemy.ForeignKeyConstraint(columns=["q"], refcolumns=["w.id"])))',
        '    op.create_table("w", Column("q", Integer), sqlalchemy.ForeignKeyConstraint(columns=["q"], refcolumns=["v.x"]))',
      ].join("\n"),
    }),
    [
      "create_table s.t", "add_column s.t.c", "drop_column s.t.c", "rename_column s.t.c -> d", "rename_table s.t -> u", "create_index s.u(d)",
      "fk s.u.d -> p.r", "drop_table s.u", "create_table v", "column v.x", "add_column v.yz", "create_table w", "column w.q", "fk w.q -> v",
    ],
  );
});

// @req CODE-25
test("Alembic: a batch_alter_table block's operations name its table, through the alias its with names, inside that block only", () => {
  const o = {
    "migrations/versions/3_c.py": rev(
      'with op.batch_alter_table("users", schema="auth") as batch_op:',
      '    batch_op.add_column(sa.Column("bio", sa.Text()))',
      '    batch_op.drop_column("legacy")',
      '    batch_op.alter_column("name", new_column_name="full_name")',
      '    batch_op.alter_column("email", type_=sa.String(320))',
      '    batch_op.create_index(batch_op.f("ix_users_bio"), ["bio"])',
      '    batch_op.create_foreign_key("fk", "orgs", ["org_id"], ["id"], referent_schema="core")',
      '    batch_op.drop_index("ix_old")',
      "    batch_op.execute(\"UPDATE users SET bio = ''\")",
      'with op.batch_alter_table("teams", recreate="always") as b, open("x") as f:',
      '    b.add_column(sa.Column("x", sa.Integer))',
      "with op.batch_alter_table(TABLE) as batch_op:",
      '    batch_op.add_column(sa.Column("y", sa.Integer))',
      'with op.batch_alter_table("orgs"):',
      '    batch_op.drop_column("z")',
      'op.batch_alter_table("lone").add_column(sa.Column("w", sa.Integer))',
    ),
  };
  assert.deepEqual(keys(o), [
    "add_column auth.users.bio", "drop_column auth.users.legacy", "rename_column auth.users.name -> full_name", "alter_column auth.users.email",
    "create_index auth.users(bio)", "fk auth.users.org_id -> core.orgs", "add_column teams.x",
  ]);
  // Line 13 is the execute and 17 the add_column on a table it can't read; line 19's alias is no longer bound.
  assert.deepEqual(partly(o), ["13 execute", "17 add_column"]);
});

// @req CODE-25
test("Alembic: only upgrade() and upgrade_<engine>() at the top level are read, through the name op is imported as", () => {
  assert.deepEqual(
    keys({
      "versions/4_d.py": [
        '"""Docstring: op.drop_table("doc")"""',
        "from alembic import context, op as alembic_op",
        "import sqlalchemy as sa",
        '# alembic_op.drop_table("comment")',
        'T = "consts"',
        "def downgrade():",
        '    alembic_op.drop_table("down")',
        "def helper():",
        '    alembic_op.drop_table("helper")',
        "class K:",
        "    def upgrade(self):",
        '        alembic_op.drop_table("method")',
        "def upgrade_engine1():",
        '    alembic_op.create_table(T, sa.Column("id", sa.Integer))',
        "    s = 'alembic_op.drop_table(\"string\")'",
        '    op.drop_table("not_the_receiver")',
        '    x.alembic_op.drop_table("attribute")',
        '    alembic_op.drop_table',
        '    alembic_op.f("ix")',
        "    def inner():",
        '        alembic_op.add_column("t", sa.Column("inner", sa.Integer))',
        'def upgrade(): alembic_op.drop_table("inline")',
        "def upgraded():",
        '    alembic_op.drop_table("upgraded")',
        "async def upgrade_async():",
        '    alembic_op.drop_table("async")',
      ].join("\n"),
      "scripts/no_import.py": 'import sqlalchemy as sa\nop = None\ndef upgrade():\n    op.drop_table("x")\n',
      "scripts/local_import.py": 'def upgrade():\n    from alembic import op\n    op.drop_table("y")\n',
      "scripts/other.py": 'from alembic.command import upgrade\nfrom alembic import context\ndef upgrade():\n    op.drop_table("z")\n',
      "migrations/script.py.mako": rev('op.drop_table("mako")'),
      "migrations/notes.txt": rev('op.drop_table("txt")'),
    }),
    ["create_table consts", "column consts.id", "add_column t.inner", "drop_table inline"],
  );
});

// @req CODE-25
test("Alembic: a name from a module-level string constant is read, and a loop variable, f-string, call, URL or missing argument is partly read, never an operation", () => {
  const o = {
    "versions/5_e.py": [
      ALEMBIC.trimEnd(), // lines 1-2
      'NAMES = ("a", "b")',
      'URL = "postgres://u:hunter2@h/db"',
      'EVENTS: str = "events"',
      "def upgrade():",
      "    for t in NAMES:",
      '        op.add_column(t, sa.Column("deleted_at", sa.DateTime()))',
      '    op.drop_table(f"events_{year}")',
      "    op.drop_table(URL)",
      '    op.create_table(EVENTS, sa.Column(name_var, sa.Integer), sa.Column("ok", sa.Integer), sa.Column(sa.Integer))',
      '    op.execute("DROP TABLE users")',
      '    op.create_index("ix", EVENTS, COLS)',
      '    op.create_index("ix2", EVENTS, [])',
      '    op.drop_index("ix_t")',
      '    op.create_unique_constraint("uq", "t", ["ok"])',
      "    op.bulk_insert(tbl, [{'a': 1}])",
      '    op.alter_column(EVENTS, "ok", new_column_name=NEW)',
      "    op.drop_table()",
      '    op.drop_table("t", schema=SCHEMA)',
      '    op.create_foreign_key("fk", EVENTS, other, ["ok"], ["id"])',
      '    op.add_column("t", sa.Column("c", sa.Integer, sa.ForeignKey(users.c.id)))',
      '    op.add_column("t", column)',
      "    op.rename_table('a', b'c')",
      '    op.drop_column("t", "a b")',
    ].join("\n"),
  };
  assert.deepEqual(keys(o), ["create_table events", "column events.ok", "add_column t.c"]);
  assert.deepEqual(partly(o), [
    "8 add_column", "9 drop_table", "10 drop_table", "11 create_table", "11 create_table", "12 execute", "13 create_index", "14 create_index",
    "18 alter_column", "19 drop_table", "20 drop_table", "21 create_foreign_key", "23 add_column", "24 rename_table", "25 drop_column",
  ]);
});

// ---- Django ---------------------------------------------------------------------------------------

// @req CODE-25
test("Django: CreateModel, AddField, AlterField, RenameField, RemoveField, AddIndex, RenameModel and DeleteModel across a project's migrations, in path order", () => {
  assert.deepEqual(
    keys({
      "shop/migrations/__init__.py": "",
      "shop/migrations/0001_initial.py": mig(
        'migrations.CreateModel(name="Category", fields=[("id", models.BigAutoField(primary_key=True)), ("name", models.CharField(max_length=10)), ("parent", models.ForeignKey(null=True, on_delete=models.CASCADE, to="shop.category"))])',
        'migrations.CreateModel(name="Product", fields=[("id", models.AutoField(primary_key=True)), ("category", models.ForeignKey(on_delete=models.CASCADE, to="shop.Category")), ("owner", models.ForeignKey(on_delete=models.CASCADE, to=settings.AUTH_USER_MODEL)), ("tags", models.ManyToManyField(to="shop.tag")), ("sku", models.CharField(db_column="SKU", max_length=8))], options={"indexes": [models.Index(fields=["sku", "-category"], name="i")]})',
      ),
      "shop/migrations/0002_more.py": mig(
        'migrations.AddField(model_name="product", name="price", field=models.DecimalField(max_digits=5, decimal_places=2))',
        'migrations.AddField(model_name="product", name="maker", field=models.ForeignKey(on_delete=models.CASCADE, to="zoo.maker"))',
        'migrations.AlterField(model_name="product", name="price", field=models.DecimalField(max_digits=9, decimal_places=2))',
        'migrations.RenameField(model_name="product", old_name="category", new_name="kind")',
        'migrations.RenameField(model_name="product", old_name="sku", new_name="code")',
        'migrations.RemoveField(model_name="product", name="price")',
        'migrations.RemoveField(model_name="product", name="tags")',
        'migrations.AddIndex(model_name="product", index=models.Index(fields=["kind", "code"], name="j"))',
        'migrations.RenameModel(old_name="Category", new_name="Kind")',
        'migrations.DeleteModel(name="Kind")',
      ),
      // Sorted after shop, yet its explicit table is known when shop's foreign key names it.
      "zoo/migrations/0001_initial.py": mig('migrations.CreateModel(name="Maker", fields=[("id", models.AutoField(primary_key=True))], options={"db_table": "makers"})'),
    }),
    [
      "create_table shop_category", "column shop_category.id", "column shop_category.name", "column shop_category.parent_id", "fk shop_category.parent_id -> shop_category",
      "create_table shop_product", "column shop_product.id", "column shop_product.category_id", "fk shop_product.category_id -> shop_category", "column shop_product.owner_id",
      "create_table shop_product_tags", "column shop_product.SKU", "create_index shop_product(SKU,category_id)",
      "add_column shop_product.price", "add_column shop_product.maker_id", "fk shop_product.maker_id -> makers", "alter_column shop_product.price",
      "rename_column shop_product.category_id -> kind_id", "drop_column shop_product.price", "drop_table shop_product_tags", "create_index shop_product(kind_id,SKU)",
      "rename_table shop_category -> shop_kind", "drop_table shop_kind",
      "create_table makers", "column makers.id",
    ],
  );
});

// @req CODE-25
test("Django tables: db_table, AlterModelTable, a RenameModel that keeps an explicit table, join tables with through and db_table, and RenameField of a join", () => {
  assert.deepEqual(
    django(
      'migrations.CreateModel(name="Tag", fields=[("id", models.AutoField(primary_key=True))], options={"db_table": "TAGS"})',
      'migrations.CreateModel(name="Post", fields=[("id", models.AutoField(primary_key=True)), ("tags", models.ManyToManyField(to="shop.tag")), ("labels", models.ManyToManyField(db_table="POST_LABELS", to="shop.tag")), ("links", models.ManyToManyField(through="shop.Link", to="shop.tag")), ("author", models.ForeignKey("self", models.CASCADE)), ("editor", models.ForeignKey("Tag", models.CASCADE))])',
      'migrations.RenameModel(old_name="Tag", new_name="Label")',
      'migrations.AddField(model_name="label", name="word", field=models.CharField(max_length=9))',
      'migrations.AlterModelTable(name="label", table="labels")',
      'migrations.AlterModelTable(name="post", table=None)',
      'migrations.AlterModelTable(name="post", table="posts")',
      'migrations.AlterModelTable(name="post", table="posts")',
      'migrations.RenameField(model_name="post", old_name="tags", new_name="topics")',
      'migrations.RenameField(model_name="post", old_name="labels", new_name="marks")',
      'migrations.RenameField(model_name="post", old_name="links", new_name="refs")',
      'migrations.RemoveField(model_name="post", name="topics")',
      'migrations.RemoveField(model_name="post", name="marks")',
      'migrations.RemoveField(model_name="post", name="refs")',
      'migrations.RenameModel(old_name="Post", new_name="Article")',
      'migrations.DeleteModel(name="Article")',
      'migrations.AlterModelTable(name="label", table=None)',
    ),
    [
      "create_table TAGS", "column TAGS.id",
      "create_table shop_post", "column shop_post.id", "create_table shop_post_tags", "create_table POST_LABELS",
      "column shop_post.author_id", "fk shop_post.author_id -> shop_post", "column shop_post.editor_id", "fk shop_post.editor_id -> TAGS",
      "add_column TAGS.word", "rename_table TAGS -> labels", "rename_table shop_post -> posts",
      "rename_table posts_tags -> posts_topics", "drop_table posts_topics", "drop_table POST_LABELS",
      "drop_table posts", "rename_table labels -> shop_label",
    ],
  );
});

// @req CODE-25
test("Django: proxy and unmanaged models, SeparateDatabaseAndState, positional arguments, unknown models and fields, and an app at the project's root", () => {
  assert.deepEqual(
    django(
      'migrations.CreateModel(name="Stats", fields=[("id", models.IntegerField(primary_key=True))], options={"managed": False, "db_table": "stats_view"})',
      'migrations.CreateModel(name="Pub", fields=[], options={"proxy": True}, bases=("shop.post",))',
      'migrations.AddField(model_name="stats", name="views", field=models.IntegerField())',
      'migrations.RemoveField(model_name="stats", name="id")',
      'migrations.AlterField(model_name="pub", name="x", field=models.IntegerField())',
      'migrations.RenameField(model_name="stats", old_name="views", new_name="hits")',
      'migrations.AddIndex(model_name="stats", index=models.Index(fields=["hits"], name="s"))',
      'migrations.RenameModel("Pub", "Published")',
      'migrations.DeleteModel(name="Published")',
      'migrations.DeleteModel(name="stats")',
      'migrations.SeparateDatabaseAndState(state_operations=[migrations.CreateModel(name="Ghost", fields=[("id", models.AutoField(primary_key=True))])], database_operations=[migrations.AddField("user", "nick", models.CharField(max_length=9))])',
      'migrations.SeparateDatabaseAndState([migrations.DeleteModel("Gone")])',
      'migrations.CreateModel("Note", [("id", models.AutoField(primary_key=True)), ("by", models.ForeignKey("auth.User", models.CASCADE))])',
      'migrations.RemoveField("user", "legacy")',
      'migrations.RenameField("user", "nick", "handle")',
      'migrations.RenameField("user", "unknown", "known")',
      'migrations.AlterField("note", "by", models.ForeignKey("auth.User", models.SET_NULL, null=True))',
      'migrations.AddIndex("note", models.Index(models.F("by"), "id", fields=["by"], name="n"))',
    ),
    [
      "add_column shop_user.nick", "drop_table shop_gone",
      "create_table shop_note", "column shop_note.id", "column shop_note.by_id", "fk shop_note.by_id -> auth_user",
      "drop_column shop_user.legacy", "rename_column shop_user.nick -> handle", "rename_column shop_user.unknown -> known", "alter_column shop_note.by_id",
      "create_index shop_note(by_id,?,?)",
    ],
  );
  assert.deepEqual(keys({ "migrations/0001_initial.py": mig('migrations.CreateModel(name="Post", fields=[("id", models.AutoField(primary_key=True))])') }), [
    "create_table post", "column post.id",
  ]);
  assert.deepEqual(keys({ "src\\apps\\crm\\migrations\\0001_initial.py": mig('migrations.DeleteModel(name="Lead")') }), ["drop_table crm_lead"]);
});

// @req CODE-25
test("Django: RunPython and RunSQL are partly read, as are names, tables and fields it can't read (and a model whose table became unreadable), and other operations give nothing", () => {
  const o = {
    "shop/migrations/0001_initial.py": mig(
      "migrations.RunPython(forwards, migrations.RunPython.noop)", // line 7
      'migrations.RunSQL("DROP TABLE shop_post", reverse_sql="")',
      "migrations.CreateModel(name=NAME, fields=[])",
      'migrations.CreateModel(name="T", fields=[], options={"db_table": TABLE})',
      'migrations.AddField(model_name="t", name="x", field=models.IntegerField())',
      'migrations.CreateModel(name="U", fields=[(name, models.IntegerField()), ("ok", models.IntegerField()), ("bad", models.IntegerField(db_column="a b")), ("odd", field)])',
      'migrations.AddIndex(model_name="u", index=models.Index(name="empty"))',
      'migrations.AddIndex(model_name="u", index=idx)',
      'migrations.AlterUniqueTogether(name="u", unique_together={("ok",)})',
      'migrations.AddConstraint(model_name="u", constraint=models.UniqueConstraint(fields=["ok"], name="q"))',
      'migrations.RemoveIndex(model_name="u", name="q")',
      'migrations.AlterModelOptions(name="u", options={})',
      "migrations.RenameField(model_name=\"u\", old_name='ok', new_name=f\"{x}\")",
      "migrations.RemoveField()",
      'migrations.SeparateDatabaseAndState(database_operations=ops)',
      "make_op()",
      'migrations.AlterModelTable(name="u", table="a b")',
      'migrations.DeleteModel(name="u")',
    ),
  };
  assert.deepEqual(keys(o), ["create_table shop_u", "column shop_u.ok"]);
  assert.deepEqual(partly(o), [
    "7 RunPython", "8 RunSQL", "9 CreateModel", "10 CreateModel", "11 AddField", "12 CreateModel", "12 CreateModel", "12 CreateModel", "13 AddIndex", "14 AddIndex",
    "19 RenameField", "20 RemoveField", "21 SeparateDatabaseAndState", "23 AlterModelTable", "24 DeleteModel",
  ]);
});

// @req CODE-25
test("Django: only a top-level Migration class's operations list, in a file under migrations/ that imports django's migrations (by any alias), is read", () => {
  const op = 'migrations.DeleteModel(name="Gone")';
  assert.deepEqual(
    keys({
      "shop/models.py": mig(op),
      "shop/operations.py": mig(op),
      "shop/migrations.py": mig(op),
      "shop/migrations/0002_no_import.py": mig(op).replace("from django.db import migrations, models", "import migrations"),
      "shop/migrations/0003_other_class.py": mig(op).replace("class Migration(migrations.Migration)", "class Helper(object)"),
      "shop/migrations/0004_extras.py": [
        "from django.db import migrations",
        "extra = [migrations.DeleteModel(name='Extra')]",
        "class Migration(migrations.Migration):",
        '    """migrations.DeleteModel(name="Doc")"""',
        "    replaces = [('shop', '0001_initial')]",
        "    dependencies = [('shop', '0003_other_class')]",
        "    # operations = [migrations.DeleteModel(name='Comment')]",
        "    initial = True; operations = [migrations.DeleteModel(name='Semi'), 'migrations.DeleteModel(name=\"Str\")', models.DeleteModel(name='NotMigrations'), migrations]",
        "    def describe(self):",
        "        operations = [migrations.DeleteModel(name='Method')]",
        "        return operations",
        "    class Meta:",
        "        operations = [migrations.DeleteModel(name='Nested')]",
        "operations = [migrations.DeleteModel(name='TopLevel')]",
        "def make():",
        "    class Migration(migrations.Migration):",
        "        operations = [migrations.DeleteModel(name='Inner')]",
      ].join("\n"),
      "shop/migrations/0005_base.py": "from django.db import migrations as m\nfrom django.db.migrations import Migration\nclass Migration(Migration):\n    operations = [m.DeleteModel(name='Aliased')]\n",
      "shop/migrations/0006_inline.py": "from django.db import migrations\nclass Migration(migrations.Migration): operations = [migrations.DeleteModel('Inline')]\n",
      "shop/migrations/0007_bad.py": "from django.db import migrations\nclass Migration(migrations.Migration):\n    operations = migrations\n    operations = []\n",
      "shop/migrations/README.md": mig(op),
    }),
    ["drop_table shop_semi", "drop_table shop_aliased", "drop_table shop_inline"],
  );
});

// @req CODE-25
test("each operation says its kind, framework, table, columns, target, file, line and whether it is destructive", () => {
  const out = read({
    "a/versions/1_x.py": rev('op.drop_table("t")', 'op.create_index("i", "t", ["a"])', 'op.alter_column("t", "a", new_column_name="b")'),
    "app/migrations/0001_initial.py": mig(
      'migrations.CreateModel(name="P", fields=[("id", models.AutoField(primary_key=True)), ("q", models.ForeignKey(to="app.p", on_delete=models.CASCADE))])',
      'migrations.RemoveField(model_name="p", name="q")',
      'migrations.RenameModel(old_name="P", new_name="R")',
    ),
  });
  assert.deepEqual(out.ops, [
    { op: "drop_table", framework: "alembic", table: "t", destructive: true, file: "a/versions/1_x.py", line: 5, key: "drop_table t" },
    { op: "create_index", framework: "alembic", table: "t", columns: ["a"], destructive: false, file: "a/versions/1_x.py", line: 6, key: "create_index t(a)" },
    { op: "rename_column", framework: "alembic", table: "t", column: "a", to: "b", destructive: false, file: "a/versions/1_x.py", line: 7, key: "rename_column t.a -> b" },
    { op: "create_table", framework: "django", table: "app_p", destructive: false, file: "app/migrations/0001_initial.py", line: 7, key: "create_table app_p" },
    { op: "column", framework: "django", table: "app_p", column: "id", destructive: false, file: "app/migrations/0001_initial.py", line: 7, key: "column app_p.id" },
    { op: "column", framework: "django", table: "app_p", column: "q_id", destructive: false, file: "app/migrations/0001_initial.py", line: 7, key: "column app_p.q_id" },
    { op: "fk", framework: "django", table: "app_p", columns: ["q_id"], target: "app_p", destructive: false, file: "app/migrations/0001_initial.py", line: 7, key: "fk app_p.q_id -> app_p" },
    { op: "drop_column", framework: "django", table: "app_p", column: "q_id", destructive: true, file: "app/migrations/0001_initial.py", line: 8, key: "drop_column app_p.q_id" },
    { op: "rename_table", framework: "django", table: "app_p", to: "app_r", destructive: false, file: "app/migrations/0001_initial.py", line: 9, key: "rename_table app_p -> app_r" },
  ]);
  assert.deepEqual(out.partly, []);
  assert.deepEqual(pythonMigrations([]), { ops: [], partly: [] });
  assert.deepEqual(pythonMigrations(undefined as unknown as MigrationFile[]), { ops: [], partly: [] });
  assert.deepEqual(pythonMigrations([{ path: "a/versions/1.py", text: undefined as unknown as string }, null as unknown as MigrationFile, { path: 7 as unknown as string, text: rev('op.drop_table("t")') }]), { ops: [], partly: [] });
});

// @req CODE-25
test("edge shapes: raw and triple-quoted names, empty and unreadable lists, references that name no table, options it can't read, unreadable join tables and columns, and files of one path", () => {
  const alembicEdge = rev(
    "op.drop_table(r\"raw\", schema=u'''s''')",
    'op.create_foreign_key("fk", "t", "r", [], ["id"])',
    'op.create_foreign_key("fk", "t", "r", ["a", VAR], ["id"])',
    'op.add_column("t", sa.Column("c", sa.ForeignKey("users")))',
    'op.add_column("t", sa.Column("d", sa.ForeignKey("a b.id")))',
    'op.create_table("u", sa.ForeignKeyConstraint(["a"], []), sa.ForeignKeyConstraint(["b"]))',
  );
  assert.deepEqual(keys({ "v/1.py": alembicEdge }), ["drop_table s.raw", "add_column t.c", "add_column t.d", "create_table u"]);
  assert.deepEqual(partly({ "v/1.py": alembicEdge }), ["6 create_foreign_key", "7 create_foreign_key"]);
  // Two files of one path are both read, in the order given.
  const twice = pythonMigrations([{ path: "v/1.py", text: rev('op.drop_table("x")') }, { path: "v/1.py", text: rev('op.drop_table("y")') }]);
  assert.deepEqual(twice.ops.map((op) => op.key), ["drop_table x", "drop_table y"]);

  const o = {
    "shop/migrations/0001_initial.py": mig(
      'migrations.SeparateDatabaseAndState(state_operations=[migrations.DeleteModel("Ghost")])',
      'migrations.CreateModel(name="A", fields=[("id", models.AutoField(primary_key=True)), ("tags", models.ManyToManyField(to="shop.b", db_table=JOIN)), ("more", models.ManyToManyField(to="shop.b", db_table=JOIN2)), ("free", models.ManyToManyField(to="shop.b")), ("via", models.ManyToManyField(to="shop.b", through="shop.C")), ("code", models.CharField(db_column=COL))], options={**BASE, KEY: 1, "lonely", "db_table": None, "indexes": IDX})',
      'migrations.AlterField(model_name="a", name="free", field=models.ManyToManyField(to="shop.b"))',
      'migrations.AlterField(model_name="a", name="code", field=models.CharField(db_column=COL))',
      'migrations.AddIndex(model_name="a", index=models.Index(fields=["code", f"x", NAME, "-id", "other"], name="i"))',
      'migrations.AddField(model_name="a", name="x", field=FIELD)',
      'migrations.RemoveField(model_name="a", name="code")',
      'migrations.RemoveField(model_name="a", name="tags")',
      'migrations.DeleteModel(name="A")',
      'migrations.CreateModel(name="V", fields=FIELDS, options={"indexes": [idx]})',
      'migrations.CreateModel(name="W", fields=[], options={"db_table": TBL})',
      'migrations.RemoveField(model_name="w", name="x")',
      'migrations.RenameField(model_name="w", old_name="x", new_name="y")',
      'migrations.RenameModel(old_name=OLD, new_name="Z")',
      'migrations.AlterModelTable(name=NAME, table="t")',
      'migrations.CreateModel(name="U", fields=[], options={"managed": False})',
      'migrations.AlterModelTable(name="u", table="u2")',
      "migrations.DeleteModel(name=NAME)",
      'migrations.AddIndex(model_name=NAME, index=models.Index(fields=["a"], name="k"))',
      'migrations.AddField(model_name="v", name="r", field=models.ForeignKey(to="a b", on_delete=models.CASCADE))',
      'migrations.AddField(model_name="v", name="s", field=models.ForeignKey(to="x.y.z", on_delete=models.CASCADE))',
      'migrations.CreateModel(name="E")',
      'migrations.AddField(model_name="e", name=NAME, field=models.IntegerField())',
    ),
    "migrations/0001_initial.py": mig('migrations.AddField(model_name="post", name="author", field=models.ForeignKey(to="Author", on_delete=models.CASCADE))'),
  };
  assert.deepEqual(keys(o), [
    "add_column post.author_id", "fk post.author_id -> author",
    "create_table shop_a", "column shop_a.id", "create_table shop_a_free", "create_index shop_a(?,?,?,id,other)", "drop_table shop_a", "drop_table shop_a_free",
    "create_table shop_v", "add_column shop_v.r_id", "add_column shop_v.s_id", "create_table shop_e",
  ]);
  assert.deepEqual(partly(o), [
    "8 CreateModel", "8 CreateModel", "8 CreateModel", "10 AlterField", "12 AddField", "13 RemoveField", "14 RemoveField", "15 DeleteModel",
    "16 CreateModel", "16 CreateModel", "17 CreateModel", "18 RemoveField", "19 RenameField", "20 RenameModel", "21 AlterModelTable", "24 DeleteModel", "25 AddIndex", "29 AddField",
  ]);
});

// ---- hostile inputs -------------------------------------------------------------------------------

// @req CODE-25
test("poisoned and Unicode inputs: prototype names and non-Latin names are text, a name with a control or bidi character is partly read, and nothing throws", () => {
  const o = {
    "__proto__/migrations/0001_initial.py": mig(
      'migrations.CreateModel(name="constructor", fields=[("__proto__", models.IntegerField()), ("toString", models.ForeignKey(to="__proto__.hasOwnProperty", on_delete=models.CASCADE))])',
      'migrations.CreateModel(name="Größe", fields=[("名前", models.CharField(max_length=9)), ("evil", models.CharField(db_column="a\u202eb")), ("nul", models.CharField(db_column="a\\0b"))])',
    ),
    "versions/1_x.py": rev('op.create_table("hasOwnProperty", sa.Column("__proto__", sa.Integer), sa.Column("valueOf", sa.Integer, sa.ForeignKey("constructor.id")))', 'op.add_column("表", sa.Column("列", sa.Integer))'),
  };
  assert.deepEqual(keys(o), [
    "create_table __proto___constructor", "column __proto___constructor.__proto__", "column __proto___constructor.toString_id", "fk __proto___constructor.toString_id -> __proto___hasownproperty",
    "create_table __proto___größe", "column __proto___größe.名前",
    "create_table hasOwnProperty", "column hasOwnProperty.__proto__", "column hasOwnProperty.valueOf", "fk hasOwnProperty.valueOf -> constructor", "add_column 表.列",
  ]);
  assert.deepEqual(partly(o), ["8 CreateModel", "8 CreateModel"]);
  assert.equal(({} as Record<string, unknown>).toString_id, undefined);
  // An unclosed bracket: what was read before the fault is kept. An unclosed string ends at its line, so
  // its call is never read and the next one is.
  assert.deepEqual(alembic('op.drop_table("a")', 'op.create_table("b", sa.Column("c", sa.Integer)'), ["drop_table a"]);
  assert.deepEqual(alembic('op.drop_table("a', 'op.drop_table("b")'), ["drop_table b"]);
  assert.deepEqual(django('migrations.DeleteModel(name="a")', 'migrations.CreateModel(name="b", fields=['), ["drop_table shop_a"]);

  // Random damage to real fixtures, and random bytes: the detector always answers.
  const all = fixtures.flatMap((f) => project(f));
  let seed = 25;
  const rnd = () => ((seed = (seed * 1103515245 + 12345) % 2 ** 31) / 2 ** 31);
  const alphabet = " \n\t\\@(){}[],;:=\"'`.#<>\u00e9\ud83d\u202e";
  for (let n = 0; n < 300; n++) {
    const { path, text } = all[Math.floor(rnd() * all.length)]!;
    const at = Math.floor(rnd() * text.length);
    const cut = text.slice(at, at + Math.floor(rnd() * 600));
    const noise = Array.from({ length: 60 }, () => alphabet[Math.floor(rnd() * alphabet.length)]).join("");
    for (const t of [cut, noise, cut + noise, noise + cut, text.slice(0, at) + noise + text.slice(at), text.slice(0, at)]) {
      const r = pythonMigrations([{ path, text: t }]);
      for (const op of r.ops) assert.match(op.key, /^(create_table|column|add_column|drop_column|alter_column|rename_column|rename_table|create_index|fk|drop_table) /);
    }
  }
});

// @req CODE-25
test("only names are kept: a planted secret in SQL, a default, a URL, help text, a setting or a comment is never returned", () => {
  const secrets = ["hunter2", "sk_live_51Hx", "AKIAIOSFODNN7EXAMPLE", "ghp_planted", "xoxb-planted"];
  const out = read({
    "versions/1_x.py": rev(
      'op.execute("ALTER USER app WITH PASSWORD \'hunter2\'")',
      'op.add_column("keys", sa.Column("secret", sa.String(), server_default="sk_live_51Hx"))  # ghp_planted',
      'op.create_table("postgres://admin:hunter2@db/x", sa.Column("id", sa.Integer))',
      'op.alter_column("keys", "secret", server_default=sa.text("\'AKIAIOSFODNN7EXAMPLE\'"))',
    ),
    "acct/migrations/0001_initial.py": mig(
      'migrations.CreateModel(name="Account", fields=[("token", models.CharField(default="xoxb-planted", help_text="hunter2", max_length=9))], options={"db_table": os.environ.get("T", "sk_live_51Hx")})',
      'migrations.AddField(model_name="key", name="k", field=models.CharField(default="AKIAIOSFODNN7EXAMPLE", db_column="postgres://u:hunter2@h"))',
      'migrations.RunSQL("ALTER ROLE app PASSWORD \'hunter2\'")',
    ),
  });
  assert.deepEqual(out.ops.map((o) => o.key), ["add_column keys.secret", "alter_column keys.secret"]);
  const all = JSON.stringify(out);
  for (const s of secrets) assert.ok(!all.includes(s), s);
});

// @req CODE-25
test("never throws: brackets nested 100,000 deep, SeparateDatabaseAndState nested 10,000 deep, and 150,000 operations, columns or files", () => {
  const deep = "(".repeat(100_000) + ")".repeat(100_000);
  assert.deepEqual(alembic(`x = ${deep}`, 'op.drop_table("t")'), ["drop_table t"]);
  assert.deepEqual(alembic(`op.drop_table(${deep})`, 'op.drop_table("u")'), ["drop_table u"]);
  const nested = "migrations.SeparateDatabaseAndState(database_operations=[".repeat(10_000) + 'migrations.DeleteModel("x")' + "])".repeat(10_000);
  assert.deepEqual(django(nested, 'migrations.DeleteModel("y")'), ["drop_table shop_y"]);
  const n = 150_000;
  const many = read({ "versions/1_x.py": rev(`op.create_table("t", ${Array.from({ length: n }, (_, i) => `sa.Column("c${i}", sa.Integer)`).join(", ")})`) });
  assert.equal(many.ops.length, n + 1);
  const ops = django(Array.from({ length: n }, (_, i) => `migrations.DeleteModel("m${i}")`).join(",\n        "));
  assert.equal(ops.length, n);
  const lots = pythonMigrations(Array.from({ length: n }, (_, i) => ({ path: `v/${i}.py`, text: i === n - 1 ? rev('op.drop_table("last")') : "" })));
  assert.deepEqual(lots.ops.map((o) => o.key), ["drop_table last"]);
});

// @req CODE-25
test("a Migration that is the file's last statement and ends its operations with a semicolon is read, and a top-level operations list after it is not", () => {
  const head = "from django.db import migrations\n\n\nclass Migration(migrations.Migration):";
  assert.deepEqual(keys({ "shop/migrations/0001_a.py": `${head}\n    operations = [migrations.DeleteModel("x")];` }), ["drop_table shop_x"]);
  assert.deepEqual(keys({ "shop/migrations/0001_a.py": `${head}\n    operations = [migrations.DeleteModel("x")];\n` }), ["drop_table shop_x"]);
  assert.deepEqual(keys({ "shop/migrations/0001_a.py": `${head} operations = [migrations.DeleteModel("x")];` }), ["drop_table shop_x"]);
  assert.deepEqual(keys({ "shop/migrations/0001_a.py": `${head}\n    operations = [migrations.DeleteModel("x")];\noperations = [migrations.DeleteModel("y")]\n` }), ["drop_table shop_x"]);
});

// @req CODE-25
test("an identifier named like an Object.prototype member (constructor, toString, valueOf, __proto__) is a name, never a bracket, so its call is still read", () => {
  for (const word of ["constructor", "toString", "valueOf", "__proto__", "hasOwnProperty"]) {
    assert.deepEqual(alembic(`op.add_column("t", sa.Column("c", sa.Integer, default=x.${word}))`, 'op.drop_table("u")'), ["add_column t.c", "drop_table u"], word);
    assert.deepEqual(alembic(`op.add_column("t", sa.Column("c", sa.Integer, default=${word}))`), ["add_column t.c"], word);
    assert.deepEqual(django(`migrations.AddField("m", "f", models.IntegerField(default=${word}))`), ["add_column shop_m.f"], word);
  }
});

// ---- linear work ----------------------------------------------------------------------------------

// @req CODE-25
test("linear time: many batch_alter_table aliases opened on one line, then many calls on the first, are read in linear time", () => {
  // Step counts can't see a search the detector doesn't count, so this one is timed: 20,000 aliases and
  // 20,000 calls (1.3 MB) take about a second on a loaded machine when each call finds its alias at once,
  // and about 20 seconds when each call searches every alias opened before it (60,000 of each took 182 s).
  const n = 20_000;
  const aliases = Array.from({ length: n }, (_, i) => `op.batch_alter_table("t${i}") as b${i}`).join(", ");
  const text = rev(`with ${aliases}:`, ...Array.from({ length: n }, () => '    b0.drop_column("c")'));
  const work = { n: 0 };
  const t0 = performance.now();
  const found = pythonMigrations([{ path: "v/1.py", text }], work).ops;
  const ms = performance.now() - t0;
  assert.equal(found.length, n);
  assert.ok(found.every((o) => o.key === "drop_column t0.c"));
  assert.ok(ms < 5000, `${Math.round(ms)} ms for ${text.length} characters`);
  assert.ok(work.n <= 8 * text.length, `${work.n} steps for ${text.length} characters`);
});

// @req CODE-25
test("linear work: doubling the input at most doubles the detector's steps, pathological inputs included", () => {
  const units: [string, (k: number) => Record<string, string>][] = [
    ["alembic tables", (k) => ({ "v/1.py": rev(...Array.from({ length: 20 * k }, (_, i) => `op.create_table("t${i}", sa.Column("id", sa.Integer, sa.ForeignKey("u.id")), sa.ForeignKeyConstraint(["a"], ["b.c"]))`)) })],
    ["batch blocks", (k) => ({ "v/1.py": rev(...Array.from({ length: 20 * k }, (_, i) => `with op.batch_alter_table("t${i}") as b:\n        b.add_column(sa.Column("c", sa.Integer))\n        b.drop_column("d")`)) })],
    ["one wide column", (k) => ({ "v/1.py": rev(`op.add_column("t", sa.Column("c", ${"sa.Integer, ".repeat(100 * k)}sa.ForeignKey("u.id")))`) })],
    ["deep brackets", (k) => ({ "v/1.py": rev(`op.drop_table(${"(".repeat(200 * k)}${")".repeat(200 * k)})`) })],
    ["many constants", (k) => ({ "v/1.py": ALEMBIC + Array.from({ length: 40 * k }, (_, i) => `C${i} = "t${i}"\n`).join("") + "def upgrade():\n" + Array.from({ length: 40 * k }, (_, i) => `    op.drop_table(C${i})\n`).join("") })],
    ["many upgrades", (k) => ({ "v/1.py": ALEMBIC + Array.from({ length: 40 * k }, (_, i) => `def upgrade_${i}():\n    op.drop_table("t${i}")\ndef downgrade_${i}():\n    op.create_table("t${i}")\n`).join("") })],
    ["many files", (k) => Object.fromEntries(Array.from({ length: 20 * k }, (_, i) => [`v/${i}.py`, rev(`op.drop_table("t${i}")`)]))],
    ["django models", (k) => ({ "a/migrations/0001.py": mig(...Array.from({ length: 20 * k }, (_, i) => `migrations.CreateModel(name="M${i}", fields=[("id", models.AutoField(primary_key=True)), ("p", models.ForeignKey(to="a.m${i ? i - 1 : 0}", on_delete=models.CASCADE)), ("t", models.ManyToManyField(to="a.m0"))], options={"db_table": "T${i}", "indexes": [models.Index(fields=["p", "-id"], name="i")]})`)) })],
    ["one wide model", (k) => ({ "a/migrations/0001.py": mig(`migrations.CreateModel(name="M", fields=[${Array.from({ length: 100 * k }, (_, i) => `("f${i}", models.ForeignKey(to="a.m", on_delete=models.CASCADE))`).join(", ")}])`, 'migrations.DeleteModel("M")') })],
    ["renames", (k) => ({ "a/migrations/0001.py": mig('migrations.CreateModel(name="M0", fields=[("f0", models.IntegerField()), ("t", models.ManyToManyField(to="a.x"))])', ...Array.from({ length: 30 * k }, (_, i) => `migrations.RenameModel("M${i}", "M${i + 1}"), migrations.RenameField("m${i + 1}", "f${i}", "f${i + 1}"), migrations.AlterModelTable("m${i + 1}", "T${i}")`)) })],
    ["many index fields", (k) => ({ "a/migrations/0001.py": mig(`migrations.AddIndex("m", models.Index(fields=[${Array.from({ length: 100 * k }, (_, i) => `"-f${i}"`).join(", ")}], name="i"))`) })],
    ["nested state ops", (k) => ({ "a/migrations/0001.py": mig("migrations.SeparateDatabaseAndState(database_operations=[".repeat(20 * k) + 'migrations.DeleteModel("x")' + "])".repeat(20 * k)) })],
    ["many migrations", (k) => Object.fromEntries(Array.from({ length: 20 * k }, (_, i) => [`a/migrations/${String(i).padStart(4, "0")}.py`, mig(`migrations.AddField("m", "f${i}", models.ForeignKey(to="a.m", on_delete=models.CASCADE))`)]))],
  ];
  for (const [name, make] of units) {
    const w = (o: Record<string, string>) => {
      const work = { n: 0 };
      pythonMigrations(files(o), work);
      return work.n;
    };
    const size = (o: Record<string, string>) => Object.values(o).reduce((a, t) => a + t.length, 0);
    const w1 = w(make(20));
    const w2 = w(make(40));
    assert.ok(w1 > 0, name);
    assert.ok(w2 <= 2.2 * w1, `${name}: ${w1} -> ${w2}`);
    assert.ok(w2 <= 8 * size(make(40)), `${name}: ${w2} steps for ${size(make(40))} characters`);
  }
});

// @req CODE-25
test("on real migrations the detector's work stays within 1.3 times the code scan's for the same files", () => {
  for (const fixture of fixtures) {
    const all = project(fixture);
    const mine = { n: 0 };
    const scan = { n: 0 };
    pythonMigrations(all, mine);
    for (const f of all) scanSource(f.path, f.text, { work: scan });
    assert.ok(mine.n <= 1.3 * scan.n, `${fixture}: ${mine.n} steps against the scan's ${scan.n}`);
  }
});

// ---- the held-out gate ----------------------------------------------------------------------------

// @req CODE-25
test("the sealed migrations-python corpus passes the detector gate", () => {
  const found: Record<string, string[]> = {};
  for (const fixture of fixtures) found[fixture] = pythonMigrations(project(fixture)).ops.map((o) => o.key);
  const score = scoreCorpus(corpus, found);
  const gate = accuracyGate(score, corpus.gate);
  const report = `TP ${score.tp} of ${score.positives}, FP ${score.fp}; recall lower ${gate.recall.lower?.toFixed(3)}, precision lower ${gate.precision.lower?.toFixed(3)}; by framework ${JSON.stringify(score.byFramework)}; missed ${JSON.stringify(score.missed)}; extra ${JSON.stringify(score.extra)}`;
  console.log(`migrations-python gate: ${report}`);
  assert.ok(gate.pass, `${gate.reasons.join("; ")}: ${report}`);
});
