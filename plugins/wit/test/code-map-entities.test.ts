// Entities on the Map in the page (ARCH-36, ARCH-37; web/src/code/map.js, web/src/code/view.js): at the system level
// the virtual roots api: and db: after the source root, each entity cell one unit with its kind keyline and word, the
// Kinds legend and the entities' table; History's change on each; an entity focus's level (a root's endpoints or
// tables, a table's columns, an endpoint or a column active and ringed) with the focus above it on the stage for
// Backspace; the Code view drawing Now's entities, or History's once the Map at the playhead is read.
import assert from "node:assert/strict";
import { test } from "node:test";
import { cvEntityUnits, cvRenderEntities, cvRenderMap } from "../web/src/code/map.js";
import { cvViews, renderCodeView } from "../web/src/code/view.js";
import { HX_KINDS } from "../web/src/history/legend.js";
import { HX_ENTITY_ROOTS, HX_UNIT } from "../web/src/history/layout.js";
import { scHeldOf } from "../web/src/scene/model.js";
import { toHash } from "../web/src/nav.js";

type Entity = { key: string; root: "api" | "db" | "ci"; kind: string; label: string; parent: string; change?: string };
const ent = (key: string, kind: string, label: string, parent: string, change?: string): Entity => ({ key, root: key.startsWith("api:") ? "api" : "db", kind, label, parent, ...(change ? { change } : {}) });
const ENTITIES: Entity[] = [
  ent("api:GET /users", "endpoint", "GET /users", "api:"),
  ent("api:POST /orders", "endpoint", "POST /orders", "api:"),
  ent("db:sql:db.users", "table", "users", "db:"),
  ent("db:sql:db.users.id", "column", "id", "db:sql:db.users"),
  ent("db:sql:db.users.email", "column", "email", "db:sql:db.users"),
];
const file = (path: string, group: string, bytes: number) => ({ path, group, bytes, scanned: true, nloc: 100, complexity: 4, churn: 10, coverage: 0.9, who: null, flags: [] });
const FILES = [file("src/a/x.ts", "src/a", 90_000), file("src/a/y.ts", "src/a", 60_000), file("src/b/z.ts", "src/b", 50_000)];
const href = (focus: string, to: { sel?: string } = {}) => `#code?focus=${encodeURIComponent(focus)}${to.sel ? `&sel=${encodeURIComponent(to.sel)}` : ""}`;
const opts = (more: Record<string, unknown> = {}) => ({ focus: "", colour: "flags", href, tableHref: "#code?details=1", label: "Files", level: "system", ...more });
const unesc = (s: string) => s.replace(/&quot;/g, '"').replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&amp;/g, "&");
/** Each treeitem in order: its focus, position, the keyline's kind, its change class, ringed, its name and its rectangle's area. */
const items = (html: string) =>
  [...html.matchAll(/<a class="cv-node ([^"]*)"[^>]*? data-focus="([^"]*)"[^>]*? aria-posinset="(\d+)"[^>]*? aria-label="([^"]*)">(<rect class="hx-mbox" |<rect )x="[\d.]+" y="[\d.]+" width="([\d.]+)" height="([\d.]+)"[^>]*\/>(<rect class="hx-key[^"]*" data-kind="([^"]*)")?/g)]
    .map((m) => ({ focus: unesc(m[2]!), pos: Number(m[3]), kind: m[9] ?? null, change: ["hx-chg", "hx-gone", "hx-later"].find((c) => m[1]!.split(" ").includes(c)) ?? null, sel: m[1]!.split(" ").includes("hx-sel"), name: unesc(m[4]!), area: Number(m[6]) * Number(m[7]) }))
    .sort((a, b) => a.pos - b.pos);
const kindRows = (html: string) => [...html.slice(html.indexOf('class="hx-kinds"')).matchAll(/<li[^>]*>(.*?)<\/li>/g)].map((m) => m[1]!.replace(/<[^>]+>/g, ""));
const tree = (html: string) => {
  const t = /<div class="hx-tree" id="hx-tree"([^>]*)>/.exec(html)![1]!;
  const at = (k: string) => { const v = new RegExp(` ${k}="([^"]*)"`).exec(t)?.[1]; return v === undefined ? null : unesc(v); };
  return { focus: at("data-focus"), up: at("data-up"), active: at("aria-activedescendant") };
};

// @req ARCH-36
test("the system level draws the virtual roots api: and db: after the source root: each endpoint and table a cell of one unit with its kind's keyline and word, columns left for their table; each root named in words; the Kinds legend counts them and the entities' table lists them", () => {
  const html = cvRenderMap({ files: FILES, other: 0, capped: 0 }, opts({ entities: ENTITIES }));
  const all = items(html);
  const pos = (f: string) => all.find((x) => x.focus === f)!.pos;
  assert.ok(all.filter((x) => !/^(api|db):/.test(x.focus)).every((x) => x.pos < pos("api:")), "every source item first");
  assert.ok(pos("api:") < pos("api:GET /users") && pos("api:POST /orders") < pos("db:") && pos("db:") < pos("db:sql:db.users"), "api: then its endpoints, then db: and its tables");
  const cells = all.filter((x) => /^(api|db):./.test(x.focus));
  assert.deepEqual(cells.map((x) => [x.focus, x.kind]), [["api:GET /users", "endpoint"], ["api:POST /orders", "endpoint"], ["db:sql:db.users", "table"]], "no column at the system level");
  const areas = cells.map((x) => x.area);
  assert.ok(Math.max(...areas) - Math.min(...areas) < 1 && areas[0]! >= HX_UNIT, `one area each, a unit at least: ${areas.join(", ")}`);
  assert.equal(all.find((x) => x.focus === "api:")!.name, "API, root: 2 endpoints");
  assert.equal(all.find((x) => x.focus === "db:")!.name, "Data, root: 1 table");
  assert.match(all.find((x) => x.focus === "api:GET /users")!.name, /^GET \/users, endpoint: /);
  assert.ok(html.includes('aria-hidden="true">API</text>') && html.includes('aria-hidden="true">Data</text>'), "each root's header says its name");
  assert.deepEqual(kindRows(html), ["Endpoint2", "Table1"]);
  const table = html.slice(html.indexOf('<table class="hx-tbl hx-etbl">'));
  assert.deepEqual([...table.matchAll(/<th scope="row"><a href="([^"]*)" data-focus="([^"]*)">([^<]*)<\/a><\/th><td>([^<]*)<\/td>/g)].map((m) => [unesc(m[2]!), m[3], m[4]]), [["api:GET /users", "GET /users", "endpoint"], ["api:POST /orders", "POST /orders", "endpoint"], ["db:sql:db.users", "users", "table"]], "the entities' table, each a link to its level");
  // With no entities the Map is as it was.
  assert.ok(!cvRenderMap({ files: FILES, other: 0, capped: 0 }, opts()).includes("hx-kinds"));
});

// @req ARCH-36
test("in History each entity carries its change at the playhead as a file does: changed, a ghost when removed, dotted when not yet added; the same entities draw the same rectangles whatever their change", () => {
  const at = (changes: (string | undefined)[]) => cvRenderMap({ files: FILES, other: 0, capped: 0 }, opts({ hist: true, entities: ENTITIES.map((e, i) => ({ ...e, ...(changes[i] ? { change: changes[i] } : {}) })) }));
  const one = items(at(["removed", "added", "later"]));
  assert.deepEqual(one.filter((x) => /^(api|db):./.test(x.focus)).map((x) => [x.focus, x.change]), [["api:GET /users", "hx-gone"], ["api:POST /orders", "hx-chg"], ["db:sql:db.users", "hx-later"]]);
  assert.match(one.find((x) => x.focus === "api:GET /users")!.name, /^GET \/users, endpoint: removed in range, /);
  const boxes = (html: string) => [...html.matchAll(/data-focus="([^"]*)"[^>]*><rect (?:class="hx-mbox" )?(x="[^"]*" y="[^"]*" width="[^"]*" height="[^"]*")/g)].map((m) => `${m[1]} ${m[2]}`);
  assert.deepEqual(boxes(at([undefined, "modified", undefined])), boxes(at(["removed", "added", "later"])));
});

// @req ARCH-38
test("in History the Kinds legend counts each kind's entities added, changed and removed at the playhead (a rename a change, not yet added none of them); in Now, and with none changed, only the kind's count", () => {
  const eps = [ent("api:GET /a", "endpoint", "GET /a", "api:", "added"), ent("api:GET /b", "endpoint", "GET /b", "api:", "modified"), ent("api:GET /c", "endpoint", "GET /c", "api:", "removed"), ent("api:GET /d", "endpoint", "GET /d", "api:", "added"), ent("api:GET /e", "endpoint", "GET /e", "api:")];
  const tables = [ent("db:sql:db.t", "table", "t", "db:", "later"), ent("db:sql:db.u", "table", "u", "db:")];
  const html = cvRenderMap({ files: FILES, other: 0, capped: 0 }, opts({ hist: true, entities: [...eps, ...tables] }));
  assert.deepEqual(kindRows(html), ["Endpoint5(2 added, 1 changed, 1 removed)", "Table2"]);
  const cols = cvRenderEntities([ent("db:sql:db.u", "table", "u", "db:"), ent("db:sql:db.u.a", "column", "a", "db:sql:db.u", "removed")], opts({ focus: "db:sql:db.u", level: "file", label: "u", hist: true }));
  assert.deepEqual(kindRows(cols), ["Column1(1 removed)"]);
  assert.deepEqual(kindRows(cvRenderMap({ files: FILES, other: 0, capped: 0 }, opts({ entities: ENTITIES }))), ["Endpoint2", "Table1"]);
});

// @req ARCH-36
test("an entity focus's level: a root draws its endpoints or tables (L1), a table its columns in their order (L2), an endpoint or a column its level with it active and ringed (L3); each cell one unit with its keyline; the stage names the focus above for Backspace", () => {
  const root = cvRenderEntities(ENTITIES, opts({ focus: "api:", level: "module", label: "API" }));
  assert.deepEqual(items(root).map((x) => [x.focus, x.kind]), [["api:GET /users", "endpoint"], ["api:POST /orders", "endpoint"]]);
  assert.match(root, /data-level="1">L1 Module</);
  assert.deepEqual([tree(root).focus, tree(root).up], ["api:", ""], "up from a root is the system");
  const table = cvRenderEntities(ENTITIES, opts({ focus: "db:sql:db.users", level: "file", label: "users" }));
  const cols = items(table);
  assert.deepEqual(cols.map((x) => [x.focus, x.kind]), [["db:sql:db.users.id", "column"], ["db:sql:db.users.email", "column"]], "the table's columns in their order");
  assert.ok(Math.abs(cols[0]!.area - cols[1]!.area) < 1);
  assert.match(table, /data-level="2">L2 File</);
  assert.equal(tree(table).up, "db:");
  assert.deepEqual(kindRows(table), ["Column2"]);
  const col = cvRenderEntities(ENTITIES, opts({ focus: "db:sql:db.users.email", level: "function", label: "email" }));
  assert.match(col, /data-level="3">L3 Symbol</);
  assert.deepEqual(items(col).map((x) => [x.focus, x.sel]), [["db:sql:db.users.id", false], ["db:sql:db.users.email", true]], "the column the focus names is ringed");
  assert.equal(tree(col).up, "db:sql:db.users", "up from a column is its table");
  assert.equal(tree(col).active, / id="([^"]*)"/.exec(/<a [^>]*data-focus="db:sql:db.users.email"[^>]*>/.exec(col)![0])![1], "the column is the active item");
  const endpoint = cvRenderEntities(ENTITIES, opts({ focus: "api:POST /orders", level: "function", label: "POST /orders" }));
  assert.deepEqual(items(endpoint).map((x) => [x.focus, x.sel]), [["api:GET /users", false], ["api:POST /orders", true]]);
  assert.equal(tree(endpoint).up, "api:");
  // A key with none to draw says so; History's change is drawn here too.
  assert.match(cvRenderEntities(ENTITIES, opts({ focus: "db:", level: "module", label: "Data" })), /data-focus="db:sql:db.users"/);
  assert.match(cvRenderEntities([], opts({ focus: "api:", level: "module", label: "API" })), /No endpoints to draw/);
  assert.match(cvRenderEntities([], opts({ focus: "db:", level: "module", label: "Data" })), /No tables to draw/);
  assert.match(cvRenderEntities(ENTITIES.map((e) => ({ ...e, change: "later" })), opts({ focus: "db:sql:db.users", level: "file", label: "users", hist: true })), /class="cv-node hx-cell [^"]*hx-later/);
});

// @req ARCH-36
test("the Code view at an entity focus: its breadcrumb through the root and a column's table, the level drawn from Now's entities, or History's once the Map at the playhead is read; at the system level the Map gets the same", () => {
  const answer = (level: string, focus: string) => ({ level, focus, depth: 1, scanned: { files: 3, skipped: 0, at: 1, pending: 0 }, approximate: true, notes: [], key: { modules: 0, cycles: 0, ruleBreaks: 0, hotspots: 0, hubs: 0, orphans: 0, designBreaks: 0 }, modules: [], edges: [], cycles: [], ruleBreaks: [], insights: [], external: [], entities: ENTITIES });
  const ctx = (focus: string, time?: unknown) => ({ focus, pic: null, colour: null, href: (f: string, to: Record<string, unknown> = {}) => toHash({ view: "code", focus: f, ...to }), tablesHref: "#code?details=1", now: 1, ...(time ? { time } : {}) });
  const html = renderCodeView(answer("function", "db:sql:db.users.email"), ctx("db:sql:db.users.email"));
  const crumbs = [...html.slice(html.indexOf('<nav class="cv-crumbs"'), html.indexOf("</nav>", html.indexOf('<nav class="cv-crumbs"'))).matchAll(/<li>(?:<a [^>]*data-focus="([^"]*)">([^<]*)<\/a>|<span aria-current="location">([^<]*)<\/span>)<\/li>/g)].map((m) => m[2] ? [unesc(m[1]!), m[2]] : ["(here)", m[3]]);
  assert.deepEqual(crumbs, [["", "Codebase"], ["db:", "Data"], ["db:sql:db.users", "users"], ["(here)", "email"]]);
  assert.match(html, /<h2 id="cv-h" tabindex="-1">email<\/h2>/);
  assert.match(html, /data-cv-level="function"/);
  assert.match(html, /class="cv-back" href="[^"]*" data-focus="db:sql:db.users"><span aria-hidden="true">←<\/span> Back to users</);
  assert.ok(html.includes('data-focus="db:sql:db.users.email"'));
  // In History, once the Map at the playhead is read, its entities (with their change) are drawn instead.
  const hist = { history: true, map: { map: { changes: [], extra: [], flags: [], fixed: [], edges: [], entities: [...ENTITIES, ent("db:sql:db.users.name", "column", "name", "db:sql:db.users", "later")] } } };
  const h = renderCodeView(answer("file", "db:sql:db.users"), ctx("db:sql:db.users", hist));
  assert.match(h, /data-focus="db:sql:db.users.name"/);
  assert.match(h, /class="cv-node hx-cell [^"]*hx-later[^"]*"[^>]*data-focus="db:sql:db.users.name"/);
  const root = renderCodeView(answer("module", "api:"), ctx("api:"));
  assert.match(root, /<h2 id="cv-h" tabindex="-1">API<\/h2>/);
  assert.match(root, /class="cv-back" href="[^"]*" data-focus=""><span aria-hidden="true">←<\/span> Back to the codebase</);
});

// @req ARCH-36 ARCH-37
test("on a canvas each entity box carries its kind, the keyline the canvas draws", () => {
  const many = Array.from({ length: 12 }, (_, i) => file(`src/f${i}.ts`, "src", 10_000));
  const html = cvRenderMap({ files: many, other: 0, capped: 0 }, opts({ entities: ENTITIES, svgMax: 5 }));
  // The scene is held in the stage's model by the key the canvas names (PERF-8), as the page reads it.
  const scene = scHeldOf(/<canvas class="hx-canvas"[^>]* data-scene-id="([^"]*)"/.exec(html)![1]!) as { boxes: { key: string; keyline?: string }[] };
  assert.deepEqual(scene.boxes.filter((b) => b.keyline).map((b) => [b.key, b.keyline]), [["api:GET /users", "endpoint"], ["api:POST /orders", "endpoint"], ["db:sql:db.users", "table"]]);
  assert.ok(HX_KINDS.length >= 9);
});

// @req ARCH-36
test("an entity level whose key the entities lack draws its root's entities, up to the root; a table without columns says so; an unknown Colour by is flags; a selection named is ringed; the Code view titles each level by its kind", () => {
  const nope = cvRenderEntities(ENTITIES, opts({ focus: "api:GET /nope", level: "function", label: "GET /nope", colour: "bogus", sel: "api:GET /users" }));
  assert.deepEqual(items(nope).map((x) => [x.focus, x.sel]), [["api:GET /users", true], ["api:POST /orders", false]]);
  assert.equal(tree(nope).up, "api:");
  assert.match(nope, /<h4 id="hx-lg-h">Legend · Colour by Flags<\/h4>/, "an unknown Colour by: flags");
  assert.match(cvRenderEntities([ent("db:sql:db.t", "table", "t", "db:")], opts({ focus: "db:sql:db.t", level: "file", label: "t" })), /No columns to draw here/);
  const answer = (level: string, focus: string) => ({ level, focus, depth: 1, scanned: { files: 3, skipped: 0, at: 1, pending: 0 }, approximate: true, notes: [], key: { modules: 0, cycles: 0, ruleBreaks: 0, hotspots: 0, hubs: 0, orphans: 0, designBreaks: 0 }, modules: [], edges: [], cycles: [], ruleBreaks: [], insights: [], external: [], entities: ENTITIES });
  const ctx = (focus: string) => ({ focus, pic: null, colour: null, href: (f: string, to: Record<string, unknown> = {}) => toHash({ view: "code", focus: f, ...to }), tablesHref: "#code?details=1", now: 1 });
  const head = (level: string, focus: string) => { const h = renderCodeView(answer(level, focus), ctx(focus)); return [/<div class="eyebrow">([^<]*)</.exec(h)![1], /<h2 id="cv-h" tabindex="-1">([^<]*)</.exec(h)![1], /<h3 id="cv-pic-h">([^<]*)</.exec(h)![1]]; };
  assert.deepEqual(head("module", "api:"), ["Root", "API", "Endpoints"]);
  assert.deepEqual(head("module", "db:"), ["Root", "Data", "Tables"]);
  assert.deepEqual(head("file", "db:sql:db.users"), ["Table", "users", "Columns"]);
  assert.deepEqual(head("function", "db:sql:db.users.id"), ["Column", "id", "Columns"]);
  assert.deepEqual(head("function", "api:POST /orders"), ["Endpoint", "POST /orders", "Endpoints"]);
  assert.deepEqual(head("function", "api:GET /nope"), ["Endpoint", "GET /nope", "Endpoints"], "a key the entities lack: its root's kind, its key as written");
  assert.deepEqual(head("function", "db:sql:db.nope"), ["Table", "sql:db.nope", "Columns"]);
});

// @req ARCH-36
test("the Map's caption names the entity roots and their kinds from the roots' table, so a root added there is named too", () => {
  assert.equal(cvEntityUnits(), " After the code, API, Data and Infra hold each endpoint, table and infra file, each the same unit of area.");
  assert.ok(cvRenderMap({ files: FILES, other: 0, capped: 0 }, opts({ entities: ENTITIES })).includes(cvEntityUnits()), "the caption says it");
  assert.ok(!cvRenderMap({ files: FILES, other: 0, capped: 0 }, opts()).includes("After the code"), "with no entities it doesn't");
  const infra = { root: "infra", key: "infra:", label: "Infra", one: "resource", many: "resources", kind: "resource" };
  assert.equal(cvEntityUnits([...HX_ENTITY_ROOTS.slice(0, 2), infra]), " After the code, API, Data and Infra hold each endpoint, table and resource, each the same unit of area.");
  assert.equal(cvEntityUnits([infra]), " After the code, Infra holds each resource, each the same unit of area.");
});

// @req ARCH-35 ARCH-38
test("db:'s panel says the schema replay's notes under its picture: Now's answer's, or in History the Map's at the playhead; api: and a db: with none say nothing", () => {
  const notes = ["sql:db is partly read: do in db/0.sql aren't followed, so its tables may differ."];
  const later = ["django:shop's django models and its migrations disagree: only the models have shop_order.note."];
  const answer = (focus: string, more: Record<string, unknown> = {}) => ({ level: "module", focus, depth: 1, scanned: { files: 3, skipped: 0, at: 1, pending: 0 }, approximate: true, notes: [], key: { modules: 0, cycles: 0, ruleBreaks: 0, hotspots: 0, hubs: 0, orphans: 0, designBreaks: 0 }, modules: [], edges: [], cycles: [], ruleBreaks: [], insights: [], external: [], entities: ENTITIES, ...more });
  const ctx = (focus: string, pic: string | null = null, time?: unknown) => ({ focus, pic, colour: null, href: (f: string, to: Record<string, unknown> = {}) => toHash({ view: "code", focus: f, ...to }), tablesHref: "#code?details=1", now: 1, ...(time ? { time } : {}) });
  const said = (html: string) => [...html.matchAll(/<li class="cv-snote">([^<]*)<\/li>/g)].map((m) => m[1]!.replace(/&#39;/g, "'"));
  const lead = /<section class="cv-snotes" aria-labelledby="cv-snotes-h"><h3 id="cv-snotes-h">What the schema replay couldn't read or match<\/h3>/;
  for (const pic of [null, "deps"]) {
    const html = renderCodeView(answer("db:", { schemaNotes: notes }), ctx("db:", pic));
    assert.deepEqual(said(html), notes, `${pic ?? "map"}: Now's notes`);
    assert.match(html, lead);
  }
  const hist = { history: true, map: { map: { changes: [], extra: [], flags: [], fixed: [], edges: [], entities: ENTITIES, schemaNotes: later } } };
  assert.deepEqual(said(renderCodeView(answer("db:", { schemaNotes: notes }), ctx("db:", null, hist))), later, "History: the playhead's");
  assert.deepEqual(said(renderCodeView(answer("db:", { schemaNotes: [] }), ctx("db:"))), []);
  assert.ok(!renderCodeView(answer("db:", { schemaNotes: [] }), ctx("db:")).includes("cv-snotes"));
  assert.ok(!renderCodeView(answer("api:"), ctx("api:")).includes("cv-snotes"));
});

const WF = ".github/workflows/ci.yml";
const ci = (key: string, kind: string, label: string, parent: string, change?: string): Entity => ({ key, root: "ci", kind, label, parent, ...(change ? { change } : {}) });
const INFRA: Entity[] = [
  ci(`ci:${WF}`, "infra-file", WF, "ci:"),
  ci(`ci:${WF}#build`, "job", "build", `ci:${WF}`),
  ci(`ci:${WF}#test`, "job", "test", `ci:${WF}`, "added"),
  ci("ci:Dockerfile", "infra-file", "Dockerfile", "ci:"),
  ci("ci:Dockerfile#deps", "stage", "deps", "ci:Dockerfile"),
];

// @req ARCH-41
test("Infra on the Map (2.15): the ci: root after api: and db: holds each Infra file a cell of one unit; a file's level draws its jobs, stages, services or resources (L2), an entity its level with it ringed (L3), each with its kind's keyline; the Kinds legend names them", () => {
  const sys = cvRenderMap({ files: FILES, other: 0, capped: 0 }, opts({ entities: [...ENTITIES, ...INFRA] }));
  const all = items(sys);
  const pos = (f: string) => all.find((x) => x.focus === f)!.pos;
  assert.ok(pos("db:sql:db.users") < pos("ci:") && pos("ci:") < pos(`ci:${WF}`), "ci: after db:, holding its files");
  assert.equal(all.find((x) => x.focus === "ci:")!.name, "Infra, root: 2 infra files");
  assert.deepEqual(all.filter((x) => x.focus.startsWith("ci:") && x.focus !== "ci:").map((x) => [x.focus, x.kind]), [[`ci:${WF}`, "infra-file"], ["ci:Dockerfile", "infra-file"]], "no job at the system level");
  const file = cvRenderEntities(INFRA, opts({ focus: `ci:${WF}`, level: "file", label: WF }));
  assert.deepEqual(items(file).map((x) => [x.focus, x.kind]), [[`ci:${WF}#build`, "job"], [`ci:${WF}#test`, "job"]]);
  assert.equal(tree(file).up, "ci:");
  assert.deepEqual(kindRows(file), ["CI job2(1 added)"]);
  const job = cvRenderEntities(INFRA, opts({ focus: `ci:${WF}#test`, level: "function", label: "test" }));
  assert.match(job, /data-level="3">L3 Symbol</);
  assert.deepEqual(items(job).map((x) => [x.focus, x.sel]), [[`ci:${WF}#build`, false], [`ci:${WF}#test`, true]]);
  assert.equal(tree(job).up, `ci:${WF}`, "up from a job is its file");
  assert.deepEqual(kindRows(cvRenderEntities(INFRA, opts({ focus: "ci:Dockerfile", level: "file", label: "Dockerfile" }))), ["Docker stage1"]);
  assert.match(cvRenderEntities([], opts({ focus: "ci:", level: "module", label: "Infra" })), /No infra files to draw/);
  for (const [id, label] of [["job", "CI job"], ["stage", "Docker stage"], ["service", "Compose service"], ["resource", "Terraform resource"], ["infra-file", "Infra file"]]) assert.equal((HX_KINDS.find((k) => k.id === id) as { label?: string } | undefined)?.label, label, id);
});

// @req ARCH-41
test("the Code view at a ci: focus: its breadcrumb through Infra and the file, each level titled by its kind; Dependencies and Matrix are not offered there (the pipeline DAG is 2.17's) and a ci: link to one draws the Map", () => {
  const answer = (level: string, focus: string) => ({ level, focus, depth: 1, scanned: { files: 3, skipped: 0, at: 1, pending: 0 }, approximate: true, notes: [], key: { modules: 0, cycles: 0, ruleBreaks: 0, hotspots: 0, hubs: 0, orphans: 0 }, modules: [], edges: [], cycles: [], ruleBreaks: [], insights: [], external: [], entities: INFRA });
  const ctx = (focus: string, pic: string | null = null) => ({ focus, pic, colour: null, href: (f: string, to: Record<string, unknown> = {}) => toHash({ view: "code", focus: f, ...to }), tablesHref: "#code?details=1", now: 1 });
  const head = (level: string, focus: string) => { const h = renderCodeView(answer(level, focus), ctx(focus)); return [/<div class="eyebrow">([^<]*)</.exec(h)![1], /<h2 id="cv-h" tabindex="-1">([^<]*)</.exec(h)![1], /<h3 id="cv-pic-h">([^<]*)</.exec(h)![1]]; };
  assert.deepEqual(head("module", "ci:"), ["Root", "Infra", "Infra files"]);
  assert.deepEqual(head("file", `ci:${WF}`), ["Infra file", WF, "Entities"]);
  assert.deepEqual(head("function", `ci:${WF}#build`), ["CI job", "build", "Entities"]);
  assert.deepEqual(head("function", "ci:Dockerfile#deps"), ["Docker stage", "deps", "Entities"]);
  const html = renderCodeView(answer("function", `ci:${WF}#build`), ctx(`ci:${WF}#build`));
  const crumbs = [...html.slice(html.indexOf('<nav class="cv-crumbs"'), html.indexOf("</nav>", html.indexOf('<nav class="cv-crumbs"'))).matchAll(/<li>(?:<a [^>]*data-focus="([^"]*)">([^<]*)<\/a>|<span aria-current="location">([^<]*)<\/span>)<\/li>/g)].map((m) => m[2] ? [unesc(m[1]!), m[2]] : ["(here)", m[3]]);
  assert.deepEqual(crumbs, [["", "Codebase"], ["ci:", "Infra"], [`ci:${WF}`, WF], ["(here)", "build"]]);
  for (const pic of ["deps", "matrix"]) {
    const h = renderCodeView(answer("file", `ci:${WF}`), ctx(`ci:${WF}`, pic));
    assert.ok(!/data-pic="(deps|matrix)"/.test(h), `${pic}: Dependencies and Matrix aren't offered under ci:`);
    assert.match(h, new RegExp(`data-focus="ci:${WF.replace(/\./g, "\\.")}#build"`), `${pic}: the Map is drawn`);
  }
  assert.match(renderCodeView(answer("module", "api:"), ctx("api:")), /data-pic="deps"/, "elsewhere they are");
  // The Tests page heads itself with the same Views (nav.js): under ci: it is Tests that is current, not the Map.
  const current = (pic: string | null) => [...cvViews(ctx(`ci:${WF}`, pic)).matchAll(/data-pic="(\w+)" aria-current="page"/g)].map((m) => m[1]);
  assert.deepEqual(current("tests"), ["tests"], "Tests under ci: marks Tests");
  assert.deepEqual(current("deps"), ["map"], "a graph View under ci: marks the Map it draws");
  assert.deepEqual(current(null), ["map"], "no View is the Map");
});
