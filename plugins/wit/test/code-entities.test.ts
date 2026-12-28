// Entities in Now (DATA-16, QUAL-10, PRIV-9): codescan SCAN_VERSION 4 fills the main store's `code_entities`
// with the detectors History runs: endpoints resolved across the project (a router mounted from another
// file, Python, JVM, .NET and Go, OpenAPI's operations), tables and columns from the schema replay at HEAD,
// and each class's or interface's role (base types and decorators, else "likely" from conventions, else
// `wit.json "roles"` over both), bases and members, stubbed ones apart. Type rows are written with the
// file's scan and go with it; the project's endpoints and schema are read again only when a file they
// read changed. Never a value: names, methods, templates and types.
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { nowDesignFlags } from "../src/analyze/code/now-design.ts";
import { nowEntities, typeRows } from "../src/analyze/code/now-entities.ts";
import { typedFile, typeRolesOf } from "../src/analyze/code/type-roles.ts";
import { codebase, MAP_FAMILIES } from "../src/analyze/architecture.ts";
import { hashFid } from "../src/analyze/history/findings.ts";
import { scanKey } from "../src/analyze/history/scans.ts";
import { blobHash, type CodeSource, SCAN_VERSION, scanCode } from "../src/collect/codescan.ts";
import { normalise } from "../src/core/config.ts";
import { openStore, setMeta, TABLES } from "../src/core/store.ts";

/** An in-memory project (`dirty`: working copies that differ from the index; `gone`: files that can't be read) and a read log. */
function fake(files: Record<string, string>, dirty: string[] = [], gone: string[] = []) {
  const reads: string[] = [];
  const source: CodeSource = {
    list: () => Object.keys(files).map((path) => ({ path, blob: dirty.includes(path) ? null : blobHash(Buffer.from(files[path]!)) })),
    read: (path, max) => {
      reads.push(path);
      if (gone.includes(path)) return null;
      const bytes = Buffer.from(files[path]!);
      return bytes.length > max ? { size: bytes.length, bytes: null } : { size: bytes.length, bytes };
    },
  };
  return { source, reads };
}
type Db = ReturnType<typeof openStore>;
const rows = (db: Db, kind: string) =>
  (db.prepare("select eid, path, attrs_json as a from code_entities where kind = ? order by path, eid").all(kind) as { eid: string; path: string | null; a: string }[]).map((r) => ({ path: r.path, ...JSON.parse(r.a) }));

const APP = `import express from "express";
import users from "./users";
const app = express();
app.use("/v2", users);
`;
const USERS = `import { Router } from "express";
const r = Router();
r.get("/:id", show);
export default r;
function show(req, res) { res.send("x"); }
`;
const FASTAPI = "from fastapi import FastAPI\napp = FastAPI()\n\n@app.get('/health')\ndef health():\n    return {}\n";
const OPENAPI = "openapi: 3.0.0\npaths:\n  /pets:\n    get:\n      responses: {}\n";
const PRISMA = "model User {\n  id Int @id\n  email String\n}\n";
const DOMAIN = `export class Base { save() { return 1; } load() { return 2; } }
export class Frozen extends Base { save() { throw new Error("not supported"); } load() { return 3; } }
export interface OrderRepository { find(id: string): Order; }
export class Order {}
`;
const PROJECT = { "src/app.ts": APP, "src/users.ts": USERS, "app/main.py": FASTAPI, "api/openapi.yaml": OPENAPI, "prisma/schema.prisma": PRISMA, "src/domain/orders.ts": DOMAIN, "src/util.ts": "export const one = 1;\n", "README.md": "readme\n" };
const scan = (db: Db, src: CodeSource, roles: Record<string, string> = {}) => scanCode(db, "/x", { source: src, now: () => 0, generated: () => false, roles });

// @req DATA-16 QUAL-10
test("codescan SCAN_VERSION 4 fills code_entities: endpoints resolved across files, OpenAPI operations, tables and columns from the schema replay at HEAD, and each type's role, bases and stubbed members", () => {
  assert.equal(SCAN_VERSION, 5, "4 writes code_entities; 5 is 2.15's");
  assert.ok(TABLES.includes("code_entities"), "a listed table: scan output, no VERSION raise");
  const db = openStore(":memory:");
  scan(db, fake({ ...PROJECT }).source);
  const eps = rows(db, "endpoint").map((e) => `${e.method} ${e.route} ${e.handler ?? "-"} @${e.file}`);
  assert.deepEqual(eps.sort(), ["GET /health health @app/main.py", "GET /pets - @api/openapi.yaml", "GET /v2/:id show @src/users.ts"]);
  assert.deepEqual(rows(db, "endpoint").map((e) => e.path).sort(), ["api/openapi.yaml", "app/main.py", "src/users.ts"], "an endpoint's row is its handler's file");
  assert.deepEqual(rows(db, "table").map((t) => t.name), ["User"]);
  assert.deepEqual(rows(db, "column").map((c) => c.name).sort(), ["email", "id"]);
  assert.ok(rows(db, "table").every((t) => t.path === null), "a table belongs to no one file");
  const types = Object.fromEntries(rows(db, "type").map((t) => [t.name, t]));
  assert.deepEqual(Object.keys(types).sort(), ["Base", "Frozen", "Order", "OrderRepository"]);
  // Under domain/, a class is "likely" an entity by the folder's convention.
  assert.deepEqual(types.Frozen, { path: "src/domain/orders.ts", name: "Frozen", kind: "class", line: 2, role: "entity", confidence: "likely", bases: ["Base"], members: ["load", "save"], stubbed: ["save"] });
  assert.deepEqual([types.Base.stubbed, types.Base.members], [[], ["load", "save"]]);
  assert.equal(types.OrderRepository.role, "repository");
  assert.equal(types.OrderRepository.confidence, "likely", "from its name: a convention");
  assert.deepEqual(types.OrderRepository.members, ["find"]);
});

// @req DATA-16
test("Now's entities are scan output: a store from version 3 is read again once, type rows go with their file, and the project's endpoints and schema are read again only when a file they read changes", () => {
  const db = openStore(":memory:");
  const files: Record<string, string> = { ...PROJECT };
  const f = fake(files);
  scan(db, f.source);
  // What 2.13 left: scan version 3, no entities.
  db.exec("delete from code_entities");
  setMeta(db, "code_scan_version", "3");
  f.reads.length = 0;
  scan(db, f.source);
  assert.ok(f.reads.includes("src/domain/orders.ts") && rows(db, "endpoint").length === 3 && rows(db, "type").length === 4);
  f.reads.length = 0;
  scan(db, f.source);
  assert.equal(f.reads.length, 0, "the next scan reads nothing");
  // A file no entity reads changes: only it is read.
  files["src/util.ts"] = "export const two = 2;\n";
  scan(db, f.source);
  assert.deepEqual(f.reads, ["src/util.ts"]);
  // A path-class file changes alone (no code file read): the project's entities are read again.
  f.reads.length = 0;
  files["api/openapi.yaml"] = OPENAPI.replace("/pets", "/owners");
  scan(db, f.source);
  assert.ok(f.reads.includes("api/openapi.yaml") && f.reads.includes("src/app.ts"));
  assert.deepEqual(rows(db, "endpoint").filter((e) => e.source === "openapi").map((e) => e.route), ["/owners"]);
  // The router's file changes: the project's endpoint files are read again, and the endpoint follows.
  f.reads.length = 0;
  files["src/users.ts"] = USERS.replace('"/:id"', '"/:id/profile"');
  scan(db, f.source);
  assert.ok(f.reads.includes("src/app.ts"), "the mounting file is read again");
  assert.deepEqual(rows(db, "endpoint").filter((e) => e.file === "src/users.ts").map((e) => e.route), ["/v2/:id/profile"]);
  // A deleted file's type rows go.
  delete files["src/domain/orders.ts"];
  scan(db, f.source);
  assert.deepEqual(rows(db, "type"), []);
});

// @req DATA-16
test("wit.json \"roles\" sets a type's role over the detectors', by name or by path#name, and a role Wit doesn't know is dropped", () => {
  const cfg = normalise({ roles: { Order: "aggregate-root", "src/domain/orders.ts#Base": "entity", Frozen: "wizard", OrderRepository: 3 } });
  assert.deepEqual(cfg.roles, { Order: "aggregate-root", "src/domain/orders.ts#Base": "entity" });
  assert.deepEqual(normalise({}).roles, {});
  assert.deepEqual(normalise({ roles: [] }).roles, {});
  const db = openStore(":memory:");
  scan(db, fake({ "src/domain/orders.ts": DOMAIN }).source, cfg.roles);
  const types = Object.fromEntries(rows(db, "type").map((t) => [t.name, t]));
  assert.deepEqual([types.Order.role, types.Order.confidence], ["aggregate-root", "set"]);
  assert.deepEqual([types.Base.role, types.Base.confidence], ["entity", "set"]);
  assert.deepEqual([types.Frozen.role, types.Frozen.confidence], ["entity", "likely"], "an unknown role leaves the detectors'");
});

// @req DATA-16
test("an edit to .claude/wit.json \"roles\" rewrites the stored type rows on the next scan, the files unchanged: set, changed and taken away again", () => {
  const root = mkdtempSync(join(tmpdir(), "wit-roles-"));
  try {
    mkdirSync(join(root, ".claude"));
    const cfg = (roles: Record<string, string>) => writeFileSync(join(root, ".claude", "wit.json"), JSON.stringify({ roles }));
    const f = fake({ "src/domain/orders.ts": DOMAIN, "src/util.ts": "export const one = 1;\n" });
    const db = openStore(":memory:");
    const run = () => scanCode(db, root, { source: f.source, now: () => 0, generated: () => false });
    const role = () => Object.fromEntries(rows(db, "type").map((t) => [t.name, [t.role, t.confidence]]));
    cfg({});
    run();
    const found = role().Order;
    assert.deepEqual(found, ["entity", "likely"], "the detectors' (a domain folder's convention)");
    cfg({ Order: "value-object" });
    run();
    assert.deepEqual(role().Order, ["value-object", "set"], "read from the project's own wit.json, no roles option");
    f.reads.length = 0;
    const same = run();
    assert.equal(same.scanned, 0, "roles unchanged: nothing read again");
    cfg({ Order: "entity" });
    run();
    assert.deepEqual(role().Order, ["entity", "set"]);
    assert.ok(!f.reads.includes("src/util.ts"), "a file with no type isn't read again");
    cfg({});
    run();
    assert.deepEqual(role().Order, found, "taken away: the detectors' again");
    assert.deepEqual(role().Frozen, ["entity", "likely"]);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

// @req DATA-16
test("roles from base types and decorators come first, with their confidence; typeRows reads nothing but class languages; nowEntities is pure over the files", () => {
  const ddd = "import { AggregateRoot } from '@nestjs/cqrs';\nexport class Cart extends AggregateRoot {}\n";
  assert.deepEqual(typeRows("src/cart.ts", ddd, {}).filter((t) => t.kind === "type").map((t) => [t.attrs.name, t.attrs.role, t.attrs.confidence]), [["Cart", "aggregate-root", "high"]]);
  assert.deepEqual(typeRows("src/main.c", "int main(void) { return 0; }\n", {}), []);
  assert.deepEqual(typeRows("test/cart.test.ts", ddd, {}), [], "test code has none");
  const files = [{ path: "src/app.ts", text: APP }, { path: "src/users.ts", text: USERS }];
  assert.deepEqual(nowEntities(files), nowEntities([...files].reverse()));
  assert.deepEqual(nowEntities([]), []);
});

// @req CODE-29 CODE-30 ARCH-39
test("typeRolesOf, Now's and History's one rule: base types and decorators first, else likely from conventions (the first a type has), and over both wit.json's role by <path>#<name> then by name, for every type the file declares; typedFile: a class language's file that isn't test code", () => {
  const found = {
    roles: [{ symbol: "Cart", role: "aggregate-root", confidence: "high" }],
    likely: [{ symbol: "Cart", role: "entity", confidence: "likely" }, { symbol: "CartId", role: "value-object", confidence: "likely" }, { symbol: "CartId", role: "entity", confidence: "likely" }],
  };
  const roles = (set: Record<string, string>, names = ["Cart", "CartId", "Pricing", "constructor"]) => Object.fromEntries([...typeRolesOf("src/cart.ts", names, found, set)].map(([n, r]) => [n, `${r.role} ${r.confidence}`]));
  assert.deepEqual(roles({}), { Cart: "aggregate-root high", CartId: "value-object likely" }, "a type no detector gives a role has none; a name on Object's prototype is no set role");
  assert.deepEqual(roles({ Pricing: "domain-service", CartId: "entity", "src/cart.ts#CartId": "value-object", "src/other.ts#Cart": "entity" }), {
    Cart: "aggregate-root high", CartId: "value-object set", Pricing: "domain-service set",
  }, "by path first, then by name; another file's path sets nothing here");
  assert.deepEqual(roles({ Orphan: "entity" }, []), { Cart: "aggregate-root high", CartId: "value-object likely" }, "the types the detectors name are the file's too; a name it doesn't declare is set nowhere");
  assert.deepEqual(["src/cart.ts", "src/Cart.java", "app/cart.py", "src/main.c", "README.md", "test/cart.test.ts", "src/cart.spec.ts"].map(typedFile), [true, true, true, false, false, false, false]);
});

// @req DATA-16
test("a Node file's extension is read whatever its case, as every other language's and History's scan key are, so Now holds the endpoints History does", () => {
  const app = "import express from 'express';\nconst app = express();\napp.get('/u', function u(req, res) {});\n";
  assert.equal(scanKey("src/App.JS"), "javascript", "History reads it as JavaScript");
  assert.deepEqual(nowEntities([{ path: "src/App.JS", text: app }]).map((e) => [e.attrs.route, e.path]), [["/u", "src/App.JS"]]);
  assert.deepEqual(nowEntities([{ path: "src/App.TSX", text: app }]).map((e) => e.attrs.route), ["/u"]);
});

const SECRETS = ["hunter2-pass", "s3cr3t-token", "pw-in-url"];

// @req PRIV-9
test("golden: code_entities holds no environment value, default, URL user info or secret", () => {
  const db = openStore(":memory:");
  scan(db, fake({
    "src/app.ts": `import express from "express";\nconst app = express();\nconst p = process.env.PW ?? "hunter2-pass";\napp.get("/a", function a(req, res) { res.send("s3cr3t-token"); });\n`,
    "prisma/schema.prisma": 'datasource db {\n  url = "postgres://u:pw-in-url@h/db"\n}\nmodel User {\n  id Int @id\n  pass String @default("hunter2-pass")\n}\n',
    "api/openapi.yaml": "openapi: 3.0.0\nservers:\n  - url: https://u:pw-in-url@h\npaths:\n  /x:\n    get:\n      responses: {}\n",
  }).source);
  const all = (db.prepare("select eid || path || attrs_json as s from code_entities").all() as { s: string | null }[]).map((r) => r.s ?? "").join("\n") + JSON.stringify(db.prepare("select * from code_entities").all());
  assert.ok(all.includes("/a") && all.includes("User"));
  for (const s of SECRETS) assert.ok(!all.includes(s), s);
});

// @req DATA-16
test("the files the project's entities are read from: code whose imports name a web framework or an ORM (every C# file), and the path-class files whose reader has shipped (Infra's from 2.15, never Helm's); a working copy that differs is read every run", () => {
  const files: Record<string, string> = {
    "web/OrderController.java": SPRING_JAVA,
    "web/Plain.java": "class Plain {}\n",
    "web/Hello.kt": 'import org.springframework.web.bind.annotation.*\n@RestController\nclass Hello {\n  @GetMapping("/hi")\n  fun hi() = "hi"\n}\n',
    "web/Cart.cs": 'using Microsoft.AspNetCore.Mvc;\n[ApiController]\n[Route("cart")]\npublic class CartController : ControllerBase {\n  [HttpGet]\n  public IActionResult Get() => Ok();\n}\n',
    "cmd/main.go": 'package main\nimport "github.com/gin-gonic/gin"\nfunc main() {\n\tr := gin.Default()\n\tr.GET("/ping", ping)\n}\nfunc ping(c *gin.Context) {}\n',
    "cmd/other.go": "package main\nfunc other() {}\n",
    "lib/a.rs": "fn main() {}\n",
    "db/schema.sql": "create table orders (id integer primary key);\n",
    "db/broken.sql": "create table x (id int);\n",
    "db/blob.sql": "\0binary",
    "db/min.sql": `create table m (id int);${" ".repeat(1200)}`,
    "dist/out.sql": "create table d (id int);\n",
    Dockerfile: "FROM node\n",
    "charts/web/Chart.yaml": "apiVersion: v2\nname: web\n",
  };
  const f = fake(files, ["db/schema.sql"], ["db/broken.sql"]);
  const db = openStore(":memory:");
  scan(db, f.source);
  const eps = rows(db, "endpoint").map((e) => `${e.method} ${e.route} @${e.file}`).sort();
  assert.deepEqual(eps, ["GET /cart @web/Cart.cs", "GET /hi @web/Hello.kt", "GET /orders/{id} @web/OrderController.java", "GET /ping @cmd/main.go"].sort());
  assert.deepEqual(rows(db, "table").map((t) => t.name), ["orders"], "unreadable, binary, minified and excluded files give none");
  // The dirty schema.sql has no blob to know it by: the next run reads the entity files again.
  f.reads.length = 0;
  scan(db, f.source);
  assert.ok(f.reads.includes("db/schema.sql") && f.reads.includes("web/Cart.cs") && f.reads.includes("Dockerfile"), "a Dockerfile's reader shipped in 2.15");
  for (const p of ["web/Plain.java", "cmd/other.go", "lib/a.rs", "charts/web/Chart.yaml", "dist/out.sql"]) assert.ok(!f.reads.includes(p), `${p} isn't an entity file`);
});

const SPRING_JAVA = `package x;
import org.springframework.web.bind.annotation.*;
@RestController
@RequestMapping("/orders")
public class OrderController {
  @GetMapping("/{id}")
  public String get(@PathVariable String id) { return id; }
}
`;

// @req DATA-16
test("a code file the scan skipped is never read as a path-class file: a large migration in Python stays unread by the entities", () => {
  const big = `from alembic import op\n${"# pad\n".repeat(400)}`;
  const f = fake({ "db/migrations/0001_init.py": big, "db/schema.sql": "create table t (id int);\n" });
  const db = openStore(":memory:");
  scanCode(db, "/x", { source: f.source, now: () => 0, generated: () => false, roles: {}, maxBytes: 1000 });
  assert.equal(f.reads.filter((p) => p === "db/migrations/0001_init.py").length, 1, "read once, by the scan, which skipped it as large");
  assert.deepEqual(rows(db, "table").map((t) => t.name), ["t"]);
});

// @req ARCH-39
test("each code file's tables (the SQL its strings name) are a per-file row, written with its scan and gone with it; the project's entities read again leave them", () => {
  const db = openStore(":memory:");
  const files: Record<string, string> = { ...PROJECT, "src/repo.ts": 'export const all = (db) => db.query("SELECT * FROM users JOIN orders ON 1");\n', "src/none.ts": 'export const q = "hello";\n' };
  const f = fake(files);
  scan(db, f.source);
  assert.deepEqual(rows(db, "tables"), [{ path: "src/repo.ts", tables: ["orders", "users"] }], "a file that names no table has no row");
  assert.deepEqual(db.prepare("select eid from code_entities where kind = 'tables'").all().map((r) => (r as { eid: string }).eid), ["src/repo.ts#tables"]);
  // The project's entities read again (a path-class file changed) keep every file's tables.
  files["api/openapi.yaml"] = OPENAPI.replace("/pets", "/owners");
  scan(db, f.source);
  assert.deepEqual(rows(db, "tables").map((r) => r.path), ["src/repo.ts"]);
  files["src/repo.ts"] = 'export const all = (db) => db.query("SELECT * FROM users");\n';
  scan(db, f.source);
  assert.deepEqual(rows(db, "tables"), [{ path: "src/repo.ts", tables: ["users"] }], "its row follows the file");
  delete files["src/repo.ts"];
  scan(db, f.source);
  assert.deepEqual(rows(db, "tables"), [], "and goes with it");
});

const PROXY_FILES = {
  "src/shapes/rectangle.ts": "export class Rectangle {\n  setWidth(w: number) {\n    this.w = w;\n  }\n}\n",
  "src/shapes/square.ts": 'export class Square extends Rectangle {\n  setWidth(w: number) {\n    throw new Error("Not implemented");\n  }\n}\n',
  "src/store/store.ts": "export interface Store {\n  get(k: string): string;\n  put(k: string, v: string): void;\n}\n",
  "src/store/cache.ts": 'export class Cache implements Store {\n  get(k: string) {\n    const v = this.m.get(k);\n    return v ?? "";\n  }\n  put(k: string, v: string) {\n    throw new Error("Not implemented");\n  }\n}\n',
  "test/square.test.ts": "export class TSquare extends Rectangle {\n  setWidth(w: number) {}\n}\n",
};

// @req ARCH-30 DATA-16
test("Now keeps each file's L and I reads as its solid row, written with its scan and dropped with it; the one join over them gives Now's L and I flags, a test file none", () => {
  const db = openStore(":memory:");
  const f = fake(PROXY_FILES);
  scanCode(db, "/x", { source: f.source, now: () => 0, generated: () => false, roles: {} });
  const solid = rows(db, "solid");
  assert.deepEqual(solid.map((r) => r.path), ["src/shapes/rectangle.ts", "src/shapes/square.ts", "src/store/cache.ts", "src/store/store.ts"], "one row per source file that declares a type; none for test code");
  assert.deepEqual(solid[1]!.l, [{ name: "Square", kind: "class", bases: ["Rectangle"], line: 1, members: [{ name: "setWidth", line: 2, body: "refuses", callsSuper: false }] }]);
  assert.deepEqual(nowDesignFlags(db).map((x) => [x.family, x.key, x.path, x.evidence]), [
    ["solid-l", "Square.setWidth", "src/shapes/square.ts", "Square.setWidth refuses what its base Rectangle implements"],
    ["solid-i", "Cache : Store", "src/store/cache.ts", "Cache stubs put of Store while it implements get"],
  ]);
  const { "src/shapes/square.ts": _, ...rest } = PROXY_FILES;
  scanCode(db, "/x", { source: fake(rest).source, now: () => 0, generated: () => false, roles: {} });
  assert.deepEqual(nowDesignFlags(db).map((x) => x.key), ["Cache : Store"], "a file's row goes with it");
});

// @req ARCH-30 ARCH-22 ARCH-8
test("Now's Map draws each L and I flag on its file as likely, in the SOLID family after S, and its insights say each one with its evidence sentence", () => {
  const db = openStore(":memory:");
  scanCode(db, "/x", { source: fake(PROXY_FILES).source, now: () => 0, generated: () => false, roles: {} });
  const paths = Object.keys(PROXY_FILES).sort();
  const a = codebase(db, "/x", {}, { from: 0, now: 1, tree: () => ({ files: paths.map((path) => ({ path, bytes: 100 })), other: 0, capped: 0 }) });
  const flags = Object.fromEntries(a.map!.files.map((f) => [f.path, f.flags]));
  assert.deepEqual([flags["src/shapes/square.ts"], flags["src/store/cache.ts"], flags["src/shapes/rectangle.ts"], flags["test/square.test.ts"]], [[{ family: "solid-l", observed: false }], [{ family: "solid-i", observed: false }], [], []]);
  assert.deepEqual(MAP_FAMILIES.slice(0, 3), ["solid", "solid-l", "solid-i"]);
  const design = a.insights.filter((i) => i.kind === "liskov" || i.kind === "interface").map((i) => [i.kind, i.severity, i.title, i.evidence, i.focus, i.metric, !!i.why]);
  assert.deepEqual(design, [
    ["liskov", "warn", "Likely Liskov break: Square.setWidth", "Square.setWidth refuses what its base Rectangle implements.", "src/shapes/square.ts", "code.designBreaks", true],
    ["interface", "warn", "Likely interface too wide: Cache : Store", "Cache stubs put of Store while it implements get.", "src/store/cache.ts", "code.designBreaks", true],
  ]);
  assert.deepEqual(codebase(db, "/x", { focus: "src/store" }, { from: 0, now: 1 }).insights.filter((i) => i.kind === "liskov" || i.kind === "interface").map((i) => i.kind), ["interface"], "a module's insights keep its own files' flags");
});

// @req ARCH-35 ARCH-38
test("Now keeps the replay's notes beside its tables (a partly read namespace, a disagreement of models and migrations), and the db: answer says them, as History's db: panel does at the playhead", () => {
  const model = "from django.db import models\n\nclass Order(models.Model):\n    total = models.IntegerField()\n    note = models.TextField()\n";
  const migration = 'from django.db import migrations, models\n\nclass Migration(migrations.Migration):\n    dependencies = []\n    operations = [\n        migrations.CreateModel(name="Order", fields=[("id", models.AutoField(primary_key=True)), ("total", models.IntegerField())]),\n    ]\n';
  const alembic = 'from alembic import op\nimport sqlalchemy as sa\nrevision = "a"\ndown_revision = None\n\ndef upgrade():\n    op.execute("drop table t")\n';
  const files = { "shop/models.py": model, "shop/migrations/0001_initial.py": migration, "migrations/versions/a.py": alembic };
  assert.deepEqual(nowEntities(Object.entries(files).map(([path, text]) => ({ path, text }))).filter((e) => e.kind === "partly" || e.kind === "disagreement").map((e) => [e.kind, e.path, e.attrs.namespace]), [["partly", null, "alembic:migrations"], ["disagreement", null, "django:shop"]]);
  const db = openStore(":memory:");
  scanCode(db, "/x", { source: fake(files).source, now: () => 0, generated: () => false, roles: {} });
  const notes = [
    "alembic:migrations is partly read: execute in migrations/versions/a.py (line 7) aren't followed, so its tables may differ.",
    "django:shop's django models and its migrations disagree: only the models have shop_order.note.",
  ];
  assert.deepEqual(codebase(db, "/x", { focus: "db:" }, { from: 0, now: 1 }).schemaNotes, notes);
  assert.deepEqual(codebase(db, "/x", { focus: "db:django:shop.shop_order" }, { from: 0, now: 1 }).schemaNotes, notes, "each of db:'s levels");
  assert.equal(codebase(db, "/x", { focus: "api:" }, { from: 0, now: 1 }).schemaNotes, undefined, "api: has none");
  assert.equal(codebase(db, "/x", {}, { from: 0, now: 1 }).schemaNotes, undefined);
});

// @req ARCH-41 DATA-16
test("Now's Infra entities (2.15): a workflow's jobs, a Dockerfile's stages (a nameless one by #ordinal), a compose file's services and a Terraform file's resources, each its file's row keyed by its path, with its relations as eids as History's are (the Actions reader keeps only needs a job of the workflow answers); never a value", () => {
  const files = [
    { path: ".github/workflows/ci.yml", text: "on: push\nenv:\n  TOKEN: s3cr3t-token\njobs:\n  build:\n    runs-on: x\n  test:\n    needs: [build, lint]\n    runs-on: x\n" },
    { path: "Dockerfile", text: "ARG PASS=hunter2-pass\nFROM node:24 AS deps\nFROM deps\n" },
    { path: "compose.yaml", text: "services:\n  db:\n    image: postgres\n    environment:\n      PASS: hunter2-pass\n  web:\n    depends_on: [db]\n" },
    { path: "infra/main.tf", text: 'resource "aws_s3_bucket" "logs" {\n  bucket = "default-db-pass"\n}\n' },
  ];
  const got = nowEntities(files);
  const eid = (kind: string, path: string, ...key: string[]) => hashFid(kind, path, ...key);
  const wf = ".github/workflows/ci.yml";
  assert.deepEqual(got.map((e) => [e.kind, e.eid, e.path, e.attrs]), [
    ["job", eid("job", wf, "build"), wf, { id: "build", needs: [] }],
    ["job", eid("job", wf, "test"), wf, { id: "test", needs: [eid("job", wf, "build")] }],
    ["stage", eid("stage", "Dockerfile", "deps"), "Dockerfile", { name: "deps", from: null }],
    ["stage", eid("stage", "Dockerfile", "#1"), "Dockerfile", { name: "#1", from: eid("stage", "Dockerfile", "deps") }],
    ["service", eid("service", "compose.yaml", "db"), "compose.yaml", { key: "db", dependsOn: [] }],
    ["service", eid("service", "compose.yaml", "web"), "compose.yaml", { key: "web", dependsOn: [eid("service", "compose.yaml", "db")] }],
    ["resource", eid("resource", "infra/main.tf", "aws_s3_bucket", "logs"), "infra/main.tf", { type: "aws_s3_bucket", name: "logs" }],
  ]);
  const all = JSON.stringify(got);
  for (const secret of ["s3cr3t-token", "hunter2-pass", "default-db-pass"]) assert.ok(!all.includes(secret), secret);
});
