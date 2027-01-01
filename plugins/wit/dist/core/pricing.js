/**
 * The price book: estimated cost of model usage from list prices per million tokens, for every
 * vendor Wit reads (Anthropic, OpenAI, Google). An estimate: subscriptions, partner clouds and
 * discounts change what is actually paid. A model with no entry of its own is priced as its nearest
 * family and marked approximate (≈); one too far from any family has no price, and its tokens are
 * counted apart, never as $0. `~/.claude/wit/prices.json` adds or overrides prices.
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { witHome } from "./paths.js";

                        
                
                 
                    
                                       
                     
                                                                                    
                       
 

/** Anthropic: cache reads at a tenth of input, 5-minute writes at 1.25×, 1-hour writes at 2×. */
const p = (input        , output        , cacheRead = input * 0.1)        => ({ input, output, cacheRead, cacheWrite: input * 1.25, cacheWrite1h: input * 2 });
/** OpenAI and Google: cached input is cheaper, and writing the cache costs nothing extra. */
const q = (input        , output        , cacheRead        )        => ({ input, output, cacheRead, cacheWrite: input, cacheWrite1h: input });

/**
 * Model id → price. A model matches an entry it starts with, unless what follows is a newer version
 * (a digit, a dot, or a hyphen and a one- or two-digit minor): gpt-5-codex and gpt-5-2025-08-07 are
 * gpt-5, gpt-5.6 isn't, and claude-opus-4-9 isn't claude-opus-4. The first match wins, so more
 * specific entries come first, and every minor with a list price has an entry of its own.
 */
export const PRICES                    = [
  ["claude-fable-5-2", p(8, 40, 0.2)],
  ["claude-mythos-5-2", p(8, 40, 0.2)],
  ["claude-fable-5-1", p(10, 50, 0.25)],
  ["claude-mythos-5-1", p(10, 50, 0.25)],
  ["claude-fable-5", p(10, 50)],
  ["claude-mythos-5", p(10, 50)],
  ["claude-opus-5-6", p(4, 20, 0.2)],
  ["claude-opus-5-5", p(4, 20, 0.2)],
  ["claude-opus-5", p(5, 25)],
  ["claude-opus-4-8", p(5, 25)],
  ["claude-opus-4-7", p(5, 25)],
  ["claude-opus-4-6", p(5, 25)],
  ["claude-opus-4-5", p(5, 25)],
  ["claude-opus-4-1", p(15, 75)],
  ["claude-opus-4", p(15, 75)],
  ["claude-3-opus", p(15, 75)],
  ["claude-sonnet-5-6", p(2, 10, 0.1)],
  ["claude-sonnet-5-5", p(2, 10, 0.1)],
  ["claude-sonnet-5", p(2, 10)],
  ["claude-sonnet-4-6", p(3, 15)],
  ["claude-sonnet-4-5", p(3, 15)],
  ["claude-sonnet-4", p(3, 15)],
  ["claude-3-7-sonnet", p(3, 15)],
  ["claude-3-5-sonnet", p(3, 15)],
  ["claude-haiku-5-5", p(0.1, 0.5, 0.01)],
  ["claude-haiku-4-5", p(1, 5)],
  ["claude-3-5-haiku", p(0.8, 4)],
  ["claude-3-haiku", p(0.25, 1.25)],
  ["gpt-5.2-pro", q(21, 168, 21)],
  ["gpt-5.2", q(1.75, 14, 0.175)],
  ["gpt-5.1-codex-mini", q(0.25, 2, 0.025)],
  ["gpt-5.1", q(1.25, 10, 0.125)],
  ["gpt-5-mini", q(0.25, 2, 0.025)],
  ["gpt-5-nano", q(0.05, 0.4, 0.005)],
  ["gpt-5-pro", q(15, 120, 15)],
  ["gpt-5", q(1.25, 10, 0.125)],
  ["gpt-4.1-mini", q(0.4, 1.6, 0.1)],
  ["gpt-4.1-nano", q(0.1, 0.4, 0.025)],
  ["gpt-4.1", q(2, 8, 0.5)],
  ["gpt-4o-mini", q(0.15, 0.6, 0.075)],
  ["gpt-4o", q(2.5, 10, 1.25)],
  ["o4-mini", q(1.1, 4.4, 0.275)],
  ["o3-pro", q(20, 80, 20)],
  ["o3-mini", q(1.1, 4.4, 0.55)],
  ["o3", q(2, 8, 0.5)],
  ["o1-mini", q(1.1, 4.4, 0.55)],
  ["o1", q(15, 60, 7.5)],
  ["codex-mini", q(1.5, 6, 0.375)],
  ["gemini-3-pro", q(2, 12, 0.2)],
  ["gemini-3-flash", q(0.5, 3, 0.05)],
  ["gemini-2.5-pro", q(1.25, 10, 0.125)],
  ["gemini-2.5-flash-lite", q(0.1, 0.4, 0.01)],
  ["gemini-2.5-flash", q(0.3, 2.5, 0.03)],
  ["gemini-2.0-flash", q(0.1, 0.4, 0.025)],
];

/** Each Claude family's latest listed model: what an unlisted model of it, and its tier on the ladder, is priced as. */
const LATEST = { haiku: "claude-haiku-5-5", sonnet: "claude-sonnet-5-6", opus: "claude-opus-5-6", fable: "claude-fable-5-2" };
/** A model with no entry of its own → the entry its family is priced as, usually the family's latest. */
const FAMILY                     = [
  [/fable|mythos/, LATEST.fable],
  [/opus/, LATEST.opus],
  [/sonnet/, LATEST.sonnet],
  [/haiku/, LATEST.haiku],
  [/^gpt-5.*mini/, "gpt-5-mini"],
  [/^gpt-5.*nano/, "gpt-5-nano"],
  [/^gpt-5|codex/, "gpt-5.2"],
  [/^o\d.*mini/, "o4-mini"],
  [/^o\d/, "o3"],
  [/gemini.*flash-lite/, "gemini-2.5-flash-lite"],
  [/gemini.*flash/, "gemini-3-flash"],
  [/gemini.*pro/, "gemini-3-pro"],
];
const LIST = new Map(PRICES);

/** What a model is priced as: its own entry, or its family's (approximate). */
                        
               
                                    
             
                  
 

/**
 * Lower case, without a partner cloud's or gateway's prefix (a region and `anthropic.`, as in
 * us.anthropic. and us-gov.anthropic.; models/, openai/, anthropic/).
 */
const normal = (model                           ) =>
  String(model ?? "")
    .toLowerCase()
    .replace(/^(?:models\/|openai\/|anthropic\/|(?:[a-z]+(?:-[a-z]+)*\.)?anthropic\.)/, "");
/**
 * What follows an entry when the id is a newer version of it: a digit, a dot, or, after an entry
 * that ends in its own version number, a hyphen and a one- or two-digit minor (-9, -10-20270101, -9[1m]).
 * A date (-20250514, -2025-08-07, -05-06, @20250514), a size (-70b) and a minor of zero (-0) are not newer.
 */
const NEWER = /^[.\d]/, MINOR = /^-[1-9]\d?(?![\da-z])/, VERSIONED = /\d$/;
/** Whether a model id is this entry or a release of it, not a newer version. */
const fits = (model        , entry        ) => {
  if (!model.startsWith(entry)) return false;
  const rest = model.slice(entry.length);
  return !NEWER.test(rest) && !(VERSIONED.test(entry) && MINOR.test(rest));
};

/**
 * The prices in a prices.json: { "<model>": { input, output, cacheRead?, cacheWrite?, cacheWrite1h? } }
 * in dollars per million tokens. Input and output are required; cache prices left out follow
 * Anthropic's multiples. Anything else is ignored.
 */
export function parsePrices(doc         )                    {
  if (!doc || typeof doc !== "object" || Array.isArray(doc)) return [];
  const rate = (v         ) => (typeof v === "number" && Number.isFinite(v) && v >= 0 ? v : null);
  return Object.entries(doc                                                  ).flatMap(([model, e])                    => {
    const input = rate(e?.input), output = rate(e?.output);
    if (!model || input === null || output === null) return [];
    const base = p(input, output);
    return [[model, { input, output, cacheRead: rate(e .cacheRead) ?? base.cacheRead, cacheWrite: rate(e .cacheWrite) ?? base.cacheWrite, cacheWrite1h: rate(e .cacheWrite1h) ?? base.cacheWrite1h }]];
  });
}

let own                           = null;
/**
 * The prices to add before the list: `extra` when given (tests), else prices.json in Wit's data
 * home, read again on the next quote. A missing or broken file adds nothing.
 */
export function usePrices(extra                    )       {
  own = extra ? extra.map(([m, price])                  => [normal(m), price]).sort((a, b) => b[0].length - a[0].length) : null;
}
function overrides()                    {
  if (own) return own;
  let doc          = null;
  try {
    doc = JSON.parse(readFileSync(join(witHome(), "prices.json"), "utf8"));
  } catch {
    /* none */
  }
  usePrices(parsePrices(doc));
  return own ;
}

/** What a model is priced as, or null when it has no price (unknown, or synthetic). */
export function quote(model                           )               {
  const m = normal(model);
  if (!m || m === "<synthetic>") return null;
  for (const list of [overrides(), PRICES]) for (const [entry, price] of list) if (fits(m, entry)) return { price, as: entry, approx: false };
  for (const [re, entry] of FAMILY) if (re.test(m)) return { price: LIST.get(entry) , as: entry, approx: true };
  return null;
}

export function priceOf(model                           )               {
  return quote(model)?.price ?? null;
}

export const isPriced = (model                           )          => quote(model) !== null;

                                                                                                                          

/**
 * Dollars for many replies, honestly: `approx` when any was priced as its family, and the tokens of
 * replies with no price counted apart in `unpriced` rather than as $0.
 */
export function priceTotal(rows                                                            )                                                     {
  let usd = 0, approx = false, unpriced = 0;
  for (const r of rows) {
    const q = quote(r.model);
    if (!q) unpriced += r.tokensIn + r.tokensOut + r.tokensCached;
    else {
      usd += costOf(r.model, r);
      approx ||= q.approx;
    }
  }
  return { usd, approx, unpriced };
}

/**
 * Dollars for many replies as a figure to show: `priceTotal`, with no dollars at all (null) when
 * none of the replies has a price, so usage that is only unpriced never reads as $0.
 */
export function dollarsOf(rows                                  )                                                            {
  const total = priceTotal(rows);
  return { ...total, usd: rows.some((r) => isPriced(r.model)) ? total.usd : null };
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
 * What the same tokens would have cost on a tier. On `from`'s own tier, what they did cost; else on
 * that family's model of the same generation when it has a list price (Opus 5.5 → Sonnet 5.5), else
 * on that generation's entry (Fable 5.2 → Sonnet 5), else on the family's latest.
 */
export function costAt(t                                                                                                             , tier      , from                )         {
  if (tierOf(from) === tier) return costOf(from, t);
  const family = TIERS[tier - 1] ;
  const same = normal(from).replace(/fable|mythos|opus|sonnet|haiku/, family);
  const listed = PRICES.find(([prefix]) => same.startsWith(prefix));
  if (!listed || !listed[0].includes(family)) return costOf(LATEST[family], t);
  return costOf(quote(same) .approx ? listed[0] : same, t);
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
