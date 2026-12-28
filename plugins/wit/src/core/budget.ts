/**
 * What Wit itself spends (BUD-1..4): the Coach's judge, the SOLID judge, benchmark runs and Scan's
 * requests, each recorded in Wit's data home as it happens, and a budget over a rolling period
 * when you set one. At 80% it warns; when over, it blocks benchmark runs (the only spend Wit starts
 * in bulk). The judges run only when you ask, so they are counted, not blocked.
 */
import { appendFileSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { witHome } from "./paths.ts";
import { costOf, modelName } from "./pricing.ts";

/** Each period's length in days: rolling, so time zones and calendar months don't matter. */
export const PERIODS = { day: 1, week: 7, month: 30, year: 365 } as const;
export type Period = keyof typeof PERIODS;
export const WARN_SHARE = 0.8;
const HOUR = 3_600_000;
const DAY = 24 * HOUR;
/** The rolling windows Wit's own tokens are shown over (BUD-9): the last hour, day and 30 days. Since start is a fourth (BUD-13). */
export const WINDOWS = { hour: HOUR, day: DAY, month: 30 * DAY } as const;
/** The four windows' keys, in the order the chip and the popover show them. */
export const WINDOW_KEYS = ["hour", "day", "month", "start"] as const;

export interface Budget {
  /** Dollars. */
  amount: number;
  period: Period;
}

/**
 * Every part Wit spends on, in the order the popover's By part lists them (BUD-14): its words, its
 * unit, the mark its row carries for what of it is estimated, whether it is tagged by project
 * (BUD-16; reads are this project's by the sessions they were read in, never tagged), and for a
 * benchmark how its row names its latest line (`{date}`: the round Wit judged). `approx` says which of
 * its dollars are estimated (≈): all of them, only a line marked `est` (reads split by characters,
 * BUD-17), or none; `inputPriced` that an unpriced line is priced at the session model's input price
 * (BUD-12: a hook isn't told the model).
 */
export const PARTS = [
  { id: "reads", label: "Wit's tool results read in your sessions (counted from Claude Code's usage, ≈ where results share a turn)", short: "Read: what Wit's tools returned to Claude", unit: "result", mark: " (counted + ≈)", tagged: false, approx: "est", inputPriced: false },
  { id: "inject", label: "Context Wit's hooks added to your sessions (estimate)", short: "Context hooks injected", unit: "injection", mark: " (≈)", tagged: true, approx: "all", inputPriced: true },
  { id: "judge", label: "The Coach's judge", short: "Coach judge", unit: "prompt", mark: "", tagged: true, approx: "none", inputPriced: false },
  { id: "solid", label: "The SOLID judge", short: "SOLID judge", unit: "task", mark: "", tagged: true, approx: "none", inputPriced: false },
  { id: "bench", label: "Benchmark runs", short: "Benchmarks", unit: "run", mark: "", tagged: true, approx: "none", inputPriced: false, latest: ": Wit judging the {date} round" },
  { id: "scan", label: "Scans of the public registries", short: "Scans", unit: "request", mark: "", tagged: true, approx: "none", inputPriced: false },
] as const;
export type Part = (typeof PARTS)[number]["id"];
const PART_OF = new Map(PARTS.map((p) => [p.id as Part, p]));

export interface Spend {
  at: number;
  part: Part;
  /** Dollars; null when it had no known price (never counted as $0). */
  usd: number | null;
  /** How many of the part's unit (requests for a scan). */
  count: number;
  /** Model tokens it took (BUD-7); missing on lines written before 2.5.0, then estimated from the dollars. */
  tokens?: number;
  /** Whether `tokens` is an estimate rather than counts the model reported. */
  est?: boolean;
  /**
   * The project it was spent for (BUD-16): its slug, as `paths.slug` makes it from the project's folder.
   * Missing on lines written before 2.16, which are untagged: shown apart, never in a project's figure.
   */
  project?: string;
  /** How many unpriced lines this one stands for, when it sums several (a closed day's reads); else 1 when `usd` is null, 0 when not. */
  unpriced?: number;
}

/**
 * The part's model, for a line with no tokens: Haiku for the Coach's judge, Sonnet for the SOLID
 * judge and benchmark runs. Scans and the rest spend no model tokens of their own.
 */
const LEGACY_MODEL: Partial<Record<Part, string>> = { judge: "claude-haiku-4-5", solid: "claude-sonnet-4-5", bench: "claude-sonnet-4-5" };

/**
 * Tokens for a line that has only dollars (written before 2.5.0, or a run that reported no tokens):
 * its dollars as if all of them were input at the part's model list price, so at most the real count
 * (output costs more); 0 with no price or no model. Always an estimate.
 */
export function tokensFromUsd(part: Part, usd: number | null): number {
  const model = LEGACY_MODEL[part];
  if (!model || usd === null || !(usd > 0)) return 0;
  return Math.round((usd / costOf(model, { tokensIn: 1_000_000, tokensOut: 0, tokensCached: 0 })) * 1_000_000);
}

const budgetFile = () => join(witHome(), "budget.json");
const spendFile = () => join(witHome(), "spend.jsonl");

export function readBudget(): Budget | null {
  try {
    const b = JSON.parse(readFileSync(budgetFile(), "utf8"));
    return typeof b.amount === "number" && b.amount > 0 && b.period in PERIODS ? { amount: b.amount, period: b.period } : null;
  } catch {
    return null;
  }
}

/** Sets the budget, or clears it with null. A bad amount or period is refused, naming what's allowed. */
export function setBudget(b: { amount: unknown; period?: unknown } | null): Budget | null {
  if (b === null) {
    rmSync(budgetFile(), { force: true });
    return null;
  }
  const amount = Number(b.amount);
  const period = (b.period ?? "month") as Period;
  if (!(amount > 0) || !Number.isFinite(amount)) throw new Error("The budget is a number of dollars above 0.");
  if (!(period in PERIODS)) throw new Error(`The period is one of ${Object.keys(PERIODS).join(", ")}.`);
  mkdirSync(witHome(), { recursive: true });
  writeFileSync(budgetFile(), JSON.stringify({ amount, period }));
  return { amount, period };
}

/** Appends a spend line; `project` is the slug of the project it was for (BUD-16). */
export function recordSpend(s: Spend): void {
  mkdirSync(witHome(), { recursive: true });
  appendFileSync(spendFile(), `${JSON.stringify(s)}\n`);
}

export function readSpend(): Spend[] {
  let text = "";
  try {
    text = readFileSync(spendFile(), "utf8");
  } catch {
    return [];
  }
  return text.split("\n").flatMap((l) => {
    try {
      const s = JSON.parse(l);
      if (typeof s.at !== "number" || !PARTS.some((p) => p.id === s.part)) return [];
      const usd = typeof s.usd === "number" ? s.usd : null;
      const known = typeof s.tokens === "number" && s.tokens >= 0;
      const project = typeof s.project === "string" && s.project ? { project: s.project } : {};
      return [{ at: s.at, part: s.part, usd, count: Number(s.count) || 1, tokens: known ? s.tokens : tokensFromUsd(s.part, usd), est: known ? s.est === true : true, ...project }];
    } catch {
      return [];
    }
  });
}

/** Wit's own cost over [from, to], by part, with its tool results read in sessions (an estimate, BUD-6); unpriced spend is counted apart. */
export function selfCost(from: number, to: number, spend: Spend[] = readSpend(), reads: Spend[] = []) {
  const inRange = [...spend, ...reads].filter((s) => s.at >= from && s.at <= to);
  const parts = PARTS.map((p) => {
    const mine = inRange.filter((s) => s.part === p.id);
    return { id: p.id, label: p.label, unit: p.unit, count: mine.reduce((n, s) => n + s.count, 0), cost: mine.reduce((n, s) => n + (s.usd ?? 0), 0), unpriced: mine.filter((s) => s.usd === null).length };
  });
  return { cost: parts.reduce((n, p) => n + p.cost, 0), parts };
}

/** A spend's tokens and whether they are estimated: a line without tokens is estimated from its dollars. */
const tokensOf = (s: Spend) => (s.tokens === undefined ? { tokens: tokensFromUsd(s.part, s.usd), est: true } : { tokens: s.tokens, est: s.est === true });

/** What hook injections are priced at, as an estimate (BUD-12): a model and its input price in dollars a million tokens. */
export interface InjectPrice {
  model: string;
  usdPerMTok: number;
}

/**
 * Who a spend line counts for (BUD-16): `project`'s figures, the untagged spend kept apart (a line
 * written before tagging), or another project's (left out). Without a project every line counts.
 */
export interface CostScope {
  /** The project's slug. */
  project: string;
  /** Its first session (`min(runs, usage, prompts)`, kept across a rebuild), or null with none. */
  start: number | null;
  /** Whether Claude Code had already deleted older transcripts when Wit first saw it: then since start reads "from <date>" (BUD-15). */
  partial?: boolean;
  /** The kept closed days' totals (BUD-15): each a line at its day, all before `tailFrom`. */
  closed?: Spend[];
  /** Where the closed days end and `reads` take over for since start. */
  tailFrom?: number;
}

/** A line's unpriced count: what it says, else 1 for a line without dollars. */
const unpricedOf = (s: Spend) => s.unpriced ?? (s.usd === null ? 1 : 0);
/** Whether a line's dollars are estimated (≈), by its part's rule: injected context, and reads split between results that share a turn (BUD-17). */
const approxOf = (s: Spend) => {
  const a = PART_OF.get(s.part)!.approx;
  return a === "all" || (a === "est" && s.est === true);
};

/** A spend line with its tokens known (or estimated) and its dollars, estimated at the input price where its part takes it. */
export type PricedLine = Spend & { tokens: number; usdEst: boolean };
/** A line's tokens, and its dollars: an unpriced line of an `inputPriced` part at `inject`'s input price (BUD-12, `usdEst`), else as recorded. */
function priceLine(s: Spend, inject: InjectPrice | null): PricedLine {
  const t = { ...s, ...tokensOf(s) };
  return s.usd === null && inject && PART_OF.get(s.part)!.inputPriced ? { ...t, usd: (t.tokens * inject.usdPerMTok) / 1e6, unpriced: 0, usdEst: true } : { ...t, usdEst: false };
}

/**
 * Who the lines count for (BUD-16), each priced: `mine`, the project's (every line without a scope),
 * and `untagged`, the lines written before tagging, kept apart; another project's are left out.
 */
export function scopeSpend(spend: Spend[], scope: CostScope | null, inject: InjectPrice | null) {
  return {
    mine: spend.filter((s) => !scope || s.project === scope.project).map((s) => priceLine(s, inject)),
    untagged: scope ? spend.filter((s) => s.project === undefined).map((s) => priceLine(s, inject)) : [],
  };
}

/** One part's row in a window: its words, mark and tag, its latest line, and its figures, what of them is estimated apart. */
function partRow(p: (typeof PARTS)[number], xs: PricedLine[]) {
  const ys = xs.filter((s) => s.part === p.id);
  return {
    part: p.id,
    label: p.short,
    /** The mark its row carries for what of it is estimated, and whether it is tagged by project. */
    mark: p.mark,
    tagged: p.tagged,
    latest: "latest" in p ? p.latest : null,
    /** Its latest line in the window (a benchmark's round), or null. */
    last: ys.length ? Math.max(...ys.map((s) => s.at)) : null,
    count: ys.reduce((n, s) => n + s.count, 0),
    tokens: ys.reduce((n, s) => n + s.tokens, 0),
    usd: ys.reduce((n, s) => n + (s.usd ?? 0), 0),
    unpriced: ys.reduce((n, s) => n + unpricedOf(s), 0),
    est: ys.some((s) => s.est),
    usdEst: ys.some((s) => s.usdEst),
    /** Whether its figures include an estimate (≈): injected context, or reads split by characters. */
    approx: ys.some(approxOf),
    /** Its estimated dollars; the rest is counted. */
    estUsd: ys.filter(approxOf).reduce((n, s) => n + (s.usd ?? 0), 0),
  };
}

/** A window's lines summed: a row per part in `PARTS` order, the totals, whether any of it is estimated (≈), and the counted rest. */
export function sumParts(xs: PricedLine[]) {
  const parts = PARTS.map((p) => partRow(p, xs));
  const total = (k: "tokens" | "usd" | "unpriced" | "estUsd") => parts.reduce((n, p) => n + p[k], 0);
  const usd = total("usd");
  return { tokens: total("tokens"), usd, unpriced: total("unpriced"), estimated: parts.some((p) => p.est), usdEst: parts.some((p) => p.usdEst), approx: parts.some((p) => p.approx), estUsd: total("estUsd"), counted: usd - total("estUsd"), parts };
}

/**
 * Wit's own tokens (BUD-9) over the rolling last hour, day and 30 days ending `now` (each from
 * now − its span to now, both ends in), and since the project began (BUD-13), by part, with dollars
 * (unpriced apart, never $0), what of them is estimated, and the untagged spend in each window kept
 * apart (BUD-16). A hook injection has no price of its own (a hook isn't told the model): with
 * `inject` it is priced as an estimate at that model's input price (BUD-12, `usdEst`), without it it
 * stays unpriced. Since start sums the kept closed days and the reads from `tailFrom` on, so it never
 * reads the whole history. Pure: the same lines, price, scope and moment give the same answer.
 */
export function overhead(now: number, spend: Spend[] = readSpend(), reads: Spend[] = [], inject: InjectPrice | null = null, scope: CostScope | null = null) {
  const { mine: mineSpend, untagged } = scopeSpend(spend, scope, inject);
  const readLines = reads.map((s) => priceLine(s, inject));
  const tailFrom = scope?.tailFrom ?? -Infinity;
  const closed = (scope?.closed ?? []).map((s) => priceLine(s, inject));
  const apart = (from: number) => {
    const xs = untagged.filter((s) => s.at >= from && s.at <= now);
    return { count: xs.length, tokens: xs.reduce((n, s) => n + s.tokens, 0), usd: xs.reduce((n, s) => n + (s.usd ?? 0), 0), unpriced: xs.reduce((n, s) => n + unpricedOf(s), 0) };
  };
  const inside = (xs: PricedLine[], from: number) => xs.filter((s) => s.at >= from && s.at <= now);
  /** A window with its untagged spend apart, and what it would be if all of that was this project's (null with none). */
  const withApart = (from: number, w: ReturnType<typeof sumParts>) => {
    const untagged = apart(from);
    return { from, to: now, ...w, untagged, ifAll: untagged.count ? w.usd + untagged.usd : null };
  };
  const window = (span: number) => withApart(now - span, sumParts(inside([...mineSpend, ...readLines], now - span)));
  const month = window(WINDOWS.month);
  // Since the project's first session, or anything of its spend before it (a benchmark round first).
  const oldest = [...mineSpend, ...readLines].reduce((n, s) => Math.min(n, s.at), scope?.start ?? Infinity);
  const from = oldest === Infinity ? now : oldest;
  const start = withApart(from, sumParts([...inside(mineSpend, from), ...closed, ...inside(readLines, Math.max(from, tailFrom))]));
  const tagged = spend.filter((s) => s.project !== undefined).reduce((n, s) => Math.min(n, s.at), Infinity);
  return {
    now,
    project: scope ? scope.project : null,
    /** When the project began, and whether that is only the oldest transcript kept (BUD-15). */
    first: { at: scope?.start ?? null, partial: scope?.partial === true },
    /** When Wit began tagging spend by project (BUD-16): the oldest tagged line, or null. */
    taggedFrom: tagged === Infinity ? null : tagged,
    hour: window(WINDOWS.hour),
    day: window(WINDOWS.day),
    month,
    start,
    parts: month.parts,
    usd: month.usd,
    estimated: month.estimated,
    injectPrice: inject ? { model: inject.model, label: modelName(inject.model), usdPerMTok: inject.usdPerMTok } : null,
  };
}
export type Overhead = ReturnType<typeof overhead>;

export interface BudgetStatus extends Budget {
  days: number;
  spent: number;
  /** Below zero once over. */
  left: number;
  share: number;
  warn: boolean;
  over: boolean;
}

/** What the budget has left over its own rolling period; null when no budget is set. */
export function budgetStatus(now: number, b: Budget | null = readBudget(), spend?: Spend[]): BudgetStatus | null {
  if (!b) return null;
  const days = PERIODS[b.period];
  const spent = selfCost(now - days * DAY, now, spend).cost;
  const share = spent / b.amount;
  return { ...b, days, spent, left: b.amount - spent, share, warn: share >= WARN_SHARE, over: spent >= b.amount };
}

/** Whether a spend of about `estimate` dollars fits (no budget: always); the reason when not. */
export function fits(estimate: number | null, status: BudgetStatus | null): string | null {
  if (!status) return null;
  const money = (n: number) => `$${n.toFixed(2)}`;
  if (status.left <= 0) return `Wit's budget (${money(status.amount)} a ${status.period}) has nothing left.`;
  if (estimate !== null && estimate > status.left) return `it would likely cost about ${money(estimate)}, and Wit's budget has ${money(status.left)} left.`;
  return null;
}
