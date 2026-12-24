// The simulated project's sizes (DEF-6): small and large for a month and a year of history, and xl,
// history at scale (20,000 code files in a tree of 100,000 paths over 20,000 commits, one of them a
// 10,000-file flat folder), with xl/4 the same tree over a quarter of the history for PERF-8's
// linearity row; both are built through the fast-import stream because writing files one by one can't
// reach them. npm test checks their declarations and a scaled-down build; the full builds are made only
// by `npm run sim -- xl` (or xl/4) and `npm run bench:sim -- xl` (or xl/4).
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, realpathSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test, { after } from "node:test";
import { runGit } from "./sim/build/fastimport.ts";
import { folderName, parseSize, simulate, SIZES } from "./sim/project.ts";
import { XL, XL4, xlScenario } from "./sim/scenarios/xl.ts";
import { headTruth } from "./sim/truth.ts";

const scratch = realpathSync(mkdtempSync(join(tmpdir(), "wit-sim-sizes-")));
const path = process.env.PATH;
after(() => {
  process.env.PATH = path;
  rmSync(scratch, { recursive: true, force: true });
});

// @req DEF-6
test("xl is a size: 20,000 code files in 100,000 paths at HEAD over 20,000 commits, one a flat folder of 10,000 files; xl/4 is the same tree over a quarter of the history", () => {
  assert.deepEqual(XL, { code: 20_000, paths: 100_000, commits: 20_000, flat: 10_000 });
  assert.deepEqual(XL4, { ...XL, commits: 5_000 });
  assert.deepEqual([SIZES.xl.tree, SIZES["xl/4"].tree], [XL, XL4]);
  assert.deepEqual([SIZES.xl.commits, SIZES["xl/4"].commits], [20_000, 5_000]);
  const [s, q] = [xlScenario(), xlScenario(XL4)];
  assert.deepEqual([s.steps.length, q.steps.length], [20_000, 5_000]);
  const head = headTruth(s);
  assert.equal(head.files.length, 100_000);
  assert.equal(head.files.filter((p) => p.endsWith(".ts")).length, 20_000);
  assert.deepEqual(headTruth(q).files, head.files, "xl/4 ends at the same tree");
  const flat = s.steps.filter((st) => Object.keys(st.files).length === 10_000);
  assert.equal(flat.length, 1, "one commit adds the flat folder");
  assert.ok(Object.keys(flat[0]!.files).every((p) => /^src\/flat\/f\d+\.ts$/.test(p)), "all of it in one folder");
  assert.ok(s.steps.every((st, i) => !i || st.at > s.steps[i - 1]!.at), "one commit after another");
  assert.equal(SIZES.small.tree, undefined, "small and large write their code file by file");
});

// @req DEF-6
test("a scaled-down xl builds through fast-import: one commit per declared step, the flat folder in one of them, and a HEAD holding exactly the declared paths and the checkout's own files", () => {
  const tmp = join(scratch, "xl");
  const root = join(tmp, "work", "proj");
  // As the e2e fixture seeds it: a project with Claude Code settings.
  mkdirSync(join(root, ".claude"), { recursive: true });
  const tree = { code: 30, paths: 120, commits: 12, flat: 10 };
  const made = simulate(root, tmp, "xl", [], { ...SIZES, xl: { ...SIZES.xl, commits: tree.commits, tree } });
  const files = runGit(root, ["ls-tree", "-r", "--name-only", "HEAD"]).trim().split("\n");
  assert.deepEqual(files.sort(), [...headTruth(xlScenario(tree)).files, ".claude/wit.json"].sort());
  assert.equal(made.files, 30, "the code files");
  assert.equal(made.truth.mainCommits.length, 12);
  assert.equal(runGit(root, ["rev-list", "--count", "HEAD"]).trim(), "12", "one commit per declared step");
  const added = runGit(root, ["log", "--format=", "--diff-filter=A", "--name-only", "--", "src/flat"]).trim().split("\n");
  assert.equal(added.length, 10, "the flat folder, added in one commit");
  assert.equal(runGit(root, ["log", "--format=%H", "--", "src/flat"]).trim().split("\n").length, 1);
  assert.equal(runGit(root, ["status", "--porcelain", "--untracked-files=no"]), " M .claude/wit.json\n", "only the settings written after the history, as for every size");
});

// @req DEF-6
test("npm run sim and bench:sim take small, large, xl or xl/4, and refuse any other size before building anything; a size names its folder without a slash", () => {
  assert.deepEqual(["small", "large", "xl", "xl/4"].map((s) => parseSize(s, "small")), ["small", "large", "xl", "xl/4"]);
  assert.equal(parseSize(undefined, "large"), "large");
  assert.throws(() => parseSize("huge", "small"), /size is small, large, xl or xl\/4, not huge/);
  assert.deepEqual(["small", "xl", "xl/4"].map((s) => folderName(parseSize(s, "small"))), ["small", "xl", "xl-4"]);
  for (const cli of ["serve.ts", "bench.ts"]) {
    const r = spawnSync(process.execPath, ["--no-warnings", join(import.meta.dirname, "sim", cli), "huge", join(scratch, cli)], { encoding: "utf8" });
    assert.notEqual(r.status, 0, cli);
    assert.match(r.stderr, /size is small, large, xl or xl\/4, not huge/, cli);
  }
});
