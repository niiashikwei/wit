/**
 * Wit's own tool results read in your sessions (BUD-6): each call of a Wit MCP tool puts its result
 * into the conversation, which the model then reads. Estimated at about 4 characters a token, priced
 * at the input price of the model that read it; unpriced when that model has no price.
 */
import type { DatabaseSync } from "node:sqlite";
import type { InjectPrice, Spend } from "../core/budget.ts";
import { costOf, isPriced, priceOf } from "../core/pricing.ts";

/** Wit's tools as Claude Code names them: through the plugin, or a server added as `wit`. */
const WIT_TOOL = /^mcp__(plugin_wit_wit|wit)__wit_/;

export function witReads(db: DatabaseSync, from: number, to: number): Spend[] {
  const rows = db
    .prepare("select session, started_at as at, name, chars from runs where kind = 'tool' and name like 'mcp\\_\\_%' escape '\\' and started_at >= ? and started_at <= ? and chars is not null order by started_at")
    .all(from, to) as { session: string; at: number; name: string; chars: number }[];
  const reader = db.prepare("select model from usage where session = ? and at >= ? and model is not null order by at limit 1");
  return rows
    .filter((r) => WIT_TOOL.test(r.name))
    .map((r) => {
      const model = (reader.get(r.session, r.at) as { model: string } | undefined)?.model ?? null;
      const tokensIn = Math.round(r.chars / 4);
      return { at: r.at, part: "reads" as const, usd: model && isPriced(model) ? costOf(model, { tokensIn, tokensOut: 0, tokensCached: 0 }) : null, count: 1, tokens: tokensIn, est: true };
    });
}

/**
 * The model to price Wit's hook injections at (BUD-12): the one with the most tokens in the range
 * among those that have a price, and its input price; null when there is no such usage.
 */
export function mostUsedModel(db: DatabaseSync, from: number, to: number): InjectPrice | null {
  const rows = db
    .prepare("select model from usage where at >= ? and at <= ? and model is not null group by model order by sum(tokens_in + tokens_out + tokens_cached) desc")
    .all(from, to) as { model: string }[];
  for (const { model } of rows) {
    const price = priceOf(model);
    if (price) return { model, usdPerMTok: price.input };
  }
  return null;
}
