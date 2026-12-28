/**
 * What a Replay TDD run of a commit would do, read before it starts (PRAC-31, §7): the commit, its
 * parent and changed files from git, the command from `wit.json` (read afresh by the caller) or the
 * stack's default, and whether its dependencies are the working tree's (the lockfiles' hash, the cache
 * key's third part). Reads only: git, and the working tree's top-level names and lockfiles.
 */
import { createHash } from "node:crypto";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { argvHash,                  replayPlan } from "../../analyze/replay-command.js";
import { NOT_RUNNABLE } from "../../analyze/tdd-replay.js";
import {              runGit } from "../../collect/gitrun.js";
                                                         

/** A commit made ready to replay: why it can't run (a verdict, recorded without running), or null. */
                                                                                                                                            

const hashOf = (parts                           ) =>
  parts.length ? createHash("sha256").update(parts.map(([name, text]) => `${name}\0${text ?? "\0missing"}\0`).join("")).digest("hex") : "";

/** `ref`'s replay in `root` under `cfg`; `Invalid: …` when it names no commit. */
export function prepare(root        , ref        , cfg              , git         = runGit)           {
  const at = git(root, ["rev-parse", "--verify", "--quiet", `${ref}^{commit}`]);
  if (!at.ok) throw new Error(`Invalid: no commit ${ref} in this project`);
  const sha = at.stdout.trim();
  const up = git(root, ["rev-parse", "--verify", "--quiet", `${sha}^`]);
  const parent = up.ok ? up.stdout.trim() : null;
  const changed = git(root, ["diff-tree", "--no-commit-id", "-r", "--name-only", "--diff-filter=AMRC", "--root", sha]).stdout.split("\n").filter(Boolean);
  const plan = replayPlan(readdirSync(root), changed, cfg);
  // The cache key's lockfile hash is the working tree's: its dependencies are the ones linked in.
  const lockfileHash = hashOf(plan.lockfiles.map((l) => [l, readFileSync(join(root, l), "utf8")]));
  const atCommit = hashOf(plan.lockfiles.map((l) => {
    const r = git(root, ["show", `${sha}:${l}`]);
    return [l, r.ok ? r.stdout : null];
  }));
  const why = !plan.argv
    ? plan.files.length ? NOT_RUNNABLE("no test command") : "no tests"
    : parent === null ? NOT_RUNNABLE("the first commit has no parent")
    : atCommit !== lockfileHash ? NOT_RUNNABLE("dependencies differ")
    : null;
  return { sha, parent, plan, argvHash: argvHash(plan.argv ?? []), lockfileHash, why };
}
