// History's API and Data sections as entities (ARCH-38): endpoints counted with an OpenAPI operation and its code
// endpoint one when their method and resolved path agree (path parameters by place), tables counted for Data; each
// entity a range changed ranked added, removed, changed, then by kind, commit and key, told in words with its commit:
// a rename is a change, a removed table or column a Data event named by its commit's migrations.
import assert from "node:assert/strict";
import { test } from "node:test";
import { entityCount, entityItems, type EntityDelta, matchKey, type RangeEntity } from "../src/analyze/history/entity-summary.ts";
import type { Attribution, FileChange } from "../src/analyze/history/summary.ts";

const NONE: Attribution = { mark: "none", label: "no AI mark", basis: null };
const at = (n: number) => ({ sha: String(n).repeat(40), subject: `feat: ${n}`, attribution: NONE });
const ep = (eid: string, method: string, path: string, source: "code" | "openapi" = "code"): RangeEntity => ({ eid, kind: "endpoint", key: `api:${method} ${path}`, label: `${method} ${path}`, source });
const table = (eid: string, name: string): RangeEntity => ({ eid, kind: "table", key: `db:sql:db.${name}`, label: name, source: null });
const column = (eid: string, name: string): RangeEntity => ({ eid, kind: "column", key: `db:sql:db.${name}`, label: name, source: null });
const delta = (e: RangeEntity, cls: EntityDelta["class"], pos: number, was: string | null = null): EntityDelta => ({ ...e, class: cls, pos, commit: at(pos), was });
const file = (path: string, pos: number, change: FileChange["change"] = "added"): FileChange => ({ path, change, ...at(pos) });

// @req ARCH-38
test("an OpenAPI operation and a code endpoint are one endpoint when their method and resolved path agree, path parameters compared by place (:id, {id}, <int:id>)", () => {
  assert.equal(matchKey(ep("a", "GET", "/users/:id")), matchKey(ep("b", "GET", "/users/{userId}", "openapi")));
  assert.equal(matchKey(ep("a", "GET", "/users/<int:id>/posts")), matchKey(ep("b", "GET", "/users/{id}/posts", "openapi")));
  assert.notEqual(matchKey(ep("a", "GET", "/users/:id")), matchKey(ep("b", "POST", "/users/:id")));
  assert.notEqual(matchKey(ep("a", "GET", "/users/:id")), matchKey(ep("b", "GET", "/users/me")));
  assert.equal(matchKey(table("t1", "users")), "t1", "a table or column is its eid");
  const at = [ep("a", "GET", "/users/:id"), ep("b", "GET", "/users/{id}", "openapi"), ep("c", "POST", "/users"), table("t", "users"), column("c1", "users.id")];
  assert.equal(entityCount(at, "api"), 2, "endpoints, merged");
  assert.equal(entityCount(at, "data"), 1, "tables, not columns");
});

// @req ARCH-38
test("each entity the range changed: added, removed and changed, ranked by class, then endpoint, table, column, then commit and key; merged endpoints name their sources and the code's form", () => {
  const list = ep("l", "GET", "/invoices");
  const create = ep("c", "POST", "/invoices/:id");
  const createDoc = ep("c-doc", "POST", "/invoices/{id}", "openapi");
  const doc = ep("d-doc", "GET", "/docs-only", "openapi");
  const gone = ep("g", "DELETE", "/invoices/:id");
  const goneDoc = ep("g-doc", "DELETE", "/invoices/{id}", "openapi");
  const createV2 = ep("c2", "POST", "/invoices/<id>");
  const listDoc = ep("l-doc", "GET", "/invoices", "openapi");
  const a = [list, gone, goneDoc, table("t", "invoices"), column("x", "invoices.total"), column("n", "customers.name")];
  const b = [list, listDoc, create, createDoc, createV2, doc, table("t", "invoices"), column("x", "invoices.amount"), table("p", "payments")];
  const items = entityItems(
    {
      a,
      b,
      changes: [
        delta(createDoc, "added", 5),
        delta(create, "added", 3),
        delta(createV2, "added", 9),
        delta(doc, "added", 3),
        delta(listDoc, "added", 4),
        delta(list, "changed", 3),
        delta(goneDoc, "removed", 5),
        delta(gone, "removed", 6),
        delta(column("x", "invoices.amount"), "changed", 7, "invoices.total"),
        delta(column("n", "customers.name"), "removed", 6),
        delta(table("p", "payments"), "added", 2),
      ],
      last: at(7),
    },
    [file("db/3_drop.sql", 6), file("db/2_payments.sql", 2), file("openapi.yaml", 6, "modified"), file("db/old.sql", 6, "removed")],
  );
  assert.deepEqual(items.map((i) => [i.rank, i.section, i.class, i.key]), [
    [1, "api", "added", "api:GET /docs-only"],
    [2, "api", "added", "api:POST /invoices/:id"],
    [3, "data", "added", "db:sql:db.payments"],
    [4, "api", "removed", "api:DELETE /invoices/:id"],
    [5, "data", "removed", "db:sql:db.customers.name"],
    [6, "api", "changed", "api:GET /invoices"],
    [7, "data", "changed", "db:sql:db.invoices.amount"],
  ]);
  const story = new Map(items.map((i) => [i.key, i.story]));
  assert.equal(story.get("api:POST /invoices/:id"), "endpoint POST /invoices/:id added in 3333333 (code and OpenAPI)", "merged: its first commit, the code's form, both sources");
  assert.equal(story.get("api:GET /docs-only"), "endpoint GET /docs-only added in 3333333 (OpenAPI)");
  assert.equal(story.get("api:GET /invoices"), "endpoint GET /invoices changed in 4444444 (code and OpenAPI)", "documented later: a change");
  assert.equal(story.get("api:DELETE /invoices/:id"), "endpoint DELETE /invoices/:id removed in 6666666 (code and OpenAPI)", "merged: the last that removed it");
  assert.equal(story.get("db:sql:db.invoices.amount"), "column invoices.amount renamed from total in 7777777", "a rename is a change, never a removal and an addition");
  assert.equal(story.get("db:sql:db.customers.name"), "column customers.name removed in 6666666: a Data event, by db/3_drop.sql", "named by the migrations its commit added or changed");
  assert.equal(story.get("db:sql:db.payments"), "table payments added in 2222222");
  assert.deepEqual(items.filter((i) => i.event).map((i) => i.key), ["db:sql:db.customers.name"], "a removed table or column is a Data event; a removed endpoint isn't");
  assert.deepEqual(items.find((i) => i.key === "api:POST /invoices/:id")!.sources, ["code", "openapi"]);
  assert.equal(items.find((i) => i.key === "api:POST /invoices/:id")!.commit.sha, "3".repeat(40));
});

// @req ARCH-38
test("a renamed table or a column moved between tables reads its whole old name; a removed entity with no migration in its commit is still a Data event; nothing changed, nothing listed", () => {
  const items = entityItems(
    {
      a: [table("t", "bills"), column("c", "bills.total")],
      b: [table("t", "invoices"), column("c", "invoices.total")],
      changes: [delta(table("t", "invoices"), "changed", 2, "bills"), delta(column("c", "invoices.total"), "changed", 2, "bills.total")],
      last: at(2),
    },
    [],
  );
  assert.deepEqual(items.map((i) => i.story), ["table invoices renamed from bills in 2222222", "column invoices.total renamed from bills.total in 2222222"]);
  const dropped = entityItems({ a: [table("t", "bills")], b: [], changes: [delta(table("t", "bills"), "removed", 3)], last: at(3) }, [file("README.md", 3)]);
  assert.deepEqual(dropped.map((i) => [i.story, i.event, i.migrations]), [["table bills removed in 3333333: a Data event", true, []]]);
  const attrs = entityItems({ a: [table("t", "bills")], b: [table("t", "bills")], changes: [delta(table("t", "bills"), "changed", 4)], last: at(4) }, []);
  assert.deepEqual(attrs.map((i) => i.story), ["table bills changed in 4444444"], "its attributes changed (an index, a foreign key)");
  assert.deepEqual(entityItems({ a: [], b: [], changes: [], last: null }, []), []);
});

// @req ARCH-38
test("an endpoint whose mount moved keeps its eid but not its path: one change, renamed from its old path, never an addition with nothing added (which would throw)", () => {
  const was = ep("e", "GET", "/v1/users");
  const now = ep("e", "GET", "/v2/users");
  const items = entityItems({ a: [was, ep("k", "GET", "/health")], b: [now, ep("k", "GET", "/health")], changes: [delta(now, "changed", 4, "GET /v1/users")], last: null }, []);
  assert.deepEqual(items.map((i) => [i.class, i.key, i.story]), [["changed", "api:GET /v2/users", "endpoint GET /v2/users renamed from GET /v1/users in 4444444"]]);
});

// @req ARCH-38
test("a Data event is named by every migration the schema readers read in its commit: an Alembic revision and a Liquibase changelog as well as plain SQL", () => {
  const drop = (path: string) => entityItems({ a: [column("n", "users.name")], b: [], changes: [delta(column("n", "users.name"), "removed", 3)], last: at(3) }, [file(path, 3)])[0]!.story;
  assert.equal(drop("alembic/versions/a1b2_drop_name.py"), "column users.name removed in 3333333: a Data event, by alembic/versions/a1b2_drop_name.py");
  assert.equal(drop("db/changelog/db.changelog-2.xml"), "column users.name removed in 3333333: a Data event, by db/changelog/db.changelog-2.xml");
  assert.equal(drop("src/users.py"), "column users.name removed in 3333333: a Data event", "a code file is no migration");
});
