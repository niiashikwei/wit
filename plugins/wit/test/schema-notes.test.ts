// What the schema replay couldn't read and where models and migrations disagree (ARCH-35, ARCH-38): kept as entity rows
// (History's entity_spans, Now's code_entities), so they open and close with the commits that change them, read back,
// and worded once for the Data section and the db: panel.
import assert from "node:assert/strict";
import { test } from "node:test";
import { schemaNoteRows } from "../src/analyze/schema/note-rows.ts";
import { schemaNotesOf, schemaNoteWords } from "../src/analyze/schema/notes.ts";

const PARTLY = { namespace: "alembic:migrations", items: [{ path: "migrations/versions/b.py", what: "execute", line: 7 }, { path: "migrations/versions/c.py", what: "create_table" }] };
const DISAGREE = { namespace: "django:shop", models: "django", onlyInModels: ["shop_order.note"], onlyInMigrations: ["shop_order.legacy", "audit"] };

// @req ARCH-35 ARCH-38
test("schema notes as rows: one partly row a namespace and one disagreement row a namespace and models framework, each its own eid and its note as attrs; read back as they were, other kinds left out; worded for people", () => {
  const rows = schemaNoteRows({ partly: [PARTLY], disagreements: [DISAGREE] });
  assert.deepEqual(rows.map((r) => [r.kind, r.attrs]), [["partly", PARTLY], ["disagreement", DISAGREE]]);
  assert.equal(new Set(rows.map((r) => r.eid)).size, 2);
  assert.match(rows[0]!.eid, /^[0-9a-z]+$/);
  assert.deepEqual(schemaNoteRows({ partly: [PARTLY], disagreements: [] })[0]!.eid, rows[0]!.eid, "an eid is its namespace's, so the row's span runs while the note holds");
  assert.deepEqual(schemaNotesOf([...rows, { kind: "table", attrs: { key: "x" } }].reverse()), { partly: [PARTLY], disagreements: [DISAGREE] });
  assert.deepEqual(schemaNotesOf([]), { partly: [], disagreements: [] });
  // Read back in namespace order, whatever order the rows come in; two disagreements of one namespace (two model frameworks) keep theirs.
  const b = { ...PARTLY, namespace: "sql:b" };
  const two = [{ ...DISAGREE, models: "sqlalchemy" }, DISAGREE];
  assert.deepEqual(schemaNotesOf(schemaNoteRows({ partly: [b, PARTLY], disagreements: two })), { partly: [PARTLY, b], disagreements: two });
  assert.deepEqual(schemaNoteWords({ partly: [PARTLY], disagreements: [DISAGREE] }), [
    "alembic:migrations is partly read: execute in migrations/versions/b.py (line 7) and create_table in migrations/versions/c.py aren't followed, so its tables may differ.",
    "django:shop's django models and its migrations disagree: only the models have shop_order.note; only the migrations have shop_order.legacy and audit.",
  ]);
  const many = { namespace: "sql:db", items: Array.from({ length: 5 }, (_, i) => ({ path: `db/${i}.sql`, what: "do" })) };
  assert.deepEqual(schemaNoteWords({ partly: [many], disagreements: [{ ...DISAGREE, onlyInMigrations: [] }, { ...DISAGREE, onlyInModels: [] }] }), [
    "sql:db is partly read: do in db/0.sql, do in db/1.sql, do in db/2.sql and 2 more aren't followed, so its tables may differ.",
    "django:shop's django models and its migrations disagree: only the models have shop_order.note.",
    "django:shop's django models and its migrations disagree: only the migrations have shop_order.legacy and audit.",
  ]);
});
