/**
 * Which commit a test or coverage report version ran on (QUAL-5): the checkout's own code for a report
 * written there after HEAD was made, else the commit on main it maps to by its file time. Reads git
 * through the runner, so a failed read is never taken for a clean tree or a commit on main.
 */
import { createHash } from "node:crypto";
import type { DatabaseSync } from "node:sqlite";
import { worktreeOf } from "../core/paths.ts";
import type { GitRun } from "./gitrun.ts";
import { stmt } from "./write.ts";

/** The checkout's HEAD, its commit time, and the code a run there saw (HEAD, plus a hash of uncommitted changes). */
export type Checkout = { tag: string; head: string; at: number };
export type ReportCommit = { sha: string | null; mapped: string | null };

/**
 * How the uncommitted-changes diff is printed, spelled out so no config changes its bytes (and so its
 * hash): prefixes, context, full object names, algorithm and hunk joining. The runner's pins cover the
 * rest (hunk placement, blank context lines, file order, submodules, attributes).
 */
const DIFF = ["--no-color", "--no-ext-diff", "--no-textconv", "--full-index", "--src-prefix=a/", "--dst-prefix=b/", "-U3", "--inter-hunk-context=0", "--diff-algorithm=myers"];

/**
 * The checkout's code: HEAD and its commit time, and as `tag` HEAD when tracked files are unchanged,
 * else HEAD plus the first 12 hex of the sha1 of `git diff HEAD` (untracked files are ignored). Null
 * when git can't say, including when the diff fails.
 */
export function checkout(root: string, run: GitRun): Checkout | null {
  const h = run(root, ["log", "-1", "--no-color", "--format=%H %ct", "HEAD"]);
  if (!h.ok) return null;
  const [head, ct] = h.stdout.trim().split(" ") as [string, string];
  const diff = run(root, ["diff", ...DIFF, "HEAD"]);
  if (!diff.ok) return null;
  const tag = diff.stdout ? `${head}+${createHash("sha1").update(diff.stdout).digest("hex").slice(0, 12)}` : head;
  return { head, at: +ct * 1000, tag };
}

/**
 * Which commit a report version's results belong to, given the checkout it was written in (the
 * project's, or a worktree's) and whether that checkout's HEAD is on main's first-parent line. Written
 * there at or after its HEAD was made, it ran on that checkout's code: `sha` is that code (with the
 * uncommitted-changes hash when there is one), and the results are HEAD's state only when nothing was
 * uncommitted and HEAD is on main (a feature branch is its own code, never a main commit). Written
 * before (read late), it maps by time to the newest commit on main's first-parent line made at or
 * before it, unless the checkout is off main. When git can't say what the checkout holds, it maps to nothing.
 */
export function reportCommit(report: { at: number; onMain: boolean }, co: Checkout | null, mainAt: (at: number) => string | null): ReportCommit {
  if (!co) return { sha: null, mapped: null };
  if (report.at >= co.at) return { sha: co.tag, mapped: co.tag === co.head && report.onMain ? co.head : null };
  return { sha: null, mapped: report.onMain ? mainAt(report.at) : null };
}

/** Whether a commit is on main's first-parent line, as the store read it: the one rule for "on main" here and in retention. */
export const onMain = (db: DatabaseSync, sha: string): boolean => !!stmt(db, "select 1 from commits where sha = ? and landed = 1").get(sha);

/**
 * Maps report files (by file time and absolute path) to commits for one ingest: git is asked once per
 * checkout (the project's and each worktree's), and main's commits are read from the store.
 */
export function commitMapper(db: DatabaseSync, root: string, run: GitRun): (at: number, full: string) => ReportCommit {
  const mainAt = (at: number) => (stmt(db, "select sha from commits where landed = 1 and at <= ? order by at desc limit 1").get(at) as { sha: string } | undefined)?.sha ?? null;
  const checkouts = new Map<string, Checkout | null>();
  const checkoutAt = (dir: string) => {
    if (!checkouts.has(dir)) checkouts.set(dir, checkout(dir, run));
    return checkouts.get(dir)!;
  };
  return (at, full) => {
    const co = checkoutAt(worktreeOf(root, full) ?? root);
    // The project's checkout and each worktree follow one rule: on main when HEAD landed there.
    return reportCommit({ at, onMain: !!co && onMain(db, co.head) }, co, mainAt);
  };
}
