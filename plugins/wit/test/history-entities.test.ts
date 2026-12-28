// Entities over time (QUAL-14, plan §3 and §5 "Entities over time"): a blob's detector output read into
// one shape (`readOf`), each entity's eid (endpoint, CI job, Docker stage, compose service; tables and
// columns are the schema replay's), its relations kept in its attrs, and the mounts that prefix a router
// in another file resolved against the file set at a commit (mounts.ts).
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import type { DatabaseSync } from "node:sqlite";
import { test } from "node:test";
import { advancer, emptyState, type FileAt } from "../src/analyze/history/advance.ts";
import { scanBlob } from "../src/analyze/code/scan.ts";
import { configAt } from "../src/analyze/history/edges.ts";
import { hashFid, moduleKey } from "../src/analyze/history/findings.ts";
import { detectorRead, entitiesAt, entityChangesIn, mountsAt } from "../src/analyze/history/entity-read.ts";
import { filesAt, FOLDED, folder, symbolsAt } from "../src/analyze/history/fold.ts";
import { normalise } from "../src/core/config.ts";
import { forkTo } from "../src/core/history.ts";
import { getMeta } from "../src/core/store.ts";
import { foldAll, metadata, prepared } from "./history-helpers.ts";
import { tmp } from "./sdlc-helpers.ts";
import { build } from "./sim/build/scenario.ts";
import { entityTruth } from "./sim/lifecycle.ts";
import { type Entity, entityStates, type Scenario } from "./sim/scenario-types.ts";
import { cid } from "./sim/scenarios/code.ts";
import { infra } from "./sim/scenarios/infra.ts";
import { endpointEid, type EntityRead, fileEntities, jobEid, readOf, resourceEid, serviceEid, stageEid } from "../src/analyze/history/entities.ts";
import { downstream, MAX_PATHS, type MountEdge, moduleKeys, mountsOf, routerPaths, specKeys } from "../src/analyze/history/mounts.ts";

const read = (r: Partial<EntityRead>): EntityRead => ({ endpoints: [], bases: [], exports: [], mounts: [], jobs: [], stages: [], services: [], resources: [], ...r });
const parsed = (rows: { kind: string; eid: string; owner: number | null; attrs: string }[]) => rows.map((r) => ({ ...r, attrs: JSON.parse(r.attrs) }));

// @req QUAL-14
test("a blob's detector payloads read as one shape: each well-formed item kept, a list or item of the wrong shape and a payload that isn't JSON left out, never thrown on", () => {
  const a = JSON.stringify({
    endpoints: [{ method: "GET", template: "/users", handler: "list", router: "r" }, { method: "POST", template: "/users", handler: null }, { method: 1, template: "/x" }, { method: "GET", template: "/z", router: 5 }, "junk"],
    bases: [{ router: "r", prefix: "/api" }, { router: "r" }],
    exports: [{ name: "default", router: "r" }],
    mounts: [{ parent: "app", prefix: "/v2", child: "router", from: "./users" }, { prefix: "/x", child: "inner" }, { parent: "app", prefix: "/y", child: "c", from: 3 }],
  });
  const b = JSON.stringify({ jobs: [{ id: "build" }, { id: "test", needs: ["build"] }, { id: "bad", needs: ["x", 2] }], stages: [{ name: "deps" }, { name: null, from: "deps" }], services: [{ key: "db" }, { key: "web", dependsOn: ["db"] }], resources: [{ type: "aws_s3_bucket", name: "logs" }, { type: "aws_instance" }], endpoints: "not a list" });
  assert.deepEqual(readOf([a, "{not json", "null", "[1]", b]), {
    endpoints: [{ method: "GET", template: "/users", handler: "list", router: "r" }, { method: "POST", template: "/users", handler: null, router: "" }],
    bases: [{ router: "r", prefix: "/api" }],
    exports: [{ name: "default", router: "r" }],
    mounts: [{ parent: "app", prefix: "/v2", child: "router", from: "./users" }, { parent: "", prefix: "/x", child: "inner", from: null }],
    jobs: [{ id: "build", needs: [] }, { id: "test", needs: ["build"] }],
    stages: [{ name: "deps", from: null }, { name: null, from: "deps" }],
    services: [{ key: "db", dependsOn: [] }, { key: "web", dependsOn: ["db"] }],
    resources: [{ type: "aws_s3_bucket", name: "logs" }],
  });
  assert.equal(readOf([]), null, "no payload");
  assert.equal(readOf(["{}", JSON.stringify({ endpoints: [{ method: "GET" }] })]), null, "nothing well-formed");
});

// @req QUAL-14
test("each kind's eid is the plan's: an endpoint by method, router-local template and handler symbol lineage, a CI job, Docker stage and compose service by their file's lineage and key, a Terraform resource by its file's lineage, type and name; distinct kinds never share one", () => {
  assert.equal(endpointEid("GET", "/users", 7), hashFid("endpoint", "GET", "/users", 7));
  assert.equal(jobEid(3, "build"), hashFid("job", 3, "build"));
  assert.equal(stageEid(3, "deps"), hashFid("stage", 3, "deps"));
  assert.equal(serviceEid(3, "db"), hashFid("service", 3, "db"));
  assert.equal(resourceEid(3, "aws_s3_bucket", "logs"), hashFid("resource", 3, "aws_s3_bucket", "logs"));
  assert.equal(new Set([jobEid(3, "x"), stageEid(3, "x"), serviceEid(3, "x"), resourceEid(3, "x", "x")]).size, 4);
  assert.notEqual(endpointEid("GET", "/", 3), endpointEid("GET", "/", "f3::"), "a lineage and a fallback key never collide");
});

// @req QUAL-14
test("a file's entities: an endpoint's handler resolved to its symbol lineage (else keyed by its file, router and handler name), its resolved paths in attrs; jobs, stages and services with their relations as eids, `?<name>` when unknown; Terraform resources by type and name", () => {
  const r = read({
    endpoints: [
      { method: "GET", template: "/users", handler: "list", router: "r" },
      { method: "GET", template: "/users", handler: "list", router: "admin" },
      { method: "POST", template: "/", handler: null, router: "r" },
      { method: "DELETE", template: "/users/{id}", handler: "elsewhere.remove", router: "r" },
    ],
    jobs: [{ id: "build", needs: [] }, { id: "test", needs: ["lint", "build"] }],
    stages: [{ name: "Deps", from: null }, { name: null, from: "deps" }, { name: "final", from: "node:24" }],
    services: [{ key: "web", dependsOn: ["db", "cache"] }, { key: "db", dependsOn: [] }],
    resources: [{ type: "aws_s3_bucket", name: "logs" }],
  });
  const paths: Record<string, string[]> = { r: ["/api"], admin: ["/admin", "/"] };
  const rows = parsed(fileEntities(9, r, (name) => (name === "list" ? 41 : null), (router) => paths[router]!));
  const ep = (m: string, t: string, h: number | string) => endpointEid(m, t, h);
  assert.deepEqual(rows, [
    { kind: "endpoint", eid: ep("GET", "/users", 41), owner: 9, attrs: { method: "GET", template: "/users", handler: 41, paths: ["/admin/users", "/api/users", "/users"] } },
    { kind: "endpoint", eid: ep("POST", "/", "f9:r:"), owner: 9, attrs: { method: "POST", template: "/", handler: null, paths: ["/api/"] } },
    { kind: "endpoint", eid: ep("DELETE", "/users/{id}", "f9:r:elsewhere.remove"), owner: 9, attrs: { method: "DELETE", template: "/users/{id}", handler: null, paths: ["/api/users/{id}"] } },
    { kind: "job", eid: jobEid(9, "build"), owner: 9, attrs: { id: "build", needs: [] } },
    { kind: "job", eid: jobEid(9, "test"), owner: 9, attrs: { id: "test", needs: ["?lint", jobEid(9, "build")].sort() } },
    { kind: "stage", eid: stageEid(9, "Deps"), owner: 9, attrs: { name: "Deps", from: null } },
    { kind: "stage", eid: stageEid(9, "#1"), owner: 9, attrs: { name: "#1", from: stageEid(9, "Deps") } },
    { kind: "stage", eid: stageEid(9, "final"), owner: 9, attrs: { name: "final", from: null } },
    { kind: "service", eid: serviceEid(9, "web"), owner: 9, attrs: { key: "web", dependsOn: ["?cache", serviceEid(9, "db")].sort() } },
    { kind: "service", eid: serviceEid(9, "db"), owner: 9, attrs: { key: "db", dependsOn: [] } },
    { kind: "resource", eid: resourceEid(9, "aws_s3_bucket", "logs"), owner: 9, attrs: { type: "aws_s3_bucket", name: "logs" } },
  ]);
  assert.deepEqual(fileEntities(1, read({}), () => null, () => [""]), []);
});

// @req QUAL-14
test("a module specifier resolves against its file's folder to the keys a file answers to: its path without extension, an index file its folder too; a bare or root-escaping specifier names nothing", () => {
  assert.deepEqual(moduleKeys("src/routes/users.ts"), ["src/routes/users"]);
  assert.deepEqual(moduleKeys("src/routes/index.js"), ["src/routes/index", "src/routes"]);
  assert.deepEqual(moduleKeys("index.ts"), ["index", ""]);
  assert.deepEqual(moduleKeys("Makefile"), ["Makefile"]);
  assert.deepEqual(specKeys("src/app.ts", "./routes/users"), ["src/routes/users"]);
  assert.deepEqual(specKeys("src/app.ts", "./routes/users.js"), ["src/routes/users.js", "src/routes/users"]);
  assert.deepEqual(specKeys("src/api/app.ts", "../lib/./r.controller"), ["src/lib/r.controller", "src/lib/r"]);
  assert.deepEqual(specKeys("src/app.ts", "."), ["src"]);
  assert.deepEqual(specKeys("app.ts", ".."), []);
  assert.deepEqual(specKeys("app.ts", "../x"), []);
  assert.deepEqual(specKeys("src/app.ts", "express"), []);
});

// @req QUAL-14
test("a file's mounts resolve each child: in the file itself, or the router another file exports under the child's name, found by its module keys; what can't be found gives no edge but is still wanted", () => {
  const files = new Map([["src/routes/users", 5], ["src/routes", 6]]);
  const exports = new Map([[5, [{ name: "router", router: "r" }]], [6, [{ name: "default", router: "main" }]]]);
  const r = read({
    mounts: [
      { parent: "app", prefix: "/v2", child: "router", from: "./routes/users" },
      { parent: "app", prefix: "/v2", child: "router", from: "./routes/users.js" },
      { parent: "app", prefix: "/", child: "default", from: "./routes" },
      { parent: "app", prefix: "/inner", child: "local", from: null },
      { parent: "app", prefix: "/gone", child: "router", from: "./missing" },
      { parent: "app", prefix: "/noexport", child: "other", from: "./routes/users" },
    ],
  });
  const m = mountsOf(1, "src/app.ts", r, (k) => files.get(k), (id) => exports.get(id));
  assert.deepEqual(m.edges.map(({ src, dst, at, parent, child }) => ({ src, dst, at, parent, child })), [
    { src: 1, dst: 5, at: "/v2", parent: "app", child: "r" },
    { src: 1, dst: 6, at: "/", parent: "app", child: "main" },
    { src: 1, dst: 1, at: "/inner", parent: "app", child: "local" },
  ], "the same mount named twice is one edge");
  assert.equal(m.edges[0]!.prefix, JSON.stringify(["/v2", "app", "r"]), "the prefix column names both routers, so two of one file stay apart");
  assert.deepEqual(m.wants, ["src/routes/users", "src/routes/users.js", "src/routes", "src/missing"]);
  assert.deepEqual(mountsOf(1, "src/app.ts", read({ mounts: [{ parent: "", prefix: "/", child: "x", from: "./routes" }] }), () => 6, () => undefined).edges, [], "a file with no exports");
});

const edge = (src: number, dst: number, at: string, parent = "", child = ""): MountEdge => ({ src, dst, at, parent, child, prefix: JSON.stringify([at, parent, child]) });

// @req QUAL-14
test("a router's paths are every chain of mounts down to it from a root, each prefix and base joined with one slash; a router no mount reaches is a root at its base; a cycle is cut where it closes; at most 32 paths", () => {
  const into = new Map<number, MountEdge[]>([
    [2, [edge(1, 2, "/api", "app", "users"), edge(1, 2, "/v2", "app", "users"), edge(1, 2, "/x", "app", "other")]],
    [3, [edge(2, 3, "/admin", "users", "r")]],
    // 4 and 5 mount each other, and nothing else reaches them.
    [4, [edge(5, 4, "/b", "r", "r")]],
    [5, [edge(4, 5, "/a", "r", "r")]],
  ]);
  const bases: Record<string, string> = { "2 users": "/u", "1 app": "/root" };
  const paths = (f: number, r: string) => routerPaths(f, r, (d) => into.get(d) ?? [], (ff, rr) => bases[`${ff} ${rr}`] ?? "");
  assert.deepEqual(paths(1, "app"), ["/root"]);
  assert.deepEqual(paths(9, ""), ["/"]);
  assert.deepEqual(paths(2, "users"), ["/root/api/u", "/root/v2/u"]);
  assert.deepEqual(paths(3, "r"), ["/root/api/u/admin", "/root/v2/u/admin"]);
  assert.deepEqual(paths(4, "r"), ["/b"], "4 is reached from 5, whose only mount (from 4) closes the cycle: 5 is a root");
  assert.deepEqual(paths(5, "r"), ["/a"]);
  // A diamond of many levels: 2^k chains, capped.
  const wide = new Map<number, MountEdge[]>();
  for (let k = 1; k <= 8; k++) wide.set(k, [edge(k - 1, k, `/a${k}`), edge(k - 1, k, `/b${k}`)]);
  const got = routerPaths(8, "", (d) => wide.get(d) ?? [], () => "");
  assert.equal(got.length, MAX_PATHS);
  assert.deepEqual(got, [...got].sort());
});

// @req QUAL-14
test("what a changed mount reaches: the routers' files under it, through every mount on from them, each once", () => {
  const out = new Map<number, MountEdge[]>([[1, [edge(1, 2, "/a"), edge(1, 3, "/b")]], [2, [edge(2, 4, "/c")]], [4, [edge(4, 2, "/d")]]]);
  assert.deepEqual([...downstream([2], (s) => out.get(s) ?? [])].sort(), [2, 4]);
  assert.deepEqual([...downstream([1, 9], (s) => out.get(s) ?? [])].sort(), [1, 2, 3, 4, 9]);
});

// ---------------------------------------------------------------- folded: entity_spans and mount_spans

const T0 = Date.UTC(2026, 3, 1);
const HOUR = 3_600_000;
const sum = (name: string) => `export function ${name}(xs: number[]): number {\n  let t = 0;\n  for (const x of xs) {\n    if (x > 2) t += x * 2;\n    else t -= 1;\n  }\n  return t > 3 ? t : 0;\n}\n`;
const make = (name: string) => `export function ${name}(body: { name: string }): string {\n  const parts = body.name.split(" ");\n  const first = parts[0] ?? "";\n  return first.length > 0 ? first.toUpperCase() : "anonymous";\n}\n`;
const routes = (list: string, create: boolean) =>
  `import { Router } from "express";\nexport const router = Router();\nrouter.get("/users", ${list});\n${create ? `router.post("/users", create);\n` : ""}${sum(list)}${create ? make("create") : ""}`;
const app = (prefix: string, from: string) =>
  `import express from "express";\nimport { router as users } from "${from}";\nimport { router as admin } from "./routes/admin";\nconst app = express();\napp.use("${prefix}", users);\napp.use("/admin", admin);\nexport default app;\n`;
const admin =
  `import { Router } from "express";\nimport { ok } from "./health";\nexport const router = Router({ prefix: "/v1" });\nrouter.get("/stats", Stats.show);\nrouter.get("/health", ok);\n` +
  `export class Stats {\n  static show(q: { day: number }): number {\n    const d = q.day * 24;\n    const h = d > 48 ? d - 48 : d + 1;\n    return h % 7 === 0 ? h : h * 2;\n  }\n}\n`;
const ci = (lint: boolean) => `jobs:\n${lint ? "  lint:\n    runs-on: x\n" : ""}  build:\n    runs-on: x\n  test:\n    needs: [build${lint ? ", lint" : ""}]\n`;
const e = (id: string, kind: string, name: string, attrs?: Record<string, unknown>): Entity => ({ id, kind, name, ...(attrs ? { attrs } : {}) });

/**
 * Seven commits: app.ts mounts users.ts's router at /api, and admin.ts's, which doesn't exist yet;
 * migrations, a workflow and a Dockerfile (c0). The users router moves to /v2 (c1: app.ts alone);
 * create arrives, and admin.ts with its own prefix, a method handler and an imported one (c2); list is renamed index (c3); users.ts moves to people.ts (c4);
 * orgs, a users foreign key and a lint job the tests need (c5); create, admin.ts and a stage go (c6).
 */
const SCENARIO: Scenario = {
  name: "entities",
  expect: {},
  steps: [
    {
      id: "c0", at: T0, msg: "feat: users api",
      files: {
        "src/app.ts": app("/api", "./routes/users"),
        "src/routes/users.ts": routes("list", false),
        "db/migrations/001_users.sql": "CREATE TABLE users (id integer primary key, name text);\n",
        ".github/workflows/ci.yml": ci(false),
        Dockerfile: "FROM node:24 AS deps\nFROM deps AS app\n",
      },
      entities: { adds: [e("ep:GET /users", "endpoint", "GET /api/users"), e("db:users", "table", "users"), e("db:users.id", "column", "id"), e("db:users.name", "column", "name"), e("ci:build", "job", "build"), e("ci:test", "job", "test", { needs: ["ci:build"] }), e("docker:deps", "stage", "deps"), e("docker:app", "stage", "app", { from: "docker:deps" })] },
    },
    { id: "c1", at: T0 + HOUR, msg: "refactor: the users api moves to /v2", files: { "src/app.ts": app("/v2", "./routes/users") }, entities: { changes: [e("ep:GET /users", "endpoint", "GET /v2/users")] } },
    { id: "c2", at: T0 + 2 * HOUR, msg: "feat: create users, and admin", files: { "src/routes/users.ts": routes("list", true), "src/routes/admin.ts": admin }, entities: { adds: [e("ep:POST /users", "endpoint", "POST /v2/users"), e("ep:GET /stats", "endpoint", "GET /admin/v1/stats"), e("ep:GET /health", "endpoint", "GET /admin/v1/health")] } },
    { id: "c3", at: T0 + 3 * HOUR, msg: "refactor: list is index", files: { "src/routes/users.ts": routes("index", true) } },
    { id: "c4", at: T0 + 4 * HOUR, msg: "refactor: users routes are people's", files: { "src/routes/users.ts": null, "src/routes/people.ts": routes("index", true), "src/app.ts": app("/v2", "./routes/people") } },
    {
      id: "c5", at: T0 + 5 * HOUR, msg: "feat: orgs, and lint",
      files: { "db/migrations/002_orgs.sql": "CREATE TABLE orgs (id integer primary key);\nALTER TABLE users ADD COLUMN org_id integer REFERENCES orgs(id);\n", ".github/workflows/ci.yml": ci(true) },
      entities: { adds: [e("db:orgs", "table", "orgs"), e("db:orgs.id", "column", "id"), e("db:users.org_id", "column", "org_id"), e("ci:lint", "job", "lint")], changes: [e("db:users", "table", "users", { fks: ["db:orgs"] }), e("ci:test", "job", "test", { needs: ["ci:build", "ci:lint"] })] },
    },
    { id: "c6", at: T0 + 6 * HOUR, msg: "chore: create, admin and the app stage go", files: { "src/routes/people.ts": routes("index", false), "src/routes/admin.ts": null, Dockerfile: "FROM node:24 AS deps\n" }, entities: { removes: ["ep:POST /users", "ep:GET /stats", "ep:GET /health", "docker:app"] } },
  ],
};

/**
 * A stand-in for the scan pass's detectors, over this fixture's own idioms: Express routes on
 * a `Router()` export, `use` mounts of imported routers, a workflow's jobs and needs, Dockerfile stages.
 */
function stub(text: string): Record<string, unknown[]> | null {
  const out: Record<string, unknown[]> = { endpoints: [], bases: [], exports: [], mounts: [], jobs: [], stages: [] };
  const imports = new Map<string, { name: string; from: string }>();
  for (const m of text.matchAll(/import \{ (\w+)(?: as (\w+))? \} from "(\.[^"]*)"/g)) imports.set(m[2] ?? m[1]!, { name: m[1]!, from: m[3]! });
  for (const m of text.matchAll(/export const (\w+) = Router\((?:\{ prefix: "([^"]*)" \})?\)/g)) {
    out.exports!.push({ name: m[1], router: m[1] });
    if (m[2]) out.bases!.push({ router: m[1], prefix: m[2] });
  }
  for (const m of text.matchAll(/(\w+)\.(get|post)\("([^"]*)", ([\w.]+)\)/g)) out.endpoints!.push({ method: m[2]!.toUpperCase(), template: m[3], handler: m[4], router: m[1] });
  for (const m of text.matchAll(/(\w+)\.use\("([^"]*)", (\w+)\)/g)) out.mounts!.push({ parent: m[1], prefix: m[2], child: imports.get(m[3]!)?.name ?? m[3], from: imports.get(m[3]!)?.from ?? null });
  if (/^jobs:/m.test(text)) for (const m of text.matchAll(/^ {2}([\w-]+):\n(?: {4}runs-on: \w+\n)?(?: {4}needs: \[([^\]]*)\]\n)?/gm)) out.jobs!.push({ id: m[1], needs: m[2] ? m[2].split(", ") : [] });
  for (const m of text.matchAll(/^FROM (\S+)(?: AS (\S+))?$/gm)) out.stages!.push({ name: m[2] ?? null, from: m[1] });
  return Object.values(out).some((l) => l.length) ? out : null;
}

const blobText = (root: string, oid: string) => execFileSync("git", ["cat-file", "blob", oid], { cwd: root, encoding: "utf8" });
/** The stand-in's output for every blob History holds, as the scan pass writes it: one row per blob, plus an older version and another detector's malformed row that must not count. */
function detect(db: DatabaseSync, root: string) {
  const put = db.prepare("insert or replace into detector_out (blob_id, detector_id, detector_version, path_class, payload) values (?, ?, ?, ?, ?)");
  for (const b of db.prepare("select id, oid from blobs").all() as { id: number; oid: string }[]) {
    const text = blobText(root, b.oid);
    const p = stub(text);
    if (p) put.run(b.id, "stub", 2, "test", JSON.stringify(p));
    if (text.startsWith("FROM")) put.run(b.id, "stub", 1, "test", JSON.stringify({ stages: [{ name: "older" }] }));
    if (text.startsWith("jobs:")) put.run(b.id, "other", 1, "test", JSON.stringify({ jobs: "not a list" }));
  }
}
/** The fold's options: the schema replay reads a blob's text from git, as the filler would. */
const opts = (root: string) => ({ text: (f: FileAt) => blobText(root, f.oid) });

async function folded(fresh = false, base = 0) {
  const dir = tmp("wit-entities-");
  build(SCENARIO, dir);
  const db = await prepared(dir);
  detect(db, dir);
  const dirty = foldAll(db, dir, base, 6, fresh, normalise({}), opts(dir));
  return { db, dir, dirty };
}

/** A folded entity by the scenario's declared id. */
function idOf(c: { kind: string; attrs: Record<string, unknown> }): string {
  const a = c.attrs as { method?: string; template?: string; name?: string; key?: string; id?: string };
  if (c.kind === "endpoint") return `ep:${a.method} ${a.template}`;
  if (c.kind === "table") return `db:${a.name}`;
  if (c.kind === "column") return `db:${a.key!.split(".").slice(-2).join(".")}`;
  return c.kind === "job" ? `ci:${a.id}` : `docker:${a.name}`;
}

// @req QUAL-14 ARCH-35 DEF-6
test("folded commit by commit, each range's entities added, changed and removed, and the commit that made each so, equal the lifecycle oracle's: endpoints, tables, columns, CI jobs and Docker stages", async () => {
  const { db } = await folded();
  assert.equal(getMeta(db, FOLDED), "6");
  for (let a = 0; a <= 6; a++)
    for (let b = a; b <= 6; b++) {
      const got = entityChangesIn(db, a, b).map((c) => ({ id: idOf(c), kind: c.kind, class: c.class, step: `c${c.pos}` })).sort((x, y) => x.id.localeCompare(y.id));
      assert.deepEqual(got, entityTruth(SCENARIO, `c${a}`, `c${b}`), `range c${a}..c${b}`);
    }
  assert.throws(() => entityChangesIn(db, 3, 1), /3 is after 1/);
  const at = (pos: number) => entitiesAt(db, pos).map((x) => `${idOf(x)} ${JSON.stringify(x.attrs)}`).sort();
  const ep = entitiesAt(db, 4).find((x) => idOf(x) === "ep:GET /users")!;
  const index = symbolsAt(db, 4).find((x) => x.name === "index")!;
  assert.deepEqual([ep.attrs.handler, ep.attrs.paths, ep.owner], [index.lineage, ["/v2/users"], [...filesAt(db, 4)].find(([, p]) => p === "src/routes/people.ts")![0]], "the handler's symbol lineage in attrs, owned by the file the route is in");
  assert.deepEqual(at(3), at(4), "a handler renamed (c3) and its file moved (c4) keep their endpoints as they were");
  const test_ = entitiesAt(db, 5).find((x) => idOf(x) === "ci:test")!;
  const lint = entitiesAt(db, 5).find((x) => idOf(x) === "ci:lint")!;
  assert.ok((test_.attrs.needs as string[]).includes(lint.eid), "a job's needs are eids");
});

/** History's Infra kinds as the scenarios declare them (sim/infra.ts), and each entity's name there. */
const SIM_KIND: Record<string, [string, (a: Record<string, unknown>) => string]> = {
  job: ["ci-job", (a) => String(a.id)],
  stage: ["docker-stage", (a) => String(a.name)],
  service: ["compose-service", (a) => String(a.key)],
  resource: ["tf-resource", (a) => `${a.type}.${a.name}`],
};

// @req ARCH-41 DEF-6
test("the infra scenario (DEF-6's catalogue), folded with the real scan pass, matches the oracle at 1.0: every range's CI jobs, Docker stages, compose services and Terraform resources added, changed and removed, at the commit that made each so", async () => {
  const dir = tmp("wit-infra-");
  build(infra, dir);
  const db = await prepared(dir);
  const last = infra.steps.length - 1;
  foldAll(db, dir, 0, last);
  // Each declared entity's id by its kind and name (each unique in the scenario).
  const ids = new Map<string, string>();
  for (const state of entityStates(infra).values()) for (const e of state.values()) ids.set(`${e.kind} ${e.name}`, e.id);
  const idOf = (c: { kind: string; attrs: Record<string, unknown> }) => {
    const [kind, name] = SIM_KIND[c.kind]!;
    return { id: ids.get(`${kind} ${name(c.attrs)}`) ?? `${kind} ${name(c.attrs)} (not declared)`, kind };
  };
  let ranges = 0;
  let changes = 0;
  for (let a = 0; a <= last; a++)
    for (let b = a; b <= last; b++) {
      const got = entityChangesIn(db, a, b).map((c) => ({ ...idOf(c), class: c.class, step: cid(c.pos) })).sort((x, y) => x.id.localeCompare(y.id));
      const want = entityTruth(infra, cid(a), cid(b));
      assert.deepEqual(got, want, `range ${cid(a)}..${cid(b)}`);
      ranges++;
      changes += want.length;
    }
  assert.deepEqual([ranges, changes > 0, new Set(entityTruth(infra, cid(0), cid(last)).map((e) => e.kind)).size], [45, true, 4], "every kind is checked, over every range");
  // The oracle's answers the header gives, so the match above is never over an empty truth.
  const brief = (a: number, b: number) => entityTruth(infra, cid(a), cid(b)).map((e) => `${e.class} ${e.id} @${e.step}`);
  assert.deepEqual(brief(1, 5), ["added ci:.github/workflows/ci.yml#lint @c02", "changed ci:.github/workflows/ci.yml#test @c02", "added compose:compose.yaml#db @c03", "added compose:compose.yaml#web @c03", "added tf:infra#aws_iam_role.ci @c04", "added tf:infra#aws_s3_bucket.logs @c04"], "v1.0.0 → v1.1.0");
  assert.deepEqual(brief(5, 7), ["changed compose:compose.yaml#web @c06", "removed docker:Dockerfile#app @c06", "removed tf:infra#aws_iam_role.ci @c06"], "v1.1.0 → v1.2.0");
});

// @req QUAL-14
test("a commit that edits only the mounting file closes and opens its mount and changes the paths of the router's endpoints, whose file is in its dirty set; a router file appearing later is mounted then", async () => {
  const { db, dirty } = await folded();
  const id = (pos: number, path: string) => [...filesAt(db, pos)].find(([, p]) => p === path)![0];
  const [appId, users] = [id(0, "src/app.ts"), id(0, "src/routes/users.ts")];
  const mounts = (pos: number) => mountsAt(db, pos).map((m) => `${m.src === appId ? "app" : m.src} > ${m.dst === users ? "users" : "admin"} ${m.prefix}`);
  assert.deepEqual(mounts(0), [`app > users ${JSON.stringify(["/api", "app", "router"])}`], "admin.ts doesn't exist: no edge");
  assert.deepEqual(mounts(1), [`app > users ${JSON.stringify(["/v2", "app", "router"])}`]);
  assert.deepEqual(mounts(2).sort(), [`app > admin ${JSON.stringify(["/admin", "app", "router"])}`, `app > users ${JSON.stringify(["/v2", "app", "router"])}`], "app.ts unchanged, admin.ts arrives: mounted");
  assert.deepEqual(mounts(4), mounts(3), "users.ts moved to people.ts and app.ts following it: the same mount");
  assert.deepEqual(mounts(6), mounts(1), "admin.ts gone: its mount closes");
  assert.deepEqual(dirty.get(1), [appId, users].sort((a, b) => a - b), "c1 touched app.ts alone; users.ts is reached through the mount");
  const rows = db.prepare("select from_pos, to_pos from mount_spans where src_lineage = ? and dst_lineage = ? order by from_pos").all(appId, users).map((r) => ({ ...r }));
  assert.deepEqual(rows, [{ from_pos: 0, to_pos: 1 }, { from_pos: 1, to_pos: null }]);
});

/** Every entity and mount row, by what it names: a handler by its function's name and birth, a file by its first path. */
function dump(db: DatabaseSync) {
  const first = db.prepare("select p.path from file_spans f join paths p on p.id = f.path_id where f.lineage = ? order by f.from_pos limit 1");
  const file = (id: unknown) => (id === null ? null : (first.get(id as number) as { path: string }).path);
  const fn = db.prepare("select s.name, l.born_pos as b from symbol_spans s join symbol_lineages l on l.id = s.symbol_lineage where s.symbol_lineage = ? order by s.from_pos limit 1");
  const sym = (id: unknown) => {
    const r = fn.get(id as number) as { name: string; b: number };
    return `${r.name}@${r.b}`;
  };
  const entities = (db.prepare("select kind, owner_lineage as owner, attrs_json, from_pos, to_pos from entity_spans").all() as { kind: string; owner: number | null; attrs_json: string; from_pos: number; to_pos: number | null }[]).map((r) => {
    const attrs = JSON.parse(r.attrs_json) as Record<string, unknown>;
    if (typeof attrs.handler === "number") attrs.handler = sym(attrs.handler);
    return JSON.stringify({ ...r, owner: file(r.owner), attrs_json: attrs });
  });
  const mounts = (db.prepare("select src_lineage as src, dst_lineage as dst, prefix, from_pos, to_pos from mount_spans").all() as { src: number; dst: number }[]).map((r) => JSON.stringify({ ...r, src: file(r.src), dst: file(r.dst) }));
  return { entities: entities.sort(), mounts: mounts.sort() };
}

// @req QUAL-14 DATA-15
test("entities and mounts fold to the same rows however the fold is stopped, rewritten or folded from a later base onto earlier history (a seam), each endpoint's eid following its handler's adopted lineage", async () => {
  const { db: straight, dir } = await folded();
  const want = dump(straight);
  const { db: restarted } = await folded(true);
  assert.deepEqual(dump(restarted), want, "a filler stopped after every transaction");
  const { db } = await folded();
  db.exec("begin");
  forkTo(db, 3);
  db.exec("commit");
  await metadata(db, dir);
  foldAll(db, dir, 0, 6, false, normalise({}), opts(dir));
  assert.deepEqual(dump(db), want, "a rewrite at 3, refolded");
  for (const fresh of [false, true]) {
    const { db: seamed } = await folded(fresh, 3);
    foldAll(seamed, dir, 0, 6, fresh, normalise({}), opts(dir));
    assert.equal(getMeta(seamed, "fold_base"), "0");
    assert.deepEqual(dump(seamed), want, `a seam at 3, ${fresh ? "stopped after every transaction" : "in one go"}`);
    const fns = new Map(symbolsAt(seamed, 6).map((x) => [x.lineage, x.name]));
    for (const x of entitiesAt(seamed, 6).filter((x) => x.kind === "endpoint")) assert.ok(fns.has(x.attrs.handler as number), "every endpoint names a live symbol lineage");
    assert.equal(folder(seamed, normalise({}), opts(dir)).step(0, 6).kind, "done");
  }
});

// @req QUAL-14
test("a blob's detector output is each detector's newest version, merged; a blob none read has none; with no text to read, the fold keeps no tables or columns", async () => {
  const { db, dir } = await folded();
  const blobOf = (path: string) => (db.prepare("select f.blob_id as b from file_spans f join paths p on p.id = f.path_id where p.path = ? order by f.from_pos limit 1").get(path) as { b: number }).b;
  assert.deepEqual(
    detectorRead(db, blobOf("Dockerfile"))!.stages,
    [{ name: "deps", from: null }, { name: "app", from: "deps" }, { name: "deps", from: "node:24" }, { name: "app", from: "deps" }],
    "the scan pass's own infra row (2.15), then the stand-in's version 2, never its version 1",
  );
  assert.deepEqual(detectorRead(db, blobOf(".github/workflows/ci.yml"))!.jobs.map((j) => j.id), ["build", "test"], "another detector's malformed row adds nothing");
  assert.equal(detectorRead(db, blobOf("db/migrations/001_users.sql")), null);
  const bare = await prepared(dir);
  detect(bare, dir);
  foldAll(bare, dir, 0, 6);
  assert.deepEqual([...new Set(entitiesAt(bare, 6).map((x) => x.kind))].sort(), ["endpoint", "job", "stage"]);
  assert.equal(folder(bare).step(0, 6).kind, "done");
});

// @req QUAL-14
test("one commit's entity advance reads each file's detector output through a lookup, with no store; with no lookup, a commit has no entities", () => {
  const scans = new Map([[1, { ...scanBlob("src/r.ts", "export function list() {\n  return 1;\n}\n")!, lines: 3, skips: 0, shape: "s", hashes: "" }]]);
  const reads = new Map([[1, read({ endpoints: [{ method: "GET", template: "/x", handler: "list", router: "" }] })]]);
  const key = moduleKey(["src/r.ts"], { architecture: { depth: null, rules: [] } });
  const file: FileAt = { lineage: 7, path: "src/r.ts", blob: 1, oid: "x", missing: false };
  const changed = new Map([[7, { before: null, after: file }]]);
  const withReads = advancer((f) => scans.get(f.blob), { readOf: (f) => reads.get(f.blob) ?? null });
  for (const [a, want] of [[withReads, [{ method: "GET", template: "/x", handler: 1, paths: ["/x"] }]], [advancer((f) => scans.get(f.blob)), []]] as const) {
    const s = emptyState(1, (l) => l, configAt([], () => null), key, [], 1, 1);
    s.files.set(7, file);
    a.matchFunctions(s, changed, { pos: 1, base: true });
    const got = a.settleEntities(s, changed);
    assert.deepEqual(got.entities.opens.map((x) => JSON.parse(x.attrs)), want);
    assert.deepEqual(got.reached, [7]);
  }
});

// @req QUAL-14 PERF-8
test("an endpoint in a file with no functions (which keeps no lineage list) has no handler lineage: it is keyed by its file, router and handler name", () => {
  const scans = new Map([[1, { ...scanBlob("src/r.ts", "export const list = 1;\n")!, lines: 1, skips: 0, shape: "s", hashes: "" }]]);
  const reads = new Map([[1, read({ endpoints: [{ method: "GET", template: "/x", handler: "list", router: "" }] })]]);
  const key = moduleKey(["src/r.ts"], { architecture: { depth: null, rules: [] } });
  const file: FileAt = { lineage: 7, path: "src/r.ts", blob: 1, oid: "x", missing: false };
  const changed = new Map([[7, { before: null, after: file }]]);
  const a = advancer((f) => scans.get(f.blob), { readOf: (f) => reads.get(f.blob) ?? null });
  const s = emptyState(1, (l) => l, configAt([], () => null), key, [], 1, 1);
  s.files.set(7, file);
  a.matchFunctions(s, changed, { pos: 1, base: true });
  assert.equal(s.fns.has(7), false);
  const got = a.settleEntities(s, changed);
  assert.deepEqual(got.entities.opens.map((x) => [x.eid, JSON.parse(x.attrs)]), [[endpointEid("GET", "/x", "f7::list"), { method: "GET", template: "/x", handler: null, paths: ["/x"] }]]);
});

// @req QUAL-14 PERF-8
test("the files at a module key are its one file's id, a set only while two or more answer to it, so mounts resolve to the lowest as before (a set for each of xl's 100,000 files was 15 MB of the filler's heap: PERF-8's filler RSS)", () => {
  const key = moduleKey([], { architecture: { depth: null, rules: [] } });
  // src/app.ts (9) mounts the router src/x exports: the lowest file there.
  const reads = new Map([
    [9, read({ mounts: [{ parent: "app", prefix: "/v", child: "default", from: "./x" }] })],
    ...[1, 3].map((b) => [b, read({ exports: [{ name: "default", router: "r" }] })] as const),
  ]);
  const a = advancer(() => undefined, { readOf: (f) => reads.get(f.blob) ?? null });
  const s = emptyState(0, (l) => l, configAt([], () => null), key, [], 1, 1);
  const at = (lineage: number, path: string): FileAt => ({ lineage, path, blob: lineage, oid: "x", missing: false });
  const mounted = () => s.entities.mounts.get(9)?.map((m) => m.dst);
  const step = (changes: [number, FileAt | null][]) => {
    const changed = new Map(changes.map(([id, f]) => [id, { before: s.files.get(id) ?? null, after: f }]));
    for (const [id, f] of changes) f ? s.files.set(id, f) : s.files.delete(id);
    a.matchFunctions(s, changed, { pos: s.at + 1, base: false });
    a.settleEntities(s, changed);
  };
  const keys = () => Object.fromEntries([...s.entities.keys].map(([k, v]) => [k, typeof v === "number" ? v : [...v].sort()]));
  step([[3, at(3, "src/x.ts")], [2, at(2, "lib/y/index.ts")], [9, at(9, "src/app.ts")]]);
  assert.deepEqual(keys(), { "src/x": 3, "lib/y/index": 2, "lib/y": 2, "src/app": 9 });
  assert.deepEqual(mounted(), [3]);
  step([[1, at(1, "src/x.js")]]);
  assert.deepEqual(keys(), { "src/x": [1, 3], "lib/y/index": 2, "lib/y": 2, "src/app": 9 });
  assert.deepEqual(mounted(), [1]);
  step([[5, at(5, "src/x/index.ts")]]);
  assert.deepEqual(keys(), { "src/x": [1, 3, 5], "src/x/index": 5, "lib/y/index": 2, "lib/y": 2, "src/app": 9 });
  assert.deepEqual(mounted(), [1]);
  step([[1, null]]);
  assert.deepEqual(keys(), { "src/x": [3, 5], "src/x/index": 5, "lib/y/index": 2, "lib/y": 2, "src/app": 9 });
  assert.deepEqual(mounted(), [3]);
  step([[5, null]]);
  assert.deepEqual(keys(), { "src/x": 3, "lib/y/index": 2, "lib/y": 2, "src/app": 9 });
  assert.deepEqual(mounted(), [3]);
  step([[3, at(3, "src/z.ts")], [2, null]]);
  assert.deepEqual(keys(), { "src/z": 3, "src/app": 9 });
  assert.equal(mounted(), undefined);
});
