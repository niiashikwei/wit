/**
 * Kubernetes manifests (CODE-35): each object of a plain multi-document YAML manifest by namespace (or
 * `default`), kind and name, read through the YAML-subset reader (`openapi-yaml.ts`); Helm templates and
 * Kustomize files are classed "by file" and never read for objects. Pure, linear and never throwing.
 *
 * - An object is a document whose root mapping has a string `apiVersion`, a string `kind` and a `metadata`
 *   mapping with a string `name`, each by Kubernetes' rule, and a `metadata.namespace` that is a DNS label,
 *   or none (or empty) for `default`. Cluster-scoped kinds are keyed with `default` too, as §5's eid is, so
 *   no list of scopes is needed. Only a document's own keys count: templates, references, schemas, data,
 *   annotations and manifests quoted in a string or block scalar never make one.
 * - The same object twice in one file is one, at its first place, with the last document's `apiVersion`
 *   (as applying the file in order leaves it).
 * - Given a tree's files, a Helm template is any file under the `templates/` folder of a chart (a folder
 *   holding `Chart.yaml`, at any depth) or any YAML file holding `{{`; a Kustomize file is a
 *   `kustomization.yaml`, `kustomization.yml` or `Kustomization`, and each file one names from its own
 *   folder as a patch, transformer, generator, validator, replacement or configuration. A kustomization's
 *   name wins over a template's and a template's over a patch's. A kustomization's `resources` are plain
 *   manifests, read like any other.
 * - Only namespaces, kinds, names and `apiVersion`s are kept: never a Secret's or ConfigMap's `data:` or
 *   `stringData:`, an env value, a label or an annotation.
 *
 * The match key is `object <namespace>/<kind>/<name>`; each object is also a `k8s-object` entity by its
 * display eid `k8s:<namespace>/<kind>/<name>`, with no path (§5: hash(namespace or default, kind, name)).
 */
import type { Work } from "../code/tokenize.ts";
import { readYaml, readYamlDocuments, type Value } from "./openapi-yaml.ts";

export type K8sObject = { namespace: string; kind: string; name: string; apiVersion: string };
export type K8sByFile = "helm" | "kustomize";
/** A tree's manifests: each plain YAML file's objects, in the order given, and each file classed by file. */
export type K8sRead = { objects: Map<string, K8sObject[]>; byFile: Map<string, K8sByFile> };
export type K8sEntity = { id: string; kind: "k8s-object"; name: string; attrs: { apiVersion: string } };

// Kubernetes' rules: `[group/]version`, a CamelCase kind, a name (a DNS subdomain, widened by `_` and `:`
// as RBAC names like `system:aggregate-to-view` have them, and capitals) and a namespace (a DNS label).
const RULES = {
  apiVersion: [/^(?:[a-z0-9](?:[a-z0-9.-]{0,251}[a-z0-9])?\/)?v[0-9]+(?:(?:alpha|beta)[0-9]+)?$/, 300],
  kind: [/^[A-Z][A-Za-z0-9]{0,62}$/, 63],
  name: [/^[A-Za-z0-9](?:[A-Za-z0-9._:-]{0,251}[A-Za-z0-9])?$/, 253],
  namespace: [/^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/, 63],
} as const satisfies Record<string, readonly [RegExp, number]>;

/** Whether `v` is text that fits its rule (its length checked first, so a long value is never matched). */
function fits(v: Value | undefined, rule: keyof typeof RULES, work: Work): v is string {
  if (typeof v !== "string") return false;
  work.n += v.length;
  return v.length <= RULES[rule][1] && RULES[rule][0].test(v);
}

/** The object a parsed document declares, or null. */
function objectOf(doc: Value, work: Work): K8sObject | null {
  if (!(doc instanceof Map)) return null;
  const meta = doc.get("metadata");
  if (!(meta instanceof Map)) return null;
  const apiVersion = doc.get("apiVersion");
  const kind = doc.get("kind");
  const name = meta.get("name");
  const namespace = meta.get("namespace") ?? "";
  if (!fits(apiVersion, "apiVersion", work) || !fits(kind, "kind", work) || !fits(name, "name", work)) return null;
  if (namespace !== "" && !fits(namespace, "namespace", work)) return null;
  return { namespace: namespace || "default", kind, name, apiVersion };
}

const keyOf = (o: K8sObject) => `${o.namespace}/${o.kind}/${o.name}`;

/** The objects of a file's parsed documents, each once, in the order first written. */
export function objectsOf(docs: Value[], work: Work = { n: 0 }): K8sObject[] {
  const found = new Map<string, K8sObject>();
  for (const doc of docs) {
    work.n++;
    const o = objectOf(doc, work);
    if (!o) continue;
    const key = keyOf(o);
    const first = found.get(key);
    if (first) first.apiVersion = o.apiVersion;
    else found.set(key, o);
  }
  return [...found.values()];
}

/** The objects in a plain manifest's text (all its documents). */
export function manifestObjects(text: string, work: Work = { n: 0 }): K8sObject[] {
  return objectsOf(readYamlDocuments(text, work), work);
}

const KUSTOMIZATION = new Set(["kustomization.yaml", "kustomization.yml", "Kustomization"]);
// The kustomization fields that name files Kustomize reads as its own: each entry a path, or a mapping with one.
const NAMING = ["patchesStrategicMerge", "patchesJson6902", "patches", "transformers", "generators", "validators", "replacements", "configurations"];
const YAML = /\.ya?ml$/;

const slash = (path: string) => path.lastIndexOf("/");
const dirOf = (path: string) => path.slice(0, Math.max(slash(path), 0));
const baseOf = (path: string) => path.slice(slash(path) + 1);

/** The paths a kustomization's parsed document names as its own files. */
function namedBy(doc: Value, work: Work): string[] {
  if (!(doc instanceof Map)) return [];
  const out: string[] = [];
  for (const field of NAMING) {
    const list = doc.get(field);
    if (!Array.isArray(list)) continue;
    for (const e of list) {
      work.n++;
      const path = e instanceof Map ? e.get("path") : e;
      if (typeof path === "string") out.push(path);
    }
  }
  return out;
}

/** `ref` resolved from folder `dir` (`""` for the root), or null when it is absolute or climbs above the root. */
function resolve(dir: string, ref: string, work: Work): string | null {
  work.n += dir.length + ref.length;
  if (ref.startsWith("/")) return null;
  const parts = dir ? dir.split("/") : [];
  for (const seg of ref.split("/")) {
    if (seg === "" || seg === ".") continue;
    if (seg !== "..") parts.push(seg);
    else if (parts.length) parts.pop();
    else return null;
  }
  return parts.join("/");
}

/** Chart folders by path segment: a node is a folder, `chart` when it holds `Chart.yaml` (the root is `""`). */
type Folder = { chart: boolean; kids: Map<string, Folder> };
const folder = (): Folder => ({ chart: false, kids: new Map() });

/** Marks folder `dir` (`""` for the root) a chart in the tree at `root`. */
function addChart(root: Folder, dir: string, work: Work): void {
  work.n += dir.length;
  let at = root;
  for (const seg of dir ? dir.split("/") : []) {
    let next = at.kids.get(seg);
    if (!next) at.kids.set(seg, (next = folder()));
    at = next;
  }
  at.chart = true;
}

/** Whether `path` lies under the `templates/` folder of a chart, in one pass over its segments. */
function inTemplates(path: string, root: Folder, work: Work): boolean {
  work.n += path.length;
  const segs = path.split("/");
  let at: Folder | undefined = root;
  for (let i = 0; at && i < segs.length - 1; at = at.kids.get(segs[i++]!)) {
    if (at.chart && segs[i] === "templates") return true;
  }
  return false;
}

/**
 * A tree's manifests, given its files as `[path, text]` (`/`-separated paths): each file classed by file
 * (Helm or Kustomize, in the order given), and each other YAML file's objects.
 */
export function readKubernetes(files: Iterable<readonly [string, string]>, work: Work = { n: 0 }): K8sRead {
  const list = [...files];
  const charts = folder();
  const named = new Set<string>();
  for (const [path, text] of list) {
    work.n += path.length;
    const base = baseOf(path);
    if (base === "Chart.yaml") addChart(charts, dirOf(path), work);
    if (!KUSTOMIZATION.has(base)) continue;
    for (const ref of namedBy(readYaml(text, work), work)) {
      const p = resolve(dirOf(path), ref, work);
      if (p !== null) named.add(p);
    }
  }
  const objects = new Map<string, K8sObject[]>();
  const byFile = new Map<string, K8sByFile>();
  for (const [path, text] of list) {
    const yaml = YAML.test(path);
    if (yaml) work.n += text.length;
    if (KUSTOMIZATION.has(baseOf(path))) byFile.set(path, "kustomize");
    else if (inTemplates(path, charts, work) || (yaml && text.includes("{{"))) byFile.set(path, "helm");
    else if (named.has(path)) byFile.set(path, "kustomize");
    else if (yaml) objects.set(path, manifestObjects(text, work));
  }
  return { objects, byFile };
}

/** The match keys of a file's objects: `object <namespace>/<kind>/<name>`. */
export function kubernetesKeys(objects: K8sObject[]): string[] {
  return objects.map((o) => `object ${keyOf(o)}`);
}

/** Each object as a `k8s-object` entity by its display eid, with `apiVersion` its only attr. */
export function kubernetesEntities(objects: K8sObject[]): K8sEntity[] {
  return objects.map((o) => ({ id: `k8s:${keyOf(o)}`, kind: "k8s-object", name: keyOf(o), attrs: { apiVersion: o.apiVersion } }));
}
