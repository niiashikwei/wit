/**
 * What a file written for others never carries (SNAP-3, PRIV-4): prompt text, hidden unless asked for,
 * and the home folder, shown as ~. Shared by the HTML snapshot and History's Markdown.
 */
import { homedir } from "node:os";

/** Keys whose values are prompt text. */
const PROMPT_KEYS = new Set(["prompt", "excerpt", "text", "before", "rewrite", "added"]);
export const HIDDEN = "(prompt hidden: export with --with-prompts to include it)";

/** Prompt text replaced, everywhere in an answer: a string under a prompt key, or each string of a list under one. */
export function withoutPrompts(v: unknown): unknown {
  if (Array.isArray(v)) return v.map(withoutPrompts);
  if (v && typeof v === "object") return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, PROMPT_KEYS.has(k) ? hidden(x) : withoutPrompts(x)]));
  return v;
}
const hidden = (x: unknown): unknown => (typeof x === "string" ? HIDDEN : Array.isArray(x) ? x.map(hidden) : withoutPrompts(x));

/** The home folder shown as ~ in every string (also inside JSON-escaped text). */
export function tildeHome(json: string, home = homedir()): string {
  return json.split(home).join("~").split(JSON.stringify(home).slice(1, -1)).join("~");
}
