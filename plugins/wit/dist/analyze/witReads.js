/**
 * Wit's own tool results read in your sessions (BUD-6, BUD-17), counted from Claude Code's usage.
 * Each call of a Wit MCP tool puts its result into the conversation, which the model reads on the
 * next turn and on every turn after it until the context is compacted:
 * - a result alone in its turn: its tokens are the turn's input growth (what the turn read beyond the
 *   one before it, less that turn's own reply), priced as a cache write at the reading model's price;
 * - results that share a turn: the growth is split between them by their characters, marked ≈;
 * - every later turn of the same conversation (a subagent's is its own) reads them again from the
 *   cache, priced as cache reads, until a compaction (after it, a summary that carries a result on
 *   is Claude Code's, not Wit's);
 * - without a turn to measure (no usage before it, or no growth) a result is about 4 characters a
 *   token, ≈. A model with no price leaves its dollars unpriced, never $0.
 * Each line is dated by the turn that read it, so a window holds what was read in it.
 *
 * `sumDays` sums them by closed day; keptDays.ts keeps those days (BUD-15).
 */
                                                
                                                            
import { priceOf } from "../core/pricing.js";

const DAY = 86_400_000;
/** Wit's tools as Claude Code names them: through the plugin, or a server added as `wit`. */
const WIT_TOOL = /^mcp__(plugin_wit_wit|wit)__wit_/;
const WIT_LIKE = "(name like 'mcp\\_\\_plugin\\_wit\\_wit\\_\\_wit\\_%' escape '\\' or name like 'mcp\\_\\_wit\\_\\_wit\\_%' escape '\\')";

                                                                                          
                                                          
/** A result in the context: its tokens, whether they are estimated, and when it arrived. */
                                             

/** The UTC day a moment falls in, as the moment it starts. */
export const dayOf = (t        ) => Math.floor(t / DAY) * DAY;

/** One conversation's reads: its turns in order, its tool results, and its compactions. */
function chainReads(turns        , results          , compactions          , from        , to        )          {
  const out          = [];
  let live         = [];
  let r = 0;
  let c = 0;
  for (let i = 0; i < turns.length; i++) {
    const turn = turns[i] ;
    // A compaction before this turn: what was read before it is no longer re-read.
    while (c < compactions.length && compactions[c]  < turn.at) {
      live = [];
      c++;
    }
    const price = priceOf(turn.model);
    const inWindow = turn.at >= from && turn.at <= to;
    // Every result already in the context is read again, from the cache.
    for (const est of [false, true]) {
      const tokens = live.filter((l) => l.est === est).reduce((n, l) => n + l.tokens, 0);
      if (tokens && inWindow) out.push({ at: turn.at, part: "reads", usd: price ? (tokens * price.cacheRead) / 1e6 : null, count: 0, tokens, est, unpriced: 0 });
    }
    // The results this turn reads first: those after the turn before it.
    const mine           = [];
    while (r < results.length && results[r] .at < turn.at) {
      if (i > 0 && results[r] .at >= turns[i - 1] .at) mine.push(results[r] );
      r++;
    }
    const wit = mine.filter((m) => WIT_TOOL.test(m.name));
    if (!wit.length) continue;
    // Results are only taken after a turn (i > 0), so there is always one before.
    const before = turns[i - 1] ;
    const growth = turn.ctx - before.ctx - before.out;
    const chars = mine.reduce((n, m) => n + m.chars, 0);
    const write = price ? (turn.long ? price.cacheWrite1h : price.cacheWrite) : 0;
    for (const w of wit) {
      const measured = growth > 0 && chars > 0;
      const lone = measured && mine.length === 1;
      const tokens = lone ? growth : measured ? Math.round((growth * w.chars) / chars) : Math.round(w.chars / 4);
      const est = !lone;
      live.push({ tokens, est });
      if (inWindow) out.push({ at: turn.at, part: "reads", usd: price ? (tokens * write) / 1e6 : null, count: 1, tokens, est, unpriced: price ? 0 : 1 });
    }
  }
  return out;
}

/** Wit's tool results read in this project's sessions over [from, to], each line dated by the turn that read it (BUD-17). */
export function witReads(db              , from        , to        )          {
  const chains = db
    .prepare(`select distinct session, coalesce(agent_id, '') as agent from runs where kind = 'tool' and ${WIT_LIKE} and started_at <= ? and chars is not null`)
    .all(to)                                        ;
  const turnsOf = db.prepare(
    "select at, model, tokens_in + tokens_cached as ctx, tokens_out as out, tokens_write_1h > 0 as long from usage where session = ? and coalesce(agent_id, '') = ? and at <= ? order by at, message_id",
  );
  const resultsOf = db.prepare("select started_at as at, name, chars from runs where session = ? and coalesce(agent_id, '') = ? and kind = 'tool' and chars is not null and started_at <= ? order by started_at, id");
  const compactionsOf = db.prepare("select at from marks where session = ? and type = 'compact' and at <= ? order by at");
  const readIn = db.prepare("select 1 from usage where session = ? and coalesce(agent_id, '') = ? and at >= ? and at <= ? limit 1");
  return chains
    .filter((ch) => readIn.get(ch.session, ch.agent, from, to))
    .flatMap((ch) => {
      const turns = (turnsOf.all(ch.session, ch.agent, to)                     ).map((t) => ({ ...t, long: Boolean(t.long) }));
      // A subagent's conversation is its own; compactions are the main conversation's.
      const compactions = ch.agent ? [] : (compactionsOf.all(ch.session, to)                    ).map((m) => m.at);
      return chainReads(turns, resultsOf.all(ch.session, ch.agent, to)            , compactions, from, to);
    })
    .sort((a, b) => a.at - b.at);
}

/**
 * The model to price Wit's hook injections at (BUD-12): the one with the most tokens in the range
 * among those that have a price, and its input price; null when there is no such usage.
 */
export function mostUsedModel(db              , from        , to        )                     {
  const rows = db
    .prepare("select model from usage where at >= ? and at <= ? and model is not null group by model order by sum(tokens_in + tokens_out + tokens_cached) desc")
    .all(from, to)                       ;
  for (const { model } of rows) {
    const price = priceOf(model);
    if (price) return { model, usdPerMTok: price.input };
  }
  return null;
}

/** The project's first session: the oldest of its runs, usage and prompts; null with none. */
export function firstSeen(db              )                {
  const r = db.prepare("select min(t) as t from (select min(started_at) as t from runs union all select min(at) from usage union all select min(at) from prompts)").get()                        ;
  return r.t;
}

/** One closed day's reads (BUD-15): by UTC day and by whether they are estimated, with dollars null when none had a price. */
                           
              
               
                 
                     
                
                   
 

/** Sums reads (as `witReads` gives them: tokens and unpriced set) by UTC day and by whether they are estimated, in the order the days first appear; a day with no priced read has no dollars, never $0. Pure. */
export function sumDays(reads         )             {
  const days = new Map                  ();
  for (const s of reads) {
    const key = `${dayOf(s.at)}:${s.est === true}`;
    const d = days.get(key) ?? days.set(key, { day: dayOf(s.at), est: s.est === true, tokens: 0, usd: null, count: 0, unpriced: 0 }).get(key) ;
    d.tokens += s.tokens ;
    if (s.usd !== null) d.usd = (d.usd ?? 0) + s.usd;
    d.count += s.count;
    d.unpriced += s.unpriced ;
  }
  return [...days.values()];
}
