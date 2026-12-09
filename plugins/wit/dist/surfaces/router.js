/**
 * The model router's files and switch. The router (router/route-prompt.py) is opt-in: turning it on
 * copies the script and its rules into Wit's data home, adds it to Claude Code's user settings as a
 * UserPromptSubmit hook (after backing settings.json up, and replacing any older standalone router
 * entry so a prompt is never routed twice), and creates the `enabled` flag the script checks first.
 * Turning it off removes the flag, so the script exits at once and logs nothing. Wit's own hooks
 * stay free of network calls (PRIV-3); only this script may ask Haiku about a prompt (PRIV-5).
 */
import { copyFileSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { DEFAULT_TUNING, parseDecisions,                                                           } from "../analyze/router.js";
import { claudeHome, witHome } from "../core/paths.js";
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

/** Where tuning is written, so `wit router tune` can show what changed. */
export function writeTuning(t        , notes          , now        ) {
  mkdirSync(routerDir(), { recursive: true });
  writeFileSync(join(routerDir(), "tuning.json"), `${JSON.stringify(t, null, 1)}\n`);
  if (notes.length) writeFileSync(join(routerDir(), "tuning-history.jsonl"), notes.map((text) => JSON.stringify({ ts: new Date(now).toISOString(), text })).join("\n") + "\n", { flag: "a" });
}

const OLD_ENTRY = /\/hooks\/route-prompt\.py/;
const hookCommand = () => `python3 "${join(routerDir(), "route-prompt.py")}"`;
const commandsOf = (e     )           => (Array.isArray(e?.hooks) ? e.hooks.map((h     ) => String(h?.command ?? "")) : []);

/** The settings text with the router hook in place of any older standalone one; null when it isn't valid JSON. */
export function withRouterHook(text               )                {
  return editSettings(text, (s) => {
    const hooks = (s.hooks ??= {});
    const list        = Array.isArray(hooks.UserPromptSubmit) ? hooks.UserPromptSubmit : [];
    const kept = list.filter((e) => !commandsOf(e).some((c) => OLD_ENTRY.test(c) || c === hookCommand()));
    hooks.UserPromptSubmit = [...kept, { hooks: [{ type: "command", command: hookCommand(), timeout: 20 }] }];
  });
}

/**
 * Turns the router on or off. On installs it first (copy, settings hook with a backup) and refuses,
 * changing nothing, when settings.json is not valid JSON. Off only removes the flag.
 */
export function setRouter(on         , now        , home = claudeHome()) {
  const dir = routerDir();
  if (!on) {
    rmSync(join(dir, "enabled"), { force: true });
    return { enabled: false, settings: null                 , backup: null                  };
  }
  const file = join(home, "settings.json");
  const before = existsSync(file) ? readFileSync(file, "utf8") : null;
  const after = withRouterHook(before);
  if (after == null) throw new Error(`Refused: ${file} is not valid JSON, so Wit won't edit it.`);
  mkdirSync(dir, { recursive: true });
  for (const name of ["route-prompt.py", "rules.json"]) copyFileSync(join(shipped(), name), join(dir, name));
  let backup                = null;
  if (after !== before) {
    if (before != null) {
      mkdirSync(join(witHome(), "backups"), { recursive: true });
      backup = join(witHome(), "backups", `settings-router-${now}.json`);
      writeFileSync(backup, before);
    }
    mkdirSync(home, { recursive: true });
    writeFileSync(file, after);
  }
  writeFileSync(join(dir, "enabled"), "");
  return { enabled: true, settings: file, backup };
}

/** The text `wit router` prints: the switch, what it would have saved, what it really saved and how reroutes scored. */
export function routerSummary(r                                 )         {
  const usd = (n        ) => `$${n.toFixed(2)}`;
  const score = r.quality.avg == null ? "" : `, scoring ${r.quality.avg}/100`;
  return `Router ${r.enabled ? "on" : "off"}. ${r.prompts} prompts, ${usd(r.spend)} spent.\nWould have saved: ${usd(r.would.a.all)} router only, ${usd(r.would.b.all)} with the session on Sonnet (${usd(r.would.b.week)} in the last 7 days).\nReally saved: ${usd(r.real.saved)} across ${r.real.rerouted} reroutes${score}.`;
}
