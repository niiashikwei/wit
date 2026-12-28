// Schema replay (ARCH-35, plan §5 Detectors › Schema replay): commit by commit, each namespace's
// migrations replayed in its tool's order give the schema at that commit. A migration appended after
// the applied ones is applied alone; one placed before them, an applied one edited or removed re-replays
// that namespace. A rename keeps its entity's eid; a destructive migration is a named Data event;
// unreadable operations mark the namespace partly read and never yield drops; models are used only for
// a namespace with no migrations, and where both exist a disagreement is reported. "Schema changed"
// means the replayed state differs from the commit before's.
import assert from "node:assert/strict";
import { test } from "node:test";
import { replaySchema, type SchemaCommit, type SchemaStep, schemaReplayer } from "../src/analyze/schema/replay.ts";

const at = (pos: number, ...changes: [string, string | null][]): SchemaCommit => ({ pos, changes: changes.map(([path, text]) => ({ path, text })) });
const keys = (xs: { key: string }[]) => xs.map((x) => x.key);
/** A step's entity changes, events and notes, by display key. */
const brief = (s: SchemaStep) => ({
  pos: s.pos,
  schemaChanged: s.schemaChanged,
  added: keys(s.added),
  changed: keys(s.changed),
  removed: keys(s.removed),
  ...(s.events.length ? { events: s.events } : {}),
  ...(s.replayed.length ? { replayed: s.replayed } : {}),
  ...(s.partly.length ? { partly: s.partly } : {}),
  ...(s.disagreements.length ? { disagreements: s.disagreements } : {}),
});

const alembic = (rev: string, down: string, body: string) =>
  `from alembic import op\nimport sqlalchemy as sa\nrevision = "${rev}"\ndown_revision = ${down}\n\ndef upgrade():\n${body}\n`;

// @req ARCH-35
test("migrations appended one by one are applied in order; a commit touching no schema file is no step; a column rename keeps its eid and reads as changed", () => {
  const r = replaySchema([
    at(1, ["db/1_init.sql", "create table users (id int, name text);"]),
    at(2, ["README.md", "hello"], ["src/app.py", "print(1)"]),
    at(3, ["db/2_orders.sql", "create table orders (id int, user_id int references users(id));"]),
    at(4, ["db/3_rename.sql", "alter table users rename column name to full_name;"]),
  ]);
  assert.deepEqual(r.steps.map(brief), [
    { pos: 1, schemaChanged: true, added: ["sql:db.users", "sql:db.users.id", "sql:db.users.name"], changed: [], removed: [] },
    { pos: 3, schemaChanged: true, added: ["sql:db.orders", "sql:db.orders.id", "sql:db.orders.user_id"], changed: [], removed: [] },
    { pos: 4, schemaChanged: true, added: [], changed: ["sql:db.users.full_name"], removed: [] },
  ]);
  const name = r.steps[0]!.added.find((e) => e.key === "sql:db.users.name")!;
  const renamed = r.steps[2]!.changed[0]!;
  assert.equal(renamed.eid, name.eid);
  assert.deepEqual(renamed.attrs, { name: "full_name", type: "text" });
  assert.deepEqual(keys(r.entities), ["sql:db.users", "sql:db.users.id", "sql:db.users.full_name", "sql:db.orders", "sql:db.orders.id", "sql:db.orders.user_id"]);
  const users = r.entities[0]!;
  assert.deepEqual(r.entities[3]!.attrs.fks, [users.eid]);
});

// @req ARCH-35
test("a table renamed keeps its eid; a drop and an add of the same name is a new eid: a rename is never a drop and an add", () => {
  const r = replaySchema([
    at(1, ["db/1.sql", "create table a (id int); create table b (id int);"]),
    at(2, ["db/2.sql", "alter table a rename to a2;"]),
    at(3, ["db/3.sql", "drop table b; create table b (id int);"]),
  ]);
  const first = new Map(r.steps[0]!.added.map((e) => [e.key, e.eid]));
  assert.deepEqual(brief(r.steps[1]!), { pos: 2, schemaChanged: true, added: [], changed: ["sql:db.a2", "sql:db.a2.id"], removed: [] });
  assert.equal(r.steps[1]!.changed[0]!.eid, first.get("sql:db.a"));
  // The drop and the create are in one migration: the old b is removed and a new b added, with new eids.
  assert.deepEqual(brief(r.steps[2]!), {
    pos: 3,
    schemaChanged: true,
    added: ["sql:db.b", "sql:db.b.id"],
    changed: [],
    removed: ["sql:db.b", "sql:db.b.id"],
    events: [{ kind: "destructive", namespace: "sql:db", migration: "db/3.sql", drops: ["drop table b"] }],
  });
  assert.notEqual(r.steps[2]!.added[0]!.eid, first.get("sql:db.b"));
});

// @req ARCH-35
test("a destructive migration is a named Data event listing its drops, one per migration, beside the entities it removes", () => {
  const r = replaySchema([
    at(1, ["db/1.sql", "create table t (a int, b int); create table u (id int);"]),
    at(2, ["db/2.sql", "alter table t drop column b; drop table u;"], ["db/3.sql", "drop table never_seen;"]),
  ]);
  assert.deepEqual(brief(r.steps[1]!), {
    pos: 2,
    schemaChanged: true,
    added: [],
    changed: [],
    removed: ["sql:db.t.b", "sql:db.u", "sql:db.u.id"],
    events: [
      { kind: "destructive", namespace: "sql:db", migration: "db/2.sql", drops: ["drop column t.b", "drop table u"] },
      { kind: "destructive", namespace: "sql:db", migration: "db/3.sql", drops: ["drop table never_seen"] },
    ],
  });
});

// @req ARCH-35
test("a migration placed before applied ones re-replays its namespace from the start, with events only for what is new", () => {
  const r = replaySchema([
    at(1, ["db/1.sql", "create table a (id int);"], ["db/3.sql", "create table c (id int);"]),
    at(2, ["db/2.sql", "drop table a;"]),
  ]);
  assert.deepEqual(brief(r.steps[1]!), {
    pos: 2,
    schemaChanged: true,
    added: [],
    changed: [],
    removed: ["sql:db.a", "sql:db.a.id"],
    events: [{ kind: "destructive", namespace: "sql:db", migration: "db/2.sql", drops: ["drop table a"] }],
    replayed: [{ namespace: "sql:db", why: "out of order" }],
  });
});

// @req ARCH-35
test("an applied migration edited re-replays its namespace; an edit that reads the same (a comment) changes nothing; one removed re-replays it too", () => {
  const r = replaySchema([
    at(1, ["db/1.sql", "create table a (id int);"], ["db/2.sql", "create table b (id int);"]),
    at(2, ["db/1.sql", "-- the first table\ncreate table a (id int);"]),
    at(3, ["db/1.sql", "create table a (id int, extra text);"]),
    at(4, ["db/2.sql", null]),
  ]);
  assert.deepEqual(r.steps.map(brief), [
    { pos: 1, schemaChanged: true, added: ["sql:db.a", "sql:db.a.id", "sql:db.b", "sql:db.b.id"], changed: [], removed: [] },
    { pos: 3, schemaChanged: true, added: ["sql:db.a.extra"], changed: [], removed: [], replayed: [{ namespace: "sql:db", why: "edited" }] },
    { pos: 4, schemaChanged: true, added: [], changed: [], removed: ["sql:db.b", "sql:db.b.id"], replayed: [{ namespace: "sql:db", why: "removed" }] },
  ]);
});

// @req ARCH-35
test("an applied destructive migration edited re-replays its namespace with no Data event for the drops it already made; a drop it newly makes is one, and a drop seen before is never one again", () => {
  const r = replaySchema([
    at(1, ["db/1.sql", "create table t (a int, b int, c int); create table u (id int);"]),
    at(2, ["db/2.sql", "alter table t drop column b;"]),
    // The same drop, and a column added: no event.
    at(3, ["db/2.sql", "alter table t drop column b; alter table t add column d int;"]),
    // A drop it didn't make before: an event naming that drop alone.
    at(4, ["db/2.sql", "alter table t drop column b; alter table t add column d int; drop table u;"]),
    // Removed, then put back as it was: its drops were reported once already.
    at(5, ["db/2.sql", null]),
    at(6, ["db/2.sql", "alter table t drop column b; alter table t add column d int; drop table u;"]),
  ]);
  const events = r.steps.map((s) => [s.pos, s.events.map((e) => `${e.migration}: ${e.drops.join(", ")}`)]);
  assert.deepEqual(events, [
    [1, []],
    [2, ["db/2.sql: drop column t.b"]],
    [3, []],
    [4, ["db/2.sql: drop table u"]],
    [5, []],
    [6, []],
  ]);
  assert.deepEqual(r.steps.slice(2).map((s) => s.replayed.map((x) => x.why)), [["edited"], ["edited"], ["removed"], []], "6 appends it again: no re-replay");
});

// @req ARCH-35
test("a namespace's only migration removed, so the namespace leaves, then restored: its drops were reported once already and are not again", () => {
  const r = replaySchema([
    at(1, ["db/1.sql", "create table t (a int, b int); alter table t drop column b;"]),
    at(2, ["db/1.sql", null]),
    at(3, ["db/1.sql", "create table t (a int, b int); alter table t drop column b;"]),
  ]);
  const events = r.steps.map((s) => [s.pos, s.events.map((e) => `${e.migration}: ${e.drops.join(", ")}`)]);
  assert.deepEqual(events, [
    [1, ["db/1.sql: drop column t.b"]],
    [2, []],
    [3, []],
  ]);
});

// @req ARCH-35
test("a re-replay that gives the same state is a step with the schema unchanged", () => {
  const r = replaySchema([
    at(1, ["db/1.sql", "create table a (id int);"], ["db/3.sql", "create table c (id int);"]),
    at(2, ["db/2.sql", "create index ix on a (id); drop index ix;"]),
  ]);
  assert.deepEqual(brief(r.steps[1]!), { pos: 2, schemaChanged: false, added: [], changed: [], removed: [], replayed: [{ namespace: "sql:db", why: "out of order" }] });
});

// @req ARCH-35
test("unreadable operations mark the namespace partly read and never yield drops, even when a re-replay can no longer read what made a table", () => {
  const r = replaySchema([
    at(1, ["migrations/versions/a.py", alembic("a", "None", '    op.create_table("t", sa.Column("id", sa.Integer))\n    op.create_table("u", sa.Column("id", sa.Integer))')]),
    at(2, ["migrations/versions/b.py", alembic("b", '"a"', '    op.execute("drop table t")\n    op.add_column("u", sa.Column("x", sa.Integer))')]),
    // The first revision now makes t in a way the reader can't follow: t is kept, not dropped.
    at(3, ["migrations/versions/a.py", alembic("a", "None", '    op.create_table(T_NAME(), sa.Column("id", sa.Integer))\n    op.create_table("u", sa.Column("id", sa.Integer))')]),
    // A readable drop still removes it, partly read or not.
    at(4, ["migrations/versions/c.py", alembic("c", '"b"', '    op.drop_table("t")')]),
  ]);
  const partly = (...items: object[]) => [{ namespace: "alembic:migrations", items }];
  const execute = { path: "migrations/versions/b.py", what: "execute", line: 7 };
  assert.deepEqual(r.steps.map(brief), [
    { pos: 1, schemaChanged: true, added: ["alembic:migrations.t", "alembic:migrations.t.id", "alembic:migrations.u", "alembic:migrations.u.id"], changed: [], removed: [] },
    { pos: 2, schemaChanged: true, added: ["alembic:migrations.u.x"], changed: [], removed: [], partly: partly(execute) },
    {
      pos: 3,
      schemaChanged: false,
      added: [],
      changed: [],
      removed: [],
      replayed: [{ namespace: "alembic:migrations", why: "edited" }],
      partly: partly({ path: "migrations/versions/a.py", what: "create_table", line: 7 }, execute),
    },
    {
      pos: 4,
      schemaChanged: true,
      added: [],
      changed: [],
      removed: ["alembic:migrations.t", "alembic:migrations.t.id"],
      events: [{ kind: "destructive", namespace: "alembic:migrations", migration: "migrations/versions/c.py", drops: ["drop table t"] }],
      partly: partly({ path: "migrations/versions/a.py", what: "create_table", line: 7 }, execute),
    },
  ]);
});

// @req ARCH-35
test("a namespace is (tool, app or context) and part of the eid: the same table in two namespaces is two entities", () => {
  const r = replaySchema([at(1, ["one/1.sql", "create table t (id int);"], ["two/1.sql", "create table t (id int);"])]);
  assert.deepEqual(keys(r.entities), ["sql:one.t", "sql:one.t.id", "sql:two.t", "sql:two.t.id"]);
  assert.notEqual(r.entities[0]!.eid, r.entities[2]!.eid);
  assert.notEqual(r.entities[1]!.eid, r.entities[3]!.eid);
});

const djangoMigration = (deps: string, ops: string) =>
  `from django.db import migrations, models\n\nclass Migration(migrations.Migration):\n    dependencies = [${deps}]\n    operations = [\n${ops}\n    ]\n`;
const orderModel = (fields: string) => `from django.db import models\n\nclass Order(models.Model):\n${fields}\n`;

// @req ARCH-35
test("models count only for a namespace with no migrations; once it has migrations they are authoritative, and a disagreement with the models is reported", () => {
  const r = replaySchema([
    at(1, ["shop/models.py", orderModel("    total = models.IntegerField()")]),
    at(2, ["shop/models.py", orderModel("    total = models.IntegerField()\n    note = models.TextField()")]),
    at(3, ["shop/migrations/0001_initial.py", djangoMigration("", '        migrations.CreateModel(name="Order", fields=[("id", models.AutoField(primary_key=True)), ("total", models.IntegerField())]),')]),
    at(4, ["shop/migrations/0002_note.py", djangoMigration('("shop", "0001_initial")', '        migrations.AddField("order", "note", models.TextField()),')]),
  ]);
  assert.deepEqual(r.steps.map(brief), [
    { pos: 1, schemaChanged: true, added: ["django:shop.shop_order", "django:shop.shop_order.id", "django:shop.shop_order.total"], changed: [], removed: [] },
    { pos: 2, schemaChanged: true, added: ["django:shop.shop_order.note"], changed: [], removed: [] },
    {
      pos: 3,
      schemaChanged: true,
      added: [],
      changed: [],
      removed: ["django:shop.shop_order.note"],
      disagreements: [{ namespace: "django:shop", models: "django", onlyInModels: ["shop_order.note"], onlyInMigrations: [] }],
    },
    { pos: 4, schemaChanged: true, added: ["django:shop.shop_order.note"], changed: [], removed: [] },
  ]);
  // The table's eid is kept from the models to the migrations: both are the namespace's table "shop_order".
  assert.equal(r.steps[0]!.added[0]!.eid, r.entities[0]!.eid);
});

// @req ARCH-35
test("no disagreement is reported against a partly read namespace, nor for models whose tool has several namespaces; models of other tools stand alone", () => {
  const r = replaySchema([
    at(
      1,
      ["a/versions/1.py", alembic("1", "None", '    op.create_table("users", sa.Column("id", sa.Integer))')],
      ["b/versions/1.py", alembic("1", "None", '    op.create_table("posts", sa.Column("id", sa.Integer))')],
      ["app/db.py", 'from sqlalchemy import Column, Integer\nfrom sqlalchemy.orm import declarative_base\nBase = declarative_base()\n\nclass Tag(Base):\n    __tablename__ = "tags"\n    id = Column(Integer, primary_key=True)\n'],
      ["shop/migrations/0001_initial.py", djangoMigration("", '        migrations.CreateModel(name="Order", fields=[("id", models.AutoField(primary_key=True))]),\n        migrations.RunSQL("select 1"),')],
      ["shop/models.py", orderModel("    total = models.IntegerField()")],
      ["web/user.ts", 'import { Entity, PrimaryGeneratedColumn } from "typeorm";\n@Entity("people")\nexport class User { @PrimaryGeneratedColumn() id: number; }\n'],
    ),
  ]);
  const s = r.steps[0]!;
  assert.deepEqual(s.disagreements, []);
  assert.deepEqual(s.partly, [{ namespace: "django:shop", items: [{ path: "shop/migrations/0001_initial.py", what: "RunSQL", line: 7 }] }]);
  assert.deepEqual(keys(r.entities), [
    "alembic:a.users",
    "alembic:a.users.id",
    "alembic:b.posts",
    "alembic:b.posts.id",
    "django:shop.shop_order",
    "django:shop.shop_order.id",
    "typeorm.people",
    "typeorm.people.id",
  ]);
});

// @req ARCH-35
test("a disagreement lists what only the models have and what only the migrations have, ignoring schemas and case, and clears when they agree", () => {
  const r = replaySchema([
    at(
      1,
      ["db/1.sql", "create table app.Users (id int, legacy int); create table audit (id int);"],
      ["db/schema.sql", "create table users (ID int, email text); create table tags (id int);"],
    ),
    at(2, ["db/schema.sql", "create table users (id int, legacy int); create table audit (id int);"]),
  ]);
  assert.deepEqual(r.steps.map(brief), [
    {
      pos: 1,
      schemaChanged: true,
      added: ["sql:db.app.users", "sql:db.app.users.id", "sql:db.app.users.legacy", "sql:db.audit", "sql:db.audit.id"],
      changed: [],
      removed: [],
      disagreements: [{ namespace: "sql:db", models: "sql", onlyInModels: ["tags", "tags.id", "users.email"], onlyInMigrations: ["audit", "audit.id", "users.legacy"] }],
    },
    { pos: 2, schemaChanged: false, added: [], changed: [], removed: [] },
  ]);
});

// @req ARCH-35
test("a namespace whose migrations are all deleted leaves; a file no reader keeps, or a change to nothing, is no step; work is counted", () => {
  const work = { n: 0 };
  const rp = schemaReplayer({ work });
  assert.deepEqual(brief(rp.step(at(1, ["db/1.sql", "create table a (id int);"]))!), { pos: 1, schemaChanged: true, added: ["sql:db.a", "sql:db.a.id"], changed: [], removed: [] });
  assert.equal(rp.step(at(2, ["src/x.py", "import os"], ["gone.py", null])), null);
  assert.equal(rp.step(at(3)), null);
  assert.deepEqual(brief(rp.step(at(4, ["db/1.sql", null]))!), { pos: 4, schemaChanged: true, added: [], changed: [], removed: ["sql:db.a", "sql:db.a.id"] });
  assert.deepEqual(rp.entities(), []);
  assert.ok(work.n > 0);
  const bare = replaySchema([]);
  assert.deepEqual(bare, { steps: [], entities: [] });
});

// @req ARCH-35
test("a step that changes only what is partly read, or only the models' disagreement, is still a step", () => {
  const r = replaySchema([
    at(1, ["m/versions/a.py", alembic("a", "None", '    op.create_table("t", sa.Column("id", sa.Integer))')]),
    at(2, ["m/versions/b.py", alembic("b", '"a"', '    op.execute("vacuum")')]),
    at(3, ["db/1.sql", "create table x (id int);"], ["db/schema.sql", "create table x (id int);"]),
    at(4, ["db/schema.sql", "create table x (id int, y int);"]),
  ]);
  assert.deepEqual(r.steps.map((s) => [s.pos, s.schemaChanged, s.partly.length, s.disagreements.length]), [
    [1, true, 0, 0],
    [2, false, 1, 0],
    [3, true, 1, 0],
    [4, false, 1, 1],
  ]);
});

const django = (deps: string, ops: string) =>
  `from django.db import migrations, models\n\n\nclass Migration(migrations.Migration):\n    dependencies = [${deps}]\n    operations = [\n${ops}\n    ]\n`;
const ef = (id: string, up: string) =>
  `using Microsoft.EntityFrameworkCore.Migrations;\nnamespace App.Migrations\n{\n    [Migration("${id}")]\n    public partial class M${id.slice(-4)} : Migration\n    {\n        protected override void Up(MigrationBuilder mb)\n        {\n${up}\n        }\n    }\n}\n`;
/** One file of every kind each reader reads, migrations (some destructive) and models. */
const EVERY_READER: [string, string][] = [
  ["alembic/versions/a.py", alembic("a", "None", '    op.create_table("t", sa.Column("id", sa.Integer), sa.Column("x", sa.Integer))')],
  ["alembic/versions/b.py", alembic("b", '"a"', '    op.drop_column("t", "x")\n    op.rename_table("t", "t2")')],
  ["db/tables.py", 'from sqlalchemy import Column, Integer\nfrom sqlalchemy.orm import declarative_base\nBase = declarative_base()\n\nclass User(Base):\n    __tablename__ = "users"\n    id = Column(Integer, primary_key=True)\n'],
  ["shop/migrations/0001_initial.py", django("", '        migrations.CreateModel(name="Order", fields=[("id", models.AutoField(primary_key=True)), ("note", models.TextField())]),')],
  ["shop/migrations/0002_note.py", django('("shop", "0001_initial")', '        migrations.RemoveField("order", "note"),\n        migrations.RunPython(fill),')],
  ["shop/models.py", "from django.db import models\n\nclass Order(models.Model):\n    total = models.IntegerField()\n"],
  ["src/main/resources/db/migration/V1__init.sql", "create table users (id int, name text);"],
  ["src/main/resources/db/migration/V2__drop.sql", "alter table users drop column name;"],
  ["src/main/java/db/migration/V3__Backfill.java", "class V3__Backfill {}"],
  ["src/main/java/app/User.java", 'package app;\nimport jakarta.persistence.*;\n@Entity\n@Table(name = "users")\npublic class User { @Id Long id; @ManyToOne Org org; }\n'],
  ["prisma/migrations/20240101_init/migration.sql", 'CREATE TABLE "User" ("id" INTEGER, "x" TEXT);'],
  ["prisma/migrations/20240201_drop/migration.sql", 'ALTER TABLE "User" DROP COLUMN "x";'],
  ["prisma/schema.prisma", 'model User {\n  id Int @id\n  posts Post[]\n  @@map("users")\n}\nmodel Post {\n  id Int @id\n  authorId Int\n  author User @relation(fields: [authorId], references: [id])\n  @@index([authorId])\n}\n'],
  ["drizzle/meta/_journal.json", JSON.stringify({ entries: [{ idx: 0, tag: "0000_a" }, { idx: 1, tag: "0001_b" }] })],
  ["drizzle/0000_a.sql", "CREATE TABLE `a` (`id` int);\n--> statement-breakpoint\nCREATE TABLE `b` (`id` int);"],
  ["drizzle/0001_b.sql", "DROP TABLE `b`;"],
  ["sql/migrations/1_init.up.sql", "create table p (id int, q int references p(id));"],
  ["sql/migrations/2_drop.sql", "-- +goose Up\nalter table p drop column q;\n-- +goose Down\nalter table p add column q int;"],
  ["sql/schema.sql", "create table p (id int);"],
  ["lb/changelog/master.xml", '<databaseChangeLog>\n<include file="001.yaml" relativeToChangelogFile="true"/>\n<changeSet id="3" author="a"><dropTable tableName="items"/></changeSet>\n</databaseChangeLog>'],
  ["lb/changelog/001.yaml", "databaseChangeLog:\n  - changeSet:\n      id: 1\n      author: a\n      changes:\n        - createTable:\n            tableName: items\n            columns:\n              - column:\n                  name: id\n                  type: int\n"],
  ["Data/Migrations/20240101000000_Init.cs", ef("20240101000000_Init", '            mb.CreateTable(name: "Orders", columns: table => new { Id = table.Column<int>(type: "int", nullable: false), Note = table.Column<string>(nullable: true) });')],
  ["Data/Migrations/20240201000000_Drop.cs", ef("20240201000000_Drop", '            mb.DropColumn(name: "Note", table: "Orders");\n            mb.Sql("UPDATE Orders SET Id = Id");')],
  ["Data/AppDb.cs", "using Microsoft.EntityFrameworkCore;\nclass AppDb : DbContext { public DbSet<Order> Orders { get; set; } }\nclass Order { public int Id { get; set; } }\n"],
  ["web/src/user.ts", 'import { Entity, PrimaryGeneratedColumn, Column } from "typeorm";\n@Entity("users")\nexport class User { @PrimaryGeneratedColumn() id: number; @Column() name: string; }\n'],
];

/** Deterministic noise in the characters readers split on, with the words they look for. */
function garbage(seed: number, n: number): string {
  const parts = ["(", ")", "{", "}", "[", "]", "<", ">", '"', "'", "`", "=", ":", ";", ",", ".", "\n", "\t", " ", "\0", "@", "#", "-", "--", "/*", "*/", "\\", "op.", "create table", "column", "migrations.", "model ", "<changeSet", "mb.", "@Entity", "\u00e9", "\ud83d"];
  let x = seed;
  let out = "";
  for (let i = 0; i < n; i++) {
    x = (x * 1103515245 + 12345) % 2 ** 31;
    out += parts[x % parts.length];
  }
  return out;
}

// @req ARCH-35
test("it never throws: every reader's files cut short at every eighth of their length, replaced by noise, emptied and restored, are read, marked or left out, and no drop is reported twice", () => {
  const first = replaySchema([at(1, ...EVERY_READER)]);
  // Every reader gave something: entities, Data events (Liquibase's table is made and dropped) or a disagreement (SQLAlchemy's and Prisma's models against their migrations; JPA's pairs with two namespaces, so it is set aside).
  const s1 = first.steps[0]!;
  const seen = new Set([...first.entities.map((e) => e.key.split(".")[0]!), ...s1.events.map((e) => e.namespace), ...s1.disagreements.map((d) => `${d.namespace}/${d.models}`)]);
  assert.deepEqual([...seen].sort(), ["alembic:alembic", "alembic:alembic/sqlalchemy", "django:shop", "drizzle:drizzle", "efcore:Data/Migrations", "flyway", "liquibase", "prisma-migrate:prisma", "prisma-migrate:prisma/prisma", "sql:sql/migrations", "typeorm"]);
  assert.deepEqual(s1.events.map((e) => e.migration), [
    "alembic/versions/b.py", "shop/migrations/0002_note.py", "lb/changelog/master.xml", "src/main/resources/db/migration/V2__drop.sql", "prisma/migrations/20240201_drop/migration.sql", "drizzle/0001_b.sql", "sql/migrations/2_drop.sql", "Data/Migrations/20240201000000_Drop.cs",
  ]);
  const firstDrops = new Set(s1.events.flatMap((e) => e.drops.map((d) => `${e.migration}: ${d}`)));
  const rp = schemaReplayer();
  const steps: SchemaStep[] = [];
  const feed = (c: SchemaCommit) => {
    let got: SchemaStep | null = null;
    assert.doesNotThrow(() => (got = rp.step(c)), `pos ${c.pos}`);
    if (got) steps.push(got);
  };
  const entities = () => rp.entities().map((e) => `${e.eid} ${e.key} ${JSON.stringify(e.attrs)}`).sort();
  feed(at(1, ...EVERY_READER));
  const whole = entities();
  let pos = 1;
  for (const [i, [path, text]] of EVERY_READER.entries()) {
    for (let k = 1; k < 8; k++) feed(at(++pos, [path, text.slice(0, Math.floor((text.length * k) / 8))]));
    feed(at(++pos, [path, garbage(i + 1, 200)]));
    feed(at(++pos, [path, ""]));
    feed(at(++pos, [path, text]));
    // Restored, it reads as it did, but for what a partly read namespace's re-replay carries (ARCH-35: kept, since no readable operation removed it).
    const now = entities();
    assert.deepEqual(whole.filter((e) => !now.includes(e)), [], `${path} restored keeps every entity`);
    assert.deepEqual(now.filter((e) => !whole.includes(e) && !/ (flyway|django:shop|efcore:Data\/Migrations)\./.test(e)), [], `${path} restored adds nothing outside a partly read namespace`);
  }
  feed(at(++pos, ...EVERY_READER.map(([path]): [string, null] => [path, null])));
  assert.deepEqual(rp.entities(), [], "deleted, nothing is left");
  const later = steps.slice(1).flatMap((s) => s.events.flatMap((e) => e.drops.map((d) => ({ pos: s.pos, drop: `${e.migration}: ${d}` }))));
  // A cut can read as another statement (`drop column name` cut to `drop col`), a new drop; a drop already reported never is again, and noise, an empty file or the file restored brings none.
  assert.deepEqual(later.filter((x) => firstDrops.has(x.drop)), []);
  assert.deepEqual(later.filter((x, i) => later.findIndex((y) => y.drop === x.drop) !== i), [], "no later drop is reported twice either");
  assert.deepEqual(later.filter((x) => (x.pos - 1) % 10 >= 8 || (x.pos - 1) % 10 === 0), []);
  // What a reader can't follow is partly read: noise in an Alembic revision marks its namespace.
  const noisy = steps.find((s) => s.pos === 1 + 8)!;
  assert.ok(noisy.partly.some((p) => p.namespace === "alembic:alembic"), JSON.stringify(noisy.partly));
});
