// TDD evidence (dev script, scripts/tdd-evidence.ts): each commit's tests run against its parent's code, then at the commit.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { evidence, isTestFile, oneAtATime, isTestSide, leafResults, relativeImports, renderEvidence, verdictOf, type CommitEvidence } from "../../../scripts/tdd-evidence-lib.ts";

const REPO = join(dirname(fileURLToPath(import.meta.url)), "..", "..", "..");

// @req PRAC-22
test("test files and test-side files: tests, helpers and fixtures under a test folder; UI tests are not run", () => {
  for (const p of ["plugins/wit/test/a.test.ts", "src/b.spec.js", "x/c.test.mjs"]) assert.ok(isTestFile(p), p);
  for (const p of ["plugins/wit/test/helpers/scenarios.ts", "plugins/wit/test/ui/smoke.ui.ts", "src/a.ts", "README.md"]) assert.ok(!isTestFile(p), p);
  for (const p of ["plugins/wit/test/helpers/scenarios.ts", "test/fixtures/a.json", "tests/x.ts", "src/__tests__/y.ts", "src/b.spec.js"]) assert.ok(isTestSide(p), p);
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
test("rendering lists UI tests that were not run and shortens long subjects", () => {
  const c: CommitEvidence = { hash: "abc1234", subject: "x".repeat(200), files: ["t/a.test.ts"], skipped: ["t/ui/s.ui.ts"], tests: ["t/a.test.ts > a"], added: [], red: [], green: ["t/a.test.ts > a"], unloaded: [], hung: [], verdict: "tests already passed without the change" };
  const md = renderEvidence([c], "a..b");
  assert.match(md, /## abc1234 x{117}\.\.\.\n/);
  assert.match(md, /not run \(UI\): `t\/ui\/s\.ui\.ts`/);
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
