// A range's entities as the summary reads them from history.db (ARCH-38): those at A and B with an endpoint's source
// by the file declaring it (OpenAPI's, else code) and a column labelled with its table, each change with its commit
// and its label at A when it was renamed, an Infra entity by its file and key (2.15, ARCH-41), rows without a key
// left out, and the schema's last change at or before B.
import assert from "node:assert/strict";
import { test } from "node:test";
import { rangeEntities, rangeFiles } from "../src/analyze/history/answer.ts";
import { openHistory } from "../src/core/history.ts";
import { openStore } from "../src/core/store.ts";

// @req ARCH-38 ARCH-41
test("rangeEntities: the entities at A and B, an endpoint's source by its file, a column with its table's name, a job by its workflow and id, each change with its commit and a rename's old label (none when its label stayed); rows without a key, and jobs with no file at the end, left out; the schema's last change at or before B", () => {
  const history = openHistory("/work/range-entities", { path: null, filler: true })!.db;
  const store = openStore(":memory:");
  for (let pos = 0; pos <= 6; pos++) history.prepare("insert into commits_pos (pos, sha, at, subject) values (?, ?, ?, ?)").run(pos, String(pos).repeat(40), pos, `feat: ${pos}`);
  history.prepare("insert into paths (id, path) values (1, 'src/app.ts'), (2, 'api/openapi.yaml'), (3, '.github/workflows/ci.yml')").run();
  history.prepare("insert into blobs (id, oid, size, available) values (1, 'a1', 10, 'read'), (2, 'b2', 10, 'read')").run();
  history.prepare("insert into lineages (id, born_pos) values (10, 0), (20, 0), (30, 0), (40, 0)").run();
  history.prepare("insert into file_spans (lineage, path_id, blob_id, from_pos, to_pos) values (10, 1, 1, 0, null), (20, 2, 2, 0, null), (30, 3, 2, 0, null)").run();
  const span = (kind: string, eid: string, attrs: Record<string, unknown>, from: number, to: number | null, owner: number | null = null) =>
    history.prepare("insert into entity_spans (kind, eid, owner_lineage, attrs_json, from_pos, to_pos) values (?, ?, ?, ?, ?, ?)").run(kind, eid, owner, JSON.stringify(attrs), from, to);
  span("endpoint", "e1", { method: "GET", template: "/users", handler: 1, paths: ["/users"] }, 0, null, 10);
  span("endpoint", "e2", { method: "POST", template: "/users", handler: null, paths: [] }, 2, null, 20);
  span("table", "t1", { key: "sql:db.users", name: "users", fks: [], indexes: [] }, 1, 4);
  span("table", "t1", { key: "sql:db.users", name: "users", fks: [], indexes: ["users_email"] }, 4, null);
  span("column", "c1", { key: "sql:db.users.mail", name: "mail", type: "text" }, 1, 3);
  span("column", "c1", { key: "sql:db.users.email", name: "email", type: "text" }, 3, null);
  span("column", "c2", { key: "sql:db.ghost.id", name: "id", type: "integer" }, 1, 4);
  span("table", "t2", { name: "no key" }, 1, null);
  span("job", "j1", { id: "build", needs: [] }, 2, null, 30);
  span("job", "j2", { id: "orphan", needs: [] }, 2, null);
  span("job", "j3", { id: "fileless", needs: [] }, 2, null, 40);
  span("table", "t3", { key: "sql:db.later", name: "later", fks: [], indexes: [] }, 6, null);
  const s = { history, store, root: "/work/range-entities" };
  const r = rangeEntities(s, { from: 1, to: 5 });
  assert.deepEqual(r.a.map((e) => [e.key, e.label, e.source]), [["db:sql:db.users.mail", "users.mail", null], ["db:sql:db.ghost.id", "id", null], ["api:GET /users", "GET /users", "code"], ["db:sql:db.users", "users", null]]);
  assert.deepEqual(r.b.map((e) => [e.key, e.label, e.source]), [["db:sql:db.users.email", "users.email", null], ["api:GET /users", "GET /users", "code"], ["api:POST /users", "POST /users", "openapi"], ["ci:.github/workflows/ci.yml#build", ".github/workflows/ci.yml#build", null], ["db:sql:db.users", "users", null]], "a job by its workflow's path and id; one with no owner, or an owner with no file at B, left out");
  assert.deepEqual(r.changes.map((c) => [c.eid, c.class, c.pos, c.commit.sha.slice(0, 1), c.was]), [["c1", "changed", 3, "3", "users.mail"], ["c2", "removed", 4, "4", null], ["e2", "added", 2, "2", null], ["j1", "added", 2, "2", null], ["t1", "changed", 4, "4", null]], "a job's change counted (2.15); a table whose name stayed has no old label");
  assert.equal(r.last!.sha, "4".repeat(40), "the column removed at 4; the table made at 6 is after B");
  assert.equal(rangeEntities(s, { from: 0, to: 0 }).last, null, "no table or column by 0");
  history.close();
  store.close();
});

// @req ARCH-38
test("an endpoint's source is what read it: a route in src/routes/openapi.ts is code (the TypeScript scanner read it), only an OpenAPI document is OpenAPI", () => {
  const history = openHistory("/work/range-source", { path: null, filler: true })!.db;
  const store = openStore(":memory:");
  for (let pos = 0; pos <= 2; pos++) history.prepare("insert into commits_pos (pos, sha, at, subject) values (?, ?, ?, ?)").run(pos, String(pos).repeat(40), pos, `feat: ${pos}`);
  history.prepare("insert into paths (id, path) values (1, 'src/routes/openapi.ts'), (2, 'api/openapi.json')").run();
  history.prepare("insert into lineages (id, born_pos) values (10, 0), (20, 0)").run();
  const span = (eid: string, method: string, owner: number) =>
    history.prepare("insert into entity_spans (kind, eid, owner_lineage, attrs_json, from_pos, to_pos) values ('endpoint', ?, ?, ?, 1, null)").run(eid, owner, JSON.stringify({ method, template: "/docs", handler: null, paths: ["/docs"] }));
  history.prepare("insert into blobs (id, oid, size, available) values (1, 'a1', 10, 'read'), (2, 'b2', 10, 'read')").run();
  history.prepare("insert into file_spans (lineage, path_id, blob_id, from_pos, to_pos) values (10, 1, 1, 0, null), (20, 2, 2, 0, null)").run();
  span("e1", "GET", 10);
  span("e2", "PUT", 20);
  const r = rangeEntities({ history, store, root: "/work/range-source" }, { from: 0, to: 2 });
  assert.deepEqual(r.b.map((e) => [e.label, e.source]), [["GET /docs", "code"], ["PUT /docs", "openapi"]]);
  history.close();
  store.close();
});

// @req ARCH-38
test("the files a commit changed are listed with numbers compared as numbers, so V2 comes before V10 as the migrations apply", () => {
  const history = openHistory("/work/range-files", { path: null, filler: true })!.db;
  const store = openStore(":memory:");
  for (let pos = 0; pos <= 2; pos++) history.prepare("insert into commits_pos (pos, sha, at, subject) values (?, ?, ?, ?)").run(pos, String(pos).repeat(40), pos, `feat: ${pos}`);
  const paths = ["db/migration/V10__drop.sql", "db/migration/V2__add.sql", "db/migration/V1__init.sql", "db/migration/V9__fix.sql"];
  paths.forEach((p, i) => {
    history.prepare("insert into paths (id, path) values (?, ?)").run(i + 1, p);
    history.prepare("insert into blobs (id, oid, size, available) values (?, ?, 10, 'read')").run(i + 1, `b${i}`);
    history.prepare("insert into lineages (id, born_pos) values (?, ?)").run(i + 10, i === 2 ? 0 : 1);
    history.prepare("insert into file_spans (lineage, path_id, blob_id, from_pos, to_pos) values (?, ?, ?, ?, null)").run(i + 10, i + 1, i + 1, i === 2 ? 0 : 1);
  });
  const r = rangeFiles({ history, store, root: "/work/range-files" }, { from: 0, to: 2 });
  assert.deepEqual(r.changed.map((c) => c.path), ["db/migration/V2__add.sql", "db/migration/V9__fix.sql", "db/migration/V10__drop.sql"]);
  history.close();
  store.close();
});
