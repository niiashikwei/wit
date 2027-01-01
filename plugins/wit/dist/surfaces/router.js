/**
 * The model router's files and switch. The router (router/route-prompt.py) is opt-in: turning it on
 * copies the script and its rules into Wit's data home, adds it to Claude Code's user settings as a
 * UserPromptSubmit hook (after backing settings.json up, and replacing any older standalone router
 * entry so a prompt is never routed twice), and creates the `enabled` flag the script checks first.
 * Turning it off removes the flag, so the script exits at once and logs nothing. An installed router
 * is brought up to the shipped one when Wit starts (syncRouter). Wit's own hooks
 * stay free of network calls (PRIV-3); only this script may ask Haiku about a prompt (PRIV-5).
 */
import { chmodSync, existsSync, lstatSync, mkdirSync, readFileSync, readlinkSync, realpathSync, renameSync, rmSync, statSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
                                                
import {             DEFAULT_TUNING, parseDecisions,                                                                             } from "../analyze/router.js";
import { buildTasks } from "../analyze/tasks.js";
import { count } from "../core/count.js";
import { claudeHome, witHome } from "../core/paths.js";
import { installedVersion, newer } from "../hooks/update.js";
import { editSettings } from "../improve/actions.js";

/** The router's folder in Wit's data home: its log, tuning, installed script and `enabled` flag. */
export const routerDir = () => join(witHome(), "router");
/** The router shipped with Wit (the same folder from `src/surfaces` and from `dist/surfaces`). */
const shipped = () => join(dirname(fileURLToPath(import.meta.url)), "..", "..", "router");

export const isEnabled = () => existsSync(join(routerDir(), "enabled"));
export const readRules = ()        => JSON.parse(readFileSync(join(shipped(), "rules.json"), "utf8"));
const readOr = (file        ) => (existsSync(file) ? readFileSync(file, "utf8") : "");
export const readDecisions = ()             => parseDecisions(readOr(join(routerDir(), "route.jsonl")));

export function readTuning()         {
  try {
    const t = JSON.parse(readOr(join(routerDir(), "tuning.json")));
    return { min_conf: typeof t.min_conf === "number" ? t.min_conf : DEFAULT_TUNING.min_conf, examples: Array.isArray(t.examples) ? t.examples : [] };
  } catch {
    return DEFAULT_TUNING;
  }
}

/** Every prompt as stored, whole, with its line count when one was kept (none before 2.16.1), by its task's id. */
function askedPrompts(db              )                     {
  const rows = db.prepare("select p.session, p.at, coalesce(p.text, '') as text, l.lines from prompts p left join prompt_lines l using (session, at)").all()                                                          ;
  return new Map(rows.map((r) => [`${r.session}:${r.at}`, { text: r.text, lines: r.lines }]));
}

/** What the router's report is made from: a project's tasks and prompts, the log, the shipped rules, the tuning and the switch. */
export const routerInput = (db              , now        )              => ({
  tasks: buildTasks(db, { range: "all" }, now), asked: askedPrompts(db), decisions: readDecisions(), rules: readRules(), tuning: readTuning(), enabled: isEnabled(), now,
});

/** Where tuning is written, so `wit router tune` can show what changed. */
export function writeTuning(t        , notes          , now        ) {
  mkdirSync(routerDir(), { recursive: true });
  writeFileSync(join(routerDir(), "tuning.json"), `${JSON.stringify(t, null, 1)}\n`);
  if (notes.length) writeFileSync(join(routerDir(), "tuning-history.jsonl"), notes.map((text) => JSON.stringify({ ts: new Date(now).toISOString(), text })).join("\n") + "\n", { flag: "a" });
}

/** Replaces a file whole: written beside it under this process's name and renamed over, so several Wits starting together never leave half of one. A link stays a link, one whose target doesn't exist yet too, and the file keeps its permissions. */
function replaceFile(file        , text        ) {
  // Throws on links that lead back to themselves.
  const mode = statSync(file, { throwIfNoEntry: false })?.mode;
  const at = mode === undefined ? linksTo(file) : realpathSync(file);
  const tmp = `${at}.${process.pid}.tmp`;
  writeFileSync(tmp, text, { mode });
  // The umask takes bits off a new file's mode, so it is set again.
  if (mode !== undefined) chmodSync(tmp, mode);
  renameSync(tmp, at);
}
/** Where a path with no file at it leads, through any links: realpath can't say, as it wants the file to exist. */
const linksTo = (path        )         =>
  lstatSync(path, { throwIfNoEntry: false }) ? linksTo(resolve(realpathSync(dirname(path)), readlinkSync(path))) : path;

const FILES = ["route-prompt.py", "rules.json"];
const script = () => join(routerDir(), FILES[0] );
/** The version of the Wit whose files are installed, written beside them (none before 2.16.1). */
const stamp = () => join(routerDir(), "version");
/** Whether a newer Wit's whole copy is installed: an older one still running (an open session's) leaves it alone. */
const newerInstalled = (version        ) => newer(readOr(stamp()).trim(), version) && FILES.every((f) => existsSync(join(routerDir(), f)));

/** Puts the files in `from` into Wit's data home where they differ, unless a newer Wit's are there; returns whether any changed. */
function installFiles(from        , version        )          {
  if (newerInstalled(version)) return false;
  mkdirSync(routerDir(), { recursive: true });
  const shippedText = (f        ) => readFileSync(join(from, f), "utf8");
  const stale = FILES.filter((f) => readOr(join(routerDir(), f)) !== shippedText(f));
  for (const f of stale) replaceFile(join(routerDir(), f), shippedText(f));
  if (readOr(stamp()) !== version) replaceFile(stamp(), version);
  return stale.length > 0;
}

const OLD_ENTRY = /\/hooks\/route-prompt\.py/;
/** Guarded, so deleting Wit's data home never blocks a prompt: python3 exits 2 on a missing script, which Claude Code takes as "block" (ROUTE-12). */
const hookCommand = () => `[ -f "${script()}" ] || exit 0; exec python3 "${script()}"`;
/** 2.16.0's command: the one form a start replaces. Any other a person has changed by hand, so it is theirs. */
const unguardedCommand = () => `python3 "${script()}"`;
const commandOf = (h     ) => String(h?.command ?? "");
const commandsOf = (e     )           => (Array.isArray(e?.hooks) ? e.hooks.map(commandOf) : []);
const promptHooks = (s                     )        => (Array.isArray(s.hooks?.UserPromptSubmit) ? s.hooks.UserPromptSubmit : []);
/** Whether a command runs the script in Wit's data home, however it was written (2.16.0's had no guard). */
const isOurs = (command        ) => command.includes(script());

/** The settings text with the router hook in place of any older one, the other hooks kept; null when it isn't valid JSON. */
export function withRouterHook(text               )                {
  const isRouter = (c        ) => isOurs(c) || OLD_ENTRY.test(c);
  return editSettings(text, (s) => {
    const kept = promptHooks(s).flatMap((e) => {
      if (!commandsOf(e).some(isRouter)) return [e];
      const hooks = e.hooks.filter((h     ) => !isRouter(commandOf(h)));
      return hooks.length ? [{ ...e, hooks }] : [];
    });
    (s.hooks ??= {}).UserPromptSubmit = [...kept, { hooks: [{ type: "command", command: hookCommand(), timeout: 20 }] }];
  });
}

/** Whether settings run Wit's router by 2.16.0's command, or more than once. Settings that aren't valid JSON run nothing. */
function outdatedEntry(text        )          {
  let ours           = [];
  editSettings(text, (s) => void (ours = promptHooks(s).flatMap(commandsOf).filter(isOurs)));
  return ours.includes(unguardedCommand()) || ours.length > 1;
}

/** Writes settings.json, what it held kept in Wit's backups first; returns the backup, null when there was no file. */
function writeSettings(file        , before               , after        , now        )                {
  let backup                = null;
  if (before != null) {
    mkdirSync(join(witHome(), "backups"), { recursive: true });
    backup = join(witHome(), "backups", `settings-router-${now}.json`);
    writeFileSync(backup, before);
  }
  mkdirSync(dirname(file), { recursive: true });
  replaceFile(file, after);
  return backup;
}

const settingsIn = (home        ) => {
  const file = join(home, "settings.json");
  return { file, before: existsSync(file) ? readFileSync(file, "utf8") : null };
};

/**
 * Turns the router on or off. On installs it first (copy, settings hook with a backup) and refuses,
 * changing nothing, when settings.json is not valid JSON. Off only removes the flag.
 */
export function setRouter(on         , now        , home = claudeHome()) {
  if (!on) {
    rmSync(join(routerDir(), "enabled"), { force: true });
    return { enabled: false, settings: null                 , backup: null                  };
  }
  const { file, before } = settingsIn(home);
  const after = withRouterHook(before);
  if (after == null) throw new Error(`Refused: ${file} is not valid JSON, so Wit won't edit it.`);
  installFiles(shipped(), installedVersion());
  const backup = after === before ? null : writeSettings(file, before, after, now);
  writeFileSync(join(routerDir(), "enabled"), "");
  return { enabled: true, settings: file, backup };
}

/**
 * Brings a router that is already installed up to this Wit's (ROUTE-9, ROUTE-12): its script and rules when they
 * differ, and with `entry` its hook in settings.json (after a backup) when that is 2.16.0's or there are two. It installs nothing
 * that wasn't there, never touches the switch, leaves a newer Wit's install and settings that aren't valid JSON
 * alone, and never throws: Wit starts all the same.
 */
export function syncRouter(now        , { entry = true, from = shipped(), version = installedVersion()          , home = claudeHome() } = {}) {
  const done = { files: false, settings: null                 , backup: null                  };
  try {
    if (existsSync(script())) done.files = installFiles(from, version);
    const { file, before } = settingsIn(home);
    if (!entry || newerInstalled(version) || before === null || !outdatedEntry(before)) return done;
    done.backup = writeSettings(file, before, withRouterHook(before) , now);
    done.settings = file;
  } catch {
    // A folder that can't be read or written: what is installed stays as it is.
  }
  return done;
}

/** The text `wit router` prints: the switch, what it would have saved, what it really saved and how reroutes scored. */
export function routerSummary(r                                 )         {
  const usd = (n        ) => `$${n.toFixed(2)}`;
  const score = r.quality.avg == null ? "" : `, scoring ${r.quality.avg}/100`;
  return `Router ${r.enabled ? "on" : "off"}. ${count(r.prompts, "prompt")}, ${usd(r.spend)} spent.\nWould have saved: ${usd(r.would.a.all)} router only, ${usd(r.would.b.all)} with the session on Sonnet (${usd(r.would.b.week)} in the last 7 days).\nReally saved: ${usd(r.real.saved)} across ${count(r.real.rerouted, "reroute")}${score}.`;
}
