// The compose family (CODE-33): compose files read through the YAML-subset reader into each service by
// key and its `depends_on` edges in list and map (condition) forms, pure, linear and never throwing,
// keeping only keys, edges and a declared image that is a plain image reference: never an `environment:`
// or `build.args` value, an `env_file`, a secret, a command or a URL with userinfo. The family is held
// to the detector gate on its sealed corpus (test/corpus/compose), whose match keys are `service <key>`
// and `depends <service> <service>`.
import assert from "node:assert/strict";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { accuracyGate, type CorpusExpect, scoreCorpus } from "../build/accuracy.ts";
import { composeEntities, composeKeys, composeServices, servicesOf } from "../src/analyze/detectors/compose.ts";
import { readYamlDocuments } from "../src/analyze/detectors/openapi-yaml.ts";
import { type InfraInput, infraEntities, renderInfra } from "./sim/infra.ts";

const services = (...l: string[]) => composeServices(l.join("\n") + "\n");
const keys = (...l: string[]) => composeKeys(services(...l));

// @req CODE-33
test("a compose file's services by key, their depends_on edges in list and map (condition) forms, and a declared image", () => {
  const text = [
    "name: shop",
    "services:",
    "  web:",
    "    image: nginx:1.27",
    "    depends_on:",
    "      - api",
    "      - 'cache'",
    "  api:",
    "    build: .",
    "    depends_on:",
    "      db:",
    "        condition: service_healthy",
    "        restart: true",
    "      cache:",
    "        condition: service_started",
    "        required: false",
    "  db:",
    "    image: registry.example.com:5000/team/postgres:16@sha256:" + "a".repeat(64),
    "  cache: {image: redis, depends_on: [db]}",
    "  worker:",
    "    image: example/worker",
    "    depends_on: {db: {condition: service_healthy}}",
  ];
  assert.deepEqual(services(...text), [
    { key: "web", dependsOn: ["api", "cache"], image: "nginx:1.27" },
    { key: "api", dependsOn: ["db", "cache"] },
    { key: "db", dependsOn: [], image: `registry.example.com:5000/team/postgres:16@sha256:${"a".repeat(64)}` },
    { key: "cache", dependsOn: ["db"], image: "redis" },
    { key: "worker", dependsOn: ["db"], image: "example/worker" },
  ]);
  assert.deepEqual(keys(...text), [
    "service web", "depends web api", "depends web cache",
    "service api", "depends api db", "depends api cache",
    "service db",
    "service cache", "depends cache db",
    "service worker", "depends worker db",
  ]);
  // A legacy file's version: changes nothing; quoted keys, an indentless list, a service defined after
  // the one that needs it, flow style, CRLF and a BOM.
  assert.deepEqual(keys('version: "3"', "services:", '  "a.b":', "    depends_on:", "    - c_d", "  'c_d': {}"), ["service a.b", "depends a.b c_d", "service c_d"]);
  assert.deepEqual(keys("services: {x: {}, y: {depends_on: [x]}}"), ["service x", "service y", "depends y x"]);
  assert.deepEqual(composeKeys(composeServices("\ufeffservices:\r\n  w:\r\n    depends_on: [v]\r\n  v: {}\r\n")), ["service w", "depends w v", "service v"]);
});

// @req CODE-33
test("a file's documents merge as compose merges them: a service once, at its first place, with every document's edges and the last image", () => {
  assert.deepEqual(
    services(
      "services:",
      "  web:",
      "    image: example/web:1",
      "    depends_on: [api]",
      "  api: {}",
      "---",
      "services:",
      "  db: {image: postgres}",
      "  web:",
      "    image: example/web:2",
      "    depends_on: [db, api]",
      "  api:",
      "    depends_on: [db]",
      "---",
      "services:",
      "  db:",
      "    image: ${DB_IMAGE}",
      "---",
      "- not a compose document",
    ),
    [
      { key: "web", dependsOn: ["api", "db"], image: "example/web:2" },
      { key: "api", dependsOn: ["db"] },
      // db's last image, an interpolation, is no plain reference, so it has none.
      { key: "db", dependsOn: [] },
    ],
  );
  // servicesOf reads already-parsed documents.
  assert.deepEqual(servicesOf(readYamlDocuments("services: {a: {depends_on: [b]}, b: {}}\n")), [{ key: "a", dependsOn: ["b"] }, { key: "b", dependsOn: [] }]);
  assert.deepEqual(servicesOf([]), []);
  assert.deepEqual(servicesOf([null, "text", [], new Map([["services", ["a"]]])]), []);
});

// @req CODE-33
test("depends_on keeps each edge once, in order, only to a service the file defines and never to the service itself", () => {
  assert.deepEqual(
    services(
      "services:",
      "  a: {}",
      "  b:",
      "    depends_on: [a, a, ghost, b, {a: 1}, [a], '', null, 7]",
      "  c:",
      "    depends_on: a",
      "  d:",
      "    depends_on: []",
      "  e:",
      "    depends_on: {a: {condition: service_started}, ghost: {}, e: {}}",
      "  f:",
      "    depends_on:",
    ).map((s) => [s.key, s.dependsOn]),
    [["a", []], ["b", ["a"]], ["c", []], ["d", []], ["e", ["a"]], ["f", []]],
  );
});

// @req CODE-33
test("only a top-level services: mapping's mapping values are services; nothing else in a compose file is a service or an edge", () => {
  const out = keys(
    "version: '2'",
    "x-defaults: &defaults",
    "  restart: always",
    "  depends_on: [db]",
    "x-template:",
    "  image: example/template",
    "  depends_on:",
    "    - db",
    "x-services:",
    "  ghost:",
    "    depends_on: [db]",
    "networks:",
    "  backend: {driver: bridge}",
    "  frontend:",
    "volumes:",
    "  data: {}",
    "configs:",
    "  conf: {file: ./conf}",
    "secrets:",
    "  token: {environment: TOKEN}",
    "include:",
    "  - other/compose.yaml",
    "services:",
    "  web:",
    "    <<: *defaults",
    "    x-depends_on: [cache]",
    "    links: [cache, 'db:database']",
    "    external_links: [other_redis_1]",
    "    volumes_from: [cache]",
    "    network_mode: service:cache",
    "    extends:",
    "      service: cache",
    "    labels:",
    "      depends_on: cache",
    "    environment:",
    "      DEPENDS_ON: cache",
    "    command: [\"sh\", \"-c\", \"wait-for cache; depends_on: cache\"]",
    "    healthcheck:",
    "      test: |",
    "        services:",
    "          fake:",
    "            depends_on: [cache]",
    "    # depends_on: [cache]",
    "    depends_on:",
    "      - db # depends_on: cache",
    "  db: {}",
    "  cache:",
    "    entrypoint: \"depends_on: [web]\"",
    "  text: just text",
    "  list: [a]",
    "  nothing:",
    "nested:",
    "  services:",
    "    inner: {depends_on: [web]}",
  );
  assert.deepEqual(out, ["service web", "depends web db", "service db", "service cache"]);
  const none: string[][] = [
    // services: as a list, as CI configs write it.
    ["image: node:20", "services:", "  - postgres:16", "  - name: redis", "test:", "  script: [npm test]"],
    ["services: 4"],
    ["services:"],
    ["- services: {a: {}}"],
    ["just text"],
    [""],
    ["stack:", "  services:", "    a: {}"],
  ];
  for (const l of none) assert.deepEqual(services(...l), [], l.join(" | "));
});

// @req CODE-33
test("poisoned, Unicode and over-long keys: a service key is compose's (a letter or digit, then letters, digits, '.', '_' and '-', at most 128), prototype keys are text, and nothing throws", () => {
  const long = `s${"x".repeat(127)}`;
  const out = services(
    "services:",
    "  __proto__:",
    "    depends_on: [constructor]",
    "  constructor:",
    "    depends_on: [__proto__, toString, hasOwnProperty, valueOf]",
    "  valueOf: {}",
    `  ${long}:`,
    "    depends_on: [constructor]",
    `  ${long}y:`,
    "    depends_on: [constructor]",
    "  服务: {}",
    '  "web\\u202e": {}',
    '  "nul\\0": {}',
    '  "zero\\u200bwidth": {}',
    "  'has space': {}",
    "  -dash: {}",
    "  .dot: {}",
    "  ok.v2_x-1:",
    "    image: \"bad\\u202eimage\"",
    "    depends_on: [服务, has space, -dash, valueOf]",
  );
  assert.deepEqual(out, [
    { key: "constructor", dependsOn: ["valueOf"] },
    { key: "valueOf", dependsOn: [] },
    { key: long, dependsOn: ["constructor"] },
    { key: "ok.v2_x-1", dependsOn: ["valueOf"] },
  ]);
  assert.equal(({} as Record<string, unknown>).depends_on, undefined);
  assert.equal(Object.getPrototypeOf({}), Object.prototype);

  // An image is kept only when it is a plain image reference of at most 255 characters.
  const image = (v: string) => services("services:", "  s:", `    image: ${JSON.stringify(v)}`)[0]!.image;
  for (const ok of ["busybox", "library/busybox:1.36", "localhost:5000/app", "ghcr.io/org/app:v1.2.3", "my-registry.io/a__b/c-d.e:latest", "a-b/c_d.e--f", `app@sha256:${"0".repeat(64)}`, "Registry.Example.com/app"])
    assert.equal(image(ok), ok, ok);
  for (const bad of ["", "UPPER/app", "user:pass@registry.example.com/app:1", "https://registry.example.com/app", "${IMAGE}", "app:", "app:-tag", "app@sha256:short", "a b", "app//x", `a${"b".repeat(255)}`, "-app", "app/"])
    assert.equal(image(bad), undefined, bad);
  assert.equal(services("services:", "  s:", "    image: [a]")[0]!.image, undefined);

  // Random damage to a real compose file, and random bytes: the reader always answers.
  const compose = readFileSync(join(import.meta.dirname, "corpus", "compose", "fixtures", "compose-spec", "shop", "compose.yaml"), "utf8");
  let seed = 23;
  const rnd = () => (seed = (seed * 1103515245 + 12345) % 2 ** 31) / 2 ** 31;
  const alphabet = " \n\t-:#'\"{}[],|>&*!?%\\\r\u00e9\ud83d\u202e@/";
  for (let n = 0; n < 300; n++) {
    const at = Math.floor(rnd() * compose.length);
    const cut = compose.slice(at, at + Math.floor(rnd() * 600));
    const noise = Array.from({ length: 60 }, () => alphabet[Math.floor(rnd() * alphabet.length)]).join("");
    for (const text of [cut, noise, cut + noise, noise + cut, `services:\n${cut}`, compose.slice(0, at) + noise + compose.slice(at)]) {
      const found = composeServices(text);
      composeKeys(found);
      composeEntities("compose.yaml", found);
    }
  }
});

// @req CODE-33
test("a planted secret is never returned: environment: in map and list forms, env_file entries and contents, build.args, a top-level secret's environment, and image and healthcheck URLs with userinfo", () => {
  const secret = "PlantedSecret0123456789abcdefABCDEF";
  const text = [
    'version: "3"',
    "x-env: &env",
    `  SHARED_TOKEN: ${secret}`,
    "services:",
    "  api:",
    `    image: deploy:${secret}@registry.example.com/team/api:1`,
    "    build:",
    "      context: .",
    "      args:",
    `        NPM_TOKEN: ${secret}`,
    "    environment:",
    `      API_KEY: "${secret}"`,
    `      DATABASE_URL: postgres://app:${secret}@db:5432/app`,
    "    env_file:",
    `      - ./secrets/${secret}.env`,
    `      - path: ./${secret}.env`,
    "        required: false",
    "    healthcheck:",
    `      test: ["CMD", "curl", "-f", "https://probe:${secret}@localhost/health"]`,
    "    depends_on:",
    "      - db",
    "  db:",
    "    image: postgres:16",
    "    build:",
    "      context: ./db",
    "      args:",
    `        - DB_SEED_KEY=${secret}`,
    "    environment:",
    `      - POSTGRES_PASSWORD=${secret}`,
    `      - "PGPASSWORD=${secret}"`,
    `    env_file: ${secret}.env`,
    "    secrets: [db_password]",
    "    labels:",
    `      token: ${secret}`,
    `    command: ["postgres", "-c", "password=${secret}"]`,
    "secrets:",
    "  db_password:",
    `    environment: ${secret}`,
    "  api_key:",
    `    file: ./${secret}.txt`,
  ].join("\n");
  const result = composeServices(text);
  assert.deepEqual(composeKeys(result), ["service api", "depends api db", "service db"]);
  assert.deepEqual(result.map((s) => s.image), [undefined, "postgres:16"]);
  const entities = composeEntities("deploy/compose.yaml", result);
  // An env_file's contents are no compose file.
  const envFile = composeServices(`API_KEY=${secret}\nservices=${secret}\n`);
  assert.deepEqual(envFile, []);
  const out = JSON.stringify(result) + JSON.stringify(composeKeys(result)) + JSON.stringify(entities) + JSON.stringify(envFile);
  for (const s of [secret, btoa(secret), "PlantedSecret"]) assert.ok(!out.includes(s), s);
});

// @req CODE-33
test("each service is a compose-service entity by its display eid compose:<path>#<key>, with dependsOn as eids and its image when declared, as the scenario DSL declares it", () => {
  assert.deepEqual(composeEntities("ops/compose.yaml", services("services:", "  web:", "    image: nginx", "    depends_on: [db]", "  db: {}")), [
    { id: "compose:ops/compose.yaml#web", kind: "compose-service", name: "web", attrs: { dependsOn: ["compose:ops/compose.yaml#db"], image: "nginx" } },
    { id: "compose:ops/compose.yaml#db", kind: "compose-service", name: "db", attrs: { dependsOn: [] } },
  ]);
  // The reader agrees with the DSL's declared entities on the text the DSL renders, secret and all.
  const inputs: [string, InfraInput][] = [
    ["compose.yaml", { kind: "compose", services: [{ key: "web", image: "nginx", dependsOn: ["api", "db"] }, { key: "api", image: "example/api:2", dependsOn: ["db"] }, { key: "db", image: "postgres:16" }], secret: "planted-compose-secret" }],
    ["deploy/docker-compose.prod.yml", { kind: "compose", services: [{ key: "a.b", image: "ghcr.io/org/a:1", dependsOn: ["c_d"] }, { key: "c_d", image: "busybox" }] }],
    ["compose.yml", { kind: "compose", services: [] }],
  ];
  for (const [path, input] of inputs) {
    const text = renderInfra(path, input);
    assert.deepEqual(composeEntities(path, composeServices(text)), infraEntities(path, input), path);
    if (input.secret) assert.ok(!JSON.stringify(composeServices(text)).includes(input.secret));
  }
});

// @req CODE-33
test("linear work: doubling the input at most doubles the reader's steps, pathological inputs included", () => {
  const units: ((k: number) => string)[] = [
    (k) => "services:\n" + Array.from({ length: 10 * k }, (_, i) => `  s${i}:\n    image: example/s${i}:1\n    depends_on:\n      - s${i ? i - 1 : 0}\n`).join(""),
    (k) => "services:\n  a: {}\n  b:\n    depends_on: [" + "a, ".repeat(100 * k) + "a]\n",
    (k) => "services:\n  b:\n    depends_on:\n" + "      - ghost\n".repeat(50 * k),
    (k) => "services:\n" + Array.from({ length: 20 * k }, (_, i) => `  s${i}: {depends_on: [${Array.from({ length: 5 }, (_, d) => `s${Math.max(0, i - d - 1)}`).join(", ")}]}\n`).join(""),
    (k) => "services:\n  a:\n    depends_on:\n" + Array.from({ length: 30 * k }, (_, i) => `      s${i}:\n        condition: service_started\n`).join(""),
    (k) => Array.from({ length: 10 * k }, (_, i) => `services:\n  s${i % 7}:\n    depends_on: [s${(i + 1) % 7}]\n    image: x${i}\n---\n`).join(""),
    (k) => "services:\n  a:\n    command: |\n" + "      services: {x: {depends_on: [a]}}\n".repeat(40 * k),
    (k) => "services:\n  a:\n    image: " + "a".repeat(300 * k) + "\n",
    (k) => "services:\n" + "- ".repeat(200 * k) + "x\n",
    (k) => "services: " + "{[".repeat(100 * k),
  ];
  for (const make of units) {
    const w = (text: string) => {
      const work = { n: 0 };
      composeServices(text, work);
      return work.n;
    };
    const w1 = w(make(20));
    const w2 = w(make(40));
    assert.ok(w1 > 0, make(1).slice(0, 40));
    assert.ok(w2 <= 2.2 * w1, `${w1} -> ${w2} for ${make(1).slice(0, 40)}`);
    assert.ok(w2 <= 8 * make(40).length, `${w2} steps for ${make(40).length} characters`);
  }
  // The detector's own steps over services, edges and images are counted beside the reader's.
  const text = units[0]!(20);
  const reader = { n: 0 };
  readYamlDocuments(text, reader);
  const work = { n: 0 };
  composeServices(text, work);
  assert.ok(work.n >= reader.n + 200 * 3, `${work.n} steps beside the reader's ${reader.n}`);
});

// ---- the held-out gate ----------------------------------------------------------------------------

// @req CODE-33
test("the sealed compose corpus passes the detector gate", () => {
  const dir = join(import.meta.dirname, "corpus", "compose");
  const expect = JSON.parse(readFileSync(join(dir, "expect.json"), "utf8")) as CorpusExpect;
  const found: Record<string, string[]> = {};
  const walk = (rel: string): void => {
    for (const name of readdirSync(join(dir, rel))) {
      const path = `${rel}/${name}`;
      if (statSync(join(dir, path)).isDirectory()) walk(path);
      else found[path] = composeKeys(composeServices(readFileSync(join(dir, path), "utf8")));
    }
  };
  walk("fixtures");
  const score = scoreCorpus(expect, found);
  const gate = accuracyGate(score, expect.gate);
  const report = `TP ${score.tp} of ${score.positives}, FP ${score.fp}; recall lower ${gate.recall.lower?.toFixed(3)}, precision lower ${gate.precision.lower?.toFixed(3)}; missed ${JSON.stringify(score.missed)}; extra ${JSON.stringify(score.extra)}`;
  console.log(`compose gate: ${report}`);
  assert.ok(gate.pass, `${gate.reasons.join("; ")}: ${report}`);
});
