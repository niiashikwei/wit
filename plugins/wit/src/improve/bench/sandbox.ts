/**
 * Where benchmark runs happen (BENCH-3): a fresh local clone of one commit for each run, under Wit's
 * data home, never inside the project, with no repository hooks; the arm's files are committed on
 * top, so what the agent changed is the difference from there. Programs start through a runner that
 * can be swapped in tests: an agent without a shell, the suite's own commands with sh, each with a
 * time limit (asked to stop, then made to).
 */
import { spawn } from "node:child_process";
import { mkdirSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join, relative, resolve } from "node:path";
import { isTestFile } from "../../core/code.ts";

export interface ProcessResult {
  /** null when it couldn't start or was stopped. */
  code: number | null;
  stdout: string;
  stderr: string;
  ms: number;
  timedOut: boolean;
}
export interface ProcessRunner {
  /** `env` is added to Wit's own environment for this program only. */
  run(cmd: string, args: string[], o: { cwd: string; timeoutMs: number; env?: Record<string, string> }): Promise<ProcessResult>;
}

export const shell = (proc: ProcessRunner, command: string, o: { cwd: string; timeoutMs: number }) => proc.run("sh", ["-c", command], o);

/** Node's own: output capped at 16 MB, SIGTERM at the time limit, SIGKILL `graceMs` later. */
export function nodeRunner(graceMs = 2_000, maxBytes = 16 * 1024 * 1024): ProcessRunner {
  return {
    run: (cmd, args, o) =>
      new Promise((done) => {
        const t0 = Date.now();
        let stdout = "", stderr = "", timedOut = false, finished = false;
        let kill: NodeJS.Timeout | undefined;
        const take = (text: string, chunk: Buffer) => (text + chunk.toString()).slice(0, maxBytes);
        const child = spawn(cmd, args, { cwd: o.cwd, stdio: ["ignore", "pipe", "pipe"], ...(o.env ? { env: { ...process.env, ...o.env } } : {}) });
        const timer = setTimeout(() => {
          timedOut = true;
          child.kill("SIGTERM");
          kill = setTimeout(() => child.kill("SIGKILL"), graceMs);
        }, o.timeoutMs);
        const finish = (code: number | null, error?: string) => {
          if (finished) return;
          finished = true;
          clearTimeout(timer);
          clearTimeout(kill);
          done({ code: timedOut ? null : code, stdout, stderr: error ?? stderr, ms: Date.now() - t0, timedOut });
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
