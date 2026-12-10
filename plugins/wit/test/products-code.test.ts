import { test } from "node:test";
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { editKind, isCodeFile, isTestCommand, isTestFile, testRunFailed, writtenByShell, patchedPaths } from "../src/core/code.ts";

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
