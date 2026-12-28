// The code scan collector (CODE-5): lists tracked files, scans changed blobs into the store, incremental,
// bounded in time, resumable and never throwing. Unit tests inject the file list, the reader and the clock;
// one test drives a real throwaway git repository.
import assert from "node:assert/strict";
import fs, { mkdirSync, symlinkSync, unlinkSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { syncBuiltinESMExports } from "node:module";
import { mock, test } from "node:test";
import { scanSource } from "../src/analyze/code/scan.ts";
import { excludedPath } from "../src/analyze/code/universe.ts";
import { blobHash, type CodeSource, gitSource, SCAN_VERSION, scanCode } from "../src/collect/codescan.ts";
import { getMeta, openStore, setMeta } from "../src/core/store.ts";
import { runGit } from "../src/collect/gitrun.ts";
import { Repo, tmp } from "./sdlc-helpers.ts";

type Content = string | Buffer | null;

/** An in-memory project: its files, their blobs (null = the working copy differs from the index), and a read log. */
function fake(files: Record<string, Content>, blobs: Record<string, string | null> = {}) {
  const reads: string[] = [];
  const source: CodeSource = {
    list: () => Object.keys(files).map((path) => ({ path, blob: path in blobs ? blobs[path]! : files[path] == null ? "dead" : blobHash(Buffer.from(files[path]!)) })),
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

const rowsOf = (db: ReturnType<typeof openStore>, sql: string, ...args: (string | number)[]) => db.prepare(sql).all(...args).map((r) => ({ ...r })) as Record<string, unknown>[];
const none = () => false;
const SRC = "export function f(a, b) {\n  if (a && b) return 1;\n  for (const x of a) { if (x) return 2; }\n  return 3;\n}\nconst g = () => 1;\n";

// @req CODE-5
test("a first scan stores per-file and per-function figures, tags tests, skips what it should with a reason, and stores no source text", () => {
  const db = openStore(":memory:");
  const { source } = fake({
    "src/a.ts": `${SRC}// SECRET_COMMENT_42\nconst s = "SECRET_STRING_42";\n`,
    "src/a.test.ts": 'test("x", () => { if (1) {} });\n',
    "README.md": "# not code",
    "node_modules/lib/index.js": SRC,
    "vendor/x.go": "package x\nfunc F() {}\n",
    "plugins/wit/dist/a.js": SRC,
    "web/app.min.js": SRC,
    "gen/types.ts": SRC,
    "big.ts": "x".repeat(2000),
    "bin.c": Buffer.from([1, 0, 2, 0]),
    "mini.js": `${"var a=1;".repeat(200)}\n`,
    "gone.py": null,
    "lib.test.js": "y".repeat(2000),
  });
  const r = scanCode(db, "/nowhere", { source, now: () => 1000, maxBytes: 1800, generated: (p) => p.startsWith("gen/") });
  assert.deepEqual(r, { listed: 12, scanned: 2, skipped: 10, cached: 0, removed: 0, pending: 0, complete: true });
  const files = rowsOf(db, "select path, language, is_test, nloc, functions, max_cyclomatic, mean_cyclomatic, max_cognitive, max_nesting, skipped, scanned_at from code_files order by path");
  const by = new Map(files.map((f) => [f.path, f]));
  assert.ok(!by.has("README.md"), "a language Wit does not analyse is left out");
  assert.deepEqual(by.get("src/a.ts"), { path: "src/a.ts", language: "typescript", is_test: 0, nloc: 7, functions: 2, max_cyclomatic: 5, mean_cyclomatic: 3, max_cognitive: 5, max_nesting: 1, skipped: null, scanned_at: 1000 });
  assert.equal(by.get("src/a.test.ts")!.is_test, 1);
  assert.equal(by.get("lib.test.js")!.is_test, 1, "a skipped test file is still tagged");
  const reasons = Object.fromEntries(files.filter((f) => f.skipped).map((f) => [f.path, f.skipped]));
  assert.deepEqual(reasons, {
    "big.ts": "large", "bin.c": "binary", "gen/types.ts": "excluded", "gone.py": "unreadable", "lib.test.js": "large", "mini.js": "minified",
    "node_modules/lib/index.js": "excluded", "plugins/wit/dist/a.js": "excluded", "vendor/x.go": "excluded", "web/app.min.js": "excluded",
  });
  for (const f of files.filter((x) => x.skipped)) assert.equal(f.functions, 0, `${f.path} has no figures`);
  assert.deepEqual(rowsOf(db, "select name, start_line, end_line, nloc, params, cyclomatic, cognitive, nesting from code_functions where path = 'src/a.ts' order by idx"), [
    { name: "f", start_line: 1, end_line: 5, nloc: 5, params: 2, cyclomatic: 5, cognitive: 5, nesting: 1 },
    { name: "g", start_line: 6, end_line: 6, nloc: 1, params: 0, cyclomatic: 1, cognitive: 0, nesting: 0 },
  ]);
  // Privacy: names and counts only, never the text.
  const dump = JSON.stringify([...rowsOf(db, "select * from code_files"), ...rowsOf(db, "select * from code_functions")]);
  assert.doesNotMatch(dump, /SECRET_|return 3/);
  assert.deepEqual(JSON.parse(getMeta(db, "code.scan")!), { at: 1000, pending: 0, listed: 12 });
});

// @req CODE-5
test("the path rules: vendored, built, generated, minified and lockfile paths are excluded; tests are not", () => {
  for (const p of ["node_modules/a.js", "a/vendor/b.go", "third_party/x.c", "dist/a.js", "pkg/build/a.js", "target/a.rs", "out/a.js", "coverage/a.js", ".venv/x.py", "Pods/a.cpp", "a.min.js", "a-min.js", "a.bundle.js", "x_pb2.py", "a.pb.go", "a/__generated__/x.ts", "yarn.lock"])
    assert.ok(excludedPath(p), p);
  for (const p of ["src/a.ts", "test/a.test.ts", "src/distance.ts", "builder/a.go", "src/vendored.ts", "plugins/wit/src/x.ts"]) assert.equal(excludedPath(p), false, p);
});

// @req CODE-5
test("a rescan reads only what changed: same blob is a cache hit, a new blob is rescanned, a removed file's rows go", () => {
  const db = openStore(":memory:");
  const f = fake({ "a.ts": SRC, "b.ts": "function b() {}\n", "c.py": "def c():\n    pass\n" });
  assert.equal(scanCode(db, "/x", { source: f.source, now: () => 1, generated: none }).scanned, 3);
  f.reads.length = 0;
  assert.deepEqual(scanCode(db, "/x", { source: f.source, now: () => 2, generated: none }), { listed: 3, scanned: 0, skipped: 0, cached: 3, removed: 0, pending: 0, complete: true });
  assert.deepEqual(f.reads, [], "nothing is read when no blob changed");
  f.files["b.ts"] = "function b(x) { return x ? 1 : 2; }\n";
  delete f.files["c.py"];
  const r = scanCode(db, "/x", { source: f.source, now: () => 3, generated: none });
  assert.deepEqual(r, { listed: 2, scanned: 1, skipped: 0, cached: 1, removed: 1, pending: 0, complete: true });
  assert.deepEqual(f.reads, ["b.ts"]);
  assert.deepEqual(rowsOf(db, "select path, max_cyclomatic, scanned_at from code_files order by path"), [
    { path: "a.ts", max_cyclomatic: 5, scanned_at: 1 },
    { path: "b.ts", max_cyclomatic: 2, scanned_at: 3 },
  ]);
  assert.deepEqual(rowsOf(db, "select path, count(*) as n from code_functions group by path order by path"), [{ path: "a.ts", n: 2 }, { path: "b.ts", n: 1 }]);
  // A skipped file is cached too: the same large blob is not read again.
  const big = fake({ "big.ts": "x".repeat(50) });
  scanCode(db, "/x", { source: big.source, now: () => 4, maxBytes: 10, generated: none });
  big.reads.length = 0;
  assert.equal(scanCode(db, "/x", { source: big.source, now: () => 5, maxBytes: 10, generated: none }).cached, 1);
  assert.deepEqual(big.reads, []);
});

// @req CODE-5
test("a working copy that differs from the index is hashed after reading; an unchanged hash is not rescanned", () => {
  const db = openStore(":memory:");
  const f = fake({ "a.ts": SRC }, { "a.ts": null });
  assert.equal(scanCode(db, "/x", { source: f.source, now: () => 1, generated: none }).scanned, 1);
  const stored = rowsOf(db, "select blob from code_files")[0]!.blob;
  assert.equal(stored, blobHash(Buffer.from(SRC)));
  // git's own blob id for the same bytes
  assert.equal(blobHash(Buffer.from("hello\n")), "ce013625030ba8dba906f756967f9e9ca394464a");
  const r = scanCode(db, "/x", { source: f.source, now: () => 2, generated: none });
  assert.deepEqual([r.scanned, r.cached], [0, 1]);
  assert.equal(rowsOf(db, "select scanned_at from code_files")[0]!.scanned_at, 1, "not rewritten");
});

// @req CODE-5
test("each run stops at its time budget (after at least one file) and the next run resumes where it stopped; the file cap skips the rest", () => {
  const db = openStore(":memory:");
  const files: Record<string, string> = {};
  for (let i = 0; i < 6; i++) files[`f${i}.ts`] = `function f${i}() { return ${i}; }\n`;
  const f = fake(files);
  let t = 0;
  // Every read of the clock moves it 10 ms; a 25 ms budget fits a few files per run.
  const clock = () => (t += 10);
  const a = scanCode(db, "/x", { source: f.source, now: clock, budgetMs: 25, generated: none });
  assert.ok(a.scanned >= 1 && a.pending > 0 && !a.complete, JSON.stringify(a));
  assert.equal(a.scanned + a.pending, 6);
  assert.equal(JSON.parse(getMeta(db, "code.scan")!).pending, a.pending);
  // A zero budget still makes progress: one file per run.
  const b = scanCode(db, "/x", { source: f.source, now: clock, budgetMs: 0, generated: none });
  assert.deepEqual([b.scanned, b.cached, b.pending], [1, a.scanned, a.pending - 1]);
  let runs = 0;
  while (!scanCode(db, "/x", { source: f.source, now: clock, budgetMs: 25, generated: none }).complete) runs++;
  assert.ok(runs < 6);
  assert.deepEqual(rowsOf(db, "select path from code_files where skipped is null order by path").map((r) => r.path), Object.keys(files));
  // The cap: files past it (in path order) are skipped, not read.
  const db2 = openStore(":memory:");
  const g = fake(files);
  const c = scanCode(db2, "/x", { source: g.source, now: () => 0, maxFiles: 4, generated: none });
  assert.deepEqual([c.scanned, c.skipped], [4, 2]);
  assert.deepEqual(rowsOf(db2, "select path from code_files where skipped = 'cap' order by path").map((r) => r.path), ["f4.ts", "f5.ts"]);
  assert.ok(!g.reads.includes("f5.ts"));
  // Skipped by a rule that has not changed: left as it is on the next run.
  assert.equal(scanCode(db2, "/x", { source: g.source, now: () => 0, maxFiles: 4, generated: none }).cached, 6);
});

// @req CODE-5
test("never throws on a file: a scanner that throws marks the file, a scanner with no answer skips it, no repository stores nothing, a failing store rolls back", () => {
  const db = openStore(":memory:");
  const f = fake({ "a.ts": SRC, "b.ts": SRC, "c.ts": SRC });
  const r = scanCode(db, "/x", {
    source: f.source,
    now: () => 0,
    generated: none,
    scan: (p) => {
      if (p === "a.ts") throw new Error("boom");
      return p === "b.ts" ? null : { language: "typescript", nloc: 0, functions: [], imports: [], symbols: [], fingerprints: [], classes: [], asserts: 0, approximate: true };
    },
  });
  assert.deepEqual([r.scanned, r.skipped], [1, 2]);
  assert.deepEqual(rowsOf(db, "select path, skipped, functions, max_cyclomatic, mean_cyclomatic from code_files order by path"), [
    { path: "a.ts", skipped: "error", functions: 0, max_cyclomatic: null, mean_cyclomatic: null },
    { path: "b.ts", skipped: "error", functions: 0, max_cyclomatic: null, mean_cyclomatic: null },
    { path: "c.ts", skipped: null, functions: 0, max_cyclomatic: null, mean_cyclomatic: null },
  ]);
  const empty = openStore(":memory:");
  assert.deepEqual(scanCode(empty, "/x", { source: { list: () => null, read: () => null }, now: () => 0 }), { listed: 0, scanned: 0, skipped: 0, cached: 0, removed: 0, pending: 0, complete: true });
  assert.equal(getMeta(empty, "code.scan"), null);
  // The store failing mid-run undoes the run's writes (the one error that is raised: it is not a file's).
  const half = openStore(":memory:");
  // (A file new to the store has no rows to drop, so the failure is writing its function.)
  const broken: CodeSource = { list: () => [{ path: "a.ts", blob: "1" }], read: () => (half.exec("drop table code_functions"), { size: 15, bytes: Buffer.from("function x() {}") }) };
  assert.throws(() => scanCode(half, "/x", { source: broken, now: () => 0, generated: none }), /code_functions/);
  assert.equal(rowsOf(half, "select count(*) as n from code_files")[0]!.n, 0);
  assert.equal(rowsOf(half, "select count(*) as n from code_functions")[0]!.n, 0, "the table is back");
  // A source that throws is no different.
  assert.equal(scanCode(empty, "/x", { source: { list: () => { throw new Error("x"); }, read: () => null } }).listed, 0);
});

// @req CODE-5
test("in a real repository: tracked files only, symlinks and submodules left out, edits hashed, deletions dropped, .gitattributes generated files excluded", () => {
  const r = new Repo();
  r.write("src/a.ts", SRC);
  r.write("src/b.py", "def b(x):\n    return 1 if x else 2\n");
  r.write("src/gen.ts", SRC);
  r.write("src/old.go", "package a\nfunc Old() {}\n");
  r.write(".gitattributes", "src/gen.ts linguist-generated\n");
  symlinkSync("a.ts", join(r.root, "src", "link.ts"));
  r.commit("init", {}, Date.now());
  r.git("update-index", "--add", "--cacheinfo", `160000,${r.git("rev-parse", "HEAD").trim()},sub.ts`);
  r.write("untracked.ts", SRC);
  r.write("src/b.py", "def b(x):\n    if x:\n        return 1\n    return 2\n");
  unlinkSync(join(r.root, "src", "old.go"));
  const src = gitSource(r.root);
  const listed = src.list()!;
  assert.deepEqual(listed.map((e) => e.path).sort(), [".gitattributes", "src/a.ts", "src/b.py", "src/gen.ts"]);
  assert.equal(listed.find((e) => e.path === "src/b.py")!.blob, null, "an edited file's blob is worked out from its text");
  assert.match(listed.find((e) => e.path === "src/a.ts")!.blob!, /^[0-9a-f]{40}$/);
  assert.equal(listed.find((e) => e.path === "src/a.ts")!.blob, blobHash(Buffer.from(SRC)));
  assert.equal(src.read("missing.ts", 100), null);
  assert.equal(src.read("src", 100), null, "a folder is not a file");
  assert.deepEqual(src.read("src/a.ts", 10), { size: Buffer.byteLength(SRC), bytes: null });
  const db = openStore(":memory:");
  const res = scanCode(db, r.root);
  assert.deepEqual([res.listed, res.scanned, res.skipped, res.complete], [3, 2, 1, true]);
  assert.deepEqual(rowsOf(db, "select path, skipped, max_cyclomatic from code_files order by path"), [
    { path: "src/a.ts", skipped: null, max_cyclomatic: 5 },
    { path: "src/b.py", skipped: null, max_cyclomatic: 2 },
    { path: "src/gen.ts", skipped: "excluded", max_cyclomatic: null },
  ]);
  // Not a repository: nothing listed.
  const plain = tmp();
  mkdirSync(join(plain, "x"));
  writeFileSync(join(plain, "x", "a.ts"), SRC);
  assert.equal(gitSource(plain).list(), null);
  // A modified-files read that fails lists nothing, rather than taking every file as unchanged.
  const failing = (root: string, args: string[]) => (args.includes("-m") ? { ok: false, code: 128, stdout: "" } : runGit(root, args));
  assert.equal(gitSource(r.root, failing).list(), null);
});

// @req CODE-5 PERF-7
test("the real source reads a file through one open, with no stat by path; a folder, a missing file and one over the limit answer as before", () => {
  const r = new Repo();
  r.write("src/a.ts", SRC);
  r.commit("init", {}, Date.now());
  const src = gitSource(r.root);
  const stat = mock.method(fs, "statSync");
  syncBuiltinESMExports();
  let got: unknown[];
  try {
    got = [src.read("src/a.ts", 1000), src.read("src/a.ts", 10), src.read("src", 100), src.read("missing.ts", 100)];
  } finally {
    stat.mock.restore();
    syncBuiltinESMExports();
  }
  assert.deepEqual(got, [{ size: Buffer.byteLength(SRC), bytes: Buffer.from(SRC) }, { size: Buffer.byteLength(SRC), bytes: null }, null, null]);
  assert.equal(stat.mock.callCount(), 0);
  // A read that fails once the file is open answers null and still closes it.
  const read = mock.method(fs, "readFileSync", () => {
    throw new Error("EIO");
  });
  const close = mock.method(fs, "closeSync");
  syncBuiltinESMExports();
  try {
    assert.equal(src.read("src/a.ts", 1000), null);
    assert.equal(close.mock.callCount(), 1);
  } finally {
    read.mock.restore();
    close.mock.restore();
    syncBuiltinESMExports();
  }
});

// @req CODE-5 PERF-7
test("a first scan drops no rows: a file the store has never held has none, so only a file it held is cleared before it is written again", () => {
  const db = openStore(":memory:");
  let drops = 0;
  const counted = new Proxy(db, {
    get(t, k) {
      if (k === "prepare")
        return (sql: string) => {
          const st = t.prepare(sql);
          if (!/^delete .*path = \?$/.test(sql)) return st;
          return new Proxy(st, { get: (s, m) => (m === "run" ? (...a: never[]) => ((drops += 1), s.run(...a)) : ((v) => (typeof v === "function" ? v.bind(s) : v))(Reflect.get(s, m))) });
        };
      const v = Reflect.get(t, k);
      return typeof v === "function" ? v.bind(t) : v;
    },
  });
  const files: Record<string, Content> = { "src/a.ts": SRC, "src/b.py": "def b(x):\n    return 1\n", "vendor/x.go": "package x\n" };
  assert.equal(scanCode(counted, "/nowhere", { source: fake(files).source, now: () => 1000 }).scanned, 2);
  assert.equal(drops, 0, "three files new to the store, none dropped");
  files["src/a.ts"] = `${SRC}const h = () => 2;\n`;
  assert.equal(scanCode(counted, "/nowhere", { source: fake(files).source, now: () => 2000 }).scanned, 1);
  assert.ok(drops > 0, "the changed file's old rows are dropped");
  assert.deepEqual(rowsOf(db, "select name from code_functions where path = 'src/a.ts' order by idx").map((f) => f.name), ["f", "g", "h"]);
});

// 13 lines and well over 50 tokens: enough for clone fingerprints.
const LONG = `export function sum(xs, limit) {
  let total = 0;
  for (const item of xs) {
    if (item.size > limit) {
      total += item.size * 2;
    } else {
      total -= 1;
    }
  }
  while (total > 100) total = total / 2;
  const label = "big";
  return [total, label, xs.length];
}
`;
const prints = (db: ReturnType<typeof openStore>) => rowsOf(db, "select path, count(*) as n, min(start_line) as first, max(end_line) as last from code_fingerprints group by path order by path");

// @req ARCH-16
test("each function's Halstead volume is stored with its other figures", () => {
  const db = openStore(":memory:");
  scanCode(db, "/x", { source: fake({ "a.ts": "function add(a, b) {\n  return a + b;\n}\n" }).source, now: () => 0, generated: none });
  // function ( , ) { return + ; } 9/9 operators, add a b a b 5/3 operands: 14 * log2(12) = 50.2 (as in code-scan.test.ts)
  assert.deepEqual(rowsOf(db, "select name, halstead from code_functions"), [{ name: "add", halstead: 50.2 }]);
});

// @req ARCH-15
test("each file's clone fingerprints are stored, test files' too; a rescan replaces them, a skip, a drop and an upgrade delete them", () => {
  const db = openStore(":memory:");
  const files: Record<string, Content> = { "a.ts": LONG, "b.ts": LONG, "a.test.ts": LONG, "short.ts": "const x = 1;\n" };
  const f = fake(files);
  const scan = () => scanCode(db, "/x", { source: f.source, now: () => 0, generated: none, maxBytes: 1000 });
  scan();
  const one = rowsOf(db, "select hash, start_line, end_line from code_fingerprints where path = 'a.ts' order by start_line, hash");
  assert.ok(one.length > 0);
  assert.equal(one[0]!.start_line, 1);
  assert.ok(one.every((r) => Number.isSafeInteger(r.hash) && (r.end_line as number) <= 13));
  assert.deepEqual(rowsOf(db, "select hash, start_line, end_line from code_fingerprints where path = 'b.ts' order by start_line, hash"), one, "the same code, the same fingerprints");
  assert.deepEqual(prints(db).map((r) => r.path), ["a.test.ts", "a.ts", "b.ts"], "a test file is stored too; under 50 tokens gives none");
  // a changed file is rescanned: its old fingerprints go, the new ones end where the moved code ends
  files["a.ts"] = `const pad = 0;\n\n${LONG}`;
  scan();
  const moved = rowsOf(db, "select hash, start_line, end_line from code_fingerprints where path = 'a.ts' order by rowid");
  assert.deepEqual(moved, scanSource("a.ts", files["a.ts"]!)!.fingerprints.map((p) => ({ hash: p.hash, start_line: p.startLine, end_line: p.endLine })), "only the new ones");
  assert.equal(moved.at(-1)!.end_line, 15);
  // a file grown over the size limit is skipped: its fingerprints go
  files["b.ts"] = `${LONG}${"// x\n".repeat(200)}`;
  scan();
  assert.deepEqual(prints(db).map((r) => r.path), ["a.test.ts", "a.ts"]);
  // a file no longer tracked is dropped with its fingerprints
  delete files["a.test.ts"];
  scan();
  assert.deepEqual(prints(db).map((r) => r.path), ["a.ts"]);
  // an older scan version clears every fingerprint, then the scan stores them again
  db.exec("delete from meta where key = 'code_scan_version'");
  db.exec("insert into code_fingerprints (path, hash, start_line, end_line) values ('stale.ts', 1, 1, 1)");
  scan();
  assert.deepEqual(prints(db).map((r) => r.path), ["a.ts"]);
});

const CLASS = "export class Counter {\n  get() { return this.n; }\n  set(v) { this.n = v; }\n  log() { return this.out; }\n}\n";
const TESTS = 'test("t", () => {\n  assert.equal(a, 1);\n  expect(b).toBe(2);\n});\n';
const classRows = (db: ReturnType<typeof openStore>) => rowsOf(db, "select path, name, line, methods, pairs, connected from code_classes order by path, line");

// @req ARCH-18 ARCH-19
test("each file's classes and assertion count are stored; a rescan replaces them, a skip, a drop and an upgrade delete them", () => {
  const db = openStore(":memory:");
  const files: Record<string, Content> = { "a.ts": CLASS, "b.ts": CLASS, "a.test.ts": TESTS };
  const f = fake(files);
  const scan = () => scanCode(db, "/x", { source: f.source, now: () => 0, generated: none, maxBytes: 1000 });
  scan();
  // get-set share this.n; log shares nothing: 3 methods, 3 pairs, 1 connected
  const counter = (path: string, line = 1) => ({ path, name: "Counter", line, methods: 3, pairs: 3, connected: 1 });
  assert.deepEqual(classRows(db), [counter("a.ts"), counter("b.ts")]);
  assert.deepEqual(rowsOf(db, "select path, asserts from code_files order by path"), [{ path: "a.test.ts", asserts: 2 }, { path: "a.ts", asserts: 0 }, { path: "b.ts", asserts: 0 }]);
  // a changed file is rescanned: its old rows go
  files["a.ts"] = `\n\n${CLASS}`;
  files["a.test.ts"] = `${TESTS}assert(c);\n`;
  scan();
  assert.deepEqual(classRows(db), [counter("a.ts", 3), counter("b.ts")]);
  assert.equal(rowsOf(db, "select asserts from code_files where path = 'a.test.ts'")[0]!.asserts, 3);
  // a file grown over the size limit is skipped: its classes go, its count is 0
  files["b.ts"] = `${CLASS}${"// x\n".repeat(200)}`;
  scan();
  assert.deepEqual(classRows(db), [counter("a.ts", 3)]);
  assert.deepEqual(rowsOf(db, "select asserts, skipped from code_files where path = 'b.ts'"), [{ asserts: 0, skipped: "large" }]);
  // a file no longer tracked is dropped with its classes
  delete files["a.ts"];
  scan();
  assert.deepEqual(classRows(db), []);
  // an older scan version clears every class row, then the scan stores them again
  files["c.ts"] = CLASS;
  scan();
  db.exec("delete from meta where key = 'code_scan_version'");
  db.exec("insert into code_classes (path, name, line, methods, pairs, connected) values ('stale.ts', 'S', 1, 0, 0, 0)");
  scan();
  assert.deepEqual(classRows(db), [counter("c.ts")]);
});

const OWNED = "class Reader {\n  read() { return 1; }\n}\nclass Writer {\n  read() { return 2; }\n}\nfunction free() { return 3; }\n";
/** Each stored function with its owner (null: no owner row), by path and index. */
const ownedRows = (db: ReturnType<typeof openStore>) =>
  rowsOf(db, "select f.path, f.idx, f.name, o.owner from code_functions f left join code_function_owners o on o.path = f.path and o.idx = f.idx order by f.path, f.idx");
const ownerCount = (db: ReturnType<typeof openStore>) => rowsOf(db, "select count(*) as n from code_function_owners")[0]!.n;

// @req ARCH-9 QUAL-10
test("each method's owner is stored by its function's index, free functions have no row; a file inserted above shifts them, a deleted file leaves none", () => {
  const db = openStore(":memory:");
  const files: Record<string, Content> = { "a.ts": OWNED, "b.ts": "function only() { return 1; }\n" };
  const f = fake(files);
  const scan = () => scanCode(db, "/x", { source: f.source, now: () => 0, generated: none });
  scan();
  assert.deepEqual(ownedRows(db), [
    { path: "a.ts", idx: 0, name: "read", owner: "Reader" },
    { path: "a.ts", idx: 1, name: "read", owner: "Writer" },
    { path: "a.ts", idx: 2, name: "free", owner: null },
    { path: "b.ts", idx: 0, name: "only", owner: null },
  ]);
  assert.equal(ownerCount(db), 2, "only methods have a row");
  // a function inserted above the others moves every index down one: the owners move with their functions
  files["a.ts"] = `function first() { return 0; }\n${OWNED}`;
  scan();
  assert.deepEqual(ownedRows(db).filter((r) => r.path === "a.ts"), [
    { path: "a.ts", idx: 0, name: "first", owner: null },
    { path: "a.ts", idx: 1, name: "read", owner: "Reader" },
    { path: "a.ts", idx: 2, name: "read", owner: "Writer" },
    { path: "a.ts", idx: 3, name: "free", owner: null },
  ]);
  assert.equal(ownerCount(db), 2, "no stale row at the old indexes");
  // a file grown over the size limit is skipped, and a file no longer tracked is dropped: their owners go
  files["b.ts"] = OWNED;
  scan();
  assert.equal(ownerCount(db), 4);
  files["b.ts"] = `${OWNED}${"// x\n".repeat(400)}`;
  scanCode(db, "/x", { source: f.source, now: () => 0, generated: none, maxBytes: 1000 });
  assert.equal(ownerCount(db), 2);
  delete files["a.ts"];
  scan();
  assert.equal(ownerCount(db), 0);
});

// @req ARCH-9 QUAL-10
test("a store scanned by version 2 is read again once and gets its owners; the next scan is cached", () => {
  assert.equal(SCAN_VERSION, 5, "3 added owners, 4 entities, 5 is 2.15's (above 2.14's, for its infra entities): a store from 2 is read once either way");
  const db = openStore(":memory:");
  const f = fake({ "a.ts": OWNED, "b.ts": OWNED });
  const scan = () => scanCode(db, "/x", { source: f.source, now: () => 0, generated: none });
  scan();
  // What 2.11 left: every file's figures, no owners, scan version 2.
  db.exec("delete from code_function_owners");
  setMeta(db, "code_scan_version", "2");
  db.exec("insert into code_function_owners (path, idx, owner) values ('stale.ts', 0, 'S')");
  assert.deepEqual([scan().scanned, scan().cached], [2, 2]);
  assert.equal(getMeta(db, "code_scan_version"), String(SCAN_VERSION));
  assert.deepEqual(rowsOf(db, "select path, idx, owner from code_function_owners order by path, idx"), [
    { path: "a.ts", idx: 0, owner: "Reader" }, { path: "a.ts", idx: 1, owner: "Writer" }, { path: "b.ts", idx: 0, owner: "Reader" }, { path: "b.ts", idx: 1, owner: "Writer" },
  ]);
});

// @req ARCH-9 QUAL-10
test("owners are written in the scan's one transaction: a failing store undoes them with the functions", () => {
  const db = openStore(":memory:");
  const broken: CodeSource = {
    list: () => [{ path: "a.ts", blob: "1" }],
    read: () => (db.exec("drop table code_function_owners"), { size: OWNED.length, bytes: Buffer.from(OWNED) }),
  };
  assert.throws(() => scanCode(db, "/x", { source: broken, now: () => 0, generated: none }), /code_function_owners/);
  assert.deepEqual([rowsOf(db, "select count(*) as n from code_files")[0]!.n, rowsOf(db, "select count(*) as n from code_functions")[0]!.n], [0, 0]);
});
