import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { join, posix, win32 } from "node:path";
import { editKind, isCodeFile, isTestCommand, isTestFile, testRunFailed, writtenByShell, patchedPaths } from "../src/core/code.ts";
import { baseOf, belowProject, checkoutOf, classifyPath, relPath, sessionFile } from "../src/core/paths.ts";

// @req PROD-9
test("code files are source in a programming language; docs and config are not", () => {
  for (const f of ["src/a.ts", "x.py", "Main.java", "lib/x.rb", "a.go", "GildedRose.cs", "app.jsx", "x.rs", "s.kt", "q.php", "m.swift", "c.cpp"]) assert.ok(isCodeFile(f), f);
  for (const f of ["README.md", "package.json", "a.yml", "logo.png", "notes.txt", ".gitignore"]) assert.equal(isCodeFile(f), false, f);
});

// @req PROD-9
test("test files are recognised across languages (shared with git)", () => {
  assert.ok(isTestFile("test/a.test.ts"));
  assert.ok(isTestFile("scanner/test/calibrate.mjs"));
  assert.equal(isTestFile("src/attest.ts"), false);
  for (const f of ["pkg/a_test.go", "spec/cart_spec.rb", "e2e/login.ts", "ui/login.cy.ts", "ui/flow.pw.tsx", "playwright/home.ts", "src/CartSpec.scala", "x.integration.mjs", "lib/__tests__/a.js", "test_x.py"]) assert.ok(isTestFile(f), f);
  for (const f of ["src/spectrum.ts", "src/contest.go", "docs/e2e.md.bak"]) assert.equal(isTestFile(f), false, f);
});

// @req PROD-9
test("a path is classified by its part in the project: folders above the project never decide", () => {
  // Inside the project, and inside a worktree of it: the tail below the project (or the worktree).
  assert.equal(relPath("/home/me/tests/app", "/home/me/tests/app/src/a.ts"), "src/a.ts");
  assert.equal(relPath("/home/me/tests/app", "/home/me/tests/app/.claude/worktrees/w1/src/a.ts"), "src/a.ts");
  assert.equal(relPath("/home/me/tests/app", "/home/me/tests/app/src/tests/x.ts"), "src/tests/x.ts", "a test folder inside the project is kept");
  assert.equal(relPath("/home/me/tests/app", "/home/me/tests/app/e2e/a.spec.ts"), "e2e/a.spec.ts");
  // Outside the project: none of the project's.
  assert.equal(relPath("/home/me/tests/app", "/home/me/tests/other/a.ts"), null);
  assert.equal(relPath("/home/me/tests/app", "/home/me/tests/app"), null, "the project's own folder is no file in it");
  assert.equal(relPath("/home/me/tests/app", "/home/me/tests/app-old/a.ts"), null, "a folder that only starts with the project's name");
  // A relative path is the project's already (git, a report, a shell edit); one that climbs out is not.
  assert.equal(relPath("/r", "src/a.ts"), "src/a.ts");
  assert.equal(relPath(null, "./src/a.ts"), "src/a.ts");
  assert.equal(relPath("/r", "../tests/a.ts"), null);
  assert.equal(relPath(null, ".."), null);
  // With no folder known, only the file's name: no ancestor named tests/ or scratchpad/ is kept.
  assert.equal(relPath(null, "/home/me/tests/app/src/a.ts"), "a.ts");
  assert.equal(relPath(undefined, "/tmp/scratchpad/tests/app/a.test.ts"), "a.test.ts");
  // So a source file under a test-named ancestor is code, and a real test inside the project is a test.
  assert.equal(editKind(relPath("/home/me/tests/app", "/home/me/tests/app/src/a.ts")!), "code");
  assert.equal(editKind(relPath("/home/me/tests/app", "/home/me/tests/app/src/tests/x.ts")!), "test");
  assert.equal(editKind(relPath(null, "/home/me/tests/app/src/a.ts")!), "code");
  // What the rules are given: the path in the project, or the name alone outside it; below the project, else the session's repository.
  assert.deepEqual([classifyPath("/home/me/tests/app", "/home/me/tests/app/test/a.ts"), classifyPath("/home/me/tests/app", "/home/me/tests/b/x.ts")], ["test/a.ts", "x.ts"]);
  assert.deepEqual([baseOf("/r", "/q"), baseOf(null, "/q/.claude/worktrees/w1/sub"), baseOf(null, null), baseOf(undefined, "")], ["/r", "/q", null, null]);
});

// @req PROD-9
test("a shell's home folder (~) is the home folder, so a project under ~/code/tests/ keeps only its own part", () => {
  const app = join(homedir(), "code", "tests", "myapp");
  assert.equal(relPath(app, "~/code/tests/myapp/src/a.ts"), "src/a.ts");
  assert.equal(editKind(relPath(app, "~/code/tests/myapp/src/a.ts")!), "code");
  assert.equal(relPath(null, "~/code/tests/myapp/src/a.ts"), "a.ts", "no folder known: its name alone");
  assert.equal(relPath(app, "~/elsewhere/a.ts"), null, "outside the project");
  assert.equal(relPath(app, "~"), null, "the home folder itself is no file in the project");
  assert.equal(relPath(app, "~x/a.ts"), "~x/a.ts", "another user's home is not expanded: a relative name");
});

// @req PROD-9
test("a file a session's tool call names is taken from the folder the call ran in", () => {
  assert.equal(sessionFile("/p/web", "../src/a.ts"), "/p/src/a.ts");
  assert.equal(sessionFile("/p/web", "src/a.ts"), "/p/web/src/a.ts");
  assert.equal(sessionFile("/p/web", "/p/test/a.ts"), "/p/test/a.ts", "an absolute path as it is");
  assert.equal(sessionFile("/p/web", "~/a.ts"), join(homedir(), "a.ts"), "the home folder first");
  assert.deepEqual([sessionFile(null, "../src/a.ts"), sessionFile(undefined, "src/a.ts")], ["../src/a.ts", "src/a.ts"], "no folder known: as written");
  assert.equal(sessionFile("C:\\p\\web", "..\\src\\a.ts", win32), "C:\\p\\src\\a.ts");
});

// @req PROD-9
test("a session in a subfolder of its checkout takes paths below the checkout, found once by its .git", () => {
  const top = realpathSync(mkdtempSync(join(tmpdir(), "wit-checkout-")));
  try {
    mkdirSync(join(top, ".git"));
    mkdirSync(join(top, "src", "deep"), { recursive: true });
    assert.equal(checkoutOf(join(top, "src", "deep")), top);
    assert.equal(baseOf(null, join(top, "src")), top);
    assert.equal(classifyPath(baseOf(null, join(top, "src")), join(top, "test", "helpers.ts")), "test/helpers.ts");
    assert.equal(checkoutOf(join(top, ".claude", "worktrees", "w1", "sub")), top, "a worktree's folder counts as its repository");
    rmSync(join(top, ".git"), { recursive: true });
    assert.equal(checkoutOf(join(top, "src", "deep")), top, "looked up once per folder");
    assert.equal(checkoutOf(join(top, "lib")), join(top, "lib"), "with no checkout above it: the folder itself");
    assert.equal(checkoutOf("/q/.claude/worktrees/w1/sub"), "/q", "or the repository of its worktree");
  } finally {
    rmSync(top, { recursive: true, force: true });
  }
});

// @req PROD-9
test("a home folder that is a checkout (dotfiles) is not a project's checkout: the walk stops below it", () => {
  const home = realpathSync(mkdtempSync(join(tmpdir(), "wit-home-")));
  const was = process.env.HOME;
  process.env.HOME = home;
  try {
    mkdirSync(join(home, ".git"));
    mkdirSync(join(home, "code", "tests", "myapp", "src"), { recursive: true });
    mkdirSync(join(home, "code", "r", ".git"), { recursive: true });
    const app = join(home, "code", "tests", "myapp");
    assert.equal(checkoutOf(join(app, "src")), join(app, "src"), "no checkout below home: the folder itself");
    assert.equal(classifyPath(baseOf(null, app), join(app, "src", "a.ts")), "src/a.ts");
    assert.equal(checkoutOf(join(home, "code", "r", "lib")), join(home, "code", "r"), "a checkout below home is still found");
    assert.equal(checkoutOf(home), home, "home itself");
  } finally {
    process.env.HOME = was;
    rmSync(home, { recursive: true, force: true });
  }
});

// @req PROD-9
test("the project-path rule holds on Windows: drive letters and backslashes, a worktree, another drive", () => {
  assert.equal(relPath("C:\\p", "C:\\p\\src\\a.ts", win32), "src/a.ts");
  assert.equal(relPath("C:\\p", "C:\\p\\.claude\\worktrees\\w1\\test\\a.test.ts", win32), "test/a.test.ts");
  assert.equal(relPath("C:\\p", "C:/p/.claude/worktrees/e2e/src/a.ts", win32), "src/a.ts", "a worktree written with forward slashes");
  assert.equal(relPath("/r", "/r/x/../.claude/worktrees/e2e/src/a.ts", posix), "src/a.ts", "or with a .. in it");
  assert.equal(relPath("C:\\p", "C:\\q\\a.ts", win32), null);
  assert.equal(relPath("C:\\p", "D:\\p\\a.ts", win32), null, "another drive is outside");
  assert.equal(relPath("C:\\p", "src\\a.ts", win32), "src/a.ts");
  assert.equal(relPath("C:\\p", "..\\a.ts", win32), null);
  assert.equal(relPath(null, "C:\\tests\\app\\a.ts", win32), "a.ts");
  // One rule below the project, shared with the test reports (testreports.ts rel).
  assert.equal(belowProject("C:\\p", "C:\\p\\src\\a.ts", win32), "src/a.ts");
  assert.equal(belowProject("/r", "/r/.claude/worktrees/w/src/a.ts", posix), "src/a.ts");
  assert.equal(belowProject("/r", "/q/a.ts"), "../q/a.ts");
});

// @req PROD-9
test("what a test file is has one home: no other module keeps its own rule", () => {
  const src = join(import.meta.dirname, "..", "src");
  const rule = /\bconst TEST_(FILE|DIR|PATH)\b|\[\._-\]\(test\|spec\)/;
  const others = readdirSync(src, { recursive: true, encoding: "utf8" }).filter((f) => f.endsWith(".ts") && f !== join("core", "code.ts"));
  for (const f of others) assert.doesNotMatch(readFileSync(join(src, f), "utf8"), rule, `${f} has its own test-file rule; use isTestFile from core/code.ts`);
});

// @req PROD-9
test("test commands are recognised for common runners", () => {
  for (const c of ["npm test", "npm run test -- --watch=false", "pnpm test", "yarn test", "npx vitest run", "jest src", "pytest -q", "python -m pytest", "python3 -m unittest", "go test ./...", "cargo test", "dotnet test", "mvn -q test", "./gradlew test", "node --test scanner/test/", "cd app && node --disable-warning=X --test 'test/**/*.test.ts'", "bundle exec rspec", "mix test", "npm run test:verbose 2>&1 | tail"]) {
    assert.ok(isTestCommand(c), c);
  }
  for (const c of ["git status", "npm install", "grep -n test src/a.ts", "cat test/a.ts", "ls test", "node scripts/build.js", "echo testing"]) assert.equal(isTestCommand(c), false, c);
});

// @req PROD-9
test("a test run failed when the command errored or its output reports failures", () => {
  assert.equal(testRunFailed("anything", true), true);
  assert.equal(testRunFailed("Tests: 2 failed, 10 passed", false), true);
  assert.equal(testRunFailed("ℹ pass 4\nℹ fail 1", false), true);
  assert.equal(testRunFailed("FAILED tests/test_x.py::test_a", false), true);
  assert.equal(testRunFailed("✖ test/unit/a.test.ts (12ms)", false), true);
  assert.equal(testRunFailed("Tests: 12 passed\n0 failed", false), false);
  assert.equal(testRunFailed("ℹ pass 90\nℹ fail 0", false), false);
  assert.equal(testRunFailed("ok  \tpkg/x\t0.2s", false), false);
});

// @req PROD-9
test("files written from the shell are found: heredocs, tee, sed -i", () => {
  assert.deepEqual(writtenByShell("cat > src/a.ts <<'EOF'\nx\nEOF"), ["src/a.ts"]);
  assert.deepEqual(writtenByShell("cat >> test/b.test.ts << EOF\nx\nEOF"), ["test/b.test.ts"]);
  assert.deepEqual(writtenByShell("echo hi | tee -a logs/out.txt"), ["logs/out.txt"]);
  assert.deepEqual(writtenByShell("sed -i '' 's/a/b/' src/x.ts && sed -i 's/c/d/' src/y.py"), ["src/x.ts", "src/y.py"]);
  assert.deepEqual(writtenByShell("python3 - <<'E'\np='src/m.ts'\ns=open(p).read()\nopen(p,'w').write(s)\nE"), ["src/m.ts"]);
  assert.deepEqual(writtenByShell("git status && ls -la"), []);
  assert.deepEqual(writtenByShell("npm test 2>&1 > /dev/null"), []);
});

// @req PROD-9
test("an apply_patch body names the files it adds and updates, under their new name when moved", () => {
  const patch = [
    "*** Begin Patch",
    "*** Add File: test/cart.test.ts",
    "+import { test } from 'node:test';",
    "*** Update File: src/cart.ts",
    "@@ export function total",
    "-  return 0;",
    "+  return items.length;",
    "*** Update File: src/old-name.ts",
    "*** Move to: src/new-name.ts",
    "*** Delete File: src/unused.ts",
    "*** Update File: src/cart.ts",
    "*** End Patch",
  ].join("\n");
  assert.deepEqual(patchedPaths(patch), ["test/cart.test.ts", "src/cart.ts", "src/new-name.ts"]);
  assert.deepEqual(patchedPaths("*** Update File: a.ts\n*** Update File: b.ts\n*** Update File: a.ts\n*** Move to: c.ts"), ["a.ts", "b.ts", "c.ts"], "a move renames only the file it follows");
  assert.deepEqual(patchedPaths("not a patch"), []);
});

// @req PROD-9
test("an edit is to a test, to source code, or to something else", () => {
  assert.deepEqual(["src/a.test.ts", "e2e/login.ts", "src/a.ts", "README.md"].map(editKind), ["test", "test", "code", "other"]);
});
