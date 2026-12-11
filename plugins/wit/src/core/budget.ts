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
/** The rolling windows Wit's own tokens are shown over (BUD-9): the last hour, day and 30 days. */
export const WINDOWS = { hour: HOUR, day: DAY, month: 30 * DAY } as const;

export interface Budget {
  /** Dollars. */
  amount: number;
  period: Period;
}

export const PARTS = [
  { id: "judge", label: "The Coach's judge", short: "Judged (Coach)", unit: "prompt" },
  { id: "solid", label: "The SOLID judge", short: "Judged (SOLID)", unit: "task" },
  { id: "bench", label: "Benchmark runs", short: "Benchmarks", unit: "run" },
  { id: "scan", label: "Scans of the public registries", short: "Scans", unit: "request" },
  { id: "reads", label: "Wit's tool results read in your sessions (estimate)", short: "Read (tool results)", unit: "result" },
  { id: "inject", label: "Context Wit's hooks added to your sessions (estimate)", short: "Injected (hooks)", unit: "injection" },
] as const;
export type Part = (typeof PARTS)[number]["id"];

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
      return [{ at: s.at, part: s.part, usd, count: Number(s.count) || 1, tokens: known ? s.tokens : tokensFromUsd(s.part, usd), est: known ? s.est === true : true }];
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
 * Wit's own tokens (BUD-9) over the rolling last hour, day and 30 days ending `now` (each from
 * now − its span to now, both ends in), by part, with dollars (unpriced apart, never $0) and whether
 * any of it is an estimate. `since` is the oldest line, so a short history reads as one. A hook
 * injection has no price of its own (a hook isn't told the model): with `inject` it is priced as an
 * estimate at that model's input price (BUD-12, `usdEst`), without it it stays unpriced. Pure: the
 * same lines, price and moment give the same answer.
 */
export function overhead(now: number, spend: Spend[] = readSpend(), reads: Spend[] = [], inject: InjectPrice | null = null) {
  const all = [...spend, ...reads].map((s) => ({ ...s, ...tokensOf(s) })).map((s) => (s.part === "inject" && s.usd === null && inject ? { ...s, usd: (s.tokens * inject.usdPerMTok) / 1e6, usdEst: true } : { ...s, usdEst: false }));
  const window = (span: number) => {
    const from = now - span;
    const mine = all.filter((s) => s.at >= from && s.at <= now);
    const parts = PARTS.map((p) => {
      const xs = mine.filter((s) => s.part === p.id);
      return {
        part: p.id,
        label: p.short,
        count: xs.reduce((n, s) => n + s.count, 0),
        tokens: xs.reduce((n, s) => n + s.tokens, 0),
        usd: xs.reduce((n, s) => n + (s.usd ?? 0), 0),
        unpriced: xs.filter((s) => s.usd === null).length,
        est: xs.some((s) => s.est),
        usdEst: xs.some((s) => s.usdEst),
      };
    });
    const sum = (k: "tokens" | "usd" | "unpriced") => parts.reduce((n, p) => n + p[k], 0);
    return { from, to: now, tokens: sum("tokens"), usd: sum("usd"), unpriced: sum("unpriced"), estimated: parts.some((p) => p.est), usdEst: parts.some((p) => p.usdEst), parts };
  };
  const month = window(WINDOWS.month);
  return {
    now,
    since: all.length ? all.reduce((n, s) => Math.min(n, s.at), Infinity) : null,
    hour: window(WINDOWS.hour),
    day: window(WINDOWS.day),
    month,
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
