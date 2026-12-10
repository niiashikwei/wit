/**
 * At session start, the toolset is recorded in the background (INV-2), so a change to what the
 * project has set up is dated even when the dashboard is never opened. The hook only starts Wit's
 * CLI (`wit snapshot`) detached and returns: it never waits for it, never blocks the session, and
 * says nothing when anything fails. The CLI opens the project's store (a sub-folder or worktree
 * counts as its repository's main checkout) and adds a snapshot only when the toolset changed.
 */
import { spawn } from "node:child_process";
import { extname, join } from "node:path";

export function snapshot(inp: Record<string, unknown>): void {
  if (typeof inp.cwd !== "string" || !inp.cwd) return;
  // dist/hooks/snapshot.js → dist/surfaces/cli.js (src/…/cli.ts when run from source).
  const cli = join(import.meta.dirname, "..", "surfaces", `cli${extname(import.meta.filename)}`);
  const child = spawn(process.execPath, ["--disable-warning=ExperimentalWarning", cli, "snapshot", "--project", inp.cwd], { detached: true, stdio: "ignore" });
  child.on("error", () => {});
  child.unref();
}
