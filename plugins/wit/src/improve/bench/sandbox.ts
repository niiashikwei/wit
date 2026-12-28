/**
 * Where benchmark runs and Replay TDD's runs happen (BENCH-3, PRAC-31): a fresh local clone of one
 * commit for each run, under Wit's data home, never inside the project, with no repository hooks; the
 * arm's (or the commit's test) files are committed on top, so what the agent changed is the difference
 * from there. Programs start through a runner that can be swapped in tests: an agent without a shell,
 * the suite's own commands with sh, a replay's argv with no shell, each with a time limit (asked to
 * stop, then made to). A replay runs in its own process group, killed whole at its limit or on a
 * cancel, with only an allowlist of the environment, and with the working tree's dependency folders
 * linked in.
 */
import { spawn } from "node:child_process";
import { existsSync, mkdirSync, realpathSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { dirname, join, relative, resolve } from "node:path";
import { isTestFile } from "../../core/code.ts";

export interface ProcessResult {
  /** null when it couldn't start or was stopped. */
  code: number | null;
  stdout: string;
  stderr: string;
  ms: number;
  timedOut: boolean;
  /** Stopped by its `signal`. */
  cancelled?: boolean;
}
export interface RunOptions {
  cwd: string;
  timeoutMs: number;
  /** Added to Wit's own environment for this program only; with `cleanEnv`, its whole environment. */
  env?: Record<string, string>;
  cleanEnv?: true;
  /** Its own process group, so a stop reaches everything it started. */
  group?: true;
  /** Stops it (as its time limit does) when aborted. */
  signal?: AbortSignal;
}
export interface ProcessRunner {
  run(cmd: string, args: string[], o: RunOptions): Promise<ProcessResult>;
}

/**
 * What a replay's program may see of Wit's environment: where tools and home are, the locale, the
 * temporary folder and the toolchains' own homes and caches, never a token or a password; plus the
 * variables `pass` names (wit.json's `replay.env`), when set. CI=1 keeps runners from watching.
 */
export const ENV_ALLOW = [
  "PATH", "HOME", "USER", "LOGNAME", "SHELL", "LANG", "LC_ALL", "LC_CTYPE", "TERM", "TMPDIR", "TZ",
  "JAVA_HOME", "M2_HOME", "MAVEN_OPTS", "GRADLE_USER_HOME", "GOPATH", "GOROOT", "GOCACHE", "GOMODCACHE",
  "DOTNET_ROOT", "NUGET_PACKAGES", "PYENV_ROOT", "VIRTUAL_ENV", "CONDA_PREFIX", "NVM_DIR", "VOLTA_HOME",
];
export function allowedEnv(from: NodeJS.ProcessEnv, pass: readonly string[]): Record<string, string> {
  const out: Record<string, string> = { CI: "1" };
  for (const k of [...ENV_ALLOW, ...pass]) if (from[k] !== undefined) out[k] = from[k]!;
  return out;
}

/**
 * Links each of `names` that `root` has into `dir` (a clone): false when one can't be made, as when
 * the clone already holds its own.
 */
export function linkDeps(root: string, dir: string, names: readonly string[]): boolean {
  try {
    for (const n of names) if (existsSync(join(root, n))) symlinkSync(join(root, n), join(dir, n), "dir");
    return true;
  } catch {
    return false;
  }
}

export const shell = (proc: ProcessRunner, command: string, o: { cwd: string; timeoutMs: number }) => proc.run("sh", ["-c", command], o);

/** Node's own: output capped at 16 MB, SIGTERM at the time limit (or the signal), SIGKILL `graceMs` later, to its group when it has one. */
export function nodeRunner(graceMs = 2_000, maxBytes = 16 * 1024 * 1024): ProcessRunner {
  return {
    run: (cmd, args, o) =>
      new Promise((done) => {
        const t0 = Date.now();
        let stdout = "", stderr = "", timedOut = false, cancelled = false, finished = false;
        let kill: NodeJS.Timeout | undefined;
        const take = (text: string, chunk: Buffer) => (text + chunk.toString()).slice(0, maxBytes);
        const env = o.cleanEnv ? o.env : o.env ? { ...process.env, ...o.env } : undefined;
        const child = spawn(cmd, args, { cwd: o.cwd, stdio: ["ignore", "pipe", "pipe"], ...(env ? { env } : {}), ...(o.group ? { detached: true } : {}) });
        const signal = (sig: NodeJS.Signals) => {
          try {
            if (o.group) process.kill(-child.pid!, sig);
            else child.kill(sig);
          } catch {
            // Gone already.
          }
        };
        const stop = () => {
          signal("SIGTERM");
          kill = setTimeout(() => signal("SIGKILL"), graceMs);
        };
        const timer = setTimeout(() => {
          timedOut = true;
          stop();
        }, o.timeoutMs);
        const abort = () => {
          cancelled = true;
          clearTimeout(timer);
          stop();
        };
        if (o.signal?.aborted) abort();
        else o.signal?.addEventListener("abort", abort, { once: true });
        const finish = (code: number | null, error?: string) => {
          if (finished) return;
          finished = true;
          clearTimeout(timer);
          clearTimeout(kill);
          o.signal?.removeEventListener("abort", abort);
          // The group's leader ended: what it left running goes too.
          if (o.group) signal("SIGKILL");
          done({ code: timedOut || cancelled ? null : code, stdout, stderr: error ?? stderr, ms: Date.now() - t0, timedOut, cancelled });
        };
        child.stdout.on("data", (c: Buffer) => (stdout = take(stdout, c)));
        child.stderr.on("data", (c: Buffer) => (stderr = take(stderr, c)));
        child.on("error", (e) => finish(null, e.message));
        child.on("close", (code) => finish(code));
      }),
  };
}

const GIT = ["-c", "user.name=Wit", "-c", "user.email=wit@localhost", "-c", "commit.gpgsign=false", "-c", "core.hooksPath=/dev/null"];
const MINUTE = 60_000;

export interface DiffStats {
  files: number;
  added: number;
  removed: number;
  testsTouched: boolean;
}

export interface Sandbox {
  resolve(ref: string): Promise<string>;
  create(sha: string, name: string, files: Record<string, string>): Promise<{ dir: string; base: string }>;
  diff(dir: string, base: string): Promise<DiffStats>;
  remove(dir: string): void;
}

/** Sandboxes of `root` under `base`. */
export function gitSandbox(root: string, base: string, proc: ProcessRunner): Sandbox {
  const git = async (cwd: string, args: string[], fail: string) => {
    const r = await proc.run("git", [...GIT, ...args], { cwd, timeoutMs: 5 * MINUTE });
    if (r.code !== 0) throw new Error(`${fail}: ${r.stderr.trim()}`);
    return r.stdout.trim();
  };
  // By its real path: an agent names its logs by the folder it sees.
  const real = () => (mkdirSync(base, { recursive: true }), realpathSync(base));
  return {
    resolve: (ref) => git(root, ["rev-parse", "--verify", "--quiet", `${ref}^{commit}`], `No commit "${ref}" in ${root}`),
    async create(sha, name, files) {
      const dir = join(real(), name);
      mkdirSync(dirname(dir), { recursive: true });
      await git(real(), ["clone", "--quiet", "--no-checkout", root, dir], "Couldn't clone the project");
      await git(dir, ["checkout", "--quiet", "--detach", sha], `Couldn't check out ${sha}`);
      if (!Object.keys(files).length) return { dir, base: sha };
      for (const [path, text] of Object.entries(files)) {
        mkdirSync(dirname(join(dir, path)), { recursive: true });
        writeFileSync(join(dir, path), text);
      }
      await git(dir, ["add", "-A"], "Couldn't add the arm's files");
      await git(dir, ["commit", "--quiet", "--no-verify", "-m", "Wit benchmark: the arm's files"], "Couldn't commit the arm's files");
      return { dir, base: await git(dir, ["rev-parse", "HEAD"], "Couldn't read the start") };
    },
    async diff(dir, from) {
      await git(dir, ["add", "-A"], "Couldn't stage the changes");
      const out = await git(dir, ["diff", "--cached", "--numstat", from], "Couldn't diff the run");
      const rows = out ? out.split("\n").map((l) => l.split("\t")) : [];
      const n = (s: string) => Number(s) || 0;
      return { files: rows.length, added: rows.reduce((t, r) => t + n(r[0]!), 0), removed: rows.reduce((t, r) => t + n(r[1]!), 0), testsTouched: rows.some((r) => isTestFile(r[2]!)) };
    },
    remove(dir) {
      const rel = relative(real(), resolve(dir));
      if (!rel || rel.startsWith("..")) throw new Error(`Not a sandbox: ${dir}`);
      rmSync(dir, { recursive: true, force: true });
    },
  };
}
