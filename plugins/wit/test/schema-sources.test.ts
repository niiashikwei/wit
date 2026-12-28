// What the schema replay reads (ARCH-35, plan §5 Detectors › Schema replay): a project's migration files
// as namespaces, each (tool, app or context) with its migrations in the tool's order (CODE-28's order
// keys) and each migration's operations from the 2.14 leaves' readers (CODE-13, CODE-14, CODE-25,
// CODE-26, CODE-27) mapped to the `sql` family's vocabulary; what can't be read or placed is partly read.
// Models (CODE-21..24, Prisma schemas and plain schema files) are read beside them with the migration
// tools they pair with, so the replay can use them only for a namespace without migrations.
import assert from "node:assert/strict";
import { test } from "node:test";
import { sqlKey } from "../src/analyze/detectors/sql.ts";
import { type ModelRead, type NamespaceRead, nsKey } from "../src/analyze/schema/source-types.ts";
import { READERS, readSchemaSources } from "../src/analyze/schema/sources.ts";

type F = { path: string; text: string };
const ns = (r: NamespaceRead) => ({
  ns: nsKey(r),
  migrations: r.migrations.map((m) => ({ id: m.id, ops: m.ops.map(sqlKey), ...(m.partly.length ? { partly: m.partly } : {}) })),
  ...(r.partly.length ? { partly: r.partly } : {}),
});
const model = (m: ModelRead) => ({ framework: m.framework, context: m.context, pair: m.pair, ops: m.ops.map(sqlKey) });
const read = (files: F[]) => {
  const r = readSchemaSources(files);
  return { namespaces: r.namespaces.map(ns), models: r.models.map(model) };
};

const alembic = (rev: string, down: string, body: string) =>
  `from alembic import op\nimport sqlalchemy as sa\n\nrevision = "${rev}"\ndown_revision = ${down}\n\n\ndef upgrade():\n${body}\n\n\ndef downgrade():\n    op.drop_table("never")\n`;

// @req ARCH-35
test("Alembic: one namespace per script folder, revisions topologically ordered, operations mapped (a schema'd rename keeps its schema), op.execute partly read", () => {
  const r = read([
    { path: "app/alembic/versions/b_people.py", text: alembic("b", '"a"', '    op.rename_table("users", "people", schema="s")\n    op.alter_column("people", "name", schema="s")\n    op.execute("drop table s.people")\n    op.drop_column("people", "age", schema="s")') },
    { path: "app/alembic/versions/a_init.py", text: alembic("a", "None", '    op.create_table("users", sa.Column("id", sa.Integer), sa.Column("age", sa.Integer), schema="s")\n    op.create_index("ix_age", "users", ["age"], schema="s")\n    op.create_foreign_key("fk", "users", "orgs", ["org_id"], ["id"], source_schema="s")') },
    { path: "reports/versions/x_only.py", text: alembic("x", "None", '    op.add_column("r", sa.Column("c", sa.Text))\n    op.alter_column("r", "c", new_column_name="d")\n    op.rename_table("r", "report")\n    op.drop_table("old")') },
    { path: "app/alembic/versions/c_norev.py", text: "from alembic import op\n\ndef upgrade():\n    op.drop_table(\"people\")\n" },
    { path: "app/alembic/env.py", text: "from alembic import context\n" },
  ]);
  assert.deepEqual(r.namespaces, [
    {
      ns: "alembic:app/alembic",
      migrations: [
        { id: "app/alembic/versions/a_init.py", ops: ["table s.users", "column s.users.id", "column s.users.age", "index s.users(age)", "fk s.users.org_id -> orgs"] },
        {
          id: "app/alembic/versions/b_people.py",
          ops: ["rename table s.users -> s.people", "drop column s.people.age"],
          partly: [{ path: "app/alembic/versions/b_people.py", what: "execute", line: 11 }],
        },
      ],
      partly: [{ path: "app/alembic/versions/c_norev.py", what: "unordered" }],
    },
    { ns: "alembic:reports", migrations: [{ id: "reports/versions/x_only.py", ops: ["column r.c", "rename column r.c -> d", "rename table r -> report", "drop table old"] }] },
  ]);
  assert.deepEqual(r.models, []);
});

const django = (deps: string, ops: string) =>
  `from django.db import migrations, models\n\n\nclass Migration(migrations.Migration):\n    dependencies = [${deps}]\n    operations = [\n${ops}\n    ]\n`;

// @req ARCH-35
test("Django: one namespace per app, each in its first migration's place in the dependency graph across apps (ties by filename, then path), RunPython partly read, a cycle reported on its app", () => {
  const r = read([
    { path: "shop/migrations/0002_total.py", text: django('("shop", "0001_initial"), ("users", "0001_initial")', '        migrations.AddField("order", "buyer", models.ForeignKey("users.User", on_delete=models.CASCADE)),\n        migrations.RunPython(fill),\n        migrations.RemoveField("order", "note"),') },
    { path: "shop/migrations/0001_initial.py", text: django("", '        migrations.CreateModel(name="Order", fields=[("id", models.AutoField(primary_key=True)), ("note", models.TextField())]),') },
    { path: "users/migrations/0001_initial.py", text: django("", '        migrations.CreateModel(name="User", fields=[("id", models.AutoField(primary_key=True))]),') },
    { path: "loop/migrations/0001_a.py", text: django('("loop", "0002_b")', "") },
    { path: "loop/migrations/0002_b.py", text: django('("loop", "0001_a")', "") },
    { path: "shop/migrations/__init__.py", text: "" },
  ]);
  assert.deepEqual(r.namespaces, [
    {
      ns: "django:shop",
      migrations: [
        { id: "shop/migrations/0001_initial.py", ops: ["table shop_order", "column shop_order.id", "column shop_order.note"] },
        {
          id: "shop/migrations/0002_total.py",
          ops: ["column shop_order.buyer_id", "fk shop_order.buyer_id -> users_user", "drop column shop_order.note"],
          partly: [{ path: "shop/migrations/0002_total.py", what: "RunPython", line: 8 }],
        },
      ],
    },
    {
      ns: "django:users",
      migrations: [{ id: "users/migrations/0001_initial.py", ops: ["table users_user", "column users_user.id"] }],
    },
    {
      ns: "django:loop",
      migrations: [
        { id: "loop/migrations/0001_a.py", ops: [] },
        { id: "loop/migrations/0002_b.py", ops: [] },
      ],
      partly: [
        { path: "loop/migrations/0001_a.py", what: "cycle" },
        { path: "loop/migrations/0002_b.py", what: "cycle" },
      ],
    },
  ]);
});

// @req ARCH-35
test("Python models pair with their tools: Django's with their app's migrations, SQLAlchemy's with Alembic; files naming neither framework aren't kept", () => {
  const r = read([
    { path: "shop/models.py", text: "from django.db import models\n\nclass Order(models.Model):\n    total = models.IntegerField()\n" },
    { path: "blog/models/post.py", text: "from django.db import models\n\nclass Post(models.Model):\n    class Meta:\n        app_label = 'blog'\n" },
    { path: "db/tables.py", text: 'from sqlalchemy import Column, Integer\nfrom sqlalchemy.orm import declarative_base\nBase = declarative_base()\n\nclass User(Base):\n    __tablename__ = "users"\n    id = Column(Integer, primary_key=True)\n' },
    { path: "views.py", text: "from django.http import HttpResponse\n" },
  ]);
  assert.deepEqual(r.namespaces, []);
  assert.deepEqual(r.models, [
    { framework: "django", context: "blog", pair: { tools: ["django"], context: "blog" }, ops: ["table blog_post", "column blog_post.id"] },
    { framework: "sqlalchemy", context: "", pair: { tools: ["alembic"] }, ops: ["table users", "column users.id"] },
    { framework: "django", context: "shop", pair: { tools: ["django"], context: "shop" }, ops: ["table shop_order", "column shop_order.id", "column shop_order.total"] },
  ]);
  const py = READERS.find((x) => x.id === "python")!;
  assert.equal(py.keeps("import os\n"), false);
  assert.equal(py.keeps("import sqlalchemy\n"), true);
});

// @req ARCH-35
test("Flyway: one namespace per module (the path before src/), versions in order, Java migrations and unreadable versions partly read", () => {
  const r = read([
    { path: "src/main/resources/db/migration/V2__orders.sql", text: "create table orders (id int);\nalter table users rename column name to full_name;" },
    { path: "src/main/resources/db/migration/V1__init.sql", text: "create table users (id int, name text);" },
    { path: "src/main/resources/db/migration/R__views.sql", text: "create view v as select 1;" },
    { path: "src/main/java/db/migration/V3__Backfill.java", text: "class V3__Backfill {}" },
    { path: "src/main/resources/db/migration/Vx__bad.sql", text: "drop table users;" },
    { path: "billing/src/main/resources/db/migration/V1__init.sql", text: "create table invoices (id int);" },
  ]);
  // Each module is ordered on its own, so its V1 is no duplicate of the root's.
  assert.deepEqual(r.namespaces, [
    { ns: "flyway:billing", migrations: [{ id: "billing/src/main/resources/db/migration/V1__init.sql", ops: ["table invoices", "column invoices.id"] }] },
    {
      ns: "flyway",
      migrations: [
        { id: "src/main/resources/db/migration/V1__init.sql", ops: ["table users", "column users.id", "column users.name"] },
        { id: "src/main/resources/db/migration/V2__orders.sql", ops: ["table orders", "column orders.id", "rename column users.name -> full_name"] },
        { id: "src/main/java/db/migration/V3__Backfill.java", ops: [], partly: [{ path: "src/main/java/db/migration/V3__Backfill.java", what: "Java migration" }] },
        { id: "src/main/resources/db/migration/R__views.sql", ops: [] },
      ],
      partly: [{ path: "src/main/resources/db/migration/Vx__bad.sql", what: "unreadable" }],
    },
  ]);
});

// @req ARCH-35
test("Prisma Migrate: folders in order per Prisma folder, and the schema beside them (one file or a schema/ folder) is its model", () => {
  const r = read([
    { path: "prisma/migrations/20240201_posts/migration.sql", text: 'CREATE TABLE "Post" ("id" INTEGER);' },
    { path: "prisma/migrations/20240101_init/migration.sql", text: 'CREATE TABLE "User" ("id" INTEGER);' },
    { path: "prisma/migrations/migration_lock.toml", text: 'provider = "postgresql"' },
    { path: "prisma/schema.prisma", text: 'model User {\n  id Int @id\n  @@map("users")\n  @@schema("auth")\n}\nmodel Post {\n  id Int @id\n  authorId Int\n  author User @relation(fields: [authorId], references: [id])\n  @@index([authorId])\n}\n' },
    { path: "other/schema/base.prisma", text: "model Tag {\n  id Int @id\n}\nmodel Bare {\n  tags Tag[]\n}\n" },
    { path: "migrations/20240101_root/migration.sql", text: "CREATE TABLE r (id int);" },
  ]);
  assert.deepEqual(r.namespaces, [
    { ns: "prisma-migrate", migrations: [{ id: "migrations/20240101_root/migration.sql", ops: ["table r", "column r.id"] }] },
    {
      ns: "prisma-migrate:prisma",
      migrations: [
        { id: "prisma/migrations/20240101_init/migration.sql", ops: ["table user", "column user.id"] },
        { id: "prisma/migrations/20240201_posts/migration.sql", ops: ["table post", "column post.id"] },
      ],
    },
  ]);
  assert.deepEqual(r.models, [
    { framework: "prisma", context: "other", pair: { tools: ["prisma-migrate"], context: "other" }, ops: ["table Tag", "column Tag.id", "table Bare"] },
    {
      framework: "prisma",
      context: "prisma",
      pair: { tools: ["prisma-migrate"], context: "prisma" },
      ops: ["table auth.users", "column auth.users.id", "table Post", "column Post.id", "column Post.authorId", "fk Post.authorId -> auth.users", "index Post(authorId)"],
    },
  ]);
});

// @req ARCH-35
test("Drizzle: each output folder's journal orders its SQL; a file the journal doesn't list is partly read on that folder", () => {
  const journal = JSON.stringify({ entries: [{ idx: 1, tag: "0001_b" }, { idx: 0, tag: "0000_a" }] });
  const r = read([
    { path: "drizzle/meta/_journal.json", text: journal },
    { path: "drizzle/0000_a.sql", text: "CREATE TABLE `a` (`id` int);\n--> statement-breakpoint\nCREATE TABLE `b` (`id` int);" },
    { path: "drizzle/0001_b.sql", text: "DROP TABLE `b`;" },
    { path: "drizzle/0002_stray.sql", text: "CREATE TABLE `c` (`id` int);" },
  ]);
  assert.deepEqual(r.namespaces, [
    {
      ns: "drizzle:drizzle",
      migrations: [
        { id: "drizzle/0000_a.sql", ops: ["table a", "column a.id", "table b", "column b.id"] },
        { id: "drizzle/0001_b.sql", ops: ["drop table b"] },
      ],
      partly: [{ path: "drizzle/0002_stray.sql", what: "not in journal" }],
    },
  ]);
});

// @req ARCH-35
test("plain SQL: numbered files per folder in numeric order, down files and down sections left out, up.sql keyed by its folder; other SQL files are schema models", () => {
  const r = read([
    { path: "db/migrations/10_late.sql", text: "create table late (id int);" },
    { path: "db/migrations/2_early.up.sql", text: "create table early (id int);" },
    { path: "db/migrations/2_early.down.sql", text: "drop table early;" },
    { path: "db/migrations/02_tie.sql", text: "-- +goose Up\ncreate table tie (id int);\n-- +goose Down\ndrop table tie;" },
    { path: "db/migrations/011_dbmate.sql", text: "-- migrate:up\ncreate table m (id int);\n\n-- migrate:down\ndrop table m;\n" },
    { path: "diesel/2024-01-02-000000_b/up.sql", text: "create table b (id int);" },
    { path: "diesel/2024-01-01-000000_a/up.sql", text: "create table a (id int);" },
    { path: "diesel/2024-01-01-000000_a/down.sql", text: "drop table a;" },
    { path: "db/schema.sql", text: "create table users (id int);" },
  ]);
  assert.deepEqual(r.namespaces, [
    {
      ns: "sql:db/migrations",
      migrations: [
        { id: "db/migrations/02_tie.sql", ops: ["table tie", "column tie.id"] },
        { id: "db/migrations/2_early.up.sql", ops: ["table early", "column early.id"] },
        { id: "db/migrations/10_late.sql", ops: ["table late", "column late.id"] },
        { id: "db/migrations/011_dbmate.sql", ops: ["table m", "column m.id"] },
      ],
    },
    {
      ns: "sql:diesel",
      migrations: [
        { id: "diesel/2024-01-01-000000_a/up.sql", ops: ["table a", "column a.id"] },
        { id: "diesel/2024-01-02-000000_b/up.sql", ops: ["table b", "column b.id"] },
      ],
    },
  ]);
  assert.deepEqual(r.models, [{ framework: "sql", context: "db", pair: { tools: ["sql"] }, ops: ["table users", "column users.id"] }]);
});

// @req ARCH-35
test("Liquibase: the project is one namespace (the leaf runs every changelog in one order), its files in run order with a sqlFile its own migration; what Liquibase runs is never plain SQL", () => {
  const r = read([
    { path: "src/main/resources/db/changelog/master.xml", text: '<databaseChangeLog>\n<include file="001.xml" relativeToChangelogFile="true"/>\n<changeSet id="2" author="a"><sqlFile path="002.sql" relativeToChangelogFile="true"/></changeSet>\n<changeSet id="3" author="a"><dropTable tableName="users"/></changeSet>\n</databaseChangeLog>' },
    { path: "src/main/resources/db/changelog/001.xml", text: '<databaseChangeLog><changeSet id="1" author="a"><createTable tableName="users"><column name="id" type="int"/></createTable></changeSet></databaseChangeLog>' },
    { path: "src/main/resources/db/changelog/002.sql", text: "create table orders (id int);" },
    { path: "src/main/resources/db/changelog/003.sql", text: "--liquibase formatted sql\n--changeset a:4\ncreate table unused (id int);" },
  ]);
  // The leaf runs every changelog no other includes, in path order, so 003.sql runs before master.xml.
  assert.deepEqual(r.namespaces, [
    {
      ns: "liquibase",
      migrations: [
        { id: "src/main/resources/db/changelog/003.sql", ops: ["table unused", "column unused.id"] },
        { id: "src/main/resources/db/changelog/001.xml", ops: ["table users", "column users.id"] },
        { id: "src/main/resources/db/changelog/002.sql", ops: ["table orders", "column orders.id"] },
        { id: "src/main/resources/db/changelog/master.xml", ops: ["drop table users"] },
      ],
    },
  ]);
  assert.deepEqual(r.models, []);
});

const ef = (id: string, up: string) =>
  `using Microsoft.EntityFrameworkCore.Migrations;\nnamespace App.Migrations\n{\n    [Migration("${id}")]\n    public partial class M${id.slice(-4)} : Migration\n    {\n        protected override void Up(MigrationBuilder mb)\n        {\n${up}\n        }\n    }\n}\n`;

// @req ARCH-35
test("EF Core: one namespace per migrations folder, migrations by id, Sql(…) partly read; entity models pair with EF migrations", () => {
  const r = read([
    { path: "Data/Migrations/20240201000000_Orders.cs", text: ef("20240201000000_Orders", '            mb.AddColumn<int>(name: "Total", table: "Orders", nullable: false);\n            mb.Sql("UPDATE Orders SET Total = 0");') },
    { path: "Data/Migrations/20240101000000_Init.cs", text: ef("20240101000000_Init", '            mb.CreateTable(name: "Orders", columns: table => new { Id = table.Column<int>(type: "int", nullable: false) });') },
    { path: "Data/AppDb.cs", text: "using Microsoft.EntityFrameworkCore;\nclass AppDb : DbContext { public DbSet<Order> Orders { get; set; } }\nclass Order { public int Id { get; set; } public int Total { get; set; } }\n" },
  ]);
  assert.deepEqual(r.namespaces, [
    {
      ns: "efcore:Data/Migrations",
      migrations: [
        { id: "Data/Migrations/20240101000000_Init.cs", ops: ["table Orders", "column Orders.Id"] },
        { id: "Data/Migrations/20240201000000_Orders.cs", ops: ["column Orders.Total"], partly: [{ path: "Data/Migrations/20240201000000_Orders.cs", what: "Sql" }] },
      ],
    },
  ]);
  assert.deepEqual(r.models, [{ framework: "efcore", context: "", pair: { tools: ["efcore"] }, ops: ["table Orders", "column Orders.Id", "column Orders.Total"] }]);
  assert.deepEqual(read([{ path: "Data/Migrations/20240101000000_Init.cs", text: ef("20240101000000_Init", "") }]).models, []);
});

// @req ARCH-35
test("JPA entities pair with Flyway and Liquibase; TypeORM entities with TypeORM migrations, which no 2.14 leaf reads, so they stand alone", () => {
  const r = read([
    { path: "src/main/java/app/User.java", text: "package app;\nimport jakarta.persistence.*;\n@Entity\n@Table(name = \"users\")\npublic class User { @Id Long id; @ManyToOne Org org; }\n" },
    { path: "src/main/java/app/Org.java", text: "package app;\nimport jakarta.persistence.*;\n@Entity\npublic class Org { @Id Long id; }\n" },
    { path: "src/main/java/app/Util.java", text: "package app;\nclass Util {}\n" },
    { path: "web/src/user.ts", text: 'import { Entity, PrimaryGeneratedColumn } from "typeorm";\n@Entity("users")\nexport class User { @PrimaryGeneratedColumn() id: number; }\n' },
    { path: "web/src/types.d.ts", text: 'import "typeorm";\n' },
  ]);
  assert.deepEqual(r.models, [
    { framework: "jpa", context: "", pair: { tools: ["flyway", "liquibase"] }, ops: ["table Org", "column Org.id", "table users", "column users.id", "column users.org_id", "fk users.org_id -> Org"] },
    { framework: "typeorm", context: "", pair: { tools: ["typeorm"] }, ops: ["table users", "column users.id"] },
  ]);
  // A kept file that declares no entity gives no model.
  assert.deepEqual(read([{ path: "A.java", text: "import javax.persistence.Id;\nclass A {}\n" }, { path: "a.ts", text: 'import "typeorm";\n' }]).models, []);
});

// @req ARCH-35
test("the SQL tools read in one order, each taking the files it claims, so a file is one tool's: a Flyway-named file in a Drizzle output folder is Flyway's alone, and plain SQL takes what none claimed", () => {
  const journal = JSON.stringify({ entries: [{ idx: 0, tag: "0000_a" }] });
  const r = read([
    { path: "drizzle/meta/_journal.json", text: journal },
    { path: "drizzle/0000_a.sql", text: "CREATE TABLE `a` (`id` int);" },
    { path: "drizzle/V1__users.sql", text: "create table users (id int);" },
    { path: "db/1_x.sql", text: "create table x (id int);" },
  ]);
  assert.deepEqual(r.namespaces, [
    { ns: "flyway", migrations: [{ id: "drizzle/V1__users.sql", ops: ["table users", "column users.id"] }] },
    { ns: "drizzle:drizzle", migrations: [{ id: "drizzle/0000_a.sql", ops: ["table a", "column a.id"] }] },
    { ns: "sql:db", migrations: [{ id: "db/1_x.sql", ops: ["table x", "column x.id"] }] },
  ]);
});

// @req ARCH-35
test("each reader claims its files by path and keeps only those that can matter; a project without any reads as empty", () => {
  const claims = (p: string) => READERS.filter((r) => r.claims(p)).map((r) => r.id);
  assert.deepEqual(claims("a/b.py"), ["python"]);
  assert.deepEqual(claims("db/x.sql"), ["sql"]);
  assert.deepEqual(claims("changelog.yaml"), ["sql"]);
  assert.deepEqual(claims("changelog.yml"), ["sql"]);
  assert.deepEqual(claims("db.changelog-master.xml"), ["sql"]);
  assert.deepEqual(claims("liquibase.properties"), ["sql"]);
  assert.deepEqual(claims("drizzle/meta/_journal.json"), ["sql"]);
  assert.deepEqual(claims("package.json"), []);
  assert.deepEqual(claims("prisma/schema.prisma"), ["sql"]);
  assert.deepEqual(claims("src/main/java/db/migration/V3__Seed.java"), ["sql", "jvm"]);
  assert.deepEqual(claims("src/main/kotlin/db/migration/R__Views.kt"), ["sql", "jvm"]);
  assert.deepEqual(claims("src/main/java/app/User.java"), ["jvm"]);
  assert.deepEqual(claims("Data/AppDb.cs"), ["efcore"]);
  assert.deepEqual(claims("web/user.ts"), ["node"]);
  assert.deepEqual(claims("web/user.mjs"), ["node"]);
  assert.deepEqual(claims("web/types.d.ts"), []);
  assert.deepEqual(claims("README.md"), []);
  const keeps = (id: string, text: string) => READERS.find((r) => r.id === id)!.keeps(text);
  assert.equal(keeps("sql", "anything"), true);
  assert.equal(keeps("efcore", "class A {}"), true);
  assert.equal(keeps("jvm", "class A {}"), false);
  assert.equal(keeps("jvm", "import javax.persistence.Entity;"), true);
  assert.equal(keeps("node", "export const x = 1;"), false);
  assert.equal(keeps("node", 'import { Entity } from "typeorm";'), true);
  assert.deepEqual(read([]), { namespaces: [], models: [] });
  assert.deepEqual(read([{ path: "README.md", text: "# hi" }]), { namespaces: [], models: [] });
});
