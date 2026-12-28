// The models-jvm family (CODE-23, plan §5 Detectors): JPA tables, columns and foreign keys read from
// Java and Kotlin without running anything, keyed `table <name>`, `column <table>.<column>` and
// `fk <table>.<column> -> <table>`. Each file is read alone (`readJvmModels`) and a project's reads are
// joined by a pure resolver (`resolveJvmModels`), so superclasses, embeddables and targets in other files
// count. Mapped superclasses and embeddables alone, transient and static fields, formulas, mapped-by and
// collection sides, records, DTOs, other frameworks' `@Entity`, comments and strings give none. It is
// pure, linear and never throws, and keeps only names. Its accuracy is the sealed `models-jvm` corpus's,
// judged by the one gate (`build/accuracy.ts`).
import assert from "node:assert/strict";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { accuracyGate, type CorpusExpect, scoreCorpus } from "../build/accuracy.ts";
import { scanSource } from "../src/analyze/code/scan.ts";
import { jvmModels, readJvmModels, resolveJvmModels } from "../src/analyze/detectors/models-jvm.ts";

type Src = [path: string, text: string];
const J = "import jakarta.persistence.*;";
const K = "import jakarta.persistence.*";
/** The keys a project of files gives, sorted (the order of entities is not part of the contract here). */
const keys = (...files: Src[]) => resolveJvmModels(files.map(([p, t]) => readJvmModels(p, t))).map((e) => e.key).sort();
const java = (...l: string[]) => keys(["src/A.java", [J, ...l].join("\n")]);
const kotlin = (...l: string[]) => keys(["src/A.kt", [K, ...l].join("\n")]);
const sorted = (...k: string[]) => [...k].sort();
const CORPUS = join(import.meta.dirname, "corpus", "models-jvm");

/** Every file under a folder of the corpus, by its path relative to the corpus folder. */
function filesUnder(rel: string): Src[] {
  const out: Src[] = [];
  const walk = (r: string): void => {
    for (const name of readdirSync(join(CORPUS, r)).sort()) {
      const path = `${r}/${name}`;
      if (statSync(join(CORPUS, path)).isDirectory()) walk(path);
      else out.push([path, readFileSync(join(CORPUS, path), "utf8")]);
    }
  };
  walk(rel);
  return out;
}

// ---- entities, tables and columns -----------------------------------------------------------------

// @req CODE-23
test("Java: an @Entity is a table named by @Table, its entity name or its class, and each instance field a column named by @Column or itself", () => {
  assert.deepEqual(
    java(
      "@Entity",
      '@Table(name = "users")',
      "public class User {",
      "    private static final long serialVersionUID = 1L;",
      "    @Id @GeneratedValue private Long id;",
      '    @Column(name = "user_name", nullable = false) private String name;',
      '    private String a, b = "x", c;',
      "    private byte data[];",
      "    private Map<String, List<Integer>> attrs = new HashMap<String, List<Integer>>();",
      "    transient int cache;",
      "    @Transient private String shown;",
      '    @Formula("(select count(*) from orders o where o.user_id = id)") private int total;',
      "    @Version private int version;",
      "    public String getName() { int local = 1; return name; }",
      "    static { int s = 1; }",
      "    { int init = 2; }",
      "    public User() {}",
      "    class Inner { private String innerField; }",
      "    enum Kind { A, B; private int weight; }",
      "}",
      "@Entity class Plain { @Id long id; }",
      '@Entity(name = "Named") class Renamed { @Id long id; }',
      '@Entity(name = "Other") @Table(name = "others") class Both { @Id long id; }',
    ),
    sorted(
      "table users", "column users.id", "column users.user_name", "column users.a", "column users.b", "column users.c",
      "column users.data", "column users.attrs", "column users.version",
      "table Plain", "column Plain.id", "table Named", "column Named.id", "table others", "column others.id",
    ),
  );
});

// @req CODE-23
test("an annotation is JPA's by a javax or jakarta import (by name, alias or star) or a qualified name, never another package's", () => {
  assert.deepEqual(keys(["a/A.java", "import javax.persistence.Entity;\nimport javax.persistence.Id;\n@Entity class A { @Id long id; }"]), ["column A.id", "table A"]);
  assert.deepEqual(keys(["a/B.java", "@jakarta.persistence.Entity\n@javax.persistence.Table(name = \"bees\")\nclass B { long id; }"]), ["column bees.id", "table bees"]);
  assert.deepEqual(keys(["a/C.kt", "import jakarta.persistence.Entity as JpaEntity\n@JpaEntity class C(val id: Long)"]), ["column C.id", "table C"]);
  // Another package's @Entity, or none imported at all, is no JPA entity, even beside a JPA import.
  assert.deepEqual(keys(["a/D.java", "import androidx.room.Entity;\nimport jakarta.persistence.*;\n@Entity class D { long id; }"]), []);
  assert.deepEqual(keys(["a/E.java", "@Entity class E { long id; }"]), []);
  assert.deepEqual(keys(["a/F.kt", "import dev.morphia.annotations.Entity\nimport jakarta.persistence.Id\n@Entity class F(@Id val id: Long)"]), []);
  // A @Column from Spring Data names nothing: the field keeps its own name.
  assert.deepEqual(
    keys(["a/G.java", "import jakarta.persistence.Entity;\nimport jakarta.persistence.Id;\nimport org.springframework.data.relational.core.mapping.Column;\n@Entity class G { @Id long id; @Column(\"amount\") long cents; }"]),
    ["column G.cents", "column G.id", "table G"],
  );
  assert.deepEqual(keys(["a/H.java", "import jakarta.persistence.Entity;\nimport jakarta.persistence.Id;\n@Entity class H { @Id long id; @Transient int t; @Column(name = \"x\") int c; }"]), ["column H.c", "column H.id", "column H.t", "table H"]);
});

// ---- relations ------------------------------------------------------------------------------------

// @req CODE-23
test("relations: a @ManyToOne or owning @OneToOne is a join column with a foreign key, found across files by import, package or name", () => {
  const files: Src[] = [
    ["src/shop/Customer.java", ["package shop;", J, '@Entity @Table(name = "customers") class Customer {', '    @Id @Column(name = "customer_no") String no;', '    @OneToMany(mappedBy = "customer") List<Order> orders;', '    @OneToMany @JoinColumn(name = "owner_no") List<Card> cards;', "    @ManyToMany Set<Tag> tags;", "    @ElementCollection List<String> phones;", '    @OneToOne(mappedBy = "customer") Profile profile;', "}"].join("\n")],
    ["src/shop/Order.java", ["package shop;", J, "import other.Region;", '@Entity(name = "Purchase") class Order {', "    @Id Long id;", "    @ManyToOne Customer customer;", '    @ManyToOne @JoinColumn(name = "billing_no") Customer billedTo;', '    @OneToOne @JoinColumn(name = "") Card card;', "    @ManyToOne(targetEntity = Customer.class) Object buyer;", "    @ManyToOne Region region;", "    @ManyToOne Unknown mystery;", '    @ManyToOne @JoinColumn(name = "x_id") Unknown other;', "    @ManyToOne(fetch = FetchType.LAZY) Order parent;", "}"].join("\n")],
    ["src/shop/Card.java", ["package shop;", J, "@Entity class Card { @Id long id; }"].join("\n")],
    ["src/other/Region.java", ["package other;", J, '@Entity @Table(name = "regions") class Region { @Id @Column(name = "code") String code; }'].join("\n")],
    ["src/shop/Tag.java", ["package shop;", J, "@Entity class Tag { @Id long id; }"].join("\n")],
    ["src/shop/Profile.java", ["package shop;", J, "@Entity class Profile { @Id long id; @OneToOne Customer customer; }"].join("\n")],
  ];
  const want = sorted(
    "table customers", "column customers.customer_no",
    "table Card", "column Card.id", "column Card.owner_no", "fk Card.owner_no -> customers",
    "table Purchase", "column Purchase.id",
    "column Purchase.customer_customer_no", "fk Purchase.customer_customer_no -> customers",
    "column Purchase.billing_no", "fk Purchase.billing_no -> customers",
    "column Purchase.card_id", "fk Purchase.card_id -> Card",
    "column Purchase.buyer_customer_no", "fk Purchase.buyer_customer_no -> customers",
    "column Purchase.region_code", "fk Purchase.region_code -> regions",
    "column Purchase.mystery_id", "column Purchase.x_id",
    "column Purchase.parent_id", "fk Purchase.parent_id -> Purchase",
    "table Tag", "column Tag.id", "table regions", "column regions.code",
    "table Profile", "column Profile.id", "column Profile.customer_customer_no", "fk Profile.customer_customer_no -> customers",
  );
  assert.deepEqual(keys(...files), want);
  // The reads are independent: joined in any order, they give the same.
  assert.deepEqual(keys(...[...files].reverse()), want);
});

// @req CODE-23
test("relations: two classes of one name are told apart by import and package, and an ambiguous name finds no target", () => {
  const files: Src[] = [
    ["a/User.java", ["package a;", J, '@Entity @Table(name = "a_users") class User { @Id long id; }'].join("\n")],
    ["b/User.java", ["package b;", J, '@Entity @Table(name = "b_users") class User { @Id @Column(name = "uid") long id; }'].join("\n")],
    ["a/Post.java", ["package a;", J, "@Entity class Post { @Id long id; @ManyToOne User author; @ManyToOne b.User editor; }"].join("\n")],
    ["c/Note.java", ["package c;", J, "import b.User;", "@Entity class Note { @Id long id; @ManyToOne User author; }"].join("\n")],
    ["d/Memo.java", ["package d;", J, "import b.*;", "@Entity class Memo { @Id long id; @ManyToOne User author; }"].join("\n")],
    ["e/Page.java", ["package e;", J, "@Entity class Page { @Id long id; @ManyToOne User author; }"].join("\n")],
  ];
  assert.deepEqual(
    keys(...files),
    sorted(
      "table a_users", "column a_users.id", "table b_users", "column b_users.uid",
      "table Post", "column Post.id", "column Post.author_id", "fk Post.author_id -> a_users", "column Post.editor_uid", "fk Post.editor_uid -> b_users",
      "table Note", "column Note.id", "column Note.author_uid", "fk Note.author_uid -> b_users",
      "table Memo", "column Memo.id", "column Memo.author_uid", "fk Memo.author_uid -> b_users",
      "table Page", "column Page.id", "column Page.author_id",
    ),
  );
});

// ---- embeddables ----------------------------------------------------------------------------------

// @req CODE-23
test("embeddables: an @Embedded, @EmbeddedId or @Embeddable-typed attribute gives the embeddable's columns, renamed by its overrides", () => {
  assert.deepEqual(
    keys(
      ["m/Address.java", [J, '@Embeddable class Address { String street; @Column(name = "zip_code") String zip; @Embedded Geo geo; static int N; @Transient String cached; }'].join("\n")],
      ["m/Geo.java", [J, "@Embeddable class Geo { double lat; double lng; }"].join("\n")],
      [
        "m/Person.java",
        [
          J,
          "@Entity class Person {",
          "    @Id long id;",
          "    @Embedded Address home;",
          '    @AttributeOverride(name = "street", column = @Column(name = "work_street"))',
          '    @AttributeOverride(name = "zip", column = @Column(name = "work_zip"))',
          "    @AttributeOverrides({",
          '        @AttributeOverride(name = "geo.lat", column = @Column(name = "work_lat")),',
          '        @AttributeOverride(name = "geo.lng", column = @Column(name = "work_lng"))',
          "    })",
          "    Address work;",
          "    @Embedded Missing gone;",
          "}",
        ].join("\n"),
      ],
      ["m/Place.java", [J, "@Entity class Place { @Id long id; Geo spot; }"].join("\n")],
      ["m/Key.java", [J, "@Embeddable class Key { long a; long b; }"].join("\n")],
      ["m/Line.java", [J, "@Entity class Line { @EmbeddedId Key key; String text; }"].join("\n")],
      ["m/Loop.java", [J, "@Embeddable class Loop { @Embedded Loop inner; int x; }", "@Entity class Holder { @Id long id; Loop loop; }"].join("\n")],
    ),
    sorted(
      "table Person", "column Person.id", "column Person.street", "column Person.zip_code", "column Person.lat", "column Person.lng",
      "column Person.work_street", "column Person.work_zip", "column Person.work_lat", "column Person.work_lng",
      "table Place", "column Place.id", "column Place.lat", "column Place.lng",
      "table Line", "column Line.a", "column Line.b", "column Line.text",
      "table Holder", "column Holder.id", "column Holder.x",
    ),
  );
});

// @req CODE-23
test("embeddables nest to 32 levels: the 32nd embeddable's columns are read and the 33rd's are not", () => {
  const chain = Array.from({ length: 33 }, (_, i) => `@Embeddable class G${i + 1} { long x${i + 1};${i < 32 ? ` G${i + 2} next;` : ""} }`);
  assert.deepEqual(
    java("@Entity class H { @Id long id; G1 g; }", ...chain),
    sorted("table H", "column H.id", ...Array.from({ length: 32 }, (_, i) => `column H.x${i + 1}`)),
  );
});

// ---- inheritance ----------------------------------------------------------------------------------

// @req CODE-23
test("inheritance: mapped superclasses give their columns; single-table, joined and table-per-class subclasses follow their root", () => {
  const f = (name: string, ...l: string[]): Src => [`inh/${name}.java`, [J, ...l].join("\n")];
  assert.deepEqual(
    keys(
      f("Base", '@MappedSuperclass abstract class Base { @Id @GeneratedValue Long id; @Column(name = "created_at") Instant createdAt; }'),
      f("Audited", "@MappedSuperclass class Audited extends Base { String createdBy; }"),
      f("Helper", "class Helper { String helperField; }"),
      f("Doc", "@Entity class Doc extends Helper { @Id long id; }"),
      f("Note", '@Entity @Table(name = "notes") class Note extends Audited { String body; }'),
      // SINGLE_TABLE, the default: subclasses' columns are the root's, with DTYPE.
      f("Animal", '@Entity @Table(name = "animals") class Animal extends Base { String name; }'),
      f("Dog", "@Entity class Dog extends Animal { boolean goodBoy; }"),
      f("Puppy", '@Entity @Table(name = "ignored") class Puppy extends Dog { int age; }'),
      f("Shape", '@Entity @DiscriminatorColumn(name = "kind") class Shape { @Id long id; }'),
      f("Lone", "@Entity class Lone { @Id long id; }"),
      // JOINED: each subclass its own table, keyed by its parent's id column or @PrimaryKeyJoinColumn.
      f("Vehicle", '@Entity @Inheritance(strategy = InheritanceType.JOINED) @Table(name = "vehicles") class Vehicle { @Id @Column(name = "vid") long id; String make; }'),
      f("Car", "@Entity class Car extends Vehicle { int doors; }"),
      f("SportsCar", '@Entity @PrimaryKeyJoinColumn(name = "car_ref") @Table(name = "sports") class SportsCar extends Car { int hp; }'),
      // TABLE_PER_CLASS: each subclass its own table with every inherited column.
      f("Asset", "@Entity @Inheritance(strategy = InheritanceType.TABLE_PER_CLASS) class Asset extends Base { String label; }"),
      f("Laptop", "@Entity class Laptop extends Asset { String cpu; }"),
      f("Server", "import static jakarta.persistence.InheritanceType.SINGLE_TABLE;\n@Entity @Inheritance(strategy = SINGLE_TABLE) class Server { @Id long id; }"),
    ),
    sorted(
      "table Doc", "column Doc.id",
      "table notes", "column notes.id", "column notes.created_at", "column notes.createdBy", "column notes.body",
      "table animals", "column animals.id", "column animals.created_at", "column animals.name", "column animals.DTYPE", "column animals.goodBoy", "column animals.age",
      "table Shape", "column Shape.id", "column Shape.kind",
      "table Lone", "column Lone.id",
      "table vehicles", "column vehicles.vid", "column vehicles.make",
      "table Car", "column Car.vid", "fk Car.vid -> vehicles", "column Car.doors",
      "table sports", "column sports.car_ref", "fk sports.car_ref -> Car", "column sports.hp",
      "table Asset", "column Asset.id", "column Asset.created_at", "column Asset.label",
      "table Laptop", "column Laptop.id", "column Laptop.created_at", "column Laptop.label", "column Laptop.cpu",
      "table Server", "column Server.id",
    ),
  );
});

// @req CODE-23
test("a relation's default join column uses its target's id column, inherited, joined or embedded-free", () => {
  assert.deepEqual(
    java(
      '@MappedSuperclass class Base { @Id @Column(name = "pk") long id; }',
      '@Entity @Table(name = "teams") class Team extends Base { }',
      '@Entity @Inheritance(strategy = InheritanceType.JOINED) @Table(name = "parties") class Party { @Id @Column(name = "party_id") long id; }',
      '@Entity @Table(name = "orgs") class Org extends Party { }',
      "@Entity class Player { @Id long id; @ManyToOne Team team; @ManyToOne Org org; }",
    ),
    sorted(
      "table teams", "column teams.pk", "table parties", "column parties.party_id",
      "table orgs", "column orgs.party_id", "fk orgs.party_id -> parties",
      "table Player", "column Player.id", "column Player.team_pk", "fk Player.team_pk -> teams", "column Player.org_party_id", "fk Player.org_party_id -> orgs",
    ),
  );
});

// ---- Kotlin -------------------------------------------------------------------------------------

// @req CODE-23
test("Kotlin: constructor val and var parameters and body properties with a backing field are columns; the rest are not", () => {
  assert.deepEqual(
    kotlin(
      "@Entity",
      '@Table(name = "users")',
      "data class User(",
      "    @Id @GeneratedValue val id: Long? = null,",
      '    @Column(name = "user_name") val name: String,',
      '    @field:Column(name = "mail") var email: String = "",',
      "    plain: String,",
      '    @Transient val shown: String = "",',
      "    @ManyToOne(targetEntity = Team::class) val team: Any? = null,",
      '    @OneToMany(mappedBy = "owner") val pets: List<Pet> = emptyList(),',
      ") {",
      "    var nickname: String? = null",
      "    lateinit var role: String",
      "    val upper: String get() = name.uppercase()",
      "    val computed: String",
      "        get() = name",
      "    val lazyThing by lazy { 1 }",
      "    private val secretish = 3",
      "    @Embedded var geo: Geo? = null",
      '    companion object { const val X = "x"; val y = 2 }',
      "    object Nested { val z = 1 }",
      "    fun method() { val local = 1 }",
      "    init { val inInit = 2 }",
      "    constructor(n: String) : this(name = n, plain = n)",
      "}",
      "@Entity class Team(@Id val id: Long)",
      "@Embeddable class Geo(val lat: Double, val lng: Double)",
      '@Entity class Spot(@Id val id: Long, @AttributeOverrides(AttributeOverride(name = "lat", column = Column(name = "y")), AttributeOverride(name = "lng", column = Column(name = "x"))) val at: Geo)',
      "object NotEntity { val q = 1 }",
      "interface Shape { val side: Int }",
      "enum class Kind { A }",
      '@Entity class Pet(@Id val id: Long, @ManyToOne @JoinColumn(name = "owner_id") val owner: User)',
      "@Entity abstract class Abstract(@Id val id: Long) { abstract val shape: Int }",
    ),
    sorted(
      "table users", "column users.id", "column users.user_name", "column users.mail", "column users.team_id", "fk users.team_id -> Team",
      "column users.nickname", "column users.role", "column users.secretish", "column users.lat", "column users.lng",
      "table Team", "column Team.id", "table Spot", "column Spot.id", "column Spot.y", "column Spot.x",
      "table Pet", "column Pet.id", "column Pet.owner_id", "fk Pet.owner_id -> users",
      "table Abstract", "column Abstract.id",
    ),
  );
});

// @req CODE-23
test("Kotlin: superclasses by constructor call, sealed and open hierarchies, and one-line classes", () => {
  assert.deepEqual(
    kotlin(
      "@MappedSuperclass abstract class Base(@Id @GeneratedValue var id: Long? = null) { var createdAt: Long = 0 }",
      '@Entity @Table(name = "vehicles") abstract class Vehicle(var plate: String) : Base(), Comparable<Vehicle>',
      "@Entity class Truck(plate: String, var payload: Int = 0) : Vehicle(plate) { override fun compareTo(other: Vehicle) = 0 }",
      "@Entity class Bike : Vehicle(\"b\")",
      "@Entity class Solo(@Id val id: Long) : java.io.Serializable",
    ),
    sorted(
      "table vehicles", "column vehicles.id", "column vehicles.createdAt", "column vehicles.plate", "column vehicles.DTYPE", "column vehicles.payload",
      "table Solo", "column Solo.id",
    ),
  );
});

// ---- property access ------------------------------------------------------------------------------

// @req CODE-23
test("property access: when the @Id is on a getter, the getters are the attributes, named as java.beans names them", () => {
  assert.deepEqual(
    java(
      '@Entity @Table(name = "accounts") public class Account {',
      "    private Long id; private String login; private boolean active; private String URL; private String temp;",
      '    @Id @GeneratedValue @Column(name = "account_id") public Long getId() { return id; }',
      "    public void setId(Long id) { this.id = id; }",
      '    @Column(name = "login_name") public String getLogin() { return login; }',
      "    public boolean isActive() { return active; }",
      "    public String getURL() { return URL; }",
      "    @Transient public String getTemp() { return temp; }",
      '    public static String getStatic() { return ""; }',
      '    public String getWithArg(int x) { return ""; }',
      "    public void getVoid() { }",
      '    public String get() { return ""; }',
      "    public String isNotBoolean() { return null; }",
      '    @ManyToOne @JoinColumn(name = "team_id") public Team getTeam() { return null; }',
      "    public abstract String getAbstractOne();",
      "}",
      "@Entity class Team { @Id long id; }",
      "@Entity class Child extends Account { private int extra; public int getExtra() { return extra; } }",
    ),
    sorted(
      "table accounts", "column accounts.account_id", "column accounts.login_name", "column accounts.active", "column accounts.URL",
      "column accounts.team_id", "fk accounts.team_id -> Team", "column accounts.abstractOne", "column accounts.DTYPE", "column accounts.extra",
      "table Team", "column Team.id",
    ),
  );
});

// ---- names ----------------------------------------------------------------------------------------

// @req CODE-23
test("names: quoted and backticked names are read inside, empty ones are the default, constants resolve, and anything else gives nothing", () => {
  assert.deepEqual(
    java(
      '@Entity @Table(name = "\\"Quoted\\"") class Q {',
      "    @Id long id;",
      '    @Column(name = "`select`") int sel;',
      '    @Column(name = "") int empty;',
      '    @Column(name = "has space") int spaced;',
      "    @Column(name = NAME) int constant;",
      '    @Column(name = Q.NAME + "_2") int joined;',
      "    @Column(name = Other.MISSING) int missing;",
      "    @Column(name = compute()) int call;",
      '    static final String NAME = "const_col";',
      "}",
      '@Entity @Table(name = "postgres://u:p@h/db") class Url { @Id long id; }',
      '@Entity @Table(name = PREFIX + "items") class Pref { @Id long id; static final String PREFIX = "app_"; }',
      'interface Names { String T = "from_interface"; }',
      "@Entity @Table(name = Names.T) class Iface { @Id long id; }",
      '@Entity @Table(name = Twice.N) class Twice { static final String N = "a"; } class Again { static final String N = "b"; }',
    ),
    sorted(
      "table Quoted", "column Quoted.id", "column Quoted.select", "column Quoted.empty", "column Quoted.const_col", "column Quoted.const_col_2",
      "table app_items", "column app_items.id", "table from_interface", "column from_interface.id",
    ),
  );
  assert.deepEqual(
    kotlin(
      'const val P = "t"',
      'private const val Q = "${P}_q"',
      '@Entity @Table(name = "${P}_teams") class Team(@Id val id: Long)',
      "@Entity @Table(name = Q) class Que(@Id val id: Long)",
      '@Entity @Table(name = "$P") class Short(@Id val id: Long)',
      '@Entity @Table(name = "${unknown}") class Lost(@Id val id: Long)',
      "@Entity @Table(name = Holder.N) class Held(@Id val id: Long)",
      'class Holder { companion object { const val N = "held" } }',
      'val notConst = "nc"',
      "@Entity @Table(name = notConst) class NotConst(@Id val id: Long)",
      'const val `B` = "backticked"',
      "@Entity @Table(name = B) class Tick(@Id val id: Long)",
    ),
    sorted("table t_teams", "column t_teams.id", "table t_q", "column t_q.id", "table t", "column t.id", "table held", "column held.id", "table backticked", "column backticked.id"),
  );
});

// @req CODE-23
test("each entity says its kind, framework, table, column and target, in the order written, and a key found twice is given once", () => {
  assert.deepEqual(
    jvmModels("a/A.java", [J, '@Entity @Table(name = "a") class A { @Id long id; @ManyToOne @JoinColumn(name = "b_id") B b; @Column(name = "id") long dup; }', '@Entity @Table(name = "b") class B { @Id long id; }'].join("\n")),
    [
      { kind: "table", framework: "jpa", table: "a", key: "table a" },
      { kind: "column", framework: "jpa", table: "a", column: "id", key: "column a.id" },
      { kind: "column", framework: "jpa", table: "a", column: "b_id", key: "column a.b_id" },
      { kind: "fk", framework: "jpa", table: "a", column: "b_id", target: "b", key: "fk a.b_id -> b" },
      { kind: "table", framework: "jpa", table: "b", key: "table b" },
      { kind: "column", framework: "jpa", table: "b", column: "id", key: "column b.id" },
    ],
  );
});

// ---- what is no model -----------------------------------------------------------------------------

// @req CODE-23
test("lookalikes give nothing: records, interfaces, enums, other frameworks' entities, DTOs, comments, strings and other files", () => {
  assert.deepEqual(
    java(
      "@Entity public record UserRecord(@Id Long id, @Column(name = \"e\") String email) {}",
      "@Entity interface Shape { String NAME = \"x\"; }",
      "@Entity enum Kind { A; private int w; }",
      "@MappedSuperclass class Base { @Id long id; }",
      "@Embeddable class Addr { String street; }",
      "public class Dto { private Long id; private String email; }",
      "class Service { void run() { @Entity class Local { @Id long id; } } }",
      "// @Entity class Gone { @Id long id; }",
      "/* @Entity class Block { @Id long id; } */",
      'class S { String a = "@Entity class Str { @Id long id; }"; String b = """',
      "  @Entity class Text { @Id long id; }",
      '  """; }',
      "@interface Entity2 { String name() default \"\"; }",
    ),
    [],
  );
  assert.deepEqual(
    kotlin(
      "@Entity object Single { val id = 1L }",
      "@Entity interface Face { val id: Long }",
      "@Entity enum class Dir { N }",
      "data class View(val id: Long, val email: String)",
      'val raw = """@Entity class Raw(@Id val id: Long)"""',
      "fun f() { @Entity class Local(@Id val id: Long) }",
    ),
    [],
  );
  assert.deepEqual(keys(["a/Spring.java", "import org.springframework.data.relational.core.mapping.Table;\nimport org.springframework.data.annotation.Id;\n@Table(\"ledger\") class L { @Id long id; }"]), []);
  assert.deepEqual(keys(["a/Rooms.kt", 'import org.jetbrains.exposed.sql.Table\nobject Rooms : Table("rooms") { val id = integer("id") }']), []);
  assert.deepEqual(keys(["a/models.ts", `${J}\n@Entity class A { @Id long id; }`], ["Makefile", `${J}\n@Entity class B { @Id long id; }`]), []);
  assert.deepEqual(resolveJvmModels([readJvmModels("a/A.java", undefined as unknown as string)]), []);
  assert.deepEqual(jvmModels("a/A.java", ""), []);
  assert.deepEqual(resolveJvmModels([]), []);
});

// @req CODE-23
test("what is not read: @JoinTable and @CollectionTable sides give nothing, and @JoinColumns, @MapsId and @SecondaryTable leave the defaults", () => {
  assert.deepEqual(
    java(
      '@Entity @Table(name = "users") @SecondaryTable(name = "user_details") class User {',
      "    @Id long id;",
      '    @Column(name = "bio", table = "user_details") String bio;',
      '    @ManyToMany @JoinTable(name = "user_roles", joinColumns = @JoinColumn(name = "user_id"), inverseJoinColumns = @JoinColumn(name = "role_id")) Set<Role> roles;',
      '    @ElementCollection @CollectionTable(name = "user_phones", joinColumns = @JoinColumn(name = "user_id")) List<String> phones;',
      '    @ManyToOne @JoinColumns({ @JoinColumn(name = "team_org", referencedColumnName = "org"), @JoinColumn(name = "team_no", referencedColumnName = "no") }) Team team;',
      "}",
      "@Entity class Role { @Id long id; }",
      "@Entity class Team { @Id long id; }",
      "@Entity class Profile { @Id long id; @MapsId @OneToOne User user; }",
    ),
    sorted(
      "table users", "column users.id", "column users.bio", "column users.team_id", "fk users.team_id -> Team",
      "table Role", "column Role.id", "table Team", "column Team.id",
      "table Profile", "column Profile.id", "column Profile.user_id", "fk Profile.user_id -> users",
    ),
  );
});

// ---- hostile inputs -------------------------------------------------------------------------------

// @req CODE-23
test("poisoned and Unicode inputs: prototype names and non-Latin names are text, cycles end, and nothing throws", () => {
  assert.deepEqual(
    java(
      "@Entity class constructor { @Id long __proto__; @ManyToOne hasOwnProperty toString; }",
      "@Entity class hasOwnProperty { @Id long id; }",
      "@Entity class Benutzer { @Id long größe; @Column(name = \"名前_列\") String name; @Column(name = \"a\\u202eb\") String evil; @Column(name = \"a\\0b\") String nul; }",
    ),
    sorted(
      "table constructor", "column constructor.__proto__", "column constructor.toString_id", "fk constructor.toString_id -> hasOwnProperty",
      "table hasOwnProperty", "column hasOwnProperty.id",
      "table Benutzer", "column Benutzer.größe", "column Benutzer.名前_列",
    ),
  );
  assert.equal(({} as Record<string, unknown>).id, undefined);
  // Cycles of superclasses, embeddables and constants end.
  const cycles = java(
    "@Entity class A1 extends B1 { @Id long a; }",
    "@Entity class B1 extends A1 { long b; }",
    "@MappedSuperclass class M1 extends M2 { long m1; }",
    "@MappedSuperclass class M2 extends M1 { long m2; }",
    "@Entity class E1 extends M1 { @Id long id; }",
    "@Entity @Table(name = X) class C { static final String X = Y; static final String Y = X; @Id long id; }",
  );
  for (const k of cycles) assert.ok(/^(table|column|fk) /.test(k), k);
  // Unclosed brackets, strings and classes: what was read before the fault is kept.
  const open = java("@Entity class A { @Id long id; String x");
  assert.ok(open.includes("table A") && open.includes("column A.id"), String(open));
  assert.deepEqual(java("@Entity class { @Id long id; }", "class", "@", "@Entity(", ")))", "}}}"), []);
  for (const k of kotlin("@Entity class A(@Id val id: Long", "@Entity class B(", "    val b: Long")) assert.ok(/^(table|column) A(\.id)?$/.test(k), k);

  // Random damage to real fixtures, and random bytes: the detector always answers.
  const corpus = filesUnder("fixtures").filter(([p]) => /\.(java|kt)$/.test(p));
  let seed = 23;
  const rnd = () => ((seed = (seed * 1103515245 + 12345) % 2 ** 31) / 2 ** 31);
  const alphabet = " \n\t\\@(){}[]<>,;:=\"'`.#$*/\u00e9\ud83d\u202e";
  for (let n = 0; n < 300; n++) {
    const [path, text] = corpus[Math.floor(rnd() * corpus.length)]!;
    const at = Math.floor(rnd() * text.length);
    const cut = text.slice(at, at + Math.floor(rnd() * 600));
    const noise = Array.from({ length: 60 }, () => alphabet[Math.floor(rnd() * alphabet.length)]).join("");
    const reads = [cut, noise, cut + noise, noise + cut, text.slice(0, at) + noise + text.slice(at)].map((t) => readJvmModels(path, t));
    for (const e of resolveJvmModels(reads)) assert.ok(/^(table|column|fk) /.test(e.key), e.key);
  }
});

// @req CODE-23
test("only names are kept: a planted secret in a default, a column definition, a URL, an environment lookup or a comment is never returned", () => {
  const secrets = ["hunter2", "sk_live_51Hx", "AKIAIOSFODNN7EXAMPLE", "ghp_planted", "xoxb-planted"];
  const out = resolveJvmModels([
    readJvmModels(
      "acct/Account.java",
      [
        J,
        '@Entity @Table(name = "accounts") class Account {',
        "    @Id long id;",
        "    @Column(name = \"password\", columnDefinition = \"varchar(64) default 'hunter2'\") String password = \"hunter2\";",
        '    @Column(name = "token") String token = System.getenv().getOrDefault("TOKEN", "sk_live_51Hx");',
        "    String key; // AKIAIOSFODNN7EXAMPLE",
        '    @Column(name = "ghp_planted value") String gh;',
        "}",
        '@Entity @Table(name = "jdbc:postgresql://admin:hunter2@db/x") class Leak { @Id long id; }',
      ].join("\n"),
    ),
    readJvmModels("acct/K.kt", [K, '@Entity @Table(name = "xoxb-planted") class K(@Id val id: Long)', '@Entity class L(@Id val id: Long, val secret: String = "sk_live_51Hx")'].join("\n")),
  ]);
  assert.deepEqual(out.map((e) => e.key).sort(), sorted("table accounts", "column accounts.id", "column accounts.password", "column accounts.token", "column accounts.key", "table L", "column L.id", "column L.secret"));
  const all = JSON.stringify(out);
  for (const s of secrets) assert.ok(!all.includes(s), s);
});

// @req CODE-23
test("a long chain of superclasses, each named before it is written, is resolved without running out of stack", () => {
  const n = 5000;
  // Mapped superclasses: every field reaches the entity at the bottom.
  const mapped = Array.from({ length: n }, (_, i) => `@MappedSuperclass class M${i}${i < n - 1 ? ` extends M${i + 1}` : ""} { long f${i}; }`);
  assert.deepEqual(java("@Entity class E extends M0 { @Id long id; }", ...mapped), sorted("table E", "column E.id", ...Array.from({ length: n }, (_, i) => `column E.f${i}`)));
  // Single table: every subclass's field is the root's.
  const single = Array.from({ length: n }, (_, i) => (i < n - 1 ? `@Entity class C${i} extends C${i + 1} { long f${i}; }` : `@Entity @Table(name = "root") class C${i} { @Id long id; }`));
  assert.deepEqual(java(...single), sorted("table root", "column root.id", "column root.DTYPE", ...Array.from({ length: n - 1 }, (_, i) => `column root.f${i}`)));
  // Joined, across files: every subclass a table keyed to its parent's.
  const joined: Src[] = Array.from({ length: n }, (_, i) => [
    `j/J${i}.java`,
    [J, i < n - 1 ? `@Entity class J${i} extends J${i + 1} { }` : "@Entity @Inheritance(strategy = InheritanceType.JOINED) class J" + i + " { @Id long id; }"].join("\n"),
  ]);
  const want = Array.from({ length: n }, (_, i) => (i < n - 1 ? [`table J${i}`, `column J${i}.id`, `fk J${i}.id -> J${i + 1}`] : [`table J${i}`, `column J${i}.id`])).flat();
  assert.deepEqual(keys(...joined), sorted(...want));
});

// ---- edge shapes ---------------------------------------------------------------------------------

// @req CODE-23
test("Java edge shapes: generic headers, words that only look like keywords, bare annotations, overrides that override nothing, and escapes", () => {
  const D = Array.from({ length: 21 }, (_, i) => `static final String D${i + 1} = D${i} + D${i};`).join(" ");
  assert.deepEqual(
    java(
      "@Entity @Inheritance class Gen<T extends Number> { @Id long id; object obj; record rec; T value; }",
      "record Pair<A>(A a) { }",
      "@Entity @DiscriminatorColumn class Disc { @Id long id; }",
      "@Entity @Inheritance(strategy = foo()) class Odd { @Id long id; }",
      "@Entity @Inheritance(strategy = InheritanceType.) class Odd2 { @Id long id; }",
      "@Entity class Many { @Id long id;",
      "    @OneToMany List<Many> noJoin; @OneToMany @JoinColumn List<Many> unnamed; @OneToMany @JoinColumn(name = \"raw_id\") List raw;",
      "    @OneToMany(targetEntity = Many.class) @JoinColumn(name = \"parent_id\") List kids;",
      "    @ManyToOne(targetEntity = (Many).class) Many m1; @ManyToOne(targetEntity = foo) Many m2; @ManyToOne(targetEntity = Many + class) Many m3; }",
      "@Embeddable class Emb { String a; String b; String c; String d; }",
      "@Entity class Ov { @Id long id;",
      '    @AttributeOverride(name = "a", column = @Column(length = 5))',
      '    @AttributeOverride(column = @Column(name = "x"))',
      '    @AttributeOverride(name = "b")',
      '    @AttributeOverride(name = "c", column = 5)',
      '    @AttributeOverride(name = "a", column = @Column(name = "q") + x)',
      '    @AttributeOverride(name = "d", column = @jakarta.persistence.Column(name = "dd"))',
      "    Emb e;",
      '    @AttributeOverrides(value = { @AttributeOverride(name = "a", column = @Column(name = "a2")) }, foo = 1)',
      '    @AttributeOverride(name = "bad path", column = @Column(name = "zz"))',
      "    @AttributeOverride(name = \"b\", column = @Column)",
      "    Emb f; }",
      "class Other { static final String B = \"ob\"; }",
      '@Entity @Table(name = A) class C2 { @Id long id; static final String A = Other.B + "_a"; }',
      '@Entity class C4 { @Id long id; @Column(name = "a".trim()) int t; @Column(name = "u\\uZZZZ") int u; @Column(name = "o\\101") int o; @Column(name = "p\\45") int p; }',
      // Last: the doubling constants spend the file's text budget, so no name after them would resolve.
      `@Entity @Table(name = D21) class C3 { @Id long id; static final String D0 = "x"; ${D} }`,
    ),
    sorted(
      "table Gen", "column Gen.id", "column Gen.obj", "column Gen.rec", "column Gen.value",
      "table Disc", "column Disc.id", "column Disc.DTYPE", "table Odd", "column Odd.id", "table Odd2", "column Odd2.id",
      "table Many", "column Many.id", "column Many.parent_id", "fk Many.parent_id -> Many",
      "column Many.m1_id", "fk Many.m1_id -> Many", "column Many.m2_id", "fk Many.m2_id -> Many", "column Many.m3_id", "fk Many.m3_id -> Many",
      "table Ov", "column Ov.id", "column Ov.a", "column Ov.b", "column Ov.c", "column Ov.dd", "column Ov.a2", "column Ov.d",
      "table ob_a", "column ob_a.id", "table C4", "column C4.id", "column C4.uuZZZZ", "column C4.oA",
    ),
  );
});

// @req CODE-23
test("Kotlin edge shapes: header annotations, private constructors, delegation, where clauses, extension and accessor properties, arrays and templates", () => {
  assert.deepEqual(
    kotlin(
      "@Entity class KGen<T : Any> @Inject private constructor(@Id val id: Long, val v: Int) : Base<T>(), Iface by impl, Other by other where T : Comparable<T>, T : Any {",
      "    val `select`: Int = 0",
      "    val <R> List<R>.ext: Int get() = 1",
      "    val String.ext2: Int get() = 2",
      "    var x: Int = 1; var y: Int = 2",
      "    var z: Int = 3",
      "        private set",
      "    var w: Int = 4",
      "        get",
      '    const val TYPED: String = "t"',
      '    @Column(name = "price$") var price: Int = 0',
      '    @Column(name = "${1a}") var notName: Int = 0',
      "}",
      "enum class KEnum(val code: Int) { A(1) }",
      "@Entity class KOv(@Id val id: Long,",
      '    @AttributeOverrides(value = [AttributeOverride(name = "a", column = Column(name = "ka"))]) val e: Emb,',
      '    @AttributeOverrides(arrayOf(AttributeOverride(name = "b", column = Column(name = "kb")))) val f: Emb)',
      "@Embeddable class Emb(val a: String, val b: String)",
      "@Entity class `has space`(@Id val id: Long)",
    ),
    sorted(
      "table KGen", "column KGen.id", "column KGen.v", "column KGen.select", "column KGen.x", "column KGen.y", "column KGen.z", "column KGen.w", "column KGen.price$",
      "table KOv", "column KOv.id", "column KOv.ka", "column KOv.b", "column KOv.a", "column KOv.kb",
    ),
  );
  // A constant whose template never closes (at the end of the file) names nothing.
  assert.deepEqual(kotlin("@Entity class U(@Id val id: Long)", "@Entity @Table(name = X) class W(@Id val id: Long)", 'const val X = "${abc"'), ["column U.id", "table U"]);
});

// @req CODE-23
test("type names: nested classes by outer or qualified name, a name too long or shared by too many classes, and one that names nothing", () => {
  const dups: Src[] = Array.from({ length: 17 }, (_, i) => [`p${i}/Dup.java`, `package p${i};\n${J}\n@Entity class Dup { @Id long id; }`]);
  const long = Array.from({ length: 33 }, (_, i) => `a${i}`).join(".");
  assert.deepEqual(
    keys(
      ...dups,
      ["q/Q.java", `package q;\n${J}\nimport p0.*;\n@Entity class Q { @Id long id; @ManyToOne Dup d; @ManyToOne ${long}.X x; }`],
      ["n/Outer.java", `package n;\n${J}\n@Entity class Outer { @Id long id; @Entity public static class Inner { @Id long iid; } }`],
      ["m/User2.java", `package m;\n${J}\nimport n.Outer;\n@Entity class User2 { @Id long id; @ManyToOne Outer.Inner a; @ManyToOne Outer.Missing b; @ManyToOne Nope.Thing c; @ManyToOne n.Outer.Inner d; }`],
    ),
    sorted(
      "table Dup", "column Dup.id", "table Q", "column Q.id", "column Q.d_id", "column Q.x_id",
      "table Outer", "column Outer.id", "table Inner", "column Inner.iid",
      "table User2", "column User2.id", "column User2.a_iid", "fk User2.a_iid -> Inner", "column User2.b_id", "column User2.c_id", "column User2.d_iid", "fk User2.d_iid -> Inner",
    ),
  );
});

// ---- linear work ----------------------------------------------------------------------------------

// @req CODE-23
test("linear work: doubling the input at most doubles the detector's steps, pathological inputs included", () => {
  const one = (path: string, make: (k: number) => string) => (k: number) => [[path, make(k)] as Src];
  const units: [string, (k: number) => Src[]][] = [
    ["foreign keys", one("a/M.java", (k) => J + "\n" + Array.from({ length: 20 * k }, (_, i) => `@Entity class M${i} { @Id long id; @ManyToOne M${i ? i - 1 : 0} prev; }\n`).join(""))],
    ["annotated fields", one("a/M.java", (k) => J + "\n@Entity class M {\n" + '    @Column(name = "c", nullable = true, length = 9, unique = false) @Id private String x;\n'.repeat(40 * k) + "}\n")],
    // Each mapped superclass adds a field to the one before it, and each entity inherits the chain.
    ["mapped chains", one("a/M.java", (k) => J + "\n" + Array.from({ length: 30 * k }, (_, i) => `@MappedSuperclass class A${i}${i ? ` extends A${i - 1}` : ""} { long f${i}; }\n@Entity class C${i} extends A${i} { @Id long id; }\n`).join(""))],
    ["table per class", one("a/M.java", (k) => J + "\n@Entity @Inheritance(strategy = InheritanceType.TABLE_PER_CLASS) class T0 { @Id long id; }\n" + Array.from({ length: 30 * k }, (_, i) => `@Entity class T${i + 1} extends T${i} { long f${i}; }\n`).join(""))],
    ["single table", one("a/M.java", (k) => J + "\n@Entity class R { @Id long id; }\n" + Array.from({ length: 30 * k }, (_, i) => `@Entity class S${i} extends R { long f${i}; }\n`).join(""))],
    ["nested embeddables", one("a/M.java", (k) => J + "\n" + Array.from({ length: 30 * k }, (_, i) => `@Embeddable class G${i} { long x${i}; G${i + 1} next; }\n@Entity class H${i} { @Id long id; G${i} g; }\n`).join(""))],
    ["overrides", one("a/M.java", (k) => J + `\n@Embeddable class G { ${Array.from({ length: 20 * k }, (_, i) => `long f${i};`).join(" ")} }\n@Entity class H { @Id long id;\n` + Array.from({ length: 20 * k }, (_, i) => `@AttributeOverride(name = "f${i}", column = @Column(name = "c${i}"))\n`).join("") + "G g; }\n")],
    ["deep generics", one("a/M.java", (k) => J + "\n@Entity class M { @Id long id; Map" + "<A, ".repeat(200 * k) + "B" + ">".repeat(200 * k) + " m; }\n")],
    ["deep brackets", one("a/M.java", (k) => J + "\n@Entity class M { @Id long id; @Column(name = " + "(".repeat(200 * k) + '"x"' + ")".repeat(200 * k) + ") long c; }\n")],
    ["nested classes", one("a/M.java", (k) => J + "\n" + "@Entity class A { @Id long id;\n".repeat(100 * k) + "}".repeat(100 * k) + "\n")],
    ["kotlin parameters", one("a/M.kt", (k) => K + "\n@Entity class M(\n" + '    @Column(name = "c") @Id val x: Map<String, List<Int>>? = null,\n'.repeat(40 * k) + ")\n")],
    ["kotlin properties", one("a/M.kt", (k) => K + "\n@Entity class M {\n" + "    @Id var x: Long = 0\n    val y: Int get() = 1\n    val z by lazy { 2 }\n".repeat(40 * k) + "}\n")],
    // Each constant is the one before it twice: the text they build is capped.
    ["doubling constants", one("a/M.kt", (k) => K + '\nconst val C0 = "x"\n' + Array.from({ length: 10 * k }, (_, i) => `const val C${i + 1} = "\${C${i}}\${C${i}}"\n`).join("") + `@Entity @Table(name = C${10 * k}) class M(@Id val id: Long)\n`)],
    ["long constant chains", one("a/M.java", (k) => J + '\nclass K { static final String C0 = "x";\n' + Array.from({ length: 40 * k }, (_, i) => `static final String C${i + 1} = C${i} + "y";\n`).join("") + "}\n" + Array.from({ length: 10 * k }, () => `@Entity @Table(name = K.C${40 * k}) class M { @Id long id; }\n`).join(""))],
    // Across files: each entity a joined subclass of the one in the file before.
    ["files", (k) => Array.from({ length: 20 * k }, (_, i) => [`p/E${i}.java`, `package p;\n${J}\n@Entity ${i ? "" : "@Inheritance(strategy = InheritanceType.JOINED) "}class E${i}${i ? ` extends E${i - 1}` : ""} { @Id long id${i}; @ManyToOne E0 first; }\n`] as Src)],
    // Many annotations on a field of many declarators: each declarator reads what they say once.
    ["annotated declarators", one("a/M.java", (k) => J + "\n@Entity class M {\n" + '@Column(name = "c") '.repeat(10 * k) + "@Id int " + Array.from({ length: 10 * k }, (_, i) => `d${i}`).join(", ") + ";\n}\n")],
    // One long import, its name used by every field.
    ["a long import", one("a/M.java", (k) => `import ${"a.".repeat(100 * k)}T;\n${J}\n@Entity class M { @Id long id;\n` + Array.from({ length: 20 * k }, (_, i) => `@ManyToOne T t${i};\n`).join("") + "}\n")],
    ["imports", one("a/M.java", (k) => Array.from({ length: 30 * k }, (_, i) => `import x${i}.*;\nimport y${i}.T${i};\n`).join("") + J + "\n@Entity class M { @Id long id;\n" + Array.from({ length: 30 * k }, (_, i) => `@ManyToOne T${i} t${i};\n@ManyToOne U${i} u${i};\n`).join("") + "}\n")],
  ];
  for (const [name, make] of units) {
    const w = (files: Src[]) => {
      const work = { n: 0 };
      resolveJvmModels(files.map(([p, t]) => readJvmModels(p, t, work)), work);
      return work.n;
    };
    const size = (files: Src[]) => files.reduce((a, [p, t]) => a + p.length + t.length, 0);
    const w1 = w(make(20));
    const w2 = w(make(40));
    assert.ok(w2 <= 2.2 * w1, `${name}: ${w1} -> ${w2}`);
    assert.ok(w2 <= 12 * size(make(40)), `${name}: ${w2} steps for ${size(make(40))} characters`);
  }
});

// @req CODE-23
test("what inherited and embedded columns add is capped at a multiple of the input, within one entity too, the first entities whole", () => {
  const n = 400;
  const fields = Array.from({ length: n }, (_, i) => `long f${i};`).join(" ");
  // Each embeddable embeds the next twice: one entity's walk would double with every level.
  const doubling = Array.from({ length: 16 }, (_, i) => `@Embeddable class G${i} { long f${i};${i < 15 ? ` G${i + 1} a; G${i + 1} b;` : ""} }`);
  const firstWhole = Array.from({ length: n }, (_, i) => `column E0.f${i}`);
  const shapes: [string, Src[], string[]][] = [
    ["a mapped superclass", [["a/M.java", [J, `@MappedSuperclass class Base { ${fields} }`, ...Array.from({ length: n }, (_, i) => `@Entity class E${i} extends Base { @Id long id; }`)].join("\n")]], firstWhole],
    ["an embeddable", [["a/M.java", [J, `@Embeddable class Part { ${fields} }`, ...Array.from({ length: n }, (_, i) => `@Entity class E${i} { @Id long id; Part p; }`)].join("\n")]], firstWhole],
    ["a doubling embeddable", [["a/M.java", [J, "@Entity class E0 { @Id long id; G15 last; G0 g; }", ...doubling].join("\n")]], ["table E0", "column E0.id", "column E0.f15"]],
  ];
  for (const [name, files, first] of shapes) {
    const size = files.reduce((a, [p, t]) => a + p.length + t.length, 0);
    const work = { n: 0 };
    const out = resolveJvmModels(files.map(([p, t]) => readJvmModels(p, t, work)), work);
    const chars = out.reduce((a, e) => a + e.key.length, 0);
    assert.ok(chars <= 4 * size + 4096, `${name}: ${chars} characters of keys for ${size} of input`);
    assert.ok(work.n <= 12 * size, `${name}: ${work.n} steps for ${size} characters`);
    assert.ok(out.length < n * n, name);
    // The first entity's columns, or its first ones, are all there.
    const found = new Set(out.map((e) => e.key));
    for (const key of first) assert.ok(found.has(key), `${name}: ${key}`);
  }
});

// @req CODE-23
test("a package or import name over 512 characters names nothing", () => {
  const long = "p.".repeat(300) + "q";
  const read = readJvmModels("a/A.java", `package ${long};\nimport ${long}.T;\nimport ${long}.*;\nimport p.q.U;\n${J}\n@Entity class A { @Id long id; }`);
  assert.equal(read.pkg, "");
  assert.equal(read.imports.get("T"), "");
  assert.equal(read.imports.get("U"), "p.q.U");
  assert.deepEqual([...read.stars], ["jakarta.persistence"]);
});

// @req CODE-23
test("on real models the detector's work stays within 1.3 times the code scan's for the same file", () => {
  for (const [path, text] of filesUnder("fixtures").filter(([p]) => /\.(java|kt)$/.test(p))) {
    const mine = { n: 0 };
    const scan = { n: 0 };
    resolveJvmModels([readJvmModels(path, text, mine)], mine);
    scanSource(path, text, { work: scan });
    assert.ok(mine.n <= 1.3 * scan.n, `${path}: ${mine.n} steps against the scan's ${scan.n}`);
  }
});

// ---- the held-out gate ----------------------------------------------------------------------------

// @req CODE-23
test("the sealed models-jvm corpus passes the detector gate", () => {
  const expect = JSON.parse(readFileSync(join(CORPUS, "expect.json"), "utf8")) as CorpusExpect;
  const fixtures = [...new Set([...expect.positives, ...expect.negatives].map((l) => l.fixture))].sort();
  const found: Record<string, string[]> = {};
  for (const fixture of fixtures) found[fixture] = resolveJvmModels(filesUnder(fixture).map(([p, t]) => readJvmModels(p, t))).map((e) => e.key);
  const score = scoreCorpus(expect, found);
  const gate = accuracyGate(score, expect.gate);
  const report = `TP ${score.tp} of ${score.positives}, FP ${score.fp}; recall lower ${gate.recall.lower?.toFixed(3)}, precision lower ${gate.precision.lower?.toFixed(3)}; missed ${JSON.stringify(score.missed)}; extra ${JSON.stringify(score.extra)}`;
  console.log(`models-jvm gate: ${report}`);
  assert.ok(gate.pass, `${gate.reasons.join("; ")}: ${report}`);
});
