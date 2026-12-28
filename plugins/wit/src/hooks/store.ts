/**
 * The token optimizer's local data, all under WIT_HOME (default ~/.claude/wit):
 *
 *   metrics.jsonl   one privacy-safe event per line (counts, sizes, salted hashes)
 *   tuning.json     the self-tuned settings, learned tips, savings and change history
 *   state/<s>.json  per-session pending nudges and hints, and the running savings total
 *   .salt           the per-machine salt for hashes (mode 0600)
 *
 * Privacy contract: only counts, byte sizes, tool names, file extensions, coarse command families
 * from an allowlist, and salted hashes of paths/sessions/projects are recorded. Never prompts, file
 * contents, file paths, full commands, or tool outputs. WIT_METRICS=off disables recording.
 */
import { createHash, randomBytes } from "node:crypto";
import { chmodSync, closeSync, mkdirSync, openSync, readFileSync, readSync, renameSync, statSync, writeFileSync, appendFileSync } from "node:fs";
import { basename, dirname, join, resolve } from "node:path";
import { get, isDict, pyCompact, pyDumps, pyFixed, pyIndent, pyStr } from "./compat.ts";
import { checkoutOf, slug } from "./checkout.ts";

/** `os.path.expanduser`: a leading ~ is the home folder. */
export const expandUser = (p: string) => (p === "~" || p.startsWith("~/") ? (process.env.HOME ?? "") + p.slice(1) : p);

/** Wit's data home: WIT_HOME, else ~/.claude/wit. */
export const home = () => expandUser(process.env.WIT_HOME || "~/.claude/wit");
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
export function readJson(path: string, fallback: any): any {
  try {
    return JSON.parse(readFileSync(path, "utf8"));
  } catch {
    return fallback;
  }
}

/** tuning.json over the defaults, one level deep. */
export function loadTuning(): Record<string, any> {
  const t = readJson(tuningFile(), {});
  if (!isDict(t)) throw new TypeError(`'${typeof t}' object has no attribute 'items'`);
  const merged: Record<string, any> = structuredClone(DEFAULTS);
  for (const [k, v] of Object.entries(t)) {
    if (isDict(v) && isDict(merged[k])) Object.assign(merged[k], v);
    else merged[k] = v;
  }
  return merged;
}

/** Writes a file whole, through a temporary file, so readers never see half of it. */
export function writeAtomic(path: string, text: string) {
  const tmp = `${path}.tmp`;
  writeFileSync(tmp, text);
  renameSync(tmp, path);
}

export function saveTuning(t: unknown) {
  mkdirSync(home(), { recursive: true });
  writeAtomic(tuningFile(), pyIndent(t));
}

let salt: string | undefined;

function getSalt(): string {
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
export const h = (value: unknown) =>
  createHash("sha256")
    .update(getSalt() + pyStr(value))
    .digest("hex")
    .slice(0, 12);

/** Whether Wit keeps a record of what happens: WIT_METRICS=off keeps none (PRIV-2). */
export const recording = () => (process.env.WIT_METRICS ?? "on").toLowerCase() !== "off";

/** Appends one event to metrics.jsonl, stamped with the time in seconds. */
export function log(event: Record<string, unknown>) {
  if (!recording()) return;
  mkdirSync(home(), { recursive: true });
  event.ts = Math.floor(Date.now() / 1000);
  appendFileSync(metricsFile(), pyCompact(event) + "\n");
}

/**
 * Writes a hook's answer to Claude Code; `systemMessage` is shown to the user, not the model. What
 * the model does read (added context, a deny's reason) is recorded as Wit's own tokens (BUD-8).
 */
export function emit(eventName: string, systemMessage: string | null = null, fields: Record<string, unknown> = {}) {
  const out: Record<string, unknown> = { hookSpecificOutput: { hookEventName: eventName, ...fields } };
  if (systemMessage) out.systemMessage = systemMessage;
  process.stdout.write(pyDumps(out));
  const read = [fields.additionalContext, fields.permissionDecisionReason].filter((v) => typeof v === "string").join("");
  if (read) recordInjection(eventName, read.length);
}

/** A folder's project key, as Wit's store names it: the shared git-free resolver (checkout.ts, beside it: a hook imports only its own folder), then its slug. */
export const projectSlug = (dir: string): string => slug(checkoutOf(dir));

/** The project the running hook's spend is for (BUD-16), set once from its event. */
let spendProject: string | null = null;
export function setSpendProject(dir: string | null) {
  spendProject = dir ? projectSlug(dir) : null;
}

/**
 * One injection in Wit's spend log (spend.jsonl, read by core/budget.ts): its time, event and size in
 * tokens (about 4 characters a token, rounded up: an estimate), never its text, and unpriced (the
 * hook isn't told the model). Off with WIT_METRICS=off; a failure never breaks the hook.
 */
export function recordInjection(eventName: string, chars: number) {
  if (!recording()) return;
  try {
    mkdirSync(home(), { recursive: true });
    appendFileSync(join(home(), "spend.jsonl"), `${JSON.stringify({ at: Date.now(), part: "inject", usd: null, count: 1, tokens: Math.ceil(chars / 4), est: true, event: eventName, ...(spendProject ? { project: spendProject } : {}) })}\n`);
  } catch {
    /* hooks never break the session */
  }
}

export interface State {
  denied: Record<string, number>; // path hash -> estimated tokens of the full read
  bash_warn: Record<string, number>; // family -> learned average output bytes
  saved: number;
  overridden?: string[];
  [k: string]: unknown;
}

/** Per-session state: pending nudges and hints awaiting an outcome, plus the running savings total. */
export function loadState(sid: string): State {
  const s = readJson(join(stateDir(), `${sid}.json`), {});
  for (const [k, d] of [
    ["denied", {}],
    ["bash_warn", {}],
    ["saved", 0],
  ] as const) {
    get(s, k); // throws on the old list format, as before
    if (!Object.hasOwn(s, k)) s[k] = d;
  }
  return s;
}

export function saveState(sid: string, s: State) {
  mkdirSync(stateDir(), { recursive: true });
  writeFileSync(join(stateDir(), `${sid}.json`), pyDumps(s));
}

/**
 * Savings are estimates (~4 bytes/token) counted once, so they're a lower bound: avoided output
 * would otherwise be re-sent on every later turn.
 */
export function recordSaving(sid: string, s: State, kind: string, tokens: number) {
  if (tokens <= 0 || !recording()) return;
  s.saved += tokens;
  log({ e: "saved", s: sid, k: kind, tok: tokens });
}

export const fmtTokens = (n: number) => (n >= 1000 ? `${pyFixed(n / 1000, 1)}k` : String(n));

/** Newlines in a file, reading at most `cap` bytes (about 20 MB) a megabyte at a time. */
export function countLines(path: string, cap = 20 * 1024 * 1024): number {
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

export function commandFamily(cmd: unknown): string {
  if (typeof cmd !== "string") throw new TypeError(`'${typeof cmd}' object has no attribute 'strip'`);
  const words = cmd
    .trim()
    .split(/\s+/)
    .filter((w) => w && !/^[A-Z_][A-Z0-9_]*=/.test(w));
  if (!words.length) return "other";
  const first = words[0]!.slice(words[0]!.lastIndexOf("/") + 1);
  if (!FAMILIES.has(first)) return "other";
  if (words.length > 1 && SUBCOMMANDS.has(words[1]!)) return `${first} ${words[1]}`;
  return first;
}
