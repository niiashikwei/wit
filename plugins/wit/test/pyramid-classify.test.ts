import assert from "node:assert/strict";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { allTests, classifyTest, discover, layerOf, latestCoverage, pyramidNode, type Test } from "../src/analyze/pyramid.ts";
import { DEFAULTS } from "../src/core/config.ts";
import { openStore } from "../src/core/store.ts";
import { tmp } from "./sdlc-helpers.ts";

type Row = [title: string, path: string, text: string | undefined, layer: string, rule: string, confidence: number];

const run = (path: string, text?: string, ctx = {}) => classifyTest({ path, text }, ctx);

const RULES: Row[] = [
  // 1. explicit markers
  ["pytest integration marker", "tests/test_a.py", "@pytest.mark.integration\ndef test_a(): pass", "integration", "marker:pytest", 0.9],
  ["pytest e2e marker", "tests/test_a.py", "@pytest.mark.e2e\ndef test_a(): pass", "e2e", "marker:pytest", 0.9],
  ["pytest unit marker", "tests/test_a.py", "@pytest.mark.unit\ndef test_a(): pass", "unit", "marker:pytest", 0.9],
  ["pytest contract marker", "tests/test_a.py", "@pytest.mark.contract\ndef test_a(): pass", "contract", "marker:pytest", 0.9],
  ["JUnit Tag", "src/AThing.java", '@Tag("integration")\n@Test void a() {}', "integration", "marker:junit", 0.9],
  ["JUnit Tag e2e", "src/AThing.java", "@Tag(\"e2e\")\n@Test void a() {}", "e2e", "marker:junit", 0.9],
  ["JUnit Category", "src/AThing.java", "@Category(IntegrationTest.class)\n@Test void a() {}", "integration", "marker:junit", 0.9],
  ["Go build tag", "pkg/a_test.go", "//go:build integration\n\npackage pkg", "integration", "marker:go-build-tag", 0.9],
  ["Go legacy build tag e2e", "pkg/a_test.go", "// +build e2e\n\npackage pkg", "e2e", "marker:go-build-tag", 0.9],
  // 2. framework imports
  ["playwright import", "src/a.test.ts", "import { test } from '@playwright/test';", "e2e", "import:playwright", 0.85],
  ["cypress reference", "src/a.test.ts", '/// <reference types="cypress" />\n', "e2e", "import:cypress", 0.85],
  ["selenium python", "tests/test_a.py", "from selenium import webdriver", "e2e", "import:selenium", 0.85],
  ["puppeteer require", "src/a.test.js", "const p = require('puppeteer');", "e2e", "import:puppeteer", 0.85],
  ["detox", "src/a.test.js", "import detox from 'detox';", "e2e", "import:detox", 0.85],
  ["testcafe", "src/a.test.js", "import { Selector } from 'testcafe';", "e2e", "import:testcafe", 0.85],
  ["webdriverio", "src/a.test.js", "import { remote } from 'webdriverio';", "e2e", "import:webdriver", 0.85],
  ["testcontainers", "src/a.test.ts", "import { GenericContainer } from 'testcontainers';", "integration", "import:testcontainers", 0.85],
  ["supertest", "src/a.test.ts", "import request from 'supertest';", "integration", "import:supertest", 0.85],
  ["httptest server", "pkg/a_test.go", 'import "net/http/httptest"\nsrv := httptest.NewServer(h)', "integration", "import:httptest-server", 0.85],
  ["db client plus test db config", "tests/test_a.py", "import psycopg2\nconn = psycopg2.connect('postgres://localhost:5432/test')", "integration", "import:db-client", 0.85],
  ["pact", "src/a.test.ts", "import { Pact } from '@pact-foundation/pact';", "contract", "import:pact", 0.85],
  // 3. path and name conventions
  ["e2e dir", "e2e/a.test.ts", undefined, "e2e", "path:e2e", 0.6],
  ["e2e file", "src/a.e2e.ts", undefined, "e2e", "path:e2e", 0.6],
  ["e2e go file", "pkg/x_e2e_test.go", undefined, "e2e", "path:e2e", 0.6],
  ["integration dir", "tests/integration/test_db.py", undefined, "integration", "path:integration", 0.6],
  ["integration file", "src/a.integration.ts", undefined, "integration", "path:integration", 0.6],
  ["IT java", "src/OrderIT.java", undefined, "integration", "path:integration", 0.6],
  ["_it file", "src/order_it.py", undefined, "integration", "path:integration", 0.6],
  ["IT cs", "src/OrderIT.cs", undefined, "integration", "path:integration", 0.6],
  ["rust tests dir", "crates/x/tests/api.rs", undefined, "integration", "path:integration", 0.6],
  ["contract dir", "tests/contract/a.test.ts", undefined, "contract", "path:contract", 0.6],
  ["unit dir", "tests/unit/a.test.ts", undefined, "unit", "path:unit", 0.6],
  // 4. I/O heuristics
  ["network and db, no mocks", "tests/test_a.py", "import requests\nr = requests.get(u)\nconn = sqlite3.connect(p)", "integration", "io:network+db", 0.4],
  ["subprocess only", "tests/test_a.py", "subprocess.run(['x'])", "integration", "io:subprocess", 0.4],
  ["fetch only", "src/a.test.ts", "await fetch(url)", "integration", "io:network", 0.4],
  // 5. duration
  ["fast run", "src/a.test.ts", "expect(1)", "unit", "duration:fast", 0.35],
  // 6. default
  ["default", "src/a.test.ts", "expect(1)", "unit", "default", 0.3],
];

for (const [title, path, text, layer, rule, confidence] of RULES) {
  // @req PYR-1
  test(`classifier rule: ${title}`, () => {
    // The fast-run row needs a duration; the default row must not have one.
    const ctx = rule === "duration:fast" ? { durationMs: 5 } : {};
    const r = run(path, text, ctx);
    assert.deepEqual([r.layer, r.rule, r.confidence], [layer, rule, confidence]);
    assert.equal(r.assumed, rule === "default");
  });
}

// @req PYR-1
test("the default is unit, assumed, at 0.3", () => {
  assert.deepEqual(run("src/a.test.ts"), { layer: "unit", rule: "default", confidence: 0.3, assumed: true });
});

// @req PYR-1
test("rule priority: config glob beats marker beats import beats path beats I/O beats duration", () => {
  const text = "@pytest.mark.integration\nfrom selenium import webdriver\nrequests.get(u)\nsqlite3.connect(p)";
  assert.equal(run("e2e/a.py", text, { layers: { unit: ["e2e/**"] }, durationMs: 9000 }).rule, "config:unit");
  assert.equal(run("e2e/a.py", text).rule, "marker:pytest");
  assert.equal(run("unit/a.py", "from selenium import webdriver\nsupertest").rule, "import:selenium");
  assert.equal(run("e2e/a.py", "requests.get(u)").rule, "path:e2e");
  assert.equal(run("src/a.py", "requests.get(u)", { durationMs: 1 }).rule, "io:network");
  assert.equal(run("src/a.py", "x", { durationMs: 1 }).rule, "duration:fast");
});

// @req PYR-1
test("e2e imports beat contract, which beats integration imports", () => {
  assert.equal(run("a.test.ts", "import 'cypress'; import 'supertest'; import 'pact'").layer, "e2e");
  assert.equal(run("a.test.ts", "import 'supertest'; import '@pact-foundation/pact'").layer, "contract");
});

// @req PYR-1
test("config globs: standard layers, contract, and custom names (which count as integration)", () => {
  const layers = { e2e: ["qa/**"], contract: ["pacts/**"], smoke: ["smoke/**"] };
  assert.deepEqual(run("qa/a.test.ts", "", { layers }), { layer: "e2e", rule: "config:e2e", confidence: 0.9, assumed: false });
  assert.equal(run("pacts/a.test.ts", "", { layers }).layer, "contract");
  assert.deepEqual(run("smoke/a.test.ts", "", { layers }), { layer: "integration", rule: "config:smoke", confidence: 0.9, assumed: false });
  assert.equal(run("other/a.test.ts", "", { layers: { unit: ["other/**"], integration: ["other/**"] } }).layer, "unit");
  assert.equal(run("other/a.test.ts", "", { layers: { integration: ["other/**"] } }).layer, "integration");
});

// @req PYR-1
test("I/O heuristics are conservative: mocks, filesystem alone and nothing at all do not classify", () => {
  assert.equal(run("a.test.ts", "jest.mock('x'); await fetch(url); sqlite3.connect(p)").rule, "default");
  assert.equal(run("a.test.ts", "fs.readFileSync(p)").rule, "default");
  assert.equal(run("a.test.ts", "const { execSync } = require('child_process')").rule, "io:subprocess");
});

// @req PYR-1
test("db client imports need a test-database setting to count", () => {
  assert.equal(run("a.test.ts", "import { Pool } from 'pg';").rule, "default");
  assert.equal(run("a.test.ts", "import { Pool } from 'pg';\nconst url = process.env.TEST_DATABASE_URL").rule, "import:db-client");
});

// @req PYR-1
test("durations are a tie-breaker: slow is not unit, in-between says nothing, thresholds are configurable", () => {
  assert.deepEqual(run("a.test.ts", "x", { durationMs: 6000 }), { layer: "integration", rule: "duration:slow", confidence: 0.35, assumed: false });
  assert.equal(run("a.test.ts", "x", { durationMs: 500 }).rule, "default");
  assert.equal(run("a.test.ts", "x", { durationMs: 500, thresholds: { fastMs: 1000 } }).rule, "duration:fast");
  assert.equal(run("a.test.ts", "x", { durationMs: 500, thresholds: { slowMs: 400 } }).rule, "duration:slow");
  assert.equal(run("a.test.ts", "x", { durationMs: Number.NaN }).rule, "default");
  assert.equal(run("a.test.ts", "x", { durationMs: -1 }).rule, "default");
});

// @req PYR-1
test("Go's external _test package is not a layer signal", () => {
  const r = run("pkg/a_test.go", "package pkg_test\n\nimport \"testing\"\nfunc TestA(t *testing.T) {}");
  assert.deepEqual([r.layer, r.rule, r.assumed], ["unit", "default", true]);
  assert.equal(run("pkg/a_test.go", 'package pkg_test\nimport "net/http/httptest"\nhttptest.NewRecorder()').rule, "default");
});

// @req PYR-1
test("never throws: empty, binary, huge, and non-string text", () => {
  assert.equal(run("a.test.ts", "").rule, "default");
  assert.equal(run("a.test.ts", "\u0000\u0001playwright\u0000").rule, "default");
  assert.equal(run("a.test.ts", 42 as unknown as string).rule, "default");
  assert.equal(run("a.test.ts", "x".repeat(500_000) + "\nimport 'cypress'").rule, "default");
  assert.equal(classifyTest(null as never, null as never).rule, "default");
  assert.equal(classifyTest({ path: 7 as never }, {}).rule, "default");
});

// @req PYR-1
test("layerOf keeps its answers through the classifier, with contract folded into integration", () => {
  assert.equal(layerOf("tests/contract/a.test.ts", { layers: {} }), "integration");
  assert.equal(layerOf("pkg/x_e2e_test.go", { layers: {} }), "e2e");
  assert.equal(layerOf("tests/test_a.py", { layers: {} }), "unit");
  assert.equal(layerOf("pacts/a.ts", { layers: { contract: ["pacts/**"] } }), "integration");
});

// ---- the pyramid payload ----

const T = Date.UTC(2026, 9, 1);
function fixture(opts: { durations: boolean; layerCov: boolean }) {
  const db = openStore(":memory:");
  const found = [
    { file: "tests/test_a.py", suite: null, name: "test_a", line: 1, tags: [] as string[] },
    { file: "tests/test_b.py", suite: null, name: "test_b", line: 1, tags: [] as string[] },
    { file: "tests/integration/test_c.py", suite: null, name: "test_c", line: 1, tags: [] as string[] },
    { file: "e2e/d.spec.ts", suite: null, name: "d runs", line: 1, tags: [] as string[] },
    { file: "tests/test_e.py", suite: null, name: "test_e", line: 1, tags: [], text: "@pytest.mark.e2e\n" } as never,
  ];
  if (opts.durations) {
    db.prepare("insert into test_reports (path, hash, at, kind, framework, layer) values ('j.xml', 'aaaaaaaaaaaaaaaa', ?, 'tests', 'x', null)").run(T);
    const tc = db.prepare("insert into test_cases (report, id, name, suite, file, duration_ms, status, at) values ('j.xml@aaaaaaaaaaaa', ?, ?, null, null, ?, 'passed', ?)");
    tc.run("1", "test_a", 10, T);
    tc.run("2", "test_b", 30, T);
    tc.run("3", "test_c", 60, T);
    tc.run("4", "d runs", 100, T);
  }
  if (opts.layerCov) {
    db.prepare("insert into test_reports (path, hash, at, kind, framework, layer) values ('u.info', 'bbbbbbbbbbbbbbbb', ?, 'coverage', 'x', 'unit')").run(T);
    db.prepare("insert into test_reports (path, hash, at, kind, framework, layer) values ('i.info', 'cccccccccccccccc', ?, 'coverage', 'x', 'integration')").run(T);
    const cf = db.prepare("insert into coverage_files (report, file, lines_total, lines_hit, branches_total, branches_hit, at, layer) values (?, ?, ?, ?, 0, 0, ?, ?)");
    cf.run("u.info@bbbbbbbbbbbb", "src/a.py", 10, 6, T, "unit");
    cf.run("i.info@cccccccccccc", "src/a.py", 10, 2, T, "integration");
  }
  const tests = allTests(db, "/nonexistent-root", DEFAULTS, found);
  return { tests, cov: latestCoverage(db) };
}

// @req PYR-2
test("pyramid payload: per layer count, share of tests, runtime share and covered-lines share", () => {
  const { tests, cov } = fixture({ durations: true, layerCov: true });
  const top = pyramidNode(tests, cov, "layer", []);
  const by = Object.fromEntries(top.node.children!.map((c) => [c.key, c]));
  assert.deepEqual([by.unit!.tests, by.integration!.tests, by.e2e!.tests], [2, 1, 2]);
  assert.deepEqual([by.unit!.share, by.integration!.share, by.e2e!.share], [0.4, 0.2, 0.4]);
  assert.deepEqual([by.unit!.runtimeShare, by.integration!.runtimeShare, by.e2e!.runtimeShare], [40 / 200, 60 / 200, 100 / 200]);
  assert.deepEqual([by.unit!.coverageShare, by.integration!.coverageShare, by.e2e!.coverageShare], [6 / 8, 2 / 8, null]);
  assert.deepEqual(top.layers.map((l) => l.layer), ["unit", "integration", "e2e"]);
  assert.deepEqual(top.layers[0], { layer: "unit", tests: 2, share: 0.4, runtimeShare: 0.2, coverageShare: 0.75 });
});

// @req PYR-2
test("runtime share and covered-lines share are null, never 0, when there is nothing to measure", () => {
  const { tests, cov } = fixture({ durations: false, layerCov: false });
  const top = pyramidNode(tests, cov, "layer", []);
  for (const l of top.layers) assert.deepEqual([l.runtimeShare, l.coverageShare], [null, null]);
  for (const c of top.node.children!) assert.deepEqual([c.runtimeShare, c.coverageShare], [null, null]);
  // A layer report with no covered lines anywhere is also null.
  const zero = { files: new Map(), byLayer: new Map([["unit", { lt: 5, lh: 0, bt: 0, bh: 0 }]]) };
  assert.equal(pyramidNode(tests, zero, "layer", []).layers[0]!.coverageShare, null);
  // No tests at all: shares are null.
  const empty = pyramidNode([], cov, "layer", []);
  assert.deepEqual(empty.layers.map((l) => l.share), [null, null, null]);
});

// @req PYR-2
test("deeper nodes carry no layer shares, and old fields are all still there", () => {
  const { tests, cov } = fixture({ durations: true, layerCov: true });
  const mod = pyramidNode(tests, cov, "layer", ["unit"]);
  assert.equal(mod.node.children![0]!.share, undefined);
  const top = pyramidNode(tests, cov, "layer", []);
  for (const k of ["grouping", "path", "levels", "node"]) assert.ok(k in top);
  for (const k of ["key", "label", "level", "tests", "passed", "failed", "skipped", "notRun", "flaky", "durationMs", "coverage", "coverageScope", "children"]) assert.ok(k in top.node, k);
});

// @req PYR-3
test("each test carries the rule that classified it, shown in the drill-down leaf", () => {
  const { tests, cov } = fixture({ durations: true, layerCov: false });
  const e = tests.find((t) => t.name === "test_e")!;
  assert.deepEqual([e.layer, e.kind, e.rule, e.confidence, e.assumed], ["e2e", "e2e", "marker:pytest", 0.9, false]);
  const a = tests.find((t) => t.name === "test_a")!;
  assert.deepEqual([a.rule, a.assumed], ["duration:fast", false]);
  const leaf = pyramidNode(tests, cov, "layer", ["e2e", "tests", "tests/test_e.py", "(no class)"]).node.children![0]!.leaf!;
  assert.deepEqual([leaf.rule, leaf.confidence, leaf.assumed], ["marker:pytest", 0.9, false]);
});

// @req PYR-3
test("a contract test sits in the integration layer and keeps its own kind", () => {
  const db = openStore(":memory:");
  const found = [{ file: "tests/contract/a.test.ts", suite: null, name: "pact", line: 1, tags: [] }];
  const [t] = allTests(db, "/nonexistent-root", DEFAULTS, found);
  assert.deepEqual([t!.layer, t!.kind, t!.rule], ["integration", "contract", "path:contract"]);
});

// @req PYR-3
test("confidence summary: share classified by markers, config and imports, and share assumed", () => {
  const { tests, cov } = fixture({ durations: false, layerCov: false });
  const c = pyramidNode(tests, cov, "layer", []).confidence;
  // test_e by marker (explicit); the integration/ and e2e/ files by path; test_a and test_b by default.
  assert.deepEqual(c, { tests: 5, explicit: 0.2, assumed: 0.4 });
  assert.deepEqual(pyramidNode([], cov, "layer", []).confidence, { tests: 0, explicit: null, assumed: null });
});

// @req PYR-3
test("inversion is descriptive: e2e share above unit share, nothing else", () => {
  const mk = (layer: Test["layer"], n: number) => Array.from({ length: n }, (_, i) => ({ layer, rule: "default", assumed: false, durationMs: null, id: `${layer}${i}` }) as unknown as Test);
  const cov = { files: new Map(), byLayer: new Map() };
  assert.equal(pyramidNode([...mk("unit", 1), ...mk("e2e", 2)], cov, "layer", []).inversion, true);
  assert.equal(pyramidNode([...mk("unit", 2), ...mk("e2e", 2)], cov, "layer", []).inversion, false);
  assert.equal(pyramidNode([], cov, "layer", []).inversion, false);
  const r = pyramidNode([...mk("unit", 1), ...mk("e2e", 2)], cov, "layer", []);
  assert.ok(!("grade" in r) && !("score" in r));
});

// @req PYR-2
test("run time that sums to zero is unmeasured, not a 0% share", () => {
  const t = (layer: Test["layer"]) => ({ layer, rule: "default", assumed: true, durationMs: 0, id: layer }) as unknown as Test;
  const top = pyramidNode([t("unit"), t("e2e")], { files: new Map(), byLayer: new Map() }, "layer", []);
  assert.ok(top.layers.every((l) => l.runtimeShare === null));
});

// @req PYR-1
test("discover hands each test its file's text, so markers and imports in the source decide the layer", () => {
  const root = tmp();
  mkdirSync(join(root, "tests"), { recursive: true });
  writeFileSync(join(root, "tests/test_m.py"), "import pytest\n@pytest.mark.e2e\ndef test_m(): pass\n");
  const db = openStore(":memory:");
  const [t] = allTests(db, root, DEFAULTS, discover(root));
  assert.deepEqual([t!.name, t!.layer, t!.rule], ["test_m", "e2e", "marker:pytest"]);
});

// @req PYR-1
test("markers that name no layer (slow, skip) are ignored, and the next marker still counts", () => {
  assert.equal(run("a.py", "@pytest.mark.slow\ndef test_a(): pass").rule, "default");
  assert.equal(run("a.py", "@pytest.mark.slow\n@pytest.mark.e2e\ndef test_a(): pass").layer, "e2e");
});
