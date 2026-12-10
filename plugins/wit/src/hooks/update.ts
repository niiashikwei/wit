/**
 * Wit updates: is a newer version out, and install it.
 *
 * Wit itself makes no network calls (PRIV-3). At most once a day, in the background, the check asks
 * Claude Code to refresh the marketplace Wit was installed from (`claude plugin marketplace update
 * <marketplace>`), then reads the plugin's version from that local copy. Updating runs Claude Code's
 * own `claude plugin update wit@<marketplace>`.
 *
 * Off switches: `"update": {"check": false}` in tuning.json, or WIT_UPDATE_CHECK=off.
 * Automatic updates: `update auto on` (or WIT_AUTO_UPDATE=on). The command line is surfaces/update.ts.
 */
import { spawn as spawnChild, spawnSync } from "node:child_process";
import { accessSync, constants, mkdirSync, statSync } from "node:fs";
import { delimiter, dirname, extname, join, normalize } from "node:path";
import { get, isDict, num, pyDumps, pyStr, truthy } from "./compat.ts";
import { expandUser, home, readJson, tuningFile, writeAtomic } from "./store.ts";

const PLUGIN = join(import.meta.dirname, "..", "..");
const DAY = 86400;
const NAME = "wit";

export const stateFile = () => join(home(), "update.json");

function write(path: string, data: unknown) {
  mkdirSync(dirname(path), { recursive: true });
  writeAtomic(path, pyDumps(data));
}

const OFF = ["off", "0", "false", "no"];

/** Whether to check and whether to update on its own: tuning.json, then the environment. */
export function settings() {
  const u = get(readJson(tuningFile(), {}), "update") || {};
  let check = get(u, "check", true) !== false;
  let auto = get(u, "auto", false) === true;
  const envCheck = (process.env.WIT_UPDATE_CHECK ?? "").toLowerCase();
  const envAuto = (process.env.WIT_AUTO_UPDATE ?? "").toLowerCase();
  if (OFF.includes(envCheck)) check = false;
  if (["on", "1", "true", "yes"].includes(envAuto)) auto = true;
  else if (OFF.includes(envAuto)) auto = false;
  return { check, auto: check && auto };
}

/** "1.2.3" or "v1.2.3" as numbers; null when any part isn't a whole number. */
export function versionTuple(v: unknown): number[] | null {
  const s = (v === null || v === undefined ? "None" : String(v)).trim().replace(/^v+/, "");
  const parts = s.split(".");
  if (!parts.every((p) => /^\s*[+-]?\d+\s*$/.test(p))) return null;
  return parts.map((p) => Number(p));
}

export function newer(latest: unknown, installed: unknown): boolean {
  const a = versionTuple(latest);
  const b = versionTuple(installed);
  if (!a || !b) return false;
  for (let i = 0; i < Math.min(a.length, b.length); i++) if (a[i] !== b[i]) return a[i]! > b[i]!;
  return a.length > b.length;
}

export const installedVersion = () => get(readJson(join(PLUGIN, ".claude-plugin", "plugin.json"), {}), "version");

/** `shutil.which`: the first executable file of that name on PATH. */
function which(name: string): string | null {
  for (const dir of (process.env.PATH ?? "/bin:/usr/bin").split(delimiter)) {
    const p = join(dir, name);
    try {
      if (!statSync(p).isFile()) continue;
      accessSync(p, constants.X_OK);
      return p;
    } catch {
      /* not here */
    }
  }
  return null;
}

const claudeBin = () => process.env.WIT_CLAUDE_BIN || which("claude");

const ERRORS: Record<string, string> = {
  ENOENT: "FileNotFoundError",
  EACCES: "PermissionError",
  ETIMEDOUT: "TimeoutExpired",
};

/** Runs one Claude Code command; null when it worked, else what went wrong. */
function runClaude(claude: string, args: string[]): string | null {
  const what = args.slice(0, 3).join(" ");
  const r = spawnSync(claude, args, { encoding: "utf8", timeout: 180_000, stdio: ["ignore", "pipe", "pipe"] });
  if (r.error) return `${what}: ${ERRORS[String((r.error as NodeJS.ErrnoException).code)] ?? "OSError"}`;
  if (r.status !== 0) return `${what} failed: ${[...(r.stderr || r.stdout).trim()].slice(0, 200).join("")}`;
  return null;
}

/** The marketplace this plugin came from: its name and its local copy of Wit's plugin.json. */
function marketplace(): { name: string; file: string } | null {
  const cfg = expandUser(process.env.CLAUDE_CONFIG_DIR || "~/.claude");
  const known = readJson(join(cfg, "plugins", "known_marketplaces.json"), {});
  if (!isDict(known)) throw new TypeError("'list' object has no attribute 'items'");
  for (const [name, m] of Object.entries(known)) {
    const loc = get(m, "installLocation");
    // No install location: nothing on disk to read (never the current folder).
    if (!loc) continue;
    const listing = readJson(join(loc, ".claude-plugin", "marketplace.json"), {});
    const entry = (get(listing, "plugins", []) as unknown[]).find((p) => get(p, "name") === NAME);
    if (!entry || typeof get(entry, "source") !== "string") continue;
    return { name, file: normalize(join(loc, get(entry, "source"), ".claude-plugin", "plugin.json")) };
  }
  return null;
}

const now = () => Date.now() / 1000;

/** Reads the newest version (at most once a day unless forced) and remembers it. */
export function check(force = false, at?: number): Record<string, any> {
  const t = at || now();
  const state = readJson(stateFile(), {});
  const installed = installedVersion();
  if (!force && t - num(get(state, "checked_at", 0)) < DAY) {
    state.installed = installed;
    return state;
  }
  const m = marketplace();
  Object.assign(state, { checked_at: t, installed, marketplace: m?.name ?? NAME });
  delete state.error;
  if (!m) state.error = "Wit's marketplace wasn't found";
  else {
    const claude = claudeBin();
    // Without the claude command the local copy may be stale, but it's still worth reading.
    const err = claude ? runClaude(claude, ["plugin", "marketplace", "update", m.name]) : null;
    const latest = get(readJson(m.file, {}), "version");
    if (truthy(latest)) state.latest = latest;
    if (err || !truthy(latest)) state.error = err || "the marketplace has no version for Wit";
  }
  write(stateFile(), state);
  return state;
}

/** Updates through Claude Code's own plugin commands and records how it went. */
export function apply(at?: number): Record<string, any> {
  const state = check(true, at);
  const claude = claudeBin();
  const target = get(state, "latest");
  const result: Record<string, unknown> = { at: at || now(), version: target, ok: false };
  if (!claude) result.error = "the claude command isn't on PATH";
  else if (!newer(target, get(state, "installed"))) Object.assign(result, { ok: true, error: null, skipped: "already up to date" });
  else {
    const err = runClaude(claude, ["plugin", "update", `${NAME}@${get(state, "marketplace", NAME)}`]);
    Object.assign(result, { ok: !err, error: err });
  }
  state.applied = result;
  write(stateFile(), state);
  return state;
}

export function setAuto(on: boolean) {
  const t = readJson(tuningFile(), {});
  if (!isDict(get(t, "update", {}))) throw new TypeError("'update' is not an object");
  t.update = { ...(t.update ?? {}), auto: on };
  write(tuningFile(), t);
  return settings();
}

/** Runs the update command detached, so a session never waits on the network or an update. */
function spawn(...args: string[]) {
  const script = join(import.meta.dirname, "..", "surfaces", `update${extname(import.meta.filename)}`);
  const child = spawnChild(process.execPath, [script, ...args], { detached: true, stdio: "ignore" });
  child.on("error", () => {});
  child.unref();
}

/**
 * What session start tells the person and Claude, kicking off a check or an update when due.
 * Returns [message for the person, line for Claude], either null.
 */
export function notice(at?: number): [string | null, string | null] {
  const s = settings();
  if (!s.check) return [null, null];
  const t = at || now();
  const state = readJson(stateFile(), {});
  if (t - num(get(state, "checked_at", 0)) >= DAY) spawn("check");
  const installed = installedVersion();
  const latest = get(state, "latest");
  const applied = get(state, "applied") || {};
  if (!newer(latest, installed)) return [null, null];
  if (get(applied, "version") === latest && truthy(get(applied, "ok")))
    return [`Wit ${latest} is installed: restart Claude Code to load it (running ${installed}).`, null];
  if (get(applied, "version") === latest && truthy(get(applied, "error")))
    return [
      `Wit couldn't update itself to ${latest} (${pyStr(applied.error)}). Run /wit:update to try again.`,
      `- Wit ${latest} is available but the automatic update failed; offer the user /wit:update.`,
    ];
  if (s.auto) {
    spawn("apply");
    return [`Wit is updating from ${installed} to ${latest} in the background; restart Claude Code once it's done.`, null];
  }
  return [
    `Wit ${latest} is out (you have ${installed}). Run /wit:update to install it, or \`/wit:update auto\` to stay up to date.`,
    `- A newer Wit (${latest}, installed ${installed}) is available. Tell the user once, briefly, and offer to run /wit:update.`,
  ];
}

/** The `update` command line: check [--force] | apply | auto on|off | status. Prints JSON. */
export function main(argv: string[]): string {
  const cmd = argv[0] ?? "status";
  let state: Record<string, any>;
  if (cmd === "check") state = check(argv.includes("--force"));
  else if (cmd === "apply") state = apply();
  else if (cmd === "auto") return pyDumps(setAuto(argv[1] === "on"));
  else {
    state = readJson(stateFile(), {});
    state.installed = installedVersion();
  }
  state.newer = newer(get(state, "latest"), get(state, "installed"));
  state.settings = settings();
  return pyDumps(state);
}

