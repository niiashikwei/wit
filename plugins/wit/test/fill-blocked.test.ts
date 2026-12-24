// Blocked fills (DATA-15): each failure is classed, counted in a small file beside history.db and
// backed off; after three, answers name the class from REASONS.
import assert from "node:assert/strict";
import { chmodSync, existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { execFileSync } from "node:child_process";
import { test } from "node:test";
import {
  BACKOFF_MS, classify, failedReason, FAIL_CLASSES, failuresPath, FillBlocked, mayStart, MIN_GIT, noteClean, noteFailure, noteStart, preflight, probeGit, readRecord, REASONS,
} from "../src/collect/fillBlocked.ts";
import { tempDir } from "./hooks-helpers.ts";

/** A git stand-in that prints `version` and answers rev-parse as told. */
function shim(version: string, revParse = "exit 0") {
  const dir = tempDir("wit-git-shim-");
  const bin = join(dir, "git");
  writeFileSync(bin, `#!/bin/sh\nfor a in "$@"; do case "$a" in version) echo "git version ${version}"; exit 0;; rev-parse) ${revParse};; esac; done\nexit 0\n`);
  chmodSync(bin, 0o755);
  return bin;
}
const repo = () => {
  const d = tempDir("wit-fill-repo-");
  execFileSync("git", ["init", "-q", d]);
  return d;
};
const blocked = (fn: () => void) => {
  try {
    fn();
  } catch (e) {
    assert.ok(e instanceof FillBlocked, String(e));
    return { cls: e.cls, message: e.message, fix: e.fix };
  }
  return null;
};

// @req DATA-15
test("REASONS names every state an answer may carry, a blocked fill as fill_failed:<class> for each class", () => {
  assert.deepEqual([...FAIL_CLASSES], ["git_missing", "unsafe_repository", "git_too_old", "not_git", "disk_full", "db_damaged", "internal"]);
  assert.deepEqual([...REASONS], ["rebuilding", "needs_newer_wit", "empty_repo", "single_commit", "empty_range", "git_too_old", ...FAIL_CLASSES.map((c) => `fill_failed:${c}`)]);
});

// @req DATA-15
test("before a fill, git is checked: missing, older than 2.24, a folder that is no repository, and one git refuses as dubiously owned (with the exact safe.directory command)", () => {
  assert.deepEqual(MIN_GIT, [2, 24, 0]);
  const r = repo();
  assert.equal(blocked(() => preflight(r)), null, "the installed git on a repository");
  assert.equal(blocked(() => preflight(r, (root, args) => probeGit(root, args, join(tempDir("wit-nogit-"), "git"))))!.cls, "git_missing");
  const old = blocked(() => preflight(r, (root, args) => probeGit(root, args, shim("2.23.4 (Apple Git-1)"))))!;
  assert.deepEqual([old.cls, old.message], ["git_too_old", "History needs git 2.24 or later; found 2.23.4"]);
  assert.equal(blocked(() => preflight(r, (root, args) => probeGit(root, args, shim("2.24.0.windows.1")))), null, "2.24 itself, Windows suffix and all");
  assert.equal(blocked(() => preflight(r, (root, args) => probeGit(root, args, shim("unknown"))))!.cls, "git_too_old", "a version it can't read");
  assert.equal(blocked(() => preflight(tempDir("wit-not-git-")))!.cls, "not_git");
  assert.equal(blocked(() => preflight(join(r, "gone")))!.cls, "not_git", "a folder that isn't there");
  const dubious = blocked(() => preflight(r, (root, args) => probeGit(root, args, shim("2.45.0", `echo "fatal: detected dubious ownership in repository at '${r}'" >&2; exit 128`))))!;
  assert.equal(dubious.cls, "unsafe_repository");
  assert.equal(dubious.fix, `git config --global --add safe.directory '${r}'`);
});

// @req DATA-15
test("a failure is classed: a blocked check by its class, a full disk, a damaged database, and anything else as internal", () => {
  assert.equal(classify(new FillBlocked("not_git", "no repository")), "not_git");
  assert.equal(classify(Object.assign(new Error("database or disk is full"), { errcode: 13 })), "disk_full");
  assert.equal(classify(Object.assign(new Error("write"), { code: "ENOSPC" })), "disk_full");
  for (const errcode of [11, 26, 14, 11 | (1 << 8)]) assert.equal(classify(Object.assign(new Error("bad"), { errcode })), "db_damaged", String(errcode));
  assert.equal(classify(new Error("boom")), "internal");
  assert.equal(classify("thrown text"), "internal");
  assert.equal(classify(undefined), "internal");
});

// @req DATA-15
test("each start counts a failure in a small file beside history.db until a clean exit resets it, with the failed class noted", () => {
  const dir = join(tempDir("wit-fails-"), "db");
  mkdirSync(dir);
  const path = failuresPath(join(dir, "p.history.db"));
  assert.equal(path, join(dir, "p.history.db.fill.json"), "beside the file, not inside it");
  assert.deepEqual(readRecord(path), { failures: 0, class: null, at: 0, head: null, fix: null });
  noteStart(path, 1_000, "h1");
  assert.deepEqual(readRecord(path), { failures: 1, class: null, at: 1_000, head: "h1", fix: null });
  assert.equal(statSync(path).mode & 0o777, 0o600);
  noteFailure(path, "not_git");
  noteStart(path, 2_000, "h2");
  assert.deepEqual(readRecord(path), { failures: 2, class: null, at: 2_000, head: "h2", fix: null }, "a new start clears the last class until it fails");
  noteFailure(path, "disk_full");
  assert.deepEqual(readRecord(path), { failures: 2, class: "disk_full", at: 2_000, head: "h2", fix: null });
  noteClean(path);
  assert.equal(existsSync(path), false);
  noteClean(path);
  writeFileSync(path, "{not json");
  assert.deepEqual(readRecord(path), { failures: 0, class: null, at: 0, head: null, fix: null }, "unreadable: no failures known");
  writeFileSync(path, JSON.stringify({ failures: "3", class: "nonsense", at: null }));
  assert.deepEqual(readRecord(path), { failures: 0, class: null, at: 0, head: null, fix: null }, "wrongly shaped: no failures known");
  noteStart(path, 4_000, "h4");
  const fix = "git config --global --add safe.directory '/work/p'";
  noteFailure(path, "unsafe_repository", fix);
  assert.deepEqual(readRecord(path), { failures: 1, class: "unsafe_repository", at: 4_000, head: "h4", fix }, "with the command that fixes it, for the answer to carry");
  noteStart(path, 5_000, "h5");
  assert.equal(readRecord(path).fix, null, "a new start clears it with the class");
  writeFileSync(path, JSON.stringify({ failures: 1, class: "not_git", at: 1, head: "h", fix: 7 }));
  assert.equal(readRecord(path).fix, null, "a fix of the wrong shape is none");
  noteClean(path);
  noteStart(path, 3_000, null);
  assert.deepEqual(readRecord(path), { failures: 1, class: null, at: 3_000, head: null, fix: null }, "HEAD not known");
  assert.ok(readFileSync(path, "utf8"));
});

// @req DATA-15
test("a filler that keeps failing is started again after 30 s, 1, 2, 5 and 15 min, then once per HEAD move; after 3 failures answers name its class", () => {
  assert.deepEqual(BACKOFF_MS, [30_000, 60_000, 120_000, 300_000, 900_000]);
  const at = (failures: number, cls: string | null = "not_git") => ({ failures, class: cls as never, at: 10_000, head: "h", fix: null });
  assert.equal(mayStart(at(0), 10_000, "h"), true, "no failures: at once");
  BACKOFF_MS.forEach((wait, i) => {
    assert.equal(mayStart(at(i + 1), 10_000 + wait - 1, "h"), false, `after ${i + 1}: not yet`);
    assert.equal(mayStart(at(i + 1), 10_000 + wait, "h"), true, `after ${i + 1}: ${wait} ms on`);
  });
  assert.equal(mayStart(at(6), 10_000 + 86_400_000, "h"), false, "past the ladder: not on the same HEAD");
  assert.equal(mayStart(at(6), 10_000, "h2"), true, "but once HEAD moves");
  assert.equal(mayStart(at(6), 10_000, null), false, "and not while HEAD is unknown");
  assert.equal(failedReason(at(2)), null);
  assert.equal(failedReason(at(3)), "fill_failed:not_git");
  assert.equal(failedReason(at(4, null)), "fill_failed:internal", "a start that never finished, killed say");
});
