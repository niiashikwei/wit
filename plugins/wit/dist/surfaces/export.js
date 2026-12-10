/**
 * `wit export` (SNAP-1..3): one offline HTML page, the dashboard with this project's answers
 * embedded, to keep or share. Your home folder is shown as `~`; prompt text is left out unless you
 * pass `--with-prompts`. The page needs no server: its views read the embedded answers.
 */
import { readFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { TOOLS } from "./api.js";

/** Tools answered for the snapshot: every read-only one the dashboard reads, with its defaults. */
export const SNAPSHOT_TOOLS = [
  "wit_definitions", "wit_inventory", "wit_overview", "wit_live", "wit_coverage", "wit_tokens", "wit_health", "wit_dora", "wit_tests", "wit_tasks",
  "wit_resources", "wit_quality", "wit_status", "wit_ci", "wit_improvements", "wit_prompts", "wit_model_fit", "wit_router", "wit_practices", "wit_actions",
  "wit_products", "wit_targets", "wit_budget", "wit_timeline", "wit_what_changed", "wit_discover", "wit_compare", "wit_bench",
];
/** wit_items answers one kind at a time. */
const ITEM_KINDS = ["hook", "rule", "skill", "agent", "tool"];
/** Keys whose values are prompt text. */
const PROMPT_KEYS = new Set(["prompt", "excerpt", "text", "before", "rewrite", "added"]);
export const HIDDEN = "(prompt hidden: export with --with-prompts to include it)";

/** Prompt text replaced, everywhere in an answer. */
export function withoutPrompts(v         )          {
  if (Array.isArray(v)) return v.map(withoutPrompts);
  if (v && typeof v === "object") return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, PROMPT_KEYS.has(k) && typeof x === "string" ? HIDDEN : withoutPrompts(x)]));
  return v;
}

/** The home folder shown as ~ in every string (also inside JSON-escaped text). */
export function tildeHome(json        , home = homedir())         {
  return json.split(home).join("~").split(JSON.stringify(home).slice(1, -1)).join("~");
}

/** Every snapshot answer, by tool (wit_items by `wit_items?kind=…`); a tool that fails keeps its error. */
export async function snapshot(ask                                                           , opts                            = {})                                   {
  const out                          = {};
  const one = async (key        , name        , input                         ) => {
    try {
      const a = await ask(name, input);
      out[key] = opts.withPrompts ? a : withoutPrompts(a);
    } catch (e) {
      out[key] = { error: (e         ).message };
    }
  };
  for (const name of SNAPSHOT_TOOLS.filter((n) => TOOLS.some((t) => t.name === n))) await one(name, name, {});
  for (const kind of ITEM_KINDS) await one(`wit_items?kind=${kind}`, "wit_items", { kind });
  return out;
}

/** The offline page: the dashboard with the answers embedded before its own script runs. */
export function exportPage(data                         , meta                                 , page = readFileSync(join(import.meta.dirname, "..", "..", "web", "dashboard.html"), "utf8"), home = homedir())         {
  const answers = { wit_projects: [{ root: meta.project, sessions: 0, lastAt: meta.at }], ...data };
  const json = tildeHome(JSON.stringify({ ...meta, answers }), home).replace(/</g, "\\u003c");
  const tag = `<script>window.WIT_SNAPSHOT = ${json};</script>`;
  return page.includes("</head>") ? page.replace("</head>", () => `${tag}\n</head>`) : `${tag}\n${page}`;
}
