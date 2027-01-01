/**
 * The model router's numbers. The router (router/route-prompt.py, opt-in) logs which model each
 * prompt was sent to; this turns that log and Wit's own per-prompt costs (tasks.ts) into: what each
 * past prompt would have cost had today's router handled it (router only, or with the session on
 * Sonnet), the record of real reroutes scored by what happened next, what the router is learning,
 * and what to do next ranked by value per minute. Pure functions; the files are read by
 * surfaces/router.ts. The free rules come from router/rules.json, shared with the live hook.
 */
import { count } from "../core/count.ts";
import { costAt, tierOf, type Tier } from "../core/pricing.ts";
import { letteredLines, promptWords, trimPrompt } from "../core/promptText.ts";
import { dayKey } from "./metrics.ts";
import type { Spend, Task } from "./tasks.ts";

const DAY = 86_400_000;
/** A delegated prompt still costs the main model about two turns: write the brief, read the result. */
export const OVERHEAD_TURNS = 2;
export const ROUTES = ["main", "haiku", "sonnet", "opus"] as const;
export type Route = (typeof ROUTES)[number];
const ROUTE_TIER: Record<Exclude<Route, "main">, Tier> = { haiku: 1, sonnet: 2, opus: 3 };
const TIER_ROUTE: Record<number, string> = { 1: "haiku", 2: "sonnet", 3: "opus", 4: "fable" };

// ---------------------------------------------------------------- the free rules

export interface Clause { all?: string[]; none?: string[]; rawAll?: string[]; minWords?: number; minLines?: number }
export interface Rule { id: string; route: Exclude<Route, "main">; why: string; clauses: Clause[] }
export interface Rules {
  escalation: string;
  routes: Record<string, string>;
  overrides: Record<string, [Route, string]>;
  template: string;
  followup: string;
  followupMaxWords: number;
  tinyMaxWords: number;
  rules: Rule[];
}

/** The overrides, app-message templates and short follow-ups: no classifier needed. Null when the prompt needs one. */
export function preRoute(prompt: string, r: Rules): { source: "override" | "template" | "followup"; route: Route } | null {
  const p = trimPrompt(prompt).toLowerCase();
  for (const [tag, [route]] of Object.entries(r.overrides)) if (p.startsWith(tag)) return { source: "override", route };
  if (new RegExp(r.template).test(p)) return { source: "template", route: "main" };
  const words = promptWords(p);
  if (words <= r.tinyMaxWords || (words <= r.followupMaxWords && new RegExp(r.followup).test(p))) return { source: "followup", route: "main" };
  return null;
}

const clauseHolds = (c: Clause, p: string, raw: string, words: number, lines: number) =>
  words >= (c.minWords ?? 0) &&
  lines >= (c.minLines ?? 0) &&
  (c.all ?? []).every((x) => new RegExp(x).test(p)) &&
  !(c.none ?? []).some((x) => new RegExp(x).test(p)) &&
  (c.rawAll ?? []).every((x) => new RegExp(x).test(raw));

/**
 * The regex rules: the first rule with a matching clause wins; "main" when none does. `lines` is the prompt's count
 * of lines with letters as it was typed, for a stored prompt, whose text is one line.
 */
export function ruleRoute(prompt: string, r: Rules, lines = letteredLines(prompt)): { route: Route; why: string; rule: string } {
  const p = trimPrompt(prompt).toLowerCase();
  const words = promptWords(p);
  const hit = r.rules.find((rule) => rule.clauses.some((c) => clauseHolds(c, p, prompt, words, lines)));
  return hit ? { route: hit.route, why: hit.why, rule: hit.id } : { route: "main", why: "", rule: "8" };
}

export interface Replay { source: "override" | "template" | "followup" | "rules"; route: Route; why: string }
/** Where today's router would send a prompt without Haiku: the free layer, then the regex rules. */
export function replay(prompt: string, r: Rules, lines?: number): Replay {
  const early = preRoute(prompt, r);
  if (early) return { ...early, why: "" };
  const { route, why } = ruleRoute(prompt, r, lines);
  return { source: "rules", route, why };
}

// ---------------------------------------------------------------- the decision log

export interface Decision {
  at: number;
  source: string;
  route: string;
  prompt: string;
  confidence?: number;
  reason?: string;
  ms?: number;
  error?: string;
}

/** The router's log (one JSON object per line); lines that aren't a decision are skipped. */
export function parseDecisions(text: string): Decision[] {
  const out: Decision[] = [];
  for (const line of text.split("\n")) {
    try {
      const d = JSON.parse(line);
      const at = new Date(d.ts).getTime();
      if (Number.isFinite(at) && typeof d.source === "string") out.push({ ...d, at, prompt: String(d.prompt ?? "") });
    } catch {
      continue;
    }
  }
  return out;
}

const norm = (s: string) => s.replace(/\s+/g, " ").trim().slice(0, 40).toLowerCase();

/**
 * The decision the hook logged for a prompt: same opening words, within three minutes, closest first.
 * A failed classification (route "-") decided nothing: the hook logs the fallback's decision beside
 * it in the same second, and that one is the decision (ROUTE-11).
 */
export function matchDecision(t: Pick<Task, "at" | "prompt">, byPrompt: Map<string, Decision[]>): Decision | null {
  const near = (byPrompt.get(norm(t.prompt)) ?? []).filter((d) => d.route !== "-" && Math.abs(d.at - t.at) <= 180_000);
  near.sort((a, b) => Math.floor(Math.abs(a.at - t.at) / 2000) - Math.floor(Math.abs(b.at - t.at) / 2000) || Number(a.source !== "same-model") - Number(b.source !== "same-model"));
  return near[0] ?? null;
}

// ---------------------------------------------------------------- pricing a prompt on another route

export type Scenario = "a" | "b";
const scale = (s: Spend, f: number) => ({ tokensIn: s.tokensIn * f, tokensOut: s.tokensOut * f, tokensCached: s.tokensCached * f, tokensWrite: s.tokensWrite * f, tokensWrite1h: s.tokensWrite1h * f });

/**
 * What a prompt would have cost on a route. "a": the session stays on its model. "b": the session
 * is on Sonnet instead of anything stronger. A delegated prompt keeps its first OVERHEAD_TURNS main
 * turns on the main model and prices the rest of the main thread at the target model; agents that
 * really ran are kept as they were. A prompt with no priced main model keeps its real cost.
 */
export function costOnRoute(t: Task, route: Route, scenario: Scenario): number {
  const m = t.main;
  const mt = tierOf(m.model);
  if (!mt) return t.cost;
  const agents = Math.max(0, t.cost - m.cost);
  const base: Tier = scenario === "b" && mt > 2 ? 2 : mt;
  const mainCost = (s: Spend) => (base === mt ? s.cost : costAt(s, base, m.model));
  if (route === "main") return agents + mainCost(m);
  const turns = Math.max(1, t.toolCalls + 1);
  const keep = Math.min(turns, OVERHEAD_TURNS) / turns;
  return agents + costAt(scale(m, keep), base, m.model) + costAt(scale(m, 1 - keep), ROUTE_TIER[route], m.model);
}

/** What routing really saved on a prompt: its agents priced on the main model, less what it cost. */
export function realSaving(t: Task): number {
  const mt = tierOf(t.main.model);
  if (!mt) return 0;
  const onMain = t.subagents.reduce((s, a) => s + costAt(a, mt, t.main.model), 0);
  return t.main.cost + onMain - t.cost;
}

// ---------------------------------------------------------------- scoring a reroute

export interface Reviewed {
  at: number;
  session: string;
  text: string;
  routedTo: string;
  wouldHave: string;
  source: string;
  effect: "cheaper" | "pricier" | "same model";
  followed: boolean;
  score: number;
  grade: "good" | "mixed" | "poor";
  notes: string[];
  saved: number;
  actual: number;
  confidence: number | null;
  reason: string | null;
  template: boolean;
}

/** How well a reroute worked, from what happened after it: 100 is clearly right, with a reason for each deduction. */
export function review(t: Task, d: Decision, next: Task | undefined, r: Rules): Reviewed {
  const target = d.route;
  const targetTier = ROUTE_TIER[target as Exclude<Route, "main">] ?? 3;
  const mt = tierOf(t.main.model) ?? 3;
  const template = new RegExp(r.template).test(t.prompt.trim().toLowerCase());
  const subTiers = t.subagents.map((a) => tierOf(a.model) ?? 0);
  const effect = targetTier < mt ? "cheaper" : targetTier > mt ? "pricier" : "same model";
  const followed = subTiers.includes(targetTier) || (effect === "same model" && subTiers.length > 0);
  const notes: string[] = [];
  let score = 100;
  if (!followed) ((score -= 40), notes.push(`hint ignored: no ${target} subagent ran`));
  const higher = [...new Set(subTiers.filter((x) => x > targetTier).map((x) => TIER_ROUTE[x]))];
  if (targetTier < mt && higher.length) ((score -= 30), notes.push(`escalated to ${higher.join("/")}`));
  if (t.corrected) ((score -= 30), notes.push("you corrected it next"));
  else if (next && next.at - t.at <= 15 * 60_000 && next.prompt.trim().startsWith("!")) ((score -= 20), notes.push("you overrode the next prompt"));
  if (target === "opus" && t.tokensOut < 2500 && !template) ((score -= 20), notes.push("small task sent to Opus (likely over-routed)"));
  if (target === "opus" && template) ((score -= 30), notes.push("system/app message sent to Opus"));
  const saved = realSaving(t);
  if (saved > 0) notes.push(`saved $${saved.toFixed(3)}`);
  score = Math.max(0, score);
  return {
    at: t.at, session: t.session, text: t.prompt, routedTo: target, wouldHave: TIER_ROUTE[mt]!, source: d.source, effect, followed, score,
    grade: score >= 80 ? "good" : score >= 50 ? "mixed" : "poor", notes, saved, actual: t.cost, confidence: d.confidence ?? null, reason: d.reason ?? null, template,
  };
}

// ---------------------------------------------------------------- learning

export interface Tuning { min_conf: number; examples: { prompt: string; route: string; why: string }[] }
export const DEFAULT_TUNING: Tuning = { min_conf: 0.7, examples: [] };

/**
 * What the router learns from outcomes: your `!overrides` and poorly scored reroutes become labelled
 * examples (the latest 20 go to Haiku as precedents), and the confidence threshold moves 0.05 when
 * at least 10 Haiku downward reroutes show a failure rate above 15% (tighten) or, with 20, below 5% (relax).
 */
export function learn(old: Tuning, decisions: Decision[], record: Reviewed[]): { tuning: Tuning; notes: string[] } {
  const examples = new Map(old.examples.map((e) => [e.prompt, e]));
  let fromOverrides = 0;
  for (const d of decisions) {
    const text = d.prompt.replace(/^!\w+\s*/, "").trim();
    if (d.source === "override" && text.split(/\s+/).length >= 3 && !examples.has(text)) (examples.set(text, { prompt: text, route: d.route, why: "your override" }), fromOverrides++);
  }
  let fromReviews = 0;
  for (const x of record) {
    if (x.grade !== "poor" || x.template) continue;
    const fix = x.notes.some((n) => /escalated|corrected/.test(n)) ? (x.routedTo === "haiku" ? "sonnet" : "opus") : x.notes.some((n) => /over-routed/.test(n)) ? "main" : null;
    const p = x.text.slice(0, 140);
    if (fix && !examples.has(p)) (examples.set(p, { prompt: p, route: fix, why: x.notes.join("; ").slice(0, 80) }), fromReviews++);
  }
  const notes: string[] = [];
  const kept = [...examples.values()].slice(-20);
  if (fromOverrides + fromReviews) notes.push(`Learned ${count(fromOverrides + fromReviews, "labelled example")} (${fromOverrides} from your overrides, ${fromReviews} from poorly scored reroutes); Haiku now sees the latest ${kept.length} as precedents.`);
  const down = record.filter((x) => x.source === "llm" && x.effect === "cheaper");
  let conf = old.min_conf;
  if (down.length >= 10) {
    const fail = down.filter((x) => x.grade === "poor").length / down.length;
    const next = fail > 0.15 ? Math.min(0.9, conf + 0.05) : fail < 0.05 && down.length >= 20 ? Math.max(0.6, conf - 0.05) : conf;
    if (next !== conf) (notes.push(`Confidence threshold ${conf.toFixed(2)} → ${next.toFixed(2)} (${Math.round(fail * 100)}% of ${down.length} downward reroutes scored poor).`), (conf = next));
  }
  return { tuning: { min_conf: Math.round(conf * 100) / 100, examples: kept }, notes };
}

// ---------------------------------------------------------------- the report

export interface Row {
  at: number;
  session: string;
  text: string;
  model: string | null;
  actual: number;
  route: Route;
  source: string;
  why: string;
  estA: number;
  estB: number;
  routed: string | null;
}
export interface Lever { title: string; why: string; value: number | null; minutes: number; unit: string; roi: number }
export interface Doing { title: string; why: string; status: "active" | "waiting for data"; score: number }

export interface RouterInput {
  tasks: Task[];
  decisions: Decision[];
  rules: Rules;
  tuning: Tuning;
  enabled: boolean;
  now: number;
  /** Each task's prompt as it is stored, whole, and its count of lines as typed, by task id: what the rules replay (a task holds only an excerpt). */
  asked?: Map<string, Asked>;
}
export interface Asked { text: string; lines: number | null }

const sum = (xs: number[]) => xs.reduce((a, b) => a + b, 0);
const median = (xs: number[]) => [...xs].sort((a, b) => a - b)[Math.floor(xs.length / 2)]!;
const ROW_CAP = 1000;
const RECORD_CAP = 200;

/** Everything the dashboard's Router section shows. */
export function routerReport(x: RouterInput) {
  const tasks = [...x.tasks].sort((a, b) => a.at - b.at);
  const byPrompt = new Map<string, Decision[]>();
  for (const d of x.decisions) byPrompt.set(norm(d.prompt), [...(byPrompt.get(norm(d.prompt)) ?? []), d]);
  const week = x.now - 7 * DAY;
  const lastInSession = new Map<string, Task>();
  const nextOf = new Map<Task, Task>();
  for (const t of [...tasks].reverse()) {
    const n = lastInSession.get(t.session);
    if (n) nextOf.set(t, n);
    lastInSession.set(t.session, t);
  }
  const rows: (Row & { saveA: number; saveB: number })[] = [];
  const record: Reviewed[] = [];
  const mix: Record<Route, number> = { main: 0, haiku: 0, sonnet: 0, opus: 0 };
  const days = new Map<string, { day: string; spend: number; a: number; b: number }>();
  let realSaved = 0;
  let withoutLines = 0;
  for (const t of tasks) {
    const asked = x.asked?.get(t.id) ?? { text: t.prompt, lines: null };
    if (asked.lines === null) withoutLines++;
    const rp = replay(asked.text, x.rules, asked.lines ?? undefined);
    const estA = costOnRoute(t, rp.route, "a");
    const estB = costOnRoute(t, rp.route, "b");
    const d = matchDecision(t, byPrompt);
    const routed = d ? d.route : null;
    mix[rp.route]++;
    rows.push({ at: t.at, session: t.session, text: t.prompt, model: t.main.model, actual: t.cost, route: rp.route, source: rp.source, why: rp.why, estA, estB, routed, saveA: t.cost - estA, saveB: t.cost - estB });
    const day = days.get(dayKey(t.at)) ?? { day: dayKey(t.at), spend: 0, a: 0, b: 0 };
    days.set(day.day, { day: day.day, spend: day.spend + t.cost, a: day.a + t.cost - estA, b: day.b + t.cost - estB });
    if (d && routed && routed !== "main") {
      const r = review(t, d, nextOf.get(t), x.rules);
      record.push(r);
      realSaved += r.saved;
    }
  }
  const recent = rows.filter((r) => r.at >= week);
  const wouldWeek = { a: sum(recent.map((r) => r.saveA)), b: sum(recent.map((r) => r.saveB)) };
  const decided = x.decisions.filter((d) => d.at >= week - 7 * DAY);
  const classifierDown = decided.filter((d) => d.source === "llm-fail").length;
  const classifierUp = decided.filter((d) => d.source === "llm").length;
  const ms = decided.filter((d) => d.source === "llm" && d.ms).map((d) => d.ms!);
  const recentRecord = record.filter((r) => r.at >= week);
  const ignored = recentRecord.filter((r) => !r.followed);
  const strongSpend = sum(recent.filter((r) => (tierOf(r.model) ?? 0) > 2).map((r) => r.actual));
  const { tuning, notes } = learn(x.tuning, x.decisions, record);
  const you: Omit<Lever, "roi">[] = [];
  const share = strongSpend / Math.max(1e-9, sum(recent.map((r) => r.actual)));
  if (share > 0.3) you.push({ title: "Run your sessions on Sonnet", why: `${Math.round(share * 100)}% of last week's spend ran on Opus or stronger as the main model. The router still sends hard prompts to Opus.`, value: 0.8 * Math.max(0, wouldWeek.b - wouldWeek.a), minutes: 1, unit: "$/wk" });
  if (classifierDown && !classifierUp) you.push({ title: "Log the Claude CLI back in (run `claude`, then /login)", why: `Haiku could not classify ${count(classifierDown, "recent prompt")}, so the regex rules decided.`, value: null, minutes: 2, unit: "unblocks Haiku routing" });
  if (ignored.length) you.push({ title: "Decide whether routing hints should be enforced", why: `${ignored.length} of ${recentRecord.length} reroutes this week were ignored by the main model. A hint costs tokens but saves nothing if it is not followed.`, value: null, minutes: 10, unit: "accuracy" });
  if (ms.length && median(ms) > 2500) you.push({ title: "Set ANTHROPIC_API_KEY so the classifier calls the API directly", why: `Haiku routing adds a median ${(median(ms) / 1000).toFixed(1)}s to each prompt through the CLI.`, value: null, minutes: 5, unit: "latency" });
  you.push({ title: "Correct bad routes with !opus / !sonnet / !haiku / !main", why: `Each override becomes a labelled example fed back to Haiku. ${tuning.examples.length} learned so far.`, value: null, minutes: 0.2, unit: "accuracy, ongoing" });
  const score = (l: Omit<Lever, "roi">) => (l.value ?? (l.unit === "unblocks Haiku routing" ? 9 : l.unit === "accuracy" ? 4 : l.unit === "latency" ? 3 : 2.5)) / Math.max(l.minutes, 1);
  const levers: Lever[] = you.map((l) => ({ ...l, roi: score(l) })).sort((a, b) => b.roi - a.roi);
  const downward = record.filter((r) => r.source === "llm" && r.effect === "cheaper").length;
  const doing: Doing[] = [
    { title: "Keeps system and app messages on the main model", why: `${x.decisions.filter((d) => d.source === "template").length} kept on the main model so far, with no Haiku call.`, status: "active", score: 80 },
    { title: "Learns from your overrides and from poorly scored reroutes", why: `${count(tuning.examples.length, "labelled example")} fed to Haiku as precedents.`, status: tuning.examples.length ? "active" : "waiting for data", score: 60 },
    { title: "Tunes its confidence threshold", why: `Currently ${tuning.min_conf.toFixed(2)}; moves ±0.05 once 10 or more Haiku downward reroutes show their failure rate.`, status: downward >= 10 ? "active" : "waiting for data", score: 40 },
    { title: "Falls back to regex rules when Haiku is unavailable", why: `${count(x.decisions.filter((d) => d.source === "llm-fail").length, "fallback")} so far.`, status: "active", score: 20 },
  ].sort((a, b) => b.score - a.score) as Doing[];
  const good = record.filter((r) => r.grade === "good").length;
  const poor = record.filter((r) => r.grade === "poor").length;
  return {
    enabled: x.enabled,
    since: tasks[0]?.at ?? null,
    prompts: tasks.length,
    /** Prompts stored before 2.16.1, replayed from their one-line text for want of a line count (ROUTE-4). */
    withoutLines,
    spend: sum(tasks.map((t) => t.cost)),
    would: { a: { all: sum(rows.map((r) => r.saveA)), week: wouldWeek.a }, b: { all: sum(rows.map((r) => r.saveB)), week: wouldWeek.b } },
    mix,
    days: [...days.values()].sort((a, b) => a.day.localeCompare(b.day)),
    real: { saved: realSaved, rerouted: record.length },
    quality: { n: record.length, avg: record.length ? Math.round(sum(record.map((r) => r.score)) / record.length) : null, good, mixed: record.length - good - poor, poor, followed: record.filter((r) => r.followed).length },
    record: record.sort((a, b) => b.at - a.at).slice(0, RECORD_CAP),
    rows: rows.sort((a, b) => b.saveB - a.saveB || b.at - a.at).slice(0, ROW_CAP),
    levers,
    doing,
    tuning: { ...tuning, notes },
    sources: Object.fromEntries([...new Set(x.decisions.map((d) => d.source))].map((s) => [s, x.decisions.filter((d) => d.source === s).length])),
  };
}
