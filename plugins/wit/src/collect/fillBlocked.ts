/**
 * Blocked fills (DATA-15). A filler that can't fill says why, in one of a few classes: git is
 * missing, too old or refuses the repository as dubiously owned, the folder is no repository, the
 * disk is full, history.db is damaged, or something else (internal). Each start is counted in a small
 * JSON file beside history.db (never inside it, which may be what is broken) and a clean exit resets
 * it; a filler that keeps failing is started again less and less often, and after three failures
 * answers carry `fill_failed:<class>` from REASONS.
 */
import { existsSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { DAMAGED } from "../core/history.ts";
import { atLeast, type GitVersion, parseGitVersion, spawnGit } from "./gitrun.ts";

export const FAIL_CLASSES = ["git_missing", "unsafe_repository", "git_too_old", "not_git", "disk_full", "db_damaged", "internal"] as const;
export type FailClass = (typeof FAIL_CLASSES)[number];

/** Every reason a History answer may give for not being ready (§6), one per blocked-fill class. */
export const REASONS: readonly string[] = ["rebuilding", "needs_newer_wit", "empty_repo", "single_commit", "empty_range", "git_too_old", ...FAIL_CLASSES.map((c) => `fill_failed:${c}`)];

/** A fill that can't go on, with its class and, where there is one, the command that fixes it. */
export class FillBlocked extends Error {
  readonly cls: FailClass;
  readonly fix?: string;
  constructor(cls: FailClass, message: string, fix?: string) {
    super(message);
    this.cls = cls;
    if (fix) this.fix = fix;
  }
}

/** The first git History runs on: the first with `--end-of-options`. */
export const MIN_GIT: GitVersion = [2, 24, 0];

export type Probe = (root: string, args: string[]) => { code: number | null; stdout: string; stderr: string; missing: boolean };

/** Runs git once for the checks through the one git runner, keeping its stderr (where it says why it refused). */
export function probeGit(root: string, args: string[], bin = "git"): ReturnType<Probe> {
  const { code, stdout, stderr, missing } = spawnGit(root, args, { bin, caps: { version: null }, stderr: true });
  return { code, stdout, stderr, missing };
}

/** Checks git before a fill: there, new enough, and `root` a repository it will read. Throws FillBlocked when not. */
export function preflight(root: string, probe: Probe = probeGit): void {
  if (!existsSync(root)) throw new FillBlocked("not_git", `${root} isn't there`);
  const v = probe(root, ["version"]);
  if (v.missing) throw new FillBlocked("git_missing", "History needs git, and none was found on PATH");
  const version = parseGitVersion(v.stdout);
  if (!version || atLeast(version, MIN_GIT) < 0)
    throw new FillBlocked("git_too_old", `History needs git ${MIN_GIT.slice(0, 2).join(".")} or later; found ${version ? version.join(".") : "a version it can't read"}`);
  const r = probe(root, ["rev-parse", "--git-dir"]);
  if (r.code === 0) return;
  if (/dubious ownership/.test(r.stderr)) throw new FillBlocked("unsafe_repository", `git refuses ${root} as owned by someone else`, `git config --global --add safe.directory '${root}'`);
  throw new FillBlocked("not_git", `${root} is not a git repository`);
}

/** SQLite's result code for a full disk; a damaged database's are history.ts's DAMAGED, defined once beside the store they describe. */
const FULL = 13;

/** The command that fixes whatever stopped a fill, when there is one. */
export function fixOf(e: unknown): string | null {
  return (e instanceof FillBlocked && e.fix) || null;
}

/** The class of whatever stopped a fill. */
export function classify(e: unknown): FailClass {
  if (e instanceof FillBlocked) return e.cls;
  const err = (e ?? {}) as { errcode?: number; code?: string };
  const code = Number(err.errcode) & 0xff;
  if (code === FULL || err.code === "ENOSPC") return "disk_full";
  if (DAMAGED.includes(code)) return "db_damaged";
  return "internal";
}

/**
 * What the file beside history.db holds: failed starts since the last clean exit, the last one's
 * class and the command that fixes it (if any), when and at which HEAD it started.
 */
export interface FillRecord {
  failures: number;
  class: FailClass | null;
  at: number;
  head: string | null;
  fix: string | null;
}
const NONE: FillRecord = { failures: 0, class: null, at: 0, head: null, fix: null };

/** Where the record of a history.db's failed fills is kept: beside it. */
export const failuresPath = (historyPath: string) => `${historyPath}.fill.json`;

export function readRecord(path: string): FillRecord {
  try {
    const r = JSON.parse(readFileSync(path, "utf8"));
    if (!Number.isInteger(r.failures) || !Number.isFinite(r.at)) return { ...NONE };
    const text = (v: unknown) => (typeof v === "string" ? v : null);
    return { failures: r.failures, class: FAIL_CLASSES.includes(r.class) ? r.class : null, at: r.at, head: text(r.head), fix: text(r.fix) };
  } catch {
    return { ...NONE };
  }
}

/** Writes the record whole (a reader never sees half of it), only you can read it. */
function put(path: string, r: FillRecord): void {
  writeFileSync(`${path}.tmp`, JSON.stringify(r), { mode: 0o600 });
  renameSync(`${path}.tmp`, path);
}

/** A start counts as a failure until its clean exit says otherwise. */
export function noteStart(path: string, now: number, head: string | null): void {
  put(path, { failures: readRecord(path).failures + 1, class: null, at: now, head, fix: null });
}
/** The failed start's class, and the command that fixes it when there is one (git's safe.directory). */
export function noteFailure(path: string, cls: FailClass, fix: string | null = null): void {
  put(path, { ...readRecord(path), class: cls, fix });
}
export function noteClean(path: string): void {
  rmSync(path, { force: true });
}

/** How long after the k-th failed start in a row the next may start; past the last, once per HEAD move. */
export const BACKOFF_MS = [30_000, 60_000, 120_000, 300_000, 900_000];

/** Whether a filler may start now. */
export function mayStart(r: FillRecord, now: number, head: string | null): boolean {
  if (r.failures === 0) return true;
  const wait = BACKOFF_MS[r.failures - 1];
  if (wait === undefined) return head !== null && head !== r.head;
  return now - r.at >= wait;
}

/** After three failed starts, the reason answers carry; a start that never finished is internal. */
export function failedReason(r: FillRecord): string | null {
  return r.failures >= 3 ? `fill_failed:${r.class ?? "internal"}` : null;
}
