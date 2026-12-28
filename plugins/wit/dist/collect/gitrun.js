/**
 * The one way Wit runs git for data it reads by machine. Every call pins the config that changes
 * git's output (colour, quoting, signatures, decorations, external diff tools), runs in the C locale
 * with no prompts and no fetching of missing objects (PRIV-5), and reports whether it succeeded: a
 * failed command is never mistaken for empty output (DATA-3).
 */
import { spawn, spawnSync } from "node:child_process";
import { readFileSync, statSync } from "node:fs";
import { join, resolve } from "node:path";
import { isolatedGitEnv } from "../core/gitenv.js";

                                                  
                                                     
                                                                             
/** A git runner: what ingest calls, so a test can make git fail on purpose. `input` is git's standard input (none: it reads nothing). */
                                                                                            

/** `git version 2.39.5 (Apple Git-154)` and `git version 2.45.1.windows.1` → [major, minor, patch]. */
export function parseGitVersion(text        )                    {
  const m = text.match(/git version (\d+)\.(\d+)(?:\.(\d+))?/);
  return m ? [+m[1] , +m[2] , +(m[3] ?? 0)] : null;
}

/** How `v` compares with `min`, major, then minor, then patch: at least `min` when it is 0 or more. */
export const atLeast = (v            , min            ) => v[0] - min[0] || v[1] - min[1] || v[2] - min[2];

/** Config that would change what git prints, pinned on every call. External diff and textconv tools are
 * turned off per command (`--no-ext-diff --no-textconv`): an empty `diff.external` would make git run nothing and fail. */
const PINS = [
  "color.ui=never",
  "core.quotepath=off",
  "log.showSignature=false",
  "log.showRoot=true",
  "log.decorate=no",
  "i18n.logOutputEncoding=UTF-8",
  "core.fsmonitor=false",
  "diff.renames=true",
  "diff.relative=false",
  // How a diff is worked out and laid out: line counts and the uncommitted-changes hash depend on it.
  "diff.algorithm=myers",
  "diff.indentHeuristic=true",
  "diff.suppressBlankEmpty=false",
  "diff.submodule=short",
  // No reordering of a diff's files (a missing order file would fail every read).
  "diff.orderFile=/dev/null",
  // No user-wide attributes (a global "* binary" empties line counts); the project's own still apply.
  "core.attributesFile=/dev/null",
];

/** The full argument list for a machine-read call: pins first, then the command. */
export function gitArgv(args          , caps         )           {
  const lazy = caps.version && atLeast(caps.version, [2, 44, 0]) >= 0 ? ["--no-lazy-fetch"] : [];
  return [...lazy, ...PINS.flatMap((p) => ["-c", p]), ...args];
}

/** The environment git runs in: the caller's, with no git variable that could point it at another repository, in the C locale, unable to prompt or fetch. */
export function gitEnv(base                   )                    {
  return {
    ...isolatedGitEnv(base),
    LC_ALL: "C",
    GIT_NO_LAZY_FETCH: "1",
    GIT_TERMINAL_PROMPT: "0",
    GIT_ASKPASS: "true",
    GIT_SSH_COMMAND: "ssh -oBatchMode=yes",
  };
}

                                                                   
/** What one git call gave: its result, plus its stderr (when kept) and whether git wasn't there at all. */
                                                                         

/**
 * Spawns one git command with the pins, in `gitEnv`, with no output cap. Its stderr is kept only when
 * asked for (the preflight reads why git refused); every other read discards it.
 */
export function spawnGit(root        , args          , { bin = "git", caps = gitCaps(bin), stderr = false, input }                                    = {})            {
  const r = spawnSync(bin, gitArgv(args, caps), {
    cwd: root,
    env: gitEnv(process.env),
    encoding: "utf8",
    maxBuffer: Infinity,
    stdio: [input === undefined ? "ignore" : "pipe", "pipe", stderr ? "pipe" : "ignore"],
    ...(input === undefined ? {} : { input }),
  });
  return { ok: r.status === 0, code: r.status, stdout: r.stdout ?? "", stderr: r.stderr ?? "", missing: (r.error                                     )?.code === "ENOENT" };
}

/** Runs one git command with no output cap; the exit code says what happened. */
export function runGit(root        , args          , opts             = {})            {
  const { ok, code, stdout } = spawnGit(root, args, opts);
  return { ok, code, stdout };
}

/** The longest answer keptGit keeps, in characters: the short ones the pieces repeat, never a tree's listing (8.6 MB at xl). */
export const KEEP_MAX = 64 * 1024;

/**
 * `run` with its answers kept: the same question (no input) asked again within `ms` of git's answer, in the same
 * scope, gets that answer (a no, exit 1, among them); git given input, a failure, a later time or a new scope asks git again, and `ms` 0 keeps
 * nothing. The filler's pieces each read the main branch, the refs and HEAD in the metadata pass, Tier 0 and Tier 2
 * (some 20 gits a piece): at xl, Tier 2's 400 pieces spent 40 s starting them (PERF-8). An answer longer than KEEP_MAX
 * is read once and not kept: Tier 0's tree listings and the side commits' log, kept, held 21 MB for the whole job.
 */
export function keptGit(run        , ms        , now              )                                          {
  let kept = new Map                                      ();
  let scope                = null;
  return {
    git: (root, args, opts) => {
      if (opts?.input !== undefined || ms <= 0) return run(root, args, opts);
      const key = JSON.stringify([root, args]);
      const hit = kept.get(key);
      if (hit && now() - hit.at < ms) return hit.r;
      const r = run(root, args, opts);
      // A no (exit 1: `--verify --quiet`, `--is-ancestor`) is an answer; any other exit is a failure, asked again.
      if ((r.ok || r.code === 1) && r.stdout.length <= KEEP_MAX) kept.set(key, { at: now(), r });
      return r;
    },
    scope(s) {
      if (s === scope) return;
      scope = s;
      kept = new Map();
    },
  };
}

/** HEAD as git names it in `root`, or null when it can't (no repository, no commit yet): what the filler's failure backoff is judged against. */
export function headSha(git        , root        )                {
  const r = git(root, ["rev-parse", "HEAD"]);
  return r.ok ? r.stdout.trim() : null;
}

/**
 * What HEAD points at in `root` ("ref: refs/heads/<branch>", or the commit when detached), read from the
 * checkout's HEAD file (through a worktree's .git file) with no git process; git is asked only where root
 * holds no .git of its own, null when it names no branch.
 */
export function headRef(git        , root        )                {
  try {
    const dot = join(root, ".git");
    const dir = statSync(dot).isDirectory() ? dot : resolve(root, readFileSync(dot, "utf8").replace(/^gitdir:/, "").trim());
    return readFileSync(join(dir, "HEAD"), "utf8").trim();
  } catch {
    const r = git(root, ["symbolic-ref", "-q", "HEAD"]);
    return r.ok ? `ref: ${r.stdout.trim()}` : null;
  }
}

/**
 * Blobs' bytes exactly as git stores them, from one `cat-file --batch` fed their ids (with the pins and
 * environment of every read, so a blob a partial clone lacks is never fetched): each id's bytes, or null
 * when git doesn't have it; null for the whole when git fails.
 */
export function catBlobs(root        , oids          , { bin = "git", caps = gitCaps(bin) }             = {})                                    {
  const out = new Map                       ();
  if (!oids.length) return out;
  const r = spawnSync(bin, gitArgv(["cat-file", "--batch"], caps), {
    cwd: root,
    env: gitEnv(process.env),
    input: oids.map((o) => `${o}\n`).join(""),
    maxBuffer: Infinity,
    stdio: ["pipe", "pipe", "ignore"],
  });
  if (r.status !== 0) return null;
  const bytes = r.stdout;
  // Each answer: "<oid> <type> <size>\n<bytes>\n", or "<oid> missing\n".
  for (let i = 0; i < bytes.length; ) {
    const nl = bytes.indexOf(10, i);
    const [oid, type, size] = bytes.subarray(i, nl).toString("latin1").split(" ");
    if (type === "missing") {
      out.set(oid , null);
      i = nl + 1;
    } else {
      out.set(oid , bytes.subarray(nl + 1, nl + 1 + Number(size)));
      i = nl + 1 + Number(size) + 1;
    }
  }
  return out;
}

/** A streaming git run: `done` settles once git has exited and all its output was handed over. */
                               
                                                      
                                                   
               
                                                                                                              
                
                 
 
/** A streaming git runner, which a test can replace. */
                                                                                                       

/**
 * Runs one git command with the pins, in `gitEnv`, handing its output to `onData` as it comes (whole
 * UTF-8 characters), so a long read neither holds everything in memory nor blocks the event loop.
 */
export function streamGit(root        , args          , onData                        , { bin = "git", caps = gitCaps(bin) }             = {})               {
  const child = spawn(bin, gitArgv(args, caps), { cwd: root, env: gitEnv(process.env), stdio: ["ignore", "pipe", "ignore"] });
  child.stdout.setEncoding("utf8");
  child.stdout.on("data", onData);
  const done = new Promise                                      ((resolve) => {
    child.on("error", () => resolve({ ok: false, code: null }));
    child.on("close", (code) => resolve({ ok: code === 0, code }));
  });
  return { done, stop: () => void child.kill(), pause: () => void child.stdout.pause(), resume: () => void child.stdout.resume() };
}

const capsByBin = new Map                 ();

/** What the installed git can do, read once per process. */
export function gitCaps(bin = "git")          {
  let caps = capsByBin.get(bin);
  if (!caps) {
    const r = spawnSync(bin, ["version"], { encoding: "utf8", env: gitEnv(process.env), stdio: ["ignore", "pipe", "ignore"] });
    caps = { version: parseGitVersion(r.stdout ?? "") };
    capsByBin.set(bin, caps);
  }
  return caps;
}
