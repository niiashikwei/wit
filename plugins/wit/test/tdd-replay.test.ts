// Replay TDD (PRAC-31, §7): a commit's tests run against its parent's code, then at the commit, in a sandbox.
import assert from "node:assert/strict";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { parseReport, sniffFormat } from "../src/collect/replay-reports.ts";
import { DEFAULTS, normalise } from "../src/core/config.ts";
import { argvHash, atRun, replayPlan, TMP } from "../src/analyze/replay-command.ts";
import { allowedEnv, linkDeps, nodeRunner } from "../src/improve/bench/sandbox.ts";
import { leafResults, NOT_RUNNABLE, redTests, verdictOf } from "../src/analyze/tdd-replay.ts";
import * as lib from "../../../scripts/tdd-evidence-lib.ts";

// @req PRAC-22
test("verdictOf and the node:test replay core live in src, and npm run tdd:evidence reads the same ones", () => {
  assert.equal(lib.verdictOf, verdictOf);
  assert.equal(lib.leafResults, leafResults);
  assert.equal(lib.redTests, redTests);
});

// @req PRAC-22
test("not runnable is a verdict of its own, with its reason, before any test result: never red", () => {
  assert.equal(verdictOf({ tests: ["a"], red: ["a"], green: ["a"], notRunnable: "dependencies differ" }), "not runnable: dependencies differ");
  assert.equal(verdictOf({ tests: [], red: [], green: [], notRunnable: "no test command" }), "not runnable: no test command");
  assert.equal(NOT_RUNNABLE("dependencies differ"), "not runnable: dependencies differ");
  assert.equal(verdictOf({ tests: ["a"], red: ["a"], green: ["a"] }), "red-then-green", "without a reason it is read as before");
});

// @req PRAC-22
test("red tests: failed against the parent, or never reported by a file that ended; a hung file's unreported tests prove nothing", () => {
  const parent = { tests: new Map([["t/a.test.ts > x", false], ["t/a.test.ts > y", true]]), hung: new Set(["t/h.test.ts"]) };
  assert.deepEqual(redTests(["t/a.test.ts > x", "t/a.test.ts > y", "t/b.test.ts > new", "t/h.test.ts > z"], parent), ["t/a.test.ts > x", "t/b.test.ts > new"]);
});

// @req PRAC-22
test("reporter events become leaf tests keyed by file and name path; suites, parents and skips drop out; a file that fails to load is marked", () => {
  const ev = (t: "test:pass" | "test:fail", name: string, nesting: number, file: string, extra: object = {}) => ({ type: t, name, nesting, file, kind: "test", ...extra });
  const { tests, unloaded } = leafResults([
    ev("test:fail", "/w/t/a.test.ts", 0, "/w/t/a.test.ts"),
    ev("test:fail", "inner", 1, "/w/t/b.test.ts"),
    ev("test:pass", "ok", 1, "/w/t/b.test.ts"),
    ev("test:fail", "suite", 0, "/w/t/b.test.ts", { kind: "suite" }),
    ev("test:pass", "sub", 1, "/w/t/b.test.ts"),
    ev("test:pass", "top", 0, "/w/t/b.test.ts"),
    ev("test:pass", "skipped", 0, "/w/t/b.test.ts", { skip: true }),
    ev("test:pass", "flat", 0, "/w/t/b.test.ts"),
  ], "/w");
  assert.deepEqual([...tests.entries()], [["t/b.test.ts > suite > inner", false], ["t/b.test.ts > suite > ok", true], ["t/b.test.ts > top > sub", true], ["t/b.test.ts > flat", true]]);
  assert.deepEqual([...unloaded], ["t/a.test.ts"]);
});

// @req PRAC-22
test("a name repeated in one file passes only if every copy passes", () => {
  const ev = (t: "test:pass" | "test:fail") => ({ type: t, name: "same", nesting: 0, file: "/w/a.test.ts", kind: "test" });
  assert.deepEqual([...leafResults([ev("test:pass"), ev("test:fail"), ev("test:pass")], "/w").tests], [["a.test.ts > same", false]]);
});

// @req PRAC-22
test("the verdict: red-then-green, already passing, not green at the commit, no tests, inconclusive when a run hung", () => {
  assert.equal(verdictOf({ tests: [], red: [], green: [] }), "no tests");
  assert.equal(verdictOf({ tests: [], red: [], green: [], files: ["t/a.test.ts"] }), "tests did not pass at the commit", "files ran but none reported a test at the commit");
  assert.equal(verdictOf({ tests: ["a"], red: ["a"], green: ["a"] }), "red-then-green");
  assert.equal(verdictOf({ tests: ["a", "b"], red: [], green: ["a", "b"] }), "tests already passed without the change");
  assert.equal(verdictOf({ tests: ["a"], red: ["a"], green: [] }), "tests did not pass at the commit");
  assert.equal(verdictOf({ tests: ["a"], red: [], green: ["a"], hung: ["t/b.test.ts"] }), "inconclusive: a test run hung", "a hung file might have held the red test");
  assert.equal(verdictOf({ tests: ["a"], red: ["a"], green: ["a"], hung: ["t/b.test.ts"] }), "red-then-green", "another file's red-then-green still counts");
});

const FIXTURES = join(dirname(fileURLToPath(import.meta.url)), "fixtures", "replay");
const fixture = (name: string) => readFileSync(join(FIXTURES, name), "utf8");
const entries = (r: { tests: Map<string, boolean>; unloaded: Set<string> }) => ({ tests: Object.fromEntries(r.tests), unloaded: [...r.unloaded] });

// @req PRAC-31
test("node:test's JUnit report (recorded): each test keyed by file and its describes, skips dropped, a file that failed to load marked", () => {
  assert.deepEqual(entries(parseReport("node", fixture("node-junit.xml"), "/work")), {
    tests: { "test/cart.test.js > cart > sums lines": true, "test/cart.test.js > cart > discount > applies": false, "test/cart.test.js > sums lines": true },
    unloaded: ["test/broken.test.js"],
  });
});

// @req PRAC-31
test("JUnit reports (pytest, Surefire), read through testreports.ts: by class and name, a collection error a failed test", () => {
  assert.deepEqual(entries(parseReport("junit", fixture("pytest-junit.xml"), "/work")), {
    tests: { "tests.test_cart > test_total": true, "tests.test_cart > test_discount": false, "tests.test_cart > test_positive[1]": true, "tests.test_cart > test_positive[2]": true, "pytest > tests.test_orders": false },
    unloaded: [],
  });
  assert.deepEqual(entries(parseReport("junit", fixture("surefire-TEST-com.shop.CartTest.xml"), "/work")), {
    tests: { "com.shop.CartTest > sumsLines": true, "com.shop.CartTest > appliesDiscount": false },
    unloaded: [],
  });
});

// @req PRAC-31
test("go test -json: subtests under their test, a parent with subtests left out, a package that failed to build marked", () => {
  assert.deepEqual(entries(parseReport("go", fixture("go-test.json"), "/work")), {
    tests: { "example.com/shop/cart > TestTotal": true, "example.com/shop/cart > TestDiscount > ten_percent": false, "example.com/shop/cart > TestDiscount > none": true },
    unloaded: ["example.com/shop/orders"],
  });
});

// @req PRAC-31
test("TRX (recorded from dotnet test): by class and test name, NotExecuted dropped", () => {
  assert.deepEqual(entries(parseReport("trx", fixture("dotnet.trx"), "/work")), {
    tests: { "Shop.Tests.CartTests > Discount_applies": false, "Shop.Tests.CartTests > Total_sums_lines": true, "Shop.Tests.CartTests > Positive(n: 1)": true, "Shop.Tests.CartTests > Positive(n: 2)": true },
    unloaded: [],
  });
});

// @req PRAC-31
test("reports: a name repeated passes only if every copy does; empty, foreign or broken text reads as no tests", () => {
  const twice = `<testsuites><testcase classname="a" name="x"/><testcase classname="a" name="x"><failure/></testcase></testsuites>`;
  assert.deepEqual(entries(parseReport("junit", twice, "/w")), { tests: { "a > x": false }, unloaded: [] });
  const trx = `<TestRun><Results><UnitTestResult testId="1" testName="N.C.t" outcome="Passed"/><UnitTestResult testId="2" testName="loose" outcome="Timeout"/><UnitTestResult testName="N.C.u" outcome="Inconclusive"/><UnitTestResult testName="bare" outcome="Failed"/><UnitTestResult testId="3" outcome="Failed"/></Results><TestDefinitions><UnitTest id="1"><TestMethod className="N.C" name="t"/></UnitTest><UnitTest id="2"><TestMethod name="loose"/></UnitTest></TestDefinitions></TestRun>`;
  assert.deepEqual(entries(parseReport("trx", trx, "/w")), { tests: { "N.C > t": true, loose: false, bare: false }, unloaded: [] }, "a definition without a class keys by name; a result without a name drops out");
  const go = ['{"Action":"pass","Package":"p","Test":"T"}', "not json", '{"Action":"output","Package":"p","Test":"T"}', '{"Action":"pass","Package":"p"}', '{"Action":"fail","Package":"q"}', '{"Action":"skip","Package":"p","Test":"S"}'].join("\n");
  assert.deepEqual(entries(parseReport("go", go, "/w")), { tests: { "p > T": true }, unloaded: ["q"] });
  const node = `<testsuites><testsuite><testcase name="y"/></testsuite><testsuite name="e"/><testcase name="x" classname="test"/><testcase name="t/a.test.js" file="/w/t/a.test.js"/><testcase name="/w/t/b.test.js" file="/w/t/b.test.js"><failure/></testcase></testsuites>`;
  assert.deepEqual(entries(parseReport("node", node, "/w")), { tests: { y: true, x: true, "t/a.test.js > t/a.test.js": true }, unloaded: ["t/b.test.js"] }, "a nameless or empty suite adds nothing to a key; a case with no file is keyed by its name; one named for its file that passed isn't a load failure, one named by its full path that failed is");
  for (const f of ["junit", "node", "go", "trx"] as const) assert.deepEqual(entries(parseReport(f, "", "/w")), { tests: {}, unloaded: [] }, f);
});

// @req PRAC-31
test("wit.json replay: an argv of strings, a report path inside the clone, variable names to pass through and a time limit (600 s by default); anything else is its default", () => {
  assert.deepEqual(DEFAULTS.replay, { command: null, report: null, env: [], timeoutS: 600 });
  assert.deepEqual(normalise({ replay: { command: ["npm", "test", "--", "--reporter=junit"], report: "reports/*.xml", env: ["NPM_TOKEN", "DATABASE_URL"], timeoutS: 120 } }).replay, {
    command: ["npm", "test", "--", "--reporter=junit"], report: "reports/*.xml", env: ["NPM_TOKEN", "DATABASE_URL"], timeoutS: 120,
  });
  for (const command of ["npm test", [], [""], ["npm", 1], ["a\0b"], null]) assert.equal(normalise({ replay: { command } }).replay.command, null, JSON.stringify(command));
  for (const report of ["", "/abs/r.xml", "../up.xml", "a/../../b.xml", "C:\\r.xml", 3]) assert.equal(normalise({ replay: { report } }).replay.report, null, JSON.stringify(report));
  assert.deepEqual(normalise({ replay: { env: ["OK_1", "bad-name", "", 3, "1X", "_ok"] } }).replay.env, ["OK_1", "_ok"], "only names a shell could export");
  assert.deepEqual(normalise({ replay: { env: "NPM_TOKEN" } }).replay.env, []);
  for (const timeoutS of [0, -5, "60", Infinity, 86_401, Number.NaN]) assert.equal(normalise({ replay: { timeoutS } }).replay.timeoutS, 600, String(timeoutS));
  assert.equal(normalise({ replay: { timeoutS: 86_400 } }).replay.timeoutS, 86_400, "at most a day");
  for (const replay of [null, "x", [], 3]) assert.deepEqual(normalise({ replay }).replay, DEFAULTS.replay, JSON.stringify(replay));
  assert.notEqual(normalise({}).replay, DEFAULTS.replay, "a fresh object every time");
});

const NO_CFG = DEFAULTS.replay;

// @req PRAC-31
test("per-stack defaults over the commit's changed test files, chosen by isTestFile and narrowed by the runner's languages", () => {
  const changed = ["src/cart.ts", "test/cart.test.ts", "test/helpers/seed.ts", "tests/test_cart.py", "README.md"];
  assert.deepEqual(replayPlan(["package.json", "package-lock.json"], changed, NO_CFG), {
    stack: "node", files: ["test/cart.test.ts", "test/helpers/seed.ts", "tests/test_cart.py"],
    argv: ["node", "--test", "--test-reporter=junit", `--test-reporter-destination=${TMP}/junit.xml`, "test/cart.test.ts"],
    report: `${TMP}/junit.xml`, lockfiles: ["package-lock.json"], deps: ["node_modules"],
  }, "every changed test file is laid over the parent; only the runner's own test files are run (a helper under a test folder isn't)");
  assert.deepEqual(replayPlan(["pyproject.toml", "uv.lock"], changed, NO_CFG), {
    stack: "python", files: ["test/cart.test.ts", "test/helpers/seed.ts", "tests/test_cart.py"], argv: ["pytest", `--junitxml=${TMP}/junit.xml`, "tests/test_cart.py"], report: `${TMP}/junit.xml`, lockfiles: ["uv.lock"], deps: [".venv", "venv"],
  });
  const jvm = ["src/main/java/shop/Cart.java", "src/test/java/shop/CartTest.java", "src/test/kotlin/shop/TaxTest.kt"];
  assert.deepEqual(replayPlan(["pom.xml"], jvm, NO_CFG), {
    stack: "maven", files: ["src/test/java/shop/CartTest.java", "src/test/kotlin/shop/TaxTest.kt"], argv: ["mvn", "-q", "test", "-Dtest=CartTest,TaxTest"], report: "target/surefire-reports/*.xml", lockfiles: [], deps: [],
  });
  assert.deepEqual(replayPlan(["build.gradle.kts", "gradlew", "gradle.lockfile"], jvm, NO_CFG).argv, ["./gradlew", "test", "--tests", "CartTest", "--tests", "TaxTest"]);
  assert.deepEqual(replayPlan(["build.gradle"], jvm, NO_CFG), {
    stack: "gradle", files: ["src/test/java/shop/CartTest.java", "src/test/kotlin/shop/TaxTest.kt"], argv: ["gradle", "test", "--tests", "CartTest", "--tests", "TaxTest"], report: "build/test-results/test/*.xml", lockfiles: [], deps: [],
  }, "without a wrapper, the installed gradle");
  assert.deepEqual(replayPlan(["Shop.sln"], ["Shop.Tests/CartTests.cs", "Shop/Cart.cs"], NO_CFG), {
    stack: "dotnet", files: ["Shop.Tests/CartTests.cs"], argv: ["dotnet", "test", "--logger", `trx;LogFileName=${TMP}/r.trx`], report: `${TMP}/r.trx`, lockfiles: [], deps: [],
  });
  assert.equal(replayPlan(["Api.csproj", "packages.lock.json"], ["Api.Tests/OrderTests.cs"], NO_CFG).stack, "dotnet");
  assert.deepEqual(replayPlan(["go.mod", "go.sum"], ["cart/cart_test.go", "cart/cart.go", "orders/place_test.go", "root_test.go", "cart/more_test.go"], NO_CFG), {
    stack: "go", files: ["cart/cart_test.go", "cart/more_test.go", "orders/place_test.go", "root_test.go"], argv: ["go", "test", "-json", ".", "./cart", "./orders"], report: null, lockfiles: ["go.sum"], deps: [],
  }, "go test runs packages; its stdout is the report");
});

// @req PRAC-31
test("several stacks: the first, in a fixed order, that has a changed test file; none at all is nothing to run", () => {
  const both = ["package.json", "pyproject.toml"];
  assert.equal(replayPlan(both, ["tests/test_cart.py"], NO_CFG).stack, "python");
  assert.equal(replayPlan(both, ["tests/test_cart.py", "web/a.spec.js"], NO_CFG).stack, "node");
  assert.deepEqual(replayPlan(both, ["src/cart.ts", "docs/testing.md"], NO_CFG), { stack: null, files: [], argv: null, report: null, lockfiles: [], deps: [] }, "no changed test file");
  assert.deepEqual(replayPlan(["Makefile"], ["test/cart.test.ts"], NO_CFG).argv, null, "no stack Wit knows, and no command");
});

// @req PRAC-31
test("wit.json's command wins, with its report (none: its output); the stack still names the lockfiles and dependency folders", () => {
  const cfg = { ...NO_CFG, command: ["npm", "test", "--", "--reporter=junit"], report: "reports/junit.xml" };
  assert.deepEqual(replayPlan(["package.json", "yarn.lock", "pnpm-lock.yaml"], ["test/cart.test.ts"], cfg), {
    stack: "node", files: ["test/cart.test.ts"], argv: ["npm", "test", "--", "--reporter=junit"], report: "reports/junit.xml", lockfiles: ["pnpm-lock.yaml", "yarn.lock"], deps: ["node_modules"],
  });
  assert.deepEqual(replayPlan(["Makefile"], ["t/cart_test.c"], { ...cfg, report: null }), { stack: null, files: ["t/cart_test.c"], argv: cfg.command, report: null, lockfiles: [], deps: [] }, "any stack, as long as a test file changed");
  assert.equal(replayPlan(["Makefile"], ["src/cart.c"], cfg).argv, null, "no changed test file: nothing to replay");
});

// @req PRAC-31
test("the argv hash is the sha-256 of the argv as shown (the placeholder, not the folder it stands for)", () => {
  const a = argvHash(["node", "--test", `--test-reporter-destination=${TMP}/junit.xml`]);
  assert.match(a, /^[0-9a-f]{64}$/);
  assert.equal(a, argvHash(["node", "--test", `--test-reporter-destination=${TMP}/junit.xml`]));
  assert.notEqual(a, argvHash(["node", "--test", `--test-reporter-destination=${TMP}/junit.xml `]));
  assert.notEqual(argvHash(["a b"]), argvHash(["a", "b"]), "words keep their bounds");
  assert.deepEqual(atRun(["x", `--out=${TMP}/r.trx`, `${TMP}`], "/d/out"), ["x", "--out=/d/out/r.trx", "/d/out"]);
  assert.equal(atRun(`${TMP}/junit.xml`, "/d/out"), "/d/out/junit.xml");
});

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const gone = (pid: number) => {
  try {
    process.kill(pid, 0);
    return false;
  } catch {
    return true;
  }
};

// @req PRAC-31
test("the runner's process group: a timeout or a cancel kills the command and everything it started", async () => {
  const tmp = mkdtempSync(join(tmpdir(), "wit-replay-group-"));
  try {
    const script = (f: string) => ["-c", `sleep 30 & echo $! > ${f}; sleep 30; wait`];
    const timed = await nodeRunner(50).run("sh", script(join(tmp, "a")), { cwd: tmp, timeoutMs: 300, group: true });
    assert.deepEqual([timed.timedOut, timed.code, timed.cancelled], [true, null, false]);
    const a = Number(readFileSync(join(tmp, "a"), "utf8"));
    await sleep(100);
    assert.ok(gone(a), "the background sleep went with its group");
    const stop = new AbortController();
    const run = nodeRunner(50).run("sh", script(join(tmp, "b")), { cwd: tmp, timeoutMs: 30_000, group: true, signal: stop.signal });
    await sleep(300);
    stop.abort();
    const cancelled = await run;
    assert.deepEqual([cancelled.timedOut, cancelled.code, cancelled.cancelled], [false, null, true]);
    await sleep(100);
    assert.ok(gone(Number(readFileSync(join(tmp, "b"), "utf8"))));
    const early = new AbortController();
    early.abort();
    const never = await nodeRunner(50).run("sh", ["-c", "echo ran"], { cwd: tmp, timeoutMs: 5_000, group: true, signal: early.signal });
    assert.deepEqual([never.cancelled, never.code], [true, null], "cancelled before it started: killed at once");
    const plain = await nodeRunner(50).run("sh", ["-c", "echo ok"], { cwd: tmp, timeoutMs: 5_000, group: true });
    assert.deepEqual([plain.code, plain.stdout, plain.cancelled], [0, "ok\n", false]);
  } finally {
    rmSync(tmp, { recursive: true, force: true });
  }
});

// @req PRAC-31 PRIV-5
test("the environment is an allowlist: the usual toolchain variables and those wit.json's env names, never anything else", async () => {
  const from = { PATH: "/bin", HOME: "/h", LANG: "C", JAVA_HOME: "/j", GOPATH: "/g", NPM_TOKEN: "s3cret", AWS_SECRET_ACCESS_KEY: "k", NODE_OPTIONS: "--inspect", DATABASE_URL: "postgres://u:p@h/db" };
  assert.deepEqual(allowedEnv(from, []), { PATH: "/bin", HOME: "/h", LANG: "C", JAVA_HOME: "/j", GOPATH: "/g", CI: "1" });
  assert.deepEqual(allowedEnv(from, ["DATABASE_URL", "UNSET_ONE"]), { PATH: "/bin", HOME: "/h", LANG: "C", JAVA_HOME: "/j", GOPATH: "/g", CI: "1", DATABASE_URL: "postgres://u:p@h/db" });
  const tmp = mkdtempSync(join(tmpdir(), "wit-replay-env-"));
  process.env.WIT_REPLAY_SECRET = "leak";
  try {
    const r = await nodeRunner(50).run("/usr/bin/env", [], { cwd: tmp, timeoutMs: 5_000, env: { PATH: "/usr/bin:/bin", A: "1" }, cleanEnv: true });
    // Node itself hands NODE_V8_COVERAGE to every child while npm test measures coverage.
    assert.deepEqual(r.stdout.trim().split("\n").filter((l) => !l.startsWith("NODE_V8_COVERAGE=")).sort(), ["A=1", "PATH=/usr/bin:/bin"], "only what was given");
  } finally {
    delete process.env.WIT_REPLAY_SECRET;
    rmSync(tmp, { recursive: true, force: true });
  }
});

// @req PRAC-31
test("dependencies are linked from the working tree into the clone; a folder it lacks is skipped, a link that can't be made says so", () => {
  const tmp = mkdtempSync(join(tmpdir(), "wit-replay-deps-"));
  try {
    const [root, box] = [join(tmp, "root"), join(tmp, "box")];
    mkdirSync(join(root, "node_modules", "x"), { recursive: true });
    mkdirSync(box);
    assert.equal(linkDeps(root, box, ["node_modules", ".venv"]), true);
    assert.ok(existsSync(join(box, "node_modules", "x")));
    assert.ok(!existsSync(join(box, ".venv")));
    assert.equal(linkDeps(root, box, ["node_modules"]), false, "one already there can't be linked again: the clone has its own");
  } finally {
    rmSync(tmp, { recursive: true, force: true });
  }
});

// @req PRAC-31
test("a report's format is read from its text: TRX, go test -json's lines, node:test's JUnit (cases of class \"test\" with a file), else JUnit", () => {
  assert.equal(sniffFormat(fixture("dotnet.trx")), "trx");
  assert.equal(sniffFormat(fixture("go-test.json")), "go");
  assert.equal(sniffFormat(fixture("node-junit.xml")), "node");
  assert.equal(sniffFormat(fixture("pytest-junit.xml")), "junit");
  assert.equal(sniffFormat(fixture("surefire-TEST-com.shop.CartTest.xml")), "junit");
  assert.equal(sniffFormat(""), "junit");
});
