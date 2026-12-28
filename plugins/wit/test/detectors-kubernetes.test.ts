// The kubernetes family (CODE-35): plain multi-document YAML manifests read through the YAML-subset reader
// into each object by namespace (or `default`), kind and name, pure, linear and never throwing; Helm
// templates and Kustomize files are classed "by file" and never read for objects; never a Secret's or
// ConfigMap's data:, stringData:, an env value or an annotation. The family is held to the detector gate on
// its sealed corpus (test/corpus/kubernetes), whose match key is `object <namespace or default>/<kind>/<name>`.
import assert from "node:assert/strict";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { accuracyGate, type CorpusExpect, scoreCorpus } from "../build/accuracy.ts";
import { kubernetesEntities, kubernetesKeys, manifestObjects, objectsOf, readKubernetes } from "../src/analyze/detectors/kubernetes.ts";
import { readYamlDocuments } from "../src/analyze/detectors/openapi-yaml.ts";
import { type InfraInput, infraEntities, renderInfra } from "./sim/infra.ts";

const objects = (...l: string[]) => manifestObjects(l.join("\n") + "\n");
const keys = (...l: string[]) => kubernetesKeys(objects(...l));

// @req CODE-35
test("a manifest's objects: each document with a string apiVersion, kind and metadata.name, by namespace or default, kind and name, cluster-scoped kinds keyed with default too", () => {
  const text = [
    "# a golden manifest",
    "apiVersion: v1",
    "kind: Namespace",
    "metadata:",
    "  name: shop",
    "---",
    "apiVersion: apps/v1",
    "kind: Deployment",
    "metadata:",
    "  name: api",
    "  namespace: shop",
    "  labels: {app: api}",
    "spec:",
    "  template:",
    "    metadata:",
    "      name: api-pod",
    "    spec:",
    "      containers:",
    "      - name: api",
    "        image: ghcr.io/example/api:1",
    "---",
    "apiVersion: rbac.authorization.k8s.io/v1",
    "kind: ClusterRole",
    "metadata:",
    "  name: system:aggregate-to-view-widgets",
    "---",
    "kind: CustomResourceDefinition",
    "apiVersion: apiextensions.k8s.io/v1",
    "metadata: {name: widgets.example.com}",
    "---",
    "apiVersion: example.com/v1alpha1",
    "kind: Widget",
    "metadata:",
    "  name: w_1",
    "  namespace: ''",
    "---",
    "apiVersion: v1",
    "kind: ConfigMap",
    "metadata:",
    "  name: null-namespace",
    "  namespace:",
  ];
  assert.deepEqual(objects(...text), [
    { namespace: "default", kind: "Namespace", name: "shop", apiVersion: "v1" },
    { namespace: "shop", kind: "Deployment", name: "api", apiVersion: "apps/v1" },
    { namespace: "default", kind: "ClusterRole", name: "system:aggregate-to-view-widgets", apiVersion: "rbac.authorization.k8s.io/v1" },
    { namespace: "default", kind: "CustomResourceDefinition", name: "widgets.example.com", apiVersion: "apiextensions.k8s.io/v1" },
    { namespace: "default", kind: "Widget", name: "w_1", apiVersion: "example.com/v1alpha1" },
    { namespace: "default", kind: "ConfigMap", name: "null-namespace", apiVersion: "v1" },
  ]);
  assert.deepEqual(keys(...text), [
    "object default/Namespace/shop",
    "object shop/Deployment/api",
    "object default/ClusterRole/system:aggregate-to-view-widgets",
    "object default/CustomResourceDefinition/widgets.example.com",
    "object default/Widget/w_1",
    "object default/ConfigMap/null-namespace",
  ]);
  // Flow style, quoted keys and values, tags, a directive, end markers, CRLF and a BOM.
  assert.deepEqual(keys("{apiVersion: v1, kind: Service, metadata: {name: s, namespace: edge}}"), ["object edge/Service/s"]);
  assert.deepEqual(keys('"apiVersion": "v1"', "'kind': !!str ConfigMap", "metadata:", "  \"name\": 'q'"), ["object default/ConfigMap/q"]);
  assert.deepEqual(keys("%YAML 1.2", "---", "apiVersion: v1", "kind: ConfigMap", "metadata: {name: a}", "...", "--- # next", "apiVersion: v1", "kind: ConfigMap", "metadata: {name: b}"), ["object default/ConfigMap/a", "object default/ConfigMap/b"]);
  assert.deepEqual(kubernetesKeys(manifestObjects("\ufeffapiVersion: v1\r\nkind: Pod\r\nmetadata:\r\n  name: p\r\n")), ["object default/Pod/p"]);
  // objectsOf reads already-parsed documents.
  assert.deepEqual(objectsOf(readYamlDocuments("apiVersion: v1\nkind: Pod\nmetadata: {name: p, namespace: n}\n")), [{ namespace: "n", kind: "Pod", name: "p", apiVersion: "v1" }]);
  assert.deepEqual(objectsOf([]), []);
  assert.deepEqual(objectsOf([null, "text", [], new Map([["kind", "Pod"]])]), []);
});

// @req CODE-35
test("the same object twice in one file is one, at its first place with the last document's apiVersion; the same name in another namespace or kind is another", () => {
  assert.deepEqual(
    objects(
      "apiVersion: autoscaling/v1",
      "kind: HorizontalPodAutoscaler",
      "metadata: {name: api, namespace: shop}",
      "---",
      "apiVersion: v1",
      "kind: Service",
      "metadata: {name: api, namespace: shop}",
      "---",
      "apiVersion: autoscaling/v2",
      "kind: HorizontalPodAutoscaler",
      "metadata: {name: api, namespace: shop}",
      "---",
      "apiVersion: v1",
      "kind: Service",
      "metadata: {name: api}",
    ),
    [
      { namespace: "shop", kind: "HorizontalPodAutoscaler", name: "api", apiVersion: "autoscaling/v2" },
      { namespace: "shop", kind: "Service", name: "api", apiVersion: "v1" },
      { namespace: "default", kind: "Service", name: "api", apiVersion: "v1" },
    ],
  );
});

// @req CODE-35
test("only a document's own apiVersion, kind and metadata make an object: templates, references, schemas, data, annotations, quoted manifests and comments make none", () => {
  const out = keys(
    "# apiVersion: v1",
    "# kind: Service",
    "# metadata:",
    "#   name: commented",
    "apiVersion: apps/v1",
    "kind: StatefulSet",
    "metadata:",
    "  name: db",
    "  namespace: data",
    "  ownerReferences:",
    "  - apiVersion: example.com/v1",
    "    kind: Database",
    "    name: owner",
    "  annotations:",
    "    kubectl.kubernetes.io/last-applied-configuration: |",
    '      {"apiVersion":"apps/v1","kind":"StatefulSet","metadata":{"name":"previous"}}',
    "    example.com/manifest: |",
    "      apiVersion: v1",
    "      kind: Service",
    "      metadata:",
    "        name: annotated",
    "spec:",
    "  template:",
    "    metadata:",
    "      name: pod-template",
    "  volumeClaimTemplates:",
    "  - metadata:",
    "      name: claim-template",
    "  scaleTargetRef: {apiVersion: apps/v1, kind: Deployment, name: target}",
    "---",
    "apiVersion: v1",
    "kind: ConfigMap",
    "metadata:",
    "  name: bundle",
    "data:",
    "  kind: Deployment",
    "  name: data-key",
    "  manifests.yaml: |",
    "    apiVersion: v1",
    "    kind: Pod",
    "    metadata:",
    "      name: quoted-pod",
    "    ---",
    "    apiVersion: v1",
    "    kind: Service",
    "    metadata:",
    "      name: quoted-after-marker",
    "---",
    "apiVersion: apiextensions.k8s.io/v1",
    "kind: CustomResourceDefinition",
    "metadata: {name: gadgets.example.com}",
    "spec:",
    "  names: {kind: Gadget, listKind: GadgetList}",
    "  versions:",
    "  - name: v1",
    "    schema:",
    "      openAPIV3Schema:",
    "        properties:",
    "          kind: {type: string}",
    "          metadata: {properties: {name: {type: string}}}",
  );
  assert.deepEqual(out, ["object data/StatefulSet/db", "object default/ConfigMap/bundle", "object default/CustomResourceDefinition/gadgets.example.com"]);
  const none: string[][] = [
    ["kind: ConfigMap", "metadata: {name: no-api-version}"],
    ["apiVersion: v1", "metadata: {name: no-kind}"],
    ["apiVersion: v1", "kind: ConfigMap"],
    ["apiVersion: v1", "kind: ConfigMap", "metadata: {labels: {name: label}}"],
    ["apiVersion: v1", "kind: ConfigMap", "metadata: {generateName: job-}"],
    ["apiVersion: v1", "kind: ConfigMap", "metadata:", "  name:"],
    ["apiVersion: v1", "kind: ConfigMap", "metadata: {name: [a]}"],
    ["apiVersion: v1", "kind: {name: Map}", "metadata: {name: a}"],
    ["apiVersion: [v1]", "kind: ConfigMap", "metadata: {name: a}"],
    ["apiVersion: v1", "kind: Pod", "name: top-level"],
    ["apiVersion: v1", "kind: ConfigMap", "metadata: text"],
    ["- apiVersion: v1", "  kind: ConfigMap", "  metadata: {name: in-a-list}"],
    ["apiVersion: v1", "kind: ConfigMap", "metadata: {name: a, namespace: [x]}"],
    ["apiVersion: v1", "kind: Config", "clusters: [{name: c}]", "contexts: [{name: x}]"],
    ["kind: Cluster", "apiVersion: kind.x-k8s.io/v1alpha4", "name: dev"],
    ["just text"],
    [""],
  ];
  for (const l of none) assert.deepEqual(objects(...l), [], l.join(" | "));
});

// @req CODE-35
test("poisoned, Unicode and over-long names: apiVersion, kind, name and namespace each by Kubernetes' rule, prototype names are text, and nothing throws", () => {
  const doc = (apiVersion: string, kind: string, name: string, namespace?: string) =>
    `apiVersion: ${JSON.stringify(apiVersion)}\nkind: ${JSON.stringify(kind)}\nmetadata:\n  name: ${JSON.stringify(name)}\n${namespace === undefined ? "" : `  namespace: ${JSON.stringify(namespace)}\n`}`;
  const read = (...a: Parameters<typeof doc>) => kubernetesKeys(manifestObjects(doc(...a)));
  for (const [args, key] of [
    [["v1", "ConfigMap", "constructor"], "object default/ConfigMap/constructor"],
    [["v1", "ConfigMap", "tostring", "prototype"], "object prototype/ConfigMap/tostring"],
    [["example.com/v1", "Constructor", "valueof", "constructor"], "object constructor/Constructor/valueof"],
    [["v1", "ConfigMap", "x.y-z_0:a"], "object default/ConfigMap/x.y-z_0:a"],
    [["v1", "ConfigMap", "A"], "object default/ConfigMap/A"],
    [["v1", "ConfigMap", `a${"b".repeat(251)}c`], `object default/ConfigMap/a${"b".repeat(251)}c`],
    [["v1", "ConfigMap", "a", `n${"s".repeat(61)}x`], `object n${"s".repeat(61)}x/ConfigMap/a`],
    [["v2beta2", `K${"k".repeat(62)}`, "a"], `object default/K${"k".repeat(62)}/a`],
    [[`${"g".repeat(253)}/v1`, "ConfigMap", "a"], "object default/ConfigMap/a"],
  ] as [Parameters<typeof doc>, string][])
    assert.deepEqual(read(...args), [key], args.join(" "));
  for (const args of [
    ["v1", "ConfigMap", "__proto__"],
    ["v1", "ConfigMap", "café"],
    ["v1", "ConfigMap", "web\u202eexe.yaml"],
    ["v1", "ConfigMap", "zero\u200bwidth"],
    ["v1", "ConfigMap", "has space"],
    ["v1", "ConfigMap", "-dash"],
    ["v1", "ConfigMap", "dash-"],
    ["v1", "ConfigMap", "path/like"],
    ["v1", "ConfigMap", "nul\0"],
    ["v1", "ConfigMap", `a${"b".repeat(252)}c`],
    ["v1", "ConfigMap", "a", "I18N"],
    ["v1", "ConfigMap", "a", "i18n\tx"],
    ["v1", "ConfigMap", "a", "dotted.namespace"],
    ["v1", "ConfigMap", "a", `n${"s".repeat(62)}x`],
    ["v1", "ConfigMap", "a", "__proto__"],
    ["v1", "configmap", "a"],
    ["v1", "Config Map", "a"],
    ["v1", `K${"k".repeat(63)}`, "a"],
    ["v1", "Kind\u202e", "a"],
    ["v1 ", "ConfigMap", "a"],
    ["builtin", "LabelTransformer", "a"],
    ["https://user:pass@example.com/v1", "ConfigMap", "a"],
    ["apps/v1/extra", "ConfigMap", "a"],
    [`${"g".repeat(254)}/v1`, "ConfigMap", "a"],
  ] as Parameters<typeof doc>[])
    assert.deepEqual(read(...args), [], JSON.stringify(args));
  assert.deepEqual(kubernetesKeys(manifestObjects("apiVersion: v1\nkind: ConfigMap\nmetadata:\n  __proto__: {name: polluted}\n  name: real\n")), ["object default/ConfigMap/real"]);
  assert.equal(({} as Record<string, unknown>).name, undefined);
  assert.equal(Object.getPrototypeOf({}), Object.prototype);

  // Poisoned paths in the file map are text too.
  const scan = readKubernetes([["__proto__", "apiVersion: v1\nkind: Pod\nmetadata: {name: p}\n"], ["constructor.yaml", "apiVersion: v1\nkind: Pod\nmetadata: {name: c}\n"], ["toString/templates/x.yaml", "{{ x }}"]]);
  assert.deepEqual([...scan.objects], [["constructor.yaml", [{ namespace: "default", kind: "Pod", name: "c", apiVersion: "v1" }]]]);
  assert.deepEqual([...scan.byFile], [["toString/templates/x.yaml", "helm"]]);

  // Random damage to a real manifest, and random bytes: the reader always answers.
  const manifest = readFileSync(join(import.meta.dirname, "corpus", "kubernetes", "fixtures", "kubernetes", "ingress-nginx.yaml"), "utf8");
  let seed = 35;
  const rnd = () => (seed = (seed * 1103515245 + 12345) % 2 ** 31) / 2 ** 31;
  const alphabet = " \n\t-:#'\"{}[],|>&*!?%\\\r\u00e9\ud83d\u202e@/.";
  for (let n = 0; n < 300; n++) {
    const at = Math.floor(rnd() * manifest.length);
    const cut = manifest.slice(at, at + Math.floor(rnd() * 600));
    const noise = Array.from({ length: 60 }, () => alphabet[Math.floor(rnd() * alphabet.length)]).join("");
    for (const text of [cut, noise, cut + noise, noise + cut, `apiVersion: v1\nkind: Pod\nmetadata:\n${cut}`, manifest.slice(0, at) + noise + manifest.slice(at)]) {
      const found = manifestObjects(text);
      kubernetesKeys(found);
      kubernetesEntities(found);
      readKubernetes([["kustomization.yaml", text], [noise, text], ["Chart.yaml", noise], [`templates/${noise}`, cut]]);
    }
  }
});

// @req CODE-35
test("Helm templates are classed by file and never read for objects: any file under the templates/ folder of a chart (a folder holding Chart.yaml) at any depth, or any YAML file holding {{", () => {
  const pod = (name: string) => `apiVersion: v1\nkind: Pod\nmetadata:\n  name: ${name}\n`;
  const scan = readKubernetes(
    new Map([
      ["deploy/chart/Chart.yaml", "apiVersion: v2\nname: chart\nversion: 1.0.0\n"],
      ["deploy/chart/values.yaml", "replicas: 1\n"],
      ["deploy/chart/templates/plain.yaml", pod("plain-template")],
      ["deploy/chart/templates/deep/er/plain.yml", pod("deep-template")],
      ["deploy/chart/templates/_helpers.tpl", '{{- define "x" -}}{{- end -}}'],
      ["deploy/chart/templates/NOTES.txt", "Thanks"],
      ["deploy/chart/charts/sub/Chart.yaml", "apiVersion: v2\nname: sub\n"],
      ["deploy/chart/charts/sub/templates/svc.yaml", pod("subchart-template")],
      ["Chart.yaml", "apiVersion: v2\nname: root\n"],
      ["templates/root.yaml", pod("root-template")],
      ["ops/braces.yaml", `${pod("braced")}  labels: {app: "{{ .Values.app }}"}\n`],
      ["ops/comment-braces.yaml", `# {{ not rendered }}\n${pod("comment-braced")}`],
      ["ops/templates/not-a-chart.yaml", pod("no-chart-here")],
      ["ops/chart.yaml", pod("lower-case-chart-file")],
      ["ops/templates-like/x.yaml", pod("templates-like")],
      ["other/Chart.yaml", "apiVersion: v2\nname: other\n"],
      ["other/my-templates/x.yaml", pod("my-templates")],
      ["single-brace.yaml", `${pod("single-brace")}data: {a: "{x}"}\n`],
      // {{ classes only YAML: a document or script elsewhere that holds it is neither a template nor read.
      ["docs/README.md", "Render with {{ .Values }}"],
      ["ops/render.sh", "echo '{{ x }}'"],
    ]),
  );
  assert.deepEqual([...scan.byFile], [
    ["deploy/chart/templates/plain.yaml", "helm"],
    ["deploy/chart/templates/deep/er/plain.yml", "helm"],
    ["deploy/chart/templates/_helpers.tpl", "helm"],
    ["deploy/chart/templates/NOTES.txt", "helm"],
    ["deploy/chart/charts/sub/templates/svc.yaml", "helm"],
    ["templates/root.yaml", "helm"],
    ["ops/braces.yaml", "helm"],
    ["ops/comment-braces.yaml", "helm"],
  ]);
  assert.deepEqual(
    [...scan.objects].map(([path, objs]) => [path, kubernetesKeys(objs)]),
    [
      ["deploy/chart/Chart.yaml", []],
      ["deploy/chart/values.yaml", []],
      ["deploy/chart/charts/sub/Chart.yaml", []],
      ["Chart.yaml", []],
      ["ops/templates/not-a-chart.yaml", ["object default/Pod/no-chart-here"]],
      ["ops/chart.yaml", ["object default/Pod/lower-case-chart-file"]],
      ["ops/templates-like/x.yaml", ["object default/Pod/templates-like"]],
      ["other/Chart.yaml", []],
      ["other/my-templates/x.yaml", ["object default/Pod/my-templates"]],
      ["single-brace.yaml", ["object default/Pod/single-brace"]],
    ],
  );
});

// @req CODE-35
test("Kustomize files are classed by file and never read for objects: kustomization.yaml, .yml and Kustomization, and the patches, transformers, generators and replacements they name, by path from their folder", () => {
  const deploy = (name: string) => `apiVersion: apps/v1\nkind: Deployment\nmetadata:\n  name: ${name}\n`;
  const scan = readKubernetes([
    ["base/kustomization.yaml", "apiVersion: kustomize.config.k8s.io/v1beta1\nkind: Kustomization\nmetadata: {name: base}\nresources: [deployment.yaml, service.yaml]\n"],
    ["base/deployment.yaml", deploy("app")],
    ["base/service.yaml", "apiVersion: v1\nkind: Service\nmetadata: {name: app}\n"],
    [
      "overlays/prod/kustomization.yml",
      [
        "resources: [../../base, https://github.com/example/repo//base?ref=v1]",
        "patchesStrategicMerge:",
        "- replicas.yaml",
        "- ./limits.yaml",
        "- patches/../env.yaml",
        "- |-",
        "  apiVersion: apps/v1",
        "  kind: Deployment",
        "  metadata: {name: inline-patch}",
        "patchesJson6902:",
        "- target: {kind: Ingress, name: ing}",
        "  path: json/ingress.yaml",
        "patches:",
        "- path: ../shared/probes.yaml",
        "- patch: '[{op: replace, path: /spec/replicas, value: 2}]'",
        "  target: {kind: Deployment, name: patched-inline}",
        "- path: /abs/path.yaml",
        "- path: ../../../outside.yaml",
        "- path: [not, text]",
        "- just-text",
        "transformers: [prefix.yaml]",
        "generators: [gen.yaml]",
        "validators: [valid.yaml]",
        "replacements:",
        "- path: replace.yaml",
        "configurations: [conf.yaml]",
        "components: [../../components/tls]",
        "images: [{name: app, newTag: '2'}]",
      ].join("\n"),
    ],
    ["overlays/prod/replicas.yaml", deploy("app")],
    ["overlays/prod/limits.yaml", deploy("app")],
    ["overlays/prod/env.yaml", deploy("app")],
    ["overlays/prod/json/ingress.yaml", "- op: replace\n  path: /spec/rules/0/host\n  value: x\n"],
    ["overlays/shared/probes.yaml", deploy("app")],
    ["overlays/prod/prefix.yaml", "apiVersion: builtin\nkind: PrefixSuffixTransformer\nmetadata: {name: prefixer}\n"],
    ["overlays/prod/gen.yaml", deploy("generator-config")],
    ["overlays/prod/valid.yaml", deploy("validator-config")],
    ["overlays/prod/replace.yaml", deploy("replacement-config")],
    ["overlays/prod/conf.yaml", deploy("configuration")],
    ["overlays/prod/unnamed.yaml", deploy("not-named-by-the-kustomization")],
    ["components/tls/Kustomization", "apiVersion: kustomize.config.k8s.io/v1alpha1\nkind: Component\npatches:\n- path: sidecar.yaml\n"],
    ["components/tls/sidecar.yaml", deploy("sidecar")],
    ["kustomization.yaml", "patchesStrategicMerge: [root-patch.yaml]\n"],
    ["root-patch.yaml", deploy("root")],
    ["Kustomization.yaml", deploy("capital-yaml-is-no-kustomization")],
    ["notes/kustomization.yaml.bak", deploy("backup")],
    // What an absolute path or one climbing above the root would reach if read from the kustomization's folder.
    ["overlays/prod/abs/path.yaml", deploy("absolute-is-not-relative")],
    ["outside.yaml", deploy("above-the-root")],
    ["broken/kustomization.yaml", "- a list\n- not a kustomization\n"],
    ["empty/kustomization.yaml", ""],
  ]);
  assert.deepEqual([...scan.byFile], [
    ["base/kustomization.yaml", "kustomize"],
    ["overlays/prod/kustomization.yml", "kustomize"],
    ["overlays/prod/replicas.yaml", "kustomize"],
    ["overlays/prod/limits.yaml", "kustomize"],
    ["overlays/prod/env.yaml", "kustomize"],
    ["overlays/prod/json/ingress.yaml", "kustomize"],
    ["overlays/shared/probes.yaml", "kustomize"],
    ["overlays/prod/prefix.yaml", "kustomize"],
    ["overlays/prod/gen.yaml", "kustomize"],
    ["overlays/prod/valid.yaml", "kustomize"],
    ["overlays/prod/replace.yaml", "kustomize"],
    ["overlays/prod/conf.yaml", "kustomize"],
    ["components/tls/Kustomization", "kustomize"],
    ["components/tls/sidecar.yaml", "kustomize"],
    ["kustomization.yaml", "kustomize"],
    ["root-patch.yaml", "kustomize"],
    ["broken/kustomization.yaml", "kustomize"],
    ["empty/kustomization.yaml", "kustomize"],
  ]);
  // A kustomization's resources are plain manifests, read like any other.
  assert.deepEqual(
    [...scan.objects].map(([path, objs]) => [path, kubernetesKeys(objs)]),
    [
      ["base/deployment.yaml", ["object default/Deployment/app"]],
      ["base/service.yaml", ["object default/Service/app"]],
      ["overlays/prod/unnamed.yaml", ["object default/Deployment/not-named-by-the-kustomization"]],
      ["Kustomization.yaml", ["object default/Deployment/capital-yaml-is-no-kustomization"]],
      ["overlays/prod/abs/path.yaml", ["object default/Deployment/absolute-is-not-relative"]],
      ["outside.yaml", ["object default/Deployment/above-the-root"]],
    ],
  );
  // A Helm template wins over a patch that names it; a kustomization holding {{ is still a kustomization.
  const both = readKubernetes([
    ["c/Chart.yaml", "name: c\n"],
    ["c/templates/kustomization.yaml", "patches: [{path: p.yaml}]\n"],
    ["c/templates/p.yaml", deploy("p")],
    ["k/kustomization.yaml", "namePrefix: '{{ x }}'\npatches: [{path: braced.yaml}]\n"],
    ["k/braced.yaml", `${deploy("b")}  labels: {a: "{{ b }}"}\n`],
  ]);
  assert.deepEqual([...both.byFile], [
    ["c/templates/kustomization.yaml", "kustomize"],
    ["c/templates/p.yaml", "helm"],
    ["k/kustomization.yaml", "kustomize"],
    ["k/braced.yaml", "helm"],
  ]);
  assert.deepEqual([...both.objects], [["c/Chart.yaml", []]]);
});

// @req CODE-35
test("a planted secret is never returned: a Secret's data: (base64) and stringData:, a ConfigMap's data:, a container env[].value and an annotation holding a URL with userinfo", () => {
  const secret = "PlantedSecret0123456789abcdefABCDEF";
  const b64 = btoa(secret);
  const text = [
    "apiVersion: v1",
    "kind: Secret",
    "metadata:",
    "  name: app-credentials",
    "  namespace: shop",
    "  annotations:",
    `    example.com/source: https://deploy:${secret}@vault.example.com/v1/secret`,
    "type: Opaque",
    "data:",
    `  password: ${b64}`,
    `  ${b64}: ${b64}`,
    "stringData:",
    `  token: ${secret}`,
    "  config.yaml: |",
    `    password: ${secret}`,
    "---",
    "apiVersion: v1",
    "kind: ConfigMap",
    "metadata:",
    "  name: settings",
    "  namespace: shop",
    "  labels:",
    `    token: ${secret}`,
    "data:",
    `  DATABASE_URL: postgres://app:${secret}@db:5432/app`,
    `  API_KEY: "${secret}"`,
    "binaryData:",
    `  key.bin: ${b64}`,
    "---",
    "apiVersion: apps/v1",
    "kind: Deployment",
    "metadata:",
    "  name: api",
    "  namespace: shop",
    "  annotations:",
    `    kubectl.kubernetes.io/last-applied-configuration: '{"metadata":{"annotations":{"token":"${secret}"}}}'`,
    "spec:",
    "  template:",
    "    spec:",
    "      containers:",
    "      - name: api",
    `        image: deploy:${secret}@registry.example.com/api:1`,
    `        args: ["--token=${secret}"]`,
    "        env:",
    "        - name: API_TOKEN",
    `          value: ${secret}`,
    "        - name: DB_URL",
    `          value: "https://user:${secret}@db.example.com"`,
  ].join("\n");
  const result = manifestObjects(text);
  assert.deepEqual(kubernetesKeys(result), ["object shop/Secret/app-credentials", "object shop/ConfigMap/settings", "object shop/Deployment/api"]);
  const scan = readKubernetes([["deploy/app.yaml", text], ["deploy/kustomization.yaml", `secretGenerator:\n- name: s\n  literals: [TOKEN=${secret}]\npatches:\n- path: secret-patch.yaml\n`], ["deploy/secret-patch.yaml", text], ["chart/Chart.yaml", "name: chart\n"], ["chart/templates/s.yaml", text]]);
  const out = JSON.stringify(result) + JSON.stringify(kubernetesKeys(result)) + JSON.stringify(kubernetesEntities(result)) + JSON.stringify([...scan.objects]) + JSON.stringify([...scan.byFile]);
  for (const s of [secret, b64, "PlantedSecret", "vault.example.com", "db.example.com"]) assert.ok(!out.includes(s), s);
});

// @req CODE-35
test("each object is a k8s-object entity by its display eid k8s:<namespace or default>/<kind>/<name>, with no path and apiVersion its only attr, as the scenario DSL declares it", () => {
  assert.deepEqual(kubernetesEntities(objects("apiVersion: apps/v1", "kind: Deployment", "metadata: {name: api, namespace: shop}", "---", "apiVersion: v1", "kind: Namespace", "metadata: {name: shop}")), [
    { id: "k8s:shop/Deployment/api", kind: "k8s-object", name: "shop/Deployment/api", attrs: { apiVersion: "apps/v1" } },
    { id: "k8s:default/Namespace/shop", kind: "k8s-object", name: "default/Namespace/shop", attrs: { apiVersion: "v1" } },
  ]);
  // The reader agrees with the DSL's declared entities on the text the DSL renders, secret and all.
  const inputs: [string, InfraInput][] = [
    ["k8s/app.yaml", { kind: "kubernetes", objects: [{ apiVersion: "v1", kind: "Namespace", name: "shop" }, { apiVersion: "apps/v1", kind: "Deployment", name: "api", namespace: "shop" }, { apiVersion: "v1", kind: "Secret", name: "creds", namespace: "shop" }], secret: "planted-k8s-secret" }],
    ["deploy/cluster.yml", { kind: "kubernetes", objects: [{ apiVersion: "rbac.authorization.k8s.io/v1", kind: "ClusterRole", name: "reader" }, { apiVersion: "example.com/v1beta1", kind: "Widget", name: "w.1", namespace: "lab" }], secret: "planted-annotation" }],
    ["empty.yaml", { kind: "kubernetes", objects: [] }],
  ];
  for (const [path, input] of inputs) {
    const text = renderInfra(path, input);
    assert.deepEqual(kubernetesEntities(manifestObjects(text)), infraEntities(path, input), path);
    assert.deepEqual(kubernetesEntities(readKubernetes([[path, text]]).objects.get(path)!), infraEntities(path, input), path);
    if (input.secret) assert.ok(!JSON.stringify(manifestObjects(text)).includes(input.secret));
  }
});

// @req CODE-35
test("linear work: doubling the input at most doubles the reader's steps, pathological inputs and many files included", () => {
  const units: ((k: number) => string)[] = [
    (k) => Array.from({ length: 10 * k }, (_, i) => `apiVersion: apps/v1\nkind: Deployment\nmetadata:\n  name: d${i}\n  namespace: ns${i % 7}\nspec:\n  replicas: 1\n---\n`).join(""),
    (k) => Array.from({ length: 30 * k }, (_, i) => `{apiVersion: v1, kind: ConfigMap, metadata: {name: c${i}}}\n---\n`).join(""),
    (k) => "---\n".repeat(200 * k),
    (k) => Array.from({ length: 20 * k }, () => "apiVersion: v1\nkind: ConfigMap\nmetadata: {name: same}\n---\n").join(""),
    (k) => "apiVersion: v1\nkind: ConfigMap\nmetadata:\n  name: big\ndata:\n  blob: |\n" + "    apiVersion: v1\n    kind: Pod\n    ---\n".repeat(40 * k),
    (k) => `apiVersion: v1\nkind: ConfigMap\nmetadata:\n  name: ${"a".repeat(300 * k)}\n`,
    (k) => `apiVersion: ${"g".repeat(300 * k)}/v1\nkind: ${"K".repeat(300 * k)}\nmetadata: {name: a, namespace: ${"n".repeat(300 * k)}}\n`,
    (k) => "metadata:\n" + "  - ".repeat(200 * k) + "x\n",
    (k) => "apiVersion: v1\nkind: ConfigMap\nmetadata: " + "{[".repeat(100 * k),
  ];
  const w = (text: string) => {
    const work = { n: 0 };
    manifestObjects(text, work);
    return work.n;
  };
  for (const make of units) {
    const w1 = w(make(20));
    const w2 = w(make(40));
    assert.ok(w1 > 0, make(1).slice(0, 40));
    assert.ok(w2 <= 2.2 * w1, `${w1} -> ${w2} for ${make(1).slice(0, 40)}`);
    assert.ok(w2 <= 8 * make(40).length, `${w2} steps for ${make(40).length} characters`);
  }
  // Many files: charts, templates, kustomizations naming many patches, and plain manifests.
  const tree = (k: number): [string, string][] => [
    ...Array.from({ length: 5 * k }, (_, i): [string, string] => [`charts/c${i}/Chart.yaml`, `apiVersion: v2\nname: c${i}\n`]),
    ...Array.from({ length: 20 * k }, (_, i): [string, string] => [`charts/c${i % (5 * k)}/templates/t${i}.yaml`, `apiVersion: v1\nkind: Pod\nmetadata: {name: "{{ .Values.n${i} }}"}\n`]),
    ["k/kustomization.yaml", `patches:\n${Array.from({ length: 30 * k }, (_, i) => `- path: p${i}.yaml\n`).join("")}`],
    ...Array.from({ length: 30 * k }, (_, i): [string, string] => [`k/p${i}.yaml`, `apiVersion: v1\nkind: Pod\nmetadata: {name: p${i}}\n`]),
    ...Array.from({ length: 20 * k }, (_, i): [string, string] => [`m/m${i}.yaml`, `apiVersion: v1\nkind: Pod\nmetadata: {name: m${i}}\n---\napiVersion: v1\nkind: Service\nmetadata: {name: m${i}}\n`]),
  ];
  const size = (files: [string, string][]) => files.reduce((n, [p, t]) => n + p.length + t.length, 0);
  const wt = (files: [string, string][]) => {
    const work = { n: 0 };
    readKubernetes(files, work);
    return work.n;
  };
  const t1 = wt(tree(10));
  const t2 = wt(tree(20));
  assert.ok(t1 > 0);
  assert.ok(t2 <= 2.2 * t1, `${t1} -> ${t2} over many files`);
  assert.ok(t2 <= 8 * size(tree(20)), `${t2} steps for ${size(tree(20))} characters`);
  // Deep templates/ folders: a chart whose own folder is many templates/ deep, a template under it, and a
  // file under as many templates/ folders with no chart, so no prefix of a path is sliced or hashed twice.
  const deep = (k: number): [string, string][] => [
    [`${"templates/".repeat(100 * k)}Chart.yaml`, "apiVersion: v2\nname: deep\n"],
    [`${"templates/".repeat(200 * k)}t.yaml`, "apiVersion: v1\nkind: Pod\nmetadata: {name: t}\n"],
    [`x/${"templates/".repeat(200 * k)}m.yaml`, "apiVersion: v1\nkind: Pod\nmetadata: {name: m}\n"],
  ];
  const d1 = wt(deep(10));
  const d2 = wt(deep(20));
  assert.ok(d2 <= 2.2 * d1, `${d1} -> ${d2} over deep templates/ folders`);
  assert.ok(d2 <= 8 * size(deep(20)), `${d2} steps for ${size(deep(20))} characters`);
  const read = readKubernetes(deep(20));
  assert.equal(read.byFile.get(deep(20)[1]![0]), "helm");
  assert.deepEqual(kubernetesKeys(read.objects.get(deep(20)[2]![0])!), ["object default/Pod/m"]);
  // The detector's own steps over documents and names are counted beside the reader's.
  const text = units[0]!(20);
  const reader = { n: 0 };
  readYamlDocuments(text, reader);
  const work = { n: 0 };
  manifestObjects(text, work);
  assert.ok(work.n >= reader.n + 200 * 3, `${work.n} steps beside the reader's ${reader.n}`);
});

// ---- the held-out gate ----------------------------------------------------------------------------

// @req CODE-35
test("the sealed kubernetes corpus passes the detector gate", () => {
  const dir = join(import.meta.dirname, "corpus", "kubernetes");
  const expect = JSON.parse(readFileSync(join(dir, "expect.json"), "utf8")) as CorpusExpect;
  // Every file under fixtures/, read together as one tree, so a chart's Chart.yaml and a kustomization's
  // patches are seen; a file's objects count toward its fixture: the manifest file itself, or the Helm
  // chart or Kustomize folder (directly under fixtures/kubernetes/) that holds it.
  const files = new Map<string, string>();
  const walk = (rel: string): void => {
    for (const name of readdirSync(join(dir, rel))) {
      const path = `${rel}/${name}`;
      if (statSync(join(dir, path)).isDirectory()) walk(path);
      else files.set(path, readFileSync(join(dir, path), "utf8"));
    }
  };
  walk("fixtures");
  const fixtureOf = (path: string) => path.split("/").slice(0, 3).join("/");
  const found: Record<string, string[]> = {};
  for (const path of files.keys()) found[fixtureOf(path)] ??= [];
  for (const [path, objs] of readKubernetes(files).objects) found[fixtureOf(path)]!.push(...kubernetesKeys(objs));
  const score = scoreCorpus(expect, found);
  const gate = accuracyGate(score, expect.gate);
  const report = `TP ${score.tp} of ${score.positives}, FP ${score.fp}; recall lower ${gate.recall.lower?.toFixed(3)}, precision lower ${gate.precision.lower?.toFixed(3)}; missed ${JSON.stringify(score.missed)}; extra ${JSON.stringify(score.extra)}`;
  console.log(`kubernetes gate: ${report}`);
  assert.ok(gate.pass, `${gate.reasons.join("; ")}: ${report}`);
});
