/**
 * Each AI product's activity in a range: sessions, prompts, replies, tokens and cost. Cost is
 * honest: approximate (≈) when a reply was priced as its model's family, and the tokens of replies
 * with no price are counted apart, never as $0. A product that records no tokens has none (null).
 */
                                                
import { isPriced, priceTotal } from "../core/pricing.js";
import { PRODUCT_LABEL,             } from "../collect/products/port.js";

                                  
                 
                
                   
                  
                  
                        
                      
                  
                   
 

export function byProduct(db              , from        , to        )                    {
  const rows = db.prepare(`
    select product, session from usage where at >= :from and at <= :to
    union select product, session from prompts where at >= :from and at <= :to
    union select product, session from runs where kind = 'tool' and started_at >= :from and started_at <= :to`).all({ from, to })                                          ;
  const out = new Map                         ();
  for (const r of rows) {
    const a = out.get(r.product) ?? { family: r.product, label: PRODUCT_LABEL[r.product] ?? r.product, sessions: 0, prompts: 0, replies: 0, tokens: null, cost: null, approx: false, unpriced: 0 };
    a.sessions++;
    out.set(r.product, a);
  }
  for (const r of db.prepare("select product, count(*) as n from prompts where at >= ? and at <= ? group by product").all(from, to)                                    ) out.get(r.product) .prompts = r.n;
  const usage = db.prepare("select product, model, tokens_in as tokensIn, tokens_out as tokensOut, tokens_cached as tokensCached, tokens_write as tokensWrite, tokens_write_1h as tokensWrite1h from usage where at >= ? and at <= ?").all(from, to)                                                                                                                                                                   ;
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
