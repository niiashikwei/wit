import { test } from "node:test";
import assert from "node:assert/strict";
import { gitArgv, gitEnv, parseGitVersion, runGit, type GitCaps } from "../src/collect/gitrun.ts";
import { Repo, tmp } from "./sdlc-helpers.ts";

const T0 = Date.UTC(2026, 0, 5);
const caps = (v: [number, number, number]): GitCaps => ({ version: v });

// @req DATA-3
test("git's version is read from Apple, Windows and plain builds, and anything else is unknown", () => {
  assert.deepEqual(parseGitVersion("git version 2.54.0\n"), [2, 54, 0]);
  assert.deepEqual(parseGitVersion("git version 2.39.5 (Apple Git-154)"), [2, 39, 5]);
  assert.deepEqual(parseGitVersion("git version 2.45.1.windows.1"), [2, 45, 1]);
  assert.deepEqual(parseGitVersion("git version 2.24"), [2, 24, 0]);
  assert.equal(parseGitVersion("not git"), null);
});

// @req DATA-3
test("every machine-read git call pins its output config, and asks for no lazy fetch only where git knows the flag", () => {
  const argv = gitArgv(["log", "-1"], caps([2, 44, 0]));
  assert.equal(argv[0], "--no-lazy-fetch");
  assert.deepEqual(argv.slice(-2), ["log", "-1"]);
  for (const pin of ["color.ui=never", "core.quotepath=off", "log.showSignature=false", "log.decorate=no", "i18n.logOutputEncoding=UTF-8", "core.fsmonitor=false", "diff.renames=true", "diff.relative=false", "log.showRoot=true", "diff.algorithm=myers", "diff.suppressBlankEmpty=false", "diff.orderFile=/dev/null", "core.attributesFile=/dev/null", "diff.indentHeuristic=true", "diff.submodule=short"])
    assert.ok(argv.includes(pin) && argv[argv.indexOf(pin) - 1] === "-c", pin);
  assert.ok(!gitArgv(["log"], caps([2, 43, 9])).includes("--no-lazy-fetch"), "older git would refuse an unknown top-level flag");
  assert.ok(!gitArgv(["log"], { version: null }).includes("--no-lazy-fetch"));
});

// @req DATA-3 PRIV-5
test("git runs in the C locale with no prompts, no password helper and no network fetch of missing objects", () => {
  const env = gitEnv({ PATH: "/bin", LANG: "fr_FR.UTF-8", GIT_TERMINAL_PROMPT: "1" });
  assert.equal(env.PATH, "/bin");
  assert.equal(env.LC_ALL, "C");
  assert.equal(env.GIT_NO_LAZY_FETCH, "1");
  assert.equal(env.GIT_TERMINAL_PROMPT, "0");
  assert.equal(env.GIT_SSH_COMMAND, "ssh -oBatchMode=yes");
  assert.ok(env.GIT_ASKPASS, "a password helper that answers nothing");
});

// @req DATA-3
test("a git run says whether it succeeded and with which exit code, so a failure never reads as empty output", () => {
  const r = new Repo();
  const a = r.commit("a", { "a.txt": "a" }, T0);
  const b = r.commit("b", { "b.txt": "b" }, T0 + 1000);
  const head = runGit(r.root, ["rev-parse", "HEAD"]);
  assert.deepEqual(head, { ok: true, code: 0, stdout: `${b}\n` });
  assert.deepEqual(runGit(r.root, ["merge-base", "--is-ancestor", b, a]), { ok: false, code: 1, stdout: "" }, "exit 1 is the only 'not an ancestor'");
  const bad = runGit(r.root, ["merge-base", "--is-ancestor", "f".repeat(40), b]);
  assert.equal(bad.ok, false);
  assert.equal(bad.code, 128, "an unknown commit is an error, not 'not an ancestor'");
  assert.equal(runGit(tmp(), ["rev-parse", "HEAD"]).code, 128, "outside a repository");
  const big = "x".repeat(70_000) + "\n";
  r.commit("big", { "big.txt": big.repeat(40) }, T0 + 2000);
  assert.equal(runGit(r.root, ["show", "HEAD:big.txt"]).stdout.length, big.length * 40, "no output cap");
});

// @req DATA-3
test("a diff runs under the pins and shows the change", () => {
  const r = new Repo();
  r.commit("a", { "a.txt": "a\n" }, T0);
  r.write("a.txt", "b\n");
  const d = runGit(r.root, ["diff", "--no-ext-diff", "--no-textconv", "--no-color", "HEAD"]);
  assert.equal(d.ok, true);
  assert.match(d.stdout, /^\+b$/m);
  assert.equal(runGit(r.root, ["diff", "HEAD"]).ok, true, "no pin names an external diff tool");
});

// @req DATA-3
test("a git that cannot be started reads as a failed run with no exit code", () => {
  assert.deepEqual(runGit(tmp(), ["status"], { bin: "/nonexistent/git" }), { ok: false, code: null, stdout: "" });
});
