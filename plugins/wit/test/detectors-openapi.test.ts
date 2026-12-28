// The openapi family (CODE-15): a YAML-subset reader and a JSON key reader, each pure, linear and never
// throwing, and OpenAPI operations read from either, keyed `<METHOD> <path template>` (Swagger 2's
// basePath applied). The family is held to the detector gate on its sealed corpus (test/corpus/openapi).
//
// What the readers give: a tree of `Map`s (mappings, keys as text), arrays (sequences) and text scalars,
// with null for an empty or null scalar. Numbers and booleans stay as the text written. Known limits (a
// subset by design): YAML aliases read as null and are never expanded, merge keys (`<<`) are an ordinary
// key, complex keys (`? `) are skipped, tags are dropped, and a malformed line is skipped rather than
// failing the document. Nesting deeper than 100 reads as null.
import assert from "node:assert/strict";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { accuracyGate, type CorpusExpect, scoreCorpus } from "../build/accuracy.ts";
import { openapiOperations, operationsOf } from "../src/analyze/detectors/openapi.ts";
import { readJson, type Value } from "../src/analyze/detectors/openapi-json.ts";
import { readYaml, readYamlDocuments } from "../src/analyze/detectors/openapi-yaml.ts";

/** A reader's tree as plain data: a mapping as its entries, so key order and odd keys stay visible. */
type Plain = string | null | Plain[] | { map: [string, Plain][] };
const plain = (v: Value): Plain => (v instanceof Map ? { map: [...v].map(([k, x]) => [k, plain(x)]) } : Array.isArray(v) ? v.map(plain) : v);
const map = (...entries: [string, Plain][]): Plain => ({ map: entries });
const yaml = (...l: string[]) => plain(readYaml(l.join("\n") + "\n"));
const keys = (file: string, ...l: string[]) => openapiOperations(file, l.join("\n") + "\n").map((o) => o.key);

// ---- the YAML-subset reader -----------------------------------------------------------------------

// @req CODE-15
test("YAML: block mappings, indented and indentless sequences, and plain scalars read as a tree", () => {
  assert.deepEqual(
    yaml("openapi: 3.0.0", "info:", "  title: Pets", "  version: 1", "tags:", "- a", "- b", "list:", "  - x", "  -  y", "empty:", "nul: ~", "n2: null", "after: z"),
    map(["openapi", "3.0.0"], ["info", map(["title", "Pets"], ["version", "1"])], ["tags", ["a", "b"]], ["list", ["x", "y"]], ["empty", null], ["nul", null], ["n2", null], ["after", "z"]),
  );
  // A sequence of mappings, a nested sequence and an empty item.
  assert.deepEqual(yaml("- name: id", "  in: path", "- - inner", "  - two", "-", "  late: 1", "-", "- last"), [map(["name", "id"], ["in", "path"]), ["inner", "two"], map(["late", "1"]), null, "last"]);
  // Keys with spaces, colons in values, URLs and a path template; a later duplicate key wins.
  assert.deepEqual(yaml("/pets/{id}:", "  get: x", "url: http://a.b:80/c", "a key: v: w", "dup: 1", "dup: 2"), map(["/pets/{id}", map(["get", "x"])], ["url", "http://a.b:80/c"], ["a key", "v: w"], ["dup", "2"]));
  // A root scalar, and an empty document.
  assert.equal(readYaml("just text\n"), "just text");
  assert.equal(readYaml(""), null);
  assert.equal(readYaml("# only a comment\n\n"), null);
});

// @req CODE-15
test("YAML: a multi-line plain scalar folds its more-indented lines, which never read as keys", () => {
  assert.deepEqual(yaml("description: Lists things", "  get: is text here", "", "  and more", "next: 1"), map(["description", "Lists things get: is text here and more"], ["next", "1"]));
  // A line more indented than the mapping, after a nested value, is skipped; a line at the mapping's indent that isn't a key is skipped too.
  assert.deepEqual(yaml("a:", "  b: 1", "     stray: x", "  not a key", "  c: 2", "d: 3"), map(["a", map(["b", "1 stray: x"], ["c", "2"])], ["d", "3"]));
  assert.deepEqual(yaml("a:", "  b:", "    c: 1", "      deeper: 2", "  e: 3"), map(["a", map(["b", map(["c", "1 deeper: 2"])], ["e", "3"])]));
  assert.deepEqual(yaml("a:", "  - 1", "    - 2", "  - 3"), map(["a", ["1 - 2", "3"]]));
  assert.deepEqual(yaml("a:", "  b: 1", "    ", "      ", "  c: 2"), map(["a", map(["b", "1"], ["c", "2"])]));
  assert.deepEqual(yaml("s:", "  - a", "    : odd", "  - b"), map(["s", ["a : odd", "b"]]));
  assert.deepEqual(yaml("m:", "  k: v", "  - stray dash", "  j: w"), map(["m", map(["k", "v"], ["j", "w"])]));
  assert.deepEqual(yaml("- a", "  - b", "- c"), ["a - b", "c"]);
  assert.deepEqual(yaml("- a", "      - b", "  - c"), ["a - b - c"]);
  assert.deepEqual(yaml("- k: v", "    x", "- j"), [map(["k", "v x"]), "j"]);
  assert.deepEqual(yaml("- k: v", " x: 1", "- j"), [map(["k", "v"]), "j"]);
  assert.deepEqual(yaml("- k: 1", "      : z", "  - c"), [map(["k", "1 : z"])]);
});

// @req CODE-15
test("YAML: comments are dropped, but never a # inside a word, a quoted scalar or a block scalar", () => {
  assert.deepEqual(
    yaml("# head", "a: 1 # trailing", "b: x#y", "c: 'q # not' # yes", 'd: "#x"', "#e: 9", "  # indented comment", "f: # only a comment", "  g: 2", "h:\t#tab"),
    map(["a", "1"], ["b", "x#y"], ["c", "q # not"], ["d", "#x"], ["f", map(["g", "2"])], ["h", null]),
  );
  assert.deepEqual(yaml("- # empty item", "- x"), [null, "x"]);
  assert.deepEqual(yaml("k: v", "x #y: 1", "z: 2"), map(["k", "v"], ["z", "2"]));
});

// @req CODE-15
test("YAML: quoted scalars, their escapes, folded line breaks and quoted keys", () => {
  assert.deepEqual(
    yaml(String.raw`a: "tab\there \"q\" back\\ slash\/ \x41\u00e9\U0001F680 \0\a\b\e\f\v\r\n\N\_\L\P\  end"`, "b: 'it''s'", `"c d": 1`, `'e: f': 2`, `"g":3`, `"/x/{id}" : 4`),
    map(["a", 'tab\there "q" back\\ slash/ Aé🚀 \0\x07\b\x1b\f\v\r\n\u0085\u00a0\u2028\u2029  end'], ["b", "it's"], ["c d", "1"], ["e: f", "2"], ["g", "3"], ["/x/{id}", "4"]),
  );
  // Bad escapes keep their text; a quoted key not followed by a colon is no key.
  assert.deepEqual(yaml(String.raw`a: "\q\xZZ\u12\U110000"`, `"k" v`, "b: 1"), map(["a", "q\\xZZ\\u12\\U110000"], ["b", "1"]));
  // Multi-line quoted scalars fold their breaks; an escaped break joins without a space; blank lines are kept as breaks.
  assert.deepEqual(yaml('a: "one', "   two  ", "", "   three\\", '   four"', "b: 'x", "  y'", "c: 1"), map(["a", "one two\nthreefour"], ["b", "x y"], ["c", "1"]));
  // An unclosed quote stops at the next line no deeper than its key.
  assert.deepEqual(yaml('a: "never closed', "  get: still text", "b: 2"), map(["a", "never closed get: still text"], ["b", "2"]));
  assert.deepEqual(yaml("a: 'open"), map(["a", "open"]));
  assert.deepEqual(yaml("- 'x' trailing", '- "y" # c'), ["x", "y"]);
  assert.equal(readYaml(`"unclosed key: 1\nb: 2\n`), "unclosed key: 1 b: 2");
  assert.equal(readYaml(`"root`), "root");
  assert.equal(readYaml(`"a\\`), "a");
});

// @req CODE-15
test("YAML: literal and folded block scalars, with chomping and indentation indicators", () => {
  assert.deepEqual(
    yaml("lit: |", "  get:", "    # not a comment", "", "  last", "", "fold: >", "  one", "  two", "", "  three", "    deeper", "  four", "strip: |-", "  s", "", "keep: |+", "  k", "", "", "ind: |2", "    four spaces", "end: x"),
    map(["lit", "get:\n  # not a comment\n\nlast\n"], ["fold", "one two\nthree\n  deeper\nfour\n"], ["strip", "s"], ["keep", "k\n\n\n"], ["ind", "  four spaces\n"], ["end", "x"]),
  );
  // An empty block scalar, one with a comment on its header, and one at the end of the text.
  assert.deepEqual(yaml("a: |", "b: > # folded", "  text", "c: |-"), map(["a", ""], ["b", "text\n"], ["c", ""]));
  assert.deepEqual(yaml("a: >-", "  x", "", "  y"), map(["a", "x\ny"]));
  assert.deepEqual(yaml("a: |+", "", ""), map(["a", "\n\n"]));
  assert.equal(readYaml("|\n text\n"), "text\n");
  assert.deepEqual(yaml("- |", "  item", "- >", "    more", "x: 1"), ["item\n", "more\n"]);
});

// @req CODE-15
test("YAML: flow mappings and sequences, on one line or many, with quoted keys, comments and JSON", () => {
  assert.deepEqual(
    yaml("a: {b: 1, 'c': [x, \"y\", {d: e}], f: http://h:1/p, g: , h}", "i: [ ]", "j: {}", "k: [a, [b, [c]], ]"),
    map(["a", map(["b", "1"], ["c", ["x", "y", map(["d", "e"])]], ["f", "http://h:1/p"], ["g", null], ["h", null])], ["i", []], ["j", map()], ["k", ["a", ["b", ["c"]]]]),
  );
  assert.deepEqual(
    yaml("paths: {", '  "/a": {get: {x: 1}}, # a comment', "  /b: {post: {}},", "  '/c': {'it''s': \"q\\\"\"}", "}", "next: 1"),
    map(["paths", map(["/a", map(["get", map(["x", "1"])])], ["/b", map(["post", map()])], ["/c", map(["it's", 'q"'])])], ["next", "1"]),
  );
  assert.deepEqual(yaml('{"openapi": "3.0.0",', ' "paths": {"/x": {"get": {}}}}'), map(["openapi", "3.0.0"], ["paths", map(["/x", map(["get", map()])])]));
  // Unclosed flow stops at the next line no deeper than its key, unless that line closes it; stray closers are skipped.
  assert.deepEqual(yaml("a: {b: [1, 2", "c: 3"), map(["a", map(["b", ["1", "2"]])], ["c", "3"]));
  assert.deepEqual(yaml("a: [1,", "", "]", "c: 3"), map(["a", ["1"]], ["c", "3"]));
  // A closer that doesn't match ends the collection; what can't be read is skipped.
  assert.deepEqual(yaml("a: [}, x]", "b: {], k: v}", "c: [:, x, [y: z]]", "d: {*al: *x, : v}"), map(["a", []], ["b", map()], ["c", ["x", ["y", "z"]]], ["d", map(["*al", null], ["", "v"])]));
  assert.deepEqual(yaml("a: {k: 'open", "  still}: x}", "b: 1"), map(["a", map(["k", "open still}: x}"])], ["b", "1"]));
  assert.deepEqual(yaml('- {a: "x\\"y\\\\", b: [1]}', "- [p, q]"), [map(["a", 'x"y\\'], ["b", ["1"]]), ["p", "q"]]);
});

// @req CODE-15
test("YAML: anchors, tags and aliases; documents, directives, a BOM and CRLF line ends", () => {
  assert.deepEqual(yaml("a: &std", "  b: 1", "c: *std", "d: !!str 5", "e: &x !t", "  - 1", "f: ! &y z", "- not: here"), map(["a", map(["b", "1"])], ["c", null], ["d", "5"], ["e", ["1"]], ["f", "z"]));
  assert.deepEqual(plain(readYaml("\ufeffa: 1\r\nb:\r\n  - 2\r\n")), map(["a", "1"], ["b", ["2"]]));
  const docs = readYamlDocuments("%YAML 1.2\n---\na: 1\n...\n--- # second\nb: 2\n---\n\n--- {c: 3}\n---  |\n  lit\n---\n---x: 4\n");
  assert.deepEqual(docs.map(plain), [map(["a", "1"]), map(["b", "2"]), map(["c", "3"]), "lit\n", map(["---x", "4"])]);
  assert.deepEqual(plain(readYaml("a: 1\n---\nb: 2\n")), map(["a", "1"]));
  assert.deepEqual(readYamlDocuments(""), []);
});

// ---- the JSON key reader --------------------------------------------------------------------------

// @req CODE-15
test("JSON: objects, arrays, strings with every escape, and literals as their text", () => {
  assert.deepEqual(
    plain(readJson(String.raw` { "a" : [1, -2.5e3, true, false, null, "s"], "b": {"\/x\u00e9\uD83D\uDE80": "\"\\\b\f\n\r\t"}, "c": {} , "d": [] } `)),
    map(["a", ["1", "-2.5e3", "true", "false", null, "s"]], ["b", map(["/xé🚀", '"\\\b\f\n\r\t'])], ["c", map()], ["d", []]),
  );
  assert.deepEqual(plain(readJson('{"k": 1, "k": 2, "__proto__": {"x": 1}, "constructor": "c"}')), map(["k", "2"], ["__proto__", map(["x", "1"])], ["constructor", "c"]));
  assert.equal(readJson('"top"'), "top");
  assert.equal(readJson("\ufeff 7 "), "7");
  assert.equal(readJson(""), null);
});

// @req CODE-15
test("JSON: malformed text gives what was read before the fault, and never throws", () => {
  assert.deepEqual(plain(readJson('{"a": 1, "b": [1, 2')), map(["a", "1"], ["b", ["1", "2"]]));
  assert.deepEqual(plain(readJson('{"a": "unterminated')), map(["a", "unterminated"]));
  assert.deepEqual(plain(readJson('{"a" 1, "b": 2}')), map(["a", null]));
  assert.deepEqual(plain(readJson('{"a": 1 "b": 2}')), map(["a", "1"]));
  assert.deepEqual(plain(readJson("{a: 1}")), map());
  assert.deepEqual(plain(readJson('{"a": }')), map(["a", null]));
  assert.deepEqual(plain(readJson("[1 2]")), ["1"]);
  assert.deepEqual(plain(readJson("[1,,2]")), ["1"]);
  assert.deepEqual(plain(readJson('["\\q\\u12G4\\uD800", "\\')), ["q\\u12G4\ud800", ""]);
  assert.deepEqual(plain(readJson('{"a": [1], } trailing')), map(["a", ["1"]]));
  assert.equal(readJson("}"), null);
  assert.equal(readJson("@"), null);
});

// @req CODE-15
test("both readers read nesting past 100 levels as null, without recursion trouble", () => {
  const deepJson = "[".repeat(100_000) + "]".repeat(100_000);
  let v: Value = readJson(`{"a": ${deepJson}, "b": 1}`);
  assert.equal((v as Map<string, Value>).get("b"), "1");
  for (let d = 0; Array.isArray(v) || v instanceof Map; d++) v = v instanceof Map ? v.get("a")! : (v as Value[])[0]!;
  assert.equal(v, null);
  assert.equal(readJson('{"a":'.repeat(50_000)) instanceof Map, true);
  assert.equal(readJson('["\\"]",' + "[".repeat(200) + '"]]"' + "]".repeat(200) + ', "x"]') !== null, true);
  const skipped = plain(readJson('{"a": ' + "[".repeat(150) + '"x", {"k": "}"}' + "]".repeat(150) + ', "b": 2}'));
  assert.deepEqual((skipped as { map: [string, Plain][] }).map[1], ["b", "2"]);

  const deepYaml = Array.from({ length: 5_000 }, (_, i) => `${" ".repeat(i)}k${i}:`).join("\n") + "\nafter: 1\n";
  assert.deepEqual((plain(readYaml(deepYaml)) as { map: [string, Plain][] }).map.map(([k]) => k), ["k0", "after"]);
  assert.equal(Array.isArray(readYaml("- ".repeat(50_000) + "x\n")), true);
  const flowDeep = plain(readYaml("a: " + "[".repeat(50_000) + "]".repeat(50_000) + "\nb: 1\n"));
  assert.deepEqual((flowDeep as { map: [string, Plain][] }).map[1], ["b", "1"]);
  const flowSkip = plain(readYaml("a: " + "{k: ".repeat(150) + "'}', \"]\\\"\", x" + "}".repeat(150) + "\nb: 1\n"));
  assert.deepEqual((flowSkip as { map: [string, Plain][] }).map[1], ["b", "1"]);
});

// ---- OpenAPI operations ---------------------------------------------------------------------------

// @req CODE-15
test("OpenAPI 3 operations from YAML: every method of each path item, keyed by method and path template", () => {
  assert.deepEqual(
    openapiOperations(
      "api/openapi.yaml",
      ["openapi: 3.1.0", "servers:", "  - url: https://h/v1", "paths:", "  /pets:", "    get: {}", "    post:", "      responses: {}", "  '/pets/{id}':", "    put: {}", "    delete: {}", "    patch: {}", "    head: {}", "    options: {}", "    trace: {}", ""].join("\n"),
    ),
    [
      { method: "GET", path: "/pets", key: "GET /pets" },
      { method: "POST", path: "/pets", key: "POST /pets" },
      { method: "PUT", path: "/pets/{id}", key: "PUT /pets/{id}" },
      { method: "DELETE", path: "/pets/{id}", key: "DELETE /pets/{id}" },
      { method: "PATCH", path: "/pets/{id}", key: "PATCH /pets/{id}" },
      { method: "HEAD", path: "/pets/{id}", key: "HEAD /pets/{id}" },
      { method: "OPTIONS", path: "/pets/{id}", key: "OPTIONS /pets/{id}" },
      { method: "TRACE", path: "/pets/{id}", key: "TRACE /pets/{id}" },
    ],
  );
});

// @req CODE-15
test("Swagger 2 operations apply basePath, and trace is not a Swagger 2 method", () => {
  const spec = (base: string) => ["swagger: '2.0'", base, "paths:", "  /a:", "    get: {}", "    trace: {}", "  /a/{id}/:", "    delete: {}"];
  assert.deepEqual(keys("s.yaml", ...spec("basePath: /v1")), ["GET /v1/a", "DELETE /v1/a/{id}/"]);
  assert.deepEqual(keys("s.yaml", ...spec("basePath: /api/v2//")), ["GET /api/v2/a", "DELETE /api/v2/a/{id}/"]);
  assert.deepEqual(keys("s.yaml", ...spec("basePath: /")), ["GET /a", "DELETE /a/{id}/"]);
  assert.deepEqual(keys("s.yaml", ...spec("basePath: v3")), ["GET /v3/a", "DELETE /v3/a/{id}/"]);
  assert.deepEqual(keys("s.yaml", ...spec("basePath: [x]")), ["GET /a", "DELETE /a/{id}/"]);
  assert.deepEqual(keys("s.yaml", ...spec("host: h")), ["GET /a", "DELETE /a/{id}/"]);
  assert.deepEqual(keys("s.yaml", "swagger: 2.0", "openapi: 3.0.0", "basePath: /x", "paths: {/b: {get: {}}}"), ["GET /b"]);
});

// @req CODE-15
test("OpenAPI from JSON, by its extension, with escaped and Unicode path keys", () => {
  assert.deepEqual(keys("spec.JSON", '{"openapi":"3.0.3","paths":{"\\/caf\\u00e9\\/{id}":{"get":{}},"/x":{"post":{"responses":{}}}}}'), ["GET /café/{id}", "POST /x"]);
  assert.deepEqual(keys("swagger.json", '{"swagger":"2.0","basePath":"/b","paths":{"/y":{"put":{}}}}'), ["PUT /b/y"]);
});

// @req CODE-15
test("lookalikes are not operations: path-level fields, x- extensions, webhooks, components, examples, descriptions, callbacks and $ref items", () => {
  const doc = [
    "openapi: 3.1.0",
    "info:",
    "  description: |",
    "    paths:",
    "      /in-text:",
    "        get: {}",
    "paths:",
    "  /real:",
    "    summary: get: no",
    "    description: post",
    "    parameters: [{name: id, in: path}]",
    "    servers: [{url: 'https://h'}]",
    "    x-get: {responses: {}}",
    "    GET: {}",
    "    get: not-a-map",
    "    put:",
    "      requestBody: {content: {a/b: {examples: {e: {value: {get: {}}}}, schema: {properties: {post: {}}}}}}",
    "      callbacks: {cb: {'{$url}': {post: {}}}}",
    "      description: |",
    "        delete:",
    "  x-routes: {get: {}}",
    "  no-slash: {get: {}}",
    "  /ref: {$ref: '#/components/pathItems/R'}",
    "  /seq: [get]",
    "webhooks: {hook: {post: {}}}",
    "components:",
    "  pathItems: {/c: {get: {}}}",
    "  schemas: {S: {properties: {paths: {properties: {/p: {get: {}}}}}}}",
  ];
  assert.deepEqual(keys("o.yaml", ...doc), ["PUT /real"]);
});

// @req CODE-15
test("documents that aren't OpenAPI give no operations", () => {
  assert.deepEqual(keys("w.yml", "on:", "  push:", "    paths: ['src/**']"), []);
  assert.deepEqual(keys("f.yaml", "/accounts:", "  get: {}"), []);
  assert.deepEqual(keys("a.yaml", "asyncapi: 2.6.0", "paths: {/x: {get: {}}}"), []);
  assert.deepEqual(keys("v.yaml", "openapi: 2.0", "paths: {/x: {get: {}}}"), []);
  assert.deepEqual(keys("v.yaml", "swagger: '1.2'", "paths: {/x: {get: {}}}"), []);
  assert.deepEqual(keys("n.yaml", "openapi: 3.0.0", "paths: [a]"), []);
  assert.deepEqual(keys("n.yaml", "spec:", "  openapi: 3.0.0", "  paths: {/x: {get: {}}}"), []);
  assert.deepEqual(keys("t.json", '{"compilerOptions": {"paths": {"/api/*": ["x"]}}}'), []);
  assert.deepEqual(keys("l.yaml", "- openapi: 3.0.0"), []);
  assert.deepEqual(operationsOf(null), []);
  assert.deepEqual(keys("x.yaml", "openapi: [3]", "paths: {/x: {get: {}}}"), []);
});

// @req CODE-15
test("poisoned and Unicode inputs: prototype keys, control and bidi characters are text, and nothing throws", () => {
  const ops = openapiOperations("p.yaml", "openapi: 3.0.0\npaths:\n  /__proto__:\n    get: {}\n  /constructor/{\u202eid}:\n    post: {}\n  \"/nul\\0/\\u0007\":\n    get: {}\n  /用户/🚀:\n    delete: {}\n");
  assert.deepEqual(ops.map((o) => o.key), ["GET /__proto__", "POST /constructor/{\u202eid}", "GET /nul\0/\u0007", "DELETE /用户/🚀"]);
  assert.equal(({} as Record<string, unknown>).get, undefined);
  const json = openapiOperations("p.json", '{"openapi":"3.0.0","paths":{"__proto__":{"get":{}},"/constructor":{"__proto__":{},"get":{}}}}');
  assert.deepEqual(json.map((o) => o.key), ["GET /constructor"]);

  // Random damage to a real spec, and random bytes: every reader answers.
  const spec = readFileSync(join(import.meta.dirname, "detectors-openapi.test.ts"), "utf8");
  let seed = 7;
  const rnd = () => ((seed = (seed * 1103515245 + 12345) % 2 ** 31) / 2 ** 31);
  const alphabet = " \n\t-:#'\"{}[],|>&*!?%\\\r\u00e9\ud83d";
  for (let n = 0; n < 300; n++) {
    const at = Math.floor(rnd() * spec.length);
    const cut = spec.slice(at, at + Math.floor(rnd() * 400));
    const noise = Array.from({ length: 60 }, () => alphabet[Math.floor(rnd() * alphabet.length)]).join("");
    for (const text of [cut, noise, cut + noise, noise + cut]) {
      readYamlDocuments(text);
      readJson(text);
      openapiOperations("x.yaml", text);
      openapiOperations("x.json", text);
    }
  }
});

// @req CODE-15
test("only route templates and methods are kept: a planted secret anywhere in the spec is never returned", () => {
  const secrets = ["hunter2", "sk_live_51Hx", "AKIAIOSFODNN7EXAMPLE", "ghp_planted", "eyJhbGciOi"];
  const spec = [
    "openapi: 3.0.0",
    "servers: [{url: 'https://admin:hunter2@api.example.com/v1'}]",
    "components:",
    "  securitySchemes: {key: {type: apiKey, name: X-Key, in: header, x-default: sk_live_51Hx}}",
    "paths:",
    "  /keys:",
    "    get:",
    "      parameters: [{name: token, in: query, schema: {default: AKIAIOSFODNN7EXAMPLE}}]",
    "      responses: {'200': {description: ok, content: {a/b: {example: {token: ghp_planted}}}}}",
    "      x-auth: eyJhbGciOi",
  ];
  const yamlOut = JSON.stringify(openapiOperations("s.yaml", spec.join("\n")));
  const jsonOut = JSON.stringify(openapiOperations("s.json", JSON.stringify({ openapi: "3.0.0", servers: [{ url: "https://u:hunter2@h" }], paths: { "/keys": { get: { parameters: [{ schema: { default: "sk_live_51Hx" } }], "x-k": "AKIAIOSFODNN7EXAMPLE" } } } })));
  assert.equal(yamlOut, '[{"method":"GET","path":"/keys","key":"GET /keys"}]');
  assert.equal(jsonOut, yamlOut);
  for (const s of secrets) assert.ok(!yamlOut.includes(s) && !jsonOut.includes(s), s);

  // A malformed Swagger 2 basePath that is a URL, or carries a query or fragment, is no prefix at all.
  for (const base of ["https://admin:hunter2@api.example.com/v1", "admin:hunter2@host", "/v1?key=hunter2", "/v1#hunter2"]) {
    const out = openapiOperations("b.json", JSON.stringify({ swagger: "2.0", basePath: base, paths: { "/keys": { get: {} } } }));
    assert.deepEqual(out, [{ method: "GET", path: "/keys", key: "GET /keys" }], base);
  }
});

// @req CODE-15
test("linear work: doubling the input at most doubles the readers' steps, pathological inputs included", () => {
  const units: [string, (k: number) => string][] = [
    ["a.yaml", (k) => "paths:\n" + "  /p{i}:\n    get: {responses: {'200': {description: ok}}}\n".repeat(20 * k)],
    ["a.yaml", (k) => "- ".repeat(200 * k) + "x\n"],
    ["a.yaml", (k) => Array.from({ length: 40 * k }, (_, i) => `${" ".repeat(i % 150)}k:`).join("\n")],
    ["a.yaml", (k) => "a: " + "{[".repeat(100 * k)],
    ["a.yaml", (k) => "a: " + "{k: ".repeat(100 * k) + "}".repeat(100 * k)],
    ["a.yaml", (k) => 'a: "' + "x\\".repeat(100 * k) + "\n  y\n".repeat(20 * k)],
    ["a.yaml", (k) => "a: |\n" + "  get:\n".repeat(50 * k)],
    ["a.yaml", (k) => "a b c d ".repeat(100 * k) + "\n"],
    ["a.yaml", (k) => "a: x\n  y\n".repeat(50 * k)],
    ["a.yaml", (k) => "#: ".repeat(100 * k) + "\n- " + "' '' ".repeat(50 * k)],
    ["a.json", (k) => '{"paths": {' + '"/p": {"get": {}}, '.repeat(30 * k) + '"z": 1}}'],
    ["a.json", (k) => "[".repeat(200 * k)],
    ["a.json", (k) => '"' + "\\u00e9\\n".repeat(100 * k)],
    ["a.json", (k) => '{"a":'.repeat(100 * k)],
  ];
  for (const [file, make] of units) {
    const w = (text: string) => {
      const work = { n: 0 };
      openapiOperations(file, text, work);
      return work.n;
    };
    const w1 = w(make(20));
    const w2 = w(make(40));
    assert.ok(w2 <= 2.2 * w1, `${file}: ${w1} -> ${w2} for ${make(1).slice(0, 30)}`);
    assert.ok(w2 <= 8 * make(40).length, `${file}: ${w2} steps for ${make(40).length} characters`);
  }
});

// @req CODE-15
test("linear time: a quoted scalar folded over many lines reads in time linear in its length", () => {
  // Step counts can't see string copying, so this one is timed: 80,000 folded lines (1.8 MB) take a
  // few tens of milliseconds when linear and several seconds when each fold copies what came before.
  for (const q of ['"', "'"]) {
    const text = `a: ${q}` + "folded words here  \n  ".repeat(80_000) + `end${q}\n`;
    const t0 = performance.now();
    const doc = readYaml(text) as Map<string, Value>;
    const ms = performance.now() - t0;
    assert.equal(doc.get("a"), "folded words here ".repeat(80_000) + "end");
    assert.ok(ms < 1500, `${q}: ${Math.round(ms)} ms for ${text.length} characters`);
  }
});

// ---- the held-out gate ----------------------------------------------------------------------------

// @req CODE-15
test("the sealed openapi corpus passes the detector gate", () => {
  const dir = join(import.meta.dirname, "corpus", "openapi");
  const expect = JSON.parse(readFileSync(join(dir, "expect.json"), "utf8")) as CorpusExpect;
  const found: Record<string, string[]> = {};
  const walk = (rel: string): void => {
    for (const name of readdirSync(join(dir, rel))) {
      const path = `${rel}/${name}`;
      if (statSync(join(dir, path)).isDirectory()) walk(path);
      else found[path] = openapiOperations(name, readFileSync(join(dir, path), "utf8")).map((o) => o.key);
    }
  };
  walk("fixtures");
  const score = scoreCorpus(expect, found);
  const gate = accuracyGate(score, expect.gate);
  const report = `TP ${score.tp} of ${score.positives}, FP ${score.fp}; recall lower ${gate.recall.lower?.toFixed(3)}, precision lower ${gate.precision.lower?.toFixed(3)}; missed ${JSON.stringify(score.missed)}; extra ${JSON.stringify(score.extra)}`;
  console.log(`openapi gate: ${report}`);
  assert.ok(gate.pass, `${gate.reasons.join("; ")}: ${report}`);
});
