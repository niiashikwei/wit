/**
 * The vendor-neutral questions (UI-16): products, compare, targets, Wit's own budget and the
 * project switcher's choices, read-only over the API and MCP; their changes (writing the targets
 * file, setting the budget, the folder dialog) only as the page's same-origin POST or the CLI.
 * Discover, Scan, trials and benchmarks join them from discover.ts.
 */
import { budgetStatus, overhead, PERIODS, readBudget, readSpend, selfCost, setBudget, WINDOWS } from "../core/budget.ts";
import { mostUsedModel, witReads } from "../analyze/witReads.ts";
import { initTargets } from "../core/targets.ts";
import { detectProducts } from "../collect/inventory.ts";
import { PRODUCT_LABEL, type Family } from "../collect/products/port.ts";
import { pastedPath, pickFolder, projectChoices } from "../collect/workspace.ts";
import { byProduct, mostUsed } from "../analyze/products.ts";
import { whatChanged } from "../analyze/timeline.ts";
import { targetsReport } from "../analyze/targets.ts";
import { comparableTools, comparePeriods, compareProducts, compareTool } from "../improve/compare.ts";
import { productInput, type Project, type Tool } from "./project.ts";

const DAY = 86_400_000;
const project = { type: "string", description: "The project's folder; default the one Wit was started in." };
const days = { type: "number", description: "The range: the last N days (1–365); default 30." };
export const daysOf = (input: Record<string, unknown>) => Math.min(365, Math.max(1, Math.round(Number(input.days)) || 30));
const label = (f: string) => PRODUCT_LABEL[f as Family] ?? f;

/** A moment from a date (2026-11-20) or epoch milliseconds; an error naming the form when neither. */
export function atOf(v: unknown): number {
  const s = String(v ?? "");
  const at = /^\d+$/.test(s) ? Number(s) : Date.parse(s);
  if (!s || Number.isNaN(at)) throw new Error("at is a date, such as 2026-11-20, or epoch milliseconds.");
  return at;
}

/** A tool to compare with and without: a skill, an agent or an MCP server (skill:x, agent:x, mcp:x). */
export const toolInput = (v: unknown): string | null => (typeof v === "string" && /^(skill|agent|mcp):[\w.:@/-]{1,100}$/.test(v) ? v : null);

/** Compare two products over the range, sessions with a tool and without, or before and after a moment (a change, a trial). */
export function compareView(p: Project, input: Record<string, unknown>, now: number) {
  const from = now - daysOf(input) * DAY;
  if (input.mode === "tool" || input.tool !== undefined) {
    const tools = comparableTools(p.db, from, now);
    const tool = toolInput(input.tool) ?? tools[0]?.id;
    if (!tool) return { mode: "tool", verdict: "early", note: "Comparing with and without a tool needs a skill, agent or MCP server used in some sessions in the range but not all.", tools };
    return { mode: "tool", tools, ...compareTool(p.db, tool, from, now, tools.find((t) => t.id === tool)?.label ?? tool.replace(/^\w+:/, "")) };
  }
  if (input.at !== undefined && input.at !== "") {
    // The same span on each side of the moment.
    const at = atOf(input.at);
    return { mode: "periods", ...comparePeriods(p.db, at, at - (now - at), now, { product: productInput(input.product) }) };
  }
  const active = byProduct(p.db, from, now);
  const a = productInput(input.a) ?? active[0]?.family;
  const b = productInput(input.b) ?? active.find((x) => x.family !== a)?.family;
  if (!a || !b) return { mode: "products", verdict: "early", note: "Comparing products needs sessions in two of them in the range.", products: active.map((x) => x.family) };
  return { mode: "products", ...compareProducts(p.db, a, b, from, now, { a: label(a), b: label(b) }) };
}

export const MORE_TOOLS: Tool[] = [
  {
    name: "wit_products",
    description: "Each AI coding product used or set up in this project (Claude Code, Codex, Gemini CLI, Aider, Copilot, Cursor…): sessions, prompts, replies, tokens and honest cost (≈ when approximate, unpriced tokens apart, never $0) over the range, and where each is set up; plus one ranking of everything used across products (built-in tools, MCP servers, skills, agents, hooks) by uses.",
    inputSchema: { type: "object", properties: { days, project } },
    metrics: { "products": "products.used", "products[].cost": "products.cost", "ranking[].uses": "products.uses" },
    run: (p, input, now) => ({ days: daysOf(input), products: byProduct(p.db, now - daysOf(input) * DAY, now), found: detectProducts(p.root), ranking: mostUsed(p.db, now - daysOf(input) * DAY, now) }),
  },
  {
    name: "wit_what_changed",
    description: "What changed in the toolset, and when, newest first: hooks, skills, agents, MCP servers and AI products added, updated or removed, each one's first use, the tuner's changes and the practices switched on (at most 200 events; days narrows it to the last N days).",
    inputSchema: { type: "object", properties: { days: { type: "number", description: "Only the last N days (1–365); default everything." }, project } },
    run: (p, input, now) => {
      const from = input.days === undefined ? 0 : now - daysOf(input) * DAY;
      const events = whatChanged(p.db).filter((e) => e.at >= from);
      return { events: events.slice(0, 200), total: events.length };
    },
  },
  {
    name: "wit_compare",
    description: "Compares two AI products' sessions and commits (a, b; default the two busiest), sessions with a tool against sessions without it (tool: skill:x, agent:x or mcp:server; default the one with most evidence), or the sessions and commits before and after a moment (at: a date), metric by metric (cost and tokens per prompt, cache use and tool errors per call, and per commit code files, tests and reverts; never per session) with a 90% interval, a verdict (Helping, No difference, Hurting, Too early) and the confounders that may explain it.",
    inputSchema: { type: "object", properties: { a: { type: "string" }, b: { type: "string" }, tool: { type: "string", description: "With and without this tool: skill:x, agent:x or mcp:server." }, mode: { type: "string", enum: ["products", "tool", "at"] }, at: { type: "string", description: "Before/after this date or epoch ms." }, product: { type: "string", description: "With at: only this product's sessions." }, days, project } },
    metrics: { "metrics[id=costPerPrompt].delta": "compare.costPerPrompt", "metrics[id=tokensPerPrompt].delta": "compare.tokensPerPrompt", "metrics[id=cacheHit].delta": "compare.cacheHit", "metrics[id=toolErrors].delta": "compare.toolErrors" },
    run: compareView,
  },
  {
    name: "wit_targets",
    description: "Your targets (from .claude/wit/goals.yml, else the defaults): each with its value over the range, the window before, how much is reached and whether it is met, close, missed or not measured, plus how many are met.",
    inputSchema: { type: "object", properties: { days, project } },
    metrics: { "met": "targets.met", "score": "targets.score" },
    run: (p, input, now) => targetsReport(p.db, p.root, now, daysOf(input)),
  },
  {
    name: "wit_targets_init",
    write: true,
    mcp: false,
    description: "Writes the default targets file (.claude/wit/goals.yml) into the project, only when there is none.",
    inputSchema: { type: "object", properties: { project } },
    run: (p) => initTargets(p.root),
  },
  {
    name: "wit_budget",
    description: "What Wit itself has spent (the Coach's judge, the SOLID judge, benchmark runs, Scan's requests) over the range, by part, and your budget for it when one is set: spent, left, share used, a warning from 80% and over (which blocks benchmark runs).",
    inputSchema: { type: "object", properties: { days, project } },
    metrics: { "budget.share": "budget.share" },
    run: (p, input, now) => ({ budget: budgetStatus(now), set: readBudget(), periods: Object.keys(PERIODS), days: daysOf(input), ...selfCost(now - daysOf(input) * DAY, now, readSpend(), witReads(p.db, now - daysOf(input) * DAY, now)) }),
  },
  {
    name: "wit_overhead",
    description: "Wit's own tokens over the rolling last hour, day and 30 days: the context its hooks added to your sessions, its tool results read in this project's sessions, and what its judges, benchmark runs and scans spent, by part, with dollars (unpriced apart, never $0; the hook-injected context priced as an estimate at the input price of the model used most in the last 30 days, named in injectPrice), whether any figure is an estimate (≈: about 4 characters a token) and when it was computed (now).",
    inputSchema: { type: "object", properties: { project } },
    metrics: { "hour.tokens": "budget.witTokens", "day.tokens": "budget.witTokens", "month.tokens": "budget.witTokens", "usd": "budget.spent", "parts[].tokens": "budget.injected" },
    run: (p, _input, now) => overhead(now, readSpend(), witReads(p.db, now - WINDOWS.month, now), mostUsedModel(p.db, now - WINDOWS.month, now)),
  },
  {
    name: "wit_budget_set",
    write: true,
    mcp: false,
    description: "Sets Wit's own budget (amount in dollars, period day, week, month or year), or clears it with amount 0.",
    inputSchema: { type: "object", properties: { amount: { type: "number" }, period: { type: "string", enum: Object.keys(PERIODS) }, project }, required: ["amount"] },
    run: (_p, input) => ({ budget: Number(input.amount) === 0 ? setBudget(null) : setBudget({ amount: input.amount, period: input.period }) }),
  },
  {
    name: "wit_project_choices",
    description: "Where the project switcher can go: this project, its sibling git repositories and the projects used most recently (home shown as ~). With path, checks a pasted path is a folder.",
    inputSchema: { type: "object", properties: { path: { type: "string" }, project } },
    run: (p, input) => ({ ...projectChoices(p.root), ...(typeof input.path === "string" ? { pasted: pastedPath(input.path) } : {}) }),
  },
  {
    name: "wit_pick_folder",
    write: true,
    mcp: false,
    description: "Opens this machine's folder dialog to choose a project; the folder chosen, or null when cancelled.",
    inputSchema: { type: "object", properties: { project } },
    run: (p) => pickFolder(p.root),
  },
];
