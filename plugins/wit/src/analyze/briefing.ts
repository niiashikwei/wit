/**
 * The briefing (OVER-1): one ranking of what matters most right now and what it's worth, worked out
 * from the other tools' answers alone. Pure: `briefingOf(sources, rates, now)` reads nothing, and
 * every design renders its answer as is.
 *
 * - Tier 1, critical, by five rules in order: a session waiting on you; failing on main (CI per
 *   workflow, else local tests at a commit on main); a guardrail broken at HEAD; a missed target from
 *   a goals file you wrote; a bad health stage that no item already listed explains. A critical item
 *   carries an impact line instead of a value and is never summed.
 * - Tier 2 by expected dollars a month: each source in its own fixed window (Improvements' rules 7
 *   days, actions 14, Discover 30), a range's midpoint × how sure, a grade as A 0.9 · B 0.7 · C 0.4 ·
 *   D 0.2, a missing confidence as 0.5. The unpriced come last, by band and then how sure, and are
 *   in no sum. Keep is apart: already earning, not a change.
 * - Switches exclude each other: each is priced on moving the busiest product's prompts (DISC-10), which
 *   can move only once. The one worth most is in the totals; each other keeps its rank and value and names it.
 * - One item, one row: an improvement Discover wraps as a removal is shown once, as the Drop; a model
 *   fit pattern is the row of the action that says it wraps it.
 * The constants are DEF-8's.
 */
import { EFFORTS, TRIAL_DAYS } from "../improve/discover/judge.ts";
import { RULE_NAMES } from "../improve/guardrails.ts";
import { RISK_LIMIT } from "./code/risk.ts";
import { redact } from "../collect/parse.ts";
import { count } from "../core/count.ts";

/** Weeks in a month, for a value a week or minutes a week (DEF-8). */
export const WEEKS_PER_MONTH = 4.33;
/** Your time when no rate is set, dollars an hour (DEF-8). */
export const DEFAULT_RATE_USD = 100;
/** How sure an evidence grade is (DEF-8). */
export const GRADE_CONFIDENCE = { A: 0.9, B: 0.7, C: 0.4, D: 0.2 } as const;
/** A missing confidence: "odds unknown, counted as 50%" (DEF-8). */
export const UNKNOWN_CONFIDENCE = 0.5;
/** Spend up this much on the 30 days before is a warning, and this much bad. */
export const COST_RISING = { warn: 0.1, bad: 0.5 } as const;
/** Items given in full; the rest are compact. */
export const TOP = 5;
/** The answer's cap, bytes of JSON. */
export const MAX_BYTES = 8192;
/** Every text field is cut at this many characters. */
export const TEXT_MAX = 200;
/** An ask's excerpt is at most this long. */
export const ASK_MAX = 160;
/** The undo an improvement's area takes. */
export const UNDO_BY_AREA: Record<string, string> = { flow: "revert the CI config", hook: "revert the hook", skill: "restore from git", mcp: "remove one MCP entry" };
/** The critical rules, in order. */
export const RULES = ["waiting", "ci-main", "guardrail", "target", "health"] as const;
const RULE_TEXT = ["a session waits on you", "failing on main", "a guardrail broken at HEAD", "a missed target from your goals file", "a bad health stage"];
/** Each rule's short label, as a subtitle counts its items, and its kind on a row. */
const RULE_LABEL = ["waiting", "failing on main", "guardrail broken at HEAD", "missed target", "bad stage"];
const RULE_KIND = ["Waiting on you", "Failing on main", "Guardrail", "Missed target", "Bad stage"];
/** Why an item with no dollar figure has none, when nothing more particular is known. */
export const NO_PRICE = "Not priced: no dollar estimate yet";
/** The plan's list of inputs, in order: ties among the unpriced go by it. */
/** The sources whose tier-2 items are changes (Improvements › Next). */
export const CHANGE_SOURCES: readonly Source[] = ["improvements", "actions", "discover"];
/** Every kind a change can be, in Next's order. */
export const CHANGE_KINDS = ["Fix", "Action", "Try", "Switch", "Drop"];
export const SOURCES = ["status", "health", "targets", "improvements", "actions", "discover", "guardrails", "tests", "dora", "ci", "trials", "cost", "code", "history"] as const;
/** The tabs, in the index's order. */
export const TABS = ["Overview", "Code", "Cost", "Practices", "Coach", "Improvements"] as const;
const DAY = 86_400_000;

export type Band = "good" | "warn" | "bad";
export type Source = (typeof SOURCES)[number];
type Tab = (typeof TABS)[number];
export type Page = { view: string; pic: string | null; metric: string | null; item: string | null };
export type Open = { tool: string; args: Record<string, unknown> };

/** The parts of each tool's answer the briefing reads; every source but the range is optional. */
export interface BriefingSources {
  /** The page's range: bands and critical rules follow it; dollars a month use each source's own window. */
  range: string;
  status?: { waiting: { session: string; title: string | null; kind: string; text: string | null; since: number }[] };
  health?: { stages: { key: string; label: string; status: string; metrics: { id: string; label: string; status: string; graded?: false }[] }[] };
  /** `from` is the goals file read, null for the defaults. */
  targets?: { from: string | null; targets: { id: string; label: string; status: string; metric: { id: string } | null; value: number | null; target: number; unit: string }[] };
  improvements?: { id: string; title: string; evidence: string; how: string; area: string; minutesPerWeek: number; effortHours: number; confidence?: number; link: { kind: string; name: string } | null }[];
  /** `wraps`: the model-fit pattern an action is built from, shown as the action's row. */
  actions?: { id: string; kind: string; what: string; why: string; impact: { unit: "usd" | "points"; low: number; high: number }; confidence: number; effortHours: number; do: string; status: string; wraps?: string }[];
  discover?: {
    recommendations: { id: string; kind: string; title: string; why: string; toolId: string | null; listing: { kind: string } | null; evidence: { grade: string }; switching: { effort: string; undo: string[] }; value: { monthly: number | null }; trial: number | null }[];
    trials: { id: number; name: string; startedAt: number; status: string }[];
  };
  /** The guardrails: testsNotWeakened over HEAD's diff (no sha of its own) and the reports' (the newest report's commit); `sha` is HEAD's. */
  guardrails?: { results: { rule: string; ok: boolean; detail: string; sha?: string | null }[]; sha?: string | null };
  /** Local test results at the newest commit on main they map to (sha null: not known to be on main). */
  tests?: { failed: number; sha: string | null };
  /** Each workflow's push runs on main: whether its newest finished run failed, from which commit, and what failed. */
  ciMain?: { workflow: string; failing: boolean; sha: string | null; since: number | null; jobs: string[]; stage: string | null; behind: number; tests: number | null }[];
  dora?: { failureRate: { rate: number | null; failed: number; band: string | null }; deploys: number };
  /** Priced spend over the last 30 days and the 30 before. */
  cost?: { usd: number | null; before: number | null };
  code?: { changeRisk?: { worst: { path: string; score: number }[] }; cycles: number; ruleBreaks: number };
  /** 2.13's History: its top finding. */
  history?: { file: string; title: string; band: Band };
  /** 2.16's `process.hookWait.byHook`: the wait each hook caused over 30 days, ms. */
  hookWait?: { byHook: Record<string, number> };
  /** 2.16's `deploy_commits`: deploys in the window, and how many of them changed each file. */
  deployCommits?: { deploys: number; byFile: Record<string, number> };
  /** 2.16's per-view `PICS`: a page's pic outside its view's list falls back to the view's first. */
  pics?: Record<string, string[]>;
}

export interface Rates {
  /** The machine's rate (rates.json). */
  developerHourUsd?: number | null;
  /** This project's own, which wins. */
  projectUsd?: number | null;
}

export interface BriefingItem {
  id: string;
  rank: number;
  tier: 1 | 2;
  rule: string;
  title: string;
  why: string;
  valueUsdMonth: { low: number; high: number } | null;
  confidence: number | null;
  /** Where the confidence came from: the item's own field, its evidence grade, or unknown (counted as 50%). */
  confidenceSource: "item" | "grade" | "unknown" | null;
  expectedUsdMonth: number | null;
  unpriced: boolean;
  band: Band | null;
  basis: string | null;
  rankWhy: string;
  impact: string | null;
  source: Source;
  evidence: { tab: Tab; page: Page };
  open: Open;
  page: Page;
  act: { by: "you" | "agent" | "dashboard"; how: string };
  effort: string | null;
  undo: string | null;
  /** The switch this one would be instead of (the same prompts can move only once), so it is in no total; else null. */
  alternativeTo: string | null;
  /** What the item is, in a word or two: Fix, Action, Try, Switch, Drop, a rule's kind, or the flag's. */
  kind: string;
  /** What a priced item's value is paid in: your time at the rate, or tokens. */
  paidIn: "time" | "tokens" | null;
  /** What a time saving assumes ("if you wait on each run"), else null. */
  assumes: string | null;
  /** Why an unpriced item has no dollar figure, else null. */
  noPriceWhy: string | null;
  /** A priced Fix's minutes a week (the rule's own figure), else null. */
  minutesPerWeek: number | null;
  /** Those minutes × how sure (unknown odds at 50%), whole minutes; null with no minutes. */
  expectedMinutesPerWeek: number | null;
  /** A change Improvements › Next lists: a tier-2 item from Improvements' rules, an action or Discover. */
  change: boolean;
}
export type CompactItem = Pick<BriefingItem, "id" | "rank" | "title" | "band" | "unpriced">;
/** `notRanked` is what a tab flags but can't rank, each with the page it is shown on (the web makes the link with toHash). */
export interface BriefingTab { tab: Tab; page: Page; band: Band | null; line: string; ids: string[]; notRanked: { text: string; page: Page }[] }
/** A stage that isn't good: where its numbers are shown, and the item that makes it so (its own, else one that explains it, with why). */
export interface BriefingStage { key: string; status: string; page: Page; item: string | null; why: string | null }
export interface Briefing<I = BriefingItem> {
  v: 1;
  range: string;
  rate: { usdPerHour: number; isDefault: boolean };
  /** How many items are shown in full, as cards. */
  top: number;
  /** The critical rules in order, each with its short label, its sentence, and what it says when it finds nothing. */
  rules: { id: string; label: string; text: string; clear: string }[];
  stages: BriefingStage[];
  /** The guardrails once, at the commit they were checked at: the latest report's, else HEAD's (`head` says which); null when none was read. */
  guardrails: { ok: boolean; at: string | null; head: boolean; results: { rule: string; name: string; ok: boolean; detail: string }[] } | null;
  order: string;
  /** The dollars count one switch (alternativeTo null); `priced` counts every priced item. The changes' minutes a week, and those × how sure (each change's unrounded, the total rounded). */
  totals: { critical: number; priced: number; expectedUsdMonth: number; timeUsd: number; tokenUsd: number; unpriced: number; minutesPerWeek: number; expectedMinutesPerWeek: number };
  /** The kinds a change can be, in the order Next's Kind filter lists them (a kind with no change shows 0). */
  changeKinds: string[];
  items: I[];
  flagged: string[];
  tabs: BriefingTab[];
  /** Already earning, apart from every sum: its value a month as Discover gives it, and × its grade. */
  keep: { id: string; title: string; valueUsdMonth: number | null; grade: string; expectedUsdMonth: number | null } | null;
  more: { count: number };
}

// ---------------------------------------------------------------- arithmetic

/** An effort in hours rounded up onto a bucket: "a day", or "up to a day" unless exact. */
export function effortLabel(hours: number): string {
  const e = EFFORTS.find((x) => x.hours >= hours) ?? EFFORTS.at(-1)!;
  return e.hours === hours ? e.label : `up to ${e.label}`;
}
/** The rate in use: the project's, else the machine's, else the default. */
export function rateOf(r: Rates): { usdPerHour: number; isDefault: boolean } {
  const usd = r.projectUsd ?? r.developerHourUsd ?? null;
  return usd === null ? { usdPerHour: DEFAULT_RATE_USD, isDefault: true } : { usdPerHour: usd, isDefault: false };
}
/** Minutes a week as whole dollars a month of your time. */
export const minutesToMonth = (minutesPerWeek: number, rate: number) => Math.round((minutesPerWeek * WEEKS_PER_MONTH * rate) / 60);
/** Dollars a week as whole dollars a month. */
export const weekToMonth = (usd: number) => Math.round(usd * WEEKS_PER_MONTH);
/** The expected value: the midpoint of the whole-dollar range × how sure, whole dollars. */
export const expectedOf = (v: { low: number; high: number }, confidence: number) => Math.round(((v.low + v.high) / 2) * confidence);

const cut = (s: string, n = TEXT_MAX) => (s.length > n ? `${s.slice(0, n - 1)}…` : s);
const sha7 = (s: string) => s.slice(0, 7);
const pct = (x: number) => `${Math.round(x * 100)}%`;
/** A span as a person says it: 14 min, 3 h, 2.6 h, 2 days. */
export function span(ms: number): string {
  const min = Math.round(ms / 60_000);
  if (min < 60) return `${min} min`;
  const h = ms / 3_600_000;
  return h < 48 ? `${Math.round(h * 10) / 10} h` : count(Math.round(h / 24), "day");
}
const list = (xs: string[]) => (xs.length > 1 ? `${xs.slice(0, -1).join(", ")} and ${xs.at(-1)}` : xs[0]!);

/**
 * What a session waits on you for, without its words: the command it asks to run, tidied; a plan;
 * else a short excerpt of its question, secrets masked.
 */
export function askLine(kind: string, text: string | null): string {
  if (kind === "plan") return "a plan to approve";
  if (text === null) return kind === "question" ? "a question" : "a request";
  if (kind === "api") return cut(text, ASK_MAX);
  const cmd = /\brun\s+`([^`]+)`/.exec(text) ?? /\brun\s+([\w./:@=-]+(?:\s+[\w./:@=-]+)*)\s*\?\s*$/.exec(text);
  return cmd ? cut(`asks to run ${cmd[1]!.trim()}`, ASK_MAX) : cut(`asks: ${redact(text, 400)!}`, ASK_MAX);
}

// ---------------------------------------------------------------- where things are

const page = (view: string, pic: string | null = null, metric: string | null = null, item: string | null = null): Page => ({ view, pic, metric, item });
const TAB_OF: Record<string, Tab> = { overview: "Overview", code: "Code", cost: "Cost", practices: "Practices", coach: "Coach", improvements: "Improvements" };
const at = (p: Page) => ({ tab: TAB_OF[p.view]!, page: p });
/** Where a health stage's numbers are shown. */
const STAGE_PAGE: Record<string, Page> = {
  plan: page("code", "delivery"), code: page("code", "map"), review: page("code", "delivery"), test: page("code", "tests"),
  build: page("code", "delivery"), deploy: page("code", "delivery"), operate: page("code", "delivery"), ai: page("cost"),
};
const stagePage = (key: string) => STAGE_PAGE[key] ?? page("overview");
const NEXT = (id: string) => page("improvements", "next", null, id);
const TOOLS = page("practices", "tools");
/** Where an improvement's evidence is, by its area. */
const AREA_PAGE: Record<string, Page> = { flow: page("code", "delivery"), tokens: page("cost") };
/** Where an action's evidence is, by its kind. */
const ACTION_PAGE: Record<string, Page> = { success: page("coach"), context: page("cost") };
const DISCOVER = { days: 30 };

// ---------------------------------------------------------------- the items

type Draft = Omit<BriefingItem, "rank" | "rankWhy" | "basis" | "expectedMinutesPerWeek" | "change" | "alternativeTo"> & { basis: string | null; modelFit: boolean; order: number };
type Made = Omit<Draft, "order">;
/** What every source's drafts read: the sources, the rate, the time, and the items the sources before it gave. */
type Ctx = { s: BriefingSources; rate: number; now: number; before: Made[] };

const blank = { valueUsdMonth: null, confidence: null, confidenceSource: null, expectedUsdMonth: null, unpriced: false, band: null, basis: null, impact: null, effort: null, undo: null, paidIn: null, assumes: null, noPriceWhy: null, minutesPerWeek: null, modelFit: false } as const;
const critical = (rule: (typeof RULES)[number], source: Source, x: Pick<Draft, "id" | "title" | "why" | "impact" | "evidence" | "open" | "page" | "act">): Made =>
  ({ ...blank, ...x, tier: 1, rule, source, kind: RULE_KIND[RULES.indexOf(rule)]! });
/** A flag with a band and no dollar input; `noPriceWhy` says why, when more is known than that there is no estimate. */
const flag = (source: Source, band: Band, kind: string, x: Pick<Draft, "id" | "title" | "why" | "evidence" | "open" | "page"> & { noPriceWhy?: string }): Made =>
  ({ ...blank, noPriceWhy: NO_PRICE, ...x, tier: 2, rule: "unpriced", source, band, kind, unpriced: true, act: { by: "agent", how: `Look into it in ${x.evidence.tab}` } });
/** A next step that turned out to have no dollar value: unpriced, with why. */
const unpricedAs = (x: Made, noPriceWhy: string): Made => ({ ...x, rule: "unpriced", unpriced: true, noPriceWhy });
/** Discover's kinds as the Next list names them. */
const DISCOVER_KIND: Record<string, string> = { try: "Try", switch: "Switch", reconsider: "Drop", remove: "Drop" };

/** 1. Waiting on you. */
const waitingDrafts = ({ s, now }: Ctx): Made[] =>
  (s.status?.waiting ?? []).map((w) => critical("waiting", "status", {
    id: `waiting:${w.session}`, title: `A session waits on you: ${w.title ?? w.session}`, why: askLine(w.kind, w.text),
    impact: `Waiting ${span(now - w.since)} on you; it can't go on until you answer.`,
    evidence: at(page("overview")), open: { tool: "wit_status", args: {} }, page: page("overview", null, "status.waiting", w.session), act: { by: "you", how: `Answer the session (${w.title ?? w.session})` },
  }));

/** 2. Failing on main: CI per workflow, else local tests at a commit on main. */
function mainDrafts({ s, now }: Ctx): Made[] {
  const failing = (s.ciMain ?? []).filter((c) => c.failing);
  const out = failing.map((c) => {
    const sha = sha7(c.sha!);
    const why = [`Since ${sha}${c.stage ? ` (the ${c.stage} stage)` : ""}`, ...(c.tests ? [`${count(c.tests, "test")} ${c.tests === 1 ? "fails" : "fail"} locally at ${sha}`] : []), ...(c.behind ? [`${count(c.behind, "commit")} ${c.behind === 1 ? "waits" : "wait"} behind it`] : [])];
    return critical("ci-main", "ci", {
      id: `ci-main:${c.workflow}`, title: `${c.workflow} on main fails${c.jobs.length ? `: the ${list(c.jobs)} ${c.jobs.length === 1 ? "job" : "jobs"}` : ""}`, why: `${why.join("; ")}.`,
      impact: `Main has failed CI for ${span(now - c.since!)}; a release now would ship a failing build (inferred, not measured).`,
      evidence: at(page("code", "delivery")), open: { tool: "wit_ci", args: {} }, page: page("code", "delivery", "ci.runs", c.workflow), act: { by: "agent", how: `Fix the failing ${list(c.jobs.length ? c.jobs : [c.workflow])} on main` },
    });
  });
  if (!failing.length && s.tests && s.tests.failed > 0 && s.tests.sha !== null)
    out.push(critical("ci-main", "tests", {
      id: "tests-main", title: "Tests fail on main", why: `${count(s.tests.failed, "test")} ${s.tests.failed === 1 ? "fails" : "fail"} locally at ${sha7(s.tests.sha)}.`,
      impact: "Main's tests fail; a release now would ship them failing (inferred, not measured).",
      evidence: at(page("code", "tests")), open: { tool: "wit_tests", args: {} }, page: page("code", "tests", "tests.failingShare"), act: { by: "agent", how: "Make the failing tests pass" },
    }));
  return out;
}

/** 3. A guardrail broken: one item per rule, at HEAD only when it was measured there. */
function guardrailDrafts({ s }: Ctx): Made[] {
  const broken = (s.guardrails?.results ?? []).filter((g) => !g.ok);
  const head = s.guardrails?.sha ?? null;
  return [...new Set(broken.map((g) => g.rule))].map((rule) => {
    const mine = broken.filter((g) => g.rule === rule);
    // A result with no sha of its own is HEAD's (its diff); a report's names the commit it was taken at.
    const sha = mine[0]!.sha === undefined ? head : mine[0]!.sha;
    const atHead = mine[0]!.sha === undefined || (sha !== null && sha === head);
    const where = atHead ? `at HEAD${sha ? ` (${sha7(sha)})` : ""}` : sha ? `at ${sha7(sha)}, the newest report's commit, not HEAD` : "in the newest reports, at a commit not known";
    return critical("guardrail", "guardrails", {
      id: `guardrail:${rule}`, title: `A guardrail is broken${atHead ? " at HEAD" : ""}: ${rule}`, why: `${count(mine.length, "problem")} ${where}.`,
      impact: `The change weakens the safety net (${rule}).`,
      evidence: at(page("improvements", "guardrails")), open: { tool: "wit_improvements", args: {} }, page: page("improvements", "guardrails", "guardrails.ok", rule), act: { by: "agent", how: "Put back what the change weakened" },
    });
  });
}

const missedTargets = (s: BriefingSources) => (s.targets?.targets ?? []).filter((t) => t.status === "missed");

/** 4. A missed target: critical from a goals file you wrote; a default's is tier 2, unpriced. */
function targetDrafts({ s }: Ctx): Made[] {
  const stages = s.health?.stages ?? [];
  return missedTargets(s).map((t) => {
    const where = stagePage(stages.find((st) => st.metrics.some((m) => m.id === t.metric?.id))?.key ?? "");
    const show = (v: number) => (t.unit === "pct" ? pct(v) : String(Math.round(v * 100) / 100));
    const x = {
      id: `target:${t.id}`, title: `Missed target: ${t.label}`, why: `${t.value === null ? "–" : show(t.value)} against your target ${show(t.target)}, over the last 30 days.`,
      evidence: at(where), open: { tool: "wit_targets", args: {} }, page: { ...where, metric: t.metric?.id ?? null, item: t.id },
    };
    return s.targets!.from !== null
      ? critical("target", "targets", { ...x, impact: "Your own target is missed.", act: { by: "you", how: "Work toward it, or change it in .claude/wit/goals.yml" } })
      : flag("targets", "warn", "Missed target", x);
  });
}

/** The one metric an item already listed explains: CI on main the pass rate, failing tests their share. */
const EXPLAINS: { id: (id: string) => boolean; metric: string; why: string }[] = [
  { id: (id) => id.startsWith("ci-main:"), metric: "ci.passRate", why: "CI failing on main" },
  { id: (id) => id === "tests-main", metric: "tests.failingShare", why: "tests failing on main" },
];

/** 5. A bad stage, unless every bad metric in it is explained by an item already listed (named alone otherwise). */
function healthDrafts({ s, before }: Ctx): Made[] {
  const missed = missedTargets(s);
  const explained = (metric: string) =>
    missed.some((t) => t.metric?.id === metric) || EXPLAINS.some((e) => e.metric === metric && before.some((d) => e.id(d.id)));
  return (s.health?.stages ?? []).filter((x) => x.status === "bad").flatMap((st) => {
    const bad = st.metrics.filter((m) => m.status === "bad" && m.graded !== false && !explained(m.id));
    if (!bad.length) return [];
    return [critical("health", "health", {
      id: `health:${st.key}`, title: `${st.label} is bad`, why: `Graded bad by ${list(bad.map((m) => m.label))}.`, impact: `${st.label} is graded bad.`,
      evidence: at(stagePage(st.key)), open: { tool: "wit_health", args: {} }, page: { ...stagePage(st.key), metric: "health.score", item: st.key }, act: { by: "agent", how: `Look into ${st.label}'s bad numbers` },
    })];
  });
}

/** Improvements (7 days): one row each, unless Discover wraps it as a removal or an action is built from it. */
function improvementDrafts({ s, rate }: Ctx): Made[] {
  const shadowed = new Set([
    ...(s.discover?.recommendations ?? []).filter((r) => r.kind === "remove").map((r) => r.id.slice("remove:".length)),
    ...suggested(s).flatMap((a) => (a.wraps ? [a.wraps] : [])),
  ]);
  return (s.improvements ?? []).filter((x) => !shadowed.has(x.id)).map((i) => {
    const v = minutesToMonth(i.minutesPerWeek, rate);
    const ci = i.id.startsWith("ci-");
    const unknown = i.confidence === undefined || ci;
    const confidence = i.confidence ?? UNKNOWN_CONFIDENCE;
    const wait = i.link?.kind === "hook" ? s.hookWait?.byHook[i.link.name] : undefined;
    const base: Made = {
      ...blank, id: i.id, tier: 2, rule: "value", source: "improvements", kind: "Fix", title: i.title, why: `${i.evidence}${wait ? `; you waited ${span(wait)} on it in 30 days` : ""}`,
      confidence, confidenceSource: unknown ? "unknown" : "item", effort: effortLabel(i.effortHours), undo: UNDO_BY_AREA[i.area] ?? null,
      evidence: at(AREA_PAGE[i.area] ?? TOOLS), open: { tool: "wit_improvements", args: {} }, page: NEXT(i.id), act: { by: "agent", how: i.how },
    };
    if (v <= 0) return unpricedAs(base, NO_PRICE);
    return {
      ...base, valueUsdMonth: { low: v, high: v }, expectedUsdMonth: expectedOf({ low: v, high: v }, confidence), paidIn: "time", assumes: ci ? CI_WAIT : null, minutesPerWeek: i.minutesPerWeek,
      basis: `${i.minutesPerWeek} min/week × ${WEEKS_PER_MONTH} ÷ 60 × $${rate}/h · ${ci ? `CI over the last 7 days (Improvements' rules), ${CI_WAIT}` : "Improvements' rules over the last 7 days"}`,
    };
  });
}

/** What a CI stage's minutes assume to count as your time. */
const CI_WAIT = "if you wait on each run";
const suggested = (s: BriefingSources) => (s.actions ?? []).filter((a) => a.status === "suggested");

/** Actions (14 days). One built from a model-fit pattern carries that pattern's saving. */
const actionDrafts = ({ s }: Ctx): Made[] =>
  suggested(s).map((a) => {
    const base: Made = {
      ...blank, id: a.id, tier: 2, rule: "value", source: "actions", kind: "Action", title: a.what, why: a.why, confidence: a.confidence, confidenceSource: "item", modelFit: !!a.wraps,
      effort: effortLabel(a.effortHours), undo: a.do === "apply" ? "undo any time (Apply's own undo)" : "nothing to undo",
      evidence: at(ACTION_PAGE[a.kind] ?? TOOLS), open: { tool: "wit_actions", args: {} }, page: NEXT(a.id),
      act: a.do === "apply" ? { by: "dashboard", how: `Apply… in Improvements › Next, or \`wit apply ${a.id}\`` } : { by: "you", how: a.do === "practise" ? "Practise it in the Coach" : "Copy it from Improvements › Next" },
    };
    if (a.impact.unit !== "usd") return unpricedAs(base, "Points, not dollars");
    const v = { low: weekToMonth(a.impact.low), high: weekToMonth(a.impact.high) };
    const week = a.impact.low === a.impact.high ? `$${a.impact.low}/week` : `$${a.impact.low}–$${a.impact.high}/week`;
    return { ...base, valueUsdMonth: v, expectedUsdMonth: expectedOf(v, a.confidence), paidIn: "tokens", basis: `${week} × ${WEEKS_PER_MONTH} · the action's evidence over the last 14 days` };
  });

/** Discover (30 days): a switch or reconsider with a value is priced; the rest are not. Keep is apart. */
function discoverDrafts({ s }: Ctx): Made[] {
  const improvementArea = new Map((s.improvements ?? []).map((i) => [i.id, i.area]));
  return (s.discover?.recommendations ?? []).filter((x) => x.kind !== "keep" && x.trial === null).map((r) => {
    const g = GRADE_CONFIDENCE[r.evidence.grade as keyof typeof GRADE_CONFIDENCE];
    const confidence = g ?? UNKNOWN_CONFIDENCE;
    const area = r.kind === "remove" ? improvementArea.get(r.id.slice("remove:".length)) : (r.listing?.kind ?? r.toolId?.split(":")[0]);
    const base: Made = {
      ...blank, id: r.id, tier: 2, rule: "value", source: "discover", kind: DISCOVER_KIND[r.kind] ?? "Try", title: r.title, why: r.why, confidence, confidenceSource: g === undefined ? "unknown" : "grade",
      effort: EFFORTS.find((e) => e.id === r.switching.effort)!.label, undo: UNDO_BY_AREA[area ?? ""] ?? r.switching.undo[0] ?? "nothing to undo",
      evidence: at(r.kind === "remove" ? TOOLS : page("improvements", "next")), open: { tool: "wit_discover", args: DISCOVER }, page: NEXT(r.id), act: { by: "you", how: "Follow its steps in Improvements › Next" },
    };
    const monthly = r.value.monthly;
    if (r.kind === "remove") return unpricedAs(base, "Not priced: removals aren't valued yet");
    if ((r.kind !== "switch" && r.kind !== "reconsider") || monthly === null) return unpricedAs(base, "Value unknown until trialled");
    const v = Math.round(monthly);
    return { ...base, valueUsdMonth: { low: v, high: v }, expectedUsdMonth: expectedOf({ low: v, high: v }, confidence), paidIn: "tokens", basis: `$${v}/month · the Catalogue's recommendations over the last 30 days` };
  });
}

/** A trial with its verdict ready. */
const trialDrafts = ({ s }: Ctx): Made[] =>
  (s.discover?.trials ?? []).filter((x) => x.status === "ready").map((t) => ({
    ...blank, id: `trial:${t.id}`, tier: 2, rule: "unpriced", source: "trials", kind: "Trial", unpriced: true, noPriceWhy: "Verdict ready: keep or revert", title: `Verdict ready: keep or revert ${t.name}`, why: "The trial has its verdict.",
    evidence: at(page("improvements", "trials")), open: { tool: "wit_discover", args: DISCOVER }, page: page("improvements", "trials", null, String(t.id)), act: { by: "you", how: "Keep or revert it in Improvements › Trials" },
  }));

// Cross-tab flags with a band and no dollar input: unpriced.

/** Delivery's change failure rate: medium is warn, low is bad. */
function doraDrafts({ s }: Ctx): Made[] {
  const d = s.dora;
  const band = d && d.failureRate.rate !== null ? ({ medium: "warn", low: "bad" } as Record<string, Band>)[d.failureRate.band!] : undefined;
  return band ? [flag("dora", band, "Delivery", {
    id: "dora.changeFailureRate", title: `Change failure rate ${pct(d!.failureRate.rate!)}: ${d!.failureRate.failed} of ${d!.deploys} deploys needed a fix`, why: "Deploys that needed a fix, as DORA counts them.",
    evidence: at(page("code", "delivery")), open: { tool: "wit_dora", args: { range: s.range } }, page: page("code", "delivery", "dora.changeFailureRate"),
  })] : [];
}

/** Spend rising on the 30 days before. Its sentence names the model-fit saving later, once ranked. */
function costDrafts({ s }: Ctx): Made[] {
  const c = s.cost;
  const up = c && c.usd !== null && c.before ? (c.usd - c.before) / c.before : 0;
  return up >= COST_RISING.warn ? [flag("cost", up >= COST_RISING.bad ? "bad" : "warn", "Cost", { noPriceWhy: "Not priced: a rise is not a saving",
    id: "cost.estimated", title: `Spend is rising: ≈$${c!.usd!.toFixed(2)} in 30 days`, why: `up ≈$${Math.round(c!.usd! - c!.before!)} (${pct(up)}) on the 30 days before`,
    evidence: at(page("cost")), open: { tool: "wit_tasks", args: { range: "30d" } }, page: page("cost", null, "cost.estimated"),
  })] : [];
}

/** Code's top hotspot (CRAP at the risk line or more), its layering rule breaks and its import cycles. */
function codeDrafts({ s }: Ctx): Made[] {
  const out: Made[] = [];
  const worst = s.code?.changeRisk?.worst[0];
  if (worst && worst.score >= RISK_LIMIT) {
    const n = s.deployCommits?.byFile[worst.path];
    out.push(flag("code", "bad", "Hotspot", {
      id: `hotspot:${worst.path}`, title: `${worst.path} is the riskiest file to change`, why: `CRAP ${worst.score}, risky at ${RISK_LIMIT} or more${n ? `; changed in ${n} of ${s.deployCommits!.deploys} deploys` : ""}.`,
      evidence: at(page("code", "map")), open: { tool: "wit_codebase", args: { focus: worst.path } }, page: page("code", "map", "code.changeRisk", worst.path),
    }));
  }
  if (s.code?.ruleBreaks)
    out.push(flag("code", "bad", "Architecture", {
      id: "arch.ruleBreaks", title: count(s.code.ruleBreaks, "layering rule break"), why: "An import crosses a layer your rules in .claude/wit.json forbid.",
      evidence: at(page("code", "map")), open: { tool: "wit_codebase", args: {} }, page: page("code", "map", "arch.ruleBreaks"),
    }));
  if (s.code?.cycles)
    out.push(flag("code", "warn", "Architecture", {
      id: "arch.cycles", title: count(s.code.cycles, "import cycle"), why: "Modules that import each other can't change or be tested alone.",
      evidence: at(page("code", "map")), open: { tool: "wit_codebase", args: {} }, page: page("code", "map", "arch.cycles"),
    }));
  return out;
}

/** History's top finding (2.13). */
const historyDrafts = ({ s }: Ctx): Made[] =>
  s.history ? [flag("history", s.history.band, "History", {
    id: `history:${s.history.file}`, title: s.history.title, why: "History's top finding.",
    evidence: at(page("code", "history", null, s.history.file)), open: { tool: "wit_codebase", args: { focus: s.history.file } }, page: page("code", "history", null, s.history.file),
  })] : [];

/** Each source's drafts, in the plan's order: tier 1's rules first (rule 5 reads the items before it), then tier 2's sources. A new source is one more entry. */
const DRAFTS: ((c: Ctx) => Made[])[] = [
  waitingDrafts, mainDrafts, guardrailDrafts, targetDrafts, healthDrafts,
  improvementDrafts, actionDrafts, discoverDrafts, trialDrafts, doraDrafts, costDrafts, codeDrafts, historyDrafts,
];

/** Every item the sources give, before ranking, in the order given. */
function drafts(s: BriefingSources, rate: number, now: number): Draft[] {
  const made = DRAFTS.reduce<Made[]>((before, f) => [...before, ...f({ s, rate, now, before })], []);
  return made.map((d, order) => ({ ...d, order }));
}

const BAND_RANK: Record<string, number> = { bad: 0, warn: 1 };
const bandRank = (b: Band | null) => BAND_RANK[b ?? ""] ?? 2;

/** The ranked briefing, every item in full. */
export function briefingOf(s: BriefingSources, rates: Rates, now: number): Briefing {
  const rate = rateOf(rates);
  const all = drafts(s, rate.usdPerHour, now);
  // One item, one row: the first source to name an id keeps it.
  const seen = new Set<string>();
  const unique = all.filter((d) => !seen.has(d.id) && !!seen.add(d.id));
  const tier1 = unique.filter((d) => d.tier === 1).sort((a, b) => RULES.indexOf(a.rule as never) - RULES.indexOf(b.rule as never) || a.order - b.order);
  const priced = unique.filter((d) => d.tier === 2 && !d.unpriced).sort((a, b) => b.expectedUsdMonth! - a.expectedUsdMonth! || a.id.localeCompare(b.id));
  const unpriced = unique.filter((d) => d.unpriced).sort((a, b) =>
    bandRank(a.band) - bandRank(b.band) || (b.confidence ?? UNKNOWN_CONFIDENCE) - (a.confidence ?? UNKNOWN_CONFIDENCE) || SOURCES.indexOf(a.source) - SOURCES.indexOf(b.source) || a.order - b.order);
  // The switch worth most counts; each other one would move the same prompts.
  const [counts, ...instead] = priced.filter((d) => d.kind === DISCOVER_KIND.switch);
  const ranked = [...tier1, ...priced, ...unpriced].map((d, k) => ({ ...d, rank: k + 1, alternativeTo: instead.includes(d) ? counts!.id : null }));

  const sum = (xs: Draft[]) => xs.reduce((n, x) => n + x.expectedUsdMonth!, 0);
  // Cost rising names the model-fit action that already carries the saving rather than adding its figure.
  const saving = ranked.find((x) => x.modelFit);
  const items: BriefingItem[] = ranked.map(({ order: _o, modelFit: _m, ...d }) => {
    const sure = pct(d.confidence ?? UNKNOWN_CONFIDENCE);
    const rankWhy = d.tier === 1
      ? `Critical, rule ${RULES.indexOf(d.rule as never) + 1} of 5: ${RULE_TEXT[RULES.indexOf(d.rule as never)]}.`
      : d.unpriced
        ? `Not priced: after the priced, by band (${d.band ?? "none"}), then how sure (${sure}).`
        : `#${d.rank} by expected value: ≈$${d.expectedUsdMonth} a month ($${d.valueUsdMonth!.low === d.valueUsdMonth!.high ? d.valueUsdMonth!.low : `${d.valueUsdMonth!.low}–${d.valueUsdMonth!.high}`} × ${sure} sure).`;
    const why = d.id === "cost.estimated" ? `${d.why}${saving ? `; the saving the briefing can act on is #${saving.rank} ${saving.title}` : ""}.` : d.why;
    const fit = (p: Page): Page => {
      const pics = s.pics?.[p.view];
      return pics?.length && p.pic !== null && !pics.includes(p.pic) ? { ...p, pic: pics[0]! } : p;
    };
    // Every text field is cut here, whichever rule wrote it.
    return {
      ...d, expectedMinutesPerWeek: d.minutesPerWeek === null ? null : Math.round(minutesExpected(d)), change: d.tier === 2 && CHANGE_SOURCES.includes(d.source),
      title: cut(d.title), why: cut(why), impact: d.impact && cut(d.impact), basis: d.basis && cut(d.basis), rankWhy: cut(rankWhy), undo: d.undo && cut(d.undo),
      act: { ...d.act, how: cut(d.act.how) }, page: fit(d.page), evidence: { ...d.evidence, page: fit(d.evidence.page) },
    };
  });

  // Also flagged: the worst banded unpriced items below the top 5, one per page, at most 3.
  const pages = new Set<string>();
  const flagged = items.slice(TOP).filter((x) => x.band && x.unpriced).filter((x) => {
    const key = `${x.evidence.page.view}:${x.evidence.page.pic}`;
    return !pages.has(key) && !!pages.add(key);
  }).slice(0, 3).map((x) => x.id);

  const running = (s.discover?.trials ?? []).filter((t) => t.status === "running" || t.status === "waiting");
  const tabs = TABS.map((tab): BriefingTab => {
    const mine = items.filter((x) => x.evidence.tab === tab);
    // Everything in the briefing asks for a change: a tab is at least warn wherever it has an item, bad where one is critical or bad.
    const bands = mine.map((x): Band => (x.tier === 1 ? "bad" : (x.band ?? "warn")));
    const notRanked = tab === "Improvements" ? running.map((t) => ({ text: `${t.name}: day ${Math.floor((now - t.startedAt) / DAY) + 1} of ${TRIAL_DAYS}`, page: page("improvements", "trials", null, String(t.id)) })) : [];
    return {
      tab, page: page(tab.toLowerCase()), band: bands.sort((a, b) => bandRank(a) - bandRank(b))[0] ?? null,
      line: cut(mine.length ? `${mine.length} in the briefing: #${mine[0]!.rank} ${mine[0]!.title}` : "Nothing in the briefing"), ids: mine.map((x) => x.id), notRanked,
    };
  });

  const keeps = (s.discover?.recommendations ?? []).filter((r) => r.kind === "keep").map((r) => {
    const g = GRADE_CONFIDENCE[r.evidence.grade as keyof typeof GRADE_CONFIDENCE] ?? UNKNOWN_CONFIDENCE;
    return { id: r.id, title: cut(r.title), valueUsdMonth: r.value.monthly, grade: r.evidence.grade, expectedUsdMonth: r.value.monthly === null ? null : Math.round(r.value.monthly * g) };
  }).sort((a, b) => (b.expectedUsdMonth ?? -1) - (a.expectedUsdMonth ?? -1));

  const counted = priced.filter((d) => !instead.includes(d));
  const timed = ranked.filter((x) => x.minutesPerWeek !== null);
  return {
    v: 1,
    range: s.range,
    rate,
    top: TOP,
    rules: RULES.map((id, k) => ({ id, label: RULE_LABEL[k]!, text: RULE_TEXT[k]!, clear: clearOf(s)[k]! })),
    stages: stagesOf(s, items),
    guardrails: guardrailsOf(s),
    order: "tier 1 by rule, then expected $/month, then the unpriced by band and how sure",
    totals: {
      critical: tier1.length, priced: priced.length, expectedUsdMonth: sum(counted),
      timeUsd: sum(counted.filter((x) => x.paidIn === "time")), tokenUsd: sum(counted.filter((x) => x.paidIn === "tokens")), unpriced: unpriced.length,
      minutesPerWeek: timed.reduce((n, x) => n + x.minutesPerWeek!, 0), expectedMinutesPerWeek: Math.round(timed.reduce((n, x) => n + minutesExpected(x), 0)),
    },
    changeKinds: CHANGE_KINDS,
    items, flagged, tabs, keep: keeps[0] ?? null, more: { count: 0 },
  };
}

/** A change's minutes a week × how sure (a Fix's unknown odds are already 50%: it is only ever drafted with a confidence). */
const minutesExpected = (d: { minutesPerWeek: number | null; confidence: number | null }) => d.minutesPerWeek! * d.confidence!;

/** The guardrails once: at the newest report's commit when known, else at HEAD (only its diff was read). */
function guardrailsOf(s: BriefingSources): Briefing["guardrails"] {
  if (!s.guardrails) return null;
  const head = s.guardrails.sha ?? null;
  const at = s.guardrails.results.find((g) => g.sha)?.sha ?? head;
  const results = s.guardrails.results.map(({ rule, ok, detail }) => ({ rule, name: RULE_NAMES[rule] ?? rule, ok, detail }));
  return { ok: results.every((r) => r.ok), at, head: at !== null && at === head, results };
}

/** What each rule says when it finds nothing: the guardrails at the commit they were checked at, and whether you have a goals file. */
function clearOf(s: BriefingSources): string[] {
  const sha = s.guardrails?.results.find((g) => g.sha)?.sha ?? s.guardrails?.sha ?? null;
  return [
    "no session waits on you",
    "nothing fails on main: CI's latest run on main and the tests there pass",
    `the guardrails hold${sha ? ` at ${sha7(sha)}` : ""}`,
    `no target from your goals file is missed${s.targets?.from ? "" : " (you have none; defaults rank in tier 2)"}`,
    "no health stage is bad",
  ];
}

/** Each stage that isn't good: its page, and the item behind it (its own, else the one an explaining rule or a missed goals target names). */
function stagesOf(s: BriefingSources, items: BriefingItem[]): BriefingStage[] {
  const missed = missedTargets(s);
  return (s.health?.stages ?? []).filter((st) => st.status === "bad" || st.status === "warn").map((st) => {
    const has = (metric: string) => st.metrics.some((m) => m.id === metric);
    const own = items.find((x) => x.id === `health:${st.key}`);
    // Targets have their own 30 days: one missed there explains the stage only if its metric, over this range, is what grades it.
    const target = missed.find((t) => st.metrics.some((m) => m.id === t.metric?.id && m.status === st.status) && items.some((x) => x.id === `target:${t.id}`));
    const rule = EXPLAINS.find((e) => has(e.metric) && items.some((x) => e.id(x.id)));
    const [item, why] = own ? [own.id, null] : rule ? [items.find((x) => rule.id(x.id))!.id, rule.why] : target ? [`target:${target.id}`, "missed target"] : [null, null];
    return { key: st.key, status: st.status, page: stagePage(st.key), item, why };
  });
}

/** The answer MCP gives: the dashboard's layout aids left out, the rest compact. */
/** What only Improvements › Next reads (the dashboard reads the briefing in full), left out of an agent's 8 KB answer. */
type NextOnly = "change" | "expectedMinutesPerWeek";
export type CompactBriefing = Omit<Briefing<Omit<BriefingItem, NextOnly> | CompactItem>, "rules" | "stages" | "guardrails" | "changeKinds">;

/**
 * The answer as wit_briefing gives it (≤ 8 KB): the first 5 items in full, the rest compact; what
 * still doesn't fit is counted in `more` and left out of the tab index and the flagged strip.
 */
export function compactBriefing(b: Briefing): CompactBriefing {
  // The rules' labels and the stages are what the dashboard lays out (it reads the briefing in full); an agent reads each item's own words.
  const { rules: _r, stages: _s, guardrails: _g, changeKinds: _k, ...rest } = b;
  const out: CompactBriefing = {
    ...rest,
    items: b.items.map(({ change: _c, expectedMinutesPerWeek: _e, ...x }, k) => (k < TOP ? x : { id: x.id, rank: x.rank, title: x.title, band: x.band, unpriced: x.unpriced })),
    tabs: b.tabs.map((t) => ({ ...t, ids: [...t.ids] })),
    flagged: [...b.flagged],
    more: { count: 0 },
  };
  const over = () => Buffer.byteLength(JSON.stringify(out)) > MAX_BYTES;
  while (over() && out.items.length > TOP) {
    const gone = out.items.pop()!.id;
    out.more.count++;
    for (const t of out.tabs) t.ids = t.ids.filter((id) => id !== gone);
    out.flagged = out.flagged.filter((id) => id !== gone);
  }
  // Five long items can still be too much: their text is cut shorter until they fit.
  for (const n of [160, 120, 80, 40]) {
    if (!over()) break;
    out.items = (out.items as BriefingItem[]).map((x) => ({
      ...x, title: cut(x.title, n), why: cut(x.why, n), basis: x.basis && cut(x.basis, n), impact: x.impact && cut(x.impact, n), rankWhy: cut(x.rankWhy, n), act: { ...x.act, how: cut(x.act.how, n) },
    }));
    out.tabs = out.tabs.map((t) => ({ ...t, line: cut(t.line, n) }));
  }
  return out;
}
