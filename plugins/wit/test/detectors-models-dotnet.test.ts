// The models-dotnet family (CODE-24, plan §5 Detectors): EF Core tables, columns and foreign keys read
// from a project's C# files without running anything, keyed `table <name>`, `column <table>.<column>`
// and `fk <table>.<column> -> <table>`. A context's DbSets, OnModelCreating and entity configurations
// register entities, navigations reach more, and data annotations and the fluent ToTable, HasColumnName,
// Ignore, OwnsOne and HasNoKey name or drop them. [NotMapped], owned and keyless types, DTOs, comments
// and strings give none. The detector is pure, linear and never throws, and keeps only names. Its
// accuracy is the sealed `models-dotnet` corpus's, judged by the one gate (`build/accuracy.ts`).
import assert from "node:assert/strict";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { accuracyGate, type CorpusExpect, scoreCorpus } from "../build/accuracy.ts";
import { scanSource } from "../src/analyze/code/scan.ts";
import { dotnetModels } from "../src/analyze/detectors/models-dotnet.ts";

type F = [string, string];
const cs = (path: string, ...lines: string[]): F => [path, lines.join("\n") + "\n"];
const files = (fs: F[]) => fs.map(([path, text]) => ({ path, text }));
const keys = (...fs: F[]) => dotnetModels(files(fs)).map((e) => e.key);
/** A context file in namespace App with the given members. */
const ctx = (...members: string[]) => cs("Data/AppDb.cs", "using Microsoft.EntityFrameworkCore;", "namespace App;", "public class AppDb : DbContext", "{", ...members, "}");
/** Entity classes in namespace App. */
const model = (...lines: string[]) => cs("Models/Model.cs", "namespace App;", ...lines);
const CORPUS = join(import.meta.dirname, "corpus", "models-dotnet");

/** Every project of the sealed corpus: its fixture folder and its files (path relative to the corpus). */
function projects(): [string, F[]][] {
  const walk = (rel: string): F[] =>
    readdirSync(join(CORPUS, rel))
      .sort()
      .flatMap((name) => {
        const path = `${rel}/${name}`;
        return statSync(join(CORPUS, path)).isDirectory() ? walk(path) : [[path, readFileSync(join(CORPUS, path), "utf8")] as F];
      });
  return readdirSync(join(CORPUS, "fixtures"))
    .sort()
    .map((p) => [`fixtures/${p}`, walk(`fixtures/${p}`)]);
}

// ---- tables and columns ---------------------------------------------------------------------------

// @req CODE-24
test("a context's DbSets name tables, public read-write scalar properties are columns, and a navigation with a matching property is a foreign key", () => {
  assert.deepEqual(
    keys(
      ctx("    public DbSet<Blog> Blogs { get; set; }", "    public DbSet<Post> Posts => Set<Post>();"),
      model(
        "public class Blog",
        "{",
        "    public int BlogId { get; set; }",
        '    public string Url { get; set; } = "";',
        "    public int? Rating { get; init; }",
        "    public Guid Key { get; set; }",
        "    public DateTimeOffset At { get; set; }",
        "    public byte[] Hash { get; set; }",
        "    public System.DateTime When { get; set; }",
        "    public Nullable<decimal> Price { get; set; }",
        "    public List<string> Tags { get; set; }",
        "    public int[] Scores { get; set; }",
        "    public Dictionary<string, int> Map { get; set; }",
        "    public Money Total { get; set; }",
        "    public (int, string) Pair { get; set; }",
        "    public string ReadOnly { get; }",
        "    public string Computed => Url;",
        "    public string Bodies { get => _b; set => _b = value; }",
        "    private string _b;",
        "    public string Field;",
        '    public const string Kind = "blog";',
        "    internal string Hidden { get; set; }",
        "    private protected string Guarded { get; set; }",
        "    public static int Count { get; set; }",
        '    public string Method() => "";',
        "    public Blog() { Url = \"x\"; }",
        "    public List<Post> Posts { get; } = new();",
        "    public int this[int i] { get => i; set { } }",
        "    public event EventHandler Changed;",
        "}",
        "public class Post",
        "{",
        "    public int Id { get; set; }",
        "    public int BlogId { get; set; }",
        "    public Blog Blog { get; set; } = null!;",
        "    public string Title { get; set; }",
        "}",
      ),
    ),
    [
      "table Blogs", "column Blogs.BlogId", "column Blogs.Url", "column Blogs.Rating", "column Blogs.Key", "column Blogs.At", "column Blogs.Hash",
      "column Blogs.When", "column Blogs.Price", "column Blogs.Tags", "column Blogs.Scores", "column Blogs.Bodies",
      "table Posts", "column Posts.Id", "column Posts.BlogId", "fk Posts.BlogId -> Blogs", "column Posts.Title",
    ],
  );
});

// @req CODE-24
test("a table is the fluent ToTable, else [Table], else the DbSet's name, else the class's, with a literal schema; a name that isn't a literal identifier gives nothing", () => {
  assert.deepEqual(
    keys(
      ctx(
        "    public DbSet<A> As { get; set; }",
        "    public DbSet<B> Bs { get; set; }",
        "    public DbSet<C> Cs { get; set; }",
        "    public DbSet<D> Ds { get; set; }",
        "    public DbSet<H> Hs { get; set; }",
        "    public DbSet<I> Is { get; set; }",
        "    protected override void OnModelCreating(ModelBuilder modelBuilder)",
        "    {",
        '        modelBuilder.Entity<A>().ToTable("a_table");',
        '        modelBuilder.Entity<B>(b => { b.ToTable("b_table", "s1"); });',
        '        modelBuilder.Entity<E>().ToTable("e_table", schema: "s2");',
        "        modelBuilder.Entity<F>();",
        "        modelBuilder.Entity<G>().ToTable(nameof(G));",
        "        modelBuilder.Entity<J>().ToTable(Names.J);",
        "        modelBuilder.Entity<K>().ToTable(t => t.HasComment(\"k\"));",
        "    }",
      ),
      model(
        '[Table("ignored_by_fluent")] public class A { public int Id { get; set; } }',
        "public class B { public int Id { get; set; } }",
        '[Table("c_table", Schema = "s3")] public class C { public int Id { get; set; } }',
        "public class D { public int Id { get; set; } }",
        "public class E { public int Id { get; set; } }",
        "public class F { public int Id { get; set; } public J Link { get; set; } }",
        "public class G { public int Id { get; set; } }",
        "[Table(TableNames.H)] public class H { public int Id { get; set; } }",
        '[Table("has space")] public class I { public int Id { get; set; } }',
        "public class J { public int Id { get; set; } public F Owner { get; set; } }",
        "public class K { public int Id { get; set; } }",
      ),
    ),
    [
      "table a_table", "column a_table.Id", "table s1.b_table", "column s1.b_table.Id", "table s3.c_table", "column s3.c_table.Id", "table Ds", "column Ds.Id",
      "table s2.e_table", "column s2.e_table.Id", "table F", "column F.Id", "table G", "column G.Id", "table K", "column K.Id",
    ],
  );
});

// @req CODE-24
test("a column is named by the fluent HasColumnName, else [Column], else the property; [NotMapped] and Ignore drop it, and an entity configuration applies to its type", () => {
  assert.deepEqual(
    keys(
      ctx("    public DbSet<Other> Others { get; set; }"),
      model(
        "public class Person",
        "{",
        "    public int Id { get; set; }",
        '    [Column("full_name")] public string Name { get; set; }',
        '    [Column(TypeName = "money")] public decimal Pay { get; set; }',
        "    [NotMapped] public string Temp { get; set; }",
        "    public string Nick { get; set; }",
        "    public string Mail { get; set; }",
        "    [Column(Constants.X)] public string Weird { get; set; }",
        '    [System.ComponentModel.DataAnnotations.Schema.ColumnAttribute("qualified")] public string Q { get; set; }',
        '    [Key, Column("code", Order = 1)] public string Code { get; set; }',
        '    [property: Column("prop_col")] public string Pc { get; set; }',
        "    [Column(nameof(List<int>))] public string Gen { get; set; }",
        '    [Column($"interp")] public string Interp { get; set; }',
        '    [Column("""raw""")] public string Raw { get; set; }',
        '    [Column("a\\u0062c")] public string Esc { get; set; }',
        '    [Column("tab\\tx")] public string Tab { get; set; }',
        '    [Column("back\\\\slash")] public string Back { get; set; }',
        "    public string Odd { get; set; }",
        "}",
        "public class Other { public int Id { get; set; } public string Nick { get; set; } }",
      ),
      cs(
        "Data/PersonConfig.cs",
        "namespace App;",
        "internal sealed class PersonConfig : IEntityTypeConfiguration<Person>",
        "{",
        "    public void Configure(EntityTypeBuilder<Person> b)",
        "    {",
        '        b.ToTable("people");',
        '        b.Property(p => p.Nick).HasMaxLength(9).HasConversion<string>().HasColumnName("nick_name");',
        "        b.Ignore(p => p.Mail);",
        '        b.Property(p => p.Name).HasColumnName("display");',
        "        b.Property(p => p.Odd).HasColumnName(Names.Odd);",
        "    }",
        "}",
      ),
    ),
    [
      "table Others", "column Others.Id", "column Others.Nick",
      "table people", "column people.Id", "column people.display", "column people.Pay", "column people.nick_name", "column people.qualified", "column people.code", "column people.prop_col", "column people.abc",
    ],
  );
});

// ---- foreign keys ---------------------------------------------------------------------------------

// @req CODE-24
test("a reference navigation's key is the [ForeignKey] property on either side, else <nav><key>, <nav>Id, <principal><key> or <principal>Id, else a shadow", () => {
  assert.deepEqual(
    keys(
      ctx("    public DbSet<Author> Authors { get; set; }", "    public DbSet<Book> Books { get; set; }", "    public DbSet<Note> Notes { get; set; }"),
      model(
        "public class Author { public int AuthorId { get; set; } public string Name { get; set; } }",
        "public class Book",
        "{",
        "    public int Id { get; set; }",
        "    public int WriterRef { get; set; }",
        "    [ForeignKey(nameof(WriterRef))] public Author Writer { get; set; }",
        '    [ForeignKey("Editor")] public int EditorKey { get; set; }',
        "    public Author Editor { get; set; }",
        "    public int ReviewerAuthorId { get; set; }",
        "    public Author Reviewer { get; set; }",
        "    public int translatorid { get; set; }",
        "    public Author Translator { get; set; }",
        "    public Author Illustrator { get; set; }",
        '    [ForeignKey("Missing")] public Author Narrator { get; set; }',
        "    [ForeignKey(Keys.Colorist)] public Author Colorist { get; set; }",
        "}",
        "public class Note",
        "{",
        "    public int Id { get; set; }",
        '    [Column("author_ref")] public int AuthorId { get; set; }',
        "    public Author Author { get; set; }",
        "}",
      ),
    ),
    [
      "table Authors", "column Authors.AuthorId", "column Authors.Name",
      "table Books", "column Books.Id", "column Books.WriterRef", "fk Books.WriterRef -> Authors", "column Books.EditorKey", "fk Books.EditorKey -> Authors",
      "column Books.ReviewerAuthorId", "fk Books.ReviewerAuthorId -> Authors", "column Books.translatorid", "fk Books.translatorid -> Authors",
      "column Books.IllustratorAuthorId", "fk Books.IllustratorAuthorId -> Authors", "column Books.Missing", "fk Books.Missing -> Authors",
      "table Notes", "column Notes.Id", "column Notes.author_ref", "fk Notes.author_ref -> Authors",
    ],
  );
});

// @req CODE-24
test("one-to-one, one-to-many without a reference back, self references and many-to-many join tables; a composite or missing key gives no foreign key", () => {
  assert.deepEqual(
    keys(
      ctx(
        "    public DbSet<User> Users { get; set; }",
        "    public DbSet<Profile> Profiles { get; set; }",
        "    public DbSet<Login> Logins { get; set; }",
        "    public DbSet<Group> Groups { get; set; }",
        "    public DbSet<Ref> Refs { get; set; }",
        "    public DbSet<Node> Nodes { get; set; }",
      ),
      model(
        "public class User",
        "{",
        "    public Guid Id { get; set; }",
        "    public Profile Profile { get; set; }",
        "    public ICollection<Login> Logins { get; }",
        "    public ICollection<Device> Devices { get; set; }",
        "    public ICollection<Group> Groups { get; set; }",
        "    public int? ManagerId { get; set; }",
        "    public User? Manager { get; set; }",
        "    public List<User> Reports { get; set; }",
        "}",
        "public class Profile { public int Id { get; set; } public Guid UserId { get; set; } public User User { get; set; } }",
        "public class Login { public int Id { get; set; } public Guid UserId { get; set; } }",
        "public class Device { public int Id { get; set; } }",
        "public class Group { public int GroupId { get; set; } public ICollection<User> Members { get; set; } }",
        "public class Pair { [Key] public int A { get; set; } [Key] public int B { get; set; } public ICollection<Pair> Peers { get; set; } }",
        "[PrimaryKey(nameof(X), nameof(Y))] public class Duo { public int X { get; set; } public int Y { get; set; } }",
        "public class Ref { public int Id { get; set; } public Pair Pair { get; set; } public Duo Duo { get; set; } public NoKey NoKey { get; set; } public ICollection<Lone> Lones { get; set; } }",
        "public class NoKey { public string Name { get; set; } }",
        "public class Node { public int Id { get; set; } public Node Next { get; set; } }",
        "public class Lone { public int Id { get; set; } public ICollection<Ref> Refs { get; set; } }",
      ),
    ),
    [
      "table Users", "column Users.Id", "column Users.ManagerId", "fk Users.ManagerId -> Users",
      "table Profiles", "column Profiles.Id", "column Profiles.UserId", "fk Profiles.UserId -> Users",
      "table Logins", "column Logins.Id", "column Logins.UserId", "fk Logins.UserId -> Users",
      "table Groups", "column Groups.GroupId",
      "table Refs", "column Refs.Id",
      "table Nodes", "column Nodes.Id", "column Nodes.NextId", "fk Nodes.NextId -> Nodes",
      "table Device", "column Device.Id", "column Device.UserId", "fk Device.UserId -> Users",
      "table Pair", "column Pair.A", "column Pair.B",
      "table Duo", "column Duo.X", "column Duo.Y",
      "table NoKey", "column NoKey.Name",
      "table Lone", "column Lone.Id",
      "table GroupUser", "column GroupUser.GroupsGroupId", "fk GroupUser.GroupsGroupId -> Groups", "column GroupUser.MembersId", "fk GroupUser.MembersId -> Users",
      "table LoneRef", "column LoneRef.LonesId", "fk LoneRef.LonesId -> Lone", "column LoneRef.RefsId", "fk LoneRef.RefsId -> Refs",
    ],
  );
});

// @req CODE-24
test("a key is HasKey's, [PrimaryKey]'s or one [Key], else Id or <class>Id, and names a shadow key <navigation><key>; a composite key names none", () => {
  assert.deepEqual(
    keys(
      ctx(
        "    public DbSet<Item> Items { get; set; }",
        "    public DbSet<Shelf> Shelves { get; set; }",
        "    public DbSet<Bin> Bins { get; set; }",
        "    public DbSet<Crate> Crates { get; set; }",
        "    public DbSet<Box> Boxes { get; set; }",
        "    public DbSet<Pallet> Pallets { get; set; }",
        "    protected override void OnModelCreating(ModelBuilder modelBuilder)",
        "    {",
        "        modelBuilder.Entity<Shelf>().HasKey(x => x.Code);",
        "        modelBuilder.Entity<Bin>().HasKey(x => new { x.A, x.B });",
        '        modelBuilder.Entity<Crate>().HasKey("Tag");',
        '        modelBuilder.Entity<Pallet>().HasKey("X", "Y");',
        "    }",
      ),
      model(
        "public class Item { public int Id { get; set; } public Shelf Shelf { get; set; } public Bin Bin { get; set; } public Crate Crate { get; set; } public Box Box { get; set; } public Pallet Pallet { get; set; } }",
        "public class Shelf { public string Code { get; set; } public string Label { get; set; } }",
        "public class Bin { public int A { get; set; } public int B { get; set; } }",
        "public class Crate { public string Tag { get; set; } }",
        "[PrimaryKey(nameof(Serial))] public class Box { public string Serial { get; set; } }",
        "public class Pallet { public int X { get; set; } public int Y { get; set; } }",
      ),
    ),
    [
      "table Items", "column Items.Id",
      "column Items.ShelfCode", "fk Items.ShelfCode -> Shelves", "column Items.CrateTag", "fk Items.CrateTag -> Crates", "column Items.BoxSerial", "fk Items.BoxSerial -> Boxes",
      "table Shelves", "column Shelves.Code", "column Shelves.Label", "table Bins", "column Bins.A", "column Bins.B",
      "table Crates", "column Crates.Tag", "table Boxes", "column Boxes.Serial", "table Pallets", "column Pallets.X", "column Pallets.Y",
    ],
  );
});

// @req CODE-24
test("HasOne or HasMany with HasForeignKey names a relationship's key in place of the conventions, a one-to-one's on HasForeignKey<T>'s side; an unreadable one gives no key", () => {
  assert.deepEqual(
    keys(
      ctx(
        "    public DbSet<Blog> Blogs { get; set; }",
        "    public DbSet<Post> Posts { get; set; }",
        "    public DbSet<Note> Notes { get; set; }",
        "    public DbSet<Link> Links { get; set; }",
        "    public DbSet<Pin> Pins { get; set; }",
        "    public DbSet<Card> Cards { get; set; }",
        "    public DbSet<Tab> Tabs { get; set; }",
        "    public DbSet<Crumb> Crumbs { get; set; }",
        "    protected override void OnModelCreating(ModelBuilder mb)",
        "    {",
        "        mb.Entity<Crumb>().ToTable(Names.Crumbs);",
        "        mb.Entity<Post>().HasOne(p => p.Crumb).WithMany().HasForeignKey(p => p.CrumbKey);",
        "        mb.Entity<Post>().HasOne(p => p.Ghost).WithMany().HasForeignKey(p => p.GhostKey);",
        '        mb.Entity<Note>().HasMany(n => n.Blog).WithOne().HasForeignKey("Wrong");',
        "        mb.Entity<Post>().HasOne(p => p.Blog).WithMany().HasForeignKey(p => p.OwnerKey);",
        "        mb.Entity<Post>().HasOne(p => p.Editor).WithMany(u => u.Edits).HasForeignKey(p => new { p.A, p.B });",
        '        mb.Entity<Post>().HasOne<User>().WithMany().HasForeignKey("Stray");',
        "        mb.Entity<Blog>(b =>",
        "        {",
        "            b.HasMany(x => x.Notes).WithOne(n => n.Blog).HasForeignKey(n => n.BlogRef);",
        '            b.HasMany("Links").WithOne().HasForeignKey("LinkBlog");',
        '            b.HasMany(x => x.Tabs).WithOne().HasForeignKey("bad key");',
        "        });",
        "        mb.Entity<Pin>().HasOne(p => p.Card).WithOne(c => c.Pin).HasForeignKey<Card>(c => c.PinRef);",
        "        mb.Entity<Pin>().HasOne(p => p.Mark).WithOne().HasForeignKey<Mark>(m => m.PinKey);",
        "        mb.Entity<Pin>().HasOne(p => p.Tab).WithOne(t => t.Pin).HasForeignKey<Pin>(p => p.TabRef);",
        "        mb.Entity<Pin>().HasOne(p => p.Other).WithOne().HasForeignKey<Blog>(b => b.Id);",
        "        mb.Entity<Pin>().HasMany(p => p.Users).WithOne().HasForeignKey<User>(u => u.Id);",
        "    }",
      ),
      model(
        "public class Blog { public int Id { get; set; } public List<Note> Notes { get; set; } public List<Link> Links { get; set; } public List<Tab> Tabs { get; set; } }",
        "public class Post { public int Id { get; set; } public int OwnerKey { get; set; } public int A { get; set; } public int B { get; set; } public int CrumbKey { get; set; } public Blog Blog { get; set; } public User Editor { get; set; } public Crumb Crumb { get; set; } public Ghost Ghost { get; set; } }",
        "public class Crumb { public int Id { get; set; } }",
        "[NotMapped] public class Ghost { public int Id { get; set; } }",
        "public class Note { public int Id { get; set; } public int BlogRef { get; set; } public int BlogId { get; set; } public Blog Blog { get; set; } }",
        "public class Link { public int Id { get; set; } }",
        "public class Pin { public int Id { get; set; } public int TabRef { get; set; } public Card Card { get; set; } public Mark Mark { get; set; } public Tab Tab { get; set; } public Other Other { get; set; } public List<User> Users { get; set; } }",
        "public class Card { public int Id { get; set; } public int PinRef { get; set; } public int PinId { get; set; } public Pin Pin { get; set; } }",
        "public class Tab { public int Id { get; set; } public int PinId { get; set; } public Pin Pin { get; set; } }",
        "public class Mark { public int Id { get; set; } }",
        "public class Other { public int Id { get; set; } }",
        "public class User { public int Id { get; set; } public List<Post> Edits { get; set; } }",
      ),
    ),
    [
      "table Blogs", "column Blogs.Id",
      "table Posts", "column Posts.Id", "column Posts.OwnerKey", "fk Posts.OwnerKey -> Blogs", "column Posts.A", "column Posts.B", "column Posts.CrumbKey",
      "table Notes", "column Notes.Id", "column Notes.BlogRef", "fk Notes.BlogRef -> Blogs", "column Notes.BlogId",
      "table Links", "column Links.Id", "column Links.LinkBlog", "fk Links.LinkBlog -> Blogs",
      "table Pins", "column Pins.Id", "column Pins.TabRef", "fk Pins.TabRef -> Tabs",
      "table Cards", "column Cards.Id", "column Cards.PinRef", "fk Cards.PinRef -> Pins", "column Cards.PinId",
      "table Tabs", "column Tabs.Id", "column Tabs.PinId",
      "table User", "column User.Id",
      "table Mark", "column Mark.Id", "column Mark.PinKey", "fk Mark.PinKey -> Pins",
      "table Other", "column Other.Id",
    ],
  );
});

// ---- what is an entity ----------------------------------------------------------------------------

// @req CODE-24
test("navigations reach entities, but not [NotMapped], ignored, owned or keyless types; an owned reference adds <nav>_<property> columns", () => {
  assert.deepEqual(
    keys(
      ctx(
        "    public DbSet<Order> Orders { get; set; }",
        "    public DbSet<Report> Reports { get; set; }",
        "    public DbSet<View1> Views { get; set; }",
        "    public DbSet<Sql1> Sqls { get; set; }",
        "    public DbSet<Fn1> Fns { get; set; }",
        "    protected override void OnModelCreating(ModelBuilder modelBuilder)",
        "    {",
        "        modelBuilder.Ignore<Batch>();",
        "        modelBuilder.Owned<Geo>();",
        "        modelBuilder.Entity<Order>(o =>",
        "        {",
        "            o.OwnsOne(x => x.Price, p => { p.Property(m => m.Amount).HasPrecision(9, 2); });",
        "            o.OwnsMany(x => x.Lines);",
        "            o.OwnsOne<Dim>(x => x.Size);",
        '            o.HasData(new Order { Id = 1 }, new { Rank = 2 }, b => b.ToTable("wrong"));',
        "            o.Property(x => x.Rank).HasColumnName();",
        '            o.ToTable("orders");',
        "        });",
        '        modelBuilder.Entity<View1>().HasNoKey().ToView("v1");',
        '        modelBuilder.Entity<Sql1>().ToSqlQuery("select 1");',
        '        modelBuilder.Entity<Fn1>().ToFunction("fn");',
        "    }",
      ),
      model(
        "[NotMapped] public class Cache { public int Id { get; set; } }",
        "public class Batch { public int Id { get; set; } }",
        "[Owned] public class Address { public string Street { get; set; } public string City { get; set; } public Batch Batch { get; set; } }",
        "public class Geo { public double Lat { get; set; } public double Lng { get; set; } }",
        "public class Money { public decimal Amount { get; set; } public string Currency { get; set; } }",
        "public class Line { public int Id { get; set; } public int Qty { get; set; } }",
        "public class Dim { public int W { get; set; } }",
        "[Keyless] public class Report { public int Total { get; set; } }",
        "public class View1 { public int X { get; set; } }",
        "public class Sql1 { public int X { get; set; } }",
        "public class Fn1 { public int X { get; set; } }",
        "public class Order",
        "{",
        "    public int Id { get; set; }",
        "    public Cache Cache { get; set; }",
        "    public Batch Batch { get; set; }",
        "    public Address Ship { get; set; }",
        "    public Geo Where { get; set; }",
        "    public Money Price { get; set; }",
        "    public List<Line> Lines { get; set; }",
        "    public Dim Size { get; set; }",
        "    public int Rank { get; set; }",
        "    public Report Report { get; set; }",
        "    public IReadOnlyList<Cache> Caches { get; set; }",
        "}",
      ),
    ),
    [
      "table orders", "column orders.Id", "column orders.Ship_Street", "column orders.Ship_City", "column orders.Where_Lat", "column orders.Where_Lng",
      "column orders.Price_Amount", "column orders.Price_Currency", "column orders.Size_W",
    ],
  );
});

// @req CODE-24
test("non-entity bases give their columns, a subclass of an entity joins its root's table with a Discriminator, and partial classes merge", () => {
  assert.deepEqual(
    keys(
      ctx(
        "    public DbSet<Animal> Animals { get; set; }",
        "    public DbSet<Dog> Dogs { get; set; }",
        "    public DbSet<Puppy> Puppies { get; set; }",
        "    public DbSet<Cat> Cats { get; set; }",
        "    public DbSet<Owner> Owners { get; set; }",
      ),
      model(
        "public abstract class Entity { public int Id { get; set; } public DateTime Created { get; set; } }",
        "public abstract class Audited : Entity { public string By { get; set; } }",
        "public class Animal : Audited { public string Name { get; set; } public Owner Owner { get; set; } }",
        "public class Dog : Animal { public bool Good { get; set; } }",
        "public class Puppy : Dog { public int Weeks { get; set; } }",
        "public class Cat : Animal { public int Lives { get; set; } public Toy Toy { get; set; } }",
        "public partial class Owner : Entity { public string Name { get; set; } }",
        "public class Toy { public int Id { get; set; } }",
        "public class Loop1 : Loop2 { }",
        "public class Loop2 : Loop1 { }",
      ),
      cs("Models/Owner.More.cs", "namespace App {", "    public partial class Owner { public string Phone { get; set; } }", "}"),
    ),
    [
      "table Animals", "column Animals.Id", "column Animals.Created", "column Animals.By", "column Animals.Name",
      "column Animals.Good", "column Animals.Weeks", "column Animals.Lives", "column Animals.Discriminator",
      "column Animals.OwnerId", "fk Animals.OwnerId -> Owners", "column Animals.ToyId", "fk Animals.ToyId -> Toy",
      "table Owners", "column Owners.Id", "column Owners.Created", "column Owners.Name", "column Owners.Phone",
      "table Toy", "column Toy.Id",
    ],
  );
});

// @req CODE-24
test("a context is a class based on DbContext, a non-interface *DbContext or another context, with its bases' DbSets; nested classes, interfaces and other classes are none", () => {
  assert.deepEqual(
    keys(
      cs(
        "Data/Contexts.cs",
        "using Microsoft.EntityFrameworkCore;",
        "namespace App",
        "{",
        "    public class IdCtx : IdentityDbContext<AppUser> { public DbSet<T1> One { get; set; } }",
        "    public class QualCtx : Microsoft.EntityFrameworkCore.DbContext { public DbSet<T2> Two { get; set; } }",
        "    public class Derived : IdCtx { public DbSet<T3> Three { get; set; } }",
        "    public class Fake : IAppDbContext { public DbSet<T4> Four { get; set; } }",
        "    public class Repo : Repository { public DbSet<T5> Five { get; set; } }",
        "    public interface IAppDbContext { DbSet<T6> Six { get; } }",
        "    public class Outer { public class Inner : DbContext { public DbSet<T7> Seven { get; set; } } }",
        "    public class Generic<T> : DbContext where T : class { public DbSet<T8> Eight { get; set; } }",
        "    public struct Value : DbContext { public DbSet<T9> Nine { get; set; } }",
        "    public class Cyc1 : Cyc2 { public DbSet<T9> Nine { get; set; } }",
        "    public class Cyc2 : Cyc1 { }",
        "    public class Statics : DbContext { public static DbSet<T9> Nine { get; set; } }",
        "}",
      ),
      model(...[1, 2, 3, 4, 5, 6, 7, 8, 9].map((i) => `public class T${i} { public int Id { get; set; } }`)),
    ),
    ["table One", "column One.Id", "table Two", "column Two.Id", "table Three", "column Three.Id", "table Eight", "column Eight.Id"],
  );
});

// @req CODE-24
test("a type resolves by simple name, preferring the referring file's namespace, its parents and usings, or the qualifier written", () => {
  assert.deepEqual(
    keys(
      cs("Other/Tag.cs", "namespace Other;", "public class Tag { public int Id { get; set; } public string Wrong { get; set; } }"),
      cs("Dtos/Blog.cs", "namespace Shop.Dtos;", "public class Blog { public int Id { get; set; } public string Summary { get; set; } }"),
      cs("Domain/Blog.cs", "namespace Shop.Domain;", "public class Blog { public int Id { get; set; } public string Title { get; set; } }"),
      cs("Tags/Tag.cs", "namespace Shop;", "public class Tag { public int Id { get; set; } public string Label { get; set; } }"),
      cs(
        "Data/Ctx.cs",
        "using Microsoft.EntityFrameworkCore;",
        "using Shop.Domain;",
        "using static System.Math;",
        "using Alias = Shop.Dtos;",
        "namespace Shop.Data",
        "{",
        "    public class Ctx : DbContext { public DbSet<Blog> Blogs { get; set; } public DbSet<Tag> Tags { get; set; } }",
        "    public class Ctx2 : DbContext { public DbSet<global::Shop.Dtos.Blog> Others { get; set; } }",
        "}",
      ),
      cs("Data/Nested.cs", "namespace Shop", "{", "    namespace Data2", "    {", "        public class Ctx3 : DbContext { public DbSet<Tag> More { get; set; } }", "    }", "}"),
    ),
    [
      "table Blogs", "column Blogs.Id", "column Blogs.Title", "table Tags", "column Tags.Id", "column Tags.Label",
      "table Others", "column Others.Id", "column Others.Summary",
    ],
  );
});

// @req CODE-24
test("each entity says its kind, framework, table, column and target, and a key found twice is given once", () => {
  assert.deepEqual(
    dotnetModels(
      files([
        ctx("    public DbSet<Tag> Tags { get; set; }", "    public DbSet<Tag> Again { get; set; }"),
        model("public class Tag { public int Id { get; set; } public int? ParentId { get; set; } public Tag Parent { get; set; } }"),
      ]),
    ),
    [
      { kind: "table", framework: "efcore", table: "Tags", key: "table Tags" },
      { kind: "column", framework: "efcore", table: "Tags", column: "Id", key: "column Tags.Id" },
      { kind: "column", framework: "efcore", table: "Tags", column: "ParentId", key: "column Tags.ParentId" },
      { kind: "fk", framework: "efcore", table: "Tags", column: "ParentId", target: "Tags", key: "fk Tags.ParentId -> Tags" },
    ],
  );
});

// ---- what is no model -----------------------------------------------------------------------------

// @req CODE-24
test("lookalikes give nothing: comments, strings of every kind, preprocessor lines, DTOs, records no context reaches and other files", () => {
  assert.deepEqual(
    keys(
      ctx(
        "    // public DbSet<A> As { get; set; }",
        "    /* public DbSet<B> Bs { get; set; } */",
        '    private const string S = "public DbSet<C> Cs { get; set; }";',
        '    private const string V = @"public DbSet<D> Ds { get; set; }";',
        '    private const string R = """',
        "        public DbSet<E> Es { get; set; }",
        '        """;',
        '    public string I => $"{nameof(A)} {{ DbSet<F> Fs }}";',
        "#if NEVER",
        "#endif",
        "    /// <summary>DbSet&lt;G&gt; Gs</summary>",
        "    public IQueryable<A> Query { get; set; }",
      ),
      model(
        "public class A { public int Id { get; set; } }",
        "public record ADto(int Id, string Name);",
        "public record struct Point(int X, int Y);",
        "public class ViewModel { public int Id { get; set; } }",
      ),
    ),
    [],
  );
  assert.deepEqual(keys(["Data/AppDb.vb", ctx("    public DbSet<A> As { get; set; }")[1]], model("public class A { public int Id { get; set; } }")), []);
  assert.deepEqual(dotnetModels(undefined as unknown as []), []);
  assert.deepEqual(dotnetModels([{ path: "a.cs", text: undefined as unknown as string }, { path: undefined as unknown as string, text: "class A {}" }, null as unknown as { path: string; text: string }]), []);
  assert.deepEqual(dotnetModels([]), []);
});

// @req CODE-24
test("a record class is a class and a record struct is not, and a huge attribute list on a class or a property is read without spreading it", () => {
  assert.deepEqual(
    keys(
      ctx("    public DbSet<R> Rs { get; set; }", "    public DbSet<S> Ss { get; set; }"),
      model(`[${"Index(nameof(Id)), ".repeat(200_000)}Table("r")] public record class R { public int Id { get; set; } }`, "public record struct S { public int Id { get; set; } }"),
    ),
    ["table r", "column r.Id"],
  );
  assert.deepEqual(
    keys(ctx("    public DbSet<A> As { get; set; }"), model(`public class A { [${"Required, ".repeat(200_000)}Column("c")] public int Id { get; set; } }`)),
    ["table As", "column As.c"],
  );
});

// ---- hostile inputs -------------------------------------------------------------------------------

// @req CODE-24
test("poisoned and Unicode inputs: prototype names, verbatim identifiers and non-Latin names are text, and nothing throws", () => {
  assert.deepEqual(
    keys(
      ctx("    public DbSet<constructor> __proto__ { get; set; }", "    public DbSet<Größe> Größen { get; set; }", "    public DbSet<@event> Events { get; set; }"),
      model(
        "public class constructor { public int Id { get; set; } public string toString { get; set; } public hasOwnProperty hasOwnProperty { get; set; } }",
        "public class hasOwnProperty { public int Id { get; set; } }",
        'public class Größe { public int Id { get; set; } [Column("名前")] public string Name { get; set; } [Column("a\u202eb")] public string Evil { get; set; } [Column("a\\0b")] public string Nul { get; set; } }',
        "public class @event { public int Id { get; set; } public string @class { get; set; } }",
      ),
    ),
    [
      "table __proto__", "column __proto__.Id", "column __proto__.toString", "column __proto__.hasOwnPropertyId", "fk __proto__.hasOwnPropertyId -> hasOwnProperty",
      "table Größen", "column Größen.Id", "column Größen.名前",
      "table Events", "column Events.Id", "column Events.class",
      "table hasOwnProperty", "column hasOwnProperty.Id",
    ],
  );
  assert.equal(({} as Record<string, unknown>).Id, undefined);
  // Unclosed braces, brackets, generics and strings: what was read before the fault is kept.
  assert.deepEqual(keys(ctx("    public DbSet<A> As { get; set; }"), model("public class A { public int Id { get; set; }", "    public string Name { get; set; ")), ["table As", "column As.Id"]);
  assert.deepEqual(keys(ctx("    public DbSet<A As { get; set; }"), model("public class A { public int Id { get; set; } }")), []);
  assert.deepEqual(keys(cs("x.cs", "class", "class A :", "namespace", "[", "public DbSet<", "} } ) ] >")), []);

  // Random damage to real projects, and random bytes: the detector always answers.
  const corpus = projects();
  let seed = 24;
  const rnd = () => ((seed = (seed * 1103515245 + 12345) % 2 ** 31) / 2 ** 31);
  const alphabet = " \n\t\\@$(){}[]<>,;:=\"'`.#?!\u00e9\ud83d\u202e";
  for (let n = 0; n < 200; n++) {
    const [, fs] = corpus[Math.floor(rnd() * corpus.length)]!;
    const i = Math.floor(rnd() * fs.length);
    const [path, text] = fs[i]!;
    const at = Math.floor(rnd() * text.length);
    const cut = text.slice(at, at + Math.floor(rnd() * 600));
    const noise = Array.from({ length: 60 }, () => alphabet[Math.floor(rnd() * alphabet.length)]).join("");
    for (const t of [cut, noise, cut + noise, noise + cut, text.slice(0, at) + noise + text.slice(at)]) {
      const damaged = fs.map(([p, x], j) => [p, j === i ? t : x] as F);
      for (const e of dotnetModels(files(damaged))) assert.ok(/^(table|column|fk) /.test(e.key), e.key);
      for (const e of dotnetModels([{ path, text: t }])) assert.ok(/^(table|column|fk) /.test(e.key), e.key);
    }
  }
});

// @req CODE-24
test("only names are kept: a planted secret in a connection string, a default, an attribute or a comment is never returned", () => {
  const secrets = ["hunter2", "sk_live_51Hx", "AKIAIOSFODNN7EXAMPLE", "ghp_planted", "xoxb-planted"];
  const out = dotnetModels(
    files([
      ctx(
        "    public DbSet<Account> Accounts { get; set; }",
        '    protected override void OnConfiguring(DbContextOptionsBuilder o) => o.UseNpgsql("Host=db;Username=app;Password=hunter2");',
        "    protected override void OnModelCreating(ModelBuilder mb)",
        "    {",
        '        mb.Entity<Account>().ToTable("postgres://admin:hunter2@db/x");',
        '        mb.Entity<Account>().Property(a => a.Token).HasDefaultValue("sk_live_51Hx").HasColumnName(Environment.GetEnvironmentVariable("ghp_planted"));',
        "    }",
      ),
      model(
        "public class Account",
        "{",
        "    public int Id { get; set; }",
        '    public string Password { get; set; } = "hunter2";',
        '    [Column("AKIAIOSFODNN7EXAMPLE x")] public string Token { get; set; } // xoxb-planted',
        '    [DefaultValue("sk_live_51Hx")] public string Key { get; set; }',
        "}",
      ),
    ]),
  );
  assert.deepEqual(out.map((e) => e.key), []);
  const kept = dotnetModels(
    files([ctx("    public DbSet<Account> Accounts { get; set; }"), model('public class Account { public int Id { get; set; } public string Password { get; set; } = "hunter2"; [Column("https://u:hunter2@h/x")] public string Url { get; set; } }')]),
  );
  assert.deepEqual(kept.map((e) => e.key), ["table Accounts", "column Accounts.Id", "column Accounts.Password"]);
  // A key named by a literal that isn't an identifier is no key, so it names no shadow or join column.
  const keyed = dotnetModels(
    files([
      ctx(
        "    public DbSet<Vault> Vaults { get; set; }",
        "    public DbSet<Safe> Safes { get; set; }",
        "    public DbSet<Note> Notes { get; set; }",
        "    protected override void OnModelCreating(ModelBuilder mb) { mb.Entity<Vault>().HasKey(\"hunter2 x\"); }",
      ),
      model(
        "public class Vault { public int Id { get; set; } public List<Note> Notes { get; set; } }",
        '[PrimaryKey("AKIAIOSFODNN7EXAMPLE x")] public class Safe { public int Id { get; set; } public List<Note> Notes { get; set; } }',
        "public class Note { public int Id { get; set; } public Vault Vault { get; set; } public List<Safe> Safes { get; set; } }",
      ),
    ]),
  );
  assert.deepEqual(keyed.map((e) => e.key), ["table Vaults", "column Vaults.Id", "table Safes", "column Safes.Id", "table Notes", "column Notes.Id"]);
  const all = JSON.stringify([out, kept, keyed]);
  for (const s of secrets) assert.ok(!all.includes(s), s);
});

// @req CODE-24
test("long chains of bases, entity bases and navigations, and deeply nested generics, are read without running out of stack", () => {
  const n = 5000;
  // Non-entity bases: each class a subclass of the one after it, the last with a property.
  const bases = Array.from({ length: n }, (_, i) => `public class B${i} : ${i < n - 1 ? `B${i + 1}` : "object"} { ${i === n - 1 ? "public int Id { get; set; }" : ""} }`);
  assert.deepEqual(keys(ctx("    public DbSet<B0> Bs { get; set; }"), model(...bases)), ["table Bs", "column Bs.Id"]);
  // TPH: every class registered, each a subclass of the next.
  const sets = Array.from({ length: 50 }, (_, i) => `    public DbSet<B${i}> S${i} { get; set; }`);
  const tph = keys(ctx(...sets.reverse()), model(...bases));
  assert.deepEqual(tph.slice(0, 2), ["table S49", "column S49.Id"]);
  assert.equal(tph.at(-1), "column S49.Discriminator");
  // Navigation discovery: each entity reaches the next.
  const navs = Array.from({ length: n }, (_, i) => `public class N${i} { public int Id { get; set; }${i < n - 1 ? ` public N${i + 1} Next { get; set; }` : ""} }`);
  const reached = keys(ctx("    public DbSet<N0> Ns { get; set; }"), model(...navs));
  assert.equal(reached.filter((k) => k.startsWith("table ")).length, n);
  assert.ok(reached.includes(`fk N${n - 2}.NextId -> N${n - 1}`));
  // Nested generics far past any real type.
  const deep = "List<".repeat(n) + "int" + ">".repeat(n);
  assert.deepEqual(keys(ctx("    public DbSet<A> As { get; set; }"), model(`public class A { public int Id { get; set; } public ${deep} Deep { get; set; } }`)), ["table As", "column As.Id"]);
});

// @req CODE-24
test("what a project can make is bounded by its size: a wide owned type under thousands of navigations stops at the budget", () => {
  const n = 2000;
  const out = keys(
    ctx("    public DbSet<Holder> Holders { get; set; }"),
    model(
      "[Owned] public class Wide {",
      ...Array.from({ length: 50 }, (_, i) => `    public int Field${i} { get; set; }`),
      "}",
      "public class Holder {",
      "    public int Id { get; set; }",
      ...Array.from({ length: n }, (_, i) => `    public Wide N${i} { get; set; }`),
      "}",
    ),
  );
  assert.deepEqual(out.slice(0, 3), ["table Holders", "column Holders.Id", "column Holders.N0_Field0"]);
  assert.ok(out.length > 1000 && out.length < n * 50, `${out.length} keys`);
});

// ---- linear work ----------------------------------------------------------------------------------

/** Runs `run`, counting the elements the array searches and maps it calls visit, which `work` doesn't
 *  see: each callback of find, findIndex, some, every, filter, map and flatMap, and each element indexOf
 *  and includes compare. */
function visits(run: () => void): number {
  const P = Array.prototype as unknown as Record<string, (this: unknown[], ...a: unknown[]) => unknown>;
  const saved = new Map<string, (this: unknown[], ...a: unknown[]) => unknown>();
  let n = 0;
  for (const name of ["find", "findIndex", "some", "every", "filter", "map", "flatMap"]) {
    const orig = P[name]!;
    saved.set(name, orig);
    P[name] = function (cb, ...rest) {
      return orig.call(this, (...a: unknown[]) => (n++, (cb as (...a: unknown[]) => unknown)(...a)), ...rest);
    };
  }
  const indexOf = P.indexOf!;
  for (const name of ["indexOf", "includes"]) {
    const orig = P[name]!;
    saved.set(name, orig);
    P[name] = function (...a) {
      const at = indexOf.apply(this, a) as number;
      n += at < 0 ? this.length : at + 1;
      return orig.apply(this, a);
    };
  }
  try {
    run();
  } finally {
    for (const [name, orig] of saved) P[name] = orig;
  }
  return n;
}

// @req CODE-24
test("linear work: doubling the input at most doubles the detector's steps, pathological inputs included", () => {
  const C = "using Microsoft.EntityFrameworkCore;\nnamespace App;\n";
  const units: [string, (k: number) => F[]][] = [
    ["many entities with foreign keys", (k) => [["a.cs", C + `public class Db : DbContext {\n${Array.from({ length: 20 * k }, (_, i) => `public DbSet<E${i}> S${i} { get; set; }\n`).join("")}}\n` + Array.from({ length: 20 * k }, (_, i) => `public class E${i} { public int Id { get; set; } public int E${i ? i - 1 : 0}Id { get; set; } public E${i ? i - 1 : 0} E${i ? i - 1 : 0} { get; set; } }\n`).join("")]]],
    ["many columns", (k) => [["a.cs", C + "public class Db : DbContext { public DbSet<A> As { get; set; } }\npublic class A {\n" + Array.from({ length: 40 * k }, (_, i) => `[Column("c${i}")] public string P${i} { get; set; }\n`).join("") + "}\n"]]],
    ["a shared base with many columns under many entities", (k) => [["a.cs", C + "public class Db : DbContext {\n" + Array.from({ length: 10 * k }, (_, i) => `public DbSet<E${i}> S${i} { get; set; }\n`).join("") + "}\npublic abstract class Base {\n" + Array.from({ length: 10 * k }, (_, i) => `public int P${i} { get; set; }\n`).join("") + "}\n" + Array.from({ length: 10 * k }, (_, i) => `public class E${i} : Base { }\n`).join("")]]],
    ["many fluent statements", (k) => [["a.cs", C + "public class Db : DbContext { public DbSet<A> As { get; set; }\nprotected override void OnModelCreating(ModelBuilder m) {\n" + Array.from({ length: 30 * k }, (_, i) => `m.Entity<A>().Property(a => a.P${i}).HasMaxLength(9).HasColumnName("c${i}");\n`).join("") + "} }\npublic class A {\n" + Array.from({ length: 30 * k }, (_, i) => `public string P${i} { get; set; }\n`).join("") + "}\n"]]],
    ["many navigations between two types", (k) => [["a.cs", C + "public class Db : DbContext { public DbSet<A> As { get; set; } public DbSet<B> Bs { get; set; } }\npublic class B { public int Id { get; set; }\n" + Array.from({ length: 20 * k }, (_, i) => `public A R${i} { get; set; }\n`).join("") + "}\npublic class A { public int Id { get; set; }\n" + Array.from({ length: 20 * k }, (_, i) => `public B R${i} { get; set; } public List<B> L${i} { get; set; }\n`).join("") + "}\n"]]],
    ["many same-named classes in many namespaces", (k) => Array.from({ length: 10 * k }, (_, i) => [`n${i}.cs`, `using App;\nnamespace N${i};\npublic class Db${i} : DbContext { public DbSet<X> Xs { get; set; } }\npublic class X { public int Id { get; set; } public Y Y { get; set; } }\npublic class Y { public int Id { get; set; } }\n`] as F)],
    ["deep brackets", (k) => [["a.cs", C + "public class Db : DbContext { public DbSet<A> As { get; set; } }\npublic class A { public int Id { get; set; } = " + "(".repeat(200 * k) + ")".repeat(200 * k) + "; }\n"]]],
    ["deep generics", (k) => [["a.cs", C + "public class A { public " + "List<".repeat(100 * k) + "int" + ">".repeat(100 * k) + " P { get; set; } }\n"]]],
    ["unclosed classes", (k) => [["a.cs", "public class A {\n".repeat(100 * k)]]],
    ["many attributes", (k) => [["a.cs", C + "public class Db : DbContext { public DbSet<A> As { get; set; } }\npublic class A {\n" + '[Column("c"), Key, ForeignKey("x"), NotMapped(), Required] '.repeat(30 * k) + "public int Id { get; set; } }\n"]]],
    ["a long chain of entity bases", (k) => [["a.cs", C + "public class Db : DbContext {\n" + Array.from({ length: 10 * k }, (_, i) => `public DbSet<B${i}> S${i} { get; set; }\n`).join("") + "}\n" + Array.from({ length: 10 * k }, (_, i) => `public class B${i} : ${i ? `B${i - 1}` : "object"} { public int P${i} { get; set; } }\n`).join("")]]],
    ["many navigations to a wide owned type", (k) => [["a.cs", C + "public class Db : DbContext { public DbSet<H> Hs { get; set; } }\n[Owned] public class W {\n" + Array.from({ length: 50 }, (_, i) => `public int F${i} { get; set; }\n`).join("") + "}\npublic class H { public int Id { get; set; }\n" + Array.from({ length: 100 * k }, (_, i) => `public W N${i} { get; set; }\n`).join("") + "}\n"]]],
    ["a long fluent chain of Property calls", (k) => [["a.cs", C + "public class Db : DbContext { public DbSet<A> As { get; set; }\nprotected override void OnModelCreating(ModelBuilder m) {\nm.Entity<A>()" + Array.from({ length: 30 * k }, (_, i) => `.Property(a => a.P${i}).HasColumnName("c${i}")\n`).join("") + "; } }\npublic class A { public int Id { get; set; } }\n"]]],
    ["many unclosed Entity< calls", (k) => [["a.cs", C + "public class Db : DbContext { public DbSet<A> As { get; set; }\nprotected override void OnModelCreating(ModelBuilder m) {\n" + "m.Entity<A\n".repeat(100 * k) + "} }\npublic class A { public int Id { get; set; } }\n"]]],
    ["many unclosed generic calls in a configuration", (k) => [["a.cs", C + "public class Db : DbContext { public DbSet<A> As { get; set; } }\npublic class AConfig : IEntityTypeConfiguration<A> {\npublic void Configure(EntityTypeBuilder<A> b) {\n" + "b.Has<A\n".repeat(100 * k) + "} }\npublic class A { public int Id { get; set; } }\n"]]],
    ["many many-to-many pairs", (k) => [["a.cs", C + "public class Db : DbContext {\n" + Array.from({ length: 50 * k }, (_, i) => `public DbSet<L${i}> L${i}s { get; set; }\n`).join("") + "}\n" + Array.from({ length: 50 * k }, (_, i) => `public class L${i} { public int Id { get; set; } public List<R${i}> Rs { get; set; } }\npublic class R${i} { public int Id { get; set; } public List<L${i}> Ls { get; set; } }\n`).join("")]]],
    ["many owned navigations of one type", (k) => [["a.cs", C + "public class Db : DbContext { public DbSet<H> Hs { get; set; } }\npublic class HConfig : IEntityTypeConfiguration<H> {\npublic void Configure(EntityTypeBuilder<H> b) {\n" + Array.from({ length: 50 * k }, (_, i) => `b.OwnsOne(h => h.N${i});\n`).join("") + "} }\npublic class W { public int F { get; set; } }\npublic class H { public int Id { get; set; }\n" + Array.from({ length: 50 * k }, (_, i) => `public W N${i} { get; set; }\n`).join("") + "}\n"]]],
    ["many navigations to a type with many attributes", (k) => [["a.cs", C + "public class Db : DbContext { public DbSet<H> Hs { get; set; } }\n[" + Array.from({ length: 50 * k }, (_, i) => `Index(nameof(F${i})), `).join("") + "NotMapped] public class W { public int F { get; set; } }\npublic class H { public int Id { get; set; }\n" + Array.from({ length: 50 * k }, (_, i) => `public W N${i} { get; set; }\n`).join("") + "}\n"]]],
    ["a shared base with many attributes under many entities", (k) => [["a.cs", C + "public class Db : DbContext {\n" + Array.from({ length: 20 * k }, (_, i) => `public DbSet<E${i}> S${i} { get; set; }\n`).join("") + "}\n[" + Array.from({ length: 20 * k }, (_, i) => `Index(nameof(P${i})), `).join("") + "Comment(\"x\")] public abstract class Base { public int Id { get; set; } public List<T> Ts { get; set; } }\npublic class T { public int Id { get; set; } }\n" + Array.from({ length: 20 * k }, (_, i) => `public class E${i} : Base { }\n`).join("")]]],
    ["a shared base property with many attributes under many entities", (k) => [["a.cs", C + "public class Db : DbContext {\n" + Array.from({ length: 20 * k }, (_, i) => `public DbSet<E${i}> S${i} { get; set; }\n`).join("") + "}\npublic class T { public int Id { get; set; } }\npublic abstract class Base { public int Id { get; set; }\n[" + Array.from({ length: 20 * k }, (_, i) => `Required, Column("c${i}"), `).join("") + "ForeignKey(\"Id\")] public T Ref { get; set; } public int Code { get; set; } }\n" + Array.from({ length: 20 * k }, (_, i) => `public class E${i} : Base { }\n`).join("")]]],
    ["a long chain of entity bases registered from the bottom", (k) => [["a.cs", C + "public class Db : DbContext {\n" + Array.from({ length: 10 * k }, (_, i) => `public DbSet<B${10 * k - 1 - i}> S${i} { get; set; }\n`).join("") + "}\n" + Array.from({ length: 10 * k }, (_, i) => `public class B${i} : ${i ? `B${i - 1}` : "object"} { public int P${i} { get; set; } }\n`).join("")]]],
    ["many join tables", (k) => [["a.cs", C + "public class Db : DbContext {\n" + Array.from({ length: 10 * k }, (_, i) => `public DbSet<L${i}> L${i}s { get; set; } public DbSet<R${i}> R${i}s { get; set; }\n`).join("") + "}\n" + Array.from({ length: 10 * k }, (_, i) => `public class L${i} { public int Id { get; set; } public List<R${i}> Rs { get; set; } }\npublic class R${i} { public int Id { get; set; } public List<L${i}> Ls { get; set; } }\n`).join("")]]],
  ];
  const slow: string[] = [];
  for (const [what, make] of units) {
    const w = (fs: F[]) => {
      const work = { n: 0 };
      const seen = visits(() => dotnetModels(files(fs), { work }));
      return work.n + seen;
    };
    const chars = (fs: F[]) => fs.reduce((a, [, t]) => a + t.length, 0);
    const w1 = w(make(20));
    const w2 = w(make(40));
    if (w2 > 2.2 * w1) slow.push(`${what}: ${w1} -> ${w2}`);
    if (w2 > 12 * chars(make(40))) slow.push(`${what}: ${w2} steps for ${chars(make(40))} characters`);
  }
  assert.deepEqual(slow, []);
});

// @req CODE-24
test("on real projects the detector's work stays within 1.3 times the code scan's for the same files", () => {
  for (const [fixture, fs] of projects()) {
    const mine = { n: 0 };
    const scan = { n: 0 };
    dotnetModels(files(fs), { work: mine });
    for (const [path, text] of fs) scanSource(path, text, { work: scan });
    assert.ok(mine.n <= 1.3 * scan.n, `${fixture}: ${mine.n} steps against the scan's ${scan.n}`);
  }
});

// ---- the held-out gate ----------------------------------------------------------------------------

// @req CODE-24
test("the sealed models-dotnet corpus passes the detector gate", (t) => {
  const expect = JSON.parse(readFileSync(join(CORPUS, "expect.json"), "utf8")) as CorpusExpect;
  const found: Record<string, string[]> = {};
  for (const [fixture, fs] of projects()) found[fixture] = dotnetModels(files(fs)).map((e) => e.key);
  const score = scoreCorpus(expect, found);
  const gate = accuracyGate(score, expect.gate);
  const report = `TP ${score.tp} of ${score.positives}, FP ${score.fp}; recall lower ${gate.recall.lower?.toFixed(3)}, precision lower ${gate.precision.lower?.toFixed(3)} at n ${gate.precision.n}; missed ${JSON.stringify(score.missed)}; extra ${JSON.stringify(score.extra)}`;
  t.diagnostic(`models-dotnet gate: ${report}`);
  assert.equal(expect.gate, "detector");
  assert.ok(gate.pass, `${gate.reasons.join("; ")}: ${report}`);
});
