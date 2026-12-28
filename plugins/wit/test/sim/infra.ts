/**
 * The scenario DSL's infra inputs (2.15, §5 Pipelines): a workflow, Dockerfile, compose file, Terraform
 * file or Kubernetes manifest declared as structure. From one declaration this gives the file's text,
 * as its tool writes it, and its entities, by eid with their relations as eids, so the infra truth is
 * declared and never read back from text by the readers it checks. A planted secret lands where each
 * format keeps a value and never in an entity. Part of the declaration layer: it imports only types.
 */
import type { Entity } from "./scenario-types.ts";

/** A job's `steps` are its steps' display names, written into the text; its entity holds them by ordinal, as CODE-31 reads them. */
export type Job = { id: string; needs?: string[]; steps?: string[]; eid?: string };
/** A stage's `from` is an earlier stage's name (matched without case, as Docker reads it) or an image. */
export type Stage = { name?: string; from: string; eid?: string };
export type Service = { key: string; dependsOn?: string[]; image?: string; eid?: string };
export type Resource = { type: string; name: string; eid?: string };
export type K8sObject = { apiVersion: string; kind: string; name: string; namespace?: string; eid?: string };
/** One infra file as declared; `secret` is planted where its format keeps a value. */
export type InfraInput = (
  | { kind: "workflow"; jobs: Job[] }
  | { kind: "dockerfile"; stages: Stage[] }
  | { kind: "compose"; services: Service[] }
  | { kind: "terraform"; resources: Resource[] }
  | { kind: "kubernetes"; objects: K8sObject[] }
) & { secret?: string };
const q = JSON.stringify;
/**
 * A name as a YAML scalar: plain when YAML reads it as that string, else double-quoted. A plain scalar
 * starting with a digit, sign, dot or ~ may read as a number, date or null, one holding anything but
 * letters, digits, _, ., / and - may break the line, and YAML 1.1 and 1.2 read these words as booleans or null.
 */
const scalar = (v: string) => (/^[A-Za-z_][A-Za-z0-9_.\/-]*$/.test(v) && !/^(y|n|yes|no|on|off|true|false|null)$/i.test(v) ? v : q(v));
const base = (path: string) => path.slice(path.lastIndexOf("/") + 1);
const COMPOSE = /^(docker-)?compose([.-][^/]*)?\.ya?ml$/;
const WORKFLOW = /^\.github\/workflows\/[^/]+\.ya?ml$/;

/** Each tool's rule for its names. */
const NAME = {
  job: [/^[A-Za-z_][A-Za-z0-9_-]*$/, "a GitHub Actions job id"],
  stage: [/^[A-Za-z][A-Za-z0-9_.-]*$/, "a Docker stage name"],
  image: [/^[A-Za-z0-9][A-Za-z0-9_.\/:@-]*$/, "an image name"],
  from: [/^[A-Za-z0-9][A-Za-z0-9_.\/:@-]*$/, "an image or stage name"],
  service: [/^[A-Za-z0-9][A-Za-z0-9_.-]*$/, "a compose service key"],
  type: [/^[a-z][a-z0-9]*_[a-z0-9_]+$/, "a Terraform resource type"],
  name: [/^[A-Za-z_][A-Za-z0-9_-]*$/, "a Terraform name"],
  apiVersion: [/^([a-z0-9.-]+\/)?v[0-9]+((alpha|beta)[0-9]+)?$/, "a Kubernetes apiVersion"],
  kind: [/^[A-Z][A-Za-z0-9]*$/, "a Kubernetes kind"],
  k8sName: [/^[a-z0-9]([a-z0-9.-]{0,251}[a-z0-9])?$/, "a Kubernetes name"],
  namespace: [/^[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?$/, "a Kubernetes namespace"],
  secret: [/^[A-Za-z0-9_.:\/@+=-]+$/, "one token"],
} as const satisfies Record<string, readonly [RegExp, string]>;

/** A stage's key: its name lowercased, as Docker names stages, or `#<ordinal>`. */
const stageName = (st: Stage, i: number) => st.name?.toLowerCase() ?? `#${i}`;
/** The index of the stage a FROM at stage `i` names, matched without case, or -1: an image. */
const stageFrom = (stages: Stage[], i: number) => stages.findIndex((s, k) => k < i && s.name !== undefined && s.name.toLowerCase() === stages[i]!.from.toLowerCase());
const nsOf = (o: K8sObject) => o.namespace ?? "default";
const objectKey = (o: K8sObject) => `${nsOf(o)}/${o.kind}/${o.name}`;
const dirOf = (path: string) => (path.includes("/") ? path.slice(0, path.lastIndexOf("/")) : ".");

type Kind = InfraInput["kind"];
type Of<K extends Kind> = Extract<InfraInput, { kind: K }>;
/** What a format's check reports through: `at` a problem, `fits` a name to its tool's rule, `once` a key. */
type Check = {
  at: (why: string) => void;
  fits: (what: keyof typeof NAME, v: string, label: string) => boolean;
  once: (key: string, label: string) => void;
};
/** One infra format: where its files live, its items, what it refuses, its text and its entities. */
type Format<K extends Kind> = {
  path: (p: string) => boolean;
  what: string;
  items: (i: Of<K>) => { eid?: string }[];
  problems: (i: Of<K>, c: Check) => void;
  render: (path: string, i: Of<K>) => string;
  entities: (path: string, i: Of<K>) => Entity[];
  /** The planted secret's other forms in the text (none if absent). */
  encoded?: (i: Of<K>, secret: string) => string[];
};

/** One item's edges (a job's `needs`, a service's `dependsOn`), each to another item its file holds, once. */
function edgeProblems(c: Check, label: string, verb: string, self: string, targets: string[], keys: Set<string>): void {
  const seen = new Set<string>();
  for (const t of targets) {
    if (t === self) c.at(`${label} ${verb} itself`);
    else if (!keys.has(t)) c.at(`${label} ${verb} ${t}, which it doesn't hold`);
    else if (seen.has(t)) c.at(`${label} ${verb} ${t} twice`);
    seen.add(t);
  }
}

/**
 * Each cycle of the items' edges, as the walk that closes it (a, …, a), found by one depth-first search
 * in declaration order: one per edge back to an item still being walked. An edge to itself or to nothing
 * is left to edgeProblems.
 */
function cycles(items: [string, string[]][]): string[][] {
  const edges = new Map(items);
  const state = new Map<string, "walking" | "done">();
  const path: string[] = [];
  const out: string[][] = [];
  const walk = (k: string) => {
    state.set(k, "walking");
    path.push(k);
    for (const t of edges.get(k)!) {
      if (t === k || !edges.has(t)) continue;
      if (state.get(t) === "walking") out.push([...path.slice(path.indexOf(t)), t]);
      else if (!state.has(t)) walk(t);
    }
    path.pop();
    state.set(k, "done");
  };
  for (const [k] of items) if (!state.has(k)) walk(k);
  return out;
}

const FORMATS: { [K in Kind]: Format<K> } = {
  workflow: {
    path: (p) => WORKFLOW.test(p),
    what: "a workflow path (.github/workflows/*.yml or .yaml)",
    items: (i) => i.jobs,
    problems: (i, c) => {
      const ids = new Set(i.jobs.map((j) => j.id));
      for (const j of i.jobs) {
        c.fits("job", j.id, "job id");
        c.once(j.id, `job ${j.id}`);
        for (const s of j.steps ?? []) if (!s || /[\r\n]/.test(s)) c.at(`job ${j.id}'s step ${q(s)} is not a one-line name`);
        edgeProblems(c, `job ${j.id}`, "needs", j.id, j.needs ?? [], ids);
      }
      for (const cycle of cycles(i.jobs.map((j) => [j.id, j.needs ?? []]))) c.at(`jobs need each other in a cycle: ${cycle.join(", ")}`);
    },
    render: (path, i) => {
      const name = scalar(base(path).replace(/\.ya?ml$/, ""));
      const env = i.secret === undefined ? "" : `env:\n  PLANTED: ${q(i.secret)}\n`;
      const jobs = i.jobs.map((j) => {
        const needs = j.needs?.length ? `    needs: [${j.needs.map(scalar).join(", ")}]\n` : "";
        const steps = j.steps?.length ? `    steps:\n${j.steps.map((s, k) => `      - name: ${q(s)}\n        run: echo ${k + 1}\n`).join("")}` : "    steps: []\n";
        return `  ${scalar(j.id)}:\n    runs-on: ubuntu-latest\n${needs}${steps}`;
      });
      return `name: ${name}\non: push\n${env}jobs:${jobs.length ? `\n${jobs.join("")}` : " {}\n"}`;
    },
    entities: (path, i) => {
      const eid = new Map(i.jobs.map((j) => [j.id, j.eid ?? `ci:${path}#${j.id}`]));
      return i.jobs.map((j) => ({ id: eid.get(j.id)!, kind: "ci-job", name: j.id, attrs: { needs: (j.needs ?? []).map((n) => eid.get(n)!), steps: (j.steps ?? []).map((_, k) => k + 1) } }));
    },
  },
  dockerfile: {
    path: (p) => base(p).startsWith("Dockerfile"),
    what: "a Dockerfile path (basename Dockerfile*)",
    items: (i) => i.stages,
    problems: (i, c) =>
      i.stages.forEach((st, k) => {
        if (st.name !== undefined && c.fits("stage", st.name, "stage name")) c.once(st.name.toLowerCase(), `stage ${st.name}`);
        if (!c.fits("from", st.from, "FROM")) return;
        const later = i.stages.findIndex((s, m) => m >= k && s.name?.toLowerCase() === st.from.toLowerCase());
        if (later >= 0 && stageFrom(i.stages, k) < 0) c.at(`stage ${stageName(st, k)}'s FROM ${st.from} names a later stage`);
      }),
    render: (_, i) => (i.secret === undefined ? "" : `ARG PLANTED=${q(i.secret)}\n`) + i.stages.map((st, k) => `FROM ${st.from}${st.name === undefined ? "" : ` AS ${st.name}`}\nRUN echo ${k}\n`).join(""),
    entities: (path, i) => {
      const eids = i.stages.map((st, k) => st.eid ?? `docker:${path}#${stageName(st, k)}`);
      return i.stages.map((st, k) => {
        const from = stageFrom(i.stages, k);
        return { id: eids[k]!, kind: "docker-stage", name: stageName(st, k), attrs: from < 0 ? { image: st.from } : { from: eids[from]! } };
      });
    },
  },
  compose: {
    path: (p) => COMPOSE.test(base(p)),
    what: "a compose path (compose*.yaml or docker-compose*.yml)",
    items: (i) => i.services,
    problems: (i, c) => {
      const keys = new Set(i.services.map((s) => s.key));
      if (i.secret !== undefined && !i.services.length) c.at("a planted secret needs a service to hold it");
      for (const s of i.services) {
        c.fits("service", s.key, "service");
        c.once(s.key, `service ${s.key}`);
        if (s.image !== undefined) c.fits("image", s.image, `service ${s.key}'s image`);
        edgeProblems(c, `service ${s.key}`, "depends on", s.key, s.dependsOn ?? [], keys);
      }
      for (const cycle of cycles(i.services.map((s) => [s.key, s.dependsOn ?? []]))) c.at(`services depend on each other in a cycle: ${cycle.join(", ")}`);
    },
    render: (_, i) => {
      const env = i.secret === undefined ? "" : `    environment:\n      PLANTED: ${q(i.secret)}\n`;
      const services = i.services.map((s) => `  ${scalar(s.key)}:\n    image: ${q(s.image ?? "busybox")}\n${s.dependsOn?.length ? `    depends_on:\n${s.dependsOn.map((d) => `      - ${scalar(d)}\n`).join("")}` : ""}${env}`);
      return `services:${services.length ? `\n${services.join("")}` : " {}\n"}`;
    },
    entities: (path, i) => {
      const eid = new Map(i.services.map((s) => [s.key, s.eid ?? `compose:${path}#${s.key}`]));
      return i.services.map((s) => ({ id: eid.get(s.key)!, kind: "compose-service", name: s.key, attrs: { dependsOn: (s.dependsOn ?? []).map((d) => eid.get(d)!), ...(s.image === undefined ? {} : { image: s.image }) } }));
    },
  },
  terraform: {
    path: (p) => p.endsWith(".tf"),
    what: "a Terraform path (*.tf)",
    items: (i) => i.resources,
    problems: (i, c) => {
      for (const r of i.resources) {
        c.fits("type", r.type, "resource type");
        c.fits("name", r.name, "resource name");
        c.once(`${r.type}.${r.name}`, `resource ${r.type}.${r.name}`);
      }
    },
    render: (_, i) => {
      const blocks = i.resources.map((r) => `resource ${q(r.type)} ${q(r.name)} {\n}\n`);
      if (i.secret !== undefined) blocks.push(`variable "planted" {\n  default = ${q(i.secret)}\n}\n`);
      return blocks.join("\n");
    },
    entities: (path, i) => i.resources.map((r) => ({ id: r.eid ?? `tf:${dirOf(path)}#${r.type}.${r.name}`, kind: "tf-resource", name: `${r.type}.${r.name}` })),
  },
  kubernetes: {
    path: (p) => /\.ya?ml$/.test(p) && !WORKFLOW.test(p) && !COMPOSE.test(base(p)) && !/^kustomization\.ya?ml$/i.test(base(p)),
    what: "a Kubernetes manifest path (*.yaml or *.yml, not a workflow, compose or Kustomize file)",
    items: (i) => i.objects,
    problems: (i, c) => {
      if (i.secret !== undefined && !i.objects.length) c.at("a planted secret needs an object to hold it");
      for (const o of i.objects) {
        c.fits("apiVersion", o.apiVersion, "apiVersion");
        c.fits("kind", o.kind, "kind");
        c.fits("k8sName", o.name, "name");
        if (o.namespace !== undefined) c.fits("namespace", o.namespace, "namespace");
        c.once(objectKey(o), `object ${objectKey(o)}`);
      }
    },
    render: (_, i) => {
      const secret = i.secret;
      const secrets = i.objects.some((o) => o.kind === "Secret");
      return i.objects
        .map((o, k) => {
          const ns = o.namespace === undefined ? "" : `  namespace: ${scalar(o.namespace)}\n`;
          const note = secret !== undefined && !secrets && k === 0 ? `  annotations:\n    planted: ${q(secret)}\n` : "";
          const data = secret !== undefined && o.kind === "Secret" ? `stringData:\n  planted: ${q(secret)}\ndata:\n  planted: ${q(btoa(secret))}\n` : "";
          return `apiVersion: ${scalar(o.apiVersion)}\nkind: ${scalar(o.kind)}\nmetadata:\n  name: ${scalar(o.name)}\n${ns}${note}${data}`;
        })
        .join("---\n");
    },
    entities: (_, i) => i.objects.map((o) => ({ id: o.eid ?? `k8s:${objectKey(o)}`, kind: "k8s-object", name: objectKey(o), attrs: { apiVersion: o.apiVersion } })),
    encoded: (i, secret) => (i.objects.some((o) => o.kind === "Secret") ? [btoa(secret)] : []),
  },
};
/** The input's format, typed for any input (each format takes only its own kind, which `kind` picks). */
const formatOf = (input: InfraInput) => FORMATS[input.kind] as unknown as Format<Kind>;

/** What doesn't hold together in one infra input at `path`, each named by its path. */
export function infraProblems(path: string, input: InfraInput): string[] {
  const format = formatOf(input);
  if (!format.path(path)) return [`${path} is not ${format.what}`];
  const out: string[] = [];
  const seen = new Set<string>();
  const at = (why: string) => void out.push(`${path}: ${why}`);
  const c: Check = {
    at,
    fits: (what, v, label) => NAME[what][0].test(v) || (at(`${label} ${q(v)} is not ${NAME[what][1]}`), false),
    once: (key, label) => void (seen.has(key) ? at(`${label} twice`) : seen.add(key)),
  };
  if (input.secret !== undefined) c.fits("secret", input.secret, "the planted secret");
  if (format.items(input).some((x) => x.eid === "")) at("an eid is empty");
  format.problems(input, c);
  return out;
}

/** The file's text, as its tool writes it, with the planted secret in its place. */
export function renderInfra(path: string, input: InfraInput): string {
  return formatOf(input).render(path, input);
}

/** The entities the file declares, in its order: by eid (its own, or one from its path and key), kind and name, with relations as eids. */
export function infraEntities(path: string, input: InfraInput): Entity[] {
  return formatOf(input).entities(path, input);
}

/** Every form of the input's planted secret its text holds: the secret, and any encoding of it (a Secret's base64 data:). */
export function plantedForms(input: InfraInput): string[] {
  return input.secret === undefined ? [] : [input.secret, ...(formatOf(input).encoded?.(input, input.secret) ?? [])];
}
