/**
 * Where things live: the project being watched, Claude Code's transcript folders for it, the
 * optional hook logs, and Wit's own data home. Nothing here is specific to one project.
 */
import { execFileSync } from "node:child_process";
import { closeSync, cpSync, existsSync, fstatSync, mkdirSync, openSync, readdirSync, readFileSync, readSync, statSync, writeFileSync } from "node:fs";
import { homedir, platform, userInfo } from "node:os";
import { basename, dirname, join, resolve, sep } from "node:path";

/** The retired name, read only to carry old settings and data over for one release. */
const OLD = "MORPHEUS"; // @legacy

/** A setting from WIT_<name>, else its old name for one release. */
export const env = (name        )                     => process.env[`WIT_${name}`] ?? process.env[`${OLD}_${name}`];

/** Claude Code's home: ~/.claude, or CLAUDE_CONFIG_DIR when set. */
export const claudeHome = () => guarded(process.env.CLAUDE_CONFIG_DIR ?? join(homedir(), ".claude"));

/**
 * Under the test runner, a path inside the account's real ~/.claude is refused, so a test can never read or
 * write the user's own data (PRIV-7). The real folder comes from the account database, not from $HOME, which
 * the test preload overrides. Outside the test runner nothing is checked.
 */
function guarded(path        )         {
  if (!process.env.NODE_TEST_CONTEXT) return path;
  const real = join(userInfo().homedir, ".claude");
  const p = resolve(path);
  if (p === real || p.startsWith(real + "/")) throw new Error(`a test reached the real data folder: ${path}`);
  return path;
}

/** Claude Code's transcripts, one folder per project path. */
export const projectsBase = () => join(claudeHome(), "projects");

/** Claude Code names a project's transcript folder after its path, with every other character a dash. */
export const slug = (path        ) => path.replace(/[^A-Za-z0-9]/g, "-");

/** git's shared folder for a checkout (the same for all its worktrees), or null outside git. */
export function gitCommonDir(from        )                {
  try {
    return execFileSync("git", ["rev-parse", "--path-format=absolute", "--git-common-dir"], {
      cwd: from,
      encoding: "utf8",
      stdio: ["ignore", "pipe", "ignore"],
    }).trim();
  } catch {
    return null;
  }
}

/**
 * The project to watch: WIT_PROJECT, else the main checkout of the git repo `from` is in (so a
 * worktree counts as its repo), else `from` itself.
 */
export function projectRoot(from = process.cwd())         {
  const set = env("PROJECT");
  return set ? resolve(set) : mainCheckout(from);
}

/** A folder's project: the main checkout of the git repository it is in (from a sub-folder or a worktree), else the folder. */
export function mainCheckout(dir        )         {
  const common = gitCommonDir(dir);
  return common && common.endsWith(".git") ? dirname(common) : resolve(dir);
}

/** The transcript folders for a project and each of its worktrees (their paths start with it). */
export function projectDirs(root        , base = projectsBase())           {
  const prefix = slug(root);
  if (!existsSync(base)) return [];
  return readdirSync(base)
    .filter((d) => d === prefix || d.startsWith(`${prefix}-`))
    .map((d) => join(base, d));
}

/** Wit's one data home, shared with the token optimizer's hooks: WIT_HOME, else ~/.claude/wit. */
/** The folder an earlier, separate tool kept its goals and bench suite in; read for one release when Wit's own file is missing. */
export const LEGACY_DIR = ".ai-ted"; // @legacy

export const witHome = () => guarded(process.env.WIT_HOME ?? join(homedir(), ".claude", "wit"));

/**
 * Where a project's hook logs (runs.jsonl, events.jsonl) live: WIT_LOG_DIR, else
 * ~/.claude/wit/logs/<project key>, written by hooks/wit-time.sh. Every worktree shares it.
 */
export const logDir = (root        ) => env("LOG_DIR") ?? join(witHome(), "logs", slug(root));

/** The folders holding a project's hook logs: its log folder once it exists (after migrating the old ones). */
export function logDirs(root        )           {
  const dir = logDir(root);
  migrateLogs(root, dir);
  return existsSync(dir) ? [dir] : [];
}

/** The folder of per-project SQLite stores: ~/.claude/wit/db. */
export const dataDir = () => join(witHome(), "db");

/** One store per project, so projects never mix and each can be deleted on its own. */
export function dbPath(root        )         {
  const set = env("DB");
  if (set) return set;
  migrateData(dataDir());
  return join(dataDir(), `${slug(root)}.db`);
}

// ---------------------------------------------------------------- one-time migration

const old = OLD.toLowerCase();

/** Where earlier releases kept the stores: the old home variable, else the platform's app-data folder. */
export function oldDataDir(os         = platform())         {
  const set = process.env[`${OLD}_HOME`];
  if (set) return set;
  if (os === "darwin") return join(homedir(), "Library", "Application Support", old);
  return join(process.env.XDG_DATA_HOME ?? join(homedir(), ".local", "share"), old);
}

/** Where earlier releases kept a project's hook logs: in git's folder, else in .claude. */
export function oldLogDirs(root        )           {
  const common = gitCommonDir(root);
  return common ? [join(common, old), join(common, "claude-process")] : [join(root, ".claude", old)];
}

/**
 * Copies the old stores into `to` once: only while `to` doesn't exist, so it never overwrites
 * and running it again does nothing. The old folder is left in place (copied, not moved).
 */
export function migrateData(to        , from = oldDataDir()) {
  if (existsSync(to) || !existsSync(from)) return false;
  cpSync(from, to, { recursive: true });
  return true;
}

/**
 * Copies a project's old hook logs into `to` once, while `to` doesn't exist. Logs found in more
 * than one old folder are joined, oldest layout first. The old folders are left in place.
 */
export function migrateLogs(root        , to        , from = oldLogDirs(root)) {
  if (existsSync(to)) return false;
  const found = from.filter((d) => existsSync(d)).reverse();
  if (!found.length) return false;
  mkdirSync(to, { recursive: true });
  for (const d of found)
    for (const f of readdirSync(d)) {
      if (!statSync(join(d, f)).isFile()) continue;
      const dest = join(to, f);
      const text = readFileSync(join(d, f));
      writeFileSync(dest, existsSync(dest) ? Buffer.concat([readFileSync(dest), text]) : text);
    }
  return true;
}

/** Where Claude Code puts a project's worktrees, one folder each, relative to the project. */
export const WORKTREES = ".claude/worktrees";

/** The worktree folder (under the project's WORKTREES) an absolute path is in, or null when it is in none. */
export function worktreeOf(root        , abs        )                {
  const dir = join(root, WORKTREES) + sep;
  const name = abs.startsWith(dir) ? abs.slice(dir.length).split(sep)[0] : "";
  return name ? dir + name : null;
}

/** A worktree in a cwd string (as a transcript writes it): `/.claude/worktrees/<name>`, the name its first group. */
export const WORKTREE_CWD = new RegExp(`/${WORKTREES.replace(/\./g, "\\.")}/([^/]+)`);

/** A worktree's cwd counts as its repo: the part before `/.claude/worktrees/<name>`. */
export const repoOf = (cwd        ) => cwd.slice(0, WORKTREE_CWD.exec(cwd)?.index ?? cwd.length);

/** The first and last 64 KB of a file: where a transcript's first and latest `cwd` are written. */
function ends(path        ) {
  const fd = openSync(path, "r");
  try {
    const size = fstatSync(fd).size;
    const read = (at        ) => {
      const buf = Buffer.alloc(64 * 1024);
      return buf.toString("utf8", 0, readSync(fd, buf, 0, buf.length, at));
    };
    return size > 64 * 1024 ? `${read(0)}\n${read(size - 64 * 1024)}` : read(0);
  } finally {
    closeSync(fd);
  }
}

/**
 * The real path a transcript folder's slug came from, read from its newest files: the `cwd` whose
 * slug (or its repo's) is the folder's name, since a session can start in another folder (a scratch
 * one) and move; failing that, the first `cwd` written.
 */
function cwdOf(dir        )                                     {
  const files = readdirSync(dir)
    .filter((f) => f.endsWith(".jsonl"))
    .map((f) => ({ f, t: statSync(join(dir, f)).mtimeMs }))
    .sort((a, b) => b.t - a.t);
  const name = basename(dir);
  let first                                     = null;
  for (const { f } of files.slice(0, 3))
    for (const m of ends(join(dir, f)).matchAll(/"cwd":"((?:[^"\\]|\\.)*)"/g)) {
      const cwd = JSON.parse(`"${m[1]}"`)          ;
      if (slug(cwd) === name || slug(repoOf(cwd)) === name) return { cwd, at: files[0] .t };
      first ??= { cwd, at: files[0] .t };
    }
  return first;
}

/**
 * Every project Claude Code has transcripts for, newest first: its path, how many session files it
 * has and when it was last used. Worktrees under `.claude/worktrees/` count as their project.
 */
export function listProjects(base = projectsBase()) {
  if (!existsSync(base)) return [];
  const by = new Map                                                            ();
  for (const d of readdirSync(base)) {
    const dir = join(base, d);
    if (!statSync(dir).isDirectory()) continue;
    const seen = cwdOf(dir);
    if (!seen) continue;
    const root = repoOf(seen.cwd);
    const sessions = readdirSync(dir).filter((f) => f.endsWith(".jsonl")).length;
    const p = by.get(root) ?? { root, sessions: 0, lastAt: 0 };
    p.sessions += sessions;
    p.lastAt = Math.max(p.lastAt, seen.at);
    by.set(root, p);
  }
  return [...by.values()].sort((a, b) => b.lastAt - a.lastAt);
}
