/**
 * What Wit itself spends (BUD-1..4): the Coach's judge, the SOLID judge, benchmark runs and Scan's
 * requests, each recorded in Wit's data home as it happens, and a budget over a rolling period
 * when you set one. At 80% it warns; when over, it blocks benchmark runs (the only spend Wit starts
 * in bulk). The judges run only when you ask, so they are counted, not blocked.
 */
import { appendFileSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { witHome } from "./paths.ts";

/** Each period's length in days: rolling, so time zones and calendar months don't matter. */
export const PERIODS = { day: 1, week: 7, month: 30, year: 365 } as const;
export type Period = keyof typeof PERIODS;
export const WARN_SHARE = 0.8;
const DAY = 86_400_000;

export interface Budget {
  /** Dollars. */
  amount: number;
  period: Period;
}

export const PARTS = [
  { id: "judge", label: "The Coach's judge", unit: "prompt" },
  { id: "solid", label: "The SOLID judge", unit: "task" },
  { id: "bench", label: "Benchmark runs", unit: "run" },
  { id: "scan", label: "Scans of the public registries", unit: "request" },
  { id: "reads", label: "Wit's tool results read in your sessions (estimate)", unit: "result" },
] as const;
export type Part = (typeof PARTS)[number]["id"];

export interface Spend {
  at: number;
  part: Part;
  /** Dollars; null when it had no known price (never counted as $0). */
  usd: number | null;
  /** How many of the part's unit (requests for a scan). */
  count: number;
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
      return typeof s.at === "number" && PARTS.some((p) => p.id === s.part) ? [{ at: s.at, part: s.part, usd: typeof s.usd === "number" ? s.usd : null, count: Number(s.count) || 1 }] : [];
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
