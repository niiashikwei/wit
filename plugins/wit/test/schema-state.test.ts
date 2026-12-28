// The replayed schema of one namespace (ARCH-35, plan §5 Detectors › Schema replay): the `sql` family's
// operations applied in order to tables with their columns, foreign keys and indexes. A table and a
// column keep a lineage through renames, so a rename is never a drop and an add, and a table dropped and
// created again is a new lineage; drops name themselves, so a destructive migration can be a Data event.
// `carry` keeps, after a partly read replay, what a readable operation didn't remove: an unreadable
// operation never yields a drop. Entities are keyed as the plan's eids: a table by (namespace, lineage),
// a column by (table eid, lineage).
import assert from "node:assert/strict";
import { test } from "node:test";
import { hashFid } from "../src/analyze/history/findings.ts";
import { applyOp, carry, emptyState, entitiesOf, type SchemaOp } from "../src/analyze/schema/state.ts";

const run = (ops: SchemaOp[], migration = "m1") => {
  const s = emptyState();
  const drops = ops.map((o) => applyOp(s, o, migration)).filter((d) => d !== null);
  return { s, drops };
};
const shape = (s: ReturnType<typeof emptyState>) =>
  [...s.tables.values()].map((t) => ({ name: t.name, lineage: t.lineage, columns: [...t.columns.values()].map((c) => `${c.name}:${c.lineage}:${c.type}`) }));

// @req ARCH-35
test("tables, columns, foreign keys and indexes are built from operations, names matched without case and kept as first written", () => {
  const { s, drops } = run([
    { op: "table", table: "Users" },
    { op: "column", table: "users", column: "Id", type: "int" },
    { op: "column", table: "USERS", column: "id", type: "bigint" },
    { op: "table", table: "users" },
    { op: "table", table: "orders" },
    { op: "column", table: "orders", column: "user_id", type: null },
    { op: "fk", table: "orders", columns: ["user_id"], references: "users", refColumns: ["id"] },
    { op: "fk", table: "orders", columns: ["x"], references: "nowhere", refColumns: [] },
    { op: "index", table: "orders", columns: ["user_id"], name: "ix_orders_user", unique: false },
    { op: "index", table: "orders", columns: ["User_Id", "id"], name: null, unique: true },
  ]);
  assert.deepEqual(drops, []);
  assert.deepEqual(shape(s), [
    { name: "Users", lineage: "users", columns: ["Id:id:int"] },
    { name: "orders", lineage: "orders", columns: ["user_id:user_id:null"] },
  ]);
  const ents = entitiesOf("alembic:db", s);
  const users = hashFid("table", "alembic:db", "users");
  const orders = hashFid("table", "alembic:db", "orders");
  assert.deepEqual(ents, [
    { kind: "table", eid: users, key: "alembic:db.Users", attrs: { name: "Users", fks: [], indexes: [] } },
    { kind: "column", eid: hashFid("column", users, "id"), key: "alembic:db.Users.Id", attrs: { name: "Id", type: "int" } },
    { kind: "table", eid: orders, key: "alembic:db.orders", attrs: { name: "orders", fks: [users, "?nowhere"].sort(), indexes: ["user_id", "user_id,id"] } },
    { kind: "column", eid: hashFid("column", orders, "user_id"), key: "alembic:db.orders.user_id", attrs: { name: "user_id", type: null } },
  ]);
});

// @req ARCH-35
test("an operation on a table the replay hasn't seen (created by something it couldn't read) creates it", () => {
  const { s } = run([
    { op: "column", table: "t", column: "c", type: "text" },
    { op: "index", table: "u", columns: ["a"], name: null, unique: false },
    { op: "fk", table: "v", columns: ["t_id"], references: "t", refColumns: [] },
  ]);
  assert.deepEqual(shape(s).map((t) => t.name), ["t", "u", "v"]);
  assert.deepEqual(entitiesOf("sql", s).find((e) => e.key === "sql.v")?.attrs.fks, [hashFid("table", "sql", "t")]);
});

// @req ARCH-35
test("a rename keeps the table's and the column's lineage, so their eids, and a foreign key follows its renamed target", () => {
  const before = run([
    { op: "table", table: "users" },
    { op: "column", table: "users", column: "name", type: "text" },
    { op: "table", table: "orders" },
    { op: "fk", table: "orders", columns: ["user_id"], references: "users", refColumns: [] },
  ]).s;
  const eids = (s: typeof before) => entitiesOf("ns", s).map((e) => e.eid).sort();
  const was = eids(before);
  for (const o of [
    { op: "rename table", table: "users", to: "people" },
    { op: "rename column", table: "people", column: "NAME", to: "full_name" },
  ] satisfies SchemaOp[])
    assert.equal(applyOp(before, o, "m2"), null);
  assert.deepEqual(eids(before), was);
  assert.deepEqual(shape(before), [
    { name: "orders", lineage: "orders", columns: [] },
    { name: "people", lineage: "users", columns: ["full_name:name:text"] },
  ]);
  assert.deepEqual(entitiesOf("ns", before).map((e) => e.key), ["ns.orders", "ns.people", "ns.people.full_name"]);
  assert.deepEqual(entitiesOf("ns", before)[0]!.attrs.fks, [hashFid("table", "ns", "users")]);
});

// @req ARCH-35
test("a rename of something missing, or onto a name in use, changes nothing", () => {
  const { s } = run([
    { op: "table", table: "a" },
    { op: "table", table: "b" },
    { op: "column", table: "a", column: "x", type: null },
    { op: "column", table: "a", column: "y", type: null },
    { op: "rename table", table: "a", to: "B" },
    { op: "rename table", table: "zz", to: "c" },
    { op: "rename column", table: "a", column: "x", to: "Y" },
    { op: "rename column", table: "a", column: "nope", to: "z" },
    { op: "rename column", table: "zz", column: "x", to: "z" },
  ]);
  assert.deepEqual(shape(s), [
    { name: "a", lineage: "a", columns: ["x:x:null", "y:y:null"] },
    { name: "b", lineage: "b", columns: [] },
  ]);
});

// @req ARCH-35
test("drops remove what they name and describe themselves, even when the replay never saw it; a table dropped and created again is a new lineage", () => {
  const { s, drops } = run([
    { op: "table", table: "t" },
    { op: "column", table: "t", column: "c", type: null },
    { op: "column", table: "t", column: "d", type: null },
    { op: "drop column", table: "t", column: "C" },
    { op: "drop column", table: "gone", column: "c" },
    { op: "drop column", table: "t", column: "nope" },
    { op: "drop table", table: "T" },
    { op: "drop table", table: "never" },
  ]);
  assert.deepEqual(drops, ["drop column t.C", "drop column gone.c", "drop column t.nope", "drop table T", "drop table never"]);
  assert.deepEqual(shape(s), []);
  assert.deepEqual([...s.dropped].sort(), ["t", "t/c"]);
  applyOp(s, { op: "table", table: "t" }, "m9");
  applyOp(s, { op: "column", table: "t", column: "c", type: null }, "m9");
  assert.deepEqual(shape(s), [{ name: "t", lineage: "t@m9", columns: ["c:c:null"] }]);
  // A column dropped and added again in a table that lives on is a new lineage too.
  applyOp(s, { op: "drop column", table: "t", column: "c" }, "m10");
  applyOp(s, { op: "column", table: "t", column: "c", type: null }, "m10");
  assert.deepEqual(shape(s), [{ name: "t", lineage: "t@m9", columns: ["c:c@m10:null"] }]);
});

// @req ARCH-35
test("a name created while its lineage is held by a renamed table, or a renamed column, takes the migration's lineage, then a numbered one", () => {
  const { s } = run([
    { op: "table", table: "a" },
    { op: "column", table: "a", column: "c", type: null },
    { op: "rename column", table: "a", column: "c", to: "d" },
    { op: "column", table: "a", column: "c", type: null },
    { op: "rename column", table: "a", column: "c", to: "e" },
    { op: "column", table: "a", column: "c", type: null },
    { op: "rename table", table: "a", to: "b" },
    { op: "table", table: "a" },
    { op: "rename table", table: "a", to: "x" },
    { op: "table", table: "a" },
  ], "0002_m");
  assert.deepEqual(shape(s), [
    { name: "b", lineage: "a", columns: ["d:c:null", "e:c@0002_m:null", "c:c@0002_m#2:null"] },
    { name: "x", lineage: "a@0002_m", columns: [] },
    { name: "a", lineage: "a@0002_m#2", columns: [] },
  ]);
});

// @req ARCH-35
test("drop index removes the index of that name wherever it is; an unnamed index can't be dropped by name", () => {
  const { s, drops } = run([
    { op: "table", table: "t" },
    { op: "index", table: "t", columns: ["a"], name: "IX_A", unique: false },
    { op: "index", table: "t", columns: ["b"], name: null, unique: false },
    { op: "rename table", table: "t", to: "u" },
    { op: "drop index", name: "ix_a" },
    { op: "drop index", name: "missing" },
  ]);
  assert.deepEqual(drops, []);
  assert.deepEqual(entitiesOf("n", s)[0]!.attrs.indexes, ["b"]);
});

// @req ARCH-35
test("carry keeps, in a partly read replay, the tables and columns the earlier state had that no readable operation removed", () => {
  const prev = run([
    { op: "table", table: "kept" },
    { op: "column", table: "kept", column: "a", type: "int" },
    { op: "column", table: "kept", column: "b", type: null },
    { op: "table", table: "lost" },
    { op: "column", table: "lost", column: "x", type: null },
    { op: "table", table: "dropped" },
    { op: "table", table: "clash" },
  ]).s;
  const next = run([
    { op: "table", table: "kept" },
    { op: "column", table: "kept", column: "b", type: null },
    { op: "column", table: "kept", column: "c", type: null },
    { op: "drop column", table: "kept", column: "c" },
    { op: "table", table: "dropped" },
    { op: "drop table", table: "dropped" },
    { op: "table", table: "other" },
    { op: "rename table", table: "other", to: "clash" },
  ]).s;
  carry(prev, next);
  assert.deepEqual(shape(next), [
    { name: "kept", lineage: "kept", columns: ["b:b:null", "a:a:int"] },
    { name: "clash", lineage: "other", columns: [] },
    { name: "lost", lineage: "lost", columns: ["x:x:null"] },
  ]);
  // A carried table is the earlier one, not shared with it.
  applyOp(next, { op: "column", table: "lost", column: "y", type: null }, "m3");
  assert.equal(prev.tables.get("lost")!.columns.size, 1);
});

// @req ARCH-35
test("carry skips a column whose name the new replay gave to another lineage", () => {
  const prev = run([
    { op: "table", table: "t" },
    { op: "column", table: "t", column: "a", type: null },
  ]).s;
  const next = run([
    { op: "table", table: "t" },
    { op: "column", table: "t", column: "z", type: null },
    { op: "rename column", table: "t", column: "z", to: "a" },
  ]).s;
  carry(prev, next);
  assert.deepEqual(shape(next), [{ name: "t", lineage: "t", columns: ["a:z:null"] }]);
});
