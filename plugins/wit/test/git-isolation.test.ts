// A run inside a git hook or under `git bisect run` inherits GIT_DIR, GIT_INDEX_FILE and the like. Every
// git the tests run (the e2e and sim seeds, the SDLC repos, the TDD evidence script) and every git Wit
// runs must still work in the repository it was given, never the one those variables name: a seed once
// set core.bare=true on the real repository and wrote refs into it.
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, renameSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { test } from "node:test";
import { isolatedGitEnv } from "../src/core/gitenv.ts";
import { runGit } from "../src/collect/gitrun.ts";
import { gitCommonDir, mainCheckout } from "../src/core/paths.ts";
import { envFor, seedProject } from "./e2e/fixtures.ts";
import { commit as flowCommit, shaOf } from "./e2e/req-flow-seed.ts";
import { seedQuality } from "./e2e/req-flow-quality-seed.ts";
import { commit as shellCommit, NOW } from "./e2e/req-shell-seed.ts";
import { Repo } from "./sdlc-helpers.ts";
import { fastImport, stream } from "./sim/build/fastimport.ts";
import { simulate, SIZES } from "./sim/project.ts";
import { evidence, removeLive } from "../../../scripts/tdd-evidence-lib.ts";

const REPO = resolve(import.meta.dirname, "..", "..", "..");
const scratch = (p: string) => realpathSync(mkdtempSync(join(tmpdir(), p)));
/** The environment with no git variables at all, for the test's own reads (independent of the helper under test). */
const plain = (): NodeJS.ProcessEnv => Object.fromEntries(Object.entries(process.env).filter(([k]) => !k.startsWith("GIT_")));
const git = (cwd: string, ...a: string[]) => execFileSync("git", ["-c", "user.name=d", "-c", "user.email=d@x", "-c", "commit.gpgsign=false", ...a], { cwd, env: plain(), encoding: "utf8" }).trim();
const commits = (root: string) => Number(git(root, "rev-list", "--count", "--all"));

/** Every file under `dir` with a hash of its bytes: any write into the decoy changes it. */
function snapshot(dir: string, out: Record<string, string> = {}, base = dir): Record<string, string> {
  for (const name of readdirSync(dir).sort()) {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) snapshot(p, out, base);
    else out[p.slice(base.length)] = createHash("sha1").update(readFileSync(p)).digest("hex");
  }
  return out;
}

/** A repository with one commit, named by GIT_DIR and GIT_INDEX_FILE while `run` runs; asserts nothing wrote into it. */
async function underDecoy<T>(run: () => T | Promise<T>): Promise<T> {
  const decoy = scratch("wit-decoy-");
  git(decoy, "init", "-q", "-b", "main");
  writeFileSync(join(decoy, "decoy.txt"), "decoy\n");
  git(decoy, "add", "-A");
  git(decoy, "commit", "-q", "-m", "decoy");
  const before = snapshot(decoy);
  const set = { GIT_DIR: join(decoy, ".git"), GIT_INDEX_FILE: join(decoy, ".git", "index") };
  Object.assign(process.env, set);
  try {
    return await run();
  } finally {
    for (const k of Object.keys(set)) delete process.env[k];
    assert.deepEqual(snapshot(decoy), before, "the repository GIT_DIR names is untouched");
    assert.equal(git(decoy, "config", "--bool", "core.bare"), "false");
    rmSync(decoy, { recursive: true, force: true });
  }
}

const LOCATION = ["GIT_DIR", "GIT_WORK_TREE", "GIT_INDEX_FILE", "GIT_COMMON_DIR", "GIT_OBJECT_DIRECTORY", "GIT_ALTERNATE_OBJECT_DIRECTORIES", "GIT_NAMESPACE", "GIT_CEILING_DIRECTORIES", "GIT_DISCOVERY_ACROSS_FILESYSTEM", "GIT_PREFIX", "GIT_QUARANTINE_PATH", "GIT_CONFIG_PARAMETERS", "GIT_CONFIG_COUNT", "GIT_CONFIG_KEY_0", "GIT_CONFIG_VALUE_0", "GIT_EXEC_PATH", "GIT_REPLACE_REF_BASE", "GIT_SHALLOW_FILE"];
const KEPT = { PATH: "/bin", HOME: "/h", GIT_AUTHOR_NAME: "a", GIT_AUTHOR_EMAIL: "a@x", GIT_AUTHOR_DATE: "@1 +0000", GIT_COMMITTER_NAME: "c", GIT_COMMITTER_EMAIL: "c@x", GIT_COMMITTER_DATE: "@2 +0000", GIT_CONFIG_NOSYSTEM: "1", GIT_CONFIG_GLOBAL: "/dev/null", GIT_CONFIG_SYSTEM: "/dev/null", GIT_TERMINAL_PROMPT: "0", GIT_ASKPASS: "true", GIT_SSH_COMMAND: "ssh -oBatchMode=yes", GIT_NO_LAZY_FETCH: "1" };

// @req PRIV-7 DATA-3
test("the isolated git environment drops every git variable that could point git at another repository and keeps identity, config files and the no-prompt, no-fetch settings", () => {
  const given: NodeJS.ProcessEnv = { ...KEPT, ...Object.fromEntries(LOCATION.map((k) => [k, "/elsewhere"])), UNSET: undefined };
  const copy = { ...given };
  const env = isolatedGitEnv(given);
  for (const k of LOCATION) assert.ok(!(k in env), `${k} is dropped`);
  assert.deepEqual(env, { ...KEPT, UNSET: undefined });
  assert.deepEqual(given, copy, "the caller's environment is not changed");
});

// @req PRIV-7
test("the e2e seed, its follow-up commits and the server's environment stay in their own repository when GIT_DIR names another", async () => {
  const tmp = scratch("wit-iso-e2e-");
  try {
    const root = await underDecoy(async () => {
      const root = await seedProject(tmp, { extra: (r, t) => seedQuality(r, t) });
      shellCommit(root, tmp, NOW - 5_000, "feat: shell", "body", { "s.ts": "export const s = 1;\n" });
      flowCommit(root, tmp, NOW - 4_000, "feat: flow", () => writeFileSync(join(root, "f.ts"), "export const f = 1;\n"));
      assert.match(shaOf(root, "feat: flow"), /^[0-9a-f]{40}$/);
      for (const k of LOCATION) assert.ok(!(k in envFor(tmp, root)), `the server is not given ${k}`);
      return root;
    });
    assert.ok(commits(root) >= 8, "the seed's own repository has its commits");
    assert.equal(git(root, "config", "--bool", "core.bare"), "false");
  } finally {
    rmSync(tmp, { recursive: true, force: true });
  }
});

// @req PRIV-7
test("the simulated project's history and the fast-import builds stay in their own repository when GIT_DIR names another", async () => {
  const tmp = scratch("wit-iso-sim-");
  try {
    const tiny = { ...SIZES, small: { days: 3, sessions: 2, commits: 6, modules: 2 } };
    const root = await underDecoy(() => seedProject(tmp, { extra: (r, t) => void simulate(r, t, "small", [], tiny) }));
    assert.ok(commits(root) >= 7);
    const built = join(tmp, "built");
    await underDecoy(() => fastImport(built, stream([{ mark: 1, branch: "main", at: NOW, msg: "a", parents: [], files: { "a.txt": "a\n" } }])));
    assert.equal(commits(built), 1);
  } finally {
    rmSync(tmp, { recursive: true, force: true });
  }
});

// @req PRIV-7
test("the SDLC tests' throwaway repositories stay their own when GIT_DIR names another", async () => {
  const r = await underDecoy(() => {
    const r = new Repo();
    r.commit("one", { "a.txt": "a" }, NOW);
    r.tag("v1", NOW);
    return r;
  });
  assert.equal(commits(r.root), 1);
  assert.equal(git(r.root, "tag"), "v1");
});

// @req PRAC-22
test("TDD evidence reads the repository it is given and runs its tests without the caller's GIT_DIR", async () => {
  const root = scratch("wit-iso-tdd-");
  try {
    git(root, "init", "-q", "-b", "main");
    writeFileSync(join(root, "package.json"), `{"type":"module"}\n`);
    git(root, "add", "-A");
    git(root, "commit", "-q", "-m", "base");
    const base = git(root, "rev-parse", "HEAD");
    mkdirSync(join(root, "test"));
    writeFileSync(join(root, "test", "env.test.ts"), `import assert from "node:assert/strict";\nimport { test } from "node:test";\ntest("no repository override", () => assert.equal(process.env.GIT_DIR, undefined));\n`);
    git(root, "add", "-A");
    git(root, "commit", "-q", "-m", "an env test");
    const out = await underDecoy(() => evidence({ repo: root, range: `${base}..HEAD`, runLimitMs: 30_000 }));
    assert.deepEqual(out.map((c) => [c.subject, c.verdict, c.green]), [["an env test", "tests already passed without the change", ["test/env.test.ts > no repository override"]]]);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

/**
 * A node test that says it has started, then waits to be let go: it holds a TDD evidence run in flight. It gives up
 * after `deadlineMs` on its own, so a held child still exits if the test holding it is killed and never lets it go
 * (the run's test processes are detached, and the runner's test timeout cancels the test but not its loop).
 */
const holdTest = (started: string, go: string, deadlineMs: number) =>
  `import { existsSync, writeFileSync } from "node:fs";\nimport { test } from "node:test";\ntest("hold", async () => { writeFileSync(${JSON.stringify(started)}, ""); for (const end = Date.now() + ${deadlineMs}; !existsSync(${JSON.stringify(go)}) && Date.now() < end; ) await new Promise((r) => setTimeout(r, 50)); });\n`;

/** The worktrees of `root` (its own checkout first). */
const worktreesOf = (root: string) => git(root, "worktree", "list", "--porcelain").split("\n").flatMap((l) => (l.startsWith("worktree ") ? [l.slice("worktree ".length)] : []));

/**
 * A TDD evidence run over one commit whose test is held: `during` runs once the run has added its parent and
 * commit worktrees, then the test is let go and the run finishes (its own errors swallowed: `during` may pull its
 * worktrees away). A run that fails, or ends, before the held test starts says so at once, not after a 60 s wait.
 */
async function whileHeld(during: (root: string) => void): Promise<void> {
  const root = scratch("wit-iso-tdd-int-");
  const signal = scratch("wit-iso-tdd-sig-");
  try {
    git(root, "init", "-q", "-b", "main");
    writeFileSync(join(root, "package.json"), `{"type":"module"}\n`);
    git(root, "add", "-A");
    git(root, "commit", "-q", "-m", "base");
    const base = git(root, "rev-parse", "HEAD");
    mkdirSync(join(root, "test"));
    // 50 s: inside the runner's 60 s test timeout.
    const started = join(signal, "started"), go = join(signal, "go");
    writeFileSync(join(root, "test", "hold.test.ts"), holdTest(started, go, 50_000));
    git(root, "add", "-A");
    git(root, "commit", "-q", "-m", "a held test");
    let failed: unknown;
    let done = false;
    const run = evidence({ repo: root, range: `${base}..HEAD`, runLimitMs: 60_000 })
      .catch((e: unknown) => void (failed = e))
      .finally(() => void (done = true));
    try {
      for (const t0 = Date.now(); !existsSync(started); await new Promise((r) => setTimeout(r, 50))) {
        assert.ifError(failed);
        assert.ok(!done, "the run ended before the held test started");
        assert.ok(Date.now() - t0 < 60_000, "the held test started");
      }
      during(root);
    } finally {
      writeFileSync(go, "");
      await run;
    }
  } finally {
    rmSync(root, { recursive: true, force: true });
    rmSync(signal, { recursive: true, force: true });
  }
}

// @req PRAC-22
test("a held test lets itself go at its deadline when nothing ever lets it go", () => {
  const dir = scratch("wit-iso-hold-");
  try {
    const started = join(dir, "started"), go = join(dir, "go"), file = join(dir, "hold.test.ts");
    writeFileSync(file, holdTest(started, go, 300));
    const env = plain();
    for (const k of ["NODE_TEST_CONTEXT", "NODE_OPTIONS", "NODE_V8_COVERAGE"]) delete env[k];
    const r = spawnSync(process.execPath, ["--test", file], { env, encoding: "utf8", timeout: 20_000 });
    assert.equal(r.status, 0, `the held test exits on its own: ${r.error?.message ?? ""}${r.stdout}${r.stderr}`);
    assert.ok(existsSync(started) && !existsSync(go), "it started and nothing let it go");
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

// @req PRIV-7 PRAC-22
test("an interrupted TDD evidence run removes its worktrees from the repository it was given, not the one GIT_DIR names", async () => {
  await underDecoy(() =>
    whileHeld((root) => {
      assert.equal(worktreesOf(root).length, 3, "the run added its parent and commit worktrees");
      removeLive();
      assert.equal(worktreesOf(root).length, 1, "the given repository has no leftover worktrees");
    }),
  );
});

// @req PRAC-22
test("an interrupted TDD evidence run still removes its temporary folder when git can't reach the repository", async () => {
  await whileHeld((root) => {
    const tmps = [...new Set(worktreesOf(root).slice(1).map((w) => dirname(w)))];
    assert.equal(tmps.length, 1, "the run's worktrees share one temporary folder");
    // A .git file naming a missing folder: every git in the repository fails (and none climbs to a repository above it).
    renameSync(join(root, ".git"), join(root, ".git-aside"));
    writeFileSync(join(root, ".git"), `gitdir: ${join(root, "no-such-git")}\n`);
    try {
      assert.throws(() => execFileSync("git", ["worktree", "prune"], { cwd: root, env: plain(), stdio: "ignore" }), "git can't reach the repository");
      assert.doesNotThrow(() => removeLive());
      assert.ok(!existsSync(tmps[0]!), "the temporary folder is gone");
    } finally {
      rmSync(join(root, ".git"));
      renameSync(join(root, ".git-aside"), join(root, ".git"));
    }
    git(root, "worktree", "prune");
    assert.equal(worktreesOf(root).length, 1, "with git back, nothing is left behind");
  });
});

// @req PRIV-7
test("the test preload and the browser tests' config clear the git location variables a hook or bisect left in the environment", () => {
  const dir = scratch("wit-iso-pre-");
  try {
    const file = join(dir, "env.test.ts");
    writeFileSync(file, `import assert from "node:assert/strict";\nimport { test } from "node:test";\ntest("clean", () => { for (const k of ${JSON.stringify(LOCATION)}) assert.equal(process.env[k], undefined, k); assert.equal(process.env.GIT_AUTHOR_NAME, "kept"); });\n`);
    const env: NodeJS.ProcessEnv = { ...plain(), ...Object.fromEntries(LOCATION.map((k) => [k, join(dir, "nowhere")])), GIT_AUTHOR_NAME: "kept" };
    for (const k of ["NODE_TEST_CONTEXT", "NODE_OPTIONS", "NODE_V8_COVERAGE", "WIT_TEST_HOME"]) delete env[k];
    const pre = spawnSync(process.execPath, ["--test", "--import", join(REPO, "plugins", "wit", "test", "setup.ts"), file], { env, encoding: "utf8" });
    assert.equal(pre.status, 0, pre.stdout + pre.stderr);
    const probe = `await import(${JSON.stringify(join(REPO, "playwright.config.ts"))}); console.log(JSON.stringify(${JSON.stringify(LOCATION)}.filter((k) => k in process.env)), process.env.GIT_AUTHOR_NAME);`;
    const pw = spawnSync(process.execPath, ["--no-warnings", "--input-type=module", "-e", probe], { env: { ...env, CHROME_PATH: "/nonexistent" }, encoding: "utf8", cwd: REPO });
    assert.equal(pw.status, 0, pw.stderr);
    assert.match(pw.stdout, /^\[\] kept$/m);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

// @req DATA-3
test("Wit's git runner and project lookup read the folder they were asked about, whatever GIT_DIR or GIT_WORK_TREE say", async () => {
  const r = new Repo();
  const sha = r.commit("mine", { "a.txt": "a" }, NOW);
  const root = realpathSync(r.root);
  const sub = join(root, "sub");
  mkdirSync(sub);
  await underDecoy(() => {
    process.env.GIT_WORK_TREE = process.env.GIT_DIR!.slice(0, -"/.git".length);
    try {
      assert.deepEqual(runGit(root, ["rev-parse", "HEAD"]), { ok: true, code: 0, stdout: `${sha}\n` });
      assert.equal(gitCommonDir(sub), join(root, ".git"));
      assert.equal(mainCheckout(sub), root);
    } finally {
      delete process.env.GIT_WORK_TREE;
    }
  });
});
