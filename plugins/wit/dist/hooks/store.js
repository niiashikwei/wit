/**
 * The token optimizer's local data, all under WIT_HOME (default ~/.claude/wit):
 *
 *   metrics.jsonl   one privacy-safe event per line (counts, sizes, salted hashes)
 *   tuning.json     the self-tuned settings, learned tips, savings and change history
 *   state/<s>.json  per-session pending nudges and hints, and the running savings total (state/<s>.lock while a hook changes it)
 *   .salt           the per-machine salt for hashes (mode 0600)
 *
 * Privacy contract: only counts, byte sizes, tool names, file extensions, coarse command families
 * from an allowlist, and salted hashes of paths/sessions/projects are recorded. Never prompts, file
 * contents, file paths, full commands, or tool outputs. WIT_METRICS=off disables recording.
 */
import { createHash, randomBytes } from "node:crypto";
import { chmodSync, closeSync, mkdirSync, openSync, readFileSync, readSync, realpathSync, renameSync, rmSync, statSync, writeFileSync, appendFileSync } from "node:fs";
import { basename, dirname, join, resolve, sep } from "node:path";
import { get, isDict, pyCompact, pyDumps, pyFixed, pyIndent, pyStr } from "./compat.js";
import { checkoutOf, slug } from "./checkout.js";

/** `os.path.expanduser`: a leading ~ is the home folder. */
export const expandUser = (p        ) => (p === "~" || p.startsWith("~/") ? (process.env.HOME ?? "") + p.slice(1) : p);

/**
 * A path's real spelling: made absolute, with links followed through the nearest folder that exists (the rest
 * may not be made yet), or the absolute path itself when nothing on the way can be read.
 */
export function realPath(path        , real                           = realpathSync.native)         {
  const full = resolve(path);
  try {
    return real(full);
  } catch {
    const up = dirname(full);
    return up === full ? full : join(realPath(up, real), basename(full));
  }
}

/** One of Wit's own tests (test/*.test.ts, test/e2e/*.spec.ts) as the script a process was started on; what a test file is in a project is core/code.ts's rule (PROD-9), not this. */
const OWN_TEST = /\.(test|spec)\.ts$/;

/** Whether this process is a test: started by node's test runner, a Playwright worker (or a child of either), or a test file run on its own. */
const underTest = () => Boolean(process.env.NODE_TEST_CONTEXT || process.env.TEST_WORKER_INDEX) || OWN_TEST.test(String(process.argv[1]));

/**
 * In a test, a path inside the account's real ~/.claude is refused, so a test can never read or write the
 * user's own data (PRIV-7); every resolver of Wit's home and of Claude's goes through here. Inside means by
 * its spelling or by where its links lead, in any case where the disk ignores case (`os`). The real folder
 * comes from the account database, not from $HOME, which the test preload moves. Outside a test nothing is
 * checked, nothing on disk is read and node:os is never loaded (a hook stays slim).
 */
export function guarded(path        , os         = process.platform)         {
  if (!underTest()) return path;
  const real = join(process.getBuiltinModule("node:os").userInfo().homedir, ".claude");
  const fold = (p        ) => (os === "darwin" || os === "win32" ? p.toLowerCase() : p);
  const inside = (p        , dir        ) => fold(p) === fold(dir) || fold(p).startsWith(fold(dir) + sep);
  if (inside(resolve(path), real) || inside(realPath(path), realPath(real))) throw new Error(`a test reached the real data folder: ${path}`);
  return path;
}

/** Wit's data home: WIT_HOME, else ~/.claude/wit. */
export const home = () => guarded(expandUser(process.env.WIT_HOME || "~/.claude/wit"));
/** Claude Code's home as a hook reads it: CLAUDE_CONFIG_DIR, else ~/.claude. */
export const claudeDir = () => guarded(expandUser(process.env.CLAUDE_CONFIG_DIR || "~/.claude"));
export const metricsFile = () => join(home(), "metrics.jsonl");
export const tuningFile = () => join(home(), "tuning.json");
export const stateDir = () => join(home(), "state");

export const DEFAULTS = {
  version: 1,
  pinned: false, // true = tuner reports but never changes settings
  read_guard: { mode: "warn", max_lines: 800 }, // mode: off | warn | nudge
  bash: { noisy_bytes: 20000, noisy_families: {} },
  claude_md_max_lines: 200,
  tips: [],
  history: [],
};

/** A JSON file, or `fallback` when it's missing or unreadable. */
export function readJson(path        , fallback     )      {
  try {
    return JSON.parse(readFileSync(path, "utf8"));
  } catch {
    return fallback;
  }
}

/** tuning.json over the defaults, one level deep. */
export function loadTuning()                      {
  const t = readJson(tuningFile(), {});
  if (!isDict(t)) throw new TypeError(`'${typeof t}' object has no attribute 'items'`);
  const merged                      = structuredClone(DEFAULTS);
  for (const [k, v] of Object.entries(t)) {
    if (isDict(v) && isDict(merged[k])) Object.assign(merged[k], v);
    else merged[k] = v;
  }
  return merged;
}

/** Writes a file whole, through a temporary file of this process's own, so readers never see half of it and two writers never share one. */
export function writeAtomic(path        , text        ) {
  const tmp = `${path}.${process.pid}.tmp`;
  writeFileSync(tmp, text);
  renameSync(tmp, path);
}

export function saveTuning(t         ) {
  mkdirSync(home(), { recursive: true });
  writeAtomic(tuningFile(), pyIndent(t));
}

let salt                    ;

function getSalt()         {
  if (salt !== undefined) return salt;
  const path = join(home(), ".salt");
  try {
    salt = readFileSync(path, "utf8").trim();
  } catch {
    mkdirSync(home(), { recursive: true });
    const s = randomBytes(16).toString("hex");
    writeFileSync(path, s, { mode: 0o600 });
    chmodSync(path, 0o600);
    salt = s;
  }
  return salt;
}

/** Salted, truncated hash: stable on this machine, meaningless elsewhere. */
export const h = (value         ) =>
  createHash("sha256")
    .update(getSalt() + pyStr(value))
    .digest("hex")
    .slice(0, 12);

/** Whether Wit keeps a record of what happens: WIT_METRICS=off keeps none (PRIV-2). */
export const recording = () => (process.env.WIT_METRICS ?? "on").toLowerCase() !== "off";

/** Appends one event to metrics.jsonl, stamped with the time in seconds. */
export function log(event                         ) {
  if (!recording()) return;
  mkdirSync(home(), { recursive: true });
  event.ts = Math.floor(Date.now() / 1000);
  appendFileSync(metricsFile(), pyCompact(event) + "\n");
}

/**
 * Writes a hook's answer to Claude Code; `systemMessage` is shown to the user, not the model. What
 * the model does read (added context, a deny's reason) is recorded as Wit's own tokens (BUD-8).
 */
export function emit(eventName        , systemMessage                = null, fields                          = {}) {
  const out                          = { hookSpecificOutput: { hookEventName: eventName, ...fields } };
  if (systemMessage) out.systemMessage = systemMessage;
  process.stdout.write(pyDumps(out));
  const read = [fields.additionalContext, fields.permissionDecisionReason].filter((v) => typeof v === "string").join("");
  if (read) recordInjection(eventName, read.length);
}

/** A folder's project key, as Wit's store names it: the shared git-free resolver (checkout.ts, beside it: a hook imports only its own folder), then its slug. */
export const projectSlug = (dir        )         => slug(checkoutOf(dir));

/** The project the running hook's spend is for (BUD-16), set once from its event. */
let spendProject                = null;
export function setSpendProject(dir               ) {
  spendProject = dir ? projectSlug(dir) : null;
}

/**
 * One injection in Wit's spend log (spend.jsonl, read by core/budget.ts): its time, event and size in
 * tokens (about 4 characters a token, rounded up: an estimate), never its text, and unpriced (the
 * hook isn't told the model). Off with WIT_METRICS=off; a failure never breaks the hook.
 */
export function recordInjection(eventName        , chars        ) {
  if (!recording()) return;
  try {
    mkdirSync(home(), { recursive: true });
    appendFileSync(join(home(), "spend.jsonl"), `${JSON.stringify({ at: Date.now(), part: "inject", usd: null, count: 1, tokens: Math.ceil(chars / 4), est: true, event: eventName, ...(spendProject ? { project: spendProject } : {}) })}\n`);
  } catch {
    /* hooks never break the session */
  }
}

                        
                                                                                   
                                                                              
                
                                                                                                     
                       
 

/** Per-session state: pending nudges and hints awaiting an outcome, plus the running savings total. */
export function loadState(sid        )        {
  const s = readJson(join(stateDir(), `${sid}.json`), {});
  for (const [k, d] of [
    ["denied", {}],
    ["bash_warn", {}],
    ["saved", 0],
  ]         ) {
    get(s, k); // throws on the old list format, as before
    if (!Object.hasOwn(s, k)) s[k] = d;
  }
  return s;
}

/** How long a hook waits for another's lock, how often it looks, and the age past which its holder must have crashed. */
const LOCK_WAIT_MS = 50;
const LOCK_LOOK_MS = 2;
const LOCK_STALE_MS = 2000;

/** Makes the lock file, waiting for another hook's to go; false when it is still held at the end of the wait. */
function takeLock(path        )          {
  const end = Date.now() + LOCK_WAIT_MS;
  for (;;) {
    try {
      closeSync(openSync(path, "wx"));
      return true;
    } catch (e) {
      if ((e                         ).code !== "EEXIST") throw e;
    }
    // No age (its hook has just let it go) is not an old one. Two hooks taking over one crashed lock at the same
    // instant can both have it: at worst one change is lost, once, after a crash.
    if (Number(statSync(path, { throwIfNoEntry: false })?.mtimeMs) < Date.now() - LOCK_STALE_MS) rmSync(path, { force: true });
    else if (Date.now() >= end) return false;
    else Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, LOCK_LOOK_MS);
  }
}

/**
 * Changes a session's state, the only way to: read, changed and written under its lock (state/<s>.lock), since
 * Claude Code runs a session's hooks at the same time and one's write would drop another's (HOOK-3). Returns what
 * `change` returns, or null, with nothing changed, when another hook holds the lock for too long.
 */
export function withState   (sid        , change                 )           {
  mkdirSync(stateDir(), { recursive: true });
  const lock = join(stateDir(), `${sid}.lock`);
  if (!takeLock(lock)) return null;
  try {
    const s = loadState(sid);
    const result = change(s);
    writeAtomic(join(stateDir(), `${sid}.json`), pyDumps(s));
    return result;
  } finally {
    rmSync(lock, { force: true });
  }
}

/**
 * Savings are estimates (~4 bytes/token) counted once, so they're a lower bound: avoided output
 * would otherwise be re-sent on every later turn.
 */
export function recordSaving(sid        , s       , kind        , tokens        ) {
  if (tokens <= 0 || !recording()) return;
  s.saved += tokens;
  log({ e: "saved", s: sid, k: kind, tok: tokens });
}

export const fmtTokens = (n        ) => (n >= 1000 ? `${pyFixed(n / 1000, 1)}k` : String(n));

/** Newlines in a file, reading at most `cap` bytes (about 20 MB) a megabyte at a time. */
export function countLines(path        , cap = 20 * 1024 * 1024)         {
  const fd = openSync(path, "r");
  try {
    const buf = Buffer.allocUnsafe(1 << 20);
    let n = 0;
    let read = 0;
    while (read < cap) {
      const got = readSync(fd, buf, 0, buf.length, null);
      if (!got) break;
      read += got;
      let i = -1;
      while ((i = buf.indexOf(10, i + 1)) !== -1 && i < got) n++;
    }
    return n;
  } finally {
    closeSync(fd);
  }
}

/**
 * Command families we may record. Anything else is logged as "other" so custom script names
 * (which can be identifying) never reach the metrics file.
 */
export const FAMILIES = new Set(
  (
    "npm npx pnpm yarn bun node tsc jest vitest eslint python python3 pytest pip uv poetry ruff mypy " +
    "go cargo make mvn gradle dotnet swift xcodebuild git gh docker kubectl terraform helm " +
    "ls cat find grep rg tree du head tail sed awk curl bundle rspec rails php composer"
  ).split(" "),
);
export const SUBCOMMANDS = new Set(
  "test install build run log diff status show lint check ls logs describe get plan apply ci".split(" "),
);

export function commandFamily(cmd         )         {
  if (typeof cmd !== "string") throw new TypeError(`'${typeof cmd}' object has no attribute 'strip'`);
  const words = cmd
    .replace(/^\s*set\s+-[a-z]*o\s+pipefail\s*(;|&&|\n)/, "") // the prefix the bash hint suggests
    .trim()
    .split(/\s+/)
    .filter((w) => w && !/^[A-Z_][A-Z0-9_]*=/.test(w));
  if (!words.length) return "other";
  const first = words[0] .slice(words[0] .lastIndexOf("/") + 1);
  if (!FAMILIES.has(first)) return "other";
  if (words.length > 1 && SUBCOMMANDS.has(words[1] )) return `${first} ${words[1]}`;
  return first;
}

/** Whether a command already limits its output: then it gets no hint (HOOK-5), and after one it is the heeded run (SAVE-1). */
export const limitsOutput = (cmd        ) => cmd.includes("| tail") || cmd.includes("| head") || cmd.includes(" -q");
