// Entity graphs (ARCH-39, plan §5 "Entities are graphs too"; src/analyze/history/graph.ts): from what a commit (or a range
// at its playhead) holds, the ER graph (tables, their column counts and foreign keys), endpoint → handler module → … →
// table (the import graph giving the middle hops) and Layers by role (one band per role, an aggregate's members under
// its root), each node with its change and each edge ghosted when it isn't there at the playhead. Pure builders first,
// then Now's reader (the main store) and History's (entity_spans and, per blob, the scan pass's tables and roles).
import assert from "node:assert/strict";
import { test } from "node:test";
import { blobHash, type CodeSource, scanCode } from "../src/collect/codescan.ts";
import { nowGraphFacts } from "../src/analyze/code/now-graph.ts";
import { type EndpointIn, entityGraphs, type GraphFacts, ROLE_BANDS, type TableIn, type TypeIn } from "../src/analyze/history/graph.ts";
import { historyGraphFacts } from "../src/analyze/history/graph-read.ts";
import { openHistory } from "../src/core/history.ts";
import { openStore } from "../src/core/store.ts";
import { typeRoles } from "../src/analyze/code/map-entities.ts";
import { historyFill } from "../src/collect/filler.ts";
import { answer, project, refreshSdlc } from "../src/surfaces/api.ts";
import { closeHistories } from "../src/surfaces/evolution.ts";
import { HOUR, Repo } from "./sdlc-helpers.ts";

const T = (key: string, columns: number, fks: [string, boolean][] = [], change?: TableIn["change"]): TableIn => ({ key: `db:sql:db.${key}`, name: key, eid: `t-${key}`, columns, fks: fks.map(([eid, there]) => ({ eid: `t-${eid}`, there })), ...(change ? { change } : {}) });
const E = (label: string, file: string | null, change?: EndpointIn["change"]): EndpointIn => ({ key: `api:${label}`, label, file, ...(change ? { change } : {}) });
const Ty = (path: string, name: string, role: string, opts: { likely?: boolean; change?: TypeIn["change"] } = {}): TypeIn => ({ id: `${path}#${name}`, name, path, role, likely: !!opts.likely, ...(opts.change ? { change: opts.change } : {}) });
const facts = (f: Partial<GraphFacts>): GraphFacts => ({ tables: [], endpoints: [], types: [], imports: [], named: [], files: [], ...f });
const edges = (g: { edges: { from: string; to: string; weight: number; rel: string; ghost?: true }[] }) => g.edges.map((e) => `${e.from} ${e.rel} ${e.to}${e.ghost ? " (ghost)" : ""}`);

// @req ARCH-39
test("the ER graph: every table with its column count and change, an edge to each table one of its foreign keys references (ghosted when not there at the playhead), a target no table has left out", () => {
  const g = entityGraphs(facts({
    tables: [T("invoices", 3, [["customers", true], ["nowhere", true]]), T("customers", 1), T("refunds", 2, [["invoices", false]], "later"), T("payments", 2, [["invoices", true], ["invoices", false]], "removed"), T("notes", 1, [["payments", true]])],
  })).db;
  assert.deepEqual(g.nodes.map((n) => [n.path, n.name, n.kind, n.about, n.change ?? null]), [
    ["db:sql:db.customers", "customers", "table", "table, 1 column", null],
    ["db:sql:db.invoices", "invoices", "table", "table, 3 columns", null],
    ["db:sql:db.notes", "notes", "table", "table, 1 column", null],
    ["db:sql:db.payments", "payments", "table", "table, 2 columns", "removed"],
    ["db:sql:db.refunds", "refunds", "table", "table, 2 columns", "later"],
  ], "by key");
  assert.deepEqual(edges(g), [
    "db:sql:db.invoices references db:sql:db.customers",
    "db:sql:db.notes references db:sql:db.payments (ghost)",
    "db:sql:db.payments references db:sql:db.invoices (ghost)",
    "db:sql:db.refunds references db:sql:db.invoices (ghost)",
  ], "a removed table's foreign keys aren't there at the playhead, whatever its last span said, nor one to it; one there in some span of a table there is live");
  assert.equal(g.bands, undefined);
});

// @req ARCH-39
test("the api graph: each endpoint to the module declaring its route, a module to each module it imports on a path to a table, a module to each table it names (by name, any case, every namespace's); modules that reach no table are left out", () => {
  const g = entityGraphs(facts({
    tables: [T("invoices", 3), T("customers", 2), { ...T("invoices", 1), key: "db:prisma:app.invoices", eid: "t-p" }, T("audit_log", 2)],
    endpoints: [E("GET /invoices", "src/server/invoices.ts"), E("GET /audit", "src/server/audit.ts", "removed"), E("GET /pets", null)],
    imports: [
      { from: "src/server/invoices.ts", to: "src/billing/service.ts", there: true },
      { from: "src/billing/service.ts", to: "src/billing/repo.ts", there: true },
      { from: "src/billing/service.ts", to: "src/billing/money.ts", there: true },
      { from: "src/billing/repo.ts", to: "src/db.ts", there: true },
      { from: "src/server/audit.ts", to: "src/audit/repo.ts", there: false },
      { from: "src/unrelated.ts", to: "src/billing/repo.ts", there: true },
    ],
    named: [
      { file: "src/billing/repo.ts", table: "invoices", there: true }, { file: "src/billing/repo.ts", table: "CUSTOMERS", there: true }, { file: "src/billing/repo.ts", table: "ghosts", there: true },
      { file: "src/audit/repo.ts", table: "audit_log", there: true }, { file: "src/unrelated.ts", table: "invoices", there: true },
    ],
  })).api;
  assert.deepEqual(g.nodes.map((n) => [n.path, n.kind, n.about, n.change ?? null]), [
    ["api:GET /audit", "endpoint", "endpoint", "removed"],
    ["api:GET /invoices", "endpoint", "endpoint", null],
    ["api:GET /pets", "endpoint", "endpoint", null],
    ["db:prisma:app.invoices", "table", "table, 1 column", null],
    ["db:sql:db.audit_log", "table", "table, 2 columns", null],
    ["db:sql:db.customers", "table", "table, 2 columns", null],
    ["db:sql:db.invoices", "table", "table, 3 columns", null],
    ["src/audit/repo.ts", "module", "module", null],
    ["src/billing/repo.ts", "module", "module", null],
    ["src/billing/service.ts", "module", "module", null],
    ["src/server/audit.ts", "module", "module", null],
    ["src/server/invoices.ts", "module", "module", null],
  ], "src/db.ts and money.ts reach no table; src/unrelated.ts no endpoint reaches; an OpenAPI-only endpoint has no handler");
  assert.deepEqual(edges(g), [
    "api:GET /audit handled src/server/audit.ts (ghost)",
    "api:GET /invoices handled src/server/invoices.ts",
    "src/audit/repo.ts names db:sql:db.audit_log",
    "src/billing/repo.ts names db:prisma:app.invoices",
    "src/billing/repo.ts names db:sql:db.customers",
    "src/billing/repo.ts names db:sql:db.invoices",
    "src/billing/service.ts imports src/billing/repo.ts",
    "src/server/audit.ts imports src/audit/repo.ts (ghost)",
    "src/server/invoices.ts imports src/billing/service.ts",
  ]);
  assert.deepEqual(g.nodes.find((n) => n.path === "src/billing/repo.ts")!.name, "src/billing/repo.ts");
});

// @req ARCH-39
test("Layers by role: one band per role there is, in order; edges through the import graph to the first typed files, an endpoint's from its module, a type's tables from its file and the untyped files it reaches; an aggregate's members (its folder's entities and value objects) after it", () => {
  const types = [
    Ty("src/other/thing.ts", "Thing", "entity"),
    Ty("src/billing/service.ts", "InvoiceService", "application-service"),
    Ty("src/billing/refund.ts", "RefundService", "application-service", { change: "later" }),
    Ty("src/billing/invoice.ts", "Invoice", "aggregate-root"),
    Ty("src/billing/line.ts", "LineItem", "entity"),
    Ty("src/billing/money.ts", "Money", "value-object", { likely: true }),
    Ty("src/billing/repo.ts", "InvoiceRepository", "repository"),
  ];
  const f = facts({
    tables: [T("invoices", 3), T("customers", 2), T("unused", 1)],
    endpoints: [E("GET /invoices", "src/server/invoices.ts"), E("GET /health", "src/server/health.ts"), E("GET /pets", null)],
    types,
    imports: [
      { from: "src/server/invoices.ts", to: "src/billing/service.ts", there: true },
      { from: "src/billing/service.ts", to: "src/billing/invoice.ts", there: true },
      { from: "src/billing/service.ts", to: "src/lib/helper.ts", there: true },
      { from: "src/lib/helper.ts", to: "src/billing/repo.ts", there: false },
      { from: "src/lib/helper.ts", to: "src/billing/service.ts", there: true },
      { from: "src/billing/invoice.ts", to: "src/billing/line.ts", there: true },
      { from: "src/billing/refund.ts", to: "src/billing/repo.ts", there: true },
    ],
    named: [{ file: "src/billing/repo.ts", table: "invoices", there: true }, { file: "src/db/raw.ts", table: "customers", there: true }],
  });
  f.imports.push({ from: "src/billing/repo.ts", to: "src/db/raw.ts", there: true });
  const g = entityGraphs(f).roles;
  assert.deepEqual(ROLE_BANDS.map((b) => b.label), ["Endpoints", "Application services", "Domain services", "Aggregates, entities and value objects", "Repositories", "Tables"]);
  assert.deepEqual(g.bands, ["Endpoints", "Application services", "Aggregates, entities and value objects", "Repositories", "Tables"], "no domain service: its band is left out");
  assert.deepEqual(g.nodes.map((n) => [n.path, n.band, n.about]), [
    ["api:GET /invoices", 0, "endpoint"],
    ["src/billing/refund.ts#RefundService", 1, "application service"],
    ["src/billing/service.ts#InvoiceService", 1, "application service"],
    ["src/billing/invoice.ts#Invoice", 2, "aggregate root"],
    ["src/billing/line.ts#LineItem", 2, "entity, in the Invoice aggregate"],
    ["src/billing/money.ts#Money", 2, "value object (likely), in the Invoice aggregate"],
    ["src/other/thing.ts#Thing", 2, "entity"],
    ["src/billing/repo.ts#InvoiceRepository", 3, "repository"],
    ["db:sql:db.customers", 4, "table, 2 columns"],
    ["db:sql:db.invoices", 4, "table, 3 columns"],
  ], "by band, a band's types by path and name, a root's members right after it; GET /health reaches no type, GET /pets has no module; a table no type reaches is left out");
  const inv = g.nodes.find((n) => n.path === "src/billing/invoice.ts#Invoice")!;
  assert.deepEqual([inv.members, inv.name, inv.link], [["LineItem", "Money"], "Invoice", "src/billing/invoice.ts"]);
  assert.equal(g.nodes.find((n) => n.path === "src/billing/line.ts#LineItem")!.group, "src/billing/invoice.ts#Invoice");
  assert.equal(g.nodes.find((n) => n.path === "src/billing/refund.ts#RefundService")!.change, "later");
  assert.deepEqual(edges(g), [
    "api:GET /invoices uses src/billing/service.ts#InvoiceService",
    "src/billing/invoice.ts#Invoice uses src/billing/line.ts#LineItem",
    "src/billing/refund.ts#RefundService uses src/billing/repo.ts#InvoiceRepository (ghost)",
    "src/billing/repo.ts#InvoiceRepository names db:sql:db.customers",
    "src/billing/repo.ts#InvoiceRepository names db:sql:db.invoices",
    "src/billing/service.ts#InvoiceService uses src/billing/invoice.ts#Invoice",
    "src/billing/service.ts#InvoiceService uses src/billing/repo.ts#InvoiceRepository (ghost)",
  ], "through an untyped helper; a type not there at the playhead has its edges ghosted, as has a path through an import that isn't");
});

// @req ARCH-39
test("the api graph's modules carry their file's change at the playhead as the Map's files do: added or changed solid, removed a ghost, not yet added dotted; an unchanged module none", () => {
  const g = entityGraphs(facts({
    tables: [T("invoices", 3)],
    endpoints: [E("GET /invoices", "src/server/invoices.ts"), E("GET /old", "src/server/old.ts", "removed")],
    imports: [
      { from: "src/server/invoices.ts", to: "src/billing/service.ts", there: true },
      { from: "src/server/invoices.ts", to: "src/billing/later.ts", there: false },
      { from: "src/billing/service.ts", to: "src/billing/repo.ts", there: true },
      { from: "src/billing/later.ts", to: "src/billing/repo.ts", there: false },
      { from: "src/server/old.ts", to: "src/billing/repo.ts", there: false },
    ],
    named: [{ file: "src/billing/repo.ts", table: "invoices", there: true }],
    files: [{ path: "src/billing/service.ts", change: "added" }, { path: "src/billing/repo.ts", change: "modified" }, { path: "src/server/old.ts", change: "removed" }, { path: "src/billing/later.ts", change: "later" }, { path: "src/unrelated.ts", change: "added" }],
  })).api;
  assert.deepEqual(g.nodes.filter((n) => n.kind === "module").map((n) => [n.path, n.change ?? null]), [
    ["src/billing/later.ts", "later"],
    ["src/billing/repo.ts", "modified"],
    ["src/billing/service.ts", "added"],
    ["src/server/invoices.ts", null],
    ["src/server/old.ts", "removed"],
  ]);
});

// @req ARCH-39
test("no facts, no graphs: every graph empty, and Layers by role without bands", () => {
  const g = entityGraphs(facts({}));
  assert.deepEqual(g, { db: { nodes: [], edges: [] }, api: { nodes: [], edges: [] }, roles: { nodes: [], edges: [], bands: [] } });
});

/** An in-memory project for codescan. */
const source = (files: Record<string, string>): CodeSource => ({
  list: () => Object.keys(files).map((path) => ({ path, blob: blobHash(Buffer.from(files[path]!)) })),
  read: (path) => ({ size: files[path]!.length, bytes: Buffer.from(files[path]!) }),
});

// @req ARCH-39
test("Now's facts from the main store: tables with their column counts and foreign keys, endpoints by key with the module declaring their route (an OpenAPI twin none), roles from type rows, the resolved internal imports and each file's tables", () => {
  const db = openStore(":memory:");
  scanCode(db, "/x", {
    source: source({
      "src/app.ts": 'import express from "express";\nimport { InvoiceRepository } from "./repo.ts";\nconst app = express();\napp.get("/invoices", list);\nfunction list(req, res) {\n  res.json(new InvoiceRepository().all());\n}\nexport default app;\n',
      "src/repo.ts": 'import fs from "node:fs";\nexport class InvoiceRepository extends Repository {\n  all() {\n    return q("SELECT * FROM invoices");\n  }\n}\nexport class Helper {\n  run() {\n    return 1;\n  }\n}\n',
      "openapi.yaml": "openapi: 3.0.0\npaths:\n  /invoices:\n    get:\n      responses: {}\n  /pets:\n    get:\n      responses: {}\n",
      "db/1.sql": "CREATE TABLE customers (id integer primary key);\nCREATE TABLE invoices (id integer primary key, customer_id integer REFERENCES customers (id));\n",
    }),
    now: () => 0, generated: () => false, roles: {},
  });
  const f = nowGraphFacts(db);
  const inv = f.tables.find((t) => t.name === "invoices")!;
  const cus = f.tables.find((t) => t.name === "customers")!;
  assert.deepEqual([inv.key, inv.columns, inv.fks], ["db:sql:db.invoices", 2, [{ eid: cus.eid, there: true }]]);
  assert.deepEqual(f.endpoints, [{ key: "api:GET /invoices", label: "GET /invoices", file: "src/app.ts" }, { key: "api:GET /pets", label: "GET /pets", file: null }], "the code endpoint's module, its OpenAPI twin one endpoint; an OpenAPI operation alone has none");
  assert.deepEqual(f.types, [{ id: "src/repo.ts#InvoiceRepository", name: "InvoiceRepository", path: "src/repo.ts", role: "repository", likely: false }], "a type with no role is none");
  assert.deepEqual(f.imports, [{ from: "src/app.ts", to: "src/repo.ts", there: true }], "internal and resolved only");
  assert.deepEqual(f.named, [{ file: "src/repo.ts", table: "invoices", there: true }]);
  assert.deepEqual(f.files, [], "in Now nothing has a change");
  const api = entityGraphs(f).api;
  assert.deepEqual(edges(api), ["api:GET /invoices handled src/app.ts", "src/app.ts imports src/repo.ts", "src/repo.ts names db:sql:db.invoices"]);
});

// @req ARCH-39
test("History's facts at the playhead of (A, B]: the range's tables, endpoints and roles each once with its change, foreign keys and imports there or not, a file's tables and roles read per blob of its spans, each file by its latest path in the range", () => {
  const h = openHistory("/work/graph-read", { path: null, filler: true }).db;
  const path = (p: string) => (h.prepare("insert into paths (path) values (?) on conflict (path) do update set path = excluded.path returning id").get(p) as { id: number }).id;
  const blob = (oid: string) => (h.prepare("insert into blobs (oid, size, available) values (?, 10, 'read') returning id").get(oid) as { id: number }).id;
  const file = (lineage: number, p: string, b: number, from: number, to: number | null) => h.prepare("insert into file_spans (lineage, path_id, blob_id, from_pos, to_pos) values (?, ?, ?, ?, ?)").run(lineage, path(p), b, from, to);
  const out = (b: number, id: string, payload: unknown) => h.prepare("insert into detector_out (blob_id, detector_id, detector_version, path_class, payload) values (?, ?, 1, 'typescript', ?)").run(b, id, JSON.stringify(payload));
  const span = (kind: string, eid: string, attrs: Record<string, unknown>, from: number, to: number | null, owner: number | null = null) =>
    h.prepare("insert into entity_spans (kind, eid, owner_lineage, attrs_json, from_pos, to_pos) values (?, ?, ?, ?, ?, ?)").run(kind, eid, owner, JSON.stringify(attrs), from, to);
  for (let p = 0; p <= 5; p++) h.prepare("insert into commits_pos (pos, sha, at) values (?, ?, ?)").run(p, `s${p}`, p);
  // Lineage 1: the route's module, renamed at 3 (lineage 2 continues it). Lineage 3: a repository whose second blob (from 4) names line_items too.
  const [app1, repo1, repo2, svc] = [blob("a1"), blob("r1"), blob("r2"), blob("s1")];
  file(1, "src/old-app.ts", app1, 0, 3);
  file(2, "src/app.ts", app1, 3, null);
  h.prepare("insert into renames (pos, from_lineage, to_lineage, score) values (3, 1, 2, 100)").run();
  file(3, "src/repo.ts", repo1, 0, 4);
  file(3, "src/repo.ts", repo2, 4, null);
  file(4, "src/refunds.ts", svc, 4, null);
  // Lineage 5: a file removed at 2.
  file(5, "src/gone.ts", blob("g1"), 0, 2);
  out(repo1, "tables", { tables: ["invoices"] });
  out(repo2, "tables", { tables: ["invoices", "line_items"] });
  out(repo1, "roles", { roles: [{ role: "repository", symbol: "InvoiceRepository", kind: "class", confidence: "medium", signal: "Repository" }] });
  out(repo2, "roles", { roles: [{ role: "repository", symbol: "InvoiceRepository", kind: "class", confidence: "medium", signal: "Repository" }] });
  out(svc, "roles", { roles: [{ role: "application-service", symbol: "RefundService", kind: "class", confidence: "medium", signal: "ApplicationService" }] });
  out(app1, "roles", { roles: [] });
  h.prepare("insert into edge_spans (src, dst, from_pos, to_pos) values (1, 3, 0, 1), (1, 3, 1, null), (4, 3, 4, null)").run();
  // GET /invoices's eid changed (its handler moved): the first gone at 2, the second there; a third gone too. The one there at C is kept, in any order.
  span("endpoint", "e0", { method: "GET", template: "/invoices", handler: null, paths: ["/invoices"] }, 0, 2, 1);
  span("endpoint", "e1", { method: "GET", template: "/invoices", handler: null, paths: ["/invoices"] }, 2, null, 1);
  span("endpoint", "e9", { method: "GET", template: "/invoices", handler: null, paths: ["/invoices"] }, 0, 1, 1);
  span("endpoint", "e2", { method: "GET", template: "/audit", handler: null, paths: ["/audit"] }, 0, 2, 1);
  span("table", "t-inv", { key: "sql:db.invoices", name: "invoices", fks: ["t-cus"], indexes: [] }, 0, null);
  span("table", "t-cus", { key: "sql:db.customers", name: "customers", fks: [], indexes: [] }, 0, null);
  span("table", "t-line", { key: "sql:db.line_items", name: "line_items", fks: ["t-inv"], indexes: [] }, 4, null);
  span("table", "t-line", { key: "sql:db.line_items", name: "line_items", fks: [], indexes: [] }, 0, 4);
  span("table", "t-pay", { key: "sql:db.payments", name: "payments", fks: ["t-inv"], indexes: [] }, 0, 2);
  span("column", "c4", { key: "sql:db.payments.id", name: "id", type: "integer" }, 0, 2);
  span("table", "t-x", { name: "no key" }, 0, null);
  span("column", "c1", { key: "sql:db.invoices.id", name: "id", type: "integer" }, 0, null);
  span("column", "c2", { key: "sql:db.invoices.total", name: "total", type: "integer" }, 0, 2);
  span("column", "c3", { key: "sql:db.line_items.id", name: "id", type: "integer" }, 0, null);
  const at2 = historyGraphFacts(h, { from: 1, to: 5, at: 2 }, {});
  assert.deepEqual(at2.tables.map((t) => [t.name, t.columns, t.fks, t.change ?? null]), [
    ["customers", 0, [], null],
    ["invoices", 1, [{ eid: "t-cus", there: true }], null],
    ["line_items", 1, [{ eid: "t-inv", there: false }], null],
    ["payments", 1, [{ eid: "t-inv", there: false }], "removed"],
  ], "a column ended at 2 isn't counted there; line_items' foreign key comes at 4: not there at 2; payments, gone at 2, by its last span; a row without its key is none");
  assert.deepEqual(at2.endpoints, [{ key: "api:GET /audit", label: "GET /audit", file: "src/app.ts", change: "removed" }, { key: "api:GET /invoices", label: "GET /invoices", file: "src/app.ts" }], "its module by its latest path in the range, so a rename moves nothing");
  assert.deepEqual(at2.imports, [{ from: "src/app.ts", to: "src/repo.ts", there: true }, { from: "src/refunds.ts", to: "src/repo.ts", there: false }]);
  assert.deepEqual(at2.named, [{ file: "src/repo.ts", table: "invoices", there: true }, { file: "src/repo.ts", table: "line_items", there: false }]);
  assert.deepEqual(at2.types, [{ id: "src/refunds.ts#RefundService", name: "RefundService", path: "src/refunds.ts", role: "application-service", likely: false, change: "later" }, { id: "src/repo.ts#InvoiceRepository", name: "InvoiceRepository", path: "src/repo.ts", role: "repository", likely: false }]);
  assert.deepEqual(at2.files, [{ path: "src/gone.ts", change: "removed" }, { path: "src/refunds.ts", change: "later" }], "each file's change, by its latest path: the renamed module with the same bytes is no change");
  const at5 = historyGraphFacts(h, { from: 1, to: 5, at: 5 }, {});
  assert.deepEqual(at5.files, [{ path: "src/gone.ts", change: "removed" }, { path: "src/refunds.ts", change: "added" }, { path: "src/repo.ts", change: "modified" }]);
  assert.deepEqual(at5.types.map((t) => [t.id, t.change ?? null]), [["src/refunds.ts#RefundService", "added"], ["src/repo.ts#InvoiceRepository", null]]);
  assert.deepEqual(at5.named.map((n) => n.there), [true, true]);
  assert.equal(at5.tables.find((t) => t.name === "line_items")!.change, "modified", "its attrs differ from A's");
});

// @req ARCH-39 CODE-30 CODE-29
test("History's roles at query time, as Now's: convention roles from each blob's stored read under each span's own path (so a move into repositories/ gives its role from then), likely; wit.json's roles by <path>#<name> or name over the types a file declares; none from a file's stored roles or L read in test code, nor from a read under another key", () => {
  const h = openHistory("/work/graph-roles", { path: null, filler: true }).db;
  const path = (p: string) => (h.prepare("insert into paths (path) values (?) on conflict (path) do update set path = excluded.path returning id").get(p) as { id: number }).id;
  const blob = (oid: string) => (h.prepare("insert into blobs (oid, size, available) values (?, 10, 'read') returning id").get(oid) as { id: number }).id;
  const file = (lineage: number, p: string, b: number, from: number, to: number | null) => h.prepare("insert into file_spans (lineage, path_id, blob_id, from_pos, to_pos) values (?, ?, ?, ?, ?)").run(lineage, path(p), b, from, to);
  const out = (b: number, id: string, payload: unknown, key = "typescript") => h.prepare("insert into detector_out (blob_id, detector_id, detector_version, path_class, payload) values (?, ?, 1, ?, ?)").run(b, id, key, JSON.stringify(payload));
  const decl = (name: string) => ({ name, kind: "class", line: 1, valueLike: false });
  for (let p = 0; p <= 4; p++) h.prepare("insert into commits_pos (pos, sha, at) values (?, ?, ?)").run(p, `s${p}`, p);
  // Lineage 1, src/misc/Store.ts, moves to src/repositories/Store.ts at 2 (lineage 2), its bytes the same.
  const store = blob("st");
  file(1, "src/misc/Store.ts", store, 0, 2);
  file(2, "src/repositories/Store.ts", store, 2, null);
  h.prepare("insert into renames (pos, from_lineage, to_lineage, score) values (2, 1, 2, 100)").run();
  out(store, "roles-likely", { http: false, decls: [decl("OrderStore")] });
  // Test code: a fake whose stored base-type role and L read count for nothing; its I read's class is still the file's.
  const fake = blob("fk");
  file(3, "src/fakes/UserRepository.ts", fake, 0, null);
  out(fake, "roles", { roles: [{ role: "repository", symbol: "UserRepository", kind: "class", confidence: "medium", signal: "Repository" }] });
  out(fake, "solid-l", { types: [{ name: "FakeLedger", kind: "class", bases: [], line: 1, members: [] }] });
  out(fake, "solid-i", { types: { interfaces: [], classes: [{ name: "FakeClock", line: 2, bases: [], members: [], skip: true }] } });
  // wit.json's roles: by name over an I read's class, by path over an L read's type; the solid-i read alone doesn't declare a memberless interface (Tagged), so wit.json names it to no effect (it matters where the solid-l types are dropped, as in test folders).
  const billing = blob("bl");
  file(4, "src/billing/Pricing.ts", billing, 0, null);
  out(billing, "solid-i", { types: { interfaces: [{ name: "Rates", members: ["get"], abstract: [], extends: [] }, { name: "Tagged", members: [], abstract: [], extends: [] }], classes: [{ name: "Pricing", line: 1, bases: [], members: [], skip: false }] } });
  out(billing, "solid-l", { types: [{ name: "Ledger", kind: "class", bases: [], line: 3, members: [] }] });
  // A read stored under another key (the bytes once at a .js path) isn't this .ts file's; a test file has no types at all.
  const other = blob("ot");
  file(5, "src/repositories/Other.ts", other, 0, null);
  out(other, "roles-likely", { http: false, decls: [decl("OtherStore")] }, "javascript");
  const spec = blob("sp");
  file(6, "src/repositories/store.spec.ts", spec, 0, null);
  out(spec, "solid-i", { types: { interfaces: [], classes: [{ name: "Pricing", line: 1, bases: [], members: [], skip: true }] } });
  const set = { Pricing: "domain-service", "src/billing/Pricing.ts#Ledger": "entity", FakeLedger: "entity", FakeClock: "value-object", Tagged: "value-object" };
  const at = (C: number) => historyGraphFacts(h, { from: 0, to: 4, at: C }, set).types.map((t) => `${t.id} ${t.role}${t.likely ? " (likely)" : ""}${t.change ? ` ${t.change}` : ""}`);
  assert.deepEqual(at(1), [
    "src/billing/Pricing.ts#Ledger entity",
    "src/billing/Pricing.ts#Pricing domain-service",
    "src/fakes/UserRepository.ts#FakeClock value-object",
    "src/repositories/Store.ts#OrderStore repository (likely) later",
  ], "before the move, src/misc/ gives OrderStore no role: not there yet at 1");
  assert.deepEqual(at(3).at(-1), "src/repositories/Store.ts#OrderStore repository (likely) added", "from 2 its span's path is under repositories/");
  assert.deepEqual(historyGraphFacts(h, { from: 0, to: 4, at: 4 }, {}).types.map((t) => t.id), ["src/repositories/Store.ts#OrderStore"], "no wit.json roles: the convention's alone");
});

type Graph = { nodes: { path: string; about: string; kind: string; change?: string }[]; edges: { ghost?: true }[]; bands?: string[] };
const T0 = Date.UTC(2026, 3, 1);

// @req ARCH-39 ARCH-37 CODE-29 CODE-30
test("Layers by role in History equals Now's at HEAD: a convention-only role (a class moved into repositories/ with no base type, likely), a base type's, none in test code, and wit.json's roles by name and by path; a change to wit.json's roles is History's next answer too; L3's roles (code_entities' type rows) are the same", async () => {
  const r = new Repo();
  const wit = (roles: Record<string, string>) => JSON.stringify({ roles });
  const cls = (name: string, method: string) => `export class ${name} {\n  ${method}() {\n    return 1;\n  }\n}\n`;
  r.commit("feat: start", { ".claude/wit.json": wit({ Pricing: "domain-service", "src/billing/ledger.ts#Ledger": "entity" }), "src/misc/store.ts": cls("OrderStore", "find") }, T0);
  r.git("rm", "-q", "src/misc/store.ts");
  r.commit("refactor: the store is a repository", { "src/repositories/store.ts": cls("OrderStore", "find"), "src/app.ts": 'import { OrderStore } from "./repositories/store";\nexport const s = new OrderStore();\n' }, T0 + HOUR);
  r.commit("feat: billing", {
    "src/billing/pricing.ts": cls("Pricing", "price"),
    "src/billing/ledger.ts": cls("Ledger", "post"),
    "src/billing/invoices.ts": "import { Repository } from 'typeorm';\nexport class InvoiceStore extends Repository<Invoice> {\n  all() {\n    return [];\n  }\n}\n",
    "src/fakes/users.ts": "import { Repository } from 'typeorm';\nexport class UserStore extends Repository<User> {\n  all() {\n    return [];\n  }\n}\n",
  }, T0 + 2 * HOUR);
  const p = project(r.root, { db: ":memory:" });
  scanCode(p.db, p.root, { generated: () => false });
  refreshSdlc(p, Date.now(), 0);
  const ask = (name: string, args: Record<string, unknown> = {}) => answer(name, args, { root: p.root, sdlcMinMs: 0 }) as { map: { graphs: { roles: Graph } } };
  ask("wit_evolution");
  await historyFill(p.root);
  closeHistories();
  const strip = (g: Graph) => ({ ...g, nodes: g.nodes.map(({ change: _, ...n }) => n), edges: g.edges.map(({ ghost: _, ...e }) => e) });
  const parity = () => {
    const then = ask("wit_evolution_page", { detail: "map" }).map.graphs.roles;
    assert.deepEqual(strip(then), strip(entityGraphs(nowGraphFacts(p.db)).roles));
    // L3 draws HEAD's symbols in Now and History alike, each method with its type's role from code_entities' type rows: the role layers' words.
    const words: Record<string, string> = { repository: "repository", entity: "entity", "domain-service": "domain service", "application-service": "application service" };
    for (const n of then.nodes.filter((x) => x.kind === "type")) {
      const [path, name] = n.path.split("#") as [string, string];
      const role = typeRoles(p.db, path).get(name)!;
      assert.equal(n.about, `${words[role.role]}${role.confidence === "likely" ? " (likely)" : ""}`, n.path);
    }
    return then.nodes.filter((x) => x.kind === "type").map((x) => `${x.path} ${x.about}`);
  };
  assert.deepEqual(parity(), [
    "src/billing/pricing.ts#Pricing domain service",
    "src/billing/ledger.ts#Ledger entity",
    "src/billing/invoices.ts#InvoiceStore repository",
    "src/repositories/store.ts#OrderStore repository (likely)",
  ], "the fake in test code has no role");
  // wit.json's roles changed (the current config, uncommitted): Now's rows are rescanned, and History's next answer reads them.
  r.write(".claude/wit.json", wit({ Pricing: "application-service" }));
  scanCode(p.db, p.root, { generated: () => false });
  assert.deepEqual(parity(), [
    "src/billing/pricing.ts#Pricing application service",
    "src/billing/invoices.ts#InvoiceStore repository",
    "src/repositories/store.ts#OrderStore repository (likely)",
  ]);
  closeHistories();
});
