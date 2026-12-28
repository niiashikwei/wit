// The tables a file names (ARCH-39, plan §5 "Entities are graphs too"): the last hop of endpoint → handler module → … →
// table. A file names a table in SQL inside a string literal, after from, join, into, update or table; comments and
// code are never read, names come out unquoted, lower-cased and schema-less, each once, and nothing else is kept.
import assert from "node:assert/strict";
import { test } from "node:test";
import { TABLE_REFS_MAX, tableRefs } from "../src/analyze/code/table-refs.ts";

// @req ARCH-39
test("a file's tables: each name after from, join, into, update or table in a string literal, unquoted, lower-cased, without its schema, once and sorted", () => {
  const ts = [
    'import { db } from "../db.ts";',
    'db.query("SELECT * FROM invoices JOIN customers ON customers.id = invoices.customer_id");',
    "db.query('INSERT INTO line_items (qty) VALUES (1)');",
    'db.query(`UPDATE "Orders" SET paid = 1`);',
    'db.query("DELETE FROM public.users WHERE id = 1");',
    'db.query("select * from [dbo].[Audit_Log]");',
    'db.query("CREATE TABLE IF NOT EXISTS `refunds` (id int)");',
    'db.query("drop table if exists payments");',
  ].join("\n");
  assert.deepEqual(tableRefs("src/repo.ts", ts), ["audit_log", "customers", "invoices", "line_items", "orders", "payments", "refunds", "users"]);
});

// @req ARCH-39
test("comments, code and words that aren't names are never a table: a comment's 'from cache', an import's from, FROM (SELECT …), a string with no SQL word", () => {
  const ts = [
    "// read from cache, then update totals",
    "/* SELECT * FROM secrets */",
    'import x from "./invoices.ts";',
    "const from = users;",
    'db.query("SELECT * FROM (SELECT 1) AS t");',
    'db.query("SELECT * FROM LATERAL unnest(xs)");',
    'log("hello world");',
  ].join("\n");
  assert.deepEqual(tableRefs("src/a.ts", ts), []);
});

// @req ARCH-39
test("every language the scanner lexes: Python's triple-quoted strings, Java's, C#'s verbatim, Go's raw strings; a file in no language names none", () => {
  assert.deepEqual(tableRefs("app/models.py", 'def all():\n    return db.execute("""\n        SELECT id FROM accounts\n    """)\n# FROM nothing\n'), ["accounts"]);
  assert.deepEqual(tableRefs("src/Repo.java", 'class Repo { String q = "select * from orders"; }\n'), ["orders"]);
  assert.deepEqual(tableRefs("src/Repo.cs", 'class Repo { string q = @"select * from Orders"; }\n'), ["orders"]);
  assert.deepEqual(tableRefs("repo.go", "package repo\nconst q = `SELECT * FROM carts`\n"), ["carts"]);
  assert.deepEqual(tableRefs("README.md", "SELECT * FROM docs"), []);
});

// @req ARCH-39
test("bounded: at most TABLE_REFS_MAX names, each at most 128 characters; the work is linear in the text; anything at all reads without throwing", () => {
  const many = Array.from({ length: TABLE_REFS_MAX + 20 }, (_, i) => `q("SELECT * FROM t${String(i).padStart(3, "0")}");`).join("\n");
  const got = tableRefs("src/many.ts", many);
  assert.equal(got.length, TABLE_REFS_MAX);
  assert.deepEqual(tableRefs("src/long.ts", `q("SELECT * FROM ${"x".repeat(300)}");`), []);
  const work = { n: 0 };
  const text = 'q("SELECT * FROM a JOIN b ON 1");\n'.repeat(2000);
  tableRefs("src/big.ts", text, work);
  assert.ok(work.n <= text.length * 4, `${work.n} steps for ${text.length} characters`);
  for (const junk of ["", '"', "`${", "'from'", '"FROM"', '"from \u0000"', "\u0000\u0001"]) assert.deepEqual(tableRefs("src/j.ts", junk), []);
});
