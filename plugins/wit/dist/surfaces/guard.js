/**
 * `wit guard`: an opt-in check that the staged change doesn't weaken the tests. It reads
 * `git diff --cached` and fails when a test is skipped or disabled, or an assertion is removed, in a
 * test file (the testsNotWeakened guardrail, QUAL-7). Run it from a pre-commit hook or by hand.
 */
import { spawnSync } from "node:child_process";
import { testsNotWeakened } from "../improve/guardrails.js";

/** The staged diff of the repository at `root`, or an Error when git can't give one. */
export function stagedDiff(root        , git = "git")                 {
  const r = spawnSync(git, ["-C", root, "diff", "--cached", "--no-color", "--no-ext-diff"], { encoding: "utf8", maxBuffer: 256 * 1024 * 1024 });
  if (r.error) return r.error;
  if (r.status !== 0) return new Error(r.stderr.trim() || `git diff exited ${r.status}`);
  return r.stdout;
}

/** The guard's verdict: exit code (0 ok, 1 tests weakened, 2 no diff could be read) and what to print. */
export function guard(root        , read                                   = stagedDiff)                                    {
  const diff = read(root);
  if (diff instanceof Error) return { code: 2, lines: [`wit guard: couldn't read the staged diff in ${root}: ${diff.message}`] };
  const results = testsNotWeakened(diff);
  const bad = results.filter((r) => !r.ok);
  if (!bad.length) return { code: 0, lines: ["wit guard: ok, the staged change keeps every test and assertion."] };
  return {
    code: 1,
    lines: [
      `wit guard: the staged change weakens the tests (${bad.length} problem${bad.length === 1 ? "" : "s"}):`,
      ...bad.map((r) => `  ${r.rule === "tests.not-skipped" ? "skipped" : "assertion removed"}  ${r.detail}`),
      "Restore the tests, or commit with --no-verify if this is deliberate (and say why in the message).",
    ],
  };
}
