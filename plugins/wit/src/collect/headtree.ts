/**
 * The Map's files in Now (ARCH-11): HEAD's tree from one `git ls-tree -r -l -z --full-tree HEAD`
 * through the git runner (so gitArgv's pinned config and no network), with `rev-parse --show-prefix`
 * to make a project below the repository's top see only its own files, relative to it. Only regular
 * files (modes 100644 and 100755) are files: links and submodules are neither drawn nor counted. Each
 * file in the universe (analyze/code/universe.ts) gets its blob bytes, counted up to MAP_MAX_BYTES; the
 * others are counted. Bounded: at most `max` files, the first by path, the rest counted. Null when git
 * fails (no repository, no commit yet): a failure is never read as an empty tree (DATA-3).
 */
import type { MapTree } from "../analyze/codebaseTypes.ts";
import { inUniverse } from "../analyze/code/universe.ts";
import { generatedTest } from "../analyze/quality.ts";
import { MAX_BYTES, MAX_FILES } from "./codescan.ts";
import { runGit, type GitRun } from "./gitrun.ts";

/** The most of a file's bytes that counts toward its area: one huge file doesn't swallow the Map. */
export const MAP_MAX_BYTES = MAX_BYTES;

export type HeadFile = { path: string; bytes: number };
/** HEAD's files in the universe, the other regular files counted, and how many files the cap left out. */
export type HeadTree = MapTree;

export type HeadTreeOptions = { run?: GitRun; generated?: (path: string) => boolean; max?: number };

const ENTRY = /^(\d{6}) (\w+) [0-9a-f]+ +(-|\d+)\t([\s\S]+)$/;

/** HEAD's tree for the project at `root`; see the header. */
export function headTree(root: string, opts: HeadTreeOptions = {}): HeadTree | null {
  const run = opts.run ?? runGit;
  const generated = opts.generated ?? generatedTest(root);
  const prefix = run(root, ["rev-parse", "--show-prefix"]);
  const listed = prefix.ok ? run(root, ["ls-tree", "-r", "-l", "-z", "--full-tree", "HEAD"]) : prefix;
  if (!listed.ok) return null;
  const mine = prefix.stdout.trim();
  const files: HeadFile[] = [];
  let other = 0;
  for (const e of listed.stdout.split("\0")) {
    const m = e.match(ENTRY);
    if (!m || (m[1] !== "100644" && m[1] !== "100755") || !m[4]!.startsWith(mine)) continue;
    const path = m[4]!.slice(mine.length);
    if (inUniverse(path, generated)) files.push({ path, bytes: Math.min(Number(m[3]), MAP_MAX_BYTES) });
    else other++;
  }
  files.sort((a, b) => (a.path < b.path ? -1 : 1));
  const max = opts.max ?? MAX_FILES;
  return { files: files.slice(0, max), other, capped: Math.max(0, files.length - max) };
}
