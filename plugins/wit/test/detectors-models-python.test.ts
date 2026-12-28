// The models-python family (CODE-21, plan §5 Detectors): tables, columns and foreign keys read from
// Django models and SQLAlchemy (declarative, Flask-SQLAlchemy and Core `Table`s) without running
// anything, keyed `table <name>`, `column <table>.<column>` and `fk <table>.<column> -> <table>`.
// Abstract and proxy models, plain mixins, serializers, forms, pydantic, dataclass and Marshmallow
// DTOs, migrations, relationships, comments and strings give none. The detector is pure, linear and
// never throws, and keeps only names. Its accuracy is the sealed `models-python` corpus's, judged by
// the one gate (`build/accuracy.ts`).
import assert from "node:assert/strict";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { accuracyGate, type CorpusExpect, scoreCorpus } from "../build/accuracy.ts";
import { scanSource } from "../src/analyze/code/scan.ts";
import { pythonModels } from "../src/analyze/detectors/models-python.ts";

const keys = (file: string, ...l: string[]) => pythonModels(file, l.join("\n") + "\n").map((e) => e.key);
const DJ = "from django.db import models";
const django = (file: string, ...l: string[]) => keys(file, DJ, ...l);
const sa = (...l: string[]) => keys("app/models.py", "from sqlalchemy import Column, ForeignKey, Integer, String", ...l);
const CORPUS = join(import.meta.dirname, "corpus", "models-python");

/** Every fixture of the sealed corpus, by its path relative to the corpus folder. */
function fixtures(): [string, string][] {
  const out: [string, string][] = [];
  const walk = (rel: string): void => {
    for (const name of readdirSync(join(CORPUS, rel)).sort()) {
      const path = `${rel}/${name}`;
      if (statSync(join(CORPUS, path)).isDirectory()) walk(path);
      else out.push([path, readFileSync(join(CORPUS, path), "utf8")]);
    }
  };
  walk("fixtures");
  return out;
}

// ---- Django ---------------------------------------------------------------------------------------

// @req CODE-21
test("Django: a model is a table named <app>_<model> with an implicit id, each field a column, a foreign key <name>_id with its target", () => {
  assert.deepEqual(
    django(
      "shop/models.py",
      "class Category(models.Model):",
      "    name = models.CharField(max_length=10)",
      '    parent = models.ForeignKey("self", null=True, on_delete=models.CASCADE)',
      "",
      "class ProductImage(models.Model):",
      "    category = models.ForeignKey(Category, on_delete=models.CASCADE)",
      '    product = models.OneToOneField("Product", on_delete=models.CASCADE)',
      '    sku = models.CharField("SKU code", max_length=9, db_column="stock_unit")',
      '    owner = models.ForeignKey("auth.User", db_column="owner_ref", on_delete=models.CASCADE)',
      "    tags = models.ManyToManyField(Category)",
      "    objects = models.Manager()",
      "    LIMIT = 3",
      "    data = models.JSONField(default=dict)",
      "    when = models.DateTimeField",
      "    def save(self):",
      "        extra = models.IntegerField()",
      "    @property",
      "    def label(self): return self.sku",
    ),
    [
      "table shop_category", "column shop_category.id", "column shop_category.name", "column shop_category.parent_id",
      "fk shop_category.parent_id -> shop_category",
      "table shop_productimage", "column shop_productimage.id", "column shop_productimage.category_id", "fk shop_productimage.category_id -> shop_category",
      "column shop_productimage.product_id", "fk shop_productimage.product_id -> shop_product", "column shop_productimage.stock_unit",
      "column shop_productimage.owner_ref", "fk shop_productimage.owner_ref -> auth_user", "column shop_productimage.data",
    ],
  );
});

// @req CODE-21
test("Django: the app is the folder above models/ or the file's folder, Meta.app_label and db_table override, and a primary key replaces id", () => {
  assert.deepEqual(django("src/library/models/book.py", "class Book(models.Model):", "    title = models.CharField(max_length=9)"), [
    "table library_book", "column library_book.id", "column library_book.title",
  ]);
  assert.deepEqual(django("notes\\models.py", "class Note(models.Model): pass"), ["table notes_note", "column notes_note.id"]);
  assert.deepEqual(django("models.py", "class Note(models.Model): pass"), ["table note", "column note.id"]);
  assert.deepEqual(
    django(
      "billing/models.py",
      "class Customer(models.Model):",
      "    code = models.CharField(primary_key=True, max_length=8)",
      "    class Meta:",
      '        app_label = "payments"',
      "class Ledger(models.Model):",
      '    entry = models.IntegerField(primary_key=True, db_column="ENTRY_ID")',
      "    customer = models.ForeignKey(Customer, on_delete=models.CASCADE)",
      "    class Meta:",
      "        managed = False",
      "        db_table = 'LEDGER'",
      "class Odd(models.Model):",
      "    key = models.UUIDField(primary_key=False)",
      "    class Meta:",
      "        db_table = f'odd_{x}'",
      "        app_label = NAME",
      "        abstract = False",
    ),
    [
      "table payments_customer", "column payments_customer.code",
      "table LEDGER", "column LEDGER.ENTRY_ID", "column LEDGER.customer_id", "fk LEDGER.customer_id -> payments_customer",
      "table billing_odd", "column billing_odd.id", "column billing_odd.key",
    ],
  );
});

// @req CODE-21
test("Django: foreign keys resolve through the same file, app-qualified strings and imports, and a setting or unknown name keeps the column alone", () => {
  assert.deepEqual(
    keys(
      "library/models/book.py",
      "from django.conf import settings",
      "from django.contrib.auth.models import User as AuthUser, Group",
      "from catalog.models import Product",
      "from ..orders.models.order import Order",
      "from .author import Author",
      "from models import Local",
      "from helpers import Helper",
      "from django.db.models import Model, ForeignKey, CASCADE",
      "class Book(Model):",
      "    a = ForeignKey(AuthUser, on_delete=CASCADE)",
      "    b = ForeignKey(Group, on_delete=CASCADE)",
      "    c = ForeignKey(Product, on_delete=CASCADE)",
      "    d = ForeignKey(Order, on_delete=CASCADE)",
      "    e = ForeignKey(Author, on_delete=CASCADE)",
      "    f = ForeignKey(Local, on_delete=CASCADE)",
      '    g = ForeignKey(to="shelves.Shelf", on_delete=CASCADE)',
      '    h = ForeignKey("Author", on_delete=CASCADE)',
      "    i = ForeignKey(settings.AUTH_USER_MODEL, on_delete=CASCADE)",
      "    j = ForeignKey(Helper, on_delete=CASCADE)",
      "    k = ForeignKey(Unknown, on_delete=CASCADE)",
      "    l = ForeignKey(get_user_model(), on_delete=CASCADE)",
      '    m = ForeignKey("not a name", on_delete=CASCADE)',
      '    n = ForeignKey("library.Book", on_delete=CASCADE)',
      "    o = ForeignKey(Abstract, on_delete=CASCADE)",
      "    p = ForeignKey(on_delete=CASCADE)",
      "class Abstract(Model):",
      "    class Meta:",
      "        abstract = True",
    ),
    [
      "table library_book", "column library_book.id",
      "column library_book.a_id", "fk library_book.a_id -> auth_user",
      "column library_book.b_id", "fk library_book.b_id -> auth_group",
      "column library_book.c_id", "fk library_book.c_id -> catalog_product",
      "column library_book.d_id", "fk library_book.d_id -> orders_order",
      "column library_book.e_id", "fk library_book.e_id -> library_author",
      "column library_book.f_id", "fk library_book.f_id -> library_local",
      "column library_book.g_id", "fk library_book.g_id -> shelves_shelf",
      "column library_book.h_id", "fk library_book.h_id -> library_author",
      "column library_book.i_id", "column library_book.j_id", "column library_book.k_id", "column library_book.l_id", "column library_book.m_id",
      "column library_book.n_id", "fk library_book.n_id -> library_book",
      "column library_book.o_id", "column library_book.p_id",
    ],
  );
});

// @req CODE-21
test("Django: abstract parents give their fields, a concrete parent a <parent>_ptr_id link, and proxies, plain mixins and their fields give nothing", () => {
  assert.deepEqual(
    django(
      "core/models.py",
      "class Plain:",
      "    deleted = models.DateTimeField(null=True)",
      "class Stamped(models.Model):",
      "    uid = models.UUIDField(primary_key=True)",
      "    created = models.DateTimeField()",
      "    class Meta:",
      "        abstract = True",
      "class Tracked(Stamped):",
      '    by = models.ForeignKey("auth.User", on_delete=models.CASCADE)',
      "    created = models.DateField()",
      "    class Meta(Stamped.Meta):",
      "        abstract = True",
      "class Log(Plain, Tracked):",
      "    action = models.CharField(max_length=9)",
      "class Place(models.Model):",
      "    name = models.CharField(max_length=9)",
      "class Restaurant(Place):",
      "    pizza = models.BooleanField()",
      "class Cached(Place):",
      "    class Meta:",
      "        proxy = True",
      "class Loop(Loop2): pass",
      "class Loop2(Loop): pass",
    ),
    [
      "table core_log", "column core_log.uid", "column core_log.created", "column core_log.by_id", "fk core_log.by_id -> auth_user", "column core_log.action",
      "table core_place", "column core_place.id", "column core_place.name",
      "table core_restaurant", "column core_restaurant.place_ptr_id", "fk core_restaurant.place_ptr_id -> core_place", "column core_restaurant.pizza",
    ],
  );
});

// @req CODE-21
test("Django: semicolons, backslash joins, annotations and bracketed lines are statements; nested classes, functions and blocks are not the model's", () => {
  assert.deepEqual(
    django(
      "notes/models.py",
      "def factory():",
      "    class Inner(models.Model):",
      "        x = models.IntegerField()",
      "    return Inner",
      "if True:",
      "    class Guarded(models.Model):",
      "        y = models.IntegerField()",
      "class Note(models.Model):",
      "    a = models.CharField(max_length=1); b = models.TextField()",
      "    c = \\",
      "        models.IntegerField()",
      "    d: models.CharField = models.CharField(",
      "        max_length=3,",
      "    )  # a comment",
      "    class Helper:",
      "        e = models.IntegerField()",
      "    if DEBUG:",
      "        f = models.IntegerField()",
      "    g = h = models.IntegerField()",
      "    i = models.IntegerField() or None",
      "    j: int",
      "    async def k(self): pass",
      "    l = models.IntegerField()",
      "class One(models.Model): z = models.IntegerField()",
    ),
    [
      "table notes_guarded", "column notes_guarded.id", "column notes_guarded.y",
      "table notes_note", "column notes_note.id", "column notes_note.a", "column notes_note.b", "column notes_note.c", "column notes_note.d", "column notes_note.l",
      "table notes_one", "column notes_one.id", "column notes_one.z",
    ],
  );
});

// @req CODE-21
test("Django needs a django import: without one models.Model is no model, and with one a bare Model or a qualified one is", () => {
  assert.deepEqual(keys("a/models.py", "class A(models.Model):", "    x = models.IntegerField()"), []);
  assert.deepEqual(keys("a/models.py", "import django.db.models", "class A(django.db.models.Model):", "    x = django.db.models.IntegerField()"), [
    "table a_a", "column a_a.id", "column a_a.x",
  ]);
  assert.deepEqual(keys("a/models.py", "    import django", "class A(Model): pass", "class B(base.Model): pass"), ["table a_a", "column a_a.id"]);
});

// @req CODE-21
test("Django edge forms: a models/ folder at the root has no app, raw strings, keyword bases, package imports and targets that aren't models", () => {
  assert.deepEqual(
    django(
      "models/edge.py",
      "from . import Pkg",
      "from .other import Thing",
      "from ) import Broken",
      `from ${"l".repeat(129)}.models import Long`,
      "class Plain: pass",
      "class A(models.Model, metaclass=Base):",
      "    a = models.ForeignKey(Plain, on_delete=models.CASCADE)",
      "    b = models.ForeignKey(Thing, on_delete=models.CASCADE)",
      '    c = models.ForeignKey(f"x.Y", on_delete=models.CASCADE)',
      "    d = models.ForeignKey(Pkg, on_delete=models.CASCADE)",
      "    e = models.ForeignKey(Broken, on_delete=models.CASCADE)",
      "    g = models.ForeignKey(Long, on_delete=models.CASCADE)",
      "    class Meta:",
      "        db_table = r'raw_a'",
    ),
    ["table raw_a", "column raw_a.id", "column raw_a.a_id", "column raw_a.b_id", "fk raw_a.b_id -> thing", "column raw_a.c_id", "column raw_a.d_id", "fk raw_a.d_id -> pkg", "column raw_a.e_id", "column raw_a.g_id"],
  );
});

// ---- SQLAlchemy -----------------------------------------------------------------------------------

// @req CODE-21
test("SQLAlchemy declarative: __tablename__ names the table, Column and mapped_column and Mapped annotations are columns, foreign keys name their table", () => {
  assert.deepEqual(
    sa(
      "from sqlalchemy.orm import Mapped, mapped_column, relationship",
      "class Base(DeclarativeBase): pass",
      "class User(Base):",
      '    __tablename__ = "users"',
      "    id = Column(Integer, primary_key=True)",
      '    email = Column("email_address", String(120))',
      "    nick: Mapped[str]",
      "    bio: Mapped[Optional[str]] = mapped_column(String(200))",
      "    posts: Mapped[List['Post']] = relationship(back_populates='author')",
      "    __table_args__ = {'sqlite_autoincrement': True}",
      "    age: int",
      "class Post(Base):",
      "    __tablename__ = 'posts'",
      "    id = Column(Integer, primary_key=True)",
      '    author_id = Column(Integer, ForeignKey("users.id", ondelete="CASCADE"))',
      "    editor_id: Mapped[int] = mapped_column(ForeignKey(User.id))",
      '    schema_id = Column(ForeignKey("audit.users.id"))',
      "    other_id = Column(ForeignKey(Other.id))",
      '    bad_id = Column(ForeignKey("users"))',
      "    sel_id = Column(ForeignKey(column=x))",
    ),
    [
      "table users", "column users.id", "column users.email_address", "column users.nick", "column users.bio",
      "table posts", "column posts.id", "column posts.author_id", "fk posts.author_id -> users", "column posts.editor_id", "fk posts.editor_id -> users",
      "column posts.schema_id", "fk posts.schema_id -> audit.users", "column posts.other_id", "column posts.bad_id", "column posts.sel_id",
    ],
  );
});

// @req CODE-21
test("SQLAlchemy: a foreign key to a formatted string, a call, a number, a nameless Table or a dotted path that isn't .c names no table", () => {
  assert.deepEqual(
    sa(
      "dyn = Table(name, m)",
      "class T(Base):",
      "    __tablename__ = u't'",
      '    a = Column(ForeignKey(f"x.id"))',
      "    b = Column(ForeignKey(lookup('x')))",
      "    c = Column(ForeignKey(5))",
      "    d = Column(ForeignKey(dyn.c.id))",
      "    e = Column(ForeignKey(a.b.c))",
    ),
    ["table t", "column t.a", "column t.b", "column t.c", "column t.d", "column t.e"],
  );
});

// @req CODE-21
test("SQLAlchemy: mixins and __abstract__ bases give their columns, a subclass with its own table joins, one without shares its parent's", () => {
  assert.deepEqual(
    sa(
      "class Audit:",
      "    created_by = Column(String)",
      "class Abstract(Base):",
      "    __abstract__ = True",
      "    id = Column(Integer, primary_key=True)",
      "class Employee(Audit, Abstract):",
      '    __tablename__ = "employee"',
      "    name = Column(String)",
      "class Engineer(Employee):",
      '    __tablename__ = "engineer"',
      '    id = Column(Integer, ForeignKey("employee.id"), primary_key=True)',
      "class Manager(Employee):",
      "    level = Column(String)",
      "class Payslip(Base):",
      '    __tablename__ = "payslips"',
      "    id = Column(Integer, primary_key=True)",
      "    employee_id = Column(ForeignKey(Manager.id))",
      "class Loose(Unknown):",
      "    x = Column(Integer)",
    ),
    [
      "table employee", "column employee.created_by", "column employee.id", "column employee.name",
      "table engineer", "column engineer.id", "fk engineer.id -> employee",
      "column employee.level",
      "table payslips", "column payslips.id", "column payslips.employee_id", "fk payslips.employee_id -> employee",
    ],
  );
});

// @req CODE-21
test("Flask-SQLAlchemy: a db.Model without __tablename__ is named in snake case, and db.Table associations are tables", () => {
  assert.deepEqual(
    keys(
      "app/models.py",
      "db = SQLAlchemy()",
      'tags = db.Table("post_tags", db.Column("post_id", db.ForeignKey("blog_post.id")), db.Column(db.Integer))',
      "class BlogPost(db.Model):",
      "    id = db.Column(db.Integer, primary_key=True)",
      "class OAuth2Client(db.Model):",
      '    owner_id = db.Column(db.ForeignKey("user.id"))',
      "class HTTPRequestLog(db.Model): pass",
      "class Hidden(db.Model):",
      "    __abstract__ = True",
      "class Child(BlogPost):",
      "    extra = db.Column(db.String)",
    ),
    [
      "table post_tags", "column post_tags.post_id", "fk post_tags.post_id -> blog_post",
      "table blog_post", "column blog_post.id",
      "table o_auth2_client", "column o_auth2_client.owner_id", "fk o_auth2_client.owner_id -> user",
      "table http_request_log",
      "column blog_post.extra",
    ],
  );
});

// @req CODE-21
test("Flask-SQLAlchemy: only a db.Model subclass is a table without __tablename__, so a peewee or other <x>.Model gives none", () => {
  assert.deepEqual(
    keys(
      "app/models.py",
      "import peewee as pw",
      "class Person(pw.Model):",
      "    name = pw.CharField()",
      "class Pet(peewee.Model): pass",
      "class Row(orm.Model):",
      "    x = Column(Integer)",
      "class Kept(db.Model): pass",
    ),
    ["table kept"],
  );
});

// @req CODE-21
test("SQLAlchemy Core: a top-level Table assignment is a table with its named Columns, and a foreign key may name a Table's .c column", () => {
  assert.deepEqual(
    keys(
      "core/tables.py",
      "import sqlalchemy as sa",
      'accounts = Table("accounts", metadata, Column("id", Integer, primary_key=True))',
      'invoices = sa.Table("invoices", metadata, sa.Column("account_id", ForeignKey(accounts.c.id)), sa.Index("ix", "account_id"), Column(Integer))',
      'reflected = Table("legacy", metadata, autoload_with=engine)',
      "dynamic = Table(name, metadata)",
      "def build(meta):",
      '    t = Table("tmp", meta, Column("x", Integer))',
      'cols = [Column("id", Integer)]',
      'op.create_table("subs", sa.Column("id", sa.Integer()))',
    ),
    [
      "table accounts", "column accounts.id",
      "table invoices", "column invoices.account_id", "fk invoices.account_id -> accounts",
      "table legacy",
    ],
  );
});

// @req CODE-21
test("each entity says its kind, framework, table, column and target, and a key found twice is given once", () => {
  assert.deepEqual(
    pythonModels(
      "shop/models.py",
      [DJ, "class Tag(models.Model):", '    parent = models.ForeignKey("self", on_delete=models.CASCADE)', 'class Row(Base):', '    __tablename__ = "rows"', '    __tablename__ = "rows"', "    x = Column(Integer)", "    x = Column(Integer)"].join("\n"),
    ),
    [
      { kind: "table", framework: "django", table: "shop_tag", key: "table shop_tag" },
      { kind: "column", framework: "django", table: "shop_tag", column: "id", key: "column shop_tag.id" },
      { kind: "column", framework: "django", table: "shop_tag", column: "parent_id", key: "column shop_tag.parent_id" },
      { kind: "fk", framework: "django", table: "shop_tag", column: "parent_id", target: "shop_tag", key: "fk shop_tag.parent_id -> shop_tag" },
      { kind: "table", framework: "sqlalchemy", table: "rows", key: "table rows" },
      { kind: "column", framework: "sqlalchemy", table: "rows", column: "x", key: "column rows.x" },
    ],
  );
});

// ---- what is no model -----------------------------------------------------------------------------

// @req CODE-21
test("lookalikes give nothing: DTOs, schemas, serializers, forms, migrations, comments, strings and other files", () => {
  assert.deepEqual(
    django(
      "api/serializers.py",
      "from pydantic import BaseModel",
      "class Status(models.TextChoices):",
      '    A = "a", "A"',
      "class S(serializers.ModelSerializer):",
      "    price = serializers.DecimalField(max_digits=5)",
      "class F(forms.ModelForm):",
      "    title = forms.CharField()",
      "class Dto(BaseModel):",
      "    id: int",
      "@dataclass",
      "class Rec:",
      "    id: int = field(default=0)",
      "class Migration(migrations.Migration):",
      '    operations = [migrations.CreateModel(name="X", fields=[("id", models.AutoField(primary_key=True))])]',
      "# class Gone(models.Model):",
      "#     x = models.IntegerField()",
      '"""',
      "class Doc(models.Model):",
      "    x = models.IntegerField()",
      '"""',
      "s = 'class Str(models.Model): pass'",
    ),
    [],
  );
  assert.deepEqual(
    sa(
      "class Schema(ma.Schema):",
      "    id = fields.Int()",
      "    __tablename__ = fields.Str()",
      "class Table2:",
      '    __tablename__ = f"t_{x}"',
      "    id = Column(Integer)",
      "class Spaced(Base):",
      '    __tablename__ = "has space"',
      "    id = Column(Integer)",
      "class Url(Base):",
      '    __tablename__ = "postgres://u:p@h/db"',
      "    id = Column(Integer)",
      "def upgrade():",
      '    op.create_table("subs", sa.Column("id", sa.Integer()))',
      '    op.add_column("users", sa.Column("tz", sa.String()))',
    ),
    [],
  );
  assert.deepEqual(keys("models.ts", DJ, "class A(models.Model): pass"), []);
  assert.deepEqual(keys("Makefile", "class A(Base):", '    __tablename__ = "a"'), []);
  assert.deepEqual(pythonModels("a.py", undefined as unknown as string), []);
  assert.deepEqual(pythonModels("a.py", ""), []);
});

// ---- hostile inputs -------------------------------------------------------------------------------

// @req CODE-21
test("poisoned and Unicode inputs: prototype names and non-Latin names are text, and nothing throws", () => {
  assert.deepEqual(
    django(
      "__proto__/models.py",
      "class constructor(models.Model):",
      "    __proto__ = models.IntegerField()",
      "    toString = models.ForeignKey('hasOwnProperty', on_delete=models.CASCADE)",
      "class Benutzer(models.Model):",
      "    größe = models.IntegerField()",
      '    名前 = models.CharField(db_column="名前_列")',
      '    evil = models.CharField(db_column="a\u202eb")',
      '    nul = models.CharField(db_column="a\\0b")',
    ),
    [
      "table __proto___constructor", "column __proto___constructor.id", "column __proto___constructor.__proto__",
      "column __proto___constructor.toString_id", "fk __proto___constructor.toString_id -> __proto___hasownproperty",
      "table __proto___benutzer", "column __proto___benutzer.id", "column __proto___benutzer.größe", "column __proto___benutzer.名前_列",
      "column __proto___benutzer.evil", "column __proto___benutzer.nul",
    ],
  );
  assert.equal(({} as Record<string, unknown>).id, undefined);
  // Unclosed brackets, strings and classes: what was read before the fault is kept.
  assert.deepEqual(sa("class A(Base):", '    __tablename__ = "a"', "    x = Column(Integer", "class B(Base):"), ["table a"]);
  assert.deepEqual(sa("class A(Base", '    __tablename__ = "a"'), []);
  assert.deepEqual(sa("class (Base):", '    __tablename__ = "a"', "class", ")))", "x = Table(", ": = ;"), []);
  assert.deepEqual(sa("class A(Base):", '    __tablename__ = "a', "    x = Column(Integer)"), []);

  // Random damage to real fixtures, and random bytes: the detector always answers.
  const corpus = fixtures();
  let seed = 21;
  const rnd = () => ((seed = (seed * 1103515245 + 12345) % 2 ** 31) / 2 ** 31);
  const alphabet = " \n\t\\@(){}[],;:=\"'`.#<>\u00e9\ud83d\u202e";
  for (let n = 0; n < 300; n++) {
    const [path, text] = corpus[Math.floor(rnd() * corpus.length)]!;
    const at = Math.floor(rnd() * text.length);
    const cut = text.slice(at, at + Math.floor(rnd() * 600));
    const noise = Array.from({ length: 60 }, () => alphabet[Math.floor(rnd() * alphabet.length)]).join("");
    for (const t of [cut, noise, cut + noise, noise + cut, text.slice(0, at) + noise + text.slice(at)]) {
      for (const e of pythonModels(path, t)) assert.ok(/^(table|column|fk) /.test(e.key), e.key);
    }
  }
});

// @req CODE-21
test("only names are kept: a planted secret in a default, a URL, a setting or a comment is never returned", () => {
  const secrets = ["hunter2", "sk_live_51Hx", "AKIAIOSFODNN7EXAMPLE", "ghp_planted", "xoxb-planted"];
  const out = pythonModels(
    "acct/models.py",
    [
      "import os",
      DJ,
      'from sqlalchemy import Column, String',
      "class Account(models.Model):",
      '    password = models.CharField(max_length=64, default="hunter2")',
      '    token = models.CharField(db_column=os.environ.get("COL", "sk_live_51Hx"))',
      '    key = models.CharField(help_text="AKIAIOSFODNN7EXAMPLE")  # ghp_planted',
      "    class Meta:",
      '        db_table = "postgres://admin:hunter2@db/x"',
      "class Cred(Base):",
      '    __tablename__ = os.getenv("T", "xoxb-planted")',
      "class Key(Base):",
      '    __tablename__ = "keys"',
      '    secret = Column(String, default="sk_live_51Hx", server_default="hunter2")',
      '    url = Column("https://u:hunter2@h/x", String)',
    ].join("\n"),
  );
  assert.deepEqual(out.map((e) => e.key), [
    "table acct_account", "column acct_account.id", "column acct_account.password", "column acct_account.token", "column acct_account.key",
    "table keys", "column keys.secret", "column keys.url",
  ]);
  const all = JSON.stringify(out);
  for (const s of secrets) assert.ok(!all.includes(s), s);
});

// @req CODE-21
test("a long chain of bases, each named before it is written, is resolved without running out of stack in both frameworks", () => {
  const n = 5000;
  const chain = (name: string, root: string, body: (i: number) => string) =>
    Array.from({ length: n }, (_, i) => `class ${name}${i}(${i < n - 1 ? `${name}${i + 1}` : root}):\n${body(i)}`).join("\n");
  // Django: each model a subclass of the concrete model after it.
  const concrete = Array.from({ length: n - 1 }, (_, i) => [`table a_c${i}`, `column a_c${i}.c${i + 1}_ptr_id`, `fk a_c${i}.c${i + 1}_ptr_id -> a_c${i + 1}`]).flat();
  assert.deepEqual(keys("a/models.py", DJ, chain("C", "models.Model", () => "    pass")), [...concrete, `table a_c${n - 1}`, `column a_c${n - 1}.id`]);
  // Django: a chain of abstract models passes the last one's field down to a model above them all.
  const abstract = chain("A", "models.Model", (i) => (i === n - 1 ? "    f = models.IntegerField()\n" : "") + "    class Meta:\n        abstract = True");
  assert.deepEqual(keys("a/models.py", DJ, "class T(A0): pass", abstract), ["table a_t", "column a_t.id", "column a_t.f"]);
  // SQLAlchemy: single-table inheritance down a chain to the class with the table.
  const single = chain("S", "Base", (i) => (i === 0 ? "    x = Column(Integer)" : i === n - 1 ? "    __tablename__ = 't'\n    id = Column(Integer)" : "    pass"));
  assert.deepEqual(keys("a/models.py", single), ["column t.x", "table t", "column t.id"]);
  // SQLAlchemy: a chain of mixins gives the last one's column to the table above them all.
  const mixins = chain("M", "object", (i) => (i === n - 1 ? "    c = Column(Integer)" : "    pass"));
  assert.deepEqual(keys("a/models.py", "class T(Base, M0):", "    __tablename__ = 't'", mixins), ["table t", "column t.c"]);
});

// ---- linear work ----------------------------------------------------------------------------------

// @req CODE-21
test("linear work: doubling the input at most doubles the detector's steps, pathological inputs included", () => {
  const units: [string, (k: number) => string][] = [
    ["a/models.py", (k) => DJ + "\n" + Array.from({ length: 20 * k }, (_, i) => `class M${i}(models.Model):\n    x = models.ForeignKey(M${i ? i - 1 : 0}, on_delete=models.CASCADE)\n`).join("")],
    ["a/models.py", (k) => DJ + "\nclass M(models.Model):\n" + "    x = models.CharField(max_length=9, db_column='c', null=True)\n".repeat(40 * k)],
    // Each abstract model adds a field to the one before it, and each concrete model inherits the chain.
    ["a/models.py", (k) => DJ + "\n" + Array.from({ length: 30 * k }, (_, i) => `class A${i}(${i ? `A${i - 1}` : "models.Model"}):\n    f${i} = models.IntegerField()\n    class Meta:\n        abstract = True\nclass C${i}(A${i}): pass\n`).join("")],
    ["a/models.py", (k) => "class M(Base):\n    __tablename__ = 'm'\n" + "    x: Mapped[int] = mapped_column(ForeignKey('t.id'), primary_key=True)\n".repeat(40 * k)],
    ["a/models.py", (k) => Array.from({ length: 30 * k }, (_, i) => `class X${i}(${i ? `X${i - 1}` : "object"}):\n    c${i} = Column(Integer)\nclass T${i}(X${i}, Base):\n    __tablename__ = 't${i}'\n`).join("")],
    ["a/models.py", (k) => "t = Table('t', m, " + "Column('c', Integer, ForeignKey('u.id')), ".repeat(60 * k) + ")\n"],
    ["a/models.py", (k) => DJ + "\nclass M(models.Model):\n    x = models.CharField(" + "(".repeat(200 * k) + ")".repeat(200 * k) + ")\n"],
    ["a/models.py", (k) => "class A:\n".repeat(100 * k) + "    pass\n"],
    ["a/models.py", (k) => Array.from({ length: 100 * k }, (_, i) => " ".repeat(i % 50) + "class C:\n").join("")],
    ["a/models.py", (k) => DJ + "\n" + "class B(models.Model): a = models.IntegerField(); b = models.IntegerField(); c = models.IntegerField()\n".repeat(30 * k)],
    // One inherited foreign key with many arguments and a long string, shared by many subclasses: it is read once.
    ["a/models.py", (k) => "class Mix:\n    a = Column(Integer, " + "x, ".repeat(10 * k) + "ForeignKey('u.id'))\n" + Array.from({ length: 10 * k }, (_, i) => `class T${i}(Mix, Base):\n    __tablename__ = 't${i}'\n`).join("")],
    ["a/models.py", (k) => DJ + "\nclass A(models.Model):\n    f = models.ForeignKey(" + "x=1, ".repeat(10 * k) + "to='" + "a.".repeat(50 * k) + "B')\n    class Meta:\n        abstract = True\n" + Array.from({ length: 10 * k }, (_, i) => `class C${i}(A): pass\n`).join("")],
    ["a/models.py", (k) => DJ + "\nfrom " + "a.".repeat(50 * k) + "models import U\nclass M(models.Model):\n" + Array.from({ length: 10 * k }, (_, i) => `    u${i} = models.ForeignKey(U)\n`).join("")],
  ];
  for (const [file, make] of units) {
    const w = (text: string) => {
      const work = { n: 0 };
      pythonModels(file, text, work);
      return work.n;
    };
    const w1 = w(make(20));
    const w2 = w(make(40));
    assert.ok(w2 <= 2.2 * w1, `${file}: ${w1} -> ${w2} for ${make(1).slice(0, 60)}`);
    assert.ok(w2 <= 12 * make(40).length, `${file}: ${w2} steps for ${make(40).length} characters`);
  }
});

// @req CODE-21
test("on real models the detector's work stays within 1.3 times the code scan's for the same file", () => {
  for (const [path, text] of fixtures()) {
    const mine = { n: 0 };
    const scan = { n: 0 };
    pythonModels(path, text, mine);
    scanSource(path, text, { work: scan });
    assert.ok(mine.n <= 1.3 * scan.n, `${path}: ${mine.n} steps against the scan's ${scan.n}`);
  }
});

// ---- the held-out gate ----------------------------------------------------------------------------

// @req CODE-21
test("the sealed models-python corpus passes the detector gate", () => {
  const expect = JSON.parse(readFileSync(join(CORPUS, "expect.json"), "utf8")) as CorpusExpect;
  const found: Record<string, string[]> = {};
  for (const [path, text] of fixtures()) found[path] = pythonModels(path, text).map((e) => e.key);
  const score = scoreCorpus(expect, found);
  const gate = accuracyGate(score, expect.gate);
  const report = `TP ${score.tp} of ${score.positives}, FP ${score.fp}; recall lower ${gate.recall.lower?.toFixed(3)}, precision lower ${gate.precision.lower?.toFixed(3)}; missed ${JSON.stringify(score.missed)}; extra ${JSON.stringify(score.extra)}`;
  console.log(`models-python gate: ${report}`);
  assert.ok(gate.pass, `${gate.reasons.join("; ")}: ${report}`);
});
