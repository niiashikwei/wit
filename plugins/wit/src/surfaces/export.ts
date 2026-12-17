/**
 * `wit export` (SNAP-1..4): one offline HTML page, the dashboard with this project's answers
 * embedded (for 7, 30 and 90 days, with bench rounds and Compare for the top products and tools), to keep or share. Your home folder is shown as `~`; prompt text is left out unless you
 * pass `--with-prompts`. The page needs no server: its views read the embedded answers.
 */
import { readFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { TOOLS } from "./api.ts";

/** Tools answered for the snapshot: every read-only one the dashboard reads, with its defaults. */
export const SNAPSHOT_TOOLS = [
  "wit_definitions", "wit_inventory", "wit_overview", "wit_live", "wit_coverage", "wit_tokens", "wit_health", "wit_dora", "wit_tests", "wit_tasks",
  "wit_resources", "wit_quality", "wit_status", "wit_ci", "wit_improvements", "wit_prompts", "wit_model_fit", "wit_router", "wit_practices", "wit_actions",
  "wit_products", "wit_targets", "wit_budget", "wit_timeline", "wit_what_changed", "wit_discover", "wit_compare", "wit_bench",
  "wit_overhead", "wit_codebase",
];
/** Tools whose answers follow the range: kept for 7, 30 and 90 days (SNAP-4). */
export const RANGED_TOOLS = ["wit_overview", "wit_tokens", "wit_tasks", "wit_prompts", "wit_discover", "wit_products", "wit_budget", "wit_compare"];
const SNAP_RANGES: [string, number][] = [["7d", 7], ["30d", 30], ["90d", 90]];
const DAYS_RANGE: Record<number, string> = { 7: "7d", 30: "30d", 90: "90d" };
/** How many of Compare's tools, by evidence, a snapshot compares with and without. */
const TOP_TOOLS = 3;

/**
 * The key an answer is kept under, the same as the page's own (web/src/lens.js): the tool, then
 * Compare's question, then the range unless it is the default 7 days. One without a range has one.
 */
export function snapshotKey(tool: string, input: Record<string, unknown>): string {
  if (tool === "wit_items") return `wit_items?kind=${input.kind ?? "hook"}`;
  if (!RANGED_TOOLS.includes(tool)) return tool;
  const q = tool !== "wit_compare" ? "" : input.at ? `?at=${input.at}` : input.mode === "tool" || input.tool ? `?tool=${input.tool ?? ""}` : input.a || input.b ? `?a=${input.a ?? ""}&b=${input.b ?? ""}` : "";
  const range = (input.range as string | undefined) ?? (input.days === undefined ? "7d" : (DAYS_RANGE[Number(input.days)] ?? `${input.days}d`));
  return `${tool}${q}${range === "7d" ? "" : `@${range}`}`;
}

/** wit_items answers one kind at a time. */
const ITEM_KINDS = ["hook", "rule", "skill", "agent", "tool"];
/** Keys whose values are prompt text. */
const PROMPT_KEYS = new Set(["prompt", "excerpt", "text", "before", "rewrite", "added"]);
export const HIDDEN = "(prompt hidden: export with --with-prompts to include it)";

/** Prompt text replaced, everywhere in an answer. */
export function withoutPrompts(v: unknown): unknown {
  if (Array.isArray(v)) return v.map(withoutPrompts);
  if (v && typeof v === "object") return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, PROMPT_KEYS.has(k) && typeof x === "string" ? HIDDEN : withoutPrompts(x)]));
  return v;
}

/** The home folder shown as ~ in every string (also inside JSON-escaped text). */
export function tildeHome(json: string, home = homedir()): string {
  return json.split(home).join("~").split(JSON.stringify(home).slice(1, -1)).join("~");
}

/** Every snapshot answer, by tool (wit_items by `wit_items?kind=…`); a tool that fails keeps its error. */
export async function snapshot(ask: (name: string, input: Record<string, unknown>) => unknown, opts: { withPrompts?: boolean } = {}): Promise<Record<string, unknown>> {
  const out: Record<string, unknown> = {};
  const one = async (key: string, name: string, input: Record<string, unknown>) => {
    try {
      const a = await ask(name, input);
      out[key] = opts.withPrompts ? a : withoutPrompts(a);
    } catch (e) {
      out[key] = { error: (e as Error).message };
    }
  };
  const ask1 = (name: string, input: Record<string, unknown>) => one(snapshotKey(name, input), name, input);
  for (const name of SNAPSHOT_TOOLS.filter((n) => TOOLS.some((t) => t.name === n))) await ask1(name, RANGED_TOOLS.includes(name) ? { range: "7d", days: 7 } : {});
  for (const kind of ITEM_KINDS) await ask1("wit_items", { kind });
  // The same answers over 30 and 90 days, and Compare's tool mode with its top tools for each range (SNAP-4).
  for (const [range, days] of SNAP_RANGES) {
    if (range !== "7d") for (const name of RANGED_TOOLS) await ask1(name, { range, days });
    await ask1("wit_compare", { days, mode: "tool" });
    const tools = (out[snapshotKey("wit_compare", { days, mode: "tool" })] as { tools?: { id: string }[] }).tools ?? [];
    for (const t of tools.slice(0, TOP_TOOLS)) await ask1("wit_compare", { days, mode: "tool", tool: t.id });
  }
  return out;
}

/** The offline page: the dashboard with the answers embedded before its own script runs. */
export function exportPage(data: Record<string, unknown>, meta: { project: string; at: number }, page = readFileSync(join(import.meta.dirname, "..", "..", "web", "dashboard.html"), "utf8"), home = homedir()): string {
  const answers = { wit_projects: [{ root: meta.project, sessions: 0, lastAt: meta.at }], ...data };
  const json = tildeHome(JSON.stringify({ ...meta, answers }), home).replace(/</g, "\\u003c");
  const tag = `<script>window.WIT_SNAPSHOT = ${json};</script>`;
  return page.includes("</head>") ? page.replace("</head>", () => `${tag}\n</head>`) : `${tag}\n${page}`;
}
