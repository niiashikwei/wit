// A version bump drops every rebuildable table; the list of them must cover the whole schema (QUAL-10).
import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { KEPT, openStore, SCHEMA, TABLES, VERSION } from "../src/core/store.ts";

const declared = [...SCHEMA.matchAll(/create (?:virtual )?table if not exists (\w+)/g)].map((m) => m[1]!);

// @req QUAL-10
test("every table in the schema is either rebuilt on a version bump or deliberately kept, never both, never neither", () => {
  assert.ok(declared.length > 20);
  for (const t of declared) assert.equal(Number(TABLES.includes(t)) + Number(KEPT.includes(t)), 1, `${t} is in neither or both lists`);
  for (const t of [...TABLES, ...KEPT]) assert.ok(declared.includes(t), `${t} is listed but not in the schema`);
});

// @req QUAL-10
test("a rebuild drops what can be re-read and keeps what can't", () => {
  const path = join(mkdtempSync(join(tmpdir(), "wit-tables-")), "s.db");
  const db = openStore(path);
  db.prepare("insert into coach_state (key, value) values ('reset', '1')").run();
  db.prepare("insert into meta (key, value) values ('k', 'v')").run();
  db.exec(`pragma user_version = ${VERSION - 1}`);
  db.close();
  const again = openStore(path);
  assert.equal((again.prepare("select count(*) as n from coach_state").get() as { n: number }).n, 1);
  assert.equal((again.prepare("select count(*) as n from meta").get() as { n: number }).n, 0);
  again.close();
});

// @req ARCH-15 ARCH-16
test("a store from before the code metrics is rebuilt with code_functions.halstead and code_fingerprints", () => {
  const path = join(mkdtempSync(join(tmpdir(), "wit-tables-")), "s.db");
  const old = openStore(path);
  // what version 13 had: code_functions without halstead, and no fingerprints table
  old.exec("drop table code_functions; drop table code_fingerprints");
  old.exec("create table code_functions (path text not null, idx integer not null, name text not null, start_line integer not null, end_line integer not null, nloc integer not null, params integer not null, cyclomatic integer not null, cognitive integer not null, nesting integer not null, primary key (path, idx))");
  old.exec("pragma user_version = 13");
  old.close();
  const db = openStore(path);
  const cols = (db.prepare("pragma table_info(code_functions)").all() as { name: string; dflt_value: string | null; notnull: number }[]).map((c) => [c.name, c.dflt_value, c.notnull]);
  assert.deepEqual(cols.at(-1), ["halstead", "0", 1]);
  assert.deepEqual((db.prepare("pragma table_info(code_fingerprints)").all() as { name: string }[]).map((c) => c.name), ["path", "hash", "start_line", "end_line"]);
  assert.deepEqual((db.prepare("pragma index_list(code_fingerprints)").all() as { name: string }[]).map((c) => c.name), ["code_fingerprints_hash"]);
  db.close();
});

// @req ARCH-18 ARCH-19
test("a store from before cohesion and assertion counts (version 14) is rebuilt with code_files.asserts and code_classes", () => {
  assert.ok(VERSION >= 15);
  const path = join(mkdtempSync(join(tmpdir(), "wit-tables-")), "s.db");
  const old = openStore(path);
  // what version 14 had: code_files without asserts, and no classes table
  old.exec("drop table code_files; drop table code_classes");
  old.exec("create table code_files (path text primary key, blob text not null, language text, is_test integer not null default 0, nloc integer not null default 0, functions integer not null default 0, max_cyclomatic integer, mean_cyclomatic real, max_cognitive integer, max_nesting integer, skipped text, scanned_at integer not null)");
  old.exec("pragma user_version = 14");
  old.close();
  const db = openStore(path);
  const cols = (db.prepare("pragma table_info(code_files)").all() as { name: string; dflt_value: string | null; notnull: number }[]).map((c) => [c.name, c.dflt_value, c.notnull]);
  assert.deepEqual(cols.at(-1), ["asserts", "0", 1]);
  assert.deepEqual((db.prepare("pragma table_info(code_classes)").all() as { name: string; type: string }[]).map((c) => [c.name, c.type]), [
    ["path", "TEXT"], ["name", "TEXT"], ["line", "INTEGER"], ["methods", "INTEGER"], ["pairs", "INTEGER"], ["connected", "INTEGER"],
  ]);
  assert.deepEqual((db.prepare("pragma index_list(code_classes)").all() as { name: string }[]).map((c) => c.name), ["code_classes_path"]);
  db.close();
});

// @req QUAL-10
test("tags, report_commits and code_function_owners are listed tables, added with no version raise", () => {
  for (const t of ["tags", "report_commits", "code_function_owners"]) assert.ok(TABLES.includes(t), t);
  assert.equal(VERSION, 16, "2.11.2's raise for runs.prompted; 2.12's tables add none of their own");
  const path = join(mkdtempSync(join(tmpdir(), "wit-tables-")), "s.db");
  const old = openStore(path);
  // what 2.11.2 had: version 16 and none of 2.12's tables; a row elsewhere shows nothing is dropped
  old.exec("drop table tags; drop table report_commits; drop table code_function_owners");
  old.prepare("insert into meta (key, value) values ('k', 'v')").run();
  old.close();
  const db = openStore(path);
  for (const t of ["tags", "report_commits"]) assert.ok((db.prepare(`pragma table_info(${t})`).all() as unknown[]).length > 0, t);
  assert.deepEqual((db.prepare("pragma table_info(code_function_owners)").all() as { name: string; type: string; pk: number }[]).map((c) => [c.name, c.type, c.pk]), [
    ["path", "TEXT", 1], ["idx", "INTEGER", 2], ["owner", "TEXT", 0],
  ]);
  assert.equal((db.prepare("select count(*) as n from meta").get() as { n: number }).n, 1);
  db.close();
});
