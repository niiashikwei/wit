/**
 * Cost size (COACH-13): how expensive one prompt's task was, Light to Very heavy, the one scale
 * every view uses. ai-ted's cost bands, renamed so they don't clash with model fit's demand. A task
 * is sized by its cost when every model it used has a price, else by its tokens (never as $0).
 */
import { isPriced } from "../core/pricing.ts";
import type { Task } from "./tasks.ts";

export interface CostSize {
  id: string;
  label: string;
  /** In this size below this cost in dollars, or this many tokens when unpriced; null for the top size. */
  cost: number | null;
  tokens: number | null;
}

export const COST_SIZES: CostSize[] = [
  { id: "light", label: "Light", cost: 0.05, tokens: 250_000 },
  { id: "typical", label: "Typical", cost: 0.5, tokens: 1_000_000 },
  { id: "heavy", label: "Heavy", cost: 2, tokens: 5_000_000 },
  { id: "very-heavy", label: "Very heavy", cost: null, tokens: null },
];

export function costSize(t: { cost: number; tokens: number; priced: boolean }): string {
  return COST_SIZES.find((b) => b.cost === null || (t.priced ? t.cost < b.cost : t.tokens < b.tokens!))!.id;
}

/** A task's size, priced only when every model it used has a price. */
export const taskSize = (t: Pick<Task, "cost" | "tokensIn" | "tokensOut" | "tokensCached" | "models">) =>
  costSize({ cost: t.cost, tokens: t.tokensIn + t.tokensOut + t.tokensCached, priced: Object.keys(t.models).every((m) => isPriced(m)) });

/** How many tasks fall in each size. */
export const sizeCounts = (sizes: readonly string[]) => COST_SIZES.map((b) => ({ id: b.id, label: b.label, count: sizes.filter((s) => s === b.id).length }));
