/**
 * Each AI product's activity in a range: sessions, prompts, replies, tokens and cost. Cost is
 * honest: approximate (≈) when a reply was priced as its model's family, and the tokens of replies
 * with no price are counted apart, never as $0. A product that records no tokens has none (null).
 */
import type { DatabaseSync } from "node:sqlite";
import { isPriced, priceTotal } from "../core/pricing.ts";
import { PRODUCT_LABEL, type Family } from "../collect/products/port.ts";

export interface ProductActivity {
  family: Family;
  label: string;
  sessions: number;
  prompts: number;
  replies: number;
  tokens: number | null;
  cost: number | null;
  approx: boolean;
  unpriced: number;
}

export function byProduct(db: DatabaseSync, from: number, to: number): ProductActivity[] {
  const rows = db.prepare(`
    select product, session from usage where at >= :from and at <= :to
    union select product, session from prompts where at >= :from and at <= :to
    union select product, session from runs where kind = 'tool' and started_at >= :from and started_at <= :to`).all({ from, to }) as { product: Family; session: string }[];
  const out = new Map<Family, ProductActivity>();
  for (const r of rows) {
    const a = out.get(r.product) ?? { family: r.product, label: PRODUCT_LABEL[r.product] ?? r.product, sessions: 0, prompts: 0, replies: 0, tokens: null, cost: null, approx: false, unpriced: 0 };
    a.sessions++;
    out.set(r.product, a);
  }
  for (const r of db.prepare("select product, count(*) as n from prompts where at >= ? and at <= ? group by product").all(from, to) as { product: Family; n: number }[]) out.get(r.product)!.prompts = r.n;
  const usage = db.prepare("select product, model, tokens_in as tokensIn, tokens_out as tokensOut, tokens_cached as tokensCached, tokens_write as tokensWrite, tokens_write_1h as tokensWrite1h from usage where at >= ? and at <= ?").all(from, to) as unknown as ({ product: Family; model: string | null; tokensIn: number; tokensOut: number; tokensCached: number; tokensWrite: number; tokensWrite1h: number })[];
  for (const [family, a] of out) {
    const mine = usage.filter((u) => u.product === family);
    if (!mine.length) continue;
    const t = priceTotal(mine);
    a.replies = mine.length;
    a.tokens = mine.reduce((s, u) => s + u.tokensIn + u.tokensOut + u.tokensCached, 0);
    a.cost = mine.some((u) => isPriced(u.model)) ? t.usd : null;
    a.approx = t.approx;
    a.unpriced = t.unpriced;
  }
  return [...out.values()].sort((x, y) => (y.cost ?? -1) - (x.cost ?? -1) || y.sessions - x.sessions || x.family.localeCompare(y.family));
}
