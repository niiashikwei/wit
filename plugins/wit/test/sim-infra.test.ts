// The scenario DSL's infra inputs (DEF-6, 2.15 slice 0b): a step writes a workflow, Dockerfile,
// compose file, Terraform file or Kubernetes manifest from its declared structure; the declaration
// layer renders its text and declares its entities, so the oracle's infra truth never comes from the
// readers it checks. The YAML kinds are read back here through the openapi leaf's YAML-subset reader
// only to show the rendered text says what was declared.
import assert from "node:assert/strict";
import test from "node:test";
import { readYamlDocuments, type Value } from "../src/analyze/detectors/openapi-yaml.ts";
import { compile } from "./sim/build/scenario.ts";
import { type InfraInput, infraEntities, renderInfra } from "./sim/infra.ts";
import { entityTruth } from "./sim/lifecycle.ts";
import { entityStates, filesOf, plantedSecrets, scenario, type Step, trees } from "./sim/scenario-types.ts";
import { HOUR, NOW } from "./sim/time.ts";

const T0 = NOW - 100 * HOUR;
/** Main-line steps c0, c1, …, an hour apart, each with what `more` declares for it. */
const steps = (n: number, more: Record<number, Partial<Step>> = {}): Step[] =>
  Array.from({ length: n }, (_, i) => ({ id: `c${i}`, at: T0 + i * HOUR, msg: `change ${i}`, files: { [`src/f${i}.ts`]: `${i}\n` }, ...more[i] }));

/** A YAML value as plain data: mappings as objects. */
const plain = (v: Value): unknown => (v instanceof Map ? Object.fromEntries([...v].map(([k, x]) => [k, plain(x)])) : Array.isArray(v) ? v.map(plain) : v);
const yaml = (text: string) => readYamlDocuments(text).map(plain);

const WORKFLOW: InfraInput = { kind: "workflow", jobs: [{ id: "lint", steps: ["checkout", "lint"] }, { id: "test", needs: ["lint"], steps: ["test"] }, { id: "deploy", needs: ["lint", "test"] }], secret: "ghp_planted1" };
const DOCKERFILE: InfraInput = { kind: "dockerfile", stages: [{ name: "build", from: "node:20" }, { from: "build" }, { name: "Run", from: "gcr.io/distroless/nodejs20" }], secret: "planted-arg" };
const COMPOSE: InfraInput = { kind: "compose", services: [{ key: "db", image: "postgres:16" }, { key: "web", dependsOn: ["db"] }], secret: "planted-env" };
const TERRAFORM: InfraInput = { kind: "terraform", resources: [{ type: "aws_s3_bucket", name: "logs" }, { type: "aws_iam_role", name: "ci-runner" }], secret: "planted-default" };
const MANIFEST: InfraInput = {
  kind: "kubernetes",
  objects: [{ apiVersion: "apps/v1", kind: "Deployment", name: "web", namespace: "shop" }, { apiVersion: "v1", kind: "Secret", name: "creds" }, { apiVersion: "v1", kind: "Namespace", name: "shop" }],
  secret: "planted-data",
};

// @req DEF-6
test("each infra input renders as its tool writes it: the YAML kinds read back through the YAML-subset reader as declared, the Dockerfile and Terraform text is exact, and a planted secret sits where each format keeps one", () => {
  assert.deepEqual(yaml(renderInfra(".github/workflows/ci.yml", WORKFLOW)), [{
    name: "ci",
    on: "push",
    env: { PLANTED: "ghp_planted1" },
    jobs: {
      lint: { "runs-on": "ubuntu-latest", steps: [{ name: "checkout", run: "echo 1" }, { name: "lint", run: "echo 2" }] },
      test: { "runs-on": "ubuntu-latest", needs: ["lint"], steps: [{ name: "test", run: "echo 1" }] },
      deploy: { "runs-on": "ubuntu-latest", needs: ["lint", "test"], steps: [] },
    },
  }]);
  assert.deepEqual(yaml(renderInfra(".github/workflows/empty.yaml", { kind: "workflow", jobs: [] })), [{ name: "empty", on: "push", jobs: {} }], "no secret, no env; no jobs");
  assert.equal(renderInfra("ops/Dockerfile.prod", DOCKERFILE), 'ARG PLANTED="planted-arg"\nFROM node:20 AS build\nRUN echo 0\nFROM build\nRUN echo 1\nFROM gcr.io/distroless/nodejs20 AS Run\nRUN echo 2\n');
  assert.equal(renderInfra("Dockerfile", { kind: "dockerfile", stages: [{ from: "alpine" }] }), "FROM alpine\nRUN echo 0\n");
  assert.deepEqual(yaml(renderInfra("compose.yaml", COMPOSE)), [{
    services: { db: { image: "postgres:16", environment: { PLANTED: "planted-env" } }, web: { image: "busybox", depends_on: ["db"], environment: { PLANTED: "planted-env" } } },
  }], "every service holds the secret; an undeclared image reads busybox");
  assert.deepEqual(yaml(renderInfra("docker-compose.yml", { kind: "compose", services: [] })), [{ services: {} }]);
  assert.equal(renderInfra("infra/main.tf", TERRAFORM), 'resource "aws_s3_bucket" "logs" {\n}\n\nresource "aws_iam_role" "ci-runner" {\n}\n\nvariable "planted" {\n  default = "planted-default"\n}\n');
  assert.equal(renderInfra("main.tf", { kind: "terraform", resources: [] }), "");
  assert.deepEqual(yaml(renderInfra("k8s/app.yaml", MANIFEST)), [
    { apiVersion: "apps/v1", kind: "Deployment", metadata: { name: "web", namespace: "shop" } },
    { apiVersion: "v1", kind: "Secret", metadata: { name: "creds" }, stringData: { planted: "planted-data" }, data: { planted: btoa("planted-data") } },
    { apiVersion: "v1", kind: "Namespace", metadata: { name: "shop" } },
  ], "a Secret keeps it in data (base64) and stringData");
  assert.deepEqual(yaml(renderInfra("k8s/cm.yml", { kind: "kubernetes", objects: [{ apiVersion: "v1", kind: "ConfigMap", name: "cfg" }], secret: "s3" })), [
    { apiVersion: "v1", kind: "ConfigMap", metadata: { name: "cfg", annotations: { planted: "s3" } } },
  ], "with no Secret, the first object's annotation keeps it");
  assert.equal(renderInfra("k8s/none.yaml", { kind: "kubernetes", objects: [] }), "");
  // A name YAML would read as a number, boolean or null is quoted, so it stays the string declared; any other stays plain.
  assert.equal(
    renderInfra(".github/workflows/on.yml", { kind: "workflow", jobs: [{ id: "true" }, { id: "null", needs: ["true"] }, { id: "build", needs: ["true", "null"] }] }),
    'name: "on"\non: push\njobs:\n  "true":\n    runs-on: ubuntu-latest\n    steps: []\n  "null":\n    runs-on: ubuntu-latest\n    needs: ["true"]\n    steps: []\n  build:\n    runs-on: ubuntu-latest\n    needs: ["true", "null"]\n    steps: []\n',
  );
  assert.equal(
    renderInfra("compose.yaml", { kind: "compose", services: [{ key: "123" }, { key: "yes", dependsOn: ["123"] }, { key: "web", dependsOn: ["yes"] }] }),
    'services:\n  "123":\n    image: "busybox"\n  "yes":\n    image: "busybox"\n    depends_on:\n      - "123"\n  web:\n    image: "busybox"\n    depends_on:\n      - "yes"\n',
  );
  assert.equal(renderInfra("k8s/odd.yaml", { kind: "kubernetes", objects: [{ apiVersion: "v1", kind: "True", name: "123", namespace: "true" }, { apiVersion: "v1", kind: "Pod", name: "1e3" }, { apiVersion: "v1", kind: "Pod", name: "web" }] }), 'apiVersion: v1\nkind: "True"\nmetadata:\n  name: "123"\n  namespace: "true"\n---\napiVersion: v1\nkind: Pod\nmetadata:\n  name: "1e3"\n---\napiVersion: v1\nkind: Pod\nmetadata:\n  name: web\n');
});

// @req DEF-6
test("each infra input declares its entities by eid, kind and name, with its relations as eids in attrs; an item may name its own eid", () => {
  const ids = (path: string, input: InfraInput) => infraEntities(path, input).map((e) => [e.id, e.kind, e.name, e.attrs]);
  assert.deepEqual(ids(".github/workflows/ci.yml", WORKFLOW), [
    ["ci:.github/workflows/ci.yml#lint", "ci-job", "lint", { needs: [], steps: [1, 2] }],
    ["ci:.github/workflows/ci.yml#test", "ci-job", "test", { needs: ["ci:.github/workflows/ci.yml#lint"], steps: [1] }],
    ["ci:.github/workflows/ci.yml#deploy", "ci-job", "deploy", { needs: ["ci:.github/workflows/ci.yml#lint", "ci:.github/workflows/ci.yml#test"], steps: [] }],
  ], "a job's steps by ordinal, as CODE-31 reads them");
  const job = (steps: string[]): InfraInput => ({ kind: "workflow", jobs: [{ id: "a", steps }] });
  assert.deepEqual(infraEntities(".github/workflows/x.yml", job(["make"])), infraEntities(".github/workflows/x.yml", job(["build it"])), "a renamed step leaves its job as it was: CODE-31 never reads a step's display name");
  assert.deepEqual(ids("ops/Dockerfile.prod", DOCKERFILE), [
    ["docker:ops/Dockerfile.prod#build", "docker-stage", "build", { image: "node:20" }],
    ["docker:ops/Dockerfile.prod##1", "docker-stage", "#1", { from: "docker:ops/Dockerfile.prod#build" }],
    ["docker:ops/Dockerfile.prod#run", "docker-stage", "run", { image: "gcr.io/distroless/nodejs20" }],
  ], "an unnamed stage by its ordinal, a named one by its name lowercased, as Docker names it; a FROM of an earlier stage is an edge, of anything else an image");
  assert.deepEqual(ids("Dockerfile", { kind: "dockerfile", stages: [{ name: "Base", from: "alpine" }, { name: "app", from: "base" }] })[1], ["docker:Dockerfile#app", "docker-stage", "app", { from: "docker:Dockerfile#base" }], "stage names match without case, as Docker reads them");
  assert.deepEqual(ids("compose.yaml", COMPOSE), [
    ["compose:compose.yaml#db", "compose-service", "db", { dependsOn: [], image: "postgres:16" }],
    ["compose:compose.yaml#web", "compose-service", "web", { dependsOn: ["compose:compose.yaml#db"] }],
  ]);
  assert.deepEqual(ids("infra/main.tf", TERRAFORM), [
    ["tf:infra#aws_s3_bucket.logs", "tf-resource", "aws_s3_bucket.logs", undefined],
    ["tf:infra#aws_iam_role.ci-runner", "tf-resource", "aws_iam_role.ci-runner", undefined],
  ], "by root-module dir, type and name: never the file");
  assert.equal(infraEntities("main.tf", TERRAFORM)[0]!.id, "tf:.#aws_s3_bucket.logs", "the repository's root is the module dir .");
  assert.deepEqual(ids("k8s/app.yaml", MANIFEST), [
    ["k8s:shop/Deployment/web", "k8s-object", "shop/Deployment/web", { apiVersion: "apps/v1" }],
    ["k8s:default/Secret/creds", "k8s-object", "default/Secret/creds", { apiVersion: "v1" }],
    ["k8s:default/Namespace/shop", "k8s-object", "default/Namespace/shop", { apiVersion: "v1" }],
  ], "by namespace or default, kind and name: never the path");
  const named: InfraInput = { kind: "workflow", jobs: [{ id: "a", eid: "job-a" }, { id: "b", needs: ["a"] }] };
  assert.deepEqual(ids(".github/workflows/x.yml", named), [["job-a", "ci-job", "a", { needs: [], steps: [] }], ["ci:.github/workflows/x.yml#b", "ci-job", "b", { needs: ["job-a"], steps: [] }]], "a relation names the eid its target declares");
});

// @req DEF-6
test("a step's infra files join its tree and its entities join the oracle's: added, changed and removed through edits, a rename that keeps declared eids, a merge and a deletion, beside the entities steps declare", () => {
  const ci = (jobs: InfraInput & { kind: "workflow" }) => jobs;
  const s = scenario({
    name: "infra",
    steps: [
      ...steps(2, {
        0: { infra: { ".github/workflows/ci.yml": ci({ kind: "workflow", jobs: [{ id: "build", eid: "job:build" }, { id: "test", needs: ["build"] }] }) }, entities: { adds: [{ id: "GET /x", kind: "endpoint", name: "GET /x" }] } },
        1: { infra: { "Dockerfile": DOCKERFILE, ".github/workflows/ci.yml": ci({ kind: "workflow", jobs: [{ id: "build", eid: "job:build", steps: ["make"] }, { id: "test", needs: ["build"] }] }) } },
      }),
      { id: "f1", at: T0 + 2 * HOUR, msg: "infra", branch: "feature/k8s", files: {}, infra: { "k8s/app.yaml": MANIFEST, "infra/main.tf": TERRAFORM } },
      { id: "c2", at: T0 + 3 * HOUR, msg: "rename", files: {}, infra: { ".github/workflows/ci.yml": null, ".github/workflows/build.yml": ci({ kind: "workflow", jobs: [{ id: "build", eid: "job:build", steps: ["make"] }] }), "Dockerfile": null } },
      { id: "c3", at: T0 + 4 * HOUR, msg: "Merge branch 'feature/k8s'", parents: ["c2", "f1"], files: {} },
    ],
    expect: {},
  });
  const tree = trees(s, ["c1", "c3"]);
  assert.equal(tree.get("c1")!.get("Dockerfile"), renderInfra("Dockerfile", DOCKERFILE), "the tree holds the rendered text");
  assert.deepEqual([...tree.get("c3")!.keys()].filter((p) => !p.startsWith("src/")).sort(), [".github/workflows/build.yml", "infra/main.tf", "k8s/app.yaml"], "renamed, deleted, and merged in from the branch");
  assert.deepEqual(filesOf(s.steps[3]!), { ".github/workflows/ci.yml": null, ".github/workflows/build.yml": renderInfra(".github/workflows/build.yml", { kind: "workflow", jobs: [{ id: "build", eid: "job:build", steps: ["make"] }] }), "Dockerfile": null });
  const at = (st: string) => [...entityStates(s, [st]).get(st)!.keys()].sort();
  assert.deepEqual(at("c0"), ["GET /x", "ci:.github/workflows/ci.yml#test", "job:build"]);
  assert.deepEqual(at("f1"), ["GET /x", "ci:.github/workflows/ci.yml#test", "docker:Dockerfile##1", "docker:Dockerfile#build", "docker:Dockerfile#run", "job:build", "k8s:default/Namespace/shop", "k8s:default/Secret/creds", "k8s:shop/Deployment/web", "tf:infra#aws_iam_role.ci-runner", "tf:infra#aws_s3_bucket.logs"]);
  const brief = (from: string, to: string) => entityTruth(s, from, to).map((e) => `${e.class} ${e.id} @${e.step}`);
  assert.deepEqual(brief("c0", "c1"), ["added docker:Dockerfile##1 @c1", "added docker:Dockerfile#build @c1", "added docker:Dockerfile#run @c1", "changed job:build @c1"], "a step added to a job changes it");
  assert.deepEqual(brief("c1", "c2"), ["removed ci:.github/workflows/ci.yml#test @c2", "removed docker:Dockerfile##1 @c2", "removed docker:Dockerfile#build @c2", "removed docker:Dockerfile#run @c2"], "the renamed workflow's declared eid lives on: build is neither removed nor changed");
  assert.deepEqual(brief("c2", "c3"), ["added k8s:default/Namespace/shop @c3", "added k8s:default/Secret/creds @c3", "added k8s:shop/Deployment/web @c3", "added tf:infra#aws_iam_role.ci-runner @c3", "added tf:infra#aws_s3_bucket.logs @c3"], "a merge brings in its branch's infra");
  assert.deepEqual(plantedSecrets(s), [btoa("planted-data"), "planted-arg", "planted-data", "planted-default"], "every planted secret, once, sorted, with the base64 form a Secret's data: holds");
  const configMap = (secret: string): Step["infra"] => ({ "k8s/cm.yml": { kind: "kubernetes", objects: [{ apiVersion: "v1", kind: "ConfigMap", name: "cfg" }], secret } });
  assert.deepEqual(plantedSecrets(scenario({ name: "cm", steps: steps(1, { 0: { infra: configMap("s3") } }), expect: {} })), ["s3"], "with no Secret, no base64 form is written");
  for (const st of ["c0", "c1", "f1", "c2", "c3"]) for (const e of entityStates(s, [st]).get(st)!.values()) for (const secret of plantedSecrets(s)) assert.ok(!JSON.stringify(e).includes(secret), `${e.id} holds no secret`);
  assert.deepEqual(plantedSecrets(scenario({ name: "none", steps: steps(1), expect: {} })), []);
});

// @req DEF-6
test("scenario() refuses an infra input that doesn't hold together: a path of the wrong kind, a name its tool refuses, a key twice, a relation to nothing, forward, twice or in a cycle, a secret with nowhere to go, an eid given twice or of another kind, and a path written as a file too", () => {
  const bad = (infra: Step["infra"], why: RegExp, more: Partial<Step> = {}) => assert.throws(() => scenario({ name: "bad", steps: steps(2, { 1: { infra, ...more } }), expect: {} }), why);
  const job = (id: string, needs?: string[]): InfraInput => ({ kind: "workflow", jobs: [{ id, ...(needs ? { needs } : {}) }] });
  // Paths.
  bad({ "ci/build.yml": job("a") }, /c1: ci\/build\.yml is not a workflow path \(\.github\/workflows\/\*\.yml or \.yaml\)/);
  bad({ ".github/workflows/sub/a.yml": job("a") }, /is not a workflow path/);
  bad({ ".github/workflows/a.json": job("a") }, /is not a workflow path/);
  bad({ "ops/build.docker": { kind: "dockerfile", stages: [] } }, /c1: ops\/build\.docker is not a Dockerfile path \(basename Dockerfile\*\)/);
  bad({ "stack.yml": { kind: "compose", services: [] } }, /c1: stack\.yml is not a compose path \(compose\*\.yaml or docker-compose\*\.yml\)/);
  bad({ "main.hcl": { kind: "terraform", resources: [] } }, /c1: main\.hcl is not a Terraform path \(\*\.tf\)/);
  bad({ "k8s/app.json": { kind: "kubernetes", objects: [] } }, /c1: k8s\/app\.json is not a Kubernetes manifest path/);
  bad({ ".github/workflows/k.yaml": { kind: "kubernetes", objects: [] } }, /is not a Kubernetes manifest path/);
  bad({ "compose.yaml": { kind: "kubernetes", objects: [] } }, /is not a Kubernetes manifest path/);
  bad({ "kustomization.yaml": { kind: "kubernetes", objects: [] } }, /is not a Kubernetes manifest path/);
  // Names.
  bad({ ".github/workflows/a.yml": job("1st") }, /c1: \.github\/workflows\/a\.yml: job id "1st" is not a GitHub Actions job id/);
  bad({ ".github/workflows/a.yml": { kind: "workflow", jobs: [{ id: "a", steps: ["two\nlines"] }] } }, /c1: \.github\/workflows\/a\.yml: job a's step "two\\nlines" is not a one-line name/);
  bad({ ".github/workflows/a.yml": { kind: "workflow", jobs: [{ id: "a", steps: [""] }] } }, /job a's step "" is not a one-line name/);
  bad({ "Dockerfile": { kind: "dockerfile", stages: [{ name: "2nd", from: "alpine" }] } }, /c1: Dockerfile: stage name "2nd" is not a Docker stage name/);
  bad({ "Dockerfile": { kind: "dockerfile", stages: [{ from: "-x" }] } }, /c1: Dockerfile: FROM "-x" is not an image or stage name/);
  bad({ "compose.yaml": { kind: "compose", services: [{ key: "_web" }] } }, /c1: compose\.yaml: service "_web" is not a compose service key/);
  bad({ "compose.yaml": { kind: "compose", services: [{ key: "web", image: "a b" }] } }, /c1: compose\.yaml: service web's image "a b" is not an image name/);
  bad({ "main.tf": { kind: "terraform", resources: [{ type: "bucket", name: "a" }] } }, /c1: main\.tf: resource type "bucket" is not a Terraform resource type/);
  bad({ "main.tf": { kind: "terraform", resources: [{ type: "aws_s3_bucket", name: "a.b" }] } }, /c1: main\.tf: resource name "a\.b" is not a Terraform name/);
  const object = (o: Partial<{ apiVersion: string; kind: string; name: string; namespace: string }>): InfraInput => ({ kind: "kubernetes", objects: [{ apiVersion: "v1", kind: "Pod", name: "p", ...o }] });
  bad({ "a.yaml": object({ apiVersion: "apps" }) }, /c1: a\.yaml: apiVersion "apps" is not a Kubernetes apiVersion/);
  bad({ "a.yaml": object({ kind: "pod" }) }, /c1: a\.yaml: kind "pod" is not a Kubernetes kind/);
  bad({ "a.yaml": object({ name: "Web" }) }, /c1: a\.yaml: name "Web" is not a Kubernetes name/);
  bad({ "a.yaml": object({ namespace: "a.b" }) }, /c1: a\.yaml: namespace "a\.b" is not a Kubernetes namespace/);
  bad({ "a.yaml": { ...object({}), secret: "two words" } as InfraInput }, /c1: a\.yaml: the planted secret "two words" is not one token/);
  bad({ ".github/workflows/a.yml": { kind: "workflow", jobs: [{ id: "a", eid: "" }] } }, /c1: \.github\/workflows\/a\.yml: an eid is empty/);
  // Keys twice, relations to nothing.
  bad({ ".github/workflows/a.yml": { kind: "workflow", jobs: [{ id: "a" }, { id: "a" }] } }, /c1: \.github\/workflows\/a\.yml: job a twice/);
  bad({ ".github/workflows/a.yml": job("a", ["b"]) }, /c1: \.github\/workflows\/a\.yml: job a needs b, which it doesn't hold/);
  bad({ ".github/workflows/a.yml": job("a", ["a"]) }, /c1: \.github\/workflows\/a\.yml: job a needs itself/);
  bad({ ".github/workflows/a.yml": { kind: "workflow", jobs: [{ id: "a" }, { id: "b", needs: ["a", "a"] }] } }, /c1: \.github\/workflows\/a\.yml: job b needs a twice/);
  bad({ ".github/workflows/a.yml": { kind: "workflow", jobs: [{ id: "a", needs: ["b"] }, { id: "b", needs: ["a"] }] } }, /c1: \.github\/workflows\/a\.yml: jobs need each other in a cycle: a, b, a/);
  bad({ ".github/workflows/a.yml": { kind: "workflow", jobs: [{ id: "x" }, { id: "a", needs: ["x", "c"] }, { id: "b", needs: ["a"] }, { id: "c", needs: ["b"] }] } }, /jobs need each other in a cycle: a, c, b, a/);
  bad({ "Dockerfile": { kind: "dockerfile", stages: [{ name: "a", from: "alpine" }, { name: "A", from: "alpine" }] } }, /c1: Dockerfile: stage A twice/);
  bad({ "Dockerfile": { kind: "dockerfile", stages: [{ name: "a", from: "b" }, { name: "b", from: "alpine" }] } }, /c1: Dockerfile: stage a's FROM b names a later stage/);
  bad({ "Dockerfile": { kind: "dockerfile", stages: [{ name: "a", from: "a" }] } }, /c1: Dockerfile: stage a's FROM a names a later stage/);
  bad({ "compose.yaml": { kind: "compose", services: [{ key: "a" }, { key: "a" }] } }, /c1: compose\.yaml: service a twice/);
  bad({ "compose.yaml": { kind: "compose", services: [{ key: "a", dependsOn: ["b"] }] } }, /c1: compose\.yaml: service a depends on b, which it doesn't hold/);
  bad({ "compose.yaml": { kind: "compose", services: [{ key: "a", dependsOn: ["a"] }] } }, /c1: compose\.yaml: service a depends on itself/);
  bad({ "compose.yaml": { kind: "compose", services: [{ key: "a" }, { key: "b", dependsOn: ["a", "a"] }] } }, /c1: compose\.yaml: service b depends on a twice/);
  bad({ "compose.yaml": { kind: "compose", services: [{ key: "a", dependsOn: ["b"] }, { key: "b", dependsOn: ["a"] }] } }, /c1: compose\.yaml: services depend on each other in a cycle: a, b, a/);
  bad({ "main.tf": { kind: "terraform", resources: [{ type: "aws_s3_bucket", name: "a" }, { type: "aws_s3_bucket", name: "a" }] } }, /c1: main\.tf: resource aws_s3_bucket\.a twice/);
  bad({ "a.yaml": { kind: "kubernetes", objects: [{ apiVersion: "v1", kind: "Pod", name: "p" }, { apiVersion: "v1", kind: "Pod", name: "p", namespace: "default" }] } }, /c1: a\.yaml: object default\/Pod\/p twice/);
  // A secret with nowhere to go.
  bad({ "compose.yaml": { kind: "compose", services: [], secret: "s" } }, /c1: compose\.yaml: a planted secret needs a service to hold it/);
  bad({ "a.yaml": { kind: "kubernetes", objects: [], secret: "s" } }, /c1: a\.yaml: a planted secret needs an object to hold it/);
  // Eids: given twice at one step, clashing with a declared entity, or changing kind.
  bad({ "a.yaml": object({}), "b.yaml": object({}) }, /c1: a\.yaml and b\.yaml both give entity k8s:default\/Pod\/p/);
  bad({ "main.tf": TERRAFORM, "more.tf": { kind: "terraform", resources: [{ type: "aws_s3_bucket", name: "logs" }] } }, /c1: main\.tf and more\.tf both give entity tf:\.#aws_s3_bucket\.logs/);
  bad({ "a.yaml": object({}) }, /c1: a\.yaml gives entity k8s:default\/Pod\/p, which a step declares/, { entities: { adds: [{ id: "k8s:default/Pod/p", kind: "k8s-object", name: "p" }] } });
  assert.throws(() => scenario({ name: "bad", steps: steps(2, { 0: { entities: { adds: [{ id: "x", kind: "table", name: "x" }] } }, 1: { entities: { removes: ["x"] }, infra: { ".github/workflows/a.yml": { kind: "workflow", jobs: [{ id: "a", eid: "x" }] } } } }), expect: {} }), /c1: entity x was table, now ci-job/);
  // A path written both ways, in any step.
  assert.throws(() => scenario({ name: "bad", steps: steps(3, { 1: { infra: { "Dockerfile": { kind: "dockerfile", stages: [] } } }, 2: { files: { "Dockerfile": "FROM alpine\n" } } }), expect: {} }), /Dockerfile is written both as a file and as an infra input/);
  // And one that holds together passes.
  assert.doesNotThrow(() => scenario({ name: "ok", steps: steps(2, { 0: { entities: { adds: [{ id: "x", kind: "table", name: "x" }] } }, 1: { infra: { ".github/workflows/a.yml": WORKFLOW, "Dockerfile": DOCKERFILE, "compose.yaml": COMPOSE, "main.tf": TERRAFORM, "k8s/app.yaml": MANIFEST } } }), expect: {} }));
});

// @req DEF-6
test("the build writes each step's rendered infra files in its commit, so the repository holds exactly the text the declaration gives", () => {
  const s = scenario({ name: "infra-build", steps: steps(2, { 1: { infra: { "compose.yaml": COMPOSE } } }), expect: {} });
  const { commits } = compile(s);
  assert.deepEqual(commits[1]!.files, { "src/f1.ts": "1\n", "compose.yaml": renderInfra("compose.yaml", COMPOSE) });
});
