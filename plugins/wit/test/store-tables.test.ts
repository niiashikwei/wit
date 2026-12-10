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
