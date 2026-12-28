/**
 * Which project a folder belongs to, and its key: one resolver, shared by Wit's store (paths.ts) and
 * its hooks (store.ts, beside it: a hook imports only its own folder), so a hook's spend lines and the store always name the same project
 * (BUD-16). It reads the folders only, never running git, so a hook stays fast.
 */
import { readFileSync, realpathSync, statSync } from "node:fs";
import { basename, dirname, join, resolve } from "node:path";

/** Claude Code names a project's transcript folder after its path, with every other character a dash. */
export const slug = (path: string) => path.replace(/[^A-Za-z0-9]/g, "-");

/**
 * A folder's project, named as git named it: the nearest folder up holding a `.git` folder, or for a
 * worktree (a `.git` file) the main checkout its git folder belongs to, by its real path (a link, or
 * macOS's /var, resolved); outside git, the folder itself as given.
 */
export function checkoutOf(dir: string): string {
  const d = resolve(dir);
  const found = gitCheckout(d);
  return found === null ? d : realpathSync(found);
}
/** The checkout holding `d`, walking up to the root; null outside git (or a `.git` file that names no git folder). */
function gitCheckout(d: string): string | null {
  try {
    if (statSync(join(d, ".git")).isDirectory()) return d;
    const gitdir = /^gitdir:\s*(.+)$/m.exec(readFileSync(join(d, ".git"), "utf8"))?.[1];
    const common = gitdir ? resolve(d, gitdir.trim()).replace(/[\\/]worktrees[\\/][^\\/]+$/, "") : "";
    if (basename(common) !== ".git") return null;
    // A worktree's main checkout must still be there: statSync throws if not, and the walk goes on up.
    statSync(common);
    return dirname(common);
  } catch {
    // No .git here: the folder above, up to the root.
    return dirname(d) === d ? null : gitCheckout(dirname(d));
  }
}
