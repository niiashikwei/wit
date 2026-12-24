/**
 * Mutes in Now (ARCH-31, §4 Mute): a flag's key, and Now's flags with the mutes resolved against
 * `workingTreeFacts` by (rule, path, owner.name). Reads the main store alone, never history.db, so
 * Now's "3 (1 muted)" is there with no History at all. A muted flag still counts, but leaves Colour
 * by Flags' data (`held`) for its own list (`muted`).
 */
                                                
                                                              
import { countLabel, keyText,                          readMutes } from "../core/mutes.js";
import { ruleIds, ruleText } from "./architecture.js";
                                                                            
import { workingTreeFacts } from "./history/facts.js";
import { findingsOf,                                                   } from "./history/findings.js";

export { countLabel,                         } from "../core/mutes.js";

/**
 * A flag's mute key, its files (or modules) by `path`: the rule id (a layer break's is the layering
 * rule's own id, so a rule inserted above it changes nothing), the subject paths (a cycle's in order,
 * a break's from then to) and the symbol's owner and name (a function's flag only). Owners join with
 * 2.12's `code_function_owners`; until then a symbol is its name, `#n` after the first of that name.
 */
export function keyOf   (f                 , path                  )          {
  const s = f.subjects;
  if (s.modules) return { rule: f.rule, paths: [...s.modules], owner: null, name: null };
  if (s.members) return { rule: f.rule, paths: s.members.map(path).sort(), owner: null, name: null };
  if (s.rule !== undefined) return { rule: `${f.rule}:${s.rule}`, paths: [path(s.from ), path(s.to )], owner: null, name: null };
  return { rule: f.rule, paths: [path(s.file )], owner: null, name: s.symbol ?? null };
}

/** A flag in Now: its family, rule, severity and key. */
                                                                                       
/** How a mute reads where it is resolved: its flag found, not read yet (History), or gone. */
                                                                 
export const GONE            = "mute target gone";

/**
 * Now's flags with the mutes resolved: `held`, the flags Colour by Flags paints; `muted`, those muted;
 * each family's count with its muted share; and every mute, "muted" when its flag is in Now and "mute
 * target gone" when it isn't (a file renamed in Now is a new path: History follows the rename).
 */
export function nowFlags(store              , cfg                                 ) {
  const all            = findingsOf(workingTreeFacts(store, cfg)).map((f) => ({ family: f.family, rule: f.rule, severity: f.severity, key: keyOf(f, (k) => k) }));
  return nowOf(all, readMutes(store));
}

/** Now's flags `all` with `mutes` resolved by key (nowFlags' answer). Pure. */
export function nowOf(all                    , mutes                 ) {
  const muted = new Set(mutes.map(keyText));
  const isMuted = (f         ) => muted.has(keyText(f.key));
  const counts                                                              = {};
  for (const f of all) {
    const c = (counts[f.family] ??= { n: 0, muted: 0, label: "" });
    c.n++;
    if (isMuted(f)) c.muted++;
  }
  for (const c of Object.values(counts)) c.label = countLabel(c.n, c.muted);
  const found = new Set(all.map((f) => keyText(f.key)));
  return {
    held: all.filter((f) => !isMuted(f)),
    muted: all.filter(isMuted),
    counts,
    mutes: mutes.map((m)                              => ({ ...m, state: found.has(keyText(m)) ? "muted" : GONE })),
  };
}

/** Now's flags as nowFlags resolves them: those still held and those muted. */
                                                                        

/**
 * Which of a Now flag's key paths carry its family's glyph on the Map, by rule (typed by RULES' rules, so a new rule
 * can't compile without an entry): complexity on its file, a file cycle on each member, a layer break on the file that
 * imports; a hub, a module cycle and a break's target have no glyph of their own on a file.
 */
export const MAP_PLACES                                                     = {
  cyclomatic: (p) => [p[0] ],
  "layer-break": (p) => [p[0] ],
  "file-cycle": (p) => p,
  hub: () => [],
  "module-cycle": () => [],
};

/** Where a Now flag shows on the Map: its own family (every rule's family is one of the Map's), on MAP_PLACES' paths. */
function placesOf(f         )                                         {
  const family            = f.family              ;
  return { family, paths: MAP_PLACES[f.rule            ](f.key.paths) };
}

/**
 * Whether a family is muted on a file in Now (the Map's `muted`, ARCH-31): it is when at least one Now flag puts it
 * there and every one that does is muted.
 */
export function mutedOnMap(now          )                                               {
  const state = new Map                 ();
  const mark = (f         , muted         ) => {
    const at = placesOf(f);
    for (const p of at.paths) state.set(`${at.family}\0${p}`, (state.get(`${at.family}\0${p}`) ?? true) && muted);
  };
  for (const f of now.muted) mark(f, true);
  for (const f of now.held) mark(f, false);
  return (path, family) => state.get(`${family}\0${path}`) ?? false;
}

/**
 * The Code tab's answer with Now's mutes applied (ARCH-31): Now's flags by their keys for the panel's Mute (NowKey, by
 * rule, then paths), and each cycle and rule break it shows marked muted when Now's flag for that very cycle (a module or file
 * cycle, its members in path order) or break (by the layering rule's id, `rules` as configured) is muted. Counts are
 * unchanged: a muted flag still counts. Pure: a new answer.
 */
export function withNowMutes(a                , now          , rules                      )                 {
  const muted = new Set(now.muted.map((f) => keyText(f.key)));
  const is = (rule        , paths          ) => muted.has(keyText({ rule, paths, owner: null, name: null }));
  const ids = ruleIds([...rules]);
  const idsOf = (text        ) => ids.filter((_, i) => ruleText(rules[i] ) === text);
  const mark =                   (x   , on         )    => (on ? { ...x, muted: true          } : x);
  const keyed = (f         , m       )         => [f.key.rule, f.key.paths, f.key.name, m];
  const flags = [...now.held.map((f) => keyed(f, 0)), ...now.muted.map((f) => keyed(f, 1))];
  return {
    ...a,
    cycles: a.cycles.map((c) => { const m = [...c.members].sort(); return mark(c, is("module-cycle", m) || is("file-cycle", m)); }),
    ruleBreaks: a.ruleBreaks.map((b) => mark(b, idsOf(b.rule).some((id) => is(`layer-break:${id}`, [b.from, b.to])))),
    now: flags.sort((x, y) => (JSON.stringify(x) < JSON.stringify(y) ? -1 : 1)),
  };
}
