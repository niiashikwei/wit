/**
 * Infra as entities (2.15, ARCH-41; DEF-6's catalogue): a workflow, a Dockerfile, a compose file and a Terraform file
 * declared by their structure (sim/infra.ts), so the oracle knows every CI job, Docker stage, compose service and
 * Terraform resource and when each was added, changed or removed. Releases v1.0.0 (c01), v1.1.0 (c05) and v1.2.0 (c07).
 * Its right answers, from the declarations:
 * - c00: jobs build and test (test needs build); stages deps (FROM node:24) and app (FROM deps);
 * - c02: job lint is added and test now needs lint too (changed);
 * - c03: compose services db and web (web depends on db) are added;
 * - c04: Terraform resources aws_s3_bucket.logs and aws_iam_role.ci are added;
 * - c06: stage app is removed, web no longer depends on db (changed) and aws_iam_role.ci is removed.
 * Only what History keeps changes (a job's needs, a stage's FROM stage, a service's depends_on, a resource's type and
 * name): no step list or image moves, which History never stores. Kubernetes objects are left out: they are not
 * entities in 2.16.0 (sim-catalogue.test.ts lists them pending).
 */
import { scenario } from "../scenario-types.ts";
import type { InfraInput } from "../infra.ts";
import { DAY, HOUR, NOW } from "../time.ts";
import { commits, release } from "./code.ts";

const T0 = NOW - 2 * DAY;
const WF = ".github/workflows/ci.yml";
const workflow = (lint: boolean): InfraInput => ({
  kind: "workflow",
  jobs: [{ id: "build" }, ...(lint ? [{ id: "lint" }] : []), { id: "test", needs: lint ? ["build", "lint"] : ["build"] }],
});
const dockerfile = (app: boolean): InfraInput => ({ kind: "dockerfile", stages: [{ name: "deps", from: "node:24" }, ...(app ? [{ name: "app", from: "deps" }] : [])] });
const compose = (depends: boolean): InfraInput => ({ kind: "compose", services: [{ key: "db", image: "postgres:16" }, { key: "web", image: "nginx:1", ...(depends ? { dependsOn: ["db"] } : {}) }] });
const terraform = (role: boolean): InfraInput => ({ kind: "terraform", resources: [{ type: "aws_s3_bucket", name: "logs" }, ...(role ? [{ type: "aws_iam_role", name: "ci" }] : [])] });

export const infra = scenario({
  name: "infra",
  steps: commits(9, T0, 2 * HOUR, {
    0: { infra: { [WF]: workflow(false), Dockerfile: dockerfile(true) } },
    1: { tag: release("v1.0.0") },
    2: { infra: { [WF]: workflow(true) } },
    3: { infra: { "compose.yaml": compose(true) } },
    4: { infra: { "infra/main.tf": terraform(true) } },
    5: { tag: release("v1.1.0") },
    6: { infra: { Dockerfile: dockerfile(false), "compose.yaml": compose(false), "infra/main.tf": terraform(false) } },
    7: { tag: release("v1.2.0") },
  }),
  expect: {},
});
