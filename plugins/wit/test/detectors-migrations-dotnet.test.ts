// The migrations-dotnet family (CODE-26, plan §5 Detectors): the schema operations EF Core migrations
// make, read from a project's C# files without running anything. A migration is a class EF discovers
// (a `[Migration]` attribute on one of its partial parts) with an `override` `Up(MigrationBuilder)`;
// the calls on its builder are read as the `sql` family's operations and keyed by its `sqlKey`. `Sql(…)`,
// unknown calls and unreadable names are reported partly read. Down bodies, Designer and snapshot models,
// helpers, test doubles, comments and strings give nothing. The detector is pure, linear and never
// throws, and keeps only names and SQL types. Its accuracy is the sealed `migrations-dotnet` corpus's,
// judged by the one gate (`build/accuracy.ts`).
import assert from "node:assert/strict";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { accuracyGate, type CorpusExpect, scoreCorpus } from "../build/accuracy.ts";
import { scanSource } from "../src/analyze/code/scan.ts";
import { type EfFile, type EfRead, efMigrationKeys, readEfMigrations } from "../src/analyze/detectors/migrations-dotnet.ts";

const CORPUS = join(import.meta.dirname, "corpus", "migrations-dotnet");
const corpus = JSON.parse(readFileSync(join(CORPUS, "expect.json"), "utf8")) as CorpusExpect;
const fixtures = [...new Set([...corpus.positives, ...corpus.negatives].map((l) => l.fixture))].sort();

/** Every file under a fixture folder, as paths relative to it. */
function project(fixture: string): EfFile[] {
  const out: EfFile[] = [];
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

/** A migration file: class `cls` with `[Migration("<id>")]`, the given Up body and any other members. */
const mig = (cls: string, up: string, members = "", id = `20240101000000_${cls}`): EfFile => ({
  path: `Migrations/${id}.cs`,
  text: [
    "using Microsoft.EntityFrameworkCore.Migrations;",
    "",
    "namespace App.Migrations;",
    "",
    `[Migration("${id}")]`,
    `public partial class ${cls} : Migration`,
    "{",
    "    protected override void Up(MigrationBuilder migrationBuilder)",
    "    {",
    up,
    "    }",
    members,
    "}",
    "",
  ].join("\n"),
});
const read = (...fs: EfFile[]) => readEfMigrations(fs);
const keys = (...fs: EfFile[]) => efMigrationKeys(read(...fs));
/** The keys of one migration whose Up body is the given lines. */
const up = (...lines: string[]) => keys(mig("M", lines.join("\n")));
const FILE = "Migrations/20240101000000_M.cs";
const ID = "20240101000000_M";

// ---- the held-out gate ----------------------------------------------------------------------------

// @req CODE-26
test("the sealed migrations-dotnet corpus passes the detector gate: recall's and precision's Wilson 95% lower bounds are both at least 0.90", (t) => {
  const found = Object.fromEntries(fixtures.map((f) => [f, efMigrationKeys(readEfMigrations(project(f)))]));
  const score = scoreCorpus(corpus, found);
  const gate = accuracyGate(score, corpus.gate);
  const fmt = (x: number | null) => (x === null ? "-" : x.toFixed(3));
  t.diagnostic(`TP ${score.tp} of ${score.positives}, FP ${score.fp}; recall ${fmt(gate.recall.value)} (lower ${fmt(gate.recall.lower)}), precision ${fmt(gate.precision.value)} (lower ${fmt(gate.precision.lower)}, n ${gate.precision.n})`);
  const list = (ms: { fixture: string; key: string }[]) => ms.map((m) => `  ${m.fixture}: ${m.key}`).join("\n");
  t.diagnostic(`missed:\n${list(score.missed)}\nextra:\n${list(score.extra)}`);
  assert.equal(corpus.gate, "detector");
  assert.ok(gate.pass, `${gate.reasons.join("; ")}\nmissed:\n${list(score.missed)}\nextra:\n${list(score.extra)}`);
});

// ---- operations -----------------------------------------------------------------------------------

// @req CODE-26
test("a scaffolded migration: CreateTable gives its table, columns with their SQL types and foreign keys, then CreateIndex its index, each with its file and migration id", () => {
  const r = read(
    mig(
      "M",
      `        migrationBuilder.CreateTable(
            name: "Blogs",
            columns: table => new
            {
                BlogId = table.Column<int>(type: "int", nullable: false)
                    .Annotation("SqlServer:Identity", "1, 1"),
                Url = table.Column<string>(type: "nvarchar(max)", nullable: false),
                Rating = table.Column<int>(nullable: true)
            },
            constraints: table =>
            {
                table.PrimaryKey("PK_Blogs", x => x.BlogId);
            });

        migrationBuilder.CreateTable(
            name: "Posts",
            columns: table => new
            {
                PostId = table.Column<int>(type: "int", nullable: false),
                BlogId = table.Column<int>(type: "int", nullable: false)
            },
            constraints: table =>
            {
                table.PrimaryKey("PK_Posts", x => x.PostId);
                table.UniqueConstraint("AK_Posts_PostId", x => x.PostId);
                table.ForeignKey(
                    name: "FK_Posts_Blogs_BlogId",
                    column: x => x.BlogId,
                    principalTable: "Blogs",
                    principalColumn: "BlogId",
                    onDelete: ReferentialAction.Cascade);
            });

        migrationBuilder.CreateIndex(
            name: "IX_Posts_BlogId",
            table: "Posts",
            column: "BlogId");`,
      `
    protected override void Down(MigrationBuilder migrationBuilder)
    {
        migrationBuilder.DropTable(name: "Posts");
        migrationBuilder.DropTable(name: "Blogs");
    }
`,
    ),
  );
  const at = { file: FILE, migration: ID };
  assert.deepEqual(r, {
    ops: [
      { op: "table", table: "Blogs", ...at },
      { op: "column", table: "Blogs", column: "BlogId", type: "int", ...at },
      { op: "column", table: "Blogs", column: "Url", type: "nvarchar(max)", ...at },
      { op: "column", table: "Blogs", column: "Rating", type: null, ...at },
      { op: "table", table: "Posts", ...at },
      { op: "column", table: "Posts", column: "PostId", type: "int", ...at },
      { op: "column", table: "Posts", column: "BlogId", type: "int", ...at },
      { op: "fk", table: "Posts", columns: ["BlogId"], references: "Blogs", refColumns: ["BlogId"], ...at },
      { op: "index", table: "Posts", columns: ["BlogId"], name: "IX_Posts_BlogId", unique: false, ...at },
    ],
    partly: [],
  } satisfies EfRead);
  assert.deepEqual(efMigrationKeys(r), [
    "table Blogs", "column Blogs.BlogId", "column Blogs.Url", "column Blogs.Rating",
    "table Posts", "column Posts.PostId", "column Posts.BlogId", "fk Posts.BlogId -> Blogs", "index Posts(BlogId)",
  ]);
});

// @req CODE-26
test("AddColumn, DropColumn, RenameColumn, RenameTable and DropTable read by name or by position, a schema qualifying the table", () => {
  assert.deepEqual(
    up(
      '        migrationBuilder.AddColumn<DateTime>(name: "CreatedAt", table: "Blogs", type: "datetime2", nullable: false, defaultValue: new DateTime(1, 1, 1));',
      '        migrationBuilder.AddColumn<int>("Rank", "Blogs");',
      '        migrationBuilder.AddColumn<int>("Rank", "Blogs", "int", null, null, false, "dbo");',
      '        migrationBuilder.AddColumn<string>(table: "Blogs", schema: "blog", name: "Slug");',
      '        migrationBuilder.DropColumn(name: "Rating", table: "Blogs", schema: "dbo");',
      '        migrationBuilder.DropColumn("Rating", "Blogs");',
      '        migrationBuilder.RenameColumn(name: "Title", table: "Posts", newName: "Headline");',
      '        migrationBuilder.RenameColumn("Title", "Posts", "Heading", "blog");',
      '        migrationBuilder.RenameTable(name: "Posts", newName: "Articles");',
      '        migrationBuilder.RenameTable("Posts", "blog", "Articles", "news");',
      '        migrationBuilder.RenameTable(name: "Posts", schema: "blog", newSchema: "archive");',
      '        migrationBuilder.RenameTable(name: "Posts", schema: "blog", newName: "Notes");',
      '        migrationBuilder.DropTable(name: "Tags");',
      '        migrationBuilder.DropTable("Tags", "blog");',
    ),
    [
      "column Blogs.CreatedAt", "column Blogs.Rank", "column dbo.Blogs.Rank", "column blog.Blogs.Slug",
      "drop column dbo.Blogs.Rating", "drop column Blogs.Rating",
      "rename column Posts.Title -> Headline", "rename column blog.Posts.Title -> Heading",
      "rename table Posts -> Articles", "rename table blog.Posts -> news.Articles", "rename table blog.Posts -> archive.Posts", "rename table blog.Posts -> Notes",
      "drop table Tags", "drop table blog.Tags",
    ],
  );
  const r = read(mig("M", '        migrationBuilder.AddColumn<string>(name: "Code", table: "T", type: "nvarchar(8)", maxLength: 8);'));
  assert.deepEqual(r.ops, [{ op: "column", table: "T", column: "Code", type: "nvarchar(8)", file: FILE, migration: ID }]);
});

// @req CODE-26
test("CreateIndex and AddForeignKey take one column or a list (new[], new string[], a collection expression), by name or position, with unique and principal columns", () => {
  const r = read(
    mig(
      "M",
      [
        '        migrationBuilder.CreateIndex(name: "IX_A", table: "Posts", column: "BlogId");',
        '        migrationBuilder.CreateIndex("IX_B", "Posts", new[] { "BlogId", "At" }, "blog", true);',
        '        migrationBuilder.CreateIndex(name: "IX_C", table: "Posts", columns: new string[] { "A", "B", }, unique: true, filter: "[A] IS NOT NULL");',
        '        migrationBuilder.CreateIndex(name: "IX_D", table: "Posts", columns: ["C", "D"]);',
        '        migrationBuilder.CreateIndex(name: "IX_E", table: "Posts", columns: new [] { "E" }, descending: new[] { true }, unique: false);',
        '        migrationBuilder.AddForeignKey(name: "FK_1", table: "Posts", column: "BlogId", principalTable: "Blogs", principalColumn: "Id", onDelete: ReferentialAction.Cascade);',
        '        migrationBuilder.AddForeignKey("FK_2", "Lines", new[] { "OrderId", "No" }, "Orders", "sales", "sales", new[] { "Id", "No" });',
        '        migrationBuilder.AddForeignKey(name: "FK_3", table: "Posts", column: "AuthorId", principalTable: "Users");',
        '        migrationBuilder.AddForeignKey(name: "FK_4", schema: "s", table: "Posts", columns: ["A", "B"], principalSchema: "p", principalTable: "Pairs", principalColumns: ["X", "Y"]);',
      ].join("\n"),
    ),
  );
  const at = { file: FILE, migration: ID };
  assert.deepEqual(r.ops, [
    { op: "index", table: "Posts", columns: ["BlogId"], name: "IX_A", unique: false, ...at },
    { op: "index", table: "blog.Posts", columns: ["BlogId", "At"], name: "IX_B", unique: true, ...at },
    { op: "index", table: "Posts", columns: ["A", "B"], name: "IX_C", unique: true, ...at },
    { op: "index", table: "Posts", columns: ["C", "D"], name: "IX_D", unique: false, ...at },
    { op: "index", table: "Posts", columns: ["E"], name: "IX_E", unique: false, ...at },
    { op: "fk", table: "Posts", columns: ["BlogId"], references: "Blogs", refColumns: ["Id"], ...at },
    { op: "fk", table: "sales.Lines", columns: ["OrderId", "No"], references: "sales.Orders", refColumns: ["Id", "No"], ...at },
    { op: "fk", table: "Posts", columns: ["AuthorId"], references: "Users", refColumns: [], ...at },
    { op: "fk", table: "s.Posts", columns: ["A", "B"], references: "p.Pairs", refColumns: ["X", "Y"], ...at },
  ]);
  assert.deepEqual(efMigrationKeys(r).slice(0, 2), ["index Posts(BlogId)", "index blog.Posts(BlogId,At)"]);
  assert.deepEqual(r.partly, []);
});

// @req CODE-26
test("CreateTable: a column is its member or Column(name:), a keyword's @ dropped; foreign keys map members to columns, by name or position, over one or more columns", () => {
  assert.deepEqual(
    up(
      `        migrationBuilder.CreateTable(
            "Orders",
            t => new
            {
                Id = t.Column<long>(nullable: false),
                OrderDate = t.Column<DateTime>(name: "Order Date", type: "datetime", nullable: false),
                @class = t.Column<string>(nullable: true),
                @default = t.Column<bool>(name: "default", nullable: false),
                CustomerId = t.Column<int>(nullable: false).Annotation("A", 1).Annotation("B", "x"),
                Tenant = t.Column<int>(nullable: false),
            },
            "sales",
            t =>
            {
                t.PrimaryKey("PK_Orders", x => new { x.Id, x.Tenant });
                t.ForeignKey("FK_Orders_Customers", x => x.CustomerId, "Customers", "Id");
                t.ForeignKey(name: "FK_Orders_Dates", columns: x => new { x.OrderDate, x.Tenant }, principalTable: "Dates", principalSchema: "cal", principalColumns: new[] { "Day", "Tenant" });
                t.ForeignKey("FK_Orders_Unknown", x => x.Missing, "Others", principalSchema: "o");
                t.CheckConstraint("CK_Orders", "[Id] > 0");
            },
            comment: "Orders placed");`,
      `        migrationBuilder.CreateTable(name: "Tags", schema: "blog", columns: table => new { Id = table.Column<int>() }, constraints: table => table.ForeignKey("FK", x => x.Id, "Tags", "Id"));`,
    ),
    [
      "table sales.Orders", "column sales.Orders.Id", "column sales.Orders.Order Date", "column sales.Orders.class", "column sales.Orders.default", "column sales.Orders.CustomerId", "column sales.Orders.Tenant",
      "fk sales.Orders.CustomerId -> Customers", "fk sales.Orders.Order Date,Tenant -> cal.Dates", "fk sales.Orders.Missing -> o.Others",
      "table blog.Tags", "column blog.Tags.Id", "fk blog.Tags.Id -> Tags",
    ],
  );
});

// ---- which code is a migration's Up ----------------------------------------------------------------

// @req CODE-26
test("only an Up EF discovers: [Migration] on any partial part (the Designer's), override, one MigrationBuilder by any name, block or expression body", () => {
  const main = {
    path: "Migrations/20240105_Init.cs",
    text: `using Microsoft.EntityFrameworkCore.Migrations;
namespace Blog.Migrations
{
    public partial class Init : Migration
    {
        protected override void Up(MigrationBuilder mb)
        {
            if (ActiveProvider == "Microsoft.EntityFrameworkCore.Sqlite") { mb.DropTable("A"); }
            else
            {
                foreach (var t in new[] { "x" }) mb.DropTable(name: "B");
            }
        }

        protected override void Down(MigrationBuilder mb) => mb.CreateTable("A", t => new { Id = t.Column<int>() });
    }
}
`,
  };
  const designer = {
    path: "Migrations/20240105_Init.Designer.cs",
    text: `// <auto-generated />
using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Infrastructure;
using Microsoft.EntityFrameworkCore.Migrations;
namespace Blog.Migrations
{
    [DbContext(typeof(BlogContext))]
    [Migration("20240105_Init")]
    partial class Init
    {
        protected override void BuildTargetModel(ModelBuilder modelBuilder)
        {
            modelBuilder.Entity("Blog.Post", b => { b.Property<int>("Id"); b.ToTable("Posts"); });
        }
    }
}
`,
  };
  const snapshot = {
    path: "Migrations/BlogContextModelSnapshot.cs",
    text: `namespace Blog.Migrations
{
    [DbContext(typeof(BlogContext))]
    partial class BlogContextModelSnapshot : ModelSnapshot
    {
        protected override void BuildModel(ModelBuilder modelBuilder) => modelBuilder.Entity("Blog.Post", b => b.ToTable("Posts"));
    }
}
`,
  };
  const r = read(main, designer, snapshot);
  assert.deepEqual(efMigrationKeys(r), ["drop table A", "drop table B"]);
  assert.deepEqual(r.ops.map((o) => [o.file, o.migration]), [["Migrations/20240105_Init.cs", "20240105_Init"], ["Migrations/20240105_Init.cs", "20240105_Init"]]);
  // Without the Designer, nothing marks Init as a migration EF runs.
  assert.deepEqual(keys(main, snapshot), []);

  const cls = (head: string, body: string) => ({ path: "M.cs", text: `using Microsoft.EntityFrameworkCore.Migrations;\nnamespace N;\n${head}\n{\n${body}\n}\n` });
  const drop = 'b.DropTable("T");';
  assert.deepEqual(keys(cls('[Migration("1_A")] public class A : Migration', `protected override void Up(MigrationBuilder b) => ${drop}`)), ["drop table T"]);
  assert.deepEqual(keys(cls('[Migration("1_A")] public class A : MyBase', `override protected void Up(Microsoft.EntityFrameworkCore.Migrations.MigrationBuilder b) { ${drop} }`)), ["drop table T"]);
  assert.deepEqual(keys(cls('[Microsoft.EntityFrameworkCore.Migrations.MigrationAttribute("1_A")] public class A : Migration', `protected override void Up(MigrationBuilder @b) { @b.DropTable("T"); }`)), ["drop table T"]);
  for (const [head, body] of [
    ["public class A : Migration", `protected override void Up(MigrationBuilder b) { ${drop} }`],
    ['[Migration("1_A")] public class A : Migration', `protected void Up(MigrationBuilder b) { ${drop} }`],
    ['[Migration("1_A")] public class A : Migration', `public static void Up(MigrationBuilder b) { ${drop} }`],
    ['[Migration("1_A")] public class A : Migration', `protected override void Up(MigrationBuilder b, int n) { ${drop} }`],
    ['[Migration("1_A")] public class A : Migration', `protected override void Up(ModelBuilder b) { ${drop} }`],
    ['[Migration("1_A")] public class A : Migration', `protected override void Up() { ${drop} }`],
    ['[Migration("1_A")] public class A : Migration', `protected override void Down(MigrationBuilder b) { ${drop} }`],
    ['[Migration("1_A")] public class A : Migration', `public static void Helper(this MigrationBuilder b) { ${drop} }`],
    ['[Migration("1_A")] public class A : Migration', `private sealed class Inner : Migration { protected override void Up(MigrationBuilder b) { ${drop} } }`],
    ["[Migration(1)] public class M0001 : FluentMigrator.Migration", 'public override void Up() { Create.Table("T"); Delete.Table("T"); }'],
    ['[Migration("1_A")] public interface A', "void Up(MigrationBuilder b);"],
    ['[Migration("1_A")] public struct A', `public override void Up(MigrationBuilder b) { ${drop} }`],
  ])
    assert.deepEqual(keys(cls(head!, body!)), [], `${head} ${body}`);
  // A migration's id is its attribute's literal, else null; a file that isn't C# is not read.
  assert.deepEqual(read(cls("[Migration(Ids.First)] public class A : Migration", `protected override void Up(MigrationBuilder b) { ${drop} }`)).ops.map((o) => o.migration), [null]);
  assert.deepEqual(keys({ path: "M.txt", text: cls('[Migration("1_A")] public class A : Migration', `protected override void Up(MigrationBuilder b) { ${drop} }`).text }), []);
  // Two migrations in one file, each with its own id.
  const two = cls('[Migration("1_A")] public class A : Migration', `protected override void Up(MigrationBuilder b) { b.DropTable("A"); }\n}\n[Migration("2_B")] public class B : Migration\n{\nprotected override void Up(MigrationBuilder b) { b.DropTable("B"); }`);
  assert.deepEqual(read(two).ops.map((o) => [efMigrationKeys({ ops: [o], partly: [] })[0], o.migration]), [["drop table A", "1_A"], ["drop table B", "2_B"]]);
});

// @req CODE-26
test("partly read: Sql, calls EF Core doesn't define, the Operations list and names that aren't literals are reported and give no key; EF's other operations give nothing", () => {
  const r = read(
    mig(
      "M",
      [
        '        migrationBuilder.Sql("UPDATE Posts SET Rating = 0");',
        '        migrationBuilder.AddAuditColumns("Posts");',
        '        migrationBuilder.Operations.Add(new CreateTableOperation { Name = "X" });',
        "        migrationBuilder.CreateTable(name: \"Invoices\", schema: _schema.Name, columns: table => new { Id = table.Column<long>() });",
        '        migrationBuilder.AddColumn<int>(name: "N", table: tableName);',
        '        migrationBuilder.DropTable(name: $"T_{suffix}");',
        '        migrationBuilder.DropTable(name: "A" + suffix);',
        '        migrationBuilder.CreateTable(name: "Built", columns: BuildColumns);',
        '        migrationBuilder.CreateTable(name: "Half", columns: t => new { Id = t.Column<int>(), Odd = 5, Named = t.Column<int>(name: label) });',
        '        migrationBuilder.CreateIndex(name: "IX", table: "T", columns: new[] { "A", b });',
        '        migrationBuilder.CreateTable(name: "Fk", columns: t => new { Id = t.Column<int>() }, constraints: t => t.ForeignKey("FK", x => x.Id, principal));',
        '        migrationBuilder.AlterColumn<string>(name: "Url", table: "Blogs", nullable: true, oldClrType: typeof(string));',
        '        migrationBuilder.DropIndex(name: "IX_Posts_BlogId", table: "Posts");',
        '        migrationBuilder.DropForeignKey(name: "FK_Posts_Blogs", table: "Posts");',
        '        migrationBuilder.EnsureSchema(name: "blog");',
        '        migrationBuilder.InsertData(table: "Tags", columns: new[] { "Id", "Name" }, values: new object[] { 1, "news" });',
        '        migrationBuilder.AddPrimaryKey(name: "PK", table: "T", column: "Id");',
        '        migrationBuilder.AlterDatabase().Annotation("MySql:CharSet", "utf8mb4");',
        '        migrationBuilder.CreateSequence<int>(name: "Seq");',
        '        migrationBuilder.RenameIndex(name: "IX_A", table: "T", newName: "IX_B");',
        "        if (migrationBuilder.IsSqlServer() && migrationBuilder.ActiveProvider != null) { }",
      ].join("\n"),
    ),
  );
  assert.deepEqual(efMigrationKeys(r), ["table Built", "table Half", "column Half.Id", "table Fk", "column Fk.Id"]);
  assert.deepEqual(
    r.partly,
    ["Sql", "AddAuditColumns", "Operations", "CreateTable", "AddColumn", "DropTable", "DropTable", "CreateTable", "CreateTable", "CreateIndex", "CreateTable"].map((call) => ({ call, file: FILE, migration: ID })),
  );
  // Every other operation EF Core defines (constraints, keys, sequences, schemas, AlterTable, seed data) and
  // every provider check gives nothing and is not partly read, by name or bare.
  const others = [
    "AddCheckConstraint", "AddPrimaryKey", "AddUniqueConstraint", "AlterColumn", "AlterDatabase", "AlterSequence", "AlterTable", "CreateSequence",
    "DeleteData", "DropCheckConstraint", "DropForeignKey", "DropIndex", "DropPrimaryKey", "DropSchema", "DropSequence", "DropUniqueConstraint",
    "EnsureSchema", "InsertData", "RenameIndex", "RenameSequence", "RestartSequence", "UpdateData",
    "IsSqlServer", "IsSqlite", "IsNpgsql", "IsMySql", "IsOracle", "IsCosmos", "IsInMemory", "IsRelational",
  ];
  for (const call of others) {
    for (const body of [`        migrationBuilder.${call}(name: "T", table: "T", schema: "s");`, `        migrationBuilder.${call}();`])
      assert.deepEqual(read(mig("M", body)), { ops: [], partly: [] }, body);
  }
});

// @req CODE-26
test("a call that takes the builder as an argument is partly read by its name, its operations being unseen: positional, named, ref, generic, constructed or nested", () => {
  const r = read(
    mig(
      "M",
      [
        '        AuditHelper.AddColumns(migrationBuilder, "T");',
        "        CreateX(migrationBuilder);",
        '        this.Seed(schema: "s", builder: migrationBuilder);',
        "        Tables.Add<Audit, int>(ref migrationBuilder);",
        "        new Auditor(migrationBuilder).Run();",
        "        Outer(Inner(migrationBuilder), 1);",
        "        Outer(Inner(a), x => x, migrationBuilder);",
        "        Pick(c ? a : migrationBuilder);",
        '        migrationBuilder.DropTable("Kept");',
      ].join("\n"),
    ),
  );
  assert.deepEqual(efMigrationKeys(r), ["drop table Kept"]);
  assert.deepEqual(r.partly, ["AddColumns", "CreateX", "Seed", "Add", "Auditor", "Inner", "Outer", "Pick"].map((call) => ({ call, file: FILE, migration: ID })));
  // The builder read, named or grouped but not passed to a call gives nothing: nameof, a member, a tuple, a cast, an
  // array outside any call, a generic head too long to read back, and a call written in a builder call's arguments.
  const none = read(
    mig(
      "M",
      [
        "        var n = nameof(migrationBuilder);",
        "        Log(migrationBuilder.ActiveProvider, migrationBuilder is null);",
        "        var t = (migrationBuilder, 1);",
        "        var c = ((object)migrationBuilder);",
        "        var all = new[] { a, migrationBuilder, b };",
        `        F<${Array.from({ length: 20 }, (_, k) => `T${k}`).join(", ")}>(migrationBuilder);`,
        "        G<int>>(migrationBuilder);",
        '        migrationBuilder.CreateTable(name: "T", columns: t => new { Id = t.Column<int>() }, constraints: t => Helper(migrationBuilder));',
      ].join("\n"),
    ),
  );
  assert.deepEqual(none.partly, []);
  assert.deepEqual(efMigrationKeys(none), ["table T", "column T.Id"]);
});

// @req CODE-26
test("edge shapes: an argument missing, written null or not a name, a list or lambda of another shape, or an empty one, is partly read and gives only what was read", () => {
  const T = (cols: string) => `migrationBuilder.CreateTable(name: "T", columns: t => new { A = t.Column<int>(), B = t.Column<int>() }, constraints: t => { ${cols} });`;
  const cases: [string, string[], string[]][] = [
    ['migrationBuilder.CreateIndex(name: "IX", table: "T", columns: cols);', [], ["CreateIndex"]],
    ['migrationBuilder.CreateIndex(name: "IX", table: "T", columns: new[] { "A" }.ToArray());', [], ["CreateIndex"]],
    ['migrationBuilder.CreateIndex(name: "IX", table: "T", columns: new List<string> { "A", "B" });', ["index T(A,B)"], []],
    ['migrationBuilder.CreateIndex(name: "IX", table: "T", columns: new System.Collections.Generic.List<string> { "A" });', [], ["CreateIndex"]],
    ['migrationBuilder.CreateIndex(name: "IX", table: "T", columns: new[] { A = "x" });', [], ["CreateIndex"]],
    ['migrationBuilder.CreateIndex(name: "IX", table: "T", columns: new string[] { });', [], ["CreateIndex"]],
    ['migrationBuilder.CreateIndex(name: "IX", table: "T");', [], ["CreateIndex"]],
    ['migrationBuilder.CreateIndex(name: ix, table: "T", column: "A", unique: isUnique);', ["index T(A)"], []],
    ["migrationBuilder.DropTable();", [], ["DropTable"]],
    ['migrationBuilder.DropTable(schema: "s");', [], ["DropTable"]],
    ['migrationBuilder.DropTable("T", null);', ["drop table T"], []],
    ["migrationBuilder.RenameTable(name: x);", [], ["RenameTable"]],
    ['migrationBuilder.RenameTable(name: "T", newName: x);', [], ["RenameTable"]],
    ['migrationBuilder.RenameTable(name: "T", newSchema: x);', [], ["RenameTable"]],
    ['migrationBuilder.RenameTable(name: "T", newName: null, newSchema: null);', ["rename table T -> T"], []],
    ['migrationBuilder.DropColumn(name: x, table: "T");', [], ["DropColumn"]],
    ['migrationBuilder.DropColumn(name: "C", table: x);', [], ["DropColumn"]],
    ['migrationBuilder.RenameColumn(name: "C", table: "T", newName: x);', [], ["RenameColumn"]],
    ['migrationBuilder.AddColumn<int>(name: "C", table: "T", type: sqlType);', ["column T.C"], []],
    ['migrationBuilder.AddForeignKey(name: "FK", table: "T", column: "A");', [], ["AddForeignKey"]],
    ['migrationBuilder.AddForeignKey(name: "FK", table: "T", column: "A", principalTable: "P", principalSchema: s);', [], ["AddForeignKey"]],
    ['migrationBuilder.AddForeignKey(name: "FK", table: "T", column: "A", principalTable: "P", principalColumns: cols);', [], ["AddForeignKey"]],
    ['migrationBuilder.CreateTable(columns: t => new { A = t.Column<int>() });', [], ["CreateTable"]],
    ['migrationBuilder.CreateTable(name: x, columns: t => new { A = t.Column<int>() });', [], ["CreateTable"]],
    ['migrationBuilder.CreateTable(name: "T");', ["table T"], ["CreateTable"]],
    ['migrationBuilder.CreateTable(name: "T", columns: t => t.Build());', ["table T"], ["CreateTable"]],
    [`migrationBuilder.CreateTable(name: "T", columns: t => new { ${"L".repeat(129)} = t.Column<int>(), A = t.Column<int>(name: x), B = t.Other<int>(), C = t.Column, D = t.Column<int> });`, ["table T"], ["CreateTable"]],
    ['migrationBuilder.CreateTable(name: "T", columns: t => new { A = t.Column<int>() }, constraints: null);', ["table T", "column T.A"], []],
    ['migrationBuilder.CreateTable(name: "T", columns: t => new { A = t.Column<int>() }, constraints: BuildConstraints);', ["table T", "column T.A"], ["CreateTable"]],
    [T('t.ForeignKey("FK", principalTable: "P");'), ["table T", "column T.A", "column T.B"], ["CreateTable"]],
    [T('t.ForeignKey("FK", cols, "P");'), ["table T", "column T.A", "column T.B"], ["CreateTable"]],
    [T('t.ForeignKey("FK", x => x.A + 1, "P");'), ["table T", "column T.A", "column T.B"], ["CreateTable"]],
    [T('t.ForeignKey("FK", x => new { x.A }.ToString(), "P");'), ["table T", "column T.A", "column T.B"], ["CreateTable"]],
    [T('t.ForeignKey("FK", x => new { Key = x.A }, "P");'), ["table T", "column T.A", "column T.B"], ["CreateTable"]],
    [T('t.ForeignKey("FK", x => new { x.A.B }, "P");'), ["table T", "column T.A", "column T.B"], ["CreateTable"]],
    [T('t.ForeignKey("FK", x => new { }, "P");'), ["table T", "column T.A", "column T.B"], ["CreateTable"]],
    [T('t.ForeignKey("FK", x => new { x.A, x.Other }, "P"); t.ForeignKey; u.ForeignKey("FK", x => x.B, "Q");'), ["table T", "column T.A", "column T.B", "fk T.A,Other -> P"], []],
  ];
  for (const [line, want, calls] of cases) {
    const r = read(mig("M", `        ${line}`));
    assert.deepEqual([efMigrationKeys(r), r.partly.map((p) => p.call)], [want, calls], line);
  }
});

// @req CODE-26
test("names: regular and verbatim literals with escapes, nameof's last name, and const strings declared anywhere in the same file", () => {
  const consts = {
    path: "Migrations/2_Names.cs",
    text: `using Microsoft.EntityFrameworkCore.Migrations;
namespace App.Migrations;
static class Names { public const string Schema = "admin", Regions = "Regions"; internal const string Quoted = @"Q""t"; }
[Migration("2_Names")]
public class Names2 : Migration
{
    private const string Table = "Tenants";
    private const int Width = 5;
    private static readonly string NotConst = "Nope";
    protected override void Up(MigrationBuilder migrationBuilder)
    {
        migrationBuilder.AddColumn<string>(name: nameof(Tenant.Region), schema: Schema, table: Table);
        migrationBuilder.CreateTable(name: Regions, schema: Schema, columns: t => new { Code = t.Column<string>(name: Quoted) });
        migrationBuilder.DropTable(name: @"Old""Name");
        migrationBuilder.DropTable(name: "\\u00C9tudiants\\tx");
        migrationBuilder.DropTable(name: NotConst);
        migrationBuilder.DropTable(name: Names.Schema);
        migrationBuilder.DropTable(name: Missing);
        migrationBuilder.DropTable(name: """raw""");
    }
}
`,
  };
  const r = read(consts);
  assert.deepEqual(efMigrationKeys(r), ["column admin.Tenants.Region", "table admin.Regions", 'column admin.Regions.Q"t', 'drop table Old"Name', "drop table Étudiants\tx"]);
  assert.deepEqual(r.partly.map((p) => p.call), ["DropTable", "DropTable", "DropTable", "DropTable"]);
  // A name is at most 128 characters, and never empty.
  const long = "x".repeat(128);
  assert.deepEqual(up(`        migrationBuilder.DropTable("${long}");`, `        migrationBuilder.DropTable("${long}y");`, '        migrationBuilder.DropTable("");'), [`drop table ${long}`]);
});

// @req CODE-26
test("lookalikes give nothing: comments, doc comments, strings of every kind, preprocessor lines, other receivers and calls outside a migration", () => {
  assert.deepEqual(
    up(
      '        // migrationBuilder.DropTable("A");',
      '        /* migrationBuilder.CreateTable(name: "B", columns: t => new { Id = t.Column<int>() }); */',
      '        /// <code>migrationBuilder.DropTable("C")</code>',
      '        var s = "migrationBuilder.DropTable(\\"D\\")";',
      '        var v = @"migrationBuilder.DropTable(""E"")";',
      '        var i = $"migrationBuilder.DropTable({s})";',
      '        var raw = """migrationBuilder.DropTable("F")""";',
      "        var c = 'm';",
      '#error migrationBuilder.DropTable("G")',
      '        other.DropTable("H");',
      '        this.migrationBuilder.DropTable("I");',
      '        Builder.migrationBuilder.DropTable("J");',
      "        migrationBuilder.DropTable;",
      '        migrationBuilder.DropTable("K");',
    ),
    ["drop table K"],
  );
  const tests = {
    path: "test/GeneratorTests.cs",
    text: `public class GeneratorTests
{
    public void Creates()
    {
        var migrationBuilder = new MigrationBuilder("Microsoft.EntityFrameworkCore.SqlServer");
        migrationBuilder.CreateTable(name: "Widgets", columns: t => new { Id = t.Column<int>() });
    }
}
`,
  };
  assert.deepEqual(keys(tests), []);
});

// ---- hostile inputs -------------------------------------------------------------------------------

// @req CODE-26
test("poisoned and Unicode names are kept as data: prototype names, non-Latin names and bidi marks, and no object is touched", () => {
  assert.deepEqual(
    up(
      '        migrationBuilder.CreateTable(name: "__proto__", columns: t => new { constructor = t.Column<int>(), toString = t.Column<string>(), hasOwnProperty = t.Column<bool>() }, constraints: t => t.ForeignKey("FK", x => x.constructor, "constructor"));',
      '        migrationBuilder.CreateTable(name: "顧客", columns: t => new { 番号 = t.Column<int>(), Größe = t.Column<int>(name: "a\u202eb") });',
      '        migrationBuilder.RenameColumn(name: "名前", table: "顧客", newName: "氏名");',
    ),
    [
      "table __proto__", "column __proto__.constructor", "column __proto__.toString", "column __proto__.hasOwnProperty", "fk __proto__.constructor -> constructor",
      "table 顧客", "column 顧客.番号", "column 顧客.a\u202eb", "rename column 顧客.名前 -> 氏名",
    ],
  );
  assert.equal(({} as Record<string, unknown>).constructor, Object);
  assert.equal(({} as Record<string, unknown>).Id, undefined);
  // A builder call named like an object's own property is a call EF Core doesn't define: partly read, never a throw.
  const proto = ["constructor", "__proto__", "toString", "hasOwnProperty", "valueOf"];
  const r = read(mig("M", proto.map((call) => `        migrationBuilder.${call}(name: "T", x: 1);`).join("\n")));
  assert.deepEqual(r, { ops: [], partly: proto.map((call) => ({ call, file: FILE, migration: ID })) });
});

// @req CODE-26
test("only names and SQL types are kept: a planted secret in a default, a comment, computed or default SQL, a Sql call, seed data or a connection string is never in the answer", () => {
  const secrets = ["hunter2", "sk_live_51Hx", "AKIAIOSFODNN7EXAMPLE", "ghp_planted", "xoxb-planted", "PLANTED"];
  const r = read(
    mig(
      "M",
      [
        '        migrationBuilder.CreateTable(name: "Accounts", columns: t => new { Id = t.Column<int>(comment: "hunter2"), Key = t.Column<string>(defaultValue: "sk_live_51Hx", defaultValueSql: "\'AKIAIOSFODNN7EXAMPLE\'", computedColumnSql: "ghp_planted") }, comment: "xoxb-planted");',
        '        migrationBuilder.Sql("CREATE LOGIN app WITH PASSWORD = \'hunter2\'");',
        '        migrationBuilder.InsertData(table: "Accounts", columns: new[] { "Key" }, values: new object[] { "sk_live_51Hx" });',
        '        migrationBuilder.AddColumn<string>(name: "Token", table: "Accounts", defaultValue: "PLANTED", comment: "PLANTED");',
        '        migrationBuilder.CreateIndex(name: "IX", table: "Accounts", column: "Key", filter: "[Key] <> \'hunter2\'");',
        '        // Password=hunter2',
      ].join("\n"),
      '    private const string Conn = "Server=db;Password=hunter2";\n',
    ),
  );
  assert.deepEqual(efMigrationKeys(r), ["table Accounts", "column Accounts.Id", "column Accounts.Key", "column Accounts.Token", "index Accounts(Key)"]);
  const all = JSON.stringify(r);
  for (const s of secrets) assert.ok(!all.includes(s), s);
  // A literal a call names where a table or column belongs is a name, kept as written: that is all a migration says.
  assert.deepEqual(up('        migrationBuilder.DropTable("x");'), ["drop table x"]);
  // A SQL type or a migration id is kept at most 128 characters long, as names are; a longer one is null.
  const fits = "y".repeat(128);
  const long = `nvarchar(max) ${"hunter2".repeat(20)}`;
  const typed = (id: string) =>
    read(mig("M", [`        migrationBuilder.AddColumn<string>(name: "A", table: "T", type: "${fits}");`, `        migrationBuilder.AddColumn<string>(name: "B", table: "T", type: "${long}");`, `        migrationBuilder.CreateTable(name: "U", columns: t => new { C = t.Column<string>(type: "${long}"), D = t.Column<string>(type: "${fits}") });`].join("\n"), "", id));
  const kept = typed(fits);
  assert.deepEqual(kept.ops.map((o) => [o.op === "column" ? o.type : null, o.migration]), [[fits, fits], [null, fits], [null, fits], [null, fits], [fits, fits]]);
  const cut = typed(`${fits}9`);
  assert.deepEqual(cut.ops.map((o) => o.migration), [null, null, null, null, null]);
  assert.ok(!JSON.stringify([kept, cut]).includes("hunter2"));
});

/** Every key and partly-read entry is well formed. */
function wellFormed(r: EfRead, what: string) {
  assert.ok(Array.isArray(r.ops) && Array.isArray(r.partly), what);
  for (const k of efMigrationKeys(r)) assert.match(k, /^(table|column|fk|index|rename table|rename column|drop table|drop column) /, what);
  for (const p of r.partly) assert.ok(typeof p.call === "string" && typeof p.file === "string", what);
}

/** A seeded pseudo-random source. */
const prng = (seed: number) => () => ((seed = (seed * 1103515245 + 12345) % 2 ** 31) / 2 ** 31);

// @req CODE-26
test("never throws: truncations of every corpus file, random damage, garbage, lone surrogates and inputs that aren't files give a well-formed answer", () => {
  for (const f of fixtures)
    for (const file of project(f)) {
      if (!file.path.endsWith(".cs")) continue;
      const step = Math.max(3, Math.ceil(file.text.length / 120));
      for (let k = 0; k <= file.text.length; k += step) wellFormed(readEfMigrations([{ path: file.path, text: file.text.slice(0, k) }]), `${f}/${file.path} cut at ${k}`);
    }
  const rand = prng(26);
  const alphabet = ["migrationBuilder", ".", "CreateTable", "AddColumn", "ForeignKey", "Column", "<", ">", "(", ")", "{", "}", "[", "]", ",", ";", ":", "=", "=>", "new", "name", "x", '"', "@", "$", "'", "//", "/*", "*/", "\n", " ", "\ud800", "é", "\u0000", "Up", "override", "Migration", "class", "#if"];
  const head = '[Migration("1_A")] public class A : Migration { protected override void Up(MigrationBuilder migrationBuilder) {';
  for (let i = 0; i < 1500; i++) {
    const noise = Array.from({ length: Math.floor(rand() * 60) }, () => alphabet[Math.floor(rand() * alphabet.length)]).join("");
    wellFormed(readEfMigrations([{ path: "a.cs", text: noise }, { path: "b.cs", text: head + noise }]), JSON.stringify(noise));
  }
  for (const bad of [undefined, null, 42, "x", [null], [{}], [{ path: 1, text: "x" }], [{ path: "a.cs", text: 5 }], [{ path: "a.cs" }]])
    wellFormed(readEfMigrations(bad as unknown as EfFile[]), JSON.stringify(bad));
});

// @req CODE-26
test("deep nesting and huge argument lists are read without running out of stack", () => {
  const deep = (n: number) => `migrationBuilder.DropTable(${"(".repeat(n)}"T"${")".repeat(n)});\nmigrationBuilder.DropTable("U");`;
  assert.deepEqual(up(deep(100_000)), ["drop table U"]);
  const wide = `migrationBuilder.CreateTable(name: "W", columns: t => new { ${Array.from({ length: 50_000 }, (_, i) => `C${i} = t.Column<int>()`).join(", ")} });`;
  assert.equal(up(wide).length, 50_001);
  const lambdas = `migrationBuilder.CreateTable(name: "L", columns: ${"t => ".repeat(50_000)}new { Id = t.Column<int>() });`;
  assert.deepEqual(up(lambdas), ["table L", "column L.Id"]);
});

/** Steps for reading a project, from the reader's step counter (passed in: the detector keeps no state). */
const workOf = (fs: EfFile[]) => {
  const work = { n: 0 };
  readEfMigrations(fs, { work });
  return work.n;
};
const size = (fs: EfFile[]) => fs.reduce((a, f) => a + f.path.length + f.text.length, 0);

/** The linear-work budget: steps per input character. */
const STEPS_PER_CHAR = 8;

// @req CODE-26
test("linear work: doubling the input at most doubles the steps, pathological inputs included, within the per-character budget", () => {
  const all = fixtures.flatMap(project);
  const body = (k: number, line: (i: number) => string) => [mig("M", Array.from({ length: k }, (_, i) => line(i)).join("\n"))];
  const units: [string, (k: number) => EfFile[]][] = [
    ["the corpus", (k) => Array.from({ length: k }, (_, i) => all.map((f) => ({ path: `r${i}/${f.path}`, text: f.text }))).flat()],
    ["many operations", (k) => body(40 * k, (i) => `migrationBuilder.AddColumn<int>(name: "C${i}", table: "T", schema: "s");`)],
    ["many columns", (k) => body(1, () => `migrationBuilder.CreateTable(name: "T", columns: t => new { ${Array.from({ length: 40 * k }, (_, i) => `C${i} = t.Column<int>(name: "c${i}")`).join(", ")} });`)],
    ["many foreign keys over many columns", (k) => body(1, () => `migrationBuilder.CreateTable(name: "T", columns: t => new { ${Array.from({ length: 20 * k }, (_, i) => `C${i} = t.Column<int>()`).join(", ")} }, constraints: t => { ${Array.from({ length: 20 * k }, (_, i) => `t.ForeignKey("F${i}", x => new { ${Array.from({ length: 5 }, (_, j) => `x.C${(i + j) % (20 * k)}`).join(", ")} }, "P");`).join(" ")} });`)],
    ["long column lists", (k) => body(1, () => `migrationBuilder.CreateIndex("IX", "T", new[] { ${Array.from({ length: 60 * k }, (_, i) => `"c${i}"`).join(", ")} });`)],
    ["many constants", (k) => [{ path: "a.cs", text: Array.from({ length: 40 * k }, (_, i) => `const string K${i} = "v${i}";`).join("\n") + "\n" + mig("M", Array.from({ length: 40 * k }, (_, i) => `migrationBuilder.DropTable(K${i});`).join("\n")).text }]],
    ["many partly read calls", (k) => body(40 * k, (i) => `migrationBuilder.Sql("UPDATE T SET A = ${i}");`)],
    ["many migrations", (k) => Array.from({ length: 10 * k }, (_, i) => mig(`M${i}`, `migrationBuilder.DropTable("T${i}");`))],
    ["many partial parts", (k) => Array.from({ length: 10 * k }, (_, i) => ({ path: `p${i}.cs`, text: `[Migration("1_A")] public partial class A : Migration { protected override void Up${i}(MigrationBuilder b) { } }` }))],
    ["unclosed calls", (k) => body(1, () => `migrationBuilder.CreateTable(name: "T", columns: t => new { ${"A = t.Column<int>(, ".repeat(50 * k)}`)],
    ["unclosed generics", (k) => body(1, () => "migrationBuilder.AddColumn<".repeat(100 * k))],
    ["deep parentheses", (k) => body(1, () => `migrationBuilder.DropTable(${"(".repeat(200 * k)}"T"${")".repeat(200 * k)});`)],
    ["nested lambdas", (k) => body(1, () => `migrationBuilder.CreateTable(name: "T", columns: ${"t => ".repeat(100 * k)}new { Id = t.Column<int>() });`)],
    ["receivers without calls", (k) => body(1, () => "migrationBuilder.".repeat(200 * k))],
  ];
  for (const [what, make] of units) {
    const w1 = workOf(make(10));
    const w2 = workOf(make(20));
    assert.ok(w1 > 0, `${what}: the counter passed in is counted`);
    assert.ok(w2 <= 2.2 * w1, `${what}: ${w1} -> ${w2}`);
    assert.ok(w2 <= STEPS_PER_CHAR * size(make(20)), `${what}: ${w2} steps for ${size(make(20))} chars`);
  }
});

// @req CODE-26
test("on real projects the detector's work stays within 1.3 times the code scan's for the same files", () => {
  for (const f of fixtures) {
    const fs = project(f).filter((x) => x.path.endsWith(".cs"));
    const mine = { n: 0 };
    const scan = { n: 0 };
    readEfMigrations(fs, { work: mine });
    for (const x of fs) scanSource(x.path, x.text, { work: scan });
    assert.ok(mine.n <= 1.3 * scan.n, `${f}: ${mine.n} steps against the scan's ${scan.n}`);
  }
});
