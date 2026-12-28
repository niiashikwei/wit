import assert from "node:assert/strict";
import fs, { chmodSync, mkdirSync, symlinkSync, utimesSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { syncBuiltinESMExports } from "node:module";
import { mock, test } from "node:test";
import { isTestFile } from "../src/core/code.ts";
import { DEFAULTS } from "../src/core/config.ts";
import {
  allTests, discover, flakyTests, findTests, latestCoverage, layerOf, moduleOf, pyramidNode, requirementSections, subjectOf, testFiles, testHistory,
} from "../src/analyze/pyramid.ts";
import {
  attrs, findFiles, findReports, ingestReports, parseCobertura, parseCoverageJson, parseGoCover, parseJaCoCo, parseJestJson, parseJUnit, parseLcov, projectPath, rel, sniff, unxml, workspaceGlobs,
} from "../src/collect/testreports.ts";
import { openStore } from "../src/core/store.ts";
import { Repo, tmp } from "./sdlc-helpers.ts";

const cfg = (over = {}) => ({ ...DEFAULTS, ...over });
function write(root: string, path: string, text: string, mtime?: number) {
  const full = join(root, path);
  mkdirSync(join(full, ".."), { recursive: true });
  writeFileSync(full, text);
  if (mtime) utimesSync(full, mtime / 1000, mtime / 1000);
}

const JUNIT = `<?xml version="1.0"?>
<testsuites>
  <testsuite name="api" file="tests/test_api.py">
    <testcase classname="tests.test_api.TestApi" name="test_get" time="0.012"/>
    <testcase classname="tests.test_api.TestApi" name="test_post" time="1.5"><failure message="boom">trace</failure></testcase>
    <testcase name="test_skip" time="x"><skipped/></testcase>
    <testcase classname="dup" name="same" file="a.ts"/>
    <testcase classname="dup" name="same" file="a.ts"/>
    <testcase classname="err" name="errs &amp; &lt;more&gt; &#65;&#x42;"><error/></testcase>
  </testsuite>
  <testcase name="orphan"/>
</testsuites>`;

// @req DATA-5
test("JUnit XML becomes test cases with results, times, classes, files and unique ids", () => {
  const t = parseJUnit(JUNIT);
  assert.equal(t.length, 7);
  assert.deepEqual(t[0], { id: "tests/test_api.py::test_get", name: "test_get", suite: "tests.test_api.TestApi", file: "tests/test_api.py", durationMs: 12, status: "passed" });
  assert.equal(t[1]!.status, "failed");
  assert.equal(t[1]!.durationMs, 1500);
  assert.equal(t[2]!.status, "skipped");
  assert.equal(t[2]!.durationMs, null);
  assert.equal(t[2]!.suite, "api");
  assert.equal(t[4]!.id, "a.ts::same#2");
  assert.equal(t[5]!.status, "failed");
  assert.equal(t[5]!.name, "errs & <more> AB");
  assert.deepEqual([t[6]!.suite, t[6]!.file, t[6]!.id], ["api", "tests/test_api.py", "tests/test_api.py::orphan"]);
  assert.equal(parseJUnit('<testcase/>')[0]!.name, "(unnamed)");
  assert.equal(parseJUnit('<testcase name="x"/>')[0]!.id, "::x");
  assert.deepEqual(attrs(`<a b='1' c="2" d = "x&quot;">`), { b: "1", c: "2", d: 'x"' });
  assert.equal(unxml("&bogus; &apos;"), "&bogus; '");
});

// @req DATA-5
test("lcov gives lines and branches per file, from totals or counted from DA and BRDA lines", () => {
  const f = parseLcov(["TN:", "DA:1,1", "SF:src/a.ts", "LF:10", "LH:7", "BRF:4", "BRH:3", "end_of_record", "SF:src/b.ts", "DA:1,2", "DA:2,0", "DA:3", "BRDA:1,0,0,1", "BRDA:1,0,1,-", "BRDA:1,0,2,0", "BRDA:1,0,3", "end_of_record"].join("\n"));
  assert.deepEqual(f, [
    { file: "src/a.ts", linesTotal: 10, linesHit: 7, branchesTotal: 4, branchesHit: 3 },
    { file: "src/b.ts", linesTotal: 3, linesHit: 1, branchesTotal: 4, branchesHit: 1 },
  ]);
});

// @req DATA-5
test("Cobertura merges a file's classes; JaCoCo reads LINE and BRANCH counters per source file", () => {
  const cob = parseCobertura(`<coverage><packages><package><classes>
    <class filename="src/a.py"><lines><line number="1" hits="1"/><line number="2" hits="0" branch="true" condition-coverage="50% (1/2)"/></lines></class>
    <class filename="src/a.py"><lines><line number="2" hits="3"/><line number="3" hits="0"></line></lines></class>
    <class name="nofile"><lines><line number="1" hits="1"/></lines></class>
    <class filename="src/b.py"><lines><line hits="2"/><line number="9"/></lines></class>
  </classes></package></packages></coverage>`);
  assert.deepEqual(cob, [
    { file: "src/a.py", linesTotal: 3, linesHit: 2, branchesTotal: 2, branchesHit: 1 },
    { file: "src/b.py", linesTotal: 2, linesHit: 1, branchesTotal: 0, branchesHit: 0 },
  ]);
  const jac = parseJaCoCo(`<report name="x"><package name="com/acme"><sourcefile name="A.java"><counter type="INSTRUCTION" missed="1" covered="2"/><counter type="LINE" missed="2" covered="8"/><counter type="BRANCH" missed="1" covered="3"/></sourcefile></package><package><sourcefile><counter type="LINE"/></sourcefile></package></report>`);
  assert.deepEqual(jac, [
    { file: "com/acme/A.java", linesTotal: 10, linesHit: 8, branchesTotal: 4, branchesHit: 3 },
    { file: "", linesTotal: 0, linesHit: 0, branchesTotal: 0, branchesHit: 0 },
  ]);
});

// @req DATA-5
test("coverage.py JSON, Istanbul summary and final JSON, and Go profiles are read", () => {
  const py = parseCoverageJson(JSON.stringify({ meta: { version: "7" }, files: { "a.py": { summary: { num_statements: 10, covered_lines: 9, num_branches: 4, covered_branches: 2 } }, "b.py": {} } }));
  assert.deepEqual(py, [{ file: "a.py", linesTotal: 10, linesHit: 9, branchesTotal: 4, branchesHit: 2 }, { file: "b.py", linesTotal: 0, linesHit: 0, branchesTotal: 0, branchesHit: 0 }]);
  const sum = parseCoverageJson(JSON.stringify({ total: { lines: { total: 1 } }, "/r/a.ts": { lines: { total: 5, covered: 4 }, branches: { total: 2, covered: 1 } }, "b.ts": { lines: { total: 3 } }, junk: 4 }));
  assert.deepEqual(sum, [{ file: "/r/a.ts", linesTotal: 5, linesHit: 4, branchesTotal: 2, branchesHit: 1 }, { file: "b.ts", linesTotal: 3, linesHit: 0, branchesTotal: 0, branchesHit: 0 }]);
  const fin = parseCoverageJson(JSON.stringify({
    "/r/c.ts": { path: "/r/c.ts", s: { 0: 1, 1: 0, 2: 3 }, statementMap: { 0: { start: { line: 1 } }, 1: { start: { line: 2 } }, 2: { start: { line: 2 } }, 3: {}, 4: { start: { line: 7 } } }, b: { 0: [1, 0] } },
    "d.ts": { s: {}, statementMap: {} },
    "e.ts": { other: 1 },
  }));
  assert.deepEqual(fin, [{ file: "/r/c.ts", linesTotal: 3, linesHit: 2, branchesTotal: 2, branchesHit: 1 }, { file: "d.ts", linesTotal: 0, linesHit: 0, branchesTotal: 0, branchesHit: 0 }]);
  assert.deepEqual(parseCoverageJson("nope"), []);
  assert.deepEqual(parseCoverageJson("null"), []);
  const go = parseGoCover("mode: set\nexample.com/m/pkg/a.go:1.1,2.2 3 1\nexample.com/m/pkg/a.go:3.1,4.2 2 0\nother/b.go:1.1,1.5 1 4\nbad line", "example.com/m");
  assert.deepEqual(go, [{ file: "pkg/a.go", linesTotal: 5, linesHit: 3, branchesTotal: 0, branchesHit: 0 }, { file: "other/b.go", linesTotal: 1, linesHit: 1, branchesTotal: 0, branchesHit: 0 }]);
  assert.equal(parseGoCover("x/a.go:1.1,1.2 1 1")[0]!.file, "x/a.go");
});

// @req DATA-5
test("a report's kind is sniffed from its name and first bytes", () => {
  assert.equal(sniff("cover.out", "mode: atomic\n"), "go");
  assert.equal(sniff("coverage/lcov.info", "TN:\nSF:a"), "lcov");
  assert.equal(sniff("junit.xml", "<testsuites>"), "junit");
  assert.equal(sniff("jacoco.xml", '<!DOCTYPE report><report name="x"><sessioninfo/>'), "jacoco");
  assert.equal(sniff("coverage.xml", '<coverage line-rate="1">'), "cobertura");
  assert.equal(sniff("coverage.json", ' {"a":1}'), "json");
  assert.equal(sniff("notes.txt", "hello"), null);
  assert.equal(rel("/r", "/r/src/a.ts"), "src/a.ts");
  assert.equal(rel("/r", "./src/a.ts"), "src/a.ts");
});

// @req DATA-5
test("report files are found in the usual places, skipping dependency folders", () => {
  const root = tmp();
  write(root, "coverage/lcov.info", "SF:a\nend_of_record\n");
  write(root, "test-results/unit/junit.xml", "<testsuites/>");
  write(root, "node_modules/x/test-results/junit.xml", "<testsuites/>");
  write(root, "deep/a/b/c/d/e/f/g/h/junit.xml", "<testsuites/>");
  write(root, "any/junit.xml", "<testsuites/>");
  const found = findFiles(root, ["coverage/lcov.info", "test-results/**/*.xml", "**/junit.xml", "missing/*.xml"]);
  assert.ok(found.includes("coverage/lcov.info"));
  assert.ok(found.includes("test-results/unit/junit.xml"));
  assert.ok(found.includes("any/junit.xml"));
  assert.ok(!found.some((f) => f.includes("node_modules")));
  assert.ok(!found.some((f) => f.startsWith("deep/")), "depth is bounded");
  assert.equal(findFiles(root, ["**/*.xml"], 1).length, 1);
  // A broken link and a file where a folder was expected are passed over.
  symlinkSync(join(root, "nowhere"), join(root, "test-results", "broken.xml"));
  write(root, "cov", "a file, not a folder");
  assert.ok(findFiles(root, ["test-results/**/*.xml", "cov/*.xml"]).includes("test-results/unit/junit.xml"));
});

// @req DATA-5
test("each new report version is stored once with its cases or coverage; history is bounded", () => {
  const root = tmp();
  const db = openStore(":memory:");
  write(root, "junit.xml", JUNIT, Date.UTC(2026, 9, 1));
  write(root, "coverage/lcov.info", "SF:" + join(root, "src/a.ts") + "\nLF:4\nLH:3\nend_of_record\n", Date.UTC(2026, 9, 1));
  write(root, "reports/int.xml", '<coverage><class filename="src/a.ts"><line number="1" hits="1"/></class></coverage>');
  write(root, "reports/notes.xml", "<html/>");
  write(root, "go.mod", "module example.com/m\n");
  write(root, "cover.out", "mode: set\nexample.com/m/src/g.go:1.1,2.2 2 1\n");
  write(root, "coverage.json", JSON.stringify({ meta: {}, files: { "src/p.py": { summary: { num_statements: 2, covered_lines: 1 } } } }));
  write(root, "target/site/jacoco/jacoco.xml", '<report name="j"><package name="x"><sourcefile name="J.java"><counter type="LINE" missed="0" covered="1"/></sourcefile></package></report>');
  const n = ingestReports(db, root, cfg({ coverageReports: [{ path: "reports/int.xml", layer: "integration" }] }));
  assert.equal(n, 6);
  assert.equal(ingestReports(db, root, cfg()), 0, "unchanged reports are skipped");
  const files = db.prepare("select file, layer from coverage_files order by file").all() as any[];
  assert.deepEqual(files.map((f) => f.file), ["src/a.ts", "src/a.ts", "src/g.go", "src/p.py", "x/J.java"]);
  assert.equal(files.find((f) => f.layer === "integration").file, "src/a.ts");
  assert.equal((db.prepare("select count(*) as n from test_cases").get() as any).n, 7);
  // New versions build history; beyond 60 the oldest go.
  for (let i = 0; i < 62; i++) {
    write(root, "junit.xml", `<testsuite><testcase name="t${i}"/></testsuite>`, Date.UTC(2026, 9, 2) + i * 1000);
    ingestReports(db, root, cfg());
  }
  assert.equal((db.prepare("select count(*) as n from test_reports where path = 'junit.xml'").get() as any).n, 60);
  assert.equal((db.prepare("select count(*) as n from test_cases").get() as any).n, 60);
  // Unreadable or oversized files are skipped; a store failure rolls back and is reported.
  mkdirSync(join(root, "lcov.info"));
  assert.equal(ingestReports(db, root, cfg({ coverageReports: [{ path: "gone.info" }] })), 0);
  // Go profiles without a go.mod, or with one that names no module, keep their import paths.
  const bare = tmp();
  write(bare, "cover.out", "mode: set\nexample.com/m/a.go:1.1,2.2 1 1\n");
  ingestReports(db, bare, cfg());
  write(bare, "go.mod", "go 1.22\n");
  write(bare, "cover.out", "mode: set\nexample.com/m/b.go:1.1,2.2 1 1\n");
  ingestReports(db, bare, cfg());
  assert.equal((db.prepare("select count(*) as n from coverage_files where file like 'example.com/m/%'").get() as any).n, 2);
  write(root, "coverage/lcov.info", "SF:b\nend_of_record\n");
  db.exec("drop table coverage_files");
  assert.throws(() => ingestReports(db, root, cfg()));
});

// @req QUAL-1
test("tests are found in Python, JS/TS, Go, Java, Ruby, Rust and C# files with their classes and tags", () => {
  const py = findTests("tests/test_x.py", 'class TestX:\n    @req("R1", "R2")\n    def test_a(self):\n        pass\n    async def test_b(self): pass\ndef helper(): pass');
  assert.deepEqual(py.map((t) => [t.suite, t.name, t.line, t.tags]), [["TestX", "test_a", 3, ["R1", "R2"]], ["TestX", "test_b", 5, []]]);
  const js = findTests("src/a.test.ts", 'describe("Api", () => {\n  // @req R23\n  it("gets", () => {});\n  test.skip(`skips`, () => {});\n});\n// @feature(login)\ntest("t", () => {})');
  assert.deepEqual(js.map((t) => [t.suite, t.name, t.tags]), [["Api", "gets", ["R23"]], ["Api", "skips", []], ["Api", "t", ["login"]]]);
  assert.deepEqual(findTests("a_test.go", "func TestA(t *testing.T) {}\nfunc helper() {}").map((t) => t.name), ["TestA"]);
  assert.deepEqual(findTests("ATest.java", "class ATest {\n  @Test\n  void adds() {}\n  @Test\n\n\n\n\n\n  int x;\n}").map((t) => [t.suite, t.name]), [["ATest", "adds"]]);
  assert.deepEqual(findTests("a_spec.rb", "describe Cart do\n  it 'adds' do\n  end\nend").map((t) => [t.suite, t.name]), [["Cart", "adds"]]);
  assert.deepEqual(findTests("lib_test.rs", "#[test]\nfn works() {}\n#[tokio::test]\nasync fn later() {}").map((t) => t.name), ["works", "later"]);
  assert.deepEqual(findTests("ATests.cs", "public class ATests {\n  [Fact]\n  public void Adds() {}\n}").map((t) => t.name), ["Adds"]);
  assert.deepEqual(findTests("README.md", "test('x')"), []);
  assert.ok(isTestFile("pkg/a_test.go") && isTestFile("x.spec.tsx") && !isTestFile("src/app.ts"));
});

// @req QUAL-1
test("test files are found across the project, skipping dependencies, build output and hidden folders", () => {
  const root = tmp();
  write(root, "tests/test_a.py", "def test_a(): pass\n");
  write(root, "tests/testutils.py", "def test_like(): pass\n");
  write(root, "src/b.test.ts", 'test("b", () => {})\n');
  write(root, "node_modules/x/c.test.js", 'test("c", () => {})\n');
  write(root, "dist/d.test.js", 'test("d", () => {})\n');
  write(root, ".hidden/e.test.js", 'test("e", () => {})\n');
  write(root, ".github/f.test.js", 'test("f", () => {})\n');
  write(root, "big/huge.test.js", "x".repeat(2 * 1024 * 1024 + 10));
  const files = testFiles(root);
  assert.deepEqual(files.sort(), [".github/f.test.js", "big/huge.test.js", "src/b.test.ts", "tests/test_a.py", "tests/testutils.py"]);
  assert.equal(testFiles(root, 1).length, 1);
  assert.deepEqual(discover(root).map((t) => t.name).sort(), ["b", "f", "test_a", "test_like"]);
  assert.deepEqual(testFiles(join(root, "nope")), []);
  // A broken link is passed over; an unreadable test file is left out of discovery.
  symlinkSync(join(root, "gone"), join(root, "src", "gone.test.ts"));
  write(root, "src/locked.test.ts", 'test("locked", () => {})\n');
  chmodSync(join(root, "src/locked.test.ts"), 0);
  assert.ok(!testFiles(root).includes("src/gone.test.ts"));
  assert.ok(!discover(root).some((t) => t.name === "locked"));
});

// @req QUAL-1 PERF-7
test("the walk for test files takes each entry's kind from its folder's listing: only a link is stat'ed, and a linked folder is still walked", () => {
  const root = tmp();
  write(root, "src/a.test.ts", 'test("a", () => {})\n');
  write(root, "src/b.ts", "export const b = 1;\n");
  write(root, "lib/deep/c.test.ts", 'test("c", () => {})\n');
  symlinkSync(join(root, "lib"), join(root, "linked"));
  symlinkSync(join(root, "gone"), join(root, "src", "gone.test.ts"));
  const stat = mock.method(fs, "statSync");
  syncBuiltinESMExports();
  let files: string[];
  try {
    files = testFiles(root);
  } finally {
    stat.mock.restore();
    syncBuiltinESMExports();
  }
  assert.deepEqual(files.sort(), ["lib/deep/c.test.ts", "linked/deep/c.test.ts", "src/a.test.ts"]);
  assert.equal(stat.mock.callCount(), 2, "the two links, not each of the 10 entries");
});

// @req QUAL-1
test("layers come from configured globs, then folder and file conventions; subjects and modules from names", () => {
  const c = { layers: { e2e: ["qa/**"], smoke: ["smoke/**"] } };
  assert.equal(layerOf("qa/login.test.ts", c), "e2e");
  assert.equal(layerOf("smoke/x.test.ts", c), "integration");
  assert.equal(layerOf("cypress/a.cy.ts", { layers: {} }), "e2e");
  assert.equal(layerOf("src/a.e2e.ts", { layers: {} }), "e2e");
  assert.equal(layerOf("pkg/x_e2e_test.go", { layers: {} }), "e2e");
  assert.equal(layerOf("tests/integration/test_db.py", { layers: {} }), "integration");
  assert.equal(layerOf("src/OrderIT.java", { layers: {} }), "integration");
  assert.equal(layerOf("src/a.int.ts", { layers: {} }), "integration");
  assert.equal(layerOf("tests/test_a.py", { layers: {} }), "unit");
  assert.equal(subjectOf("tests/test_cart.py"), "cart.py");
  assert.equal(subjectOf("pkg/cart_test.go"), "cart.go");
  assert.equal(subjectOf("src/cart.test.ts"), "cart.ts");
  assert.equal(subjectOf("CartTest.java"), "Cart.java");
  assert.equal(subjectOf("cart_spec.rb"), "cart.rb");
  assert.equal(moduleOf("a.test.ts"), "(root)");
  assert.equal(moduleOf("src/api/a.test.ts"), "src/api");
});

// @req QUAL-1
test("requirement IDs map to the section they're listed under in a requirements file", () => {
  const root = tmp();
  assert.equal(requirementSections(root).size, 0);
  write(root, "docs/requirements.md", "# Spec\n| R9 | before any section |\n## Login\n| ID | x |\n| R1 | sign in |\n### Billing\n| R2 | pay |\n");
  assert.deepEqual([...requirementSections(root)], [["R1", "Login"], ["R2", "Billing"]]);
});

function pyramidFixture() {
  const root = tmp();
  const db = openStore(":memory:");
  write(root, "REQUIREMENTS.md", "## Checkout\n| R1 | pay |\n");
  const found = [
    ...findTests("tests/test_cart.py", '@req("R1")\ndef test_add(): pass\ndef test_remove(): pass\n'),
    ...findTests("src/api/user.test.ts", 'describe("User", () => {\n  it("saves", () => {});\n});\n'),
    ...findTests("e2e/login.spec.ts", 'test("logs in", () => {})\n'),
    ...findTests("tests/integration/test_db.py", "def test_conn(): pass\n"),
    ...findTests("src/api/cart.test.ts", 'test("carts", () => {})\n'),
    ...findTests("tests/test_misc.py", "# @feature(search)\ndef test_find(): pass\n"),
  ];
  const T = Date.UTC(2026, 9, 1);
  const rep = (path: string, hash: string, at: number, kind: string, layer: string | null = null) =>
    db.prepare("insert into test_reports (path, hash, at, kind, framework, layer) values (?, ?, ?, ?, 'x', ?)").run(path, hash, at, kind, layer);
  rep("junit.xml", "aaaaaaaaaaaaaaaa", T, "tests");
  rep("junit.xml", "bbbbbbbbbbbbbbbb", T + 1000, "tests");
  const tc = db.prepare("insert into test_cases (report, id, name, suite, file, duration_ms, status, at) values (?, ?, ?, ?, ?, ?, ?, ?)");
  tc.run("junit.xml@aaaaaaaaaaaa", "1", "test_add", null, null, 5, "failed", T);
  tc.run("junit.xml@bbbbbbbbbbbb", "1", "test_add", null, null, 7, "passed", T + 1000);
  tc.run("junit.xml@bbbbbbbbbbbb", "2", "saves", "User", null, 30, "passed", T + 1000);
  tc.run("junit.xml@bbbbbbbbbbbb", "3", "logs in", null, null, 900, "failed", T + 1000);
  tc.run("junit.xml@bbbbbbbbbbbb", "4", "test_skipped_one", null, null, null, "skipped", T + 1000);
  tc.run("junit.xml@bbbbbbbbbbbb", "5", "generated", "com.acme.Gen", null, 1, "passed", T + 1000);
  tc.run("junit.xml@bbbbbbbbbbbb", "6", "floating", null, "lib/float_test.go", 1, "passed", T + 1000);
  tc.run("junit.xml@bbbbbbbbbbbb", "7", "nowhere", null, null, null, "passed", T + 1000);
  rep("lcov.info", "cccccccccccccccc", T, "coverage");
  rep("lcov.info", "dddddddddddddddd", T + 1000, "coverage");
  rep("int.xml", "eeeeeeeeeeeeeeee", T + 1000, "coverage", "integration");
  rep("coverage.json", "gggggggggggggggg", T + 1000, "coverage");
  const cf = db.prepare("insert into coverage_files (report, file, lines_total, lines_hit, branches_total, branches_hit, at, layer) values (?, ?, ?, ?, ?, ?, ?, ?)");
  cf.run("lcov.info@cccccccccccc", "src/cart.py", 10, 1, 0, 0, T, null);
  cf.run("lcov.info@dddddddddddd", "src/cart.py", 10, 9, 4, 3, T + 1000, null);
  cf.run("lcov.info@dddddddddddd", "lib/cart.py", 2, 2, 0, 0, T + 1000, null);
  cf.run("lcov.info@dddddddddddd", "src/api/user.ts", 20, 10, 0, 0, T + 1000, null);
  cf.run("coverage.json@gggggggggggg", "src/api/user.ts", 5, 5, 0, 0, T + 1000, null);
  cf.run("lcov.info@dddddddddddd", "src/other.ts", 50, 25, 0, 0, T + 1000, null);
  cf.run("lcov.info@dddddddddddd", "a/cart.ts", 3, 0, 0, 0, T + 1000, null);
  cf.run("lcov.info@dddddddddddd", "src/api/cart.ts", 4, 4, 0, 0, T + 1000, null);
  cf.run("int.xml@eeeeeeeeeeee", "src/db.py", 8, 6, 2, 1, T + 1000, "integration");
  return { root, db, found };
}

// @req QUAL-1
test("all tests: source tests joined with latest results, flaky across runs, plus results with no source", () => {
  const { root, db, found } = pyramidFixture();
  const tests = allTests(db, root, cfg({ features: { accounts: ["src/api/**"] } }), found);
  const by = (n: string) => tests.find((t) => t.name === n)!;
  assert.equal(by("test_add").status, "passed");
  assert.equal(by("test_add").flaky, true);
  assert.deepEqual(by("test_add").features, ["Checkout"]);
  assert.deepEqual(by("saves").features, ["accounts"]);
  assert.deepEqual(by("test_remove").features, ["tests"]);
  assert.equal(by("test_remove").status, null);
  assert.equal(by("logs in").layer, "e2e");
  assert.equal(by("test_conn").layer, "integration");
  assert.equal(by("generated").file, "com/acme/Gen");
  assert.equal(by("floating").file, "lib/float_test.go");
  assert.equal(by("nowhere").file, "(unknown)");
  assert.equal(by("test_skipped_one").status, "skipped");
  assert.deepEqual(by("test_find").features, ["search"]);
});

// @req PYR-2 ARCH-20
test("a file covered only by layer-tagged reports still has its coverage: the layer that hits most of its lines; an untagged report wins", () => {
  const db = openStore(":memory:");
  const report = (path: string, layer: string | null) => {
    db.prepare("insert into test_reports (path, hash, at, kind, framework, layer) values (?, ?, 1, 'coverage', 'x', ?)").run(path, `${path}-hash-000000`, layer);
    return `${path}@${`${path}-hash-000000`.slice(0, 12)}`;
  };
  const unit = report("cov/unit.info", "unit");
  const e2e = report("cov/e2e.info", "e2e");
  const plain = report("cov/all.info", null);
  const cf = db.prepare("insert into coverage_files (report, file, lines_total, lines_hit, branches_total, branches_hit, at, layer) values (?, ?, ?, ?, ?, ?, 1, ?)");
  cf.run(unit, "src/a.ts", 10, 4, 4, 1, "unit");
  cf.run(e2e, "src/a.ts", 10, 7, 4, 3, "e2e");
  cf.run(unit, "src/b.ts", 6, 6, 2, 2, "unit");
  cf.run(unit, "src/c.ts", 8, 8, 0, 0, "unit");
  cf.run(plain, "src/c.ts", 8, 2, 0, 0, null);
  const cov = latestCoverage(db);
  assert.deepEqual(cov.files.get("src/a.ts"), { lt: 10, lh: 7, bt: 4, bh: 3 }, "the layer that hits most of its lines");
  assert.deepEqual(cov.files.get("src/b.ts"), { lt: 6, lh: 6, bt: 2, bh: 2 }, "a file only one layer covers");
  assert.deepEqual(cov.files.get("src/c.ts"), { lt: 8, lh: 2, bt: 0, bh: 0 }, "an untagged report for the file wins");
  assert.deepEqual(cov.byLayer.get("unit"), { lt: 24, lh: 18, bt: 6, bh: 3 }, "the layers' own totals are unchanged");
});

// @req QUAL-1
test("the pyramid zooms from layers to modules, files, classes and tests, each with coverage and its source", () => {
  const { root, db, found } = pyramidFixture();
  const tests = allTests(db, root, cfg(), found);
  const cov = latestCoverage(db);
  assert.equal(cov.files.get("src/api/user.ts")!.lt, 20, "the fuller of two rows for one file");
  assert.equal(cov.files.get("src/cart.py")!.lh, 9, "the newest report version");
  const top = pyramidNode(tests, cov, "layer", []);
  assert.deepEqual(top.node.children!.map((c) => [c.key, c.tests]), [["unit", 9], ["integration", 1], ["e2e", 1]]);
  assert.equal(top.node.level, "pyramid");
  const integ = top.node.children!.find((c) => c.key === "integration")!;
  assert.equal(integ.coverageScope, "layer report");
  assert.equal(integ.coverage!.lines, 6 / 8);
  const unit = pyramidNode(tests, cov, "layer", ["unit"]);
  assert.equal(unit.node.level, "layer");
  const mod = pyramidNode(tests, cov, "layer", ["unit", "tests"]);
  assert.equal(mod.node.coverageScope, "tested code");
  assert.equal(mod.node.coverage!.linesTotal, 2, "a tie between lib/cart.py and src/cart.py is settled by name, the same way every time");
  const api = pyramidNode(tests, cov, "layer", ["unit", "src/api"]);
  assert.equal(api.node.coverage!.linesTotal, 24, "src/api/cart.test.ts targets src/api/cart.ts, not the shorter a/cart.ts");
  const file = pyramidNode(tests, cov, "layer", ["unit", "tests", "tests/test_cart.py"]);
  assert.equal(file.node.children![0]!.key, "(no class)");
  const leaf = pyramidNode(tests, cov, "layer", ["unit", "tests", "tests/test_cart.py", "(no class)"]);
  assert.deepEqual(leaf.node.children!.map((c) => [c.label, c.leaf!.line, c.leaf!.status]), [["test_add", 2, "passed"], ["test_remove", 3, null]]);
  assert.equal(leaf.node.children![0]!.coverage, null);
  const e2e = pyramidNode(tests, cov, "layer", ["e2e"]);
  assert.equal(e2e.node.coverageScope, "all code");
  const e2eModule = e2e.node.children![0]!;
  assert.deepEqual([e2eModule.coverage, e2eModule.coverageScope], [null, null], "e2e/login.spec.ts targets no source file by name");
  const feat = pyramidNode(tests, cov, "feature", []);
  assert.ok(feat.node.children!.some((c) => c.key === "Checkout"));
  // Without coverage, nodes say so.
  const none = pyramidNode(tests, { files: new Map(), byLayer: new Map() }, "layer", ["unit"]);
  assert.equal(none.node.coverage, null);
  assert.equal(none.node.coverageScope, null);
  // Coverage with no measurable lines says nothing, but says which coverage it would be.
  const zero = pyramidNode(tests, { files: new Map([["x.ts", { lt: 0, lh: 0, bt: 0, bh: 0 }]]), byLayer: new Map() }, "layer", ["e2e"]);
  assert.deepEqual([zero.node.coverage, zero.node.coverageScope], [null, "all code"]);
  // An empty suite still shows all three layers.
  assert.equal(pyramidNode([], cov, "layer", []).node.children!.length, 3);
});

// @req QUAL-1
test("test history sums every report's newest version into one point per run of the suite", () => {
  const db = openStore(":memory:");
  const T = Date.UTC(2026, 9, 1);
  const MIN = 60_000;
  const rep = (path: string, hash: string, at: number, kind: string) =>
    db.prepare("insert into test_reports (path, hash, at, kind) values (?, ?, ?, ?)").run(path, hash, at, kind);
  const tc = db.prepare("insert into test_cases (report, id, name, status, duration_ms, at) values (?, ?, ?, ?, ?, ?)");
  const cf = db.prepare("insert into coverage_files (report, file, lines_total, lines_hit, branches_total, branches_hit, at) values (?, ?, ?, ?, ?, ?, ?)");
  // Run 1: web and api reports a minute apart. Run 2, a day later: only api changed.
  rep("web.xml", "aaaaaaaaaaaaaaaa", T, "tests");
  tc.run("web.xml@aaaaaaaaaaaa", "1", "w1", "passed", 10, T);
  tc.run("web.xml@aaaaaaaaaaaa", "2", "w2", "failed", 10, T);
  rep("api.xml", "bbbbbbbbbbbbbbbb", T + MIN, "tests");
  tc.run("api.xml@bbbbbbbbbbbb", "1", "a1", "passed", null, T + MIN);
  tc.run("api.xml@bbbbbbbbbbbb", "2", "a2", "skipped", null, T + MIN);
  rep("api.xml", "cccccccccccccccc", T + 86_400_000, "tests");
  tc.run("api.xml@cccccccccccc", "1", "a1", "passed", 5, T + 86_400_000);
  rep("empty.xml", "dddddddddddddddd", T + 2 * 86_400_000, "tests");
  rep("web.info", "eeeeeeeeeeeeeeee", T, "coverage");
  cf.run("web.info@eeeeeeeeeeee", "w.ts", 10, 5, 4, 1, T);
  rep("api.json", "ffffffffffffffff", T + 2 * MIN, "coverage");
  cf.run("api.json@ffffffffffff", "a.py", 30, 30, 0, 0, T + 2 * MIN);
  rep("zero.info", "gggggggggggggggg", T + 86_400_000, "coverage");
  cf.run("zero.info@gggggggggggg", "z.ts", 0, 0, 0, 0, T + 86_400_000);
  const h = testHistory(db);
  assert.deepEqual(h.runs.map((r) => [r.tests, r.failed, r.skipped, r.ms, r.reports]), [[4, 1, 1, 20, 2], [3, 1, 0, 25, 2], [3, 1, 0, 25, 3]]);
  assert.equal(h.runs[0]!.at, T + MIN, "a run is dated by its last report");
  assert.deepEqual(h.coverage.map((c) => [c.lines, c.branches, c.reports]), [[35 / 40, 0.25, 2], [35 / 40, 0.25, 3]]);
  // Coverage with nothing measurable says nothing.
  const lone = openStore(":memory:");
  lone.prepare("insert into test_reports (path, hash, at, kind) values ('z.info', 'ffffffffffffffff', 1, 'coverage')").run();
  lone.prepare("insert into coverage_files (report, file, lines_total, lines_hit, at) values ('z.info@ffffffffffff', 'a', 0, 0, 1)").run();
  assert.deepEqual([testHistory(lone).coverage[0]!.lines, testHistory(lone).coverage[0]!.branches], [null, null]);
});

// @req DATA-9
test("Jest and Vitest JSON results are read: each test with its file, suite, time and status", () => {
  const json = JSON.stringify({
    numTotalTests: 4,
    testResults: [
      { name: "/r/packages/core/src/a.test.ts", assertionResults: [
        { ancestorTitles: ["cart", "totals"], fullName: "cart totals adds", title: "adds", status: "passed", duration: 1.6 },
        { ancestorTitles: [], fullName: "lone", title: "lone", status: "failed" },
        { title: "later", status: "pending" },
        { status: "passed" },
      ] },
      { assertionResults: [{ title: "no file", status: "todo" }] },
      {},
    ],
  });
  assert.equal(sniff("coverage/test-results.json", json.slice(0, 4096)), "jest");
  assert.equal(sniff("coverage/coverage-summary.json", '{"total": {}}'), "json");
  const t = parseJestJson(json);
  assert.deepEqual(t.map((x) => [x.name, x.suite, x.file, x.durationMs, x.status]), [
    ["adds", "cart > totals", "/r/packages/core/src/a.test.ts", 2, "passed"],
    ["lone", null, "/r/packages/core/src/a.test.ts", null, "failed"],
    ["later", null, "/r/packages/core/src/a.test.ts", null, "skipped"],
    ["no file", null, null, null, "skipped"],
  ]);
  assert.equal(t[0]!.id, "/r/packages/core/src/a.test.ts::cart totals adds");
  assert.deepEqual(parseJestJson("not json"), []);
  assert.deepEqual(parseJestJson("{}"), []);
});

// @req DATA-9
test("reports are found in a monorepo's packages and in worktrees, newest copy first, with paths mapped to the project", () => {
  const root = tmp();
  const put = (p: string, text: string, at: number) => {
    mkdirSync(join(root, p, ".."), { recursive: true });
    writeFileSync(join(root, p), text);
    utimesSync(join(root, p), new Date(at), new Date(at));
  };
  const T = Date.UTC(2026, 10, 1);
  writeFileSync(join(root, "package.json"), JSON.stringify({ workspaces: ["apps/*", "packages/*", "!packages/skip"] }));
  assert.deepEqual(workspaceGlobs(root, ["coverage/lcov.info"]), ["apps/*/coverage/lcov.info", "packages/*/coverage/lcov.info"]);
  // The object form, a broken package.json, and the usual folders when none are named.
  const obj = tmp();
  writeFileSync(join(obj, "package.json"), JSON.stringify({ workspaces: { packages: ["libs/*/"] } }));
  assert.deepEqual(workspaceGlobs(obj, ["x"]), ["libs/*/x"]);
  const plain = tmp();
  writeFileSync(join(plain, "package.json"), "{ nope");
  mkdirSync(join(plain, "services"));
  assert.deepEqual(workspaceGlobs(plain, ["x"]), ["services/*/x"]);
  assert.deepEqual(workspaceGlobs(tmp(), ["x"]), []);

  // A package's coverage names files relative to the package; its results name absolute paths.
  mkdirSync(join(root, "packages/core/src"), { recursive: true });
  writeFileSync(join(root, "packages/core/src/a.ts"), "x\n");
  put("packages/core/coverage/lcov.info", "SF:src/a.ts\nLF:10\nLH:9\nend_of_record\nSF:shared.ts\nLF:2\nLH:1\nend_of_record\n", T);
  writeFileSync(join(root, "shared.ts"), "y\n");
  put("packages/core/coverage/test-results.json", JSON.stringify({ numTotalTests: 1, testResults: [{ name: join(root, "packages/core/src/a.test.ts"), assertionResults: [{ title: "works", status: "passed", duration: 3 }] }] }), T);
  // The same package report in a worktree, newer: it wins. An older worktree copy loses.
  put(".claude/worktrees/trunk/packages/core/coverage/lcov.info", `SF:${join(root, ".claude/worktrees/trunk/packages/core/src/a.ts")}\nLF:10\nLH:10\nend_of_record\n`, T + 1000);
  put(".claude/worktrees/old/packages/core/coverage/test-results.json", "{}", T - 1000);
  put(".claude/worktrees/stray.txt", "not a worktree", T);
  const found = findReports(root);
  assert.deepEqual([...found.keys()].sort(), ["packages/core/coverage/lcov.info", "packages/core/coverage/test-results.json"]);
  assert.equal(found.get("packages/core/coverage/lcov.info"), join(root, ".claude/worktrees/trunk/packages/core/coverage/lcov.info"));
  assert.equal(found.get("packages/core/coverage/test-results.json"), join(root, "packages/core/coverage/test-results.json"));
  assert.equal(findReports(tmp()).size, 0);

  assert.equal(projectPath(root, join(root, "packages/core/coverage/lcov.info"), "packages/core/coverage/lcov.info", "src/a.ts"), "packages/core/src/a.ts");
  assert.equal(projectPath(root, join(root, "packages/core/coverage/lcov.info"), "packages/core/coverage/lcov.info", "./shared.ts"), "shared.ts", "a path that exists at the root stays");
  assert.equal(projectPath(root, join(root, "lcov.info"), "lcov.info", "src/a.ts"), "src/a.ts", "a root report has no package");
  assert.equal(projectPath(root, join(root, "packages/core/lcov.info"), "packages/core/lcov.info", "./src/a.ts"), "packages/core/src/a.ts", "a report in the package folder itself");
  assert.equal(rel(root, join(root, ".claude/worktrees/trunk/packages/core/src/a.ts")), "packages/core/src/a.ts");

  const db = openStore(":memory:");
  assert.equal(ingestReports(db, root, cfg()), 2);
  const files = (db.prepare("select file, lines_hit from coverage_files order by file").all() as any[]).map((r) => [r.file, r.lines_hit]);
  assert.deepEqual(files, [["packages/core/src/a.ts", 10]]);
  const cases = db.prepare("select name, file, status, duration_ms from test_cases").all() as any[];
  assert.deepEqual(cases.map((c) => [c.name, c.file, c.status, c.duration_ms]), [["works", "packages/core/src/a.test.ts", "passed", 3]]);
  assert.equal((db.prepare("select kind, framework from test_reports where path like '%test-results.json'").get() as any).framework, "jest");
});

// Test results are tagged with the code they ran against: HEAD, plus a hash of the uncommitted changes.
const result = (name: string, ok: boolean) => `<testsuite><testcase name="${name}">${ok ? "" : "<failure/>"}</testcase></testsuite>`;
function shaRepo() {
  const repo = new Repo();
  const head = repo.commit("init", { "src/a.ts": "one\n" }, Date.UTC(2026, 9, 1));
  return { repo, head, db: openStore(":memory:") };
}
const shas = (db: ReturnType<typeof openStore>) => (db.prepare("select sha from test_cases order by at, rowid").all() as any[]).map((r) => r.sha);
let tick = Date.UTC(2026, 9, 2);
const ingest = (db: ReturnType<typeof openStore>, root: string, ok: boolean) => {
  write(root, "junit.xml", result("t", ok), (tick += 1000));
  ingestReports(db, root, cfg());
};

// @req QUAL-5
test("a clean tree tags results with plain HEAD", () => {
  const { repo, head, db } = shaRepo();
  ingest(db, repo.root, true);
  assert.deepEqual(shas(db), [head]);
});

// @req QUAL-5
test("a dirty tree tags results HEAD+hash of the diff, the same hash for the same diff", () => {
  const { repo, head, db } = shaRepo();
  repo.write("src/a.ts", "two\n");
  ingest(db, repo.root, true);
  ingest(db, repo.root, false);
  const [a, b] = shas(db);
  assert.match(a, new RegExp(`^${head}\\+[0-9a-f]{12}$`));
  assert.equal(a, b);
});

// @req QUAL-5
test("untracked-only changes tag results with plain HEAD", () => {
  const { repo, head, db } = shaRepo();
  repo.write("notes.txt", "scratch\n");
  ingest(db, repo.root, true);
  assert.deepEqual(shas(db), [head]);
});

// @req QUAL-5
test("a fail, an edit, then a pass at the same HEAD is not flaky", () => {
  const { repo, db } = shaRepo();
  repo.write("src/a.ts", "two\n");
  ingest(db, repo.root, false);
  repo.write("src/a.ts", "three\n");
  ingest(db, repo.root, true);
  const rows = db.prepare("select name, sha, status from test_cases").all() as any[];
  assert.notEqual(rows[0].sha, rows[1].sha);
  assert.equal(flakyTests(rows.map((r) => ({ key: r.name, sha: r.sha, status: r.status }))).size, 0);
});

// @req QUAL-5
test("a pass and a fail against the same working tree is flaky", () => {
  const { repo, db } = shaRepo();
  repo.write("src/a.ts", "two\n");
  ingest(db, repo.root, true);
  ingest(db, repo.root, false);
  const rows = db.prepare("select name, sha, status from test_cases").all() as any[];
  assert.deepEqual([...flakyTests(rows.map((r) => ({ key: r.name, sha: r.sha, status: r.status })))], ["t"]);
});
