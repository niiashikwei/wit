/**
 * Mutes in Now (ARCH-31, §4 Mute): a flag's key, and Now's flags with the mutes resolved against
 * `workingTreeFacts` by (rule, path, owner.name). Reads the main store alone, never history.db, so
 * Now's "3 (1 muted)" is there with no History at all. A muted flag still counts, but leaves Colour
 * by Flags' data (`held`) for its own list (`muted`).
 */
import type { DatabaseSync } from "node:sqlite";
import type { LayerRule, WitConfig } from "../core/config.ts";
import { countLabel, keyText, type Mute, type MuteKey, readMutes } from "../core/mutes.ts";
import { ruleIds, ruleText } from "./architecture.ts";
import type { CodebaseAnswer, MapFamily, NowKey } from "./codebaseTypes.ts";
import { workingTreeFacts } from "./history/facts.ts";
import { findingsOf, type RuleFamily, type RuleName, type StateFinding } from "./history/findings.ts";

export { countLabel, type Mute, type MuteKey } from "../core/mutes.ts";

/**
 * A flag's mute key, its files (or modules) by `path`: the rule id (a layer break's is the layering
 * rule's own id, so a rule inserted above it changes nothing), the subject paths (a cycle's in order,
 * a break's from then to) and the symbol's owner and name (a function's flag only). Owners join with
 * 2.12's `code_function_owners`; until then a symbol is its name, `#n` after the first of that name.
 */
export function keyOf<K>(f: StateFinding<K>, path: (k: K) => string): MuteKey {
  const s = f.subjects;
  if (s.modules) return { rule: f.rule, paths: [...s.modules], owner: null, name: null };
  if (s.members) return { rule: f.rule, paths: s.members.map(path).sort(), owner: null, name: null };
  if (s.rule !== undefined) return { rule: `${f.rule}:${s.rule}`, paths: [path(s.from!), path(s.to!)], owner: null, name: null };
  return { rule: f.rule, paths: [path(s.file!)], owner: null, name: s.symbol ?? null };
}

/** A flag in Now: its family, rule, severity and key. */
export type NowFlag = { family: string; rule: string; severity: number; key: MuteKey };
/** How a mute reads where it is resolved: its flag found, not read yet (History), or gone. */
export type MuteState = "muted" | "pending" | "mute target gone";
export const GONE: MuteState = "mute target gone";

/**
 * Now's flags with the mutes resolved: `held`, the flags Colour by Flags paints; `muted`, those muted;
 * each family's count with its muted share; and every mute, "muted" when its flag is in Now and "mute
 * target gone" when it isn't (a file renamed in Now is a new path: History follows the rename).
 */
export function nowFlags(store: DatabaseSync, cfg: Pick<WitConfig, "architecture">) {
  const all: NowFlag[] = findingsOf(workingTreeFacts(store, cfg)).map((f) => ({ family: f.family, rule: f.rule, severity: f.severity, key: keyOf(f, (k) => k) }));
  return nowOf(all, readMutes(store));
}

/** Now's flags `all` with `mutes` resolved by key (nowFlags' answer). Pure. */
export function nowOf(all: readonly NowFlag[], mutes: readonly Mute[]) {
  const muted = new Set(mutes.map(keyText));
  const isMuted = (f: NowFlag) => muted.has(keyText(f.key));
  const counts: Record<string, { n: number; muted: number; label: string }> = {};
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
    mutes: mutes.map((m): Mute & { state: MuteState } => ({ ...m, state: found.has(keyText(m)) ? "muted" : GONE })),
  };
}

/** Now's flags as nowFlags resolves them: those still held and those muted. */
type Resolved = { held: readonly NowFlag[]; muted: readonly NowFlag[] };

/**
 * Which of a Now flag's key paths carry its family's glyph on the Map, by rule (typed by RULES' rules, so a new rule
 * can't compile without an entry): complexity on its file, a file cycle on each member, a layer break on the file that
 * imports; a hub, a module cycle and a break's target have no glyph of their own on a file.
 */
export const MAP_PLACES: { [R in RuleName]: (paths: string[]) => string[] } = {
  cyclomatic: (p) => [p[0]!],
  "layer-break": (p) => [p[0]!],
  "file-cycle": (p) => p,
  hub: () => [],
  "module-cycle": () => [],
};

/** Where a Now flag shows on the Map: its own family (every rule's family is one of the Map's), on MAP_PLACES' paths. */
function placesOf(f: NowFlag): { family: MapFamily; paths: string[] } {
  const family: MapFamily = f.family as RuleFamily;
  return { family, paths: MAP_PLACES[f.rule as RuleName](f.key.paths) };
}

/**
 * Whether a family is muted on a file in Now (the Map's `muted`, ARCH-31): it is when at least one Now flag puts it
 * there and every one that does is muted.
 */
export function mutedOnMap(now: Resolved): (path: string, family: MapFamily) => boolean {
  const state = new Map<string, boolean>();
  const mark = (f: NowFlag, muted: boolean) => {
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
export function withNowMutes(a: CodebaseAnswer, now: Resolved, rules: readonly LayerRule[]): CodebaseAnswer {
  const muted = new Set(now.muted.map((f) => keyText(f.key)));
  const is = (rule: string, paths: string[]) => muted.has(keyText({ rule, paths, owner: null, name: null }));
  const ids = ruleIds([...rules]);
  const idsOf = (text: string) => ids.filter((_, i) => ruleText(rules[i]!) === text);
  const mark = <T extends object>(x: T, on: boolean): T => (on ? { ...x, muted: true as const } : x);
  const keyed = (f: NowFlag, m: 0 | 1): NowKey => [f.key.rule, f.key.paths, f.key.name, m];
  const flags = [...now.held.map((f) => keyed(f, 0)), ...now.muted.map((f) => keyed(f, 1))];
  return {
    ...a,
    cycles: a.cycles.map((c) => { const m = [...c.members].sort(); return mark(c, is("module-cycle", m) || is("file-cycle", m)); }),
    ruleBreaks: a.ruleBreaks.map((b) => mark(b, idsOf(b.rule).some((id) => is(`layer-break:${id}`, [b.from, b.to])))),
    now: flags.sort((x, y) => (JSON.stringify(x) < JSON.stringify(y) ? -1 : 1)),
  };
}
