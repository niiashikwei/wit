/**
 * Dev only (not shipped): the TDD evidence record (logic in tdd-evidence-lib.ts).
 *
 *   npm run tdd:evidence -- [<range>] [--out <file>|-] [--jobs <n>]
 *
 * <range> defaults to v1.5.2..HEAD; --out defaults to docs/tdd-evidence.md ("-" prints it);
 * --jobs is how many commits run at once (default 2). Temporary worktrees go under the system
 * temp folder and are always removed; the main checkout is only read. Every test run loads
 * plugins/wit/test/setup.ts, so nothing touches the real ~/.claude. Changed browser specs run in the
 * installed Chrome (CHROME_PATH or the usual places); without one they are listed as not run.
 */
import { writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { CHROME } from "../plugins/wit/test/e2e/launch.ts";
import { evidence, removeLive } from "./tdd-evidence-lib.ts";
import { renderEvidence } from "./tdd-evidence-render.ts";

for (const sig of ["SIGINT", "SIGTERM"] as const)
  process.on(sig, () => {
    removeLive();
    process.exit(130);
  });

const repo = join(dirname(fileURLToPath(import.meta.url)), "..");
const args = process.argv.slice(2);
const flag = (name: string) => {
  const i = args.indexOf(name);
  return i < 0 ? undefined : args.splice(i, 2)[1];
};
const out = flag("--out") ?? join(repo, "docs", "tdd-evidence.md");
const jobs = Number(flag("--jobs") ?? 2);
const range = args[0] ?? "v1.5.2..HEAD";

const commits = await evidence({ repo, range, setup: join(repo, "plugins", "wit", "test", "setup.ts"), nodeModules: join(repo, "node_modules"), concurrency: jobs, browser: Boolean(CHROME) });
const md = renderEvidence(commits, range);
if (out === "-") process.stdout.write(md);
else {
  writeFileSync(resolve(out), md);
  const count = (v: string) => commits.filter((c) => c.verdict === v).length;
  console.log(`${commits.length} commits: ${count("red-then-green")} red-then-green, ${count("tests already passed without the change")} already passing, ${count("tests did not pass at the commit")} not green at the commit, ${count("inconclusive: a test run hung")} inconclusive, ${count("no tests")} without tests -> ${out}`);
}
