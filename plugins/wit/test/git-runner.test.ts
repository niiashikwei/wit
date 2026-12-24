import { test } from "node:test";
import assert from "node:assert/strict";
import { gitArgv, gitEnv, headRef, headSha, parseGitVersion, runGit, streamGit, type GitCaps } from "../src/collect/gitrun.ts";
import { mkdirSync } from "node:fs";
import { join } from "node:path";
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
test("a git run can be given its standard input (cat-file --batch-check reads object ids from it); without one, git reads nothing", () => {
  const r = new Repo();
  const c = r.commit("a", { "a.txt": "hello\n" }, T0);
  const blob = runGit(r.root, ["rev-parse", `${c}:a.txt`]).stdout.trim();
  const ids = `${blob}\n${"0".repeat(40)}\n`;
  assert.deepEqual(runGit(r.root, ["cat-file", "--batch-check"], { input: ids }), { ok: true, code: 0, stdout: `${blob} blob 6\n${"0".repeat(40)} missing\n` });
  assert.deepEqual(runGit(r.root, ["cat-file", "--batch-check"]), { ok: true, code: 0, stdout: "" });
});

// @req DATA-3
test("a git that cannot be started reads as a failed run with no exit code", () => {
  assert.deepEqual(runGit(tmp(), ["status"], { bin: "/nonexistent/git" }), { ok: false, code: null, stdout: "" });
});

// @req DATA-3 PRIV-5
test("a streaming git run hands its output over as it comes, under the same pins and environment, and says how it ended", async () => {
  const r = new Repo();
  for (let i = 0; i < 4; i++) r.commit(`c${i} é`, { [`f${i}.txt`]: "é\n".repeat(30_000) }, T0 + i * 1000);
  const parts: string[] = [];
  const s = streamGit(r.root, ["log", "--format=%s", "-p"], (text) => void parts.push(text));
  assert.deepEqual(await s.done, { ok: true, code: 0 });
  assert.ok(parts.length > 1, "in pieces, as git writes them");
  const all = parts.join("");
  assert.equal(all, runGit(r.root, ["log", "--format=%s", "-p"]).stdout, "the same text a one-shot run gives, accents intact across pieces");
  const failed = streamGit(r.root, ["log", "no-such-ref"], () => {});
  assert.deepEqual(await failed.done, { ok: false, code: 128 }, "a failure is never empty output");
  assert.deepEqual(await streamGit(tmp(), ["status"], () => {}, { bin: "/nonexistent/git" }).done, { ok: false, code: null }, "nor is a git that can't start");
  const pinned: string[] = [];
  assert.deepEqual(await streamGit(r.root, ["config", "color.ui"], (t) => void pinned.push(t)).done, { ok: true, code: 0 });
  assert.equal(pinned.join(""), "never\n", "the pins apply");
  const seen: string[] = [];
  const held = streamGit(r.root, ["log", "-p"], (t) => {
    seen.push(t);
    held.pause();
    setTimeout(() => held.resume(), 1);
  });
  assert.equal((await held.done).ok, true, "a paused read goes on when resumed");
  assert.equal(seen.join(""), runGit(r.root, ["log", "-p"]).stdout);
  const stopped = streamGit(r.root, ["log", "-p"], () => stopped.stop());
  assert.deepEqual(await stopped.done, { ok: false, code: null }, "stopped: killed, and it says so");
});

// @req DATA-3 DATA-15
test("HEAD as git names it, read through the runner given: the controller and the filler read it one way for the failure backoff", () => {
  const asked: string[][] = [];
  assert.equal(headSha((root, args) => (asked.push([root, ...args]), { ok: true, code: 0, stdout: "abc123\n" }), "/r"), "abc123");
  assert.deepEqual(asked, [["/r", "rev-parse", "HEAD"]]);
  assert.equal(headSha(() => ({ ok: false, code: 128, stdout: "" }), "/r"), null, "a failed read is no HEAD");
});

// @req ARCH-32 DATA-3
test("what HEAD points at is read from the checkout's HEAD file with no git process: a branch, a detached SHA, a worktree's own HEAD; git is asked only where root holds no .git", () => {
  const r = new Repo();
  const sha = r.commit("feat: a", { "a.ts": "export const a = 1;\n" }, T0);
  const never = () => assert.fail("no git process while the HEAD file can be read");
  assert.equal(headRef(never, r.root), "ref: refs/heads/main");
  const wt = join(tmp("wit-wt-"), "wt");
  r.git("worktree", "add", "-q", "-b", "side", wt);
  assert.equal(headRef(never, wt), "ref: refs/heads/side", "a worktree's .git file leads to its own HEAD");
  r.git("checkout", "-q", "--detach");
  assert.equal(headRef(never, r.root), sha, "detached: the commit");
  // A root with no .git of its own (a repository whose git folder is elsewhere): git is asked, the same form given.
  const sub = join(r.root, "sub");
  mkdirSync(sub);
  const asked: string[][] = [];
  assert.equal(headRef((root, args) => (asked.push([root, ...args]), { ok: true, code: 0, stdout: "refs/heads/main\n" }), sub), "ref: refs/heads/main");
  assert.deepEqual(asked, [[sub, "symbolic-ref", "-q", "HEAD"]]);
  assert.equal(headRef(() => ({ ok: false, code: 1, stdout: "" }), sub), null, "detached, or no answer: no branch");
});
