/**
 * Scan (DISC-5): asks the public registries about this project's topics and looks up the best
 * candidates' repositories, then keeps the answers in Wit's data home for 7 days, shared by every
 * project. Without a scan, Discover reads only this machine and that cache: nothing else touches
 * the network. A scan makes at most 30 GitHub lookups, and its requests are recorded as Wit's own
 * spend (free, but counted).
 */
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { recordSpend } from "../../core/budget.js";
import { witHome } from "../../core/paths.js";
import {               mergeListings } from "../../improve/discover/listing.js";
                                                             

const DAY = 86_400_000;
/** The registries' answers, and a repository's facts, are asked again after a week. */
export const FRESH_FOR = 7 * DAY;
export const MAX_LOOKUPS = 30;

                               
             
                
              
                   
                       
 

                          
                    
                                              
                                 
                          
                      
                                                    
                   
 

const scanFile = () => join(witHome(), "scan.json");

export function readScan()                 {
  try {
    const s = JSON.parse(readFileSync(scanFile(), "utf8"));
    return typeof s.fetchedAt === "number" && Array.isArray(s.listings) ? { topics: {}, sources: [], repos: {}, requests: 0, ...s } : null;
  } catch {
    return null;
  }
}

/** How fresh the cache is for some topics: as old as the oldest (null when one never was asked), stale after 7 days. */
export function freshness(s                , now        , topics          )                                               {
  const times = topics.map((t) => s?.topics[t]);
  const fetchedAt = !s ? null : !topics.length ? s.fetchedAt : times.every((t) => t !== undefined) ? Math.min(...(times            )) : null;
  return { fetchedAt, stale: fetchedAt === null || now - fetchedAt > FRESH_FOR };
}

/** A repository's facts on its listing: stars, archive flag, last push and licence fill in. */
export function withRepoFacts(l         , f                       )          {
  if (!f) return l;
  const s = l.signals;
  return {
    ...l,
    signals: {
      ...s,
      stars: f.stars ?? s.stars,
      archived: s.archived === true || f.archived === true ? true : (s.archived ?? f.archived),
      license: s.license ?? f.license,
      updatedAt: s.updatedAt === null ? f.pushedAt : f.pushedAt === null ? s.updatedAt : Math.max(s.updatedAt, f.pushedAt),
    },
  };
}

/** This machine's listings with the cached scan's; a repository holding several listings (a monorepo) lends none of them its stars. */
export function catalogOf(local             , scanned                )            {
  const merged = mergeListings([...local, scanned?.listings ?? []]);
  const holds = new Map                ();
  for (const l of merged) if (l.repository) holds.set(l.repository, (holds.get(l.repository) ?? 0) + 1);
  return merged.map((l) => {
    const f = scanned?.repos[l.repository ?? ""];
    return withRepoFacts(l, f && holds.get(l.repository )  > 1 ? { ...f, stars: null } : f);
  });
}

const messageOf = (e         ) => (e instanceof Error ? e.message : String(e));

                           
                           
                                                           
                                                                                         
                                          
              
                              
                         
                      
                                                         
                   
 

/** Asks every registry about the topics, looks up the picked repositories, saves the cache and records the spend. */
export async function scan(topics          , d          )                   {
  const previous = readScan();
  const statuses                 = [];
  const lists              = [];
  for (const s of d.sources) {
    try {
      const got = await s.list(topics);
      lists.push(got);
      statuses.push({ id: s.id, label: s.label, ok: true, listings: got.length, error: null });
    } catch (e) {
      statuses.push({ id: s.id, label: s.label, ok: false, listings: 0, error: messageOf(e) });
    }
  }
  const listings = mergeListings([...lists, previous?.listings ?? []]);
  const repos = { ...previous?.repos };
  let asked = 0, found = 0, error                = null;
  for (const repo of d.pick(listings)) {
    if (asked >= (d.maxLookups ?? MAX_LOOKUPS)) break;
    if (repos[repo] && d.now - repos[repo].at < FRESH_FOR) continue;
    asked++;
    try {
      const f = await d.repos(repo);
      if (f) (repos[repo] = { ...f, at: d.now }), found++;
    } catch (e) {
      error ??= messageOf(e);
    }
  }
  statuses.push({ id: "github", label: "GitHub", ok: error === null, listings: found, error });
  const out          = { fetchedAt: d.now, topics: { ...previous?.topics, ...Object.fromEntries(topics.map((t) => [t, d.now])) }, sources: statuses, listings, repos, requests: d.requests() };
  mkdirSync(witHome(), { recursive: true });
  writeFileSync(scanFile(), JSON.stringify(out));
  recordSpend({ at: d.now, part: "scan", usd: 0, count: out.requests, tokens: 0, est: false, ...(d.project ? { project: d.project } : {}) });
  return out;
}
