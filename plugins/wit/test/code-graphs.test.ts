// Entity graphs on the page (ARCH-39): Dependencies and Matrix at focus=db: (the ER graph) and focus=api: (endpoint →
// module → … → table), an endpoint's key drawing only what it reaches and naming its tables, Layers by role at the
// system (a band per role, an aggregate's members after its root), History's union with its change strokes and ghosts,
// the layers= URL state and ⌘K's "which tables does <endpoint> reach".
import assert from "node:assert/strict";
import { test } from "node:test";
import { entityGraphs, type GraphFacts } from "../src/analyze/history/graph.ts";
import { cvBanded, cvRenderDepMap } from "../web/src/code/depmap.js";
import { cvFit } from "../web/src/code/treemap.js";
import { cvRenderMatrix } from "../web/src/code/depmatrix.js";
import { renderCodeView } from "../web/src/code/view.js";
import { codeCtx, codeIntents, DEFAULTS, parseHash, toHash } from "../web/src/nav.js";
import { attr, tags } from "./helpers/htmlReach.ts";

const unesc = (s: string) => s.replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&amp;/g, "&");
const href = (f: string) => `#code?focus=${encodeURIComponent(f)}`;
const T = (name: string, columns: number, fks: string[] = [], change?: string) => ({ key: `db:sql:db.${name}`, name, eid: `t-${name}`, columns, fks: fks.map((f) => ({ eid: `t-${f}`, there: change !== "later" })), ...(change ? { change } : {}) });
/** The graphs' facts: the e2e scenario's at HEAD in small. */
const FACTS = {
  tables: [T("customers", 2), T("invoices", 3, ["customers"]), T("line_items", 3, ["invoices"]), T("audit_log", 2)],
  endpoints: [{ key: "api:GET /invoices", label: "GET /invoices", file: "src/server/invoices.ts" }, { key: "api:GET /audit", label: "GET /audit", file: "src/server/audit.ts" }, { key: "api:GET /pets", label: "GET /pets", file: null }],
  types: [
    { id: "src/billing/service.ts#InvoiceService", name: "InvoiceService", path: "src/billing/service.ts", role: "application-service", likely: false },
    { id: "src/billing/invoice.ts#Invoice", name: "Invoice", path: "src/billing/invoice.ts", role: "aggregate-root", likely: false },
    { id: "src/billing/line-item.ts#LineItem", name: "LineItem", path: "src/billing/line-item.ts", role: "entity", likely: false },
    { id: "src/billing/repo.ts#InvoiceRepository", name: "InvoiceRepository", path: "src/billing/repo.ts", role: "repository", likely: false },
  ],
  imports: [
    { from: "src/server/invoices.ts", to: "src/billing/service.ts", there: true },
    { from: "src/billing/service.ts", to: "src/billing/repo.ts", there: true },
    { from: "src/billing/service.ts", to: "src/billing/invoice.ts", there: true },
    { from: "src/billing/invoice.ts", to: "src/billing/line-item.ts", there: true },
    { from: "src/server/audit.ts", to: "src/audit/repo.ts", there: true },
  ],
  named: [{ file: "src/billing/repo.ts", table: "invoices", there: true }, { file: "src/billing/repo.ts", table: "line_items", there: true }, { file: "src/audit/repo.ts", table: "audit_log", there: true }],
  files: [],
} as GraphFacts;
const G = entityGraphs(FACTS);
/** Each node a dependency map draws: its focus, its accessible name, its classes and its rect's place. */
const nodesOf = (html: string) => tags(html).filter((t) => t.name === "a" && (attr(t, "class") ?? "").split(" ").includes("cv-node")).map((t) => ({ focus: unesc(attr(t, "data-focus")!), name: unesc(attr(t, "aria-label")!), cls: attr(t, "class")! }));
const rects = (html: string) => Object.fromEntries([...html.matchAll(/<a class="cv-node[^"]*"[^>]*data-focus="([^"]*)"[^>]*><rect x="([\d.-]+)" y="([\d.-]+)"/g)].map((m) => [unesc(m[1]!), { x: Number(m[2]), y: Number(m[3]) }]));
const listOf = (html: string) => [...html.slice(html.indexOf('<ul class="plain cv-list"')).matchAll(/<li>([\s\S]*?)<\/li>/g)].map((m) => unesc(m[1]!.replace(/<[^>]+>/g, "")));
const bandsOf = (html: string) => [...html.matchAll(/<text class="cv-band"[^>]* y="([\d.]+)"[^>]*>([^<]*)<\/text>/g)].map((m) => [m[2], Number(m[1])] as [string, number]);
const cells = (html: string) => [...html.matchAll(/<td [^>]*aria-label="([^"]*)"/g)].map((m) => unesc(m[1]!)).sort();

// @req ARCH-39
test("the ER graph drawn: each table named with its column count, what it references and what references it; the list says the same; a table with none says so; a reference cycle is named for what it is", () => {
  const html = cvRenderDepMap(G.db.nodes, G.db.edges, { href, label: "Tables", graph: "db" });
  const byFocus = Object.fromEntries(nodesOf(html).map((n) => [n.focus, n.name]));
  assert.equal(byFocus["db:sql:db.invoices"], "invoices (table, 3 columns): references customers (1); referenced by line_items");
  assert.equal(byFocus["db:sql:db.customers"], "customers (table, 2 columns): has no foreign keys; referenced by invoices");
  assert.deepEqual(listOf(html).sort(), ["audit_log (table, 2 columns) has no foreign keys", "customers (table, 2 columns) has no foreign keys", "invoices (table, 3 columns) references customers ×1", "line_items (table, 3 columns) references invoices ×1"]);
  const at = rects(html);
  assert.ok(at["db:sql:db.line_items"]!.y < at["db:sql:db.invoices"]!.y && at["db:sql:db.invoices"]!.y < at["db:sql:db.customers"]!.y, "what references above what it references");
  assert.match(html, /<figcaption class="meta">[^<]*an arrow points at what is referenced/);
  const loop = cvRenderDepMap([{ path: "a", name: "a", kind: "table", about: "table, 1 column" }, { path: "b", name: "b", kind: "table", about: "table, 1 column" }], [{ from: "a", to: "b", weight: 1, rel: "references" }, { from: "b", to: "a", weight: 1, rel: "references" }], { href, graph: "db" });
  assert.ok(loop.includes("in a reference cycle with b") && loop.includes("Reference cycle with"), "the cycle's noun");
  assert.ok(cvRenderDepMap([{ path: "m", name: "m" }], [], { href }).includes("imports nothing"), "a plain module still imports nothing");
});

// @req ARCH-39
test("the api graph drawn: an endpoint handled in its module, a module importing and reaching tables, each in its own words, top to bottom; Matrix says each pair with its verb and unit", () => {
  const html = cvRenderDepMap(G.api.nodes, G.api.edges, { href, graph: "api" });
  const byFocus = Object.fromEntries(nodesOf(html).map((n) => [n.focus, n.name]));
  assert.equal(byFocus["api:GET /invoices"], "GET /invoices (endpoint): handled in src/server/invoices.ts (1)");
  assert.equal(byFocus["src/server/invoices.ts"], "src/server/invoices.ts (module): imports src/billing/service.ts (1); handles GET /invoices");
  assert.equal(byFocus["src/billing/repo.ts"], "src/billing/repo.ts (module): reaches invoices (1), line_items (1); imported by src/billing/service.ts");
  assert.equal(byFocus["db:sql:db.invoices"], "invoices (table, 3 columns): reached by src/billing/repo.ts");
  assert.equal(byFocus["api:GET /pets"], "GET /pets (endpoint): has no module");
  assert.ok(cvRenderDepMap([{ path: "t", name: "t", kind: "table", about: "table, 1 column" }], [], { href, graph: "api" }).includes('aria-label="t (table, 1 column)"'), "a node with nothing to say is only named");
  const y = (f: string) => rects(html)[f]!.y;
  assert.ok(y("api:GET /invoices") < y("src/server/invoices.ts") && y("src/server/invoices.ts") < y("src/billing/service.ts") && y("src/billing/service.ts") < y("src/billing/repo.ts") && y("src/billing/repo.ts") < y("db:sql:db.invoices"));
  const m = cvRenderMatrix(G.api.nodes, G.api.edges, { href, unit: "file import", caption: "each row's links into each column" });
  assert.ok(cells(m).includes("src/billing/repo.ts reaches line_items: 1 reference"));
  assert.ok(cells(m).includes("GET /invoices is handled in src/server/invoices.ts: 1 route"));
  assert.ok(cells(m).includes("src/billing/service.ts imports src/billing/repo.ts: 1 file import"));
  assert.match(m, /<caption>[^<]*: each row's links into each column<\/caption>/);
  assert.deepEqual(cells(cvRenderMatrix(G.db.nodes, G.db.edges, { href })), ["invoices references customers: 1 foreign key", "line_items references invoices: 1 foreign key"]);
  assert.ok(cells(cvRenderMatrix(G.roles.nodes, G.roles.edges, { href })).includes("InvoiceService uses InvoiceRepository: 1 use"));
});

// @req ARCH-39
test("Layers by role drawn: a band per role, labelled top to bottom, each node in its band in the server's order (a root before its members), edges up, down and along a band; the names and list say the role and the members", () => {
  const html = cvRenderDepMap(G.roles.nodes, G.roles.edges, { href, bands: G.roles.bands, graph: "roles" });
  const bands = bandsOf(html);
  assert.deepEqual(bands.map(([b]) => b), ["Endpoints", "Application services", "Aggregates, entities and value objects", "Repositories", "Tables"]);
  const at = rects(html);
  const bandOf = (f: string) => bands.filter(([, y]) => y <= at[f]!.y + 14).at(-1)![0];
  assert.deepEqual(G.roles.nodes.map((n) => bandOf(n.path)), G.roles.nodes.map((n) => G.roles.bands![n.band!]));
  assert.ok(at["src/billing/invoice.ts#Invoice"]!.x < at["src/billing/line-item.ts#LineItem"]!.x, "the root first");
  const byFocus = Object.fromEntries(nodesOf(html).map((n) => [n.focus, n.name]));
  assert.match(byFocus["src/billing/invoice.ts#Invoice"]!, /^Invoice \(aggregate root; members LineItem\): uses LineItem \(1\); used by InvoiceService$/);
  assert.match(byFocus["src/billing/line-item.ts#LineItem"]!, /^LineItem \(entity, in the Invoice aggregate\): uses nothing; used by Invoice$/);
  assert.ok(listOf(html).includes("Invoice (aggregate root) uses LineItem ×1 Members: LineItem"));
  const link = tags(html).find((t) => t.name === "a" && attr(t, "data-focus") === "src/billing/invoice.ts#Invoice")!;
  assert.equal(attr(link, "href"), href("src/billing/invoice.ts"), "a type links to its file");
  // The layout alone: bands fixed, upward and same-band edges drawn from the right sides.
  const L = cvBanded(["a", "b", "c"], [{ from: "a", to: "b", weight: 1 }, { from: "c", to: "a", weight: 1 }, { from: "b", to: "c", weight: 1, ghost: true }, { from: "a", to: "nowhere", weight: 1 }], new Map([["a", 1], ["b", 1], ["c", 0]]), 2, { w: 200, h: 200 });
  assert.deepEqual(L.nodes.map((n: any) => [n.id, n.layer, n.x, n.y, n.cycle]), [["a", 1, 50, 150, null], ["b", 1, 150, 150, null], ["c", 0, 100, 50, null]]);
  assert.deepEqual(L.edges.map((e: any) => [e.from, e.to, e.d.slice(0, e.d.search(/[LQ]/)), e.ghost ?? false]), [["a", "b", "M50.0 136.0", false], ["c", "a", "M100.0 64.0", false], ["b", "c", "M150.0 136.0", true]], "along a band an arc from the tops, down from a bottom, up from a top");
  assert.equal(L.layers, 2);
  assert.ok(L.edges[0].d.includes("Q") && L.edges[1].d.includes("L"));
});

// @req ARCH-39
test("History's change strokes: a node removed, added or not yet there carries the Map's stroke and its words; ghosted edges say so", () => {
  const facts = { ...FACTS, tables: [T("customers", 2, [], "removed"), T("invoices", 3, ["customers"], "added"), T("refunds", 2, ["invoices"], "later"), T("audit_log", 2, [], "modified")] } as GraphFacts;
  const g = entityGraphs(facts).db;
  const html = cvRenderDepMap(g.nodes, g.edges, { href, graph: "db" });
  const byFocus = Object.fromEntries(nodesOf(html).map((n) => [n.focus, n]));
  assert.match(byFocus["db:sql:db.customers"]!.cls, /\bhx-gone\b/);
  assert.match(byFocus["db:sql:db.invoices"]!.cls, /\bhx-chg\b/);
  assert.match(byFocus["db:sql:db.audit_log"]!.cls, /\bhx-chg\b/);
  assert.match(byFocus["db:sql:db.refunds"]!.cls, /\bhx-later\b/);
  assert.equal(byFocus["db:sql:db.refunds"]!.name, "refunds (table, 2 columns, not yet added): references invoices (1, not at the playhead)");
  assert.equal(byFocus["db:sql:db.customers"]!.name, "customers (table, 2 columns, removed in range): has no foreign keys; referenced by invoices");
  assert.equal((html.match(/cv-ghost/g) ?? []).length, 2, "both edges ghosted: refunds not there yet, customers gone");
  // Matrix: each changed node's row and column heads carry the stroke and say the change; an unchanged one says nothing more.
  const m = cvRenderMatrix(g.nodes, g.edges, { href, caption: "each row's links into each column" });
  const heads = [...m.matchAll(/<th scope="(col|row)"( class="([^"]*)")?><a [^>]*data-focus="([^"]*)"[^>]*>([\s\S]*?)<\/a><\/th>/g)].map((x) => [x[1], unesc(x[4]!), x[3] ?? null, unesc(x[5]!.replace(/<[^>]+>/g, ""))]);
  const col = (f: string) => heads.filter((h) => h[0] === "col" && h[1] === f).map((h) => h.slice(2))[0];
  const row = (f: string) => heads.filter((h) => h[0] === "row" && h[1] === f).map((h) => h.slice(2))[0];
  assert.deepEqual(col("db:sql:db.customers"), ["cv-mh hx-gone", "customers, removed in range"]);
  assert.deepEqual(row("db:sql:db.customers"), ["cv-mh hx-gone", "customers, removed in range"]);
  assert.deepEqual(col("db:sql:db.invoices"), ["cv-mh hx-chg", "invoices, added in range"]);
  assert.deepEqual(row("db:sql:db.refunds"), ["cv-mh hx-later", "refunds, not yet added"]);
  assert.deepEqual(row("db:sql:db.audit_log"), ["cv-mh hx-chg", "audit_log, changed in range"]);
  assert.match(m, /<caption>[^<]*A head's outline: solid, changed in range; dashed, removed in range; dotted, not yet added\.<\/caption>/);
  const now = cvRenderMatrix(G.db.nodes, G.db.edges, { href });
  assert.ok(!now.includes("cv-mh") && !now.includes("A head's outline"), "in Now no head has a change");
});

/** A Code answer at a level and focus, with Now's graphs. */
const answer = (level: string, focus: string, graphs: Record<string, unknown> | undefined) => ({ level, focus, depth: 1, scanned: { files: 3, skipped: 0, at: 1, pending: 0 }, approximate: true, notes: [], key: { modules: 0, cycles: 0, ruleBreaks: 0, hotspots: 0, hubs: 0, orphans: 0, designBreaks: 0 }, modules: [{ path: "src", name: "src", files: 1, nloc: 1 }], edges: [], cycles: [], ruleBreaks: [], insights: [], external: [], entities: [{ key: "api:GET /invoices", root: "api", kind: "endpoint", label: "GET /invoices", parent: "api:" }, { key: "db:sql:db.invoices", root: "db", kind: "table", label: "invoices", parent: "db:" }, { key: "db:sql:db.invoices.id", root: "db", kind: "column", label: "id", parent: "db:sql:db.invoices" }], ...(graphs ? { graphs } : {}) });
const ctx = (s: Record<string, unknown>, time?: unknown) => ({ ...codeCtx({ view: "code", ...s }), now: 1, ...(time ? { time } : {}) });
const focusesOf = (html: string) => nodesOf(html).map((n) => n.focus).sort();

// @req ARCH-39
test("the Code view at an entity focus in Dependencies and Matrix draws its root's graph: db: the ER graph, api: endpoint → module → table; an endpoint's key only what it reaches, naming its tables as links; a table's key it and the tables its keys join; the Map still draws the entities", () => {
  const db = renderCodeView(answer("module", "db:", { db: G.db }), ctx({ focus: "db:", pic: "deps" }));
  assert.deepEqual(focusesOf(db), G.db.nodes.map((n) => n.path).sort());
  assert.match(db, /references customers/);
  const matrix = renderCodeView(answer("module", "db:", { db: G.db }), ctx({ focus: "db:", pic: "matrix" }));
  assert.deepEqual(cells(matrix), ["invoices references customers: 1 foreign key", "line_items references invoices: 1 foreign key"]);
  const api = renderCodeView(answer("module", "api:", { api: G.api }), ctx({ focus: "api:", pic: "deps" }));
  assert.ok(focusesOf(api).includes("src/server/audit.ts"));
  const ep = renderCodeView(answer("function", "api:GET /invoices", { api: G.api }), ctx({ focus: "api:GET /invoices", pic: "deps" }));
  assert.deepEqual(focusesOf(ep), ["api:GET /invoices", "db:sql:db.invoices", "db:sql:db.line_items", "src/billing/repo.ts", "src/billing/service.ts", "src/server/invoices.ts"], "only what the endpoint reaches");
  const reach = /<p class="cv-reach">([\s\S]*?)<\/p>/.exec(ep)![1]!;
  assert.equal(unesc(reach.replace(/<[^>]+>/g, "")), "GET /invoices reaches 2 tables: invoices, line_items");
  assert.deepEqual(tags(reach).filter((t) => t.name === "a").map((t) => unesc(attr(t, "data-focus")!)), ["db:sql:db.invoices", "db:sql:db.line_items"]);
  const pets = renderCodeView(answer("function", "api:GET /pets", { api: G.api }), ctx({ focus: "api:GET /pets", pic: "deps" }));
  assert.match(pets, /<p class="cv-reach">GET \/pets reaches no table<\/p>/);
  const one = renderCodeView(answer("function", "api:GET /nope", { api: G.api }), ctx({ focus: "api:GET /nope", pic: "deps" }));
  assert.match(one, /<p class="cv-reach">GET \/nope reaches no table<\/p>/, "a key the graph lacks reaches nothing");
  const table = renderCodeView(answer("file", "db:sql:db.invoices", { db: G.db }), ctx({ focus: "db:sql:db.invoices", pic: "deps" }));
  assert.deepEqual(focusesOf(table), ["db:sql:db.customers", "db:sql:db.invoices", "db:sql:db.line_items"], "audit_log joins nothing of it");
  const column = renderCodeView(answer("function", "db:sql:db.invoices.id", { db: G.db }), ctx({ focus: "db:sql:db.invoices.id", pic: "deps" }));
  assert.deepEqual(focusesOf(column), focusesOf(table), "a column's: its table's");
  assert.match(renderCodeView(answer("module", "db:", undefined), ctx({ focus: "db:", pic: "deps" })), /Nothing to draw yet/, "an answer without graphs draws none");
  assert.match(renderCodeView(answer("module", "db:", { db: G.db }), ctx({ focus: "db:" })), /class="cv-fig cv-tree hx-map"/, "the Map draws the entities");
});

// @req ARCH-39
test("History's graphs: once the Map at the playhead is read, the entity graph and the role layers are its, with their strokes", () => {
  const facts = { ...FACTS, tables: [...FACTS.tables, T("refunds", 2, ["invoices"], "later")] } as GraphFacts;
  const hg = entityGraphs(facts);
  const map = { changes: [], extra: [], flags: [], fixed: [], edges: [], entities: [], graphs: hg };
  const time = { history: true, map: { range: { at: "c2sha" }, map } };
  const db = renderCodeView(answer("module", "db:", { db: G.db }), ctx({ focus: "db:", pic: "deps", from: "v1", to: "HEAD" }, time));
  assert.match(db, /<section class="cv-pic" data-at="c2sha"/, "the commit it is at");
  assert.ok(!renderCodeView(answer("module", "db:", { db: G.db }), ctx({ focus: "db:", pic: "deps", from: "v1", to: "HEAD" }, { history: true, map: null })).includes("data-at"), "before the frame is read, Now's graph and no commit");
  assert.ok(focusesOf(db).includes("db:sql:db.refunds"));
  assert.match(db, /class="cv-node[^"]*hx-later[^"]*"[^>]*data-focus="db:sql:db.refunds"/);
  const roles = renderCodeView(answer("system", "", { roles: G.roles }), ctx({ pic: "deps", layers: "role", from: "v1", to: "HEAD" }, { history: true, map: { map } }));
  assert.match(roles, /<section class="cv-pic" data-at=""/, "a frame without its range names none");
  assert.deepEqual(focusesOf(roles), hg.roles.nodes.map((n) => n.path).sort());
});

// @req ARCH-39
test("Dependencies' Layers control at the system: By import (the modules) or By role (the role layers), the current one marked, kept in the URL as layers=role; Matrix and the Map have none", () => {
  const a = answer("system", "", { roles: G.roles });
  const byImport = renderCodeView(a, ctx({ pic: "deps" }));
  const nav = /<nav class="cv-lens cv-layers" aria-label="Layers">([\s\S]*?)<\/nav>/.exec(byImport)![1]!;
  assert.deepEqual(tags(nav).filter((t) => t.name === "a").map((t) => [attr(t, "data-layers"), unesc(attr(t, "href")!), attr(t, "aria-current") ?? null]), [["import", "#code?pic=deps", "true"], ["role", "#code?pic=deps&layers=role", null]]);
  assert.deepEqual(focusesOf(byImport), ["src"]);
  const byRole = renderCodeView(a, ctx({ pic: "deps", layers: "role" }));
  assert.match(byRole, /data-layers="role" aria-current="true"/);
  assert.deepEqual(focusesOf(byRole), G.roles.nodes.map((n) => n.path).sort());
  assert.deepEqual(bandsOf(byRole).map(([b]) => b), G.roles.bands);
  assert.match(renderCodeView(answer("system", "", undefined), ctx({ pic: "deps", layers: "role" })), /Nothing to draw yet/, "an answer without the layers draws none");
  for (const pic of ["matrix", "map"]) assert.ok(!renderCodeView(a, ctx({ pic, layers: "role" })).includes("cv-layers"), pic);
  assert.ok(!renderCodeView(answer("module", "src", undefined), ctx({ focus: "src", pic: "deps" })).includes("cv-layers"), "a module's parts are by import");
});

// @req ARCH-39
test("layers=role is Code's URL state: read only there and only as role, written when set, kept by a Code link unless it names its own", () => {
  assert.equal(DEFAULTS.layers, null);
  assert.equal(parseHash("#code?pic=deps&layers=role").layers, "role");
  assert.equal(parseHash("#code?pic=deps&layers=bogus").layers, null);
  assert.equal(parseHash("#cost?layers=role").layers, null);
  assert.equal(toHash({ view: "code", pic: "deps", layers: "role" }), "#code?pic=deps&layers=role");
  assert.equal(toHash({ view: "cost", layers: "role" }), "#cost");
  const c = codeCtx({ view: "code", pic: "deps", layers: "role" });
  assert.equal(c.layers, "role");
  assert.equal(c.href("src"), "#code?focus=src&pic=deps&layers=role");
  assert.equal(c.href("", { layers: null }), "#code?pic=deps");
  assert.equal(codeCtx({ view: "code" }).layers, null);
});

// @req ARCH-39
test("⌘K: \"which tables does GET /invoices reach?\" opens Dependencies on the endpoint, its method upper-cased; a text that names no endpoint asks nothing", () => {
  const [r] = codeIntents("which tables does GET /invoices reach?");
  assert.deepEqual([r!.kind, r!.label, r!.hint, r!.target], ["intent", "Tables GET /invoices reaches", "Code › Dependencies › api:GET /invoices", { view: "code", pic: "deps", focus: "api:GET /invoices" }]);
  assert.equal(codeIntents("Which tables does the endpoint post /orders/{id} reach")[0]!.target.focus, "api:POST /orders/{id}");
  assert.deepEqual(codeIntents("which tables does invoices reach"), []);
});

// @req ARCH-39
test("a box's label too long for it keeps its end from a word's start, so what it shows is words of its accessible name (axe's label-content-name-mismatch)", () => {
  assert.equal(cvFit("src/billing/invoice-repository.ts", 20), "…repository.ts", "a cut word is dropped");
  assert.equal(cvFit("src/billing/invoice-repository.ts", 22), "…invoice-repository.ts", "a tail that starts a word is kept whole");
  assert.equal(cvFit("abcdefghijklmnop", 6), "…lmnop", "no word break: the end as it is");
  assert.equal(cvFit("short.ts", 20), "short.ts");
  assert.ok(cvRenderDepMap([{ path: "src/billing/invoice-repository.ts", name: "src/billing/invoice-repository.ts" }], [], { href, box: { w: 160, h: 120 } }).includes(">…repository.ts</text>"));
});

// @req ARCH-39
test("the api graph's caption says where its tables come from: reached only through SQL a module's strings name, an ORM model, the Prisma client or a query builder not followed, so the gap is on the page", () => {
  const html = cvRenderDepMap(G.api.nodes, G.api.edges, { href, label: "Endpoints", graph: "api" });
  assert.match(html, /<figcaption class="meta">[^<]*Tables are reached only through SQL in a module's strings; an ORM model, the Prisma client and query builders aren't followed to their tables\.<\/figcaption>/);
});
