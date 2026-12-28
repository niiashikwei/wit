// Seesoft (ARCH-46), 2.15's server half: wit_evolution_page's `seesoft` detail, each line of the files
// in focus coloured by the commit that last changed it (from line_age), with its As-table twin and, for
// one file, each function's changes (from symbol_changes); at most 64 KB.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { rmSync } from "node:fs";
import type { DatabaseSync } from "node:sqlite";
import { test } from "node:test";
import { scanSource } from "../src/analyze/code/scan.ts";
import { symbolName } from "../src/analyze/focus.ts";
import { fitSeesoft, SEESOFT_MAX, SEESOFT_RUNS, type Seesoft, seesoftOf } from "../src/analyze/history/depth.ts";
import { historyFill } from "../src/collect/filler.ts";
import { historyPath } from "../src/core/history.ts";
import { answer, project } from "../src/surfaces/api.ts";
import { closeHistories } from "../src/surfaces/evolution.ts";
import { foldAll, prepared } from "./history-helpers.ts";
import { HOUR, Repo } from "./sdlc-helpers.ts";
import { buildCached } from "./sim/build/scenario.ts";
import { releases } from "./sim/scenarios/releases.ts";

const bytes = (v: unknown) => Buffer.byteLength(JSON.stringify(v));
/** git blame's commit of each line of `path` at commit `sha`, as positions in `order` (histogram, no indent heuristic). */
function blame(dir: string, order: string[], sha: string, path: string): number[] {
  const out = execFileSync("git", ["-c", "diff.indentHeuristic=false", "blame", "-s", "-l", "--diff-algorithm=histogram", sha, "--", path], { cwd: dir, encoding: "utf8" });
  return out.trimEnd().split("\n").map((l) => order.findIndex((s) => s.startsWith(/^\^?([0-9a-f]+)/.exec(l)![1]!)));
}
const lines = (s: Seesoft["files"][number]) => s.runs.flatMap(([n, p]) => Array.from({ length: n }, () => p));
const T0 = Date.UTC(2026, 3, 1);
const shaOf = (db: DatabaseSync, pos: number) => (db.prepare("select sha from commits_pos where pos = ?").get(pos) as { sha: string }).sha;

// @req ARCH-46
test("Seesoft at B: every line of the files in focus by the commit that last changed it (git blame's), its As-table twin, and for one file each function's changes in (A, B]", async () => {
  const { dir, shas } = buildCached(releases);
  const db = await prepared(dir);
  foldAll(db, dir, 0, 24);
  const order = Array.from({ length: 25 }, (_, i) => shaOf(db, i));
  const s = seesoftOf(db, { from: 11, at: 21 }, "src/billing");
  assert.deepEqual(s.files.map((f) => f.path), ["src/billing/invoice.ts", "src/billing/tax.ts"]);
  for (const f of s.files) assert.deepEqual(lines(f), blame(dir, order, shas.c21!, f.path), f.path);
  assert.equal(s.floor, null, "folded from the first commit: every age is exact");
  // The twin: each file's lines, those changed in (A, B], and its newest change.
  for (const [i, f] of s.files.entries()) {
    const ages = lines(f);
    assert.deepEqual(s.table[i], { path: f.path, lines: ages.length, inRange: ages.filter((p) => p > 11).length, newest: s.commits.find((c) => c.pos === Math.max(...ages))!.sha });
  }
  // Each age named once, with its commit and whether it is in the range.
  assert.deepEqual(s.commits.map((c) => c.pos), [...new Set(s.files.flatMap(lines))].sort((a, b) => a - b));
  assert.ok(s.commits.every((c) => c.sha === shas[`c${String(c.pos).padStart(2, "0")}`]!.slice(0, 12) && c.inRange === c.pos > 11));
  assert.equal(s.functions, null, "a module in focus: its files, no functions");
  assert.deepEqual(seesoftOf(db, { from: 11, at: 21 }, "src/nowhere").files, []);
  // A fold from a later base: the lines it found there read "at or before" it.
  const later = await prepared(dir);
  foldAll(later, dir, 11, 24);
  const bounded = seesoftOf(later, { from: 11, at: 21 }, "src/billing/tax.ts");
  assert.deepEqual(bounded.floor, { pos: 11, sha: shas.c11!.slice(0, 12) });
  assert.ok(lines(bounded.files[0]!).every((p) => p >= 11));
});

const run = (extra: string[]) => `export class K {\n  run(): number {\n    const r = 1;\n${extra.map((l) => `    ${l}\n`).join("")}    return r;\n  }\n}\n`;
const fn = (extra: string[]) => `export function a(): number {\n  const x = 1;\n${extra.map((l) => `  ${l}\n`).join("")}  return x;\n}\n`;

// @req ARCH-46
test("Seesoft of one file lists its functions at B, each with its changes in (A, B] (figures only, newest first); path#Owner.name lists that one", async () => {
  const r = new Repo();
  const c = [
    r.commit("feat: k", { "src/k.ts": run([]) + fn([]), "docs/notes.md": "notes\n" }, T0),
    r.commit("feat: run grows", { "src/k.ts": run(["const s = 2;"]) + fn([]) }, T0 + HOUR),
    r.commit("feat: a grows", { "src/k.ts": run(["const s = 2;"]) + fn(["const y = 2;", "const z = 3;"]) }, T0 + 2 * HOUR),
    r.commit("fix: run", { "src/k.ts": run(["const s = 3;"]) + fn(["const y = 2;", "const z = 3;"]) }, T0 + 3 * HOUR),
  ];
  const db = await prepared(r.root);
  foldAll(db, r.root, 0, 3);
  const k = seesoftOf(db, { from: 1, at: 3 }, "src/k.ts");
  const at = (i: number) => c[i]!.slice(0, 12);
  assert.deepEqual(k.functions!.map((f) => [f.owner, f.name, f.start, f.end, f.added, f.deleted, f.changes.map((x) => x.sha), f.earlier]), [
    ["K", "run", 2, 6, 1, 1, [at(3)], 0],
    [null, "a", 8, 13, 2, 0, [at(2)], 0],
  ]);
  assert.deepEqual(k.functions![0]!.changes[0]!.ranges, [[4, 1, 1]]);
  assert.deepEqual(k.commits.map((x) => [x.pos, x.inRange]), [[0, false], [2, true], [3, true]]);
  assert.deepEqual(k.table, [{ path: "src/k.ts", lines: 13, inRange: 3, newest: at(3) }]);
  assert.ok(!/const|return|class/.test(JSON.stringify(k)), "figures only");
  assert.deepEqual(seesoftOf(db, { from: 0, at: 3 }, "src/k.ts#K.run").functions!.map((f) => [f.name, f.changes.length]), [["run", 2]]);
  assert.deepEqual(seesoftOf(db, { from: 0, at: 3 }, "src/k.ts#a").functions!.map((f) => f.name), ["a"]);
  assert.equal(seesoftOf(db, { from: 0, at: 3 }, "src").functions, null, "a folder in focus");
  assert.deepEqual(seesoftOf(db, { from: 0, at: 3 }, "docs").files, [], "a file that isn't code has no line ages");
});

// A function nested in a method (inner, in A.m and again in A.n) and one nested in a free function (helper, in
// outer): History's blob owner names every enclosing level (A.m, outer), the Map ARCH-9's type alone (A, none).
const nested = (extra: string[]) =>
  `export class A {\n  m(): number {\n    function inner(): number {\n      const i = 1;\n${extra.map((l) => `      ${l}\n`).join("")}      return i;\n    }\n    return inner();\n  }\n  n(): number {\n    function inner(): number {\n      return 2;\n    }\n    return inner();\n  }\n}\nexport function outer(): number {\n  function helper(): number {\n    return 3;\n  }\n  return helper();\n}\n`;
/** The focus the Map gives each function of `text` (ARCH-9's owner, from Now's scan), in source order. */
const mapNames = (path: string, text: string) => scanSource(path, text)!.functions.map((f) => `${path}#${symbolName(f.owner, f.name)}`);

// @req ARCH-46 ARCH-9
test("Seesoft finds a function nested in a method by the Map's name (ARCH-9's owner, the type alone) and by History's (every enclosing level); of two with one name, the first, as wit_codebase opens it", async () => {
  const r = new Repo();
  const c = [r.commit("feat: a", { "src/a.ts": nested([]) }, T0), r.commit("feat: inner grows", { "src/a.ts": nested(["const j = 2;"]) }, T0 + HOUR)];
  const db = await prepared(r.root);
  foldAll(db, r.root, 0, 1);
  const names = mapNames("src/a.ts", nested(["const j = 2;"]));
  assert.deepEqual(names, ["src/a.ts#A.m", "src/a.ts#A.inner", "src/a.ts#A.n", "src/a.ts#A.inner", "src/a.ts#outer", "src/a.ts#helper"], "the Map's names");
  const fns = (focus: string) => seesoftOf(db, { from: 0, at: 1 }, focus).functions!.map((f) => [f.owner, f.name, f.start, f.changes.map((x) => x.sha)]);
  const inner = [["A.m", "inner", 3, [c[1]!.slice(0, 12)]]];
  assert.deepEqual(fns(names[1]!), inner, "the Map's A.inner: the first inner A has (A.m's), with its change");
  assert.deepEqual(fns("src/a.ts#A.m.inner"), inner, "History's own name still finds it");
  assert.deepEqual(fns("src/a.ts#A.n.inner").map((f) => f[2]), [11], "History's name tells the second apart");
  assert.deepEqual(fns(names[5]!).map((f) => [f[0], f[1]]), [["outer", "helper"]], "a function nested in a free function: the Map names it alone");
  assert.deepEqual(fns("src/a.ts#outer.helper").map((f) => f[1]), ["helper"]);
  assert.deepEqual(fns("src/a.ts#inner").map((f) => f[2]), [3], "path#name: the first function of that name (ARCH-9)");
  assert.deepEqual(fns("src/a.ts#B.inner"), [], "an owner it doesn't have");
  assert.deepEqual(seesoftOf(db, { from: 0, at: 1 }, "src/../a.ts").files, [], "a focus with a .. part names nothing");
});

// Methods whose owner ARCH-9 reads from outside a type's body (a Go receiver, a Rust impl block, a C++ A::f
// defined outside its class, a JavaScript class assigned to a variable): History's blob owner for each is none,
// so each file's free function of the same name comes first and path#name finds it.
const outside: Record<string, string> = {
  "src/x.go": "package x\n\ntype T struct{}\n\nfunc M() int {\n\treturn 2\n}\n\nfunc (t *T) M() int {\n\treturn 1\n}\n",
  "src/s.rs": "struct S;\n\nfn m() -> i32 {\n    1\n}\n\nimpl S {\n    fn m(&self) -> i32 {\n        2\n    }\n}\n",
  "src/a.cpp": "class A {\n public:\n  int f();\n};\n\nint f() {\n  return 1;\n}\n\nint A::f() {\n  return 2;\n}\n",
  "src/k.js": "function run() {\n  return 0;\n}\nconst K = class {\n  run() {\n    return 1;\n  }\n};\n",
};

// @req ARCH-46 ARCH-9 DATA-15
test("Seesoft finds a method whose owner ARCH-9 reads outside its type's body (Go receiver, Rust impl, C++ A::f, a JavaScript class in a variable) by the Map's name", async () => {
  const r = new Repo();
  r.commit("feat: methods", outside, T0);
  const db = await prepared(r.root);
  foldAll(db, r.root, 0, 0);
  const at = (focus: string) => seesoftOf(db, { from: 0, at: 0 }, focus).functions!.map((f) => [f.name, f.start]);
  const names = Object.entries(outside).map(([path, text]) => mapNames(path, text));
  assert.deepEqual(names, [
    ["src/x.go#M", "src/x.go#T.M"],
    ["src/s.rs#m", "src/s.rs#S.m"],
    ["src/a.cpp#f", "src/a.cpp#A.f"],
    ["src/k.js#run", "src/k.js#K.run"],
  ], "the Map's names");
  assert.deepEqual(names.map(([, method]) => at(method!)), [[["M", 9]], [["m", 8]], [["f", 10]], [["run", 5]]], "Owner.name: the method that owner has");
  assert.deepEqual(names.map(([free]) => at(free!)), [[["M", 5]], [["m", 3]], [["f", 6]], [["run", 1]]], "path#name: the first of that name");
});

// @req ARCH-46 ARCH-9
test("wit_evolution_page's seesoft finds a function nested in a method by the name the Map gives it", async () => {
  const r = new Repo();
  const c = [r.commit("feat: a", { "src/a.ts": nested([]) }, T0), r.commit("feat: inner grows", { "src/a.ts": nested(["const j = 2;"]) }, T0 + HOUR)];
  // The root as Wit names it (the temp folder's real path): History's file is named by it.
  const { root } = project(r.root, { db: ":memory:" });
  const ask = (args: Record<string, unknown>) => answer("wit_evolution_page", { from: c[0], to: c[1], ...args }, { root, sdlcMinMs: 0 }) as Record<string, any>;
  ask({ detail: "seesoft", focus: "src/a.ts" });
  await historyFill(root);
  closeHistories();
  const focus = mapNames("src/a.ts", nested(["const j = 2;"]))[1]!;
  const s = ask({ detail: "seesoft", focus });
  assert.deepEqual([s.ready, s.seesoft.focus], [true, focus]);
  assert.deepEqual(s.seesoft.functions.map((f: { owner: string; name: string; start: number; added: number }) => [f.owner, f.name, f.start, f.added]), [["A.m", "inner", 3, 1]]);
  closeHistories();
});

// @req ARCH-46 PERF-8
test("Seesoft fits 64 KB: a file's runs past SEESOFT_RUNS are merged (newest age kept), then files and then functions are cut from the end and counted", () => {
  const runs = Array.from({ length: 1001 }, (_, i) => [1, i % 2 ? 5 : 9] as [number, number]);
  const base: Seesoft = { focus: "src", floor: null, commits: [], files: [], table: [], functions: null, more: { files: 0, functions: 0 }, coarse: false };
  const merged = fitSeesoft({ ...base, files: [{ path: "a.ts", runs }], table: [{ path: "a.ts", lines: 1001, inRange: 0, newest: null }] });
  assert.ok(merged.files[0]!.runs.length <= SEESOFT_RUNS && merged.coarse);
  assert.equal(merged.files[0]!.runs.reduce((n, r) => n + r[0], 0), 1001, "every line still counted (an odd run out kept as it is)");
  assert.ok(merged.files[0]!.runs.every((r) => r[1] === 9), "the newest age wins a merge");
  const many = Array.from({ length: 400 }, (_, i) => ({ path: `src/${"deep/".repeat(10)}f${i}.ts`, runs: Array.from({ length: 60 }, (_, k) => [1, k] as [number, number]) }));
  const cut = fitSeesoft({ ...base, files: many, table: many.map((f) => ({ path: f.path, lines: 60, inRange: 0, newest: null })) });
  assert.ok(bytes(cut) <= SEESOFT_MAX && cut.files.length < 400 && cut.more.files === 400 - cut.files.length && cut.table.length === cut.files.length);
  const fns = Array.from({ length: 2000 }, (_, i) => ({ name: `f${i}`, owner: null, start: i, end: i, added: 1, deleted: 0, changes: [{ sha: "a".repeat(12), added: 1, deleted: 0, ranges: [[i, 1, 0]] as [number, number, number][] }], earlier: 0 }));
  const oneFile = fitSeesoft({ ...base, files: [{ path: "a.ts", runs: [[2000, 1]] }], table: [{ path: "a.ts", lines: 2000, inRange: 0, newest: null }], functions: fns });
  assert.ok(bytes(oneFile) <= SEESOFT_MAX && oneFile.functions!.length < 2000 && oneFile.more.functions === 2000 - oneFile.functions!.length);
});

// @req ARCH-46
test("wit_evolution_page answers seesoft on the releases seed: nothing before History holds the range, focus required, within 64 KB", async () => {
  const { dir } = buildCached(releases);
  const path = historyPath(dir);
  if (path) for (const e of ["", "-wal", "-shm"]) rmSync(path + e, { force: true });
  project(dir, { db: ":memory:" });
  const ask = (args: Record<string, unknown>) => answer("wit_evolution_page", args, { root: dir, sdlcMinMs: 0 }) as Record<string, any>;
  const cold = ask({ detail: "seesoft", focus: "src" });
  assert.deepEqual([cold.ready, cold.seesoft], [false, null], "nothing before History holds the range");
  await historyFill(dir);
  closeHistories();
  assert.throws(() => ask({ detail: "seesoft" }), /^Error: Invalid: seesoft takes focus/);
  const s = ask({ detail: "seesoft", focus: "src" });
  assert.ok(s.ready && bytes(s) <= SEESOFT_MAX);
  assert.ok(s.seesoft.files.length > 4 && s.seesoft.files.every((f: { path: string }) => f.path.startsWith("src/")));
  assert.deepEqual(ask({ detail: "seesoft", focus: "src/billing" }).seesoft.files.map((f: { path: string }) => f.path), ["src/billing/invoice.ts", "src/billing/tax.ts"]);
  assert.deepEqual([s.range.from.tag, s.range.to.tag], ["v2.10.1", "v2.11.1"]);
  assert.ok(!/\bAda\b/.test(JSON.stringify(s)), "no author");
  closeHistories();
});
