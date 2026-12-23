// The Map's files in Now (ARCH-11): one bounded `git ls-tree -r -l -z --full-tree HEAD` through the git runner,
// regular files only, made relative to a project below the repository's top, kept to the universe, each
// with its blob bytes; the fallback universe test checks it against a scenario's declared HEAD truth.
import assert from "node:assert/strict";
import { mkdtempSync, realpathSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import type { GitResult, GitRun } from "../src/collect/gitrun.ts";
import { headTree, MAP_MAX_BYTES } from "../src/collect/headtree.ts";
import { build } from "./sim/build/scenario.ts";
import { mapTruth } from "./sim/scenarios/map.ts";
import { headTruth } from "./sim/truth.ts";

const ok = (stdout: string): GitResult => ({ ok: true, code: 0, stdout });
const entry = (mode: string, type: string, size: string, path: string) => `${mode} ${type} ${"a".repeat(40)} ${size.padStart(7)}\t${path}\0`;
/** A runner that answers rev-parse with `prefix` and ls-tree with `entries`, recording what it was asked. */
function fake(prefix: string, entries: string, asked: string[][] = []): GitRun {
  return (_root, args) => {
    asked.push(args);
    return args[0] === "rev-parse" ? ok(`${prefix}\n`) : ok(entries);
  };
}

// @req ARCH-11
test("headTree reads one ls-tree of HEAD: regular files in the universe with their bytes, in path order; links, submodules and other files are not drawn, the rest counted", () => {
  const asked: string[][] = [];
  const t = headTree("/repo", {
    run: fake("", [
      entry("100644", "blob", "120", "src/b.ts"),
      entry("100755", "blob", "40", "bin/run.py"),
      entry("100644", "blob", "10", "src/a b.ts"),
      entry("100644", "blob", "5", "src/new\nline.ts"),
      entry("120000", "blob", "8", "src/link.ts"),
      entry("160000", "commit", "-", "lib/sub"),
      entry("100644", "blob", "900", "README.md"),
      entry("100644", "blob", "70", "package-lock.json"),
      entry("100644", "blob", String(MAP_MAX_BYTES * 3), "src/huge.ts"),
      entry("100644", "blob", "0", "src/empty.ts"),
    ].join(""), asked),
  })!;
  assert.deepEqual(asked, [["rev-parse", "--show-prefix"], ["ls-tree", "-r", "-l", "-z", "--full-tree", "HEAD"]]);
  assert.deepEqual(t.files, [
    { path: "bin/run.py", bytes: 40 },
    { path: "src/a b.ts", bytes: 10 },
    { path: "src/b.ts", bytes: 120 },
    { path: "src/empty.ts", bytes: 0 },
    { path: "src/huge.ts", bytes: MAP_MAX_BYTES },
    { path: "src/new\nline.ts", bytes: 5 },
  ]);
  assert.deepEqual([t.other, t.capped], [2, 0], "the README and the lockfile are counted, links and submodules are not files");
});

// @req ARCH-11
test("headTree: a project below the repository's top sees its own files, relative to it; the project's generated files and a cap are kept out", () => {
  const entries = [entry("100644", "blob", "1", "app/src/a.ts"), entry("100644", "blob", "2", "app/gen/b.ts"), entry("100644", "blob", "3", "other/c.ts"), entry("100644", "blob", "4", "app/src/d.ts"), entry("100644", "blob", "5", "app/z.ts")].join("");
  const t = headTree("/repo/app", { run: fake("app/", entries), generated: (p) => p.startsWith("gen/") })!;
  assert.deepEqual(t.files.map((f) => f.path), ["src/a.ts", "src/d.ts", "z.ts"]);
  assert.equal(t.other, 1, "the generated file is counted; the other project's file is not ours");
  const capped = headTree("/repo/app", { run: fake("app/", entries), max: 2 })!;
  assert.deepEqual([capped.files.map((f) => f.path), capped.capped], [["gen/b.ts", "src/a.ts"], 2], "the first files by path, the rest counted");
});

// @req ARCH-11
test("headTree is null when git fails (no repository, no commit yet): a failure is never read as an empty tree", () => {
  const fail: GitRun = () => ({ ok: false, code: 128, stdout: "" });
  assert.equal(headTree("/repo", { run: fail }), null);
  const noHead: GitRun = (_r, args) => (args[0] === "rev-parse" ? ok("\n") : { ok: false, code: 128, stdout: "" });
  assert.equal(headTree("/repo", { run: noHead }), null);
});

// @req ARCH-11 DEF-6
test("the fallback universe: headTree on a built scenario gives exactly its declared universe with each file's declared bytes, at the top and from a folder below it", () => {
  const dir = join(realpathSync(mkdtempSync(join(tmpdir(), "wit-headtree-"))), "repo");
  build(mapTruth, dir);
  const truth = headTruth(mapTruth);
  const t = headTree(dir)!;
  assert.deepEqual(Object.fromEntries(t.files.map((f) => [f.path, f.bytes])), truth.area);
  assert.equal(t.files.length, truth.universe.length);
  assert.equal(t.other, mapTruth.expect.head!.outside!.length, "each declared outsider is counted, the symlink is not a file");
  const below = headTree(join(dir, "src"))!;
  assert.deepEqual(below.files.map((f) => f.path), truth.universe.filter((p) => p.startsWith("src/")).map((p) => p.slice(4)));
});
