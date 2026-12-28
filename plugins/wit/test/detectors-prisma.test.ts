// The Prisma block reader (CODE-14, plan §5 Detectors): `schema.prisma` read as tables (models, named
// by `@@map` and `@@schema`), columns (scalar, enum, composite and Unsupported fields, named by `@map`),
// foreign keys (a relation field's `fields`/`references`, both sides by their column names) and indexes
// (`@@index`, `@@fulltext`, `@@unique` and a field's `@unique`). Enums, composite types, views,
// generator and datasource blocks, comments and relation fields are none of these. The reader is pure,
// linear and never throws, and keeps only names and types: never a default, a URL or an env value.
// Its accuracy is the sealed `prisma` corpus's, judged by the one gate (`build/accuracy.ts`).
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import test from "node:test";
import { accuracyGate, type CorpusExpect, scoreCorpus } from "../build/accuracy.ts";
import { prismaKeys, readPrisma } from "../src/analyze/detectors/prisma.ts";

const keys = (text: string) => prismaKeys(readPrisma(text));

const BLOG = `// A small blog
datasource db {
  provider = "postgresql"
  url      = env("DATABASE_URL")
}

generator client {
  provider = "prisma-client-js"
}

/// Someone who writes
model User {
  id     Int     @id @default(autoincrement())
  email  String  @unique
  name   String? @map("display_name")
  role   Role    @default(USER)
  posts  Post[]

  @@map("users")
}

model Post {
  id       Int      @id @default(autoincrement())
  title    String   @db.VarChar(255)
  tags     String[]
  authorId Int      @map("author_id")
  author   User     @relation(fields: [authorId], references: [id], onDelete: Cascade)

  @@index([authorId, title(sort: Desc)])
  @@unique([title, authorId], name: "title_author")
}

enum Role {
  USER
  ADMIN
}
`;

// @req CODE-14
test("a golden schema reads as its tables, columns, foreign keys and indexes, each with its line, names from @@map and @map", () => {
  assert.deepEqual(readPrisma(BLOG), {
    tables: [
      { model: "User", name: "users", schema: null, line: 12 },
      { model: "Post", name: "Post", schema: null, line: 22 },
    ],
    columns: [
      { table: "users", field: "id", name: "id", type: "Int", optional: false, list: false, line: 13 },
      { table: "users", field: "email", name: "email", type: "String", optional: false, list: false, line: 14 },
      { table: "users", field: "name", name: "display_name", type: "String", optional: true, list: false, line: 15 },
      { table: "users", field: "role", name: "role", type: "Role", optional: false, list: false, line: 16 },
      { table: "Post", field: "id", name: "id", type: "Int", optional: false, list: false, line: 23 },
      { table: "Post", field: "title", name: "title", type: "String", optional: false, list: false, line: 24 },
      { table: "Post", field: "tags", name: "tags", type: "String", optional: false, list: true, line: 25 },
      { table: "Post", field: "authorId", name: "author_id", type: "Int", optional: false, list: false, line: 26 },
    ],
    fks: [{ table: "Post", columns: ["author_id"], refTable: "users", refColumns: ["id"], line: 27 }],
    indexes: [
      { table: "users", columns: ["email"], unique: true, line: 14 },
      { table: "Post", columns: ["author_id", "title"], unique: false, line: 29 },
      { table: "Post", columns: ["title", "author_id"], unique: true, line: 30 },
    ],
  });
  assert.deepEqual(keys(BLOG), [
    "table:users",
    "column:users.id",
    "column:users.email",
    "column:users.display_name",
    "column:users.role",
    "unique:users(email)",
    "table:Post",
    "column:Post.id",
    "column:Post.title",
    "column:Post.tags",
    "column:Post.author_id",
    "fk:Post(author_id)->users(id)",
    "index:Post(author_id,title)",
    "unique:Post(title,author_id)",
  ]);
});

// @req CODE-14
test("names: @@map and @map positional or named, @@schema qualifies the table, and a foreign key names the referenced model's mapped columns even when it is declared later", () => {
  const text = `model Membership {
  orgId  String @map(name: "org_id")
  userId String @map("user_id")
  org    Org    @relation(fields: [orgId, userId], references: [orgCode, ownerId])

  @@schema("billing")
  @@map(name: "memberships")
  @@index(fields: [userId], map: "m_user_idx")
}

model Org {
  orgCode String @id @map("org_code")
  ownerId String @unique(map: "orgs_owner_key") @map("owner_id")
  members Membership[]
  @@map("orgs")
  @@schema("auth")
  @@unique([orgCode, ownerId])
}
`;
  assert.deepEqual(keys(text), [
    "table:billing.memberships",
    "column:billing.memberships.org_id",
    "column:billing.memberships.user_id",
    "fk:billing.memberships(org_id,user_id)->auth.orgs(org_code,owner_id)",
    "index:billing.memberships(user_id)",
    "table:auth.orgs",
    "column:auth.orgs.org_code",
    "column:auth.orgs.owner_id",
    "unique:auth.orgs(owner_id)",
    "unique:auth.orgs(org_code,owner_id)",
  ]);
});

// @req CODE-14
test("lookalikes are none of these: enums, composite types, views, generator and datasource blocks, commented-out blocks, relation fields, @@id and a type no block declares", () => {
  const text = `generator client {
  provider = "prisma-client-js"
}
datasource db {
  provider = "mongodb"
  url      = env("DATABASE_URL")
}
enum Status {
  ACTIVE @map("active")
  @@map("status")
}
type Address {
  street String
  city   String @default("x")
}
view ActiveUser {
  id    Int    @unique
  email String
  @@map("active_users")
}
// model Old {
//   id Int @id
// }
/// model Doc { id Int }
model Tag {
  id    Int    @id
  posts Post[]
  owner Owner? // declared in another file: not read as a column
}
model Post {
  id     Int  @id
  tagId  Int
  tag    Tag  @relation("tagged", fields: [tagId], references: [id])
  tags2  Tag[] @relation("other")
  home   Address
  status Status
  @@id([id, tagId])
}
`;
  assert.deepEqual(keys(text), [
    "table:Tag",
    "column:Tag.id",
    "table:Post",
    "column:Post.id",
    "column:Post.tagId",
    "column:Post.home",
    "column:Post.status",
    "fk:Post(tagId)->Tag(id)",
  ]);
});

// @req CODE-14
test("syntax around the blocks: strings holding braces, // and escaped quotes, trailing comments, multi-line attribute lists, Unsupported types, @@fulltext, CRLF, a BOM and tabs", () => {
  const text = `\uFEFFmodel Setting {\r
\tid      Int    @id\r
\tvalue   String @default("{ \\"a\\": \\"} model Fake {\\" }") // model Ghost { id Int }\r
\turl     String @default("https://example.com//x")\r
\tshape   Unsupported("geometry(Point, 4326)")?\r
\tbody    String\r
\r
\t@@index([\r
\t\turl,\r
\t\tvalue(ops: raw("text_pattern_ops"))\r
\t], type: Gin)\r
\t@@fulltext([body])\r
}\r
`;
  assert.deepEqual(readPrisma(text).columns.map((c) => [c.name, c.type, c.optional]), [
    ["id", "Int", false],
    ["value", "String", false],
    ["url", "String", false],
    ["shape", "Unsupported", true],
    ["body", "String", false],
  ]);
  assert.deepEqual(keys(text).filter((k) => !k.startsWith("column:")), ["table:Setting", "index:Setting(url,value)", "index:Setting(body)"]);
});

// @req CODE-14
test("Unicode names and comments read as written, and a model named like an object's own property is only a model", () => {
  const text = `/// Rezepte 🍲
model Rezept {
  id    Int    @id
  größe String @map("größe_cm") // ✓ ünïcödé
  chef  String @map("prénom_du_chef")
  @@map("recettes")
}
model constructor {
  id Int @id
}
model __proto__ {
  id    Int         @id
  ref   Int
  owner constructor @relation(fields: [ref], references: [id])
}
`;
  assert.deepEqual(keys(text), [
    "table:recettes",
    "column:recettes.id",
    "column:recettes.größe_cm",
    "column:recettes.prénom_du_chef",
    "table:constructor",
    "column:constructor.id",
    "table:__proto__",
    "column:__proto__.id",
    "column:__proto__.ref",
    "fk:__proto__(ref)->constructor(id)",
  ]);
});

// @req CODE-14
test("poisoned input never throws and reads what it can: not text, binary, unterminated strings and blocks, stray brackets and a huge line", () => {
  const empty = { tables: [], columns: [], fks: [], indexes: [] };
  for (const bad of [null, undefined, 42, {}, ["model A {"]]) assert.deepEqual(readPrisma(bad as unknown as string), empty);
  assert.deepEqual(readPrisma(""), empty);
  const garbage = Array.from({ length: 4096 }, (_, i) => String.fromCharCode((i * 7919) % 65536)).join("");
  for (const text of [
    garbage,
    "model",
    "model {",
    "model A",
    "model A {\n  id Int @id",
    'model A {\n  id Int @default("unterminated\n}\n',
    "model A {\n  @@index([a, (b, ]])\n  @@map(\n}\n",
    "model A {\n  id Int @id @relation(fields: [\n}\n",
    "model A {\n  x Unsupported(\n  y\n}\n",
    "model A {\n  { { {\n  id Int\n}\n} } }\n",
    "}}}}\nmodel A {\n  id Int @id\n}\n",
    "model A { id Int @id }",
    `model A {\n  id Int ${"@x(".repeat(5000)}\n}\n`,
    "model A {\n  " + "a".repeat(200_000) + " Int\n}\n",
  ])
    assert.doesNotThrow(() => prismaKeys(readPrisma(text)), JSON.stringify(text.slice(0, 40)));
  assert.deepEqual(keys("}}}}\nmodel A {\n  id Int @id\n}\n"), ["table:A", "column:A.id"], "stray closers before a block");
  assert.deepEqual(keys("model A {\n  id Int @id"), [], "a block that never closes reads as nothing");
  assert.deepEqual(keys("model A { id Int @id }"), ["table:A", "column:A.id"], "a one-line block");
  assert.deepEqual(keys('model A {\n  id Int @default("unterminated\n  b String\n}\n'), ["table:A", "column:A.id", "column:A.b"], "a string ends at its line");
  assert.deepEqual(keys("model A {\n  id Int\n  @@index([a, (b, ]])\n  @@map(\n}\n"), ["table:A", "column:A.id"], "broken attributes are skipped");
});

// @req CODE-14
test("odd but harmless syntax: a name that isn't a string keeps the one before it, an attribute without arguments, a stray word, arguments over several lines, and a relation to a model declared twice means the first", () => {
  const text = `model A {
  id   Int    @id junk
  name String @map("nm") @map(42) @unique()
  @@map("as")
  @@map(env("X"))
  @@schema("s")
  @@schema(1)
  @@ignore
  @@index(
    fields: [name],
    map: "a_name"
  )
}
model A {
  other Int
}
model B {
  aId Int
  a   A   @relation(fields: [aId], references: [id])
}
`;
  assert.deepEqual(keys(text), [
    "table:s.as",
    "column:s.as.id",
    "column:s.as.nm",
    "unique:s.as(nm)",
    "index:s.as(nm)",
    "table:A",
    "column:A.other",
    "table:B",
    "column:B.aId",
    "fk:B(aId)->s.as(id)",
  ]);
});

// @req CODE-14
test("a block attribute that never closes is skipped at the next field or block attribute, which still read", () => {
  const text = `model A {
  id   Int
  @@index([id]
  name String @unique
  @@index([name
  @@unique([id, name])
  @@map("as")
}
`;
  assert.deepEqual(keys(text), ["table:as", "column:as.id", "column:as.name", "unique:as(name)", "unique:as(id,name)"]);
});

// @req CODE-14
test("a field attribute's arguments may run over several lines: a multi-line @relation is still a foreign key, and an unclosed one is skipped at the next field", () => {
  const text = `model User {
  id Int @id
}
model Post {
  id       Int  @id
  authorId Int
  author   User @relation(
    fields: [authorId],
    references: [id],
    onDelete: Cascade
  )
  title    String @map(
    "post_title"
  )
  editorId Int
  editor   User @relation(fields: [editorId],
  body     String
}
`;
  assert.deepEqual(keys(text), [
    "table:User",
    "column:User.id",
    "table:Post",
    "column:Post.id",
    "column:Post.authorId",
    "column:Post.post_title",
    "column:Post.editorId",
    "column:Post.body",
    "fk:Post(authorId)->User(id)",
  ]);
});

// @req CODE-14
test("a block that never closes reads as nothing and ends at the next block's header, which still reads as itself", () => {
  const text = `model A {
  id Int
model B {
  x Int
}
enum E {
  ONE
model C {
  y Int
}
`;
  assert.deepEqual(keys(text), ["table:B", "column:B.x", "table:C", "column:C.y"]);
});

// @req CODE-14
test("planted secrets are never kept: a datasource URL with a password, env names, defaults and generator output", () => {
  const secrets = ["s3cr3t-P4ss", "db.internal.example", "SUPER_SECRET_ENV", "sk_live_51Hx", "whsec_abc123", "../generated/client-out", "postgresql://"];
  const text = `datasource db {
  provider  = "postgresql"
  url       = "postgresql://admin:s3cr3t-P4ss@db.internal.example:5432/app"
  directUrl = env("SUPER_SECRET_ENV")
}
generator client {
  provider = "prisma-client-js"
  output   = "../generated/client-out"
}
model Key {
  id     Int    @id
  stripe String @default("sk_live_51Hx")
  hook   String @default("whsec_abc123") @map("hook_secret")
  @@map("keys")
}
`;
  const out = JSON.stringify([readPrisma(text), prismaKeys(readPrisma(text))]);
  for (const s of secrets) assert.ok(!out.includes(s), `${s} is not kept`);
  assert.deepEqual(keys(text), ["table:keys", "column:keys.id", "column:keys.stripe", "column:keys.hook_secret"]);
});

/** Steps the reader takes for `text`, from the counter passed in. */
const workOf = (text: string) => {
  const work = { n: 0 };
  readPrisma(text, { work });
  return work.n;
};

// @req CODE-14
test("linear work: doubling the input at most doubles the steps, pathological inputs included", () => {
  const units: [string, (k: number) => string][] = [
    ["blog", (k) => BLOG.repeat(k)],
    ["corpus", (k) => readFileSync(join(import.meta.dirname, "corpus", "prisma", "fixtures", "shop", "schema.prisma"), "utf8").repeat(k)],
    ["unclosed blocks", (k) => "model A {\n".repeat(50 * k)],
    ["unclosed parens", (k) => "model A {\n  id Int " + "@x(".repeat(50 * k) + "\n}\n"],
    ["unclosed lists", (k) => "model A {\n  @@index(" + "[".repeat(50 * k) + "\n}\n"],
    ["unterminated strings", (k) => "model A {\n" + '  a String @default("\n'.repeat(20 * k) + "}\n"],
    ["many fields", (k) => "model A {\n" + "  f Int @map(\"g\")\n".repeat(50 * k) + "}\n"],
    ["many relations", (k) => "model B {\n  id Int @id\n}\nmodel A {\n" + "  b B @relation(fields: [x, y, z], references: [id, id, id])\n".repeat(20 * k) + "}\n"],
    ["many models", (k) => Array.from({ length: 20 * k }, (_, i) => `model M${i} {\n  id Int @id\n  n M${i + 1}?\n}\n`).join("")],
    ["comments", (k) => "// model X {\n".repeat(50 * k)],
    ["braces", (k) => "{".repeat(100 * k) + "}".repeat(100 * k)],
  ];
  for (const [what, make] of units) {
    const w1 = workOf(make(20));
    const w2 = workOf(make(40));
    assert.ok(w1 > 0, `${what}: the counter passed in is counted`);
    assert.ok(w2 <= 2.2 * w1, `${what}: ${w1} -> ${w2}`);
    assert.ok(w2 <= 20 * make(40).length, `${what}: ${w2} steps for ${make(40).length} chars`);
  }
});

// @req CODE-14
test("the sealed prisma corpus passes the detector gate: recall and precision Wilson 95% lower bounds of at least 0.90 on at least 150 predictions", (t) => {
  const dir = join(import.meta.dirname, "corpus", "prisma");
  const expect = JSON.parse(readFileSync(join(dir, "expect.json"), "utf8")) as CorpusExpect;
  const fixtures = [...new Set([...expect.positives, ...expect.negatives].map((l) => l.fixture))];
  const found = Object.fromEntries(fixtures.map((f) => [f, keys(readFileSync(join(dir, f), "utf8"))]));
  const score = scoreCorpus(expect, found);
  const gate = accuracyGate(score, expect.gate);
  t.diagnostic(`prisma: TP ${score.tp} FP ${score.fp} of ${score.positives} positives; recall lower ${gate.recall.lower?.toFixed(3)}, precision lower ${gate.precision.lower?.toFixed(3)} at n ${gate.precision.n}`);
  for (const m of score.missed) t.diagnostic(`missed ${m.fixture}: ${m.key}`);
  for (const m of score.extra) t.diagnostic(`extra ${m.fixture}: ${m.key}`);
  assert.equal(expect.gate, "detector");
  assert.deepEqual(gate.reasons, []);
  assert.equal(gate.pass, true);
});
