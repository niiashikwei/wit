// The layout universe (plan §0, ARCH-11, DATA-15), defined once: the files the Map draws in Now and History
// lays out from Tier 0 are one pure predicate over the path, analysed languages and every path class (API,
// Data and Infra), less excluded, generated, lockfile and minified paths, so no reader's release moves the
// Map and Now's Map and History's Tier 0 lay out the same files.
import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { excludedPath, inUniverse, pathClassOf, PATH_CLASSES } from "../src/analyze/code/universe.ts";
import { layoutFilesAt } from "../src/analyze/history/layout.ts";
import { headTree, MAP_MAX_BYTES } from "../src/collect/headtree.ts";
import { HX_BOX, hxLayout } from "../web/src/history/layout.js";
import { prepared } from "./history-helpers.ts";
import { Repo } from "./sdlc-helpers.ts";

// @req ARCH-11 DATA-15
test("pathClassOf names every path class the readers match by path, with the summary section its files count in, and nothing else", () => {
  const cases: [string, string | null, string | null][] = [
    ["Dockerfile", "dockerfile", "infra"], ["services/api/Dockerfile.prod", "dockerfile", "infra"], ["docker/dockerfile", null, null],
    // A named Dockerfile (`api.Dockerfile`, as Docker's tools name one) is read as one, as History's Infra section has counted it since 2.13.
    ["api.Dockerfile", "dockerfile", "infra"], ["docker/web.Dockerfile", "dockerfile", "infra"], ["Dockerfiles/README", null, null],
    ["db/schema.sql", "sql", "data"], ["migrations/0001_init.SQL", "sql", "data"], ["db/migrations/V1__init.SQL", "sql", "data"],
    ["prisma/schema.prisma", "prisma", "data"], ["other.prisma", null, null], ["src/schema.prisma.bak", null, null],
    ["app/migrations/0001_initial.py", "migrations", "data"], ["alembic/versions/1a2b_add.py", "migrations", "data"], ["db/migration/V2.xml", "migrations", "data"],
    [".github/workflows/ci.yml", "workflows", "infra"], [".github/workflows/release.yaml", "workflows", "infra"], ["tools/.github/workflows/x.yml", "workflows", "infra"],
    [".github/ci.yml", null, null], [".github/workflows/notes.md", null, null], [".github/dependabot.yml", null, null],
    ["docker-compose.yml", "compose", "infra"], ["deploy/docker-compose.prod.yaml", "compose", "infra"], ["ops/docker-compose.override.yaml", "compose", "infra"],
    ["compose.yaml", "compose", "infra"], ["compose.override.yml", "compose", "infra"], ["composer.json", null, null], ["composer.yml", null, null],
    ["openapi.yaml", "openapi", "api"], ["api/openapi.json", "openapi", "api"], ["spec/OpenAPI.YAML", "openapi", "api"], ["openapi", null, null], ["docs/openapi-notes.md", null, null],
    ["db/changelog/db.changelog-master.xml", "liquibase", "data"], ["src/main/resources/db/changelog.xml", "liquibase", "data"], ["CHANGELOG.md", null, null],
    ["db/changelog-1.0.yaml", "liquibase", "data"], ["database/changelog/changelog-v2.yml", "liquibase", "data"], ["liquibase/changelog.xml", "liquibase", "data"],
    ["db.changelog-master.yaml", "liquibase", "data"], ["dbchangelog.xml", "liquibase", "data"], ["config/db-changelog.yml", "liquibase", "data"],
    // An XML changelog is Liquibase's wherever it is (Liquibase's own example-changelog.xml), unless it is a dotfile.
    ["example-changelog.xml", "liquibase", "data"], ["changelog.xml", "liquibase", "data"], ["src/main/resources/changelog-master.xml", "liquibase", "data"], [".changelog.xml", null, null],
    // A YAML changelog is Liquibase's by its name or a database folder: release notes' configs and workflows are not.
    ["changelog.yaml", null, null], [".changelog.yml", null, null], ["cliff/changelog.yml", null, null], ["update-changelog.yaml", null, null], ["db/update-changelog.yaml", null, null],
    [".github/workflows/changelog.yml", "workflows", "infra"], [".github/workflows/update-changelog.yaml", "workflows", "infra"],
    // A workflow named like another class's file is a workflow: it is matched first.
    [".github/workflows/db.changelog.yml", "workflows", "infra"], [".github/workflows/openapi.yml", "workflows", "infra"],
    ["drizzle/meta/_journal.json", "drizzle", "data"], ["journal.json", null, null],
    ["infra/main.tf", "terraform", "infra"], ["infra/vars.tfvars", null, null],
    ["charts/web/Chart.yaml", "helm", "infra"], ["charts/web/templates/deployment.yaml", "helm", "infra"], ["config/values.yaml", null, null],
    ["k8s/kustomization.yaml", "kustomize", "infra"], ["k8s/kustomization.yml", "kustomize", "infra"], ["k8s/Kustomization.yaml", "kustomize", "infra"],
    ["src/app.ts", null, null], ["README.md", null, null], ["", null, null],
  ];
  assert.deepEqual(cases.map(([p]) => { const c = pathClassOf(p); return [p, c?.name ?? null, c?.section ?? null]; }), cases);
  assert.deepEqual([...new Set(cases.map(([, c]) => c).filter(Boolean))].sort(), [...PATH_CLASSES].sort(), "every class is matched by some case");
});

// @req ARCH-11 DATA-15
test("inUniverse: an analysed language or a path class, less excluded, generated, lockfile and minified files", () => {
  const inside = ["src/app.ts", "lib/x.py", "cmd/main.go", "web/view.jsx", "Dockerfile", "db/schema.sql", ".github/workflows/ci.yml", "infra/main.tf", "app/migrations/0001_initial.py", "charts/web/templates/svc.yaml"];
  const outside = [
    "README.md", "package.json", "assets/logo.png", "logo.png", "notes.txt", "data/big.csv", "src/app.ts.orig",
    "package-lock.json", "yarn.lock", "pnpm-lock.yaml", "Cargo.lock", "go.sum", "poetry.lock", "Gemfile.lock", "composer.lock", "deps/anything.lock",
    "dist/bundle.js", "build/out.js", "build/out.sql", "node_modules/x/index.js", "vendor/lib.go", "vendor/lib/a.go", "coverage/lcov.ts", "target/x.rs",
    "src/vendor.min.js", "web/app.min.css", "web/app.min.js", "web/app.bundle.js", "web/lib-min.js",
    "src/api.generated.ts", "src/types.generated.ts", "src/__generated__/types.ts", "proto/x_pb2.py", "src/x.pb.go",
  ];
  assert.deepEqual(inside.filter((p) => !inUniverse(p)), [], "in the universe");
  assert.deepEqual(outside.filter((p) => inUniverse(p)), [], "outside it");
  const marked = (p: string) => p.startsWith("gen/");
  assert.equal(inUniverse("gen/api.ts", marked), false, ".gitattributes linguist-generated files are left out");
  assert.equal(inUniverse("src/api.ts", marked), true);
  assert.deepEqual(["dist/a.js", "src/a.min.js", "src/a.ts"].map(excludedPath), [true, true, false]);
  assert.equal(existsSync(join(import.meta.dirname, "..", "src", "analyze", "history", "universe.ts")), false, "History has no universe of its own");
});

/** The Map's layout of a file set: each file a leaf weighed by its bytes, in its folder's group, in path order. */
function layoutOf(files: { path: string; bytes: number }[]) {
  const groups = new Map<string, { key: string; weight: number }[]>();
  for (const f of [...files].sort((a, b) => (a.path < b.path ? -1 : 1))) {
    const dir = f.path.includes("/") ? f.path.slice(0, f.path.lastIndexOf("/")) : "";
    (groups.get(dir) ?? groups.set(dir, []).get(dir)!).push({ key: f.path, weight: f.bytes });
  }
  return hxLayout({ key: "", children: [...groups].map(([key, children]) => ({ key: `${key}/`, children })) }, HX_BOX, { header: 18, pad: 3 });
}

/** A small deterministic generator (mulberry32). */
function rng(seed: number) {
  let a = seed;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Path shapes: code in modules, each path class, and what the universe leaves out. */
const SHAPES = [
  (i: number) => `src/m${i % 3}/f${i}.ts`, (i: number) => `lib/p${i}.py`, (i: number) => `cmd/x${i}/main.go`,
  (i: number) => `db/q${i}.sql`, () => "prisma/schema.prisma", (i: number) => `app/migrations/000${i}_step.py`, (i: number) => `alembic/versions/v${i}.py`,
  (i: number) => `db/changelog-${i}.xml`, () => "drizzle/meta/_journal.json", (i: number) => `services/s${i}/Dockerfile`, (i: number) => `.github/workflows/w${i}.yml`,
  (i: number) => `deploy/docker-compose.e${i}.yml`, (i: number) => `api/v${i}/openapi.yaml`, (i: number) => `infra/m${i}.tf`, (i: number) => `charts/c${i}/Chart.yaml`,
  (i: number) => `charts/c${i}/templates/svc.yaml`, (i: number) => `k8s/o${i}/kustomization.yaml`,
  () => "package-lock.json", (i: number) => `deps/d${i}.lock`, (i: number) => `dist/out${i}.js`, (i: number) => `web/app${i}.min.js`, (i: number) => `src/gen/t${i}.generated.ts`,
  (i: number) => `assets/a${i}.png`, (i: number) => `docs/n${i}.md`, (i: number) => `node_modules/x${i}/index.js`,
];

// @req ARCH-11 DATA-15
test("property: on a clean HEAD, Now's Map and History's Tier 0 lay out the same files with the same bytes, so the same picture, whatever the tree", async () => {
  for (const seed of [1, 2, 3]) {
    const next = rng(seed);
    const files: Record<string, string> = {};
    for (let i = 0; i < 40; i++) files[SHAPES[Math.floor(next() * SHAPES.length)]!(i)] = `// ${seed}:${i}\n${"x".repeat(Math.floor(next() * 3000))}\n`;
    // One file over the area cap, on the first seed: both count it at MAP_MAX_BYTES.
    if (seed === 1) files["src/m0/huge.ts"] = `${"y".repeat(MAP_MAX_BYTES + 10)}\n`;
    const r = new Repo();
    r.commit("feat: the tree", files, Date.UTC(2026, 3, 1));
    const db = await prepared(r.root);
    const tip = (db.prepare("select max(pos) as pos from commits_pos").get() as { pos: number }).pos;
    const now = headTree(r.root)!.files;
    const held = layoutFilesAt(db, tip, MAP_MAX_BYTES);
    assert.deepEqual(held, now, `seed ${seed}: the same files and bytes`);
    assert.deepEqual(layoutOf(held), layoutOf(now), `seed ${seed}: the same layout`);
    assert.ok(now.length > 5 && now.length < Object.keys(files).length, `seed ${seed}: a tree with files on both sides of the universe`);
  }
});

// @req DATA-15
test("History's layout at a commit is in path order, whatever order its files were added in, and leaves out a file whose blob git doesn't have, as Now's ls-tree -l does", async () => {
  const r = new Repo();
  const t0 = Date.UTC(2026, 3, 1);
  r.commit("feat: y and z", { "src/z.ts": "export const z = 1;\n", "src/y.ts": "export const y = 2;\n" }, t0);
  r.commit("feat: a", { "src/a.ts": "export const a = 3;\n" }, t0 + 3_600_000);
  const db = await prepared(r.root);
  const tip = (db.prepare("select max(pos) as pos from commits_pos").get() as { pos: number }).pos;
  assert.deepEqual(layoutFilesAt(db, tip, MAP_MAX_BYTES), headTree(r.root)!.files, "a file added later, first by path, is placed by its path");
  assert.deepEqual(layoutFilesAt(db, tip, MAP_MAX_BYTES).map((f) => f.path), ["src/a.ts", "src/y.ts", "src/z.ts"]);
  db.prepare("update blobs set size = null, available = 'missing' where oid = ?").run(r.git("rev-parse", "HEAD:src/y.ts").trim());
  assert.deepEqual(layoutFilesAt(db, tip, MAP_MAX_BYTES).map((f) => f.path), ["src/a.ts", "src/z.ts"], "a blob with no size is left out");
});
