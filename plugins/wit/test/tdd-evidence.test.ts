// TDD evidence (dev script, scripts/tdd-evidence.ts): each commit's tests run against its parent's code, then at the commit.
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { absorb, changedSpecTests, E2E_DIR, evidence, isBrowserSpec, isTestFile, newLines, oneAtATime, isTestSide, leafResults, redTests, relativeImports, RUN_LIMIT_MS, setupMs, specLimitMs, specResults, verdictOf, type CommitEvidence, type PwReport } from "../../../scripts/tdd-evidence-lib.ts";
import { renderEvidence } from "../../../scripts/tdd-evidence-render.ts";

const REPO = join(dirname(fileURLToPath(import.meta.url)), "..", "..", "..");

// @req PRAC-22
test("test files and test-side files: node tests anywhere, browser specs under the e2e folder, helpers and fixtures under a test folder", () => {
  assert.equal(E2E_DIR, "plugins/wit/test/e2e");
  for (const p of ["plugins/wit/test/a.test.ts", "src/b.spec.js", "x/c.test.mjs", "test/e2e/fixture.spec.ts"]) assert.ok(isTestFile(p) && !isBrowserSpec(p), `${p} runs under node --test`);
  for (const p of ["plugins/wit/test/e2e/smoke.spec.ts", "plugins/wit/test/e2e/req-code.spec.ts"]) assert.ok(isBrowserSpec(p) && !isTestFile(p), `${p} runs in Playwright`);
  for (const p of ["plugins/wit/test/helpers/scenarios.ts", "plugins/wit/test/e2e/fixtures.ts", "src/a.ts", "README.md"]) assert.ok(!isTestFile(p) && !isBrowserSpec(p), p);
  for (const p of ["plugins/wit/test/helpers/scenarios.ts", "test/fixtures/a.json", "tests/x.ts", "src/__tests__/y.ts", "src/b.spec.js", "plugins/wit/test/e2e/smoke.spec.ts"]) assert.ok(isTestSide(p), p);
  for (const p of ["plugins/wit/src/a.ts", "src/testing.ts", "docs/tests.md"]) assert.ok(!isTestSide(p), p);
});

// @req PRAC-22
test("relative imports are found in static, side-effect and dynamic forms; packages and node: are not", () => {
  const src = `import a from "./a.ts";\nimport { b } from '../src/b.ts';\nimport "./side.ts";\nexport { c } from "./c.ts";\nconst d = await import("./d.ts");\nimport x from "node:fs";\nimport y from "axe-core";\nimport type { T } from "./types.ts";`;
  assert.deepEqual(relativeImports(src), ["../src/b.ts", "./a.ts", "./c.ts", "./d.ts", "./side.ts", "./types.ts"]);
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
  assert.equal(verdictOf({ tests: ["a"], red: ["a"], green: ["a"] }), "red-then-green");
  assert.equal(verdictOf({ tests: ["a", "b"], red: [], green: ["a", "b"] }), "tests already passed without the change");
  assert.equal(verdictOf({ tests: ["a"], red: ["a"], green: [] }), "tests did not pass at the commit");
  assert.equal(verdictOf({ tests: ["a"], red: [], green: ["a"], hung: ["t/b.test.ts"] }), "inconclusive: a test run hung", "a hung file might have held the red test");
  assert.equal(verdictOf({ tests: ["a"], red: ["a"], green: ["a"], hung: ["t/b.test.ts"] }), "red-then-green", "another file's red-then-green still counts");
});

const git = (cwd: string, ...a: string[]) => execFileSync("git", ["-c", "user.name=t", "-c", "user.email=t@t", "-c", "commit.gpgsign=false", ...a], { cwd }).toString().trim();
const put = (root: string, files: Record<string, string>) => {
  for (const [p, body] of Object.entries(files)) {
    mkdirSync(dirname(join(root, p)), { recursive: true });
    writeFileSync(join(root, p), body);
  }
};

// @req PRAC-22
test("a fixture repo: failing-first (missing module, and a failed assertion that leaves a timer open), already passing, and no tests; worktrees are cleaned up", async () => {
  const root = realpathSync(mkdtempSync(join(tmpdir(), "wit-tdd-ev-")));
  try {
    git(root, "init", "-q", "-b", "main");
    const commit = (msg: string, files: Record<string, string>) => {
      put(root, files);
      git(root, "add", "-A");
      git(root, "commit", "-q", "-m", msg);
      return git(root, "rev-parse", "--short", "HEAD");
    };
    const base = commit("base", { "package.json": `{"type":"module"}\n`, "src/add.ts": "export const add = (a: number, b: number) => a + b;\n" });
    const first = commit("Multiply, test first", {
      "src/mul.ts": "export const mul = (a: number, b: number) => a * b;\n",
      "test/helpers/num.ts": "export const two = 2;\n",
      "test/mul.test.ts": `import assert from "node:assert/strict";\nimport { test } from "node:test";\nimport { mul } from "../src/mul.ts";\nimport { two } from "./helpers/num.ts";\ntest("doubles", () => assert.equal(mul(two, 3), 6));\n`,
    });
    const after = commit("Add's test, after the fact", {
      "test/add.test.ts": `import assert from "node:assert/strict";\nimport { test } from "node:test";\nimport { add } from "../src/add.ts";\ntest("adds", () => assert.equal(add(1, 2), 3));\n`,
    });
    const docs = commit("Docs only", { "README.md": "# fixture\n" });
    const change = commit("Add takes a third number", {
      "src/add.ts": "export const add = (a: number, b: number, c = 0) => a + b + c;\n",
      "test/add.test.ts": `import assert from "node:assert/strict";\nimport { test } from "node:test";\nimport { add } from "../src/add.ts";\ntest("adds", () => assert.equal(add(1, 2), 3));\ntest("adds three", () => {\n  const open = setInterval(() => {}, 1000);\n  assert.equal(add(1, 2, 3), 6);\n  clearInterval(open);\n});\n`,
    });
    const before = git(root, "worktree", "list");
    const out = await evidence({ repo: root, range: `${base}..HEAD`, setup: join(REPO, "plugins", "wit", "test", "setup.ts"), runLimitMs: 8000 });
    assert.equal(git(root, "worktree", "list"), before, "no worktree left behind");

    const by = new Map(out.map((c) => [c.subject, c]));
    assert.deepEqual(out.map((c) => c.hash), [first, after, docs, change], "oldest first, short hashes");
    const m = by.get("Multiply, test first")!;
    assert.deepEqual([m.verdict, m.tests, m.red, m.green, m.unloaded, m.hung], ["red-then-green", ["test/mul.test.ts > doubles"], ["test/mul.test.ts > doubles"], ["test/mul.test.ts > doubles"], ["test/mul.test.ts"], []]);
    assert.deepEqual(m.added, ["test/mul.test.ts > doubles"]);
    const a = by.get("Add's test, after the fact")!;
    assert.deepEqual([a.verdict, a.red, a.green], ["tests already passed without the change", [], ["test/add.test.ts > adds"]]);
    assert.equal(by.get("Docs only")!.verdict, "no tests");
    const c = by.get("Add takes a third number")!;
    // The failed assertion left its timer running: the file never exits against the parent and is stopped, but the failure it reported first still counts.
    assert.deepEqual([c.verdict, c.tests, c.added, c.red, c.unloaded, c.hung], ["red-then-green", ["test/add.test.ts > adds", "test/add.test.ts > adds three"], ["test/add.test.ts > adds three"], ["test/add.test.ts > adds three"], [], ["test/add.test.ts"]]);

    const md = renderEvidence(out, `${base}..HEAD`);
    assert.equal(md, renderEvidence(out, `${base}..HEAD`), "deterministic");
    assert.match(md, /^# TDD evidence/);
    assert.match(md, new RegExp(`## ${first} Multiply, test first\\n`));
    assert.match(md, /Verdict: red-then-green/);
    assert.match(md, /Verdict: tests already passed without the change/);
    assert.match(md, /Verdict: no tests/);
    assert.match(md, /\| red-then-green \| 2 \|/);
    assert.match(md, /failed to load against the parent: `test\/mul\.test\.ts`/);
    assert.match(md, new RegExp(`\\| ${first} \\| red-then-green \\| 1 of 1 \\| 1 of 1 \\|`), "per-commit row: red of tests, red of added");
    assert.match(md, new RegExp(`\\| ${after} \\| tests already passed without the change \\| 0 of 1 \\| 0 of 1 \\|`));
    assert.match(md, new RegExp(`\\| ${docs} \\| no tests \\| - \\| - \\|`));
    assert.match(md, /Added tests red against the parent, over all commits: 2 of 3\./);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

// @req PRAC-22
test("rendering says how browser specs run, lists those not run without Chrome, and shortens long subjects", () => {
  const c: CommitEvidence = { hash: "abc1234", subject: "x".repeat(200), files: ["t/a.test.ts"], skipped: ["plugins/wit/test/e2e/s.spec.ts"], tests: ["t/a.test.ts > a"], added: [], red: [], green: ["t/a.test.ts > a"], unloaded: [], hung: [], verdict: "tests already passed without the change" };
  const md = renderEvidence([c], "a..b");
  assert.match(md, /## abc1234 x{117}\.\.\.\n/);
  assert.match(md, /Browser specs \(`plugins\/wit\/test\/e2e\/\*\.spec\.ts`\) run in Playwright, only the tests whose body the commit changed, chosen by file and line; a test that fails or times out against the parent is red\./);
  assert.doesNotMatch(md, /\.ui\.ts/);
  assert.match(md, /- Browser specs not run \(no Chrome\): `plugins\/wit\/test\/e2e\/s\.spec\.ts`/);
  assert.match(md, /Tests added: none \(1 changed\)/);
  const hung = renderEvidence([{ ...c, hung: ["t/b.test.ts"], verdict: "inconclusive: a test run hung" }], "a..b");
  assert.match(hung, /- Test files that did not exit within the time limit \(stopped; tests they had not reported are neither red nor green\): `t\/b\.test\.ts`/);
  assert.match(hung, /\| inconclusive: a test run hung \| 1 \|/);
});

// @req PRAC-22
test("the reviewer is told to run the TDD evidence script, and the script is wired into package.json", () => {
  const agent = readFileSync(join(REPO, "plugins", "wit", "agents", "practice-tests.md"), "utf8");
  assert.match(agent, /npm run tdd:evidence -- <range>/);
  assert.match(agent, /PRACTICE-VERDICT \{items\}/);
  const pkg = JSON.parse(readFileSync(join(REPO, "package.json"), "utf8")) as { scripts: Record<string, string> };
  assert.equal(pkg.scripts["tdd:evidence"], "node scripts/tdd-evidence.ts");
  const cli = readFileSync(join(REPO, "scripts", "tdd-evidence.ts"), "utf8");
  assert.match(cli, /import \{ CHROME \} from "\.\.\/plugins\/wit\/test\/e2e\/launch\.ts"/);
  assert.match(cli, /browser: Boolean\(CHROME\)/, "browser specs run when Chrome is there");
});

// @req PRAC-22
test("worktree changes to one repository run one at a time (git can't add two at once), other repositories in parallel, and a failure doesn't block the queue", async () => {
  const running = new Map<string, number>();
  const most = new Map<string, number>();
  let now = 0;
  let peak = 0;
  const tick = () => new Promise((r) => setTimeout(r, 5));
  const task = (key: string, fail = false) =>
    oneAtATime(key, async () => {
      running.set(key, (running.get(key) ?? 0) + 1);
      most.set(key, Math.max(most.get(key) ?? 0, running.get(key)!));
      peak = Math.max(peak, ++now);
      await tick();
      running.set(key, running.get(key)! - 1);
      now--;
      if (fail) throw new Error("git worktree failed (128)");
      return key;
    });
  assert.deepEqual(await Promise.all([task("a"), task("a"), task("b"), task("a"), task("b")]), ["a", "a", "b", "a", "b"]);
  assert.equal(most.get("a"), 1, "never two at once in one repository");
  assert.equal(most.get("b"), 1);
  assert.equal(peak, 2, "two repositories at once");
  await assert.rejects(task("a", true), /128/);
  assert.equal(await task("a"), "a", "the next one still runs after a failure");
});

// @req PRAC-22
test("the browser's launch options and the browser tests' folder live in one module that the Playwright configs, tdd:evidence and the sim bench all use", async () => {
  const launch = await import("./e2e/launch.ts");
  const { LAUNCH } = launch;
  assert.deepEqual(LAUNCH.args, ["--no-first-run", "--no-default-browser-check"]);
  const root = (await import("../../../playwright.config.ts")).default;
  assert.deepEqual(root.use?.launchOptions, LAUNCH);
  assert.equal(root.testDir, launch.E2E_DIR, "the root config's tests are in the shared folder");
  assert.equal(E2E_DIR, launch.E2E_DIR, "tdd:evidence's browser specs are the same folder");
  for (const f of ["playwright.config.ts", "scripts/tdd-evidence-lib.ts"]) assert.doesNotMatch(readFileSync(join(REPO, f), "utf8"), /"plugins\/wit\/test\/e2e"/, `${f} does not spell the folder out`);
  const bench = readFileSync(join(REPO, "plugins", "wit", "test", "sim", "bench.ts"), "utf8");
  assert.match(bench, /chromium\.launch\(LAUNCH\)/, "the bench launches with the shared options");
  assert.doesNotMatch(bench, /--no-first-run/, "and does not repeat them");
});

// @req PRAC-22
test("the new-side lines a zero-context diff touches: added and changed lines, and a deletion as the line it follows", () => {
  const diff = ["diff --git a/x.spec.ts b/x.spec.ts", "--- a/x.spec.ts", "+++ b/x.spec.ts", "@@ -3 +3 @@ x", "-a", "+b", "@@ -9,0 +10,4 @@", "+c", "@@ -20,2 +23,0 @@", "-d", "-e", "@@ -1,2 +0,0 @@", ""].join("\n");
  assert.deepEqual(newLines(diff), [[3, 3], [10, 13], [23, 23], [1, 1]]);
  assert.deepEqual(newLines(""), []);
});

/** A Playwright JSON report (--list) for one spec: a test at line 10, three looped tests sharing line 20 inside a describe, and one at line 30. */
const listed: PwReport = {
  errors: [],
  suites: [{
    title: "x.spec.ts", file: "x.spec.ts", line: 0,
    specs: [{ title: "does it work? (yes)", file: "x.spec.ts", line: 10, tests: [] }],
    suites: [{
      title: "views (all)", file: "x.spec.ts", line: 18,
      specs: ["a", "b", "c"].map((v) => ({ title: `view ${v}: does it open? (and settle)`, file: "x.spec.ts", line: 20, tests: [] })),
    }],
  }, {
    title: "y.spec.ts", file: "y.spec.ts", line: 0,
    specs: [{ title: "last", file: "y.spec.ts", line: 30, tests: [] }, { title: "first", file: "y.spec.ts", line: 5, tests: [] }],
  }],
};
const keysOf = (r: { key: string }[]) => r.map((t) => t.key);

// @req PRAC-22
test("a changed browser spec's tests are chosen by the lines the diff touches: each test's body runs from its line to the line before the next test's", () => {
  const x = "e2e/x.spec.ts", y = "e2e/y.spec.ts";
  const looped = ["e2e/x.spec.ts > views (all) > view a: does it open? (and settle)", "e2e/x.spec.ts > views (all) > view b: does it open? (and settle)", "e2e/x.spec.ts > views (all) > view c: does it open? (and settle)"];
  assert.deepEqual(changedSpecTests(listed, new Map([[x, [[22, 22]]]]), "e2e"), looped.map((key) => ({ key, file: x, line: 20 })), "a looped template: every test on the line, titles with ? and ( kept as they are");
  assert.deepEqual(keysOf(changedSpecTests(listed, new Map([[x, [[15, 19]]]]), "e2e")), ["e2e/x.spec.ts > does it work? (yes)"], "a hunk between two tests belongs to the one above");
  assert.deepEqual(keysOf(changedSpecTests(listed, new Map([[x, [[1, 9]]]]), "e2e")), [], "lines above the first test touch no test");
  assert.deepEqual(keysOf(changedSpecTests(listed, new Map([[x, [[500, 500]]]]), "e2e")), looped, "the last test's body runs to the end of the file");
  assert.deepEqual(keysOf(changedSpecTests(listed, new Map([[x, [[9, 10]]], [y, [[4, 6]]]]), "e2e")), ["e2e/x.spec.ts > does it work? (yes)", "e2e/y.spec.ts > first"], "each file by its own hunks, tests in line order");
  assert.deepEqual(keysOf(changedSpecTests(listed, new Map([[y, [[30, 30]]]]), "e2e")), ["e2e/y.spec.ts > last"]);
  assert.deepEqual(changedSpecTests(listed, new Map(), "e2e"), [], "an unchanged file contributes nothing");
});

/** A one-file report whose tests ended with these Playwright statuses (retries 0, so one result each). */
const ran = (file: string, outcomes: [title: string, status: string, result?: string, duration?: number][]): PwReport => ({
  errors: [],
  suites: [{ title: file, file, line: 0, specs: outcomes.map(([title, status, result, duration = 1000], i) => ({ title, file, line: 10 * (i + 1), tests: [{ status, results: result ? [{ status: result, duration, startTime: new Date(Date.UTC(2026, 0, 1, 0, 0, i)).toISOString() }] : [] }] })) }],
});

// @req PRAC-22
test("a browser run's results: expected passes, a failure or a timeout is red, a skipped test drops out, a spec that did not load is marked", () => {
  const r = specResults(ran("x.spec.ts", [["ok", "expected", "passed"], ["fails", "unexpected", "failed"], ["slow", "unexpected", "timedOut"], ["no chrome", "skipped", "skipped"]]), "e2e", ["e2e/x.spec.ts"]);
  assert.deepEqual([...r.tests], [["e2e/x.spec.ts > ok", true], ["e2e/x.spec.ts > fails", false], ["e2e/x.spec.ts > slow", false]]);
  assert.deepEqual([...r.unloaded], []);
  const broken = specResults({ errors: [{ message: "SyntaxError: The requested module '../../src/x.ts' does not provide an export named 'y'" }], suites: [] }, "e2e", ["e2e/x.spec.ts"]);
  assert.deepEqual([[...broken.tests], [...broken.unloaded]], [[], ["e2e/x.spec.ts"]]);
});

// @req PRAC-22
test("a parent run that fails by timeout counts as red, not as hung; a test the parent never reported is red unless its file was stopped", () => {
  const parent = specResults(ran("x.spec.ts", [["slow", "unexpected", "timedOut"]]), "e2e", ["e2e/x.spec.ts"]);
  const red = redTests(["e2e/x.spec.ts > slow"], { tests: parent.tests, hung: new Set() });
  assert.deepEqual(red, ["e2e/x.spec.ts > slow"]);
  assert.equal(verdictOf({ tests: red, red, green: red, hung: [] }), "red-then-green");
  assert.deepEqual(redTests(["e2e/x.spec.ts > new", "e2e/y.spec.ts > new"], { tests: new Map(), hung: new Set(["e2e/y.spec.ts"]) }), ["e2e/x.spec.ts > new"]);
  assert.deepEqual(redTests(["t/a.test.ts > ok"], { tests: new Map([["t/a.test.ts > ok", true]]), hung: new Set() }), []);
});

// @req PRAC-22
test("a browser spec stopped at its limit is hung: the results it had reported are kept, its file is listed, and the verdict is inconclusive", () => {
  const run = { tests: new Map<string, boolean>(), unloaded: new Set<string>(), hung: new Set<string>() };
  const [x, y] = [`${E2E_DIR}/x.spec.ts`, `${E2E_DIR}/y.spec.ts`];
  absorb(run, x, { report: ran("x.spec.ts", [["done", "expected", "passed"]]), killed: true });
  absorb(run, y, { report: ran("y.spec.ts", [["ok", "expected", "passed"]]), killed: false });
  assert.deepEqual([...run.hung], [x], "only the run that was stopped");
  assert.deepEqual([...run.tests], [[`${x} > done`, true], [`${y} > ok`, true]]);
  assert.deepEqual(redTests([`${x} > never reported`], run), [], "a test a stopped run never reported is not red");
  assert.equal(verdictOf({ tests: [`${x} > never reported`], red: [], green: [`${x} > never reported`], hung: [...run.hung] }), "inconclusive: a test run hung");
});

// @req PRAC-22
test("a browser spec's limit against the parent is 2 × its commit-side time plus, per test, its setup and 30 s, so 10 red tests with a 20 s setup are not reported as hung", () => {
  assert.equal(specLimitMs({ tCommit: 60_000, n: 3, tSetup: 10_000 }), 2 * 60_000 + 3 * 40_000);
  // At the commit: 1 s to start, the first test pays for the worker's 20 s setup, each test takes 5 s.
  const commit = ran("x.spec.ts", Array.from({ length: 10 }, (_, i) => [`t${i}`, "expected", "passed", i === 0 ? 25_000 : 5_000] as [string, string, string, number]));
  const tSetup = setupMs(commit, 71_000);
  assert.equal(tSetup, 26_000, "the time outside the tests, plus the first test (it ran the worker's fixtures)");
  // Against the parent each red test restarts the worker (it re-seeds) and may run until its 30 s action timeout.
  const worst = 10 * (1_000 + 20_000 + 30_000);
  assert.ok(worst <= specLimitMs({ tCommit: 71_000, n: 10, tSetup }), "not hung");
  assert.ok(worst > RUN_LIMIT_MS, "the node:test limit would have called it hung");
  assert.equal(setupMs({ errors: [], suites: [] }, 4_000), 4_000, "nothing ran: all of it is setup");
});

// @req PRAC-22
test("the tdd:evidence Playwright config runs one temporary worktree's specs: its e2e folder and output inside it, no retries, one worker, a JSON report, the shared launch options, and a 2 s expect timeout only against the parent", async () => {
  const wt = join(tmpdir(), "wit-tdd-wt");
  Object.assign(process.env, { WIT_TDD_WORKTREE: wt, WIT_TDD_SIDE: "parent" });
  try {
    const { default: parent, tddConfig } = await import("../../../scripts/tdd-evidence.playwright.config.ts");
    const { LAUNCH } = await import("./e2e/launch.ts");
    const root = (await import("../../../playwright.config.ts")).default;
    assert.equal(parent.testDir, join(wt, "plugins", "wit", "test", "e2e"));
    assert.equal(parent.outputDir, join(wt, "test-results", "tdd-evidence"), "Playwright empties its outputDir on every run: each worktree has its own");
    assert.deepEqual([parent.retries, parent.workers], [0, 1]);
    assert.deepEqual(parent.reporter, [["json", { outputFile: join(wt, "test-results", "tdd-evidence.json") }]]);
    assert.deepEqual(parent.use?.launchOptions, LAUNCH);
    assert.equal(parent.expect?.timeout, 2_000, "against the parent a missing answer fails fast");
    const commit = tddConfig(wt, "commit");
    assert.equal(commit.expect?.timeout, root.expect?.timeout, "at the commit, the usual 20 s: green is never cut short");
    assert.equal(root.expect?.timeout, 20_000);
    assert.deepEqual([commit.timeout, commit.snapshotPathTemplate, commit.testMatch], [root.timeout, root.snapshotPathTemplate, root.testMatch]);
    const env = { ...process.env };
    delete env.WIT_TDD_WORKTREE;
    const alone = spawnSync(process.execPath, ["--input-type=module", "-e", `await import(${JSON.stringify(join(REPO, "scripts", "tdd-evidence.playwright.config.ts"))})`], { env, encoding: "utf8" });
    assert.match(alone.stderr, /WIT_TDD_WORKTREE is not set/, "it never falls back to the main checkout");
  } finally {
    delete process.env.WIT_TDD_WORKTREE;
    delete process.env.WIT_TDD_SIDE;
  }
});

// @req PRAC-22
test("a fixture repo with browser specs: a changed spec runs in Playwright by file and line (a new file, then only the looped tests a commit touched), a node spec elsewhere keeps node --test, and without Chrome the specs are listed as not run", async () => {
  const root = realpathSync(mkdtempSync(join(tmpdir(), "wit-tdd-ev-pw-")));
  try {
    git(root, "init", "-q", "-b", "main");
    const commit = (msg: string, files: Record<string, string>) => {
      put(root, files);
      git(root, "add", "-A");
      git(root, "commit", "-q", "-m", msg);
      return git(root, "rev-parse", "--short", "HEAD");
    };
    const spec = "plugins/wit/test/e2e/mul.spec.ts";
    const head = `import { expect, test } from "@playwright/test";\nimport { mul } from "../../../../src/mul.ts";\n\ntest("doubles? (by two)", () => {\n  expect(mul(2, 3)).toBe(6);\n});\n\ntest("one is neutral", () => {\n  expect(mul(1, 5)).toBe(5);\n});\n`;
    const base = commit("base", { "package.json": `{"type":"module"}\n`, "src/add.ts": "export const add = (a: number, b: number) => a + b;\n" });
    commit("Multiply, with a browser spec first", { "src/mul.ts": "export const mul = (a: number, b: number) => a * b;\n", [spec]: head });
    commit("Multiply takes a third number", {
      "src/mul.ts": "export const mul = (a: number, b: number, c = 1) => a * b * c;\n",
      [spec]: `${head}\nfor (const c of [2, 3]) {\n  test(\`times \${c}? (looped)\`, () => {\n    expect(mul(1, 1, c)).toBe(c);\n  });\n}\n`,
      "test/mul.spec.ts": `import assert from "node:assert/strict";\nimport { test } from "node:test";\nimport { mul } from "../src/mul.ts";\ntest("three numbers", () => assert.equal(mul(1, 2, 3), 6));\n`,
    });
    const opts = { repo: root, range: `${base}..HEAD`, setup: join(REPO, "plugins", "wit", "test", "setup.ts"), nodeModules: join(REPO, "node_modules") };
    const before = git(root, "worktree", "list");
    const [first, looped] = await evidence({ ...opts, browser: true });
    assert.equal(git(root, "worktree", "list"), before, "no worktree left behind");

    const both = [`${spec} > doubles? (by two)`, `${spec} > one is neutral`];
    assert.deepEqual([first!.files, first!.skipped, first!.tests, first!.added, first!.red, first!.green, first!.unloaded, first!.hung, first!.verdict], [[spec], [], both, both, both, both, [spec], [], "red-then-green"], "the module it tests did not exist: the spec did not load against the parent");
    const times = [`${spec} > times 2? (looped)`, `${spec} > times 3? (looped)`];
    const node = "test/mul.spec.ts > three numbers";
    // The lines added above the loop (a blank line and the for) fall in the body of the test above it, which runs too and passes against the parent; "doubles" is untouched and does not run.
    assert.deepEqual([looped!.files, looped!.tests, looped!.added, looped!.red, looped!.green, looped!.unloaded, looped!.hung, looped!.verdict], [[spec, "test/mul.spec.ts"], [`${spec} > one is neutral`, ...times, node], [...times, node], [...times, node], [`${spec} > one is neutral`, ...times, node], [], [], "red-then-green"], "only the touched tests ran (the looped two share one line); the node spec ran under node --test");

    const [noChrome] = await evidence({ ...opts, range: `${base}..${first!.hash}` });
    assert.deepEqual([noChrome!.files, noChrome!.skipped, noChrome!.verdict], [[], [spec], "no tests"], "without a browser, specs are listed and not run");
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});
