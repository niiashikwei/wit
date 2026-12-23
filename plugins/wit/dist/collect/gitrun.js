/**
 * The one way Wit runs git for data it reads by machine. Every call pins the config that changes
 * git's output (colour, quoting, signatures, decorations, external diff tools), runs in the C locale
 * with no prompts and no fetching of missing objects (PRIV-5), and reports whether it succeeded: a
 * failed command is never mistaken for empty output (DATA-3).
 */
import { spawnSync } from "node:child_process";

                                                  
                                                     
                                                                             
/** A git runner: what ingest calls, so a test can make git fail on purpose. */
                                                                 

/** `git version 2.39.5 (Apple Git-154)` and `git version 2.45.1.windows.1` → [major, minor, patch]. */
export function parseGitVersion(text        )                    {
  const m = text.match(/git version (\d+)\.(\d+)(?:\.(\d+))?/);
  return m ? [+m[1] , +m[2] , +(m[3] ?? 0)] : null;
}

/** At least `min`, comparing major, minor, then patch. */
const atLeast = (v            , min            ) => v[0] - min[0] || v[1] - min[1] || v[2] - min[2];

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

/** The environment git runs in: the caller's, in the C locale, unable to prompt or fetch. */
export function gitEnv(base                   )                    {
  return {
    ...base,
    LC_ALL: "C",
    GIT_NO_LAZY_FETCH: "1",
    GIT_TERMINAL_PROMPT: "0",
    GIT_ASKPASS: "true",
    GIT_SSH_COMMAND: "ssh -oBatchMode=yes",
  };
}

                                                   

/** Runs one git command with no output cap; the exit code says what happened. */
export function runGit(root        , args          , opts             = {})            {
  const bin = opts.bin ?? "git";
  const caps = opts.caps ?? gitCaps(bin);
  const r = spawnSync(bin, gitArgv(args, caps), {
    cwd: root,
    env: gitEnv(process.env),
    encoding: "utf8",
    maxBuffer: Infinity,
    stdio: ["ignore", "pipe", "ignore"],
  });
  return { ok: r.status === 0, code: r.status, stdout: r.stdout ?? "" };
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
