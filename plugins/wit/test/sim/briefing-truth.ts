/**
 * The briefing's truth (OVER-1; the approved 2.16 plan's §4), worked out from a seed's declarations
 * alone: the five critical rules in order, tier 2 by expected dollars a month, the unpriced last by band
 * and then by confidence, the Keep apart. Part of the declaration layer: it imports nothing of Wit's, so
 * the rules here are the plan's, written again, never the code they check. Also the reconciliations a
 * seed must hold (CI's critical path, deploys' touched files, commit counts, changed lines covered).
 */
import { changes, type Scenario, type Step, trees } from "./scenario-types.ts";
import { DAY, MIN } from "./time.ts";
import { failing, firstParents, releaseTags } from "./truth.ts";

const WEEK = 7 * DAY;
/** Weeks in a month, for a value a week or minutes a week (DEF-8). */
export const WEEKS_PER_MONTH = 4.33;
/** Your time when no rate is set, dollars an hour (DEF-8). */
export const DEFAULT_RATE = 100;
/** How sure an evidence grade is (DEF-8). */
export const GRADE = { A: 0.9, B: 0.7, C: 0.4, D: 0.2 } as const;
/** A missing confidence: "odds unknown, counted as 50%" (DEF-8). */
export const UNKNOWN = 0.5;
/** A hook's time budget by its event, milliseconds (the slow-hook rule's). */
export const BUDGET_MS: Record<string, number> = { PreToolUse: 1000, PermissionRequest: 1000, UserPromptSubmit: 2000, PostToolUse: 10_000, SubagentStop: 30_000, Stop: 60_000, SessionStart: 15_000, PreCompact: 15_000 };
/** Effort buckets, hours: an item's effort rounds up onto one, "up to" unless exact. */
export const EFFORTS = [["a minute", 0.02], ["an hour", 1], ["a day", 8], ["days", 24]] as const;
/** The undo an improvement's area takes. */
export const UNDO_BY_AREA: Record<string, string> = { flow: "revert the CI config", hook: "revert the hook", skill: "restore from git", mcp: "remove one MCP entry" };
/** The plan's list of the briefing's inputs, in order: ties inside a band go by it. */
export const SOURCES = ["status", "health", "targets", "improvements", "actions", "discover", "guardrails", "tests", "dora", "ci", "trials", "cost", "code", "history"] as const;

export type Source = (typeof SOURCES)[number];
export type Band = "good" | "warn" | "bad";
export type Grade = keyof typeof GRADE;

export function effortLabel(hours: number): string {
  const [label, h] = EFFORTS.find(([, x]) => x >= hours) ?? EFFORTS[3];
  return h === hours ? label : `up to ${label}`;
}

/** One CI job, its minutes from the run's creation. */
export type Job = { name: string; stage: string; start: number; end: number };
export type CiRun = { workflow: string; event: "push" | "pull_request"; branch: string; sha: string | null; at: number; conclusion: "success" | "failure"; jobs: Job[] };
export type HookDecl = { name: string; event: string; runs: { at: number; ms: number }[] };
export type ActionDecl = {
  id: string; title: string; windowDays: number; effortHours: number; undo: string; tab: string;
  /** Dollars a week, low to high, and how sure; or points, not dollars. */
  usdPerWeek?: { low: number; high: number }; points?: number;
  confidence: number;
};
export type RecDecl = {
  id: string; kind: "try" | "remove" | "keep" | "switch" | "reconsider"; title: string; grade: Grade; tab: string;
  /** Dollars a month, unweighted; null when not priced. */
  valueMonthly: number | null; effort: string; undo: string;
  /** The improvement a removal wraps: shown once, as the Drop. */
  wraps?: string; arrivedAt?: number; lastUsedAt?: number; windowDays?: number;
};
/** A banded finding from another tab with no dollar input: it enters tier 2 unpriced. */
export type FlagDecl = { id: string; source: Source; title: string; band: Band; tab: string; page: string };
export type TargetDecl = { id: string; title: string; band: Band; stage: string };

export type BriefingInputs = {
  /** rates.json: the machine's rate and this project's, dollars an hour; none set is the default. */
  rate: { machine?: number; project?: number };
  waiting: { id: string; session: string; title: string; branch: string; askAt: number; command: string }[];
  /** The seeded Timeline's events, by session. */
  timeline: { session: string; at: number; what: string }[];
  ci: CiRun[];
  hooks: HookDecl[];
  /** Improvements that aren't worked out from hooks or CI here (each named by the rule that makes it). */
  improvements: { id: string; title: string; minutesPerWeek: number; area: string; effortHours: number }[];
  actions: ActionDecl[];
  discover: RecDecl[];
  /** The guardrails' one result each at HEAD. */
  guardrails: { id: string; ok: boolean }[];
  /** A goals file's targets are critical when missed; the defaults' rank in tier 2. */
  targets: { from: "goals" | "defaults"; missed: TargetDecl[] };
  /** wit_health's stages; a bad stage names the item that makes it bad, if one does. */
  health: { stage: string; band: Band; because?: string }[];
  trials: { id: string; tool: string; startedAt: number; days: number; sessionsSince: number; needed: number; ready: boolean; verdict?: string }[];
  flags: FlagDecl[];
  /** Code › Delivery's Local pipeline: background commands by step (runs, failed, stopped). */
  pipeline: { step: string; runs: number; failed: number; stopped: number }[];
  /** Practices › Machine: the foreground test and build commands (runs, failed). */
  machine: { kind: "test" | "build"; runs: number; failed: number }[];
  bench: { taggingFrom: number; rounds: { at: number }[] };
  /** Changed lines per touched code file, by deploy tag (Recent deploys' changed lines covered). */
  changed: Record<string, Record<string, number>>;
  /** One CRAP score per file. */
  crap: Record<string, number>;
  /** History's strip: its range and every commit with a marker (asserted once 2.13's History exists). */
  strip: { from: string; to: string; markers: { step: string; kind: "deploy" | "ci" | "waiting" }[] };
  /** Priced replies: the 30 days before NOW and the 30 before those (Cost rising's two windows). */
  spend: { at: number; model: string; tokensIn: number }[];
  /** Seeded text that must never appear in wit_briefing. */
  secrets: { prompt: string; author: string };
  /** 2.13's History top finding: absent until 2.13. */
  history?: { file: string; deploys: number };
};

export type Item = {
  id: string; tier: 1 | 2; rule: string; source: Source;
  valueUsdMonth: { low: number; high: number } | null; confidence: number | null; expectedUsdMonth: number | null;
  /** Whose money a priced item is: your time or tokens. */
  basis: "time" | "tokens" | null; band: Band | null; unpriced: boolean; effort: string | null; undo: string | null;
  /** The switch this one would replace: the same prompts can move to one product only. */
  insteadOf: string | null;
};

/** The p-th percentile as Wit defines one (nearest rank, the lower of two middle values for p50). */
export function percentile(xs: number[], p: number): number | null {
  if (!xs.length) return null;
  const s = [...xs].sort((a, b) => a - b);
  return s[Math.max(1, Math.ceil(p * s.length)) - 1]!;
}

/** A run's critical path, minutes per stage: from the last job to finish, back each time to the job that finished last before the current one started; gaps are queue. */
export function criticalPath(run: CiRun): Record<string, number> {
  const out: Record<string, number> = {};
  const add = (stage: string, m: number) => (out[stage] = (out[stage] ?? 0) + m);
  const byEnd = [...run.jobs].sort((a, b) => b.end - a.end);
  const used = new Set<Job>();
  for (let cur: Job | undefined = byEnd[0]; cur; ) {
    used.add(cur);
    add(cur.stage, cur.end - cur.start);
    const start = cur.start;
    const pred: Job | undefined = byEnd.find((j) => !used.has(j) && j.end <= start);
    const gap = start - (pred ? pred.end : 0);
    if (gap > 0) add("queue", gap);
    cur = pred;
  }
  return out;
}

/** CI over [from, to), all branches: runs, runs a week, the mean critical path and each stage's minutes a week (queue included). */
export function ciWindow(runs: CiRun[], from: number, to: number) {
  const inside = runs.filter((r) => r.at >= from && r.at < to);
  const weeks = Math.max(1, (to - from) / WEEK);
  const stages: Record<string, number> = {};
  let total = 0;
  for (const r of inside) {
    for (const [s, m] of Object.entries(criticalPath(r))) {
      stages[s] = (stages[s] ?? 0) + m / weeks;
      total += m;
    }
  }
  return { runs: inside.length, runsPerWeek: inside.length / weeks, meanCriticalPath: inside.length ? total / inside.length : 0, stages };
}

/** The rate in use: the project's, else the machine's, else the default. */
export function rateOf(i: BriefingInputs): { usdPerHour: number; isDefault: boolean } {
  const r = i.rate.project ?? i.rate.machine;
  return r === undefined ? { usdPerHour: DEFAULT_RATE, isDefault: true } : { usdPerHour: r, isDefault: false };
}

/** Minutes a week as dollars a month of your time, whole dollars. */
export const minutesToMonth = (minutesPerWeek: number, rate: number) => Math.round((minutesPerWeek * WEEKS_PER_MONTH * rate) / 60);
/** Dollars a week as dollars a month, whole dollars. */
export const weekToMonth = (usd: number) => Math.round(usd * WEEKS_PER_MONTH);
/** The expected value: the midpoint of the whole-dollar range × how sure, whole dollars. */
export const expectedOf = (v: { low: number; high: number }, confidence: number) => Math.round(((v.low + v.high) / 2) * confidence);

/** The briefing a seed's inputs give, at `now`, for its git scenario. */
export function briefingTruth(s: Scenario, i: BriefingInputs, now: number) {
  const rate = rateOf(i).usdPerHour;
  const items: Item[] = [];
  const blank = { valueUsdMonth: null, confidence: null, expectedUsdMonth: null, basis: null, band: null, unpriced: false, effort: null, undo: null, insteadOf: null } as const;
  // Tier 1, in rule order.
  for (const w of i.waiting) items.push({ ...blank, id: w.id, tier: 1, rule: "waiting", source: "status" });
  const mainRuns = i.ci.filter((r) => r.event === "push" && r.branch === "main").sort((a, b) => a.at - b.at);
  const head = s.steps.filter((st) => (st.branch ?? "main") === (s.head ?? "main")).at(-1)!;
  const failingAtHead = failing(s)[head.id] ?? 0;
  const ciIds = [...new Set(mainRuns.map((r) => r.workflow))].filter((w) => mainRuns.filter((r) => r.workflow === w).at(-1)!.conclusion === "failure").map((w) => `ci-main:${w}`);
  for (const id of ciIds) items.push({ ...blank, id, tier: 1, rule: "ci-main", source: "ci" });
  if (!ciIds.length && failingAtHead) items.push({ ...blank, id: "tests-main", tier: 1, rule: "ci-main", source: "tests" });
  for (const g of i.guardrails) if (!g.ok) items.push({ ...blank, id: `guardrail:${g.id}`, tier: 1, rule: "guardrail", source: "guardrails" });
  if (i.targets.from === "goals") for (const t of i.targets.missed) items.push({ ...blank, id: `target:${t.id}`, tier: 1, rule: "target", source: "targets" });
  const listed = new Set(items.map((x) => x.id));
  for (const h of i.health) if (h.band === "bad" && !(h.because && listed.has(h.because))) items.push({ ...blank, id: `health:${h.stage}`, tier: 1, rule: "health", source: "health" });

  // Tier 2, priced: improvements (the slow-hook rule and CI's stages over the last 7 days), actions, Discover.
  const wrapped = new Set(i.discover.flatMap((r) => (r.wraps ? [r.wraps] : [])));
  const priced: Item[] = [];
  // Every time saving's minutes a week: their sum, and the sum × how sure (unknown odds, 50%), are the totals' minutes.
  const minutes: number[] = [];
  const time = (id: string, mins: number, area: string, effortHours: number, source: Source): Item => {
    minutes.push(mins);
    const v = minutesToMonth(mins, rate);
    return { ...blank, id, tier: 2, rule: "value", source, valueUsdMonth: { low: v, high: v }, confidence: UNKNOWN, expectedUsdMonth: expectedOf({ low: v, high: v }, UNKNOWN), basis: "time", effort: effortLabel(effortHours), undo: UNDO_BY_AREA[area] ?? null };
  };
  for (const h of i.hooks) {
    const budget = BUDGET_MS[h.event];
    const ms = h.runs.filter((r) => r.at >= now - WEEK && r.at <= now).map((r) => r.ms);
    const p50 = percentile(ms, 0.5), p95 = percentile(ms, 0.95);
    if (budget === undefined || p50 === null || p95! <= budget || ms.length < 5) continue;
    const id = `slow-hook-${h.name}`;
    if (!wrapped.has(id)) priced.push(time(id, Math.round((ms.length * Math.max(0, p50 - budget / 2)) / MIN), "hook", 2, "improvements"));
  }
  for (const [stage, mpw] of Object.entries(ciWindow(i.ci, now - WEEK, now).stages)) {
    const m = Math.round(mpw * 10) / 10;
    if (m >= 5 && stage !== "other" && !wrapped.has(`ci-${stage}`)) priced.push(time(`ci-${stage}`, Math.round(m / 3), "flow", 2, "improvements"));
  }
  for (const x of i.improvements) if (!wrapped.has(x.id)) priced.push(time(x.id, x.minutesPerWeek, x.area, x.effortHours, "improvements"));
  const unpriced: Item[] = [];
  for (const a of i.actions) {
    const base = { ...blank, id: a.id, tier: 2 as const, rule: "value", source: "actions" as const, confidence: a.confidence, effort: effortLabel(a.effortHours), undo: a.undo };
    if (a.usdPerWeek) {
      const v = { low: weekToMonth(a.usdPerWeek.low), high: weekToMonth(a.usdPerWeek.high) };
      priced.push({ ...base, valueUsdMonth: v, expectedUsdMonth: expectedOf(v, a.confidence), basis: "tokens" });
    } else unpriced.push({ ...base, rule: "unpriced", unpriced: true });
  }
  for (const r of i.discover) {
    if (r.kind === "keep") continue;
    const base = { ...blank, id: r.id, tier: 2 as const, rule: "value", source: "discover" as const, confidence: GRADE[r.grade], effort: r.effort, undo: r.undo };
    if ((r.kind === "switch" || r.kind === "reconsider") && r.valueMonthly !== null) {
      const v = { low: r.valueMonthly, high: r.valueMonthly };
      priced.push({ ...base, valueUsdMonth: v, expectedUsdMonth: expectedOf(v, base.confidence), basis: "tokens" });
    } else unpriced.push({ ...base, rule: "unpriced", unpriced: true });
  }
  for (const t of i.trials) if (t.ready) unpriced.push({ ...blank, id: `trial:${t.id}`, tier: 2, rule: "unpriced", source: "trials", unpriced: true });
  if (i.targets.from === "defaults") for (const t of i.targets.missed) unpriced.push({ ...blank, id: `target:${t.id}`, tier: 2, rule: "unpriced", source: "targets", band: t.band, unpriced: true });
  for (const f of i.flags) unpriced.push({ ...blank, id: f.id, tier: 2, rule: "unpriced", source: f.source, band: f.band, unpriced: true });

  const order = (x: Item) => SOURCES.indexOf(x.source);
  const bandRank = (x: Item) => (x.band === "bad" ? 0 : x.band === "warn" ? 1 : 2);
  priced.sort((a, b) => b.expectedUsdMonth! - a.expectedUsdMonth! || a.id.localeCompare(b.id));
  unpriced.sort((a, b) => bandRank(a) - bandRank(b) || (b.confidence ?? UNKNOWN) - (a.confidence ?? UNKNOWN) || order(a) - order(b));
  // Your prompts can move to one product: of the switches with a value, the largest expected one (the first by name when equal) is what you could gain.
  const moves = priced.filter((x) => x.id.startsWith("switch:"));
  const gain = Math.max(...moves.map((x) => x.expectedUsdMonth!));
  const move = moves.filter((x) => x.expectedUsdMonth === gain).map((x) => x.id).sort()[0];
  for (const x of moves) if (x.id !== move) x.insteadOf = move!;
  const gained = priced.filter((x) => !x.insteadOf);
  const all = [...items, ...priced, ...unpriced];
  const sum = (xs: Item[]) => xs.reduce((n, x) => n + x.expectedUsdMonth!, 0);
  const keep = i.discover.filter((r) => r.kind === "keep").map((r) => ({ id: r.id, valueUsdMonth: r.valueMonthly, grade: r.grade, expectedUsdMonth: Math.round(r.valueMonthly! * GRADE[r.grade]) }))[0] ?? null;
  // Also flagged: the worst banded unpriced items that aren't among the top 5, one per page, at most 3.
  const pages = new Set<string>();
  const flagged = all.slice(5).filter((x) => x.band && x.unpriced).filter((x) => {
    const page = i.flags.find((f) => f.id === x.id)?.page ?? x.id;
    return pages.has(page) ? false : !!pages.add(page);
  }).slice(0, 3).map((x) => x.id);
  return {
    items: all,
    totals: { critical: items.length, priced: priced.length, expectedUsdMonth: sum(gained), timeUsd: sum(gained.filter((x) => x.basis === "time")), tokenUsd: sum(gained.filter((x) => x.basis === "tokens")), unpriced: unpriced.length, minutesPerWeek: minutes.reduce((n, m) => n + m, 0), expectedMinutesPerWeek: Math.round(minutes.reduce((n, m) => n + m * UNKNOWN, 0)) },
    keep,
    flagged,
    /** What the tabs flag but can't rank: a running trial, by its day. */
    notRanked: i.trials.filter((t) => !t.ready && t.verdict === undefined).map((t) => `${t.tool}: day ${Math.floor((now - t.startedAt) / DAY) + 1} of ${t.days}`),
  };
}

/** The release tags on main's first-parent line, oldest first, each with its step and the files it changed since the release before it. */
export function deploys(s: Scenario) {
  const names = new Set(releaseTags(s));
  const tree = trees(s);
  const out: { tag: string; step: Step; files: string[] }[] = [];
  let prev: Step | undefined;
  for (const st of firstParents(s)) {
    const name = typeof st.tag === "string" ? st.tag : st.tag?.name;
    if (name === undefined || !names.has(name)) continue;
    out.push({ tag: name, step: st, files: prev ? Object.keys(changes(tree.get(prev.id)!, tree.get(st.id)!)).sort() : [] });
    prev = st;
  }
  return out;
}

/** First-parent commits whose time is in (from, to]. */
export const commitsIn = (s: Scenario, from: number, to: number) => firstParents(s).filter((c) => c.at > from && c.at <= to).length;

/** git's A..B on main's first-parent line: the commits after step `a` up to step `b`. */
export function rangeCommits(s: Scenario, a: string, b: string): Step[] {
  const line = firstParents(s);
  return line.slice(line.findIndex((c) => c.id === a) + 1, line.findIndex((c) => c.id === b) + 1);
}

/** The newest coverage report's line rate per file, and the project's. */
export function lineRates(s: Scenario) {
  const lcov = s.steps.flatMap((st) => st.reports ?? []).filter((r) => r.kind === "lcov").at(-1);
  if (!lcov || lcov.kind !== "lcov") return { files: {}, total: null };
  const files = Object.fromEntries(lcov.files.map((f) => [f.file, f.hit / f.lines]));
  const lines = lcov.files.reduce((n, f) => n + f.lines, 0);
  return { files: files as Record<string, number>, total: lcov.files.reduce((n, f) => n + f.hit, 0) / lines };
}

/** A deploy's changed lines covered, estimated from each touched file's line rate in the newest report. */
export function changedCovered(changed: Record<string, number>, rates: Record<string, number>): number {
  const lines = Object.values(changed).reduce((n, x) => n + x, 0);
  return Object.entries(changed).reduce((n, [f, x]) => n + x * rates[f]!, 0) / lines;
}
