/**
 * Dev only (not shipped): the scripted snapshot diff (2.16 §8; logic in snapshot-diff-lib.ts).
 *
 *   node scripts/snapshot-diff.ts [<ref>]
 *
 * Compares each a11y pin under snapshots.spec.ts for a page 2.16 didn't merge with the same file at <ref>
 * (default r215-3, the 2.15 tip the join replayed), prints what no named reason explains, and exits 1 if anything is.
 * It never passes judging nothing: a ref this checkout doesn't have exits 2, and no pin there to judge exits 1.
 * A pin new since <ref> is skipped (it has nothing to be judged against).
 */
import { execFileSync } from "node:child_process";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { MERGED_PAGES, pageOf, snapshotDiff } from "./snapshot-diff-lib.ts";

/** The pins' folder, from the repository's root. */
export const DIR = "plugins/wit/test/e2e/__snapshots__/snapshots.spec.ts";
const USAGE = "Usage: node scripts/snapshot-diff.ts [<ref>]";

/** The CLI on the repository at `root`: 0 when every pin judged is explained, 1 when one isn't or none was judged, 2 on a bad ref or arguments. */
export function main(root: string, argv: string[], log: (line: string) => void = console.log): number {
  if (argv.length > 1) return (log(USAGE), 2);
  const ref = argv[0] ?? "r215-3";
  const git = (...args: string[]) => execFileSync("git", args, { cwd: root, encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] });
  try {
    git("rev-parse", "--verify", "--quiet", `${ref}^{commit}`);
  } catch {
    return (log(`No commit ${ref} here to judge against: fetch it, or name a ref this checkout has.`), 2);
  }
  // The pins there at the ref; one new since it has nothing to be judged against.
  const atRef = new Set(git("ls-tree", "-r", "--name-only", ref, "--", DIR).split("\n"));
  const pins = readdirSync(join(root, DIR)).filter((f) => f.endsWith(".yml") && !MERGED_PAGES.has(pageOf(f)) && atRef.has(`${DIR}/${f}`)).sort();
  if (!pins.length) return (log(`No pin of an unmerged page was there at ${ref} to judge against, so nothing was judged.`), 1);
  let bad = 0;
  for (const f of pins) {
    const d = snapshotDiff(git("show", `${ref}:${DIR}/${f}`), readFileSync(join(root, DIR, f), "utf8"));
    if (!d.unexplained.length) continue;
    bad++;
    log(`${f}: ${d.unexplained.length} unexplained`);
    for (const l of d.unexplained.slice(0, 12)) log(`  ${l}`);
  }
  log(`${pins.length} pins of unmerged pages judged against ${ref}; ${bad} with unexplained changes`);
  return bad ? 1 : 0;
}

/* node:coverage ignore next */
if (import.meta.main) process.exitCode = main(join(import.meta.dirname, ".."), process.argv.slice(2));
