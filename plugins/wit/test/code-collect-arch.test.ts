// The code scan collector's imports and symbols (ARCH-4): written in the same incremental pass and transaction
// as the per-file figures, resolved against the whole tracked-file list, dropped with their file, re-resolved
// when the set of files changes, and read again once when the scan version goes up.
import assert from "node:assert/strict";
import { test } from "node:test";
import { blobHash, type CodeSource, SCAN_VERSION, scanCode, tsPathsOf } from "../src/collect/codescan.ts";
import { goModulePath } from "../src/collect/testreports.ts";
import { getMeta, openStore, setMeta } from "../src/core/store.ts";

type Content = string | null;
/** An in-memory project (as in code-collect.test.ts): its files and a read log. */
function fake(files: Record<string, Content>) {
  const reads: string[] = [];
  const source: CodeSource = {
    list: () => Object.keys(files).map((path) => ({ path, blob: files[path] == null ? "dead" : blobHash(Buffer.from(files[path]!)) })),
    read: (path, max) => {
      reads.push(path);
      const c = files[path];
      if (c == null) return null;
      const bytes = Buffer.from(c);
      return bytes.length > max ? { size: bytes.length, bytes: null } : { size: bytes.length, bytes };
    },
  };
  return { source, reads, files };
}
type DB = ReturnType<typeof openStore>;
const rowsOf = (db: DB, sql: string) => db.prepare(sql).all().map((r) => ({ ...r })) as Record<string, unknown>[];
const imports = (db: DB) => rowsOf(db, "select path, line, spec, kind, target, external from code_imports order by path, line, spec");
const symbols = (db: DB) => rowsOf(db, "select path, line, name, kind, exported from code_symbols order by path, line, name");
const none = () => false;
const run = (db: DB, source: CodeSource, extra: Parameters<typeof scanCode>[2] = {}) => scanCode(db, "/nowhere", { source, now: () => 1, generated: none, ...extra });

// @req ARCH-4
test("a scan stores each file's imports, resolved against every tracked file and the project's config, and its symbols", () => {
  const db = openStore(":memory:");
  const { source } = fake({
    "tsconfig.json": '{\n  // comments and trailing commas are fine\n  "compilerOptions": { "baseUrl": ".", "paths": { "@lib/*": ["src/lib/*"], }, },\n}\n',
    "go.mod": "module example.com/app\n\ngo 1.22\n",
    "src/a.ts": 'import { b } from "./b.js";\nimport "./style.css";\nimport x from "@lib/x";\nimport React from "react";\nimport gone from "./gone";\nexport class A {}\nexport function f() {}\n',
    "src/b.ts": "export interface B {}\n",
    "src/style.css": "a {}",
    "src/lib/x.ts": "export type X = 1;\n",
    "src/pkg/__init__.py": "",
    "src/pkg/m.py": "from . import other\nimport pkg.m\nimport requests\nclass M:\n    pass\n",
    "cmd/main.go": 'package main\nimport (\n\t"fmt"\n\t"example.com/app/internal/db"\n)\ntype Server struct{}\n',
    "internal/db/db.go": "package db\n",
  });
  const r = run(db, source);
  assert.equal(r.scanned, 7);
  assert.deepEqual(imports(db), [
    { path: "cmd/main.go", line: 3, spec: "fmt", kind: "static", target: "fmt", external: 1 },
    { path: "cmd/main.go", line: 4, spec: "example.com/app/internal/db", kind: "static", target: "internal/db/db.go", external: 0 },
    { path: "src/a.ts", line: 1, spec: "./b.js", kind: "static", target: "src/b.ts", external: 0 },
    { path: "src/a.ts", line: 2, spec: "./style.css", kind: "static", target: "src/style.css", external: 0 }, // a tracked file Wit does not scan
    { path: "src/a.ts", line: 3, spec: "@lib/x", kind: "static", target: "src/lib/x.ts", external: 0 },
    { path: "src/a.ts", line: 4, spec: "react", kind: "static", target: "react", external: 1 },
    { path: "src/a.ts", line: 5, spec: "./gone", kind: "static", target: null, external: 0 },
    { path: "src/pkg/m.py", line: 1, spec: ".", kind: "static", target: "src/pkg/__init__.py", external: 0 },
    { path: "src/pkg/m.py", line: 2, spec: "pkg.m", kind: "static", target: "src/pkg/m.py", external: 0 }, // src/ is a source root
    { path: "src/pkg/m.py", line: 3, spec: "requests", kind: "static", target: "requests", external: 1 },
  ]);
  assert.deepEqual(symbols(db), [
    { path: "cmd/main.go", line: 6, name: "Server", kind: "struct", exported: 1 },
    { path: "src/a.ts", line: 6, name: "A", kind: "class", exported: 1 },
    { path: "src/a.ts", line: 7, name: "f", kind: "function", exported: 1 },
    { path: "src/b.ts", line: 1, name: "B", kind: "interface", exported: 1 },
    { path: "src/lib/x.ts", line: 1, name: "X", kind: "type", exported: 1 },
    { path: "src/pkg/m.py", line: 4, name: "M", kind: "class", exported: 1 },
  ]);
  assert.equal(getMeta(db, "code_scan_version"), String(SCAN_VERSION));
});

// @req ARCH-4
test("a changed file's imports and symbols are replaced, a deleted or newly skipped file's go, an unchanged file is not read", () => {
  const db = openStore(":memory:");
  const f = fake({ "a.ts": 'import "./b";\nexport class A {}\n', "b.ts": 'import "./a";\nclass B {}\n', "c.ts": 'import "./a";\nclass C {}\n' });
  run(db, f.source);
  assert.equal(imports(db).length, 3);
  f.files["a.ts"] = 'import "./c"; import "./c";\nexport class A2 {}\n'; // the same import twice on a line is stored once
  delete f.files["b.ts"];
  f.files["c.ts"] = `${"x".repeat(100)}\n`;
  f.reads.length = 0;
  run(db, f.source, { maxBytes: 60 });
  assert.deepEqual(f.reads, ["a.ts", "c.ts"]);
  assert.deepEqual(imports(db), [{ path: "a.ts", line: 1, spec: "./c", kind: "static", target: "c.ts", external: 0 }]); // c.ts is skipped, still tracked
  assert.deepEqual(symbols(db), [{ path: "a.ts", line: 2, name: "A2", kind: "class", exported: 1 }]);
});

// @req ARCH-4
test("imports are re-resolved when the set of tracked files or the project's config changes, without reading unchanged files", () => {
  const db = openStore(":memory:");
  const f = fake({ "src/a.ts": 'import { b } from "./b";\nimport "@x/y";\n', "README.md": "#" });
  run(db, f.source);
  const target = () => imports(db).map((r) => [r.spec, r.target, r.external]);
  assert.deepEqual(target(), [["./b", null, 0], ["@x/y", "@x/y", 1]]);
  f.files["src/b.ts"] = "export const b = 1;\n"; // the target appears; a.ts is unchanged
  f.reads.length = 0;
  run(db, f.source);
  assert.deepEqual(f.reads, ["src/b.ts"]);
  assert.deepEqual(target(), [["./b", "src/b.ts", 0], ["@x/y", "@x/y", 1]]);
  f.files["tsconfig.json"] = '{ "compilerOptions": { "paths": { "@x/*": ["src/*"] } } }';
  f.files["src/y.ts"] = "";
  run(db, f.source);
  assert.deepEqual(target(), [["./b", "src/b.ts", 0], ["@x/y", "src/y.ts", 0]]);
  delete f.files["src/b.ts"];
  run(db, f.source);
  assert.deepEqual(target(), [["./b", null, 0], ["@x/y", "src/y.ts", 0]]);
  // A file that is not code, added or removed, changes the set too.
  f.files["src/b.json"] = "{}";
  db.exec("update code_imports set target = 'stale'");
  run(db, f.source);
  assert.deepEqual(target(), [["./b", null, 0], ["@x/y", "src/y.ts", 0]]);
  // Nothing changed: nothing is re-resolved (the stale value stays, so the pass did not run).
  db.exec("update code_imports set target = 'stale'");
  run(db, f.source);
  assert.deepEqual(target(), [["./b", "stale", 0], ["@x/y", "stale", 0]]);
});

// @req ARCH-4
test("a store scanned before imports existed is read again once: the scan version clears the cached figures, then the budget carries on", () => {
  const db = openStore(":memory:");
  const files: Record<string, string> = {};
  for (let i = 0; i < 6; i++) files[`f${i}.ts`] = `import "./f${(i + 1) % 6}";\nexport class C${i} {}\n`;
  const f = fake(files);
  run(db, f.source);
  // What an older Wit left: figures but no imports or symbols, and no scan version.
  db.exec("delete from code_imports; delete from code_symbols; delete from meta where key = 'code_scan_version'");
  let t = 0;
  const clock = () => (t += 10);
  const a = run(db, f.source, { now: clock, budgetMs: 25 });
  assert.ok(a.scanned >= 1 && a.pending > 0, JSON.stringify(a));
  assert.equal(a.cached, 0, "every file is read again");
  assert.equal(getMeta(db, "code_scan_version"), String(SCAN_VERSION));
  // The next run is not cleared again: what the first read stays cached, the rest carries on.
  const b = run(db, f.source, { now: clock, budgetMs: 1e9 });
  assert.deepEqual([b.cached, b.scanned, b.pending], [a.scanned, a.pending, 0]);
  assert.equal(imports(db).length, 6);
  assert.equal(symbols(db).length, 6);
  assert.ok(imports(db).every((r) => r.target !== null), "the imports of the files read first resolve to files read later");
  // An older version number clears too; the current one does not.
  setMeta(db, "code_scan_version", String(SCAN_VERSION - 1));
  assert.equal(run(db, f.source).scanned, 6);
  assert.equal(run(db, f.source).cached, 6);
});

// @req ARCH-4
test("imports and symbols are written in the scan's one transaction: a failing store undoes them with the figures", () => {
  const db = openStore(":memory:");
  const broken: CodeSource = {
    list: () => [{ path: "a.ts", blob: "1" }],
    read: () => (db.exec("drop table code_symbols"), { size: 20, bytes: Buffer.from('import "./x";\nclass A {}\n') }),
  };
  assert.throws(() => scanCode(db, "/x", { source: broken, now: () => 0, generated: none }), /code_symbols/);
  assert.equal(rowsOf(db, "select count(*) as n from code_files")[0]!.n, 0);
  assert.equal(rowsOf(db, "select count(*) as n from code_imports")[0]!.n, 0);
});

// @req ARCH-4
test("the config the resolver needs: tsconfig baseUrl and paths (comments, trailing commas, bad files), and go.mod's module", () => {
  assert.deepEqual(tsPathsOf('{ "compilerOptions": { "baseUrl": "./src", "paths": { "a/*": ["x/*", 3], "b": "no" } } }'), { baseUrl: "src", paths: { "a/*": ["x/*"] } });
  assert.deepEqual(tsPathsOf('{ /* block */ "compilerOptions": { "baseUrl": "." } // line\n}'), { baseUrl: "", paths: {} });
  assert.deepEqual(tsPathsOf('{ "compilerOptions": { "paths": { "@/*": ["./*"] } } }'), { baseUrl: "", paths: { "@/*": ["./*"] } });
  assert.deepEqual(tsPathsOf('{ "compilerOptions": { "baseUrl": "a//b", "x": "// not a comment, \\"quoted\\" /* nor this */" } }'), { baseUrl: "a/b", paths: {} });
  for (const bad of ["", "{", "[]", "null", '{ "compilerOptions": { "baseUrl": "x" } /* never closed', '{ "compilerOptions": 1 }', '{ "compilerOptions": {} }', '{ "compilerOptions": { "baseUrl": 1 } }', '{ "compilerOptions": { "baseUrl": "../up" } }', '{ "compilerOptions": { "paths": [] } }'])
    assert.equal(tsPathsOf(bad), null, bad);
  assert.equal(goModulePath("module example.com/m\n"), "example.com/m");
  assert.equal(goModulePath("// x\nmodule   a/b // comment\n"), "a/b");
  assert.equal(goModulePath("go 1.22\n"), null);
  // An unreadable or oversized config is no config.
  const db = openStore(":memory:");
  const f = fake({ "tsconfig.json": null, "go.mod": null, "a.go": 'package a\nimport "x.com/m/b"\n', "b/b.go": "package b\n" });
  run(db, f.source);
  assert.deepEqual(imports(db).map((r) => [r.target, r.external]), [["x.com/m/b", 1]]);
});
