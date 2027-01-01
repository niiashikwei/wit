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

// @req QUAL-10 PRAC-7
test("task_commits comes in with no version raise: a 2.12 store without it gains it empty and keeps every row it had", () => {
  assert.equal(VERSION, 16, "2.11.2's raise; 2.13's tables add none of their own");
  assert.ok(TABLES.includes("task_commits"), "re-read on a version bump, like the commits it links");
  const path = join(mkdtempSync(join(tmpdir(), "wit-tables-")), "s.db");
  const old = openStore(path);
  old.exec("drop table if exists task_commits");
  old.prepare("insert into commits (sha, at, authored_at, landed) values ('c1', 1, 1, 1)").run();
  old.prepare("insert into meta (key, value) values ('git:head', 'c1')").run();
  old.close();
  const db = openStore(path);
  assert.deepEqual((db.prepare("pragma table_info(task_commits)").all() as { name: string; type: string; pk: number }[]).map((c) => [c.name, c.type, c.pk]), [
    ["task", "TEXT", 1], ["sha", "TEXT", 2], ["confidence", "REAL", 0], ["rule", "TEXT", 0],
  ]);
  assert.equal((db.prepare("select count(*) as n from task_commits").get() as { n: number }).n, 0);
  assert.equal((db.prepare("select count(*) as n from commits").get() as { n: number }).n, 1);
  assert.equal((db.prepare("select value from meta where key = 'git:head'").get() as { value: string }).value, "c1");
  db.close();
});

// @req QUAL-10 ARCH-31
test("mutes comes in with no version raise and is kept: a 2.12 store gains it empty, and a rebuild keeps every mute", () => {
  assert.equal(VERSION, 16, "2.11.2's raise; mutes adds none of its own");
  assert.ok(KEPT.includes("mutes") && !TABLES.includes("mutes"), "a mute is the user's choice: it can't be read again");
  const path = join(mkdtempSync(join(tmpdir(), "wit-tables-")), "s.db");
  const old = openStore(path);
  old.exec("drop table if exists mutes");
  old.prepare("insert into commits (sha, at, authored_at, landed) values ('c1', 1, 1, 1)").run();
  old.close();
  const db = openStore(path);
  assert.deepEqual((db.prepare("pragma table_info(mutes)").all() as { name: string; type: string; pk: number }[]).map((c) => [c.name, c.type, c.pk]), [
    ["rule_id", "TEXT", 1], ["paths", "TEXT", 2], ["owner", "TEXT", 3], ["name", "TEXT", 4], ["sha", "TEXT", 0], ["at", "INTEGER", 0],
  ]);
  assert.equal((db.prepare("select count(*) as n from commits").get() as { n: number }).n, 1, "no raise: nothing else was dropped");
  db.prepare("insert into mutes (rule_id, paths, owner, name, sha, at) values ('file-cycle', '[\"a.ts\",\"b.ts\"]', '', '', 'c1', 1)").run();
  db.exec(`pragma user_version = ${VERSION - 1}`);
  db.close();
  const again = openStore(path);
  assert.deepEqual(again.prepare("select rule_id, paths, sha from mutes").all().map((r) => ({ ...r })), [{ rule_id: "file-cycle", paths: '["a.ts","b.ts"]', sha: "c1" }]);
  assert.equal((again.prepare("select count(*) as n from commits").get() as { n: number }).n, 0, "the rebuild dropped what can be read again");
  again.close();
});

// @req QUAL-10 ROUTE-4
test("prompt_lines comes in with no version raise: a 2.16.0 store gains it empty and keeps its prompts", () => {
  assert.equal(VERSION, 16);
  assert.ok(TABLES.includes("prompt_lines"), "read again from the transcripts on a version bump");
  const path = join(mkdtempSync(join(tmpdir(), "wit-tables-")), "s.db");
  const old = openStore(path);
  old.exec("drop table prompt_lines; insert into prompts (session, at, text) values ('s', 1, 'fix it')");
  old.close();
  const db = openStore(path);
  assert.deepEqual((db.prepare("select (select count(*) from prompt_lines) as lines, (select count(*) from prompts) as prompts").all()).map((r) => ({ ...r })), [{ lines: 0, prompts: 1 }]);
  db.close();
});

// @req QUAL-10 DATA-16
test("code_entities comes in with no version raise: a 2.13 store without it gains it empty, keeps every row it had, and the code scan fills it once (SCAN_VERSION 4)", () => {
  assert.equal(VERSION, 16, "2.14's table adds no raise");
  assert.ok(TABLES.includes("code_entities") && !KEPT.includes("code_entities"), "scan output: re-read on a version bump");
  const path = join(mkdtempSync(join(tmpdir(), "wit-tables-")), "s.db");
  const old = openStore(path);
  old.exec("drop table code_entities");
  old.prepare("insert into meta (key, value) values ('code_scan_version', '3')").run();
  old.prepare("insert into code_files (path, blob, language, is_test, nloc, functions, skipped, scanned_at, asserts) values ('a.ts', 'b', 'typescript', 0, 1, 0, null, 0, 0)").run();
  old.close();
  const db = openStore(path);
  assert.deepEqual((db.prepare("pragma table_info(code_entities)").all() as { name: string; type: string; pk: number }[]).map((c) => [c.name, c.type, c.pk]), [
    ["kind", "TEXT", 1], ["eid", "TEXT", 2], ["path", "TEXT", 0], ["attrs_json", "TEXT", 0],
  ]);
  assert.equal((db.prepare("select count(*) as n from code_entities").get() as { n: number }).n, 0);
  assert.equal((db.prepare("select count(*) as n from code_files").get() as { n: number }).n, 1, "every row kept");
  db.close();
});
