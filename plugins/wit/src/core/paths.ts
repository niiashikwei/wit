/**
 * Where things live: the project being watched, Claude Code's transcript folders for it, the
 * optional hook logs, and Wit's own data home. Nothing here is specific to one project.
 */
import { execFileSync } from "node:child_process";
import { closeSync, cpSync, existsSync, fstatSync, mkdirSync, openSync, readdirSync, readFileSync, readSync, statSync, writeFileSync } from "node:fs";
import { homedir, platform, userInfo } from "node:os";
import * as nodePath from "node:path";
import { basename, dirname, join, resolve } from "node:path";
import { isolatedGitEnv } from "./gitenv.ts";

/** The retired name, read only to carry old settings and data over for one release. */
const OLD = "MORPHEUS"; // @legacy

/** A setting from WIT_<name>, else its old name for one release. */
export const env = (name: string): string | undefined => process.env[`WIT_${name}`] ?? process.env[`${OLD}_${name}`];

/** Claude Code's home: ~/.claude, or CLAUDE_CONFIG_DIR when set. */
export const claudeHome = () => guarded(process.env.CLAUDE_CONFIG_DIR ?? join(homedir(), ".claude"));

/**
 * Under the test runner, a path inside the account's real ~/.claude is refused, so a test can never read or
 * write the user's own data (PRIV-7). The real folder comes from the account database, not from $HOME, which
 * the test preload overrides. Outside the test runner nothing is checked.
 */
function guarded(path: string): string {
  if (!process.env.NODE_TEST_CONTEXT) return path;
  const real = join(userInfo().homedir, ".claude");
  const p = resolve(path);
  if (p === real || p.startsWith(real + "/")) throw new Error(`a test reached the real data folder: ${path}`);
  return path;
}

/** Claude Code's transcripts, one folder per project path. */
export const projectsBase = () => join(claudeHome(), "projects");

/** Claude Code names a project's transcript folder after its path, with every other character a dash. */
export const slug = (path: string) => path.replace(/[^A-Za-z0-9]/g, "-");

/** git's shared folder for a checkout (the same for all its worktrees), or null outside git; a GIT_DIR in the environment never redirects it. */
export function gitCommonDir(from: string): string | null {
  try {
    return execFileSync("git", ["rev-parse", "--path-format=absolute", "--git-common-dir"], {
      cwd: from,
      env: isolatedGitEnv(process.env),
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
export function projectRoot(from = process.cwd()): string {
  const set = env("PROJECT");
  return set ? resolve(set) : mainCheckout(from);
}

/** A folder's project: the main checkout of the git repository it is in (from a sub-folder or a worktree), else the folder. */
export function mainCheckout(dir: string): string {
  const common = gitCommonDir(dir);
  return common && common.endsWith(".git") ? dirname(common) : resolve(dir);
}

/** The transcript folders for a project and each of its worktrees (their paths start with it). */
export function projectDirs(root: string, base = projectsBase()): string[] {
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
export const logDir = (root: string) => env("LOG_DIR") ?? join(witHome(), "logs", slug(root));

/** The folders holding a project's hook logs: its log folder once it exists (after migrating the old ones). */
export function logDirs(root: string): string[] {
  const dir = logDir(root);
  migrateLogs(root, dir);
  return existsSync(dir) ? [dir] : [];
}

/** The folder of per-project SQLite stores: ~/.claude/wit/db. */
export const dataDir = () => join(witHome(), "db");

/** One store per project, so projects never mix and each can be deleted on its own. */
export function dbPath(root: string): string {
  const set = env("DB");
  if (set) return set;
  migrateData(dataDir());
  return join(dataDir(), `${slug(root)}.db`);
}

// ---------------------------------------------------------------- one-time migration

const old = OLD.toLowerCase();

/** Where earlier releases kept the stores: the old home variable, else the platform's app-data folder. */
export function oldDataDir(os: string = platform()): string {
  const set = process.env[`${OLD}_HOME`];
  if (set) return set;
  if (os === "darwin") return join(homedir(), "Library", "Application Support", old);
  return join(process.env.XDG_DATA_HOME ?? join(homedir(), ".local", "share"), old);
}

/** Where earlier releases kept a project's hook logs: in git's folder, else in .claude. */
export function oldLogDirs(root: string): string[] {
  const common = gitCommonDir(root);
  return common ? [join(common, old), join(common, "claude-process")] : [join(root, ".claude", old)];
}

/**
 * Copies the old stores into `to` once: only while `to` doesn't exist, so it never overwrites
 * and running it again does nothing. The old folder is left in place (copied, not moved).
 */
export function migrateData(to: string, from = oldDataDir()) {
  if (existsSync(to) || !existsSync(from)) return false;
  cpSync(from, to, { recursive: true });
  return true;
}

/**
 * Copies a project's old hook logs into `to` once, while `to` doesn't exist. Logs found in more
 * than one old folder are joined, oldest layout first. The old folders are left in place.
 */
export function migrateLogs(root: string, to: string, from = oldLogDirs(root)) {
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

/** The parts of node:path the project-path rules use: this platform's, or path.win32 or path.posix where a test asks. */
export type PathApi = Pick<typeof nodePath, "basename" | "isAbsolute" | "join" | "relative" | "resolve" | "sep">;

/** The worktree folder (under the project's WORKTREES) an absolute path is in, or null when it is in none; the path is normalized first (Windows' forward slashes, a `..`). */
export function worktreeOf(root: string, abs: string, p: PathApi = nodePath): string | null {
  const dir = p.join(root, WORKTREES) + p.sep;
  const full = p.resolve(abs);
  const name = full.startsWith(dir) ? full.slice(dir.length).split(p.sep)[0] : "";
  return name ? dir + name : null;
}

/**
 * An absolute path below the project's folder, or below the worktree of it the path is in, with
 * forward slashes: the one rule for "a path in the project", shared by the test reports
 * (testreports.ts rel) and the rules for what a file is (relPath). Outside the project it starts
 * with `../` (or, on Windows, is another drive's absolute path).
 */
export function belowProject(root: string, abs: string, p: PathApi = nodePath): string {
  return p.relative(worktreeOf(root, abs, p) ?? root, abs).split("\\").join("/");
}

/** A path as a shell reads it: a leading `~` is the home folder. */
const expandHome = (path: string) => path.replace(/^~(?=[/\\]|$)/, () => homedir());
const climbsOut = (rel: string) => rel === ".." || rel.startsWith("../");

/**
 * A file's path as the project sees it, which is what the rules for what a file is (core/code.ts) are
 * given, so no folder above the project can decide what a file is. `~` is the home folder. A relative
 * path is the project's already (git, a report), with forward slashes and without a leading `./`; one
 * that climbs out (`../`) is outside: null. An absolute path is the part below `base` (belowProject),
 * null when it is outside `base`; with no `base` known, only its file name.
 */
export function relPath(base: string | null | undefined, path: string, p: PathApi = nodePath): string | null {
  const full = expandHome(path);
  if (!p.isAbsolute(full)) {
    const rel = full.split("\\").join("/");
    return climbsOut(rel) ? null : rel.replace(/^(\.\/)+/, "");
  }
  if (!base) return p.basename(full);
  const rel = belowProject(base, full, p);
  return rel === "" || climbsOut(rel) || p.isAbsolute(rel) ? null : rel;
}

/** What the rules for what a file is are given: its path in the project (relPath), or its name alone when it is outside. */
export const classifyPath = (base: string | null | undefined, path: string) => relPath(base, path) ?? basename(path);

/**
 * A file a session's tool call names, as the shell that ran it meant it: `~` is the home folder, and a
 * relative path is taken from the folder the call ran in (`cwd`) when that is known.
 */
export function sessionFile(cwd: string | null | undefined, path: string, p: PathApi = nodePath): string {
  const full = expandHome(path);
  return cwd && !p.isAbsolute(full) ? p.resolve(cwd, full) : full;
}

const checkouts = new Map<string, string>();
/**
 * The checkout a session's folder is in: the nearest folder at or above it that holds `.git` (from a
 * worktree under the project's WORKTREES, its repository), else that folder itself. The walk stops
 * below the home folder, since a home that is a checkout (dotfiles) is no project's. Looked up on disk
 * once per folder, without running git (mainCheckout does), since tasks are built often and a session's
 * folder may be gone.
 */
export function checkoutOf(cwd: string): string {
  const hit = checkouts.get(cwd);
  if (hit !== undefined) return hit;
  const start = repoOf(cwd);
  let top = start;
  const home = resolve(homedir());
  for (let d = start; d !== home; d = dirname(d)) {
    if (existsSync(join(d, ".git"))) {
      top = d;
      break;
    }
    if (dirname(d) === d) break;
  }
  checkouts.set(cwd, top);
  return top;
}

/** The folder a session's paths are taken below: the project's when known, else the checkout of the folder the call ran in. */
export const baseOf = (root: string | null | undefined, cwd: string | null | undefined) => root ?? (cwd ? checkoutOf(cwd) : null);

/** A worktree in a cwd string (as a transcript writes it): `/.claude/worktrees/<name>`, the name its first group. */
export const WORKTREE_CWD = new RegExp(`/${WORKTREES.replace(/\./g, "\\.")}/([^/]+)`);

/** A worktree's cwd counts as its repo: the part before `/.claude/worktrees/<name>`. */
export const repoOf = (cwd: string) => cwd.slice(0, WORKTREE_CWD.exec(cwd)?.index ?? cwd.length);

/** The first and last 64 KB of a file: where a transcript's first and latest `cwd` are written. */
function ends(path: string) {
  const fd = openSync(path, "r");
  try {
    const size = fstatSync(fd).size;
    const read = (at: number) => {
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
function cwdOf(dir: string): { cwd: string; at: number } | null {
  const files = readdirSync(dir)
    .filter((f) => f.endsWith(".jsonl"))
    .map((f) => ({ f, t: statSync(join(dir, f)).mtimeMs }))
    .sort((a, b) => b.t - a.t);
  const name = basename(dir);
  let first: { cwd: string; at: number } | null = null;
  for (const { f } of files.slice(0, 3))
    for (const m of ends(join(dir, f)).matchAll(/"cwd":"((?:[^"\\]|\\.)*)"/g)) {
      const cwd = JSON.parse(`"${m[1]}"`) as string;
      if (slug(cwd) === name || slug(repoOf(cwd)) === name) return { cwd, at: files[0]!.t };
      first ??= { cwd, at: files[0]!.t };
    }
  return first;
}

/**
 * Every project Claude Code has transcripts for, newest first: its path, how many session files it
 * has and when it was last used. Worktrees under `.claude/worktrees/` count as their project.
 */
export function listProjects(base = projectsBase()) {
  if (!existsSync(base)) return [];
  const by = new Map<string, { root: string; sessions: number; lastAt: number }>();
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
