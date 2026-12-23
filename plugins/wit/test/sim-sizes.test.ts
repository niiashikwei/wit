// The simulated project's sizes (DEF-6): small and large for a month and a year of history, and xl,
// HEAD at scale (20,000 code files in a tree of 100,000 paths), built through the fast-import stream
// because writing files one by one can't reach it. npm test checks xl's declaration and a scaled-down
// build; the full xl is built only by `npm run sim -- xl` and `npm run bench:sim -- xl`.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, realpathSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test, { after } from "node:test";
import { runGit } from "./sim/build/fastimport.ts";
import { parseSize, simulate, SIZES } from "./sim/project.ts";
import { XL, xlScenario } from "./sim/scenarios/xl.ts";
import { headTruth } from "./sim/truth.ts";

const scratch = realpathSync(mkdtempSync(join(tmpdir(), "wit-sim-sizes-")));
const path = process.env.PATH;
after(() => {
  process.env.PATH = path;
  rmSync(scratch, { recursive: true, force: true });
});

// @req DEF-6
test("xl is a size: its HEAD is declared with 20,000 code files in 100,000 paths over a few commits", () => {
  assert.ok("xl" in SIZES);
  assert.deepEqual(XL, { code: 20_000, paths: 100_000 });
  assert.deepEqual(SIZES.xl.tree, XL);
  const s = xlScenario();
  assert.ok(s.steps.length >= 2 && s.steps.length <= 5, "a few commits");
  const head = headTruth(s);
  assert.equal(head.files.length, 100_000);
  assert.equal(head.files.filter((p) => p.endsWith(".ts")).length, 20_000);
  assert.equal(SIZES.small.tree, undefined, "small and large write their code file by file");
});

// @req DEF-6
test("a scaled-down xl builds through fast-import: HEAD holds exactly the declared paths and the checkout's own files", () => {
  const tmp = join(scratch, "xl");
  const root = join(tmp, "work", "proj");
  // As the e2e fixture seeds it: a project with Claude Code settings.
  mkdirSync(join(root, ".claude"), { recursive: true });
  const tree = { code: 30, paths: 120 };
  const made = simulate(root, tmp, "xl", [], { ...SIZES, xl: { ...SIZES.xl, tree } });
  const files = runGit(root, ["ls-tree", "-r", "--name-only", "HEAD"]).trim().split("\n");
  assert.deepEqual(files.sort(), [...headTruth(xlScenario(tree)).files, ".claude/wit.json"].sort());
  assert.equal(made.files, 30, "the code files");
  assert.equal(made.truth.mainCommits.length, xlScenario(tree).steps.length);
  assert.equal(runGit(root, ["status", "--porcelain", "--untracked-files=no"]), " M .claude/wit.json\n", "only the settings written after the history, as for every size");
});

// @req DEF-6
test("npm run sim and bench:sim take small, large or xl, and refuse any other size before building anything", () => {
  assert.deepEqual(["small", "large", "xl"].map((s) => parseSize(s, "small")), ["small", "large", "xl"]);
  assert.equal(parseSize(undefined, "large"), "large");
  assert.throws(() => parseSize("huge", "small"), /size is small, large or xl, not huge/);
  for (const cli of ["serve.ts", "bench.ts"]) {
    const r = spawnSync(process.execPath, ["--no-warnings", join(import.meta.dirname, "sim", cli), "huge", join(scratch, cli)], { encoding: "utf8" });
    assert.notEqual(r.status, 0, cli);
    assert.match(r.stderr, /size is small, large or xl, not huge/, cli);
  }
});
