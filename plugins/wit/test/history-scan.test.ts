// Tier 2's blob scans (DATA-15, QUAL-14): the filler reads blobs with one `cat-file --batch` per
// piece (bytes as git stores them, never fetched) and scans each under its scan key (its language,
// and for C and C++ whether it is a header) into history.db's `scans`, one row per blob and
// HISTORY_SCAN_VERSION: content-addressed, so a blob two paths share is read once and a second run
// reads nothing. A piece reads at most 200 blobs and stops scanning once its time budget is spent.
import assert from "node:assert/strict";
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import type { DatabaseSync } from "node:sqlite";
import { test } from "node:test";
import { catBlobs } from "../src/collect/gitrun.ts";
import { GitReadFailed } from "../src/collect/history-meta.ts";
import { dropOldScans, HISTORY_SCAN_VERSION, type Need, type ReadBlobs, scanKey, scanPiece, scanOf } from "../src/collect/history-scan.ts";
import { openHistory } from "../src/core/history.ts";
import { hashesOf } from "../src/analyze/history/hunks.ts";
import { HOUR, Repo, tmp } from "./sdlc-helpers.ts";

const T0 = Date.UTC(2026, 3, 1);
let roots = 0;
const historyDb = () => openHistory(`/work/scan-${roots++}`, { path: null, filler: true }).db;

/** Interns a blob row as the metadata pass would, and says what to scan it as. */
function need(db: DatabaseSync, oid: string, path: string, size: number | null = null): Need {
  db.prepare("insert into blobs (oid, size, available) values (?, ?, 'unread') on conflict (oid) do nothing").run(oid, size);
  const { id } = db.prepare("select id from blobs where oid = ?").get(oid) as { id: number };
  return { blob: id, oid, path };
}
/** A reader over fixed contents, counting the blobs it was asked for. */
function reader(contents: Record<string, string | Buffer | null>) {
  const asked: string[][] = [];
  const read: ReadBlobs = (oids) => {
    asked.push(oids);
    return new Map(oids.map((o) => [o, typeof contents[o] === "string" ? Buffer.from(contents[o] as string) : (contents[o] as Buffer | null)]));
  };
  return { read, asked };
}
const rows = (db: DatabaseSync) => db.prepare("select blob_id, history_scan_version as v from scans order by blob_id").all().map((r) => ({ ...r }));
const available = (db: DatabaseSync, oid: string) => (db.prepare("select available from blobs where oid = ?").get(oid) as { available: string }).available;

/** Runs pieces, each write in a transaction, until done; how many pieces it took. */
function scanAll(db: DatabaseSync, needs: Need[], read: ReadBlobs, opts: Parameters<typeof scanPiece>[3] = {}): number {
  for (let n = 1; ; n++) {
    const p = scanPiece(db, needs, read, opts);
    db.exec("begin");
    p.write();
    db.exec("commit");
    if (p.done) return n;
  }
}

// @req DATA-15
test("a blob's scan key is its language, a C or C++ header apart; a path no scanner reads, or an excluded one, has none", () => {
  assert.equal(scanKey("src/a.ts"), "typescript");
  assert.equal(scanKey("lib/x.PY"), "python");
  assert.equal(scanKey("inc/a.h"), "c:header");
  assert.equal(scanKey("inc/a.hpp"), "cpp:header");
  assert.equal(scanKey("src/a.c"), "c");
  assert.equal(scanKey("README.md"), null);
  // Excluded paths (vendored, built, generated, minified) are left out, as Now's scan leaves them.
  for (const p of ["dist/a.js", "node_modules/x/index.js", "src/api.generated.ts", "web/app.min.js", "vendor/lib.go"]) assert.equal(scanKey(p), null, p);
  // The root's tsconfig.json and go.mod are read for what resolution needs from them; elsewhere they are nothing.
  assert.equal(scanKey("tsconfig.json"), "tsconfig");
  assert.equal(scanKey("go.mod"), "gomod");
  assert.equal(scanKey("web/tsconfig.json"), null);
  // 3 read C#'s attributes; 4 reads the path classes (DATA-16); 5 keeps each code line's hash (ARCH-45) and ARCH-9's owner as each function's type (ARCH-46).
  assert.equal(HISTORY_SCAN_VERSION, 5);
});

// @req DATA-15
test("a code blob's scan carries what History's events read: its physical lines, its skipped-test markers, and a shape that changes with anything but an import's path", () => {
  const db = historyDb();
  const a = `import { x } from "./util.ts";\nexport const y = x;\n`;
  const contents: Record<string, string> = {
    a,
    moved: a.replace("./util.ts", "./helpers.ts"),
    edited: a.replace("= x", "= x + 1"),
    open: "export const z = 1;\nexport const w = 2;",
    empty: "",
    skips: `import test from "node:test";\ntest.skip("later", () => {});\nxit("old", () => {});\nit("kept", () => {});\n`,
  };
  const needs = Object.keys(contents).map((oid) => need(db, oid, oid === "skips" ? "test/a.test.ts" : `src/${oid}.ts`));
  scanAll(db, needs, reader(contents).read);
  const of = (oid: string) => scanOf(db, needs.find((n) => n.oid === oid)!.blob, "typescript") as { lines: number; skips: number; shape: string };
  assert.deepEqual([of("a").lines, of("open").lines, of("empty").lines, of("skips").lines], [2, 2, 0, 4], "newline-ended lines, a last line without one counted");
  assert.deepEqual([of("a").skips, of("skips").skips], [0, 2]);
  assert.match(of("a").shape, /^[0-9a-f]{16}$/);
  assert.equal(of("moved").shape, of("a").shape, "only an import's path changed");
  assert.notEqual(of("edited").shape, of("a").shape);
  // ARCH-45: one 32-bit hash per line, from which the fold works out line hunks; never a line.
  const hashes = (oid: string) => hashesOf((of(oid) as unknown as { hashes: string }).hashes);
  assert.deepEqual([hashes("a").length, hashes("open").length, hashes("empty").length], [2, 2, 0]);
  assert.equal(hashes("edited")[0], hashes("a")[0], "the import line is the same line");
  assert.notEqual(hashes("edited")[1], hashes("a")[1]);
  const payload = JSON.stringify(db.prepare("select payload from scans").all());
  assert.ok(!payload.includes("export const y = x"), "no line's text is kept");
});

// @req DATA-15
test("the root's tsconfig.json scans to its paths and go.mod to its module, as Now's resolver reads them; one that can't be read gives none", () => {
  const db = historyDb();
  const { read } = reader({
    ts: `{ // paths\n  "compilerOptions": { "baseUrl": "./src", "paths": { "@x/*": ["x/*"] }, }\n}\n`,
    bad: "{ not json",
    go: "// a module\nmodule example.com/app\n\ngo 1.22\n",
    nogo: "go 1.22\n",
    bin: Buffer.from([0x7b, 0x00]),
  });
  const needs = [need(db, "ts", "tsconfig.json"), need(db, "bad", "tsconfig.json"), need(db, "go", "go.mod"), need(db, "nogo", "go.mod"), need(db, "bin", "tsconfig.json")];
  scanAll(db, needs, read);
  assert.deepEqual(scanOf(db, needs[0]!.blob, "tsconfig"), { config: { baseUrl: "src", paths: { "@x/*": ["x/*"] } } });
  assert.deepEqual(scanOf(db, needs[1]!.blob, "tsconfig"), { config: null });
  assert.deepEqual(scanOf(db, needs[2]!.blob, "gomod"), { config: "example.com/app" });
  assert.deepEqual(scanOf(db, needs[3]!.blob, "gomod"), { config: null });
  assert.deepEqual(scanOf(db, needs[4]!.blob, "tsconfig"), { skipped: "binary" });
});

// @req DATA-15 QUAL-14
test("scans are content-addressed: a blob two paths share is read and stored once, a second run reads nothing, and the same blob under another language joins its row", () => {
  const db = historyDb();
  const src = "export class A extends B {\n  m() { return 1; }\n}\n";
  const { read, asked } = reader({ aaa: src, bbb: "def f(x):\n    return x\n" });
  const needs = [need(db, "aaa", "src/a.ts"), need(db, "aaa", "copy/a.ts"), need(db, "bbb", "f.py")];
  assert.equal(scanAll(db, needs, read), 1);
  assert.deepEqual(asked, [["aaa", "bbb"]], "each blob asked for once");
  assert.deepEqual(rows(db), [{ blob_id: needs[0]!.blob, v: HISTORY_SCAN_VERSION }, { blob_id: needs[2]!.blob, v: HISTORY_SCAN_VERSION }]);
  const a = scanOf(db, needs[0]!.blob, "typescript");
  assert.ok(a && "functions" in a);
  assert.deepEqual(a.symbols.map((s) => [s.name, s.bases]), [["A", ["B"]]]);
  assert.equal(available(db, "aaa"), "read");
  // A second run has nothing to read.
  assert.equal(scanAll(db, needs, read), 1);
  assert.equal(asked.length, 1);
  // The same bytes at a .js path: read again for that key, kept in the same row beside the first.
  scanAll(db, [need(db, "aaa", "a.js")], read);
  assert.equal(asked.length, 2);
  assert.equal(rows(db).length, 2);
  assert.ok(scanOf(db, needs[0]!.blob, "javascript"));
  assert.ok(scanOf(db, needs[0]!.blob, "typescript"), "the first key kept");
  assert.equal(scanOf(db, needs[0]!.blob, "python"), undefined, "a key never read");
});

// @req DATA-15
test("what isn't code is recorded, not scanned: a binary, a blob over the size cap (by its known size, unread), minified text; CRLF reads as LF; a blob git doesn't have is missing", () => {
  const db = historyDb();
  const big = need(db, "big", "big.ts", 5_000);
  const { read, asked } = reader({
    bin: Buffer.from([0x63, 0x6f, 0x00, 0x01, 0xff]),
    big: "never read",
    min: `var a=${"1+".repeat(800)}1;`,
    crlf: "class W {\r\n  m() {\r\n    return 1;\r\n  }\r\n}\r\n",
    gone: null,
    grown: "x".repeat(3000),
  });
  const needs = [need(db, "bin", "a.ts"), big, need(db, "min", "m.js"), need(db, "crlf", "w.ts"), need(db, "gone", "g.ts"), need(db, "grown", "h.ts")];
  scanAll(db, needs, read, { maxBytes: 2000 });
  assert.deepEqual(asked, [["bin", "min", "crlf", "gone", "grown"]], "the oversized blob is never read");
  assert.deepEqual(scanOf(db, needs[0]!.blob, "typescript"), { skipped: "binary" });
  assert.deepEqual(scanOf(db, big.blob, "typescript"), { skipped: "large" });
  assert.deepEqual(scanOf(db, needs[2]!.blob, "javascript"), { skipped: "minified" });
  assert.deepEqual(scanOf(db, needs[5]!.blob, "typescript"), { skipped: "large" }, "unsized until read, then over the cap");
  const w = scanOf(db, needs[3]!.blob, "typescript");
  assert.ok(w && "functions" in w);
  assert.deepEqual(w.functions.map((f) => [f.name, f.owner, f.startLine, f.endLine]), [["m", "W", 2, 4]]);
  assert.equal(available(db, "gone"), "missing");
  assert.equal(scanOf(db, needs[4]!.blob, "typescript"), undefined);
  // A missing blob is never asked for again.
  scanAll(db, needs, read, { maxBytes: 2000 });
  assert.equal(asked.length, 1);
});

// @req DATA-15
test("a piece reads at most `max` blobs, `chunk` at a time, and reads no more once its budget is spent; what it didn't scan is the next piece's", () => {
  const db = historyDb();
  const blobs = Object.fromEntries(["b1", "b2", "b3", "b4", "b5"].map((o, i) => [o, `export const x${i} = ${i};\n`]));
  const needs = Object.keys(blobs).map((o) => need(db, o, `${o}.ts`));
  const { read, asked } = reader(blobs);
  assert.equal(scanAll(db, needs, read, { max: 3, chunk: 2 }), 2);
  assert.deepEqual(asked, [["b1", "b2"], ["b3"], ["b4", "b5"]]);
  // One blob per read, and a clock that moves 30 ms each time it is read (once at the start, once before
  // each read after the first): the third read would start 60 ms in, past a 50 ms budget, so the piece scans two.
  const db2 = historyDb();
  const needs2 = Object.keys(blobs).map((o) => need(db2, o, `${o}.ts`));
  let t = 0;
  const now = () => (t += 30);
  const r2 = reader(blobs);
  const first = scanPiece(db2, needs2, r2.read, { chunk: 1, budgetMs: 50, now });
  db2.exec("begin");
  first.write();
  db2.exec("commit");
  assert.equal(first.done, false);
  assert.equal(rows(db2).length, 2);
  assert.deepEqual(r2.asked, [["b1"], ["b2"]]);
});

// @req DATA-15
test("by default a piece reads at most 200 blobs, 25 per cat-file", () => {
  const db = historyDb();
  const blobs = Object.fromEntries(Array.from({ length: 230 }, (_, i) => [`b${i}`, `export const x${i} = ${i};\n`]));
  const needs = Object.keys(blobs).map((o) => need(db, o, `${o}.ts`));
  const { read, asked } = reader(blobs);
  const p = scanPiece(db, needs, read, { now: () => 0 });
  assert.equal(p.done, false);
  assert.deepEqual(asked.map((a) => a.length), Array(8).fill(25), "200 blobs in 8 reads of 25");
});

// @req DATA-15 PERF-8
test("a piece looks at no more of what it is asked for than it reads, and one more to know whether it is done (a commit at xl asks for 20,000 blobs, each piece for the same list)", () => {
  const db = historyDb();
  const blobs = Object.fromEntries(Array.from({ length: 6 }, (_, i) => [`b${i}`, `export const x${i} = ${i};\n`]));
  const needs = Object.keys(blobs).map((o) => need(db, o, `${o}.ts`));
  // Past the fourth, a need that is looked at throws.
  const untouchable = Array.from({ length: 1000 }, () => ({ get blob(): number { throw new Error("looked at"); }, oid: "x", path: "x.ts" }) as Need);
  const { read } = reader(blobs);
  const p = scanPiece(db, [...needs.slice(0, 4), ...untouchable], read, { max: 3, chunk: 3 });
  assert.equal(p.done, false, "the fourth is the next piece's");
  const last = scanPiece(db, needs.slice(0, 3), read, { max: 3, chunk: 3 });
  assert.equal(last.done, true, "exactly max left: done");
});

// @req DATA-15
test("a failed read writes nothing and is a failed git read; nothing to scan is done at once", () => {
  const db = historyDb();
  const needs = [need(db, "aaa", "a.ts")];
  assert.throws(() => scanPiece(db, needs, () => null), GitReadFailed);
  assert.throws(() => scanPiece(db, needs, () => new Map()), GitReadFailed, "a blob git gave no answer for");
  assert.deepEqual(rows(db), []);
  const none = scanPiece(db, [need(db, "readme", "README.md")], () => null);
  assert.equal(none.done, true);
  none.write();
  assert.deepEqual(rows(db), []);
});

// @req DATA-15 QUAL-14
test("scans from a version older than their key's are never read as current, and are deleted once a fill under this one completes", () => {
  const db = historyDb();
  const n = need(db, "aaa", "a.ts");
  // Code scans are current from 5 (scans.ts's sinceOf): one from 4, before line hashes, isn't.
  db.prepare("insert into scans (blob_id, history_scan_version, payload) values (?, ?, ?)").run(n.blob, 4, JSON.stringify({ typescript: { skipped: "binary" } }));
  assert.equal(scanOf(db, n.blob, "typescript"), undefined);
  const { read, asked } = reader({ aaa: "export const a = 1;\n" });
  scanAll(db, [n], read);
  assert.equal(asked.length, 1);
  dropOldScans(db);
  assert.deepEqual(rows(db), [{ blob_id: n.blob, v: HISTORY_SCAN_VERSION }]);
});

// @req DATA-15 PRIV-5
test("catBlobs reads blobs' bytes exactly as git stores them in one cat-file --batch, says which git doesn't have, and fails on a folder that isn't a repository", () => {
  const r = new Repo();
  writeFileSync(join(r.root, "bin.dat"), Buffer.from([0x00, 0xff, 0x0a, 0xfe, 0x0a]));
  r.commit("feat: start", { "a.ts": "export const a = 1;\n", "é.ts": "// é\n" }, T0);
  r.commit("feat: more", { "a.ts": "export const a = 2;\n" }, T0 + HOUR);
  const oid = (rev: string) => r.git("rev-parse", rev).trim();
  const [a1, a2, bin, e] = [oid("HEAD~1:a.ts"), oid("HEAD:a.ts"), oid("HEAD:bin.dat"), oid("HEAD:é.ts")];
  const gone = "0".repeat(40);
  const got = catBlobs(r.root, [a1, bin, gone, a2, e])!;
  assert.deepEqual([...got.keys()], [a1, bin, gone, a2, e]);
  assert.equal(got.get(a1)!.toString(), "export const a = 1;\n");
  assert.deepEqual([...got.get(bin)!], [0x00, 0xff, 0x0a, 0xfe, 0x0a]);
  assert.equal(got.get(gone), null);
  assert.equal(got.get(a2)!.toString(), "export const a = 2;\n");
  assert.equal(got.get(e)!.toString(), "// é\n");
  assert.deepEqual(catBlobs(r.root, []), new Map());
  assert.equal(catBlobs(tmp("wit-not-git-"), [a1]), null);
});
