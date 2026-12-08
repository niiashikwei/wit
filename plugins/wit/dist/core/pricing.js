/**
 * Estimated cost of model usage, from Anthropic's first-party list prices per million tokens.
 * An estimate: subscriptions, partner clouds and discounts change what is actually paid.
 */

                        
                
                 
                    
                                       
                     
                                                                                    
                       
 

const p = (input        , output        , cacheRead = input * 0.1)        => ({ input, output, cacheRead, cacheWrite: input * 1.25, cacheWrite1h: input * 2 });

/** Model id prefix → price; the first match wins, so more specific prefixes come first. */
export const PRICES                    = [
  ["claude-fable-5-2", p(8, 40, 0.2)],
  ["claude-mythos-5-2", p(8, 40, 0.2)],
  ["claude-fable-5", p(10, 50)],
  ["claude-mythos-5", p(10, 50)],
  ["claude-opus-5-5", p(4, 20, 0.2)],
  ["claude-opus-5", p(5, 25)],
  ["claude-opus-4-8", p(5, 25)],
  ["claude-opus-4-7", p(5, 25)],
  ["claude-opus-4-6", p(5, 25)],
  ["claude-opus-4-5", p(5, 25)],
  ["claude-opus-4", p(15, 75)],
  ["claude-3-opus", p(15, 75)],
  ["claude-sonnet-5-5", p(2, 10, 0.1)],
  ["claude-sonnet-5", p(2, 10)],
  ["claude-sonnet-4", p(3, 15)],
  ["claude-3-7-sonnet", p(3, 15)],
  ["claude-3-5-sonnet", p(3, 15)],
  ["claude-haiku-5-5", p(0.1, 0.5, 0.01)],
  ["claude-haiku-4-5", p(1, 5)],
  ["claude-3-5-haiku", p(0.8, 4)],
  ["claude-3-haiku", p(0.25, 1.25)],
];

/** A family's price when the exact model is unknown: opus, sonnet, haiku, fable. */
const FAMILY                    = [
  [/fable|mythos/, p(8, 40, 0.2)],
  [/opus/, p(5, 25)],
  [/sonnet/, p(3, 15)],
  [/haiku/, p(1, 5)],
];

export function priceOf(model                           )               {
  const m = String(model ?? "").toLowerCase().replace(/^(anthropic\.|us\.anthropic\.|eu\.anthropic\.)/, "");
  if (!m || m === "<synthetic>") return null;
  for (const [prefix, price] of PRICES) if (m.startsWith(prefix)) return price;
  for (const [re, price] of FAMILY) if (re.test(m)) return price;
  return null;
}

/**
 * Dollars for one reply's tokens. `tokensIn` includes cache writes (`tokensWrite`), which are
 * priced at the write rate (`tokensWrite1h` of them at the 1-hour rate); cached reads at the read rate.
 */
export function costOf(
  model                           ,
  t                                                                                                             ,
)         {
  const price = priceOf(model);
  if (!price) return 0;
  const write = Math.min(t.tokensWrite ?? 0, t.tokensIn);
  const long = Math.min(t.tokensWrite1h ?? 0, write);
  return ((t.tokensIn - write) * price.input + (write - long) * price.cacheWrite + long * price.cacheWrite1h + t.tokensOut * price.output + t.tokensCached * price.cacheRead) / 1e6;
}

/** The model ladder, weakest to strongest: Haiku 1, Sonnet 2, Opus 3, Fable 4. */
export const TIERS = ["haiku", "sonnet", "opus", "fable"]         ;
                                 
export const TIER_NAME                       = { 1: "Haiku", 2: "Sonnet", 3: "Opus", 4: "Fable" };
/** What each tier is priced at when a reply is costed "as if" on it: the current model of the family. */
const TIER_MODEL                       = { 1: "claude-haiku-4-5", 2: "claude-sonnet-4", 3: "claude-opus-5", 4: "claude-fable-5" };

/** A model's tier on the ladder, from the same family names as the prices; null when unknown. */
export function tierOf(model                           )              {
  const m = String(model ?? "").toLowerCase();
  if (/fable|mythos/.test(m)) return 4;
  if (/opus/.test(m)) return 3;
  if (/sonnet/.test(m)) return 2;
  if (/haiku/.test(m)) return 1;
  return null;
}

/** The next tier down, or null on the bottom rung (or an unknown model). */
export function cheaperAlt(model                           )              {
  const t = tierOf(model);
  return t && t > 1 ? ((t - 1)        ) : null;
}

/**
 * What the same tokens would have cost on a tier: on that family's model of the same generation
 * as `from` when it has a list price (Opus 5.5 → Sonnet 5.5), else on the family's default.
 */
export function costAt(t                                                                                                             , tier      , from                )         {
  const family = TIERS[tier - 1] ;
  const same = String(from ?? "").toLowerCase().replace(/fable|mythos|opus|sonnet|haiku/, family);
  const listed = PRICES.find(([prefix]) => same.startsWith(prefix));
  return costOf(listed && listed[0].includes(family) ? same : TIER_MODEL[tier], t);
}

/** "claude-opus-5-5" → "Opus 5.5"; the id itself when it isn't a Claude family. */
export function modelName(model                           )         {
  const m = String(model ?? "").toLowerCase().match(/(opus|sonnet|haiku|fable|mythos)-(\d+)(?:-(\d{1,2})(?!\d))?/);
  if (!m) return model ? String(model) : "unknown";
  return `${m[1] [0] .toUpperCase()}${m[1] .slice(1)} ${m[2]}${m[3] ? `.${m[3]}` : ""}`;
}

/**
 * What moving the same work to a tier would save, as a range. The high end is a new session on that
 * model (its cache builds up as this one's did); the low end switches mid-session, which re-sends
 * the context (`context`, the largest one reply read) once as a cache write on the new model.
 * Never below zero; null when either model has no price.
 */
export function savingRange(
  t                                                                                                                               ,
  tier      ,
  from                           ,
)                                       {
  if (!priceOf(from)) return null;
  const high = Math.max(0, costOf(from, t) - costAt(t, tier, from));
  const rebuild = costAt({ tokensIn: t.context ?? 0, tokensOut: 0, tokensCached: 0, tokensWrite: t.context ?? 0, tokensWrite1h: t.context ?? 0 }, tier, from);
  return { low: Math.max(0, high - rebuild), high };
}
