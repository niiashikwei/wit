// The Map's universe (ARCH-11): the files a language the scanner reads or a path class Wit knows names, less
// excluded, generated, lockfile and minified files. One pure predicate, so no reader's release moves the Map.
import assert from "node:assert/strict";
import { test } from "node:test";
import { excludedPath, inUniverse, pathClassOf, PATH_CLASSES } from "../src/analyze/code/universe.ts";

// @req ARCH-11
test("pathClassOf names every path class the plan's readers match by path, and nothing else", () => {
  const cases: [string, string | null][] = [
    ["Dockerfile", "dockerfile"], ["services/api/Dockerfile.prod", "dockerfile"], ["docker/dockerfile", null],
    ["db/schema.sql", "sql"], ["migrations/0001_init.SQL", "sql"],
    ["prisma/schema.prisma", "prisma"], ["other.prisma", null],
    [".github/workflows/ci.yml", "workflow"], [".github/workflows/release.yaml", "workflow"], [".github/ci.yml", null], [".github/workflows/notes.md", null],
    ["docker-compose.yml", "compose"], ["deploy/docker-compose.prod.yaml", "compose"], ["compose.yaml", "compose"], ["compose.override.yml", "compose"], ["composer.json", null],
    ["openapi.yaml", "openapi"], ["api/openapi.json", "openapi"], ["openapi", null],
    ["db/changelog/db.changelog-master.xml", "liquibase"], ["changelog.yaml", "liquibase"], ["CHANGELOG.md", null],
    ["drizzle/meta/_journal.json", "drizzle"], ["journal.json", null],
    ["infra/main.tf", "terraform"], ["infra/vars.tfvars", null],
    ["charts/web/Chart.yaml", "helm"], ["k8s/kustomization.yaml", "kustomize"], ["k8s/kustomization.yml", "kustomize"],
    ["src/app.ts", null], ["README.md", null], ["", null],
  ];
  assert.deepEqual(cases.map(([p]) => [p, pathClassOf(p)]), cases);
  assert.deepEqual([...new Set(cases.map(([, c]) => c).filter(Boolean))].sort(), [...PATH_CLASSES].sort(), "every class is matched by some case");
});

// @req ARCH-11
test("inUniverse: code and path classes, less excluded, generated, lockfile and minified files", () => {
  const inside = ["src/app.ts", "lib/x.py", "cmd/main.go", "Dockerfile", "db/schema.sql", ".github/workflows/ci.yml", "infra/main.tf", "web/view.jsx"];
  const outside = [
    "README.md", "package.json", "assets/logo.png", "notes.txt",
    "package-lock.json", "yarn.lock", "pnpm-lock.yaml", "Cargo.lock", "go.sum", "poetry.lock", "Gemfile.lock", "composer.lock",
    "dist/bundle.js", "build/out.js", "node_modules/x/index.js", "vendor/lib.go", "coverage/lcov.ts", "target/x.rs",
    "src/vendor.min.js", "web/app.min.css", "web/app.bundle.js", "web/lib-min.js",
    "src/api.generated.ts", "src/__generated__/types.ts", "proto/x_pb2.py", "src/x.pb.go",
  ];
  assert.deepEqual(inside.filter((p) => !inUniverse(p)), [], "in the universe");
  assert.deepEqual(outside.filter((p) => inUniverse(p)), [], "outside it");
  const marked = (p: string) => p.startsWith("gen/");
  assert.equal(inUniverse("gen/api.ts", marked), false, ".gitattributes linguist-generated files are left out");
  assert.equal(inUniverse("src/api.ts", marked), true);
  assert.deepEqual(["dist/a.js", "src/a.min.js", "src/a.ts"].map(excludedPath), [true, true, false]);
});
