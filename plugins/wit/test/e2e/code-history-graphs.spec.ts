/**
 * Entity graphs (ARCH-39) in headless Chrome, on a small seed: two Express apps (GET and POST /invoices in one, GET /audit
 * in the other, which loses its route in c3) whose handlers reach a repository through an application service, the
 * repository naming its tables in SQL; plain SQL migrations making customers, invoices (a foreign key to customers),
 * payments (to invoices, dropped in c3) and audit_log, then line_items (c2) and refunds (c4), each referencing invoices;
 * and DDD roles from base types (an application service, an aggregate root with an entity and a value object beside it,
 * repositories; another application service in c4). Dependencies and Matrix take `focus=db:` (an ER graph: tables with
 * their column counts and foreign keys) and `focus=api:` (endpoint → handler module → … → table, the import graph giving
 * the middle hops); Dependencies' Layers by role draws one band per role, an aggregate's members under its root; in
 * History each draws the range's union in one pinned layout, an edge not there at the playhead ghosted and each node
 * with its change stroke; "Which tables does endpoint X reach?" takes at most 3 actions; axe is clean in every design.
 *
 * Run: npm run build && npx playwright test code-history-graphs.spec
 */
import assert from "node:assert/strict";
import { PARADIGMS } from "../../web/src/paradigms/index.js";
import { entityStates, scenario } from "../sim/scenario-types.ts";
import { DAY, NOW } from "../sim/time.ts";
import { axe, openPage, settle, uiTest, type Page } from "./fixtures.ts";
import { nowAt, SHAS, seedScenario, task } from "./history.ts";

/** An Express app serving `routes` ([method, path, handler, body]) whose handlers use `use` (imported from `from`). */
const app = (use: string, from: string, routes: [string, string, string, string][]) =>
  `import express from "express";\nimport { ${use} } from "${from}";\nconst app = express();\n${routes.map(([m, p, h]) => `app.${m}("${p}", ${h});`).join("\n")}\n${routes.map(([, , h, body]) => `function ${h}(req, res) {\n  res.json(${body});\n}`).join("\n")}\nexport default app;\n`;
const INVOICES = app("InvoiceService", "../billing/invoice-service.ts", [["get", "/invoices", "listInvoices", "new InvoiceService().list()"], ["post", "/invoices", "createInvoice", "new InvoiceService().create()"]]);
const AUDIT = (routes: boolean) => app("AuditRepository", "../audit/audit-repository.ts", routes ? [["get", "/audit", "listAudit", "new AuditRepository().all()"]] : []);
const SERVICE = 'import { Invoice } from "./invoice.ts";\nimport { InvoiceRepository } from "./invoice-repository.ts";\nexport class InvoiceService extends ApplicationService {\n  list() {\n    return new InvoiceRepository().all();\n  }\n  create() {\n    return new InvoiceRepository().save(new Invoice());\n  }\n}\n';
const INVOICE = 'import { LineItem } from "./line-item.ts";\nimport { Money } from "./money.ts";\nexport class Invoice extends AggregateRoot {\n  lines(): LineItem[] {\n    return [];\n  }\n  total(): Money {\n    return new Money();\n  }\n}\n';
const LINE = "export class LineItem extends Entity {\n  qty() {\n    return 1;\n  }\n}\n";
const MONEY = "export class Money extends ValueObject {\n  amount() {\n    return 0;\n  }\n}\n";
const REPO = (lines: boolean) =>
  `import { db } from "../db.ts";\nexport class InvoiceRepository extends Repository {\n  all() {\n    return db.query("SELECT * FROM invoices JOIN customers ON customers.id = invoices.customer_id");\n  }\n  save(invoice) {\n    return db.query("INSERT INTO invoices (total) VALUES (1)");\n  }\n${lines ? '  lines() {\n    return db.query("SELECT * FROM line_items");\n  }\n' : ""}}\n`;
const AUDIT_REPO = 'import { db } from "../db.ts";\nexport class AuditRepository extends Repository {\n  all() {\n    return db.query("SELECT * FROM audit_log");\n  }\n}\n';
const DB = "export const db = {\n  query(sql: string) {\n    return sql;\n  },\n};\n";
const REFUNDS = "export class RefundService extends ApplicationService {\n  refund() {\n    return 1;\n  }\n}\n";
const INIT = [
  "CREATE TABLE customers (id integer primary key, name text);",
  "CREATE TABLE invoices (id integer primary key, customer_id integer REFERENCES customers (id), total integer);",
  "CREATE TABLE payments (id integer primary key, invoice_id integer REFERENCES invoices (id));",
  "CREATE TABLE audit_log (id integer primary key, at text);",
].join("\n");

const table = (id: string, name: string, fks: string[] = []) => ({ id, kind: "table", name, attrs: { fks } });
const endpoint = (id: string, name: string, reaches: string[]) => ({ id, kind: "endpoint", name, attrs: { handler: name.includes("audit") ? "src/server/audit.ts" : "src/server/invoices.ts", reaches } });
const graphs = scenario({
  name: "graphs",
  steps: [
    {
      id: "c0", at: NOW - 5 * DAY, msg: "feat: invoices and audit",
      files: {
        "src/server/invoices.ts": INVOICES, "src/server/audit.ts": AUDIT(true), "src/billing/invoice-service.ts": SERVICE, "src/billing/invoice.ts": INVOICE, "src/billing/line-item.ts": LINE,
        "src/billing/money.ts": MONEY, "src/billing/invoice-repository.ts": REPO(false), "src/audit/audit-repository.ts": AUDIT_REPO, "src/db.ts": DB, "db/1_init.sql": `${INIT}\n`,
      },
      entities: {
        adds: [
          table("t-customers", "customers"), table("t-invoices", "invoices", ["t-customers"]), table("t-payments", "payments", ["t-invoices"]), table("t-audit", "audit_log"),
          endpoint("ep-list", "GET /invoices", ["t-customers", "t-invoices"]), endpoint("ep-create", "POST /invoices", ["t-customers", "t-invoices"]), endpoint("ep-audit", "GET /audit", ["t-audit"]),
        ],
      },
    },
    { id: "c1", at: NOW - 4 * DAY, msg: "chore: release", files: { "README.md": "# graphs\n" }, tag: "v1.0.0" },
    {
      id: "c2", at: NOW - 3 * DAY, msg: "feat: line items",
      files: { "db/2_lines.sql": "CREATE TABLE line_items (id integer primary key, invoice_id integer REFERENCES invoices (id), qty integer);\n", "src/billing/invoice-repository.ts": REPO(true) },
      entities: { adds: [table("t-lines", "line_items", ["t-invoices"])], changes: [endpoint("ep-list", "GET /invoices", ["t-customers", "t-invoices", "t-lines"]), endpoint("ep-create", "POST /invoices", ["t-customers", "t-invoices", "t-lines"])] },
    },
    { id: "c3", at: NOW - 2 * DAY, msg: "feat: drop payments and the audit route", files: { "db/3_drop.sql": "DROP TABLE payments;\n", "src/server/audit.ts": AUDIT(false) }, entities: { removes: ["t-payments", "ep-audit"] } },
    { id: "c4", at: NOW - DAY, msg: "feat: refunds", files: { "db/4_refunds.sql": "CREATE TABLE refunds (id integer primary key, invoice_id integer REFERENCES invoices (id));\n", "src/billing/refund-service.ts": REFUNDS }, entities: { adds: [table("t-refunds", "refunds", ["t-invoices"])] } },
  ],
  expect: {},
});

const test = uiTest("wit-history-graphs", { extra: seedScenario(graphs) }, "running");
const DESIGNS: string[] = (PARADIGMS as { id: string }[]).map((p) => p.id);
const sha = (id: string) => SHAS.get("graphs")![id]!;
const NS = "sql:db";
const q = (focus: string) => encodeURIComponent(focus);
const RANGE = (at: string) => `from=v1.0.0&to=HEAD&at=${sha(at)}`;
/** Each entity HEAD holds by the scenario's declarations, by id. */
const atHead = () => entityStates(graphs).get("c4")!;
const tableKey = (id: string) => `db:${NS}.${atHead().get(id)?.name ?? id}`;

/** The dependency map as drawn: each node by focus with its rect's place, its classes and name; each edge's class; the list's lines; the bands' labels. */
const mapOf = (page: Page) =>
  page.evaluate(() => {
    const nodes = [...document.querySelectorAll<SVGGraphicsElement>("#sum-code .cv-map a.cv-node")];
    return {
      nodes: Object.fromEntries(nodes.map((a) => {
        const r = a.querySelector("rect")!;
        return [a.dataset.focus!, { x: r.getAttribute("x"), y: Number(r.getAttribute("y")), cls: a.getAttribute("class"), name: a.getAttribute("aria-label") }];
      })),
      edges: [...document.querySelectorAll("#sum-code .cv-map .cv-edge")].map((e) => e.getAttribute("class")),
      list: [...document.querySelectorAll("#sum-code .cv-map .cv-list > li")].map((l) => l.textContent!.trim()),
      bands: [...document.querySelectorAll("#sum-code .cv-map .cv-band")].map((b) => [b.textContent!.trim(), Number(b.getAttribute("y"))] as [string, number]),
      reach: document.querySelector("#sum-code .cv-reach")?.textContent?.trim() ?? null,
    };
  });
/**
 * Waits for History's graph at a commit: Dependencies has no stage of its own (the strip is the Map's), so the picture
 * names the commit whose frame it draws (data-at); before that frame is read it draws Now's graph.
 */
async function graphAt(page: Page, at: string) {
  await page.waitForSelector(`#sum-code .cv-pic[data-at="${sha(at)}"]`, { timeout: 30_000 });
}
/** Waits for the dependency map to hold a node, then settles. */
async function nodeAt(page: Page, focus: string) {
  await page.waitForSelector(`#sum-code .cv-map a.cv-node[data-focus="${focus}"]`, { timeout: 30_000 });
  await settle(page);
}

// @req ARCH-39
test("Now: Dependencies at focus=db: is the ER graph, each table with its column count and an arrow to each table it references, the scenario's foreign keys; Matrix at db: says the same; focus=api: draws endpoint → handler module → … → table, the modules that reach no table left out", async ({ S }) => {
  const { page, errors } = await openPage(S, `#code?pic=deps&focus=${q("db:")}`);
  await nodeAt(page, tableKey("t-invoices"));
  const er = await mapOf(page);
  const heads = [...atHead().values()].filter((e) => e.kind === "table");
  assert.deepEqual(Object.keys(er.nodes).sort(), heads.map((e) => `db:${NS}.${e.name}`).sort(), "every table at HEAD, and no other node");
  assert.match(er.nodes[tableKey("t-invoices")]!.name!, /^invoices \(table, 3 columns\): references customers \(1\); referenced by line_items, refunds$/);
  // Every edge is one of the scenario's foreign keys, each drawn: the referencing table above what it references.
  const fks = heads.flatMap((e) => ((e.attrs?.fks as string[]) ?? []).map((t) => `${e.name} references ${atHead().get(t)!.name}`)).sort();
  const said = er.list.flatMap((l) => { const m = /^(\S+) \(table, \d+ columns?\) references (.+?)(?: Reference cycle.*)?$/.exec(l); return m ? m[2]!.split(", ").map((x) => `${m[1]} references ${x.replace(/ ×\d+$/, "")}`) : []; }).sort();
  assert.deepEqual(said, fks, "the list's references are the scenario's foreign keys");
  assert.ok(er.nodes[tableKey("t-invoices")]!.y < er.nodes[tableKey("t-customers")]!.y, "invoices above customers, which it references");
  assert.equal(er.edges.length, fks.length);
  await page.goto(`${S.base}#code?pic=matrix&focus=${q("db:")}`);
  await page.waitForSelector("#sum-code .cv-matrix td[aria-label]", { timeout: 30_000 });
  const cells = await page.$$eval("#sum-code .cv-matrix td[aria-label]", (tds) => tds.map((td) => td.getAttribute("aria-label")).sort());
  assert.deepEqual(cells, fks.map((f) => `${f}: 1 foreign key`), "Matrix: one cell per foreign key");
  // The api: graph: endpoints, their handler module, the modules the import graph reaches on the way to a table, and the tables.
  await page.goto(`${S.base}#code?pic=deps&focus=${q("api:")}`);
  await nodeAt(page, "api:GET /invoices");
  const api = await mapOf(page);
  assert.deepEqual(Object.keys(api.nodes).sort(), ["api:GET /invoices", "api:POST /invoices", "src/billing/invoice-repository.ts", "src/billing/invoice-service.ts", "src/server/invoices.ts", tableKey("t-customers"), tableKey("t-invoices"), tableKey("t-lines")].sort(), "src/db.ts, invoice.ts and the domain types reach no table: left out");
  assert.match(api.nodes["api:GET /invoices"]!.name!, /^GET \/invoices \(endpoint\): handled in src\/server\/invoices\.ts/);
  assert.match(api.nodes["src/billing/invoice-repository.ts"]!.name!, /^src\/billing\/invoice-repository\.ts \(module\): reaches (customers, invoices, line_items|.*)/);
  const ys = (f: string) => api.nodes[f]!.y;
  assert.ok(ys("api:GET /invoices") < ys("src/server/invoices.ts") && ys("src/server/invoices.ts") < ys("src/billing/invoice-service.ts") && ys("src/billing/invoice-service.ts") < ys("src/billing/invoice-repository.ts") && ys("src/billing/invoice-repository.ts") < ys(tableKey("t-invoices")), "endpoint → handler module → service → repository → table, top to bottom");
  await page.goto(`${S.base}#code?pic=matrix&focus=${q("api:")}`);
  await page.waitForSelector("#sum-code .cv-matrix td[aria-label]", { timeout: 30_000 });
  assert.ok((await page.$$eval("#sum-code .cv-matrix td[aria-label]", (tds) => tds.map((td) => td.getAttribute("aria-label")))).includes("src/billing/invoice-repository.ts reaches line_items: 1 reference"));
  assert.deepEqual(errors, []);
  await page.close();
});

// @req ARCH-39
test("Now: Dependencies' Layers by role draws one band per role, endpoint → application service → aggregates, entities and value objects → repository → table, an aggregate's members under its root", async ({ S }) => {
  const { page, errors } = await openPage(S, "#code?pic=deps");
  await page.waitForSelector('#sum-code .cv-layers a[data-layers="role"]', { timeout: 30_000 });
  await page.click('#sum-code .cv-layers a[data-layers="role"]');
  await page.waitForFunction(() => location.hash.includes("layers=role"));
  await nodeAt(page, "src/billing/invoice.ts#Invoice");
  const m = await mapOf(page);
  assert.deepEqual(m.bands.map(([label]) => label), ["Endpoints", "Application services", "Aggregates, entities and value objects", "Repositories", "Tables"], "one band per role there is, in the plan's order");
  assert.ok(m.bands.every(([, y], i) => i === 0 || y > m.bands[i - 1]![1]), "top to bottom");
  const band = (f: string) => m.bands.filter(([, y]) => y <= m.nodes[f]!.y + 14).at(-1)![0];
  const want: Record<string, string> = {
    "api:GET /invoices": "Endpoints", "api:POST /invoices": "Endpoints",
    "src/billing/invoice-service.ts#InvoiceService": "Application services", "src/billing/refund-service.ts#RefundService": "Application services",
    "src/billing/invoice.ts#Invoice": "Aggregates, entities and value objects", "src/billing/line-item.ts#LineItem": "Aggregates, entities and value objects", "src/billing/money.ts#Money": "Aggregates, entities and value objects",
    "src/billing/invoice-repository.ts#InvoiceRepository": "Repositories", "src/audit/audit-repository.ts#AuditRepository": "Repositories",
    [tableKey("t-invoices")]: "Tables", [tableKey("t-customers")]: "Tables", [tableKey("t-lines")]: "Tables", [tableKey("t-audit")]: "Tables",
  };
  assert.deepEqual(Object.fromEntries(Object.keys(m.nodes).sort().map((f) => [f, band(f)])), Object.fromEntries(Object.keys(want).sort().map((f) => [f, want[f]])));
  assert.match(m.nodes["src/billing/invoice.ts#Invoice"]!.name!, /^Invoice \(aggregate root; members LineItem, Money\):/);
  assert.match(m.nodes["src/billing/line-item.ts#LineItem"]!.name!, /^LineItem \(entity, in the Invoice aggregate\):/);
  // The members sit beside their root, after it.
  const xs = ["src/billing/invoice.ts#Invoice", "src/billing/line-item.ts#LineItem", "src/billing/money.ts#Money"].map((f) => Number(m.nodes[f]!.x));
  assert.ok(xs[0]! < xs[1]! && xs[0]! < xs[2]!, `the root first: ${xs.join(", ")}`);
  assert.ok(m.list.some((l) => /^Invoice \(aggregate root\).* Members: LineItem, Money$/.test(l)), m.list.join("\n"));
  assert.deepEqual(errors, []);
  await page.close();
});

// @req ARCH-39
test("History: the ER, api and role graphs draw the range's union in one pinned layout; an edge not there at the playhead is ghosted and each node, a module included, has its change stroke (added solid, removed a dashed ghost, not there yet dotted), in Matrix on its heads", async ({ S }) => {
  const open = async (page: Page, hash: string, at: string, cell: string) => {
    await page.goto(`${S.base}${hash}`);
    await graphAt(page, at);
    await nodeAt(page, cell);
    return mapOf(page);
  };
  const { page, errors } = await openPage(S, `#code?pic=deps&focus=${q("db:")}&${RANGE("c2")}`);
  await graphAt(page, "c2");
  await nodeAt(page, tableKey("t-invoices"));
  const c2 = await mapOf(page);
  const pay = `db:${NS}.payments`;
  assert.ok(c2.nodes[pay], "payments, dropped in c3, is in the union");
  assert.match(c2.nodes[tableKey("t-lines")]!.cls!, /\bhx-chg\b/, "line_items added in c2: the change stroke");
  assert.match(c2.nodes[tableKey("t-refunds")]!.cls!, /\bhx-later\b/, "refunds not there yet: dotted");
  assert.match(c2.nodes[tableKey("t-refunds")]!.name!, /^refunds \(table, 2 columns, not yet added\): references invoices \(1, not at the playhead\)/);
  assert.equal(c2.edges.filter((c) => /cv-ghost/.test(c!)).length, 1, "refunds → invoices is not there yet");
  const c4 = await open(page, `#code?pic=deps&focus=${q("db:")}&${RANGE("c4")}`, "c4", tableKey("t-invoices"));
  assert.match(c4.nodes[pay]!.cls!, /\bhx-gone\b/, "payments dropped in c3: a ghost");
  assert.equal(c4.edges.filter((c) => /cv-ghost/.test(c!)).length, 1, "payments → invoices is gone");
  const place = (g: typeof c2) => Object.fromEntries(Object.entries(g.nodes).map(([k, v]) => [k, [v.x, v.y]]));
  assert.deepEqual(place(c4), place(c2), "the union's layout: every table where it was");
  // Matrix at the same playhead: the dropped table's row and column heads carry the ghost's stroke and say so.
  await page.goto(`${S.base}#code?pic=matrix&focus=${q("db:")}&${RANGE("c4")}`);
  await graphAt(page, "c4");
  await page.waitForSelector(`#sum-code .cv-matrix th.hx-gone a[data-focus="${pay}"]`, { timeout: 30_000 });
  const heads = await page.$$eval(`#sum-code .cv-matrix th a[data-focus="${pay}"]`, (as) => as.map((a) => [a.closest("th")!.getAttribute("scope"), a.closest("th")!.className, a.textContent]));
  assert.deepEqual(heads, [["col", "cv-mh hx-gone", "payments, removed in range"], ["row", "cv-mh hx-gone", "payments, removed in range"]]);
  assert.match(await page.textContent("#sum-code .cv-matrix caption") ?? "", /A head's outline: solid, changed in range; dashed, removed in range; dotted, not yet added\./);
  // The api graph: GET /audit, gone in c3, keeps its place, ghosted, its edges with it.
  const a2 = await open(page, `#code?pic=deps&focus=${q("api:")}&${RANGE("c2")}`, "c2", "api:GET /audit");
  const a4 = await open(page, `#code?pic=deps&focus=${q("api:")}&${RANGE("c4")}`, "c4", "api:GET /audit");
  assert.match(a4.nodes["api:GET /audit"]!.cls!, /\bhx-gone\b/);
  assert.match(a4.nodes["src/server/audit.ts"]!.cls!, /\bhx-chg\b/, "its module, changed in c3, has the change stroke");
  assert.match(a4.nodes["src/server/audit.ts"]!.name!, /^src\/server\/audit\.ts \(module, changed in range\)/);
  assert.doesNotMatch(a2.nodes["src/server/audit.ts"]!.cls!, /\bhx-(chg|gone|later)\b/, "unchanged at c2");
  assert.ok(a4.edges.filter((c) => /cv-ghost/.test(c!)).length > a2.edges.filter((c) => /cv-ghost/.test(c!)).length, "its edges ghosted");
  assert.deepEqual(place(a4), place(a2), "the api graph's layout pinned too");
  // Roles over time: RefundService, added in c4, is there dotted at c2, in its band.
  const r2 = await open(page, `#code?pic=deps&layers=role&${RANGE("c2")}`, "c2", "src/billing/refund-service.ts#RefundService");
  assert.match(r2.nodes["src/billing/refund-service.ts#RefundService"]!.cls!, /\bhx-later\b/);
  const r4 = await open(page, `#code?pic=deps&layers=role&${RANGE("c4")}`, "c4", "src/billing/refund-service.ts#RefundService");
  assert.match(r4.nodes["src/billing/refund-service.ts#RefundService"]!.cls!, /\bhx-chg\b/);
  assert.deepEqual(place(r4), place(r2), "the role layers pinned too");
  assert.deepEqual(errors, []);
  await page.close();
});

// @req ARCH-39
test("\"Which tables does endpoint GET /invoices reach?\" in at most 3 actions through ⌘K: Dependencies opens on the endpoint and names the tables it reaches, the scenario's truth", async ({ S }) => {
  const ep = [...atHead().values()].find((e) => e.name === "GET /invoices")!;
  const truth = (ep.attrs!.reaches as string[]).map((id) => atHead().get(id)!.name).sort();
  const { page, errors } = await openPage(S, "#code");
  await nowAt(page);
  const t = task(page, 3);
  await t.press("Control+k");
  await page.waitForSelector("#pal:not([hidden])", { state: "attached" });
  await t.type("which tables does GET /invoices reach?");
  await page.waitForFunction(() => document.querySelector("#pal li[aria-selected=true]")?.textContent?.includes("Code › Dependencies › api:GET /invoices"), null, { timeout: 10_000 });
  await t.press("Enter");
  await nodeAt(page, "api:GET /invoices");
  t.done();
  const m = await mapOf(page);
  assert.equal(m.reach, `GET /invoices reaches ${truth.length} tables: ${truth.join(", ")}`);
  assert.deepEqual(await page.$$eval("#sum-code .cv-reach a", (as) => as.map((a) => a.getAttribute("data-focus"))), truth.map((n) => `db:${NS}.${n}`), "each a link to its table");
  assert.ok(!m.nodes["src/server/audit.ts"], "the graph is the endpoint's: only what it reaches");
  assert.deepEqual(errors, []);
  await page.close();
});

// @req ARCH-39
test("axe is clean on the entity graphs and the role layers, in Now and History, in every design", async ({ S }) => {
  for (const paradigm of DESIGNS) {
    for (const [hash, cell] of [
      [`#code?pic=deps&focus=${q("db:")}`, tableKey("t-invoices")],
      [`#code?pic=deps&layers=role`, "src/billing/invoice.ts#Invoice"],
      [`#code?pic=deps&focus=${q("api:")}&${RANGE("c4")}`, "api:GET /audit"],
    ] as const) {
      const { page, errors } = await openPage(S, hash, { paradigm });
      if (hash.includes("from=")) await graphAt(page, "c4");
      await nodeAt(page, cell);
      assert.deepEqual(await axe(page, [], "#sum-code .cv-pic"), [], `${paradigm} ${hash}`);
      assert.deepEqual(errors, [], `${paradigm} ${hash}`);
      await page.close();
    }
    const { page, errors } = await openPage(S, `#code?pic=matrix&focus=${q("db:")}`, { paradigm });
    await page.waitForSelector("#sum-code .cv-matrix td[aria-label]", { timeout: 30_000 });
    assert.deepEqual(await axe(page, [], "#sum-code .cv-pic"), [], `${paradigm} matrix`);
    assert.deepEqual(errors, [], `${paradigm} matrix`);
    await page.close();
  }
});
