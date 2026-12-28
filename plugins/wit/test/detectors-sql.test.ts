// The sql detector family (CODE-13, plan §5 Detectors): a pure, linear, never-throwing SQL lexer and the
// DDL operations read from its tokens (tables, columns with their type, indexes, foreign keys, renames and
// drops) in postgres, mysql, sqlite and sqlserver. It is measured on its sealed held-out corpus
// (`test/corpus/sql/`) by the one accuracy gate, and stores only names and types.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { accuracyGate, type CorpusExpect, scoreCorpus } from "../build/accuracy.ts";
import { readSql, type SqlOp, sqlKey } from "../src/analyze/detectors/sql.ts";
import { lexSql, type SqlToken } from "../src/analyze/detectors/sql-lexer.ts";

const CORPUS = join(import.meta.dirname, "corpus", "sql");
const corpus = JSON.parse(readFileSync(join(CORPUS, "expect.json"), "utf8")) as CorpusExpect;
const fixtures = [...new Set([...corpus.positives, ...corpus.negatives].map((l) => l.fixture))].sort();
const fixtureText = (f: string) => readFileSync(join(CORPUS, f), "utf8");
const keys = (sql: string) => readSql(sql).map(sqlKey);

// @req CODE-13
test("the sealed sql corpus passes the detector gate: recall's and precision's Wilson 95% lower bounds are both at least 0.90", (t) => {
  const found = Object.fromEntries(fixtures.map((f) => [f, keys(fixtureText(f))]));
  const score = scoreCorpus(corpus, found);
  const gate = accuracyGate(score);
  const fmt = (x: number | null) => (x === null ? "-" : x.toFixed(3));
  t.diagnostic(`recall ${fmt(gate.recall.value)} (lower ${fmt(gate.recall.lower)}), precision ${fmt(gate.precision.value)} (lower ${fmt(gate.precision.lower)}, n ${gate.precision.n})`);
  for (const [fw, c] of Object.entries(score.byFramework)) t.diagnostic(`${fw}: ${c.tp} of ${c.positives} found, ${c.fp} extra`);
  const list = (ms: { fixture: string; key: string }[]) => ms.map((m) => `  ${m.fixture}: ${m.key}`).join("\n");
  assert.ok(gate.pass, `${gate.reasons.join("; ")}\nmissed:\n${list(score.missed)}\nextra:\n${list(score.extra)}`);
});

// @req CODE-13
test("postgres DDL: tables, columns with their type, table-level foreign keys, expression indexes, multi-action ALTER, renames and drops", () => {
  const sql = `
CREATE TABLE IF NOT EXISTS public.users (
  id bigserial PRIMARY KEY,
  email varchar(255) NOT NULL,
  created_at timestamp with time zone DEFAULT now(),
  tags text[],
  price numeric( 10 , 2 ),
  CONSTRAINT users_org_fk FOREIGN KEY (org_id, region) REFERENCES orgs (id, region)
);
CREATE UNIQUE INDEX CONCURRENTLY ux ON public.users USING btree (lower(email), created_at DESC NULLS LAST) WHERE email IS NOT NULL;
ALTER TABLE ONLY public.users ADD COLUMN age int, DROP COLUMN IF EXISTS tags;
ALTER TABLE public.users RENAME email TO mail;
ALTER TABLE public.users RENAME TO people;
DROP TABLE IF EXISTS a, b.c CASCADE;
DROP INDEX CONCURRENTLY IF EXISTS ux;`;
  assert.deepEqual(readSql(sql), [
    { op: "table", table: "public.users" },
    { op: "column", table: "public.users", column: "id", type: "bigserial" },
    { op: "column", table: "public.users", column: "email", type: "varchar(255)" },
    { op: "column", table: "public.users", column: "created_at", type: "timestamp with time zone" },
    { op: "column", table: "public.users", column: "tags", type: "text[]" },
    { op: "column", table: "public.users", column: "price", type: "numeric(10,2)" },
    { op: "fk", table: "public.users", columns: ["org_id", "region"], references: "orgs", refColumns: ["id", "region"] },
    { op: "index", table: "public.users", columns: ["lower(email)", "created_at"], name: "ux", unique: true },
    { op: "column", table: "public.users", column: "age", type: "int" },
    { op: "drop column", table: "public.users", column: "tags" },
    { op: "rename column", table: "public.users", column: "email", to: "mail" },
    { op: "rename table", table: "public.users", to: "people" },
    { op: "drop table", table: "a" },
    { op: "drop table", table: "b.c" },
    { op: "drop index", name: "ux" },
  ] satisfies SqlOp[]);
  assert.deepEqual(keys(sql), [
    "table public.users",
    "column public.users.id",
    "column public.users.email",
    "column public.users.created_at",
    "column public.users.tags",
    "column public.users.price",
    "fk public.users.org_id,region -> orgs",
    "index public.users(lower(email),created_at)",
    "column public.users.age",
    "drop column public.users.tags",
    "rename column public.users.email -> mail",
    "rename table public.users -> people",
    "drop table a",
    "drop table b.c",
    "drop index ux",
  ]);
});

// @req CODE-13
test("mysql DDL: backticks, inline KEY and UNIQUE KEY, prefix lengths, CHANGE as a rename, ADD (...), DROP KEY, RENAME TABLE and DROP INDEX ON", () => {
  const sql = `
CREATE TABLE \`shop\`.\`items\` (
  \`id\` int unsigned NOT NULL AUTO_INCREMENT,
  \`kind\` enum('a','b') DEFAULT 'a',
  \`name\` varchar(64) CHARACTER SET utf8mb4 NOT NULL,
  KEY \`k_name\` (\`name\`(10)),
  UNIQUE KEY (\`kind\`, \`name\`),
  CONSTRAINT \`fk\` FOREIGN KEY (\`id\`) REFERENCES \`shop\`.\`things\` (\`id\`)
) ENGINE=InnoDB;
ALTER TABLE items CHANGE \`name\` \`title\` varchar(80), CHANGE kind kind enum('a','b','c'), ADD COLUMN (x int, y int), DROP KEY k_name, DROP INDEX IF EXISTS j, DROP z;
RENAME TABLE a TO b, c TO d;
DROP INDEX i ON items;`;
  assert.deepEqual(readSql(sql), [
    { op: "table", table: "shop.items" },
    { op: "column", table: "shop.items", column: "id", type: "int unsigned" },
    { op: "column", table: "shop.items", column: "kind", type: "enum(?,?)" },
    { op: "column", table: "shop.items", column: "name", type: "varchar(64)" },
    { op: "index", table: "shop.items", columns: ["name"], name: "k_name", unique: false },
    { op: "index", table: "shop.items", columns: ["kind", "name"], name: null, unique: true },
    { op: "fk", table: "shop.items", columns: ["id"], references: "shop.things", refColumns: ["id"] },
    { op: "rename column", table: "items", column: "name", to: "title" },
    { op: "column", table: "items", column: "x", type: "int" },
    { op: "column", table: "items", column: "y", type: "int" },
    { op: "drop index", name: "k_name" },
    { op: "drop index", name: "j" },
    { op: "drop column", table: "items", column: "z" },
    { op: "rename table", table: "a", to: "b" },
    { op: "rename table", table: "c", to: "d" },
    { op: "drop index", name: "i" },
  ] satisfies SqlOp[]);
});

// @req CODE-13
test("sqlite DDL: untyped columns, a column named key, a foreign key with no columns, COLLATE in an index, quoted renames", () => {
  const sql = `
CREATE TABLE t (a, b INTEGER PRIMARY KEY AUTOINCREMENT, "c d" TEXT, key TEXT, FOREIGN KEY (a) REFERENCES u);
CREATE INDEX IF NOT EXISTS i ON t (a COLLATE NOCASE, b);
ALTER TABLE t RENAME COLUMN a TO aa;
ALTER TABLE "t" RENAME TO "T2";`;
  assert.deepEqual(readSql(sql), [
    { op: "table", table: "t" },
    { op: "column", table: "t", column: "a", type: null },
    { op: "column", table: "t", column: "b", type: "integer" },
    { op: "column", table: "t", column: "c d", type: "text" },
    { op: "column", table: "t", column: "key", type: "text" },
    { op: "fk", table: "t", columns: ["a"], references: "u", refColumns: [] },
    { op: "index", table: "t", columns: ["a", "b"], name: "i", unique: false },
    { op: "rename column", table: "t", column: "a", to: "aa" },
    { op: "rename table", table: "t", to: "t2" },
  ] satisfies SqlOp[]);
});

// @req CODE-13
test("sqlserver DDL: brackets, computed columns, inline INDEX, statements with no semicolon, GO, DROP COLUMN lists, sp_rename and DROP INDEX table.index", () => {
  const sql = `
CREATE TABLE [dbo].[T] ([Id] [int] IDENTITY(1,1) NOT NULL, [Amount] [decimal](18, 2) NULL, [Calc] AS ([Id] * 2), INDEX [IX_T_Amount] NONCLUSTERED ([Amount]))
GO
ALTER TABLE dbo.T ADD A int NULL, B nvarchar(max)
ALTER TABLE dbo.T DROP COLUMN A, B
go
EXEC sp_rename 'dbo.T.Amount', 'Total', 'COLUMN'
EXEC dbo.sp_rename @objname = N'[dbo].[T]', @newname = N'T2'
EXECUTE sp_rename 'dbo.T2.IX', 'IX2', 'INDEX'
DROP INDEX dbo.T2.IX2`;
  assert.deepEqual(readSql(sql), [
    { op: "table", table: "dbo.t" },
    { op: "column", table: "dbo.t", column: "id", type: "int" },
    { op: "column", table: "dbo.t", column: "amount", type: "decimal(18,2)" },
    { op: "column", table: "dbo.t", column: "calc", type: null },
    { op: "index", table: "dbo.t", columns: ["amount"], name: "ix_t_amount", unique: false },
    { op: "column", table: "dbo.t", column: "a", type: "int" },
    { op: "column", table: "dbo.t", column: "b", type: "nvarchar(max)" },
    { op: "drop column", table: "dbo.t", column: "a" },
    { op: "drop column", table: "dbo.t", column: "b" },
    { op: "rename column", table: "dbo.t", column: "amount", to: "total" },
    { op: "rename table", table: "dbo.t", to: "t2" },
    { op: "drop index", name: "dbo.t2.ix2" },
  ] satisfies SqlOp[]);
});

// @req CODE-13
test("tricky negatives: DDL in comments, strings and routine bodies, views, temp tables, table types and DML read as nothing", () => {
  const none: [string, string][] = [
    ["line comment", "-- CREATE TABLE a (id int)\n"],
    ["block comment", "/* CREATE TABLE a (id int) */"],
    ["nested block comment", "/* x /* y */ DROP TABLE a; */"],
    ["hash comment", "# CREATE TABLE a (id int)\n"],
    ["string", "SELECT 'CREATE TABLE a (id int)';"],
    ["doubled quote", "SELECT 'it''s', 'ALTER TABLE a ADD b int';"],
    ["backslash quote", "SELECT 'it\\'s CREATE TABLE a (b int)';"],
    ["escape string", "SELECT E'\\\\', 'DROP TABLE a';"],
    ["dollar body", "CREATE FUNCTION f() RETURNS void AS $$ CREATE TABLE a (id int); $$ LANGUAGE sql;"],
    ["tagged dollar body", "SELECT $fn$ DROP TABLE a; $fn$;"],
    ["view", "CREATE VIEW a AS SELECT 1; CREATE OR REPLACE VIEW b (x) AS SELECT 2;"],
    ["materialized view", "CREATE MATERIALIZED VIEW m AS SELECT 1 WITH NO DATA;"],
    ["temp table", "CREATE TEMP TABLE a (id int); CREATE TEMPORARY TABLE IF NOT EXISTS b (id int); CREATE GLOBAL TEMPORARY TABLE c (id int);"],
    ["sqlserver temp table", "CREATE TABLE #a (id int); CREATE TABLE ##b (id int); DROP TABLE #a;"],
    ["table variable", "DECLARE @t TABLE (id int);"],
    ["table type", "CREATE TYPE dbo.L AS TABLE (id int);"],
    ["virtual table", "CREATE VIRTUAL TABLE f USING fts5(a, b);"],
    ["dml", "INSERT INTO a (b) VALUES (1); UPDATE a SET b = 2; DELETE FROM a; SELECT * FROM a;"],
    ["mysql procedure", "DELIMITER $$\nCREATE PROCEDURE p() BEGIN CREATE TABLE a (id int); IF 1 THEN DROP TABLE b; END IF; END $$\nDELIMITER ;\n"],
    ["routine with no delimiter", "CREATE PROCEDURE p() BEGIN CREATE TABLE a (id int); CASE WHEN 1 THEN DROP TABLE c; END CASE; LOOP DROP TABLE d; END LOOP; END;"],
    ["sqlite trigger", "CREATE TRIGGER t AFTER INSERT ON a BEGIN SELECT CASE WHEN 1 THEN 2 END; CREATE TABLE z (id int); END;"],
    ["sqlserver procedure to GO", "CREATE OR ALTER PROC p AS\n  DELETE FROM a;\n  CREATE INDEX i ON a (b);\nGO\n"],
    ["routine with no body", "CREATE FUNCTION f() RETURNS int RETURN 1;"],
    ["sp_rename of an index or object", "EXEC sp_rename 'a.i', 'j', 'INDEX'; EXEC sp_rename 'a.c', 'd', 'OBJECT';"],
    ["constraints and column changes", "ALTER TABLE a ADD CONSTRAINT c CHECK (b > 0), ADD PRIMARY KEY (b), ADD UNIQUE (b), ALTER COLUMN b SET NOT NULL, MODIFY c int, DROP CONSTRAINT c, DROP PRIMARY KEY, DROP FOREIGN KEY f, RENAME CONSTRAINT c TO d, RENAME INDEX i TO j, OWNER TO x;"],
    ["other objects", "CREATE SCHEMA s; CREATE SEQUENCE q; CREATE EXTENSION e; DROP VIEW v; ALTER INDEX i RENAME TO j; TRUNCATE TABLE a;"],
  ];
  for (const [what, sql] of none) assert.deepEqual(readSql(sql), [], what);
});

// @req CODE-13
test("idempotent T-SQL guards, BEGIN ... END blocks and transactions around DDL still read it", () => {
  const sql = "IF OBJECT_ID(N'dbo.a') IS NULL\nBEGIN\n  CREATE TABLE dbo.a (id int)\nEND\nGO\nBEGIN TRANSACTION;\nALTER TABLE dbo.a ADD b int;\nCOMMIT;\n";
  assert.deepEqual(keys(sql), ["table dbo.a", "column dbo.a.id", "column dbo.a.b"]);
});

// @req CODE-13
test("dialect corners: named foreign keys, USING and CLUSTERED inline indexes, ON ONLY, WITH CHECK, IF [NOT] EXISTS inside and between actions, quoted sp_rename parts", () => {
  const sql = `
CREATE TABLE t (a int, b int, FOREIGN KEY fk_a (a) REFERENCES u (id), KEY k USING BTREE (b), INDEX ci CLUSTERED (a), PERIOD FOR SYSTEM_TIME (a, b), EXCLUDE USING gist (a WITH =), EXCLUDE (b WITH =), exclude int);
CREATE INDEX i ON ONLY t (a);
ALTER TABLE [dbo].[O] WITH CHECK ADD CONSTRAINT [FK_O] FOREIGN KEY([C]) REFERENCES [dbo].[Cu] ([Id])
ALTER TABLE [dbo].[O] WITH NOCHECK ADD [Z] int
ALTER TABLE t DROP CONSTRAINT IF EXISTS c, ADD INDEX IF NOT EXISTS ix (b)
IF NOT EXISTS (SELECT 1) ALTER TABLE t ADD c int
IF EXISTS (SELECT 1) ALTER TABLE t ADD d int
IF NOT @x = 1 ALTER TABLE t ADD e int
RENAME TABLE t TO v
EXEC sp_rename '"dbo"."V"', 'W'`;
  assert.deepEqual(readSql(sql), [
    { op: "table", table: "t" },
    { op: "column", table: "t", column: "a", type: "int" },
    { op: "column", table: "t", column: "b", type: "int" },
    { op: "fk", table: "t", columns: ["a"], references: "u", refColumns: ["id"] },
    { op: "index", table: "t", columns: ["b"], name: "k", unique: false },
    { op: "index", table: "t", columns: ["a"], name: "ci", unique: false },
    { op: "column", table: "t", column: "exclude", type: "int" },
    { op: "index", table: "t", columns: ["a"], name: "i", unique: false },
    { op: "fk", table: "dbo.o", columns: ["c"], references: "dbo.cu", refColumns: ["id"] },
    { op: "column", table: "dbo.o", column: "z", type: "int" },
    { op: "index", table: "t", columns: ["b"], name: "ix", unique: false },
    { op: "column", table: "t", column: "c", type: "int" },
    { op: "column", table: "t", column: "d", type: "int" },
    { op: "column", table: "t", column: "e", type: "int" },
    { op: "rename table", table: "t", to: "v" },
    { op: "rename table", table: "dbo.v", to: "w" },
  ] satisfies SqlOp[]);
});

// @req CODE-13
test("stores only names and types: a planted secret in defaults, checks, comments, strings, enums, index expressions and options is never in the answer", () => {
  const secret = "SECRET-TOKEN-a1b2c3";
  const sql = `
-- ${secret}
CREATE TABLE creds (
  api_key varchar(64) DEFAULT '${secret}' CHECK (api_key <> '${secret}'),
  kind enum('${secret}', 'b'),
  dsn text GENERATED ALWAYS AS ('postgres://u:${secret}@h/db') STORED,
  note text COMMENT '${secret}'
) COMMENT = '${secret}';
CREATE INDEX i ON creds ((api_key || '${secret}')) WHERE note = '${secret}';
ALTER TABLE creds ADD COLUMN pw text DEFAULT '${secret}';
INSERT INTO creds VALUES ('${secret}');
CREATE USER u IDENTIFIED BY '${secret}';
/* ${secret} */`;
  const ops = readSql(sql);
  assert.ok(ops.length >= 6);
  assert.ok(!JSON.stringify(ops).includes(secret));
  assert.ok(!JSON.stringify(ops).includes("SECRET"));
});

// @req CODE-13
test("never stores a MySQL double-quoted string or a number written in a type's arguments or an index expression: each reads `?`, and a type's precision stays", () => {
  const sql = `
CREATE TABLE t (k enum("SECRET1","b"), s set("SECRET2"), "Kind" "Role", p numeric(10,2), v varchar(255));
CREATE INDEX i ON t ((concat(a,"SECRET3")));
CREATE INDEX j ON t ((coalesce(x, 987654321)));
CREATE INDEX k ON t (lower(email));`;
  const ops = readSql(sql);
  assert.ok(!/SECRET|secret|987654321/.test(JSON.stringify(ops)), JSON.stringify(ops));
  assert.deepEqual(ops, [
    { op: "table", table: "t" },
    { op: "column", table: "t", column: "k", type: "enum(?,?)" },
    { op: "column", table: "t", column: "s", type: "set(?)" },
    { op: "column", table: "t", column: "kind", type: "role" },
    { op: "column", table: "t", column: "p", type: "numeric(10,2)" },
    { op: "column", table: "t", column: "v", type: "varchar(255)" },
    { op: "index", table: "t", columns: ["(concat(a,?))"], name: "i", unique: false },
    { op: "index", table: "t", columns: ["(coalesce(x,?))"], name: "j", unique: false },
    { op: "index", table: "t", columns: ["lower(email)"], name: "k", unique: false },
  ] satisfies SqlOp[]);
});

// @req CODE-13
test("sp_rename keeps a renamed table's and column's whole names to 128 characters, however many long parts they have", () => {
  const long = (c: string) => c.repeat(100);
  const ops = readSql(`EXEC sp_rename '${long("a")}.${long("b")}', '${long("c")}.${long("d")}';
EXEC sp_rename '${long("e")}.${long("f")}.c', 'x', 'COLUMN';`);
  assert.equal(ops.length, 2);
  for (const o of ops) for (const v of Object.values(o)) assert.ok(String(v).length <= 128, `${o.op}: ${String(v).length} characters`);
});

// @req CODE-13
test("Unicode and poisoned names are kept as data, lowercased and capped at 128 characters", () => {
  assert.deepEqual(keys(`CREATE TABLE "Café" ("naïve" text, 名前 varchar(10), "🙂" int);`), ["table café", "column café.naïve", "column café.名前", "column café.🙂"]);
  assert.deepEqual(readSql(`CREATE TABLE "<img src=x onerror=alert(1)>" ("a""b" int, [c]]d] int, \`e\`\`f\` int);`), [
    { op: "table", table: "<img src=x onerror=alert(1)>" },
    { op: "column", table: "<img src=x onerror=alert(1)>", column: 'a"b', type: "int" },
    { op: "column", table: "<img src=x onerror=alert(1)>", column: "c]d", type: "int" },
    { op: "column", table: "<img src=x onerror=alert(1)>", column: "e`f", type: "int" },
  ]);
  const [long] = readSql(`CREATE TABLE ${"x".repeat(10_000)} (id int);`);
  assert.equal(long?.op === "table" && long.table.length, 128);
  const typed = readSql(`CREATE TABLE t (a varchar(${"9".repeat(500)}));`)[1];
  assert.ok(typed?.op === "column" && typed.type !== null && typed.type.length <= 128);
});

/** A tiny deterministic generator, so the garbage is the same on every run. */
function prng(seed: number) {
  let s = seed >>> 0;
  return () => ((s = (Math.imul(s, 1664525) + 1013904223) >>> 0) / 2 ** 32);
}

const wellFormed = (ops: SqlOp[], what: string) => {
  assert.ok(Array.isArray(ops), what);
  for (const o of ops) assert.equal(typeof sqlKey(o), "string", what);
};

// @req CODE-13
test("never throws: every truncation of every corpus fixture, random garbage, lone surrogates and non-strings give a well-formed answer", () => {
  for (const f of fixtures) {
    const text = fixtureText(f);
    for (let k = 0; k <= text.length; k += 3) wellFormed(readSql(text.slice(0, k)), `${f} cut at ${k}`);
  }
  const rand = prng(42);
  const alphabet = ["CREATE", " TABLE ", "ALTER", "DROP", "INDEX", "ON", "(", ")", ",", ";", "'", '"', "`", "[", "]", "$$", "$a$", "--", "/*", "*/", "#", "\n", "GO\n", "DELIMITER //\n", "//", "BEGIN", "END", "CASE", "REFERENCES", "FOREIGN KEY", "ADD", "COLUMN", "RENAME", "TO", "sp_rename", "EXEC", "x", ".", "@", "\\", "\u0000", "\ud800", "é"];
  for (let i = 0; i < 2000; i++) {
    const n = Math.floor(rand() * 40);
    const s = Array.from({ length: n }, () => alphabet[Math.floor(rand() * alphabet.length)]).join("");
    wellFormed(readSql(s), JSON.stringify(s));
  }
  for (const s of ["", " ", "\ud800\udc00\ud800", "CREATE", "CREATE TABLE", "CREATE TABLE t (", "ALTER TABLE t ADD", "EXEC sp_rename", "EXEC sp_rename 'a'", "DROP INDEX", "RENAME TABLE a", "CREATE INDEX i ON", "CREATE INDEX i ON t"])
    wellFormed(readSql(s), JSON.stringify(s));
  assert.deepEqual(readSql(undefined as unknown as string), []);
  assert.deepEqual(readSql(42 as unknown as string), []);
});

/** Steps for reading sql, from the lexer's and reader's step counter (passed in: the detector keeps no state). */
const workOf = (sql: string) => {
  const work = { n: 0 };
  readSql(sql, { work });
  return work.n;
};

/**
 * The linear-work budget: steps per input character, lexer and reader together. The worst unit below
 * measures 4.0 (one-character tokens, which the lexer and the reader each visit about twice), so the
 * bound sits just above it.
 */
const STEPS_PER_CHAR = 4.5;

// @req CODE-13
test("linear work: doubling the input at most doubles the steps, pathological inputs included, within the per-character budget", () => {
  const all = fixtures.map(fixtureText).join("\n");
  const units: [string, (k: number) => string][] = [
    ["the corpus", (k) => all.repeat(k)],
    ["open brackets", (k) => "[".repeat(200 * k)],
    ["dollar tags", (k) => "$a$ ".repeat(100 * k)],
    ["unterminated string", (k) => "'" + "x".repeat(200 * k)],
    ["open comments", (k) => "/* ".repeat(100 * k)],
    ["open parens", (k) => "CREATE TABLE t (".repeat(50 * k)],
    ["deep parens", (k) => "CREATE TABLE t (a int, " + "(".repeat(200 * k) + ")".repeat(200 * k) + ")"],
    ["routine blocks", (k) => "CREATE PROCEDURE p() " + "BEGIN ".repeat(100 * k) + "END; ".repeat(100 * k)],
    ["delimiters", (k) => "DELIMITER //\n".repeat(50 * k)],
    ["hash names", (k) => "CREATE TABLE #t (a int);\n".repeat(50 * k)],
    ["alter lists", (k) => "ALTER TABLE t ADD " + "a int, ".repeat(100 * k) + "b int;"],
    ["drop lists", (k) => "DROP TABLE " + "a, ".repeat(100 * k) + "b;"],
    ["long identifier", (k) => "CREATE TABLE " + "x".repeat(500 * k) + " (id int);"],
    ["go lines", (k) => "GO\n".repeat(100 * k)],
    ["sp_rename", (k) => "EXEC sp_rename 'a.b.c', 'd', 'COLUMN';\n".repeat(50 * k)],
    ["compact add list", (k) => "ALTER TABLE t ADD " + "a,".repeat(200 * k)],
    ["compact index list", (k) => "CREATE INDEX i ON t (" + "a,".repeat(200 * k) + "a)"],
    ["dotted name", (k) => "CREATE TABLE " + "a.".repeat(200 * k) + "a (b int)"],
    ["open parens in ALTER", (k) => "ALTER TABLE t ADD " + "(".repeat(200 * k)],
    ["inline keys", (k) => "CREATE TABLE t (" + "KEY(a),".repeat(50 * k) + "a int)"],
    ["create modifiers", (k) => "CREATE OR ".repeat(100 * k)],
    ["bracket runs", (k) => "[a".repeat(100 * k)],
  ];
  for (const [what, make] of units) {
    const w1 = workOf(make(10));
    const w2 = workOf(make(20));
    assert.ok(w1 > 0, `${what}: the counter passed in is counted`);
    assert.ok(w2 <= 2.2 * w1, `${what}: ${w1} -> ${w2}`);
    assert.ok(w2 <= STEPS_PER_CHAR * make(20).length, `${what}: ${w2} steps for ${make(20).length} chars`);
  }
});

// @req CODE-13
test("the lexer gives every token its kind, raw value and offsets: words, quoted names, strings, numbers, punctuation, statement ends and comments", () => {
  const sql = "SELECT 'a''b', \"c\"\"d\", `e`, [f], $$g$$, $t$h$t$, E'i\\'j', 1.5e3, x$y -- k\n/* l /* m */ n */ # o\nCREATE TABLE #tmp;\nGO\n[]";
  const toks = lexSql(sql);
  const brief = toks.map((t) => [t.kind, t.value]);
  assert.deepEqual(brief, [
    ["word", "SELECT"], ["string", "a'b"], ["punct", ","], ["ident", 'c"d'], ["punct", ","], ["ident", "e"], ["punct", ","], ["ident", "f"], ["punct", ","],
    ["string", "g"], ["punct", ","], ["string", "h"], ["punct", ","], ["word", "E"], ["string", "i\\'j"], ["punct", ","], ["number", "1.5e3"], ["punct", ","], ["word", "x$y"],
    ["comment", "-- k"], ["comment", "/* l /* m */ n */"], ["comment", "# o"], ["word", "CREATE"], ["word", "TABLE"], ["word", "#tmp"], ["end", ";"], ["end", "GO"], ["punct", "[]"],
  ]);
  for (const t of toks) assert.equal(sql.slice(t.start, t.end).length > 0, true);
  assert.equal(sql.slice(toks[0]!.start, toks[0]!.end), "SELECT");
  const comment = toks.find((t) => t.kind === "comment" && t.value.startsWith("/*"))!;
  assert.equal(sql.slice(comment.start, comment.end), "/* l /* m */ n */");
});

// @req CODE-13
test("the lexer follows DELIMITER: the new delimiter ends statements and a semicolon is plain punctuation until it is set back", () => {
  const toks: SqlToken[] = lexSql("DELIMITER //\nSELECT 1; //\ndelimiter ;\nSELECT 2;");
  assert.deepEqual(
    toks.map((t) => [t.kind, t.value]),
    [["word", "SELECT"], ["number", "1"], ["punct", ";"], ["end", "//"], ["word", "SELECT"], ["number", "2"], ["end", ";"]],
  );
  const work = { n: 0 };
  lexSql("SELECT 1;", { work });
  assert.ok(work.n > 0);
});

// @req CODE-13
test("the lexer never throws on unterminated strings, quoted names, dollar bodies and comments: each runs to the end of the text, a bracket to the end of its line", () => {
  assert.deepEqual(lexSql("'abc").map((t) => t.kind), ["string"]);
  assert.deepEqual(lexSql('"abc').map((t) => t.kind), ["ident"]);
  assert.deepEqual(lexSql("`abc").map((t) => t.kind), ["ident"]);
  assert.deepEqual(lexSql("$q$ abc").map((t) => t.kind), ["string"]);
  assert.deepEqual(lexSql("/* abc /* d */").map((t) => t.kind), ["comment"]);
  assert.deepEqual(lexSql("[abc\nx").map((t) => [t.kind, t.value]), [["punct", "["], ["word", "abc"], ["word", "x"]]);
  assert.deepEqual(lexSql("$1 $ a$").map((t) => [t.kind, t.value]), [["punct", "$"], ["number", "1"], ["punct", "$"], ["word", "a$"]]);
  assert.deepEqual(lexSql(undefined as unknown as string), []);
});
