// The SDLC tests' throwaway repositories go away with the test file's process: a run leaves no wit-repo-* folders.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";

// @req PRIV-7
test("a Repo's folder is removed when the test process that made it exits", () => {
  const helpers = JSON.stringify(join(import.meta.dirname, "sdlc-helpers.ts"));
  const made = `const { Repo } = await import(${helpers}); const r = new Repo(); r.commit("one", { "a.txt": "a" }, 1_000_000); console.log(r.root);`;
  const out = spawnSync(process.execPath, ["--no-warnings", "--input-type=module", "-e", made], { encoding: "utf8" });
  assert.equal(out.status, 0, out.stderr);
  const root = out.stdout.trim();
  assert.match(root, /wit-repo-/);
  assert.ok(!existsSync(root), `${root} is gone`);
});
