/**
 * History's state findings (ARCH-26, §3): what the fold keeps as `finding_spans` (file level:
 * complexity over the limit, file cycles, hubs) and `module_finding_spans` (module cycles and rule
 * breaks), each under its fid by the fid table:
 *
 * - a per-symbol rule (complexity): a hash of the rule and the symbol's lineage;
 * - a file rule (a hub): a hash of the rule and the file's lineage;
 * - a rule break: a hash of the layering rule's id and both files' lineages;
 * - a file or module cycle: inherited across commits (scc.ts), else a fresh opaque id.
 *
 * Severity is a per-rule ordinal bucket of the ratio to the limit (1 from 1×, 2 from 1.5×, 3 from 2×).
 * A finding's attrs are its subjects (lineages, or a module cycle's modules); a change in severity or
 * attrs closes its span and opens another under the same fid.
 *
 * `findingsOf` is the one engine over either identity (§4): given a tree's facts, keyed by path (Now,
 * `workingTreeFacts`) or by file lineage (History at a commit, `commitFacts`), it gives every state
 * finding there from scratch, uncapped, by the same rules the fold keeps incrementally. Pure.
 */
import { createHash } from "node:crypto";
import { excludedPath, isTestFile } from "../../core/code.ts";
import { globRe, type LayerRule, type WitConfig } from "../../core/config.ts";
import { chooseDepth, collapse, cyclesOf, type Graph, HUB_FAN, hubsOf, isHub, moduleOf, ruleIds, sourceRoot, under } from "../architecture.ts";
import { CYCLOMATIC_LIMIT } from "../codeAnalysis.ts";
import { languageOf } from "../code/scan.ts";

/** A finding as a span row holds it. */
export type Finding = { family: string; rule: string; severity: number; attrs: string };
export type Found = Finding & { fid: string };

/** Each kind of state finding: its family and rule. */
export const RULES = {
  cyclomatic: { family: "complexity", rule: "cyclomatic" },
  hub: { family: "coupling", rule: "hub" },
  fileCycle: { family: "cycles", rule: "file-cycle" },
  moduleCycle: { family: "cycles", rule: "module-cycle" },
  layerBreak: { family: "coupling", rule: "layer-break" },
} as const;

/** The ordinal bucket of `value`'s ratio to `limit`: 1 below 1.5×, 2 below 2×, else 3. */
export function severity(value: number, limit: number): number {
  return value >= 2 * limit ? 3 : value >= 1.5 * limit ? 2 : 1;
}

/** An opaque fid from its parts: 16 hex digits of a SHA-256 of them, kept apart. */
export function hashFid(...parts: (string | number)[]): string {
  return createHash("sha256").update(parts.map(String).join("\0")).digest("hex").slice(0, 16);
}

/** History's code: a path in an analysed language that isn't excluded (vendored, built, generated, lockfile or minified). */
export const isCode = (path: string) => languageOf(path) !== null && !excludedPath(path);
/** A source file is code that isn't a test. */
const isSource = (path: string) => isCode(path) && !isTestFile(path);

/** A complexity finding's fid: a hash of the rule and its symbol lineage. */
export const complexityFid = (symbol: number) => hashFid(RULES.cyclomatic.rule, symbol);
/** A complexity finding's attrs moved to another symbol lineage (a seam adopting the fold's). */
export const resymbol = (attrs: string, symbol: number) => JSON.stringify({ ...JSON.parse(attrs), symbol });

/** A file's functions over the cyclomatic limit, each on its symbol lineage (`lineages`, by the function's index); none in a test file. */
export function complexityAt(file: number, path: string, scan: { functions: { cyclomatic: number }[] } | null, lineages: number[]): Found[] {
  if (!scan || !isSource(path)) return [];
  return scan.functions.flatMap((f, i) =>
    f.cyclomatic > CYCLOMATIC_LIMIT
      ? [{ fid: complexityFid(lineages[i]!), ...RULES.cyclomatic, severity: severity(f.cyclomatic, CYCLOMATIC_LIMIT), attrs: JSON.stringify({ file, symbol: lineages[i] }) }]
      : [],
  );
}

/** A hub's severity by its smaller fan, or null when it isn't one. */
export function hubAt(fanIn: number, fanOut: number): number | null {
  return isHub(fanIn, fanOut) ? severity(Math.min(fanIn, fanOut), HUB_FAN) : null;
}

/** Whether a path takes part in the hub and complexity rules (a source file). */
export { isSource };

/** A matcher of the layering rules: the ids of the rules an import from `from` to `to` breaks, in rule order. */
export function ruleMatcher(rules: LayerRule[]): (from: string, to: string) => string[] {
  const ids = ruleIds(rules);
  const compiled = rules.map((r, i) => ({ id: ids[i]!, from: globRe(r.from), to: globRe(r.mustNot) }));
  return (from, to) => compiled.filter((c) => c.from.test(from) && c.to.test(to)).map((c) => c.id);
}

/** The module sweep's key: the source root and depth over HEAD's code paths (`paths`), and a hash of the layering rules with their ids. */
export function moduleKey(paths: string[], cfg: Pick<WitConfig, "architecture">): { root: string; depth: number; hash: string } {
  const code = paths.filter(isCode);
  const root = sourceRoot(code);
  const depth = chooseDepth(code, root, cfg.architecture.depth);
  const rules = cfg.architecture.rules;
  const ids = ruleIds(rules);
  return { root, depth, hash: hashFid(JSON.stringify(rules.map((r, i) => [ids[i], r.from, r.mustNot]))) };
}

/** A tree's facts for `findingsOf`, its files keyed by K (a path in Now, a file lineage in History). */
export interface Facts<K> {
  /** Every file the facts name, with its path. */
  paths: Map<K, string>;
  /** The files that are code (an analysed language, not excluded), each with its functions in scan order: none when its content isn't read (too large, minified, missing). */
  code: Map<K, { name: string; cyclomatic: number }[]>;
  /** Resolved imports from a code file (a key of `code`) to another file in the tree, each pair once, never a file to itself. */
  edges: [K, K][];
  /** The module sweep's source root and depth, and the layering rules. */
  key: { root: string; depth: number };
  rules: LayerRule[];
}
/**
 * A state finding over keys K: complexity `{file, symbol}` (the function's name, `#n` for the nth after the
 * first of that name in its file), a hub `{file}`, a file cycle `{members}`, a module cycle `{modules}`, a
 * rule break `{rule, from, to}`.
 */
export type StateFinding<K> = {
  family: string;
  rule: string;
  severity: number;
  subjects: { file?: K; symbol?: string; members?: K[]; modules?: string[]; rule?: string; from?: K; to?: K };
};

/** Each function's symbol in its file: its name, `#n` for the nth after the first of that name. */
export function symbolNames(names: string[]): string[] {
  const seen = new Map<string, number>();
  return names.map((n) => {
    const k = seen.get(n) ?? 0;
    seen.set(n, k + 1);
    return k ? `${n}#${k}` : n;
  });
}

/** A finding's attrs as a span row holds them: file lineages, a symbol lineage, a module cycle's modules, a break's rule id. */
export type Attrs = { file?: number; symbol?: number; members?: number[]; modules?: string[]; rule?: string; from?: number; to?: number };
type Subjects<K> = StateFinding<K>["subjects"];
/** A state rule's name, as RULES holds it. */
export type RuleName = (typeof RULES)[keyof typeof RULES]["rule"];
/** A state rule's family, as RULES holds it. */
export type RuleFamily = (typeof RULES)[keyof typeof RULES]["family"];
/** What reading attrs as the engine's subjects needs: a symbol lineage's name, and file lineages in path order. */
export type AttrsContext = { symbol: (lineage: number) => string; inPathOrder: (files: number[]) => number[] };
/** Each state rule's subjects: how its line reads (files by `path`), and how its attrs read as the engine's subjects. */
const SHAPES: { [R in RuleName]: { label: <K>(s: Subjects<K>, path: (k: K) => string) => string; subjects: (a: Attrs, c: AttrsContext) => Subjects<number> } } = {
  cyclomatic: { label: (s, path) => `${path(s.file!)}#${s.symbol}`, subjects: (a, c) => ({ file: a.file!, symbol: c.symbol(a.symbol!) }) },
  hub: { label: (s, path) => path(s.file!), subjects: (a) => ({ file: a.file! }) },
  "file-cycle": { label: (s, path) => s.members!.map(path).join(","), subjects: (a, c) => ({ members: c.inPathOrder(a.members!) }) },
  "module-cycle": { label: (s) => s.modules!.join(","), subjects: (a) => ({ modules: [...a.modules!].sort() }) },
  "layer-break": { label: (s, path) => `${s.rule} ${path(s.from!)} ${path(s.to!)}`, subjects: (a) => ({ rule: a.rule!, from: a.from!, to: a.to! }) },
};
const shapeOf = (rule: string) => {
  const shape = (SHAPES as Record<string, (typeof SHAPES)[RuleName]>)[rule];
  if (!shape) throw new Error(`no state rule ${rule}`);
  return shape;
};

/** A finding as one sortable line: its rule and its subjects, files by `path`. */
export function labelOf<K>(f: StateFinding<K>, path: (k: K) => string): string {
  return `${f.rule} ${shapeOf(f.rule).label(f.subjects, path)}`;
}
/** A span row's attrs, under its rule, as the engine's subjects. */
export function subjectsOf(rule: string, attrs: Attrs, c: AttrsContext): Subjects<number> {
  return shapeOf(rule).subjects(attrs, c);
}
/** Findings in one order, by their lines (`labelOf`, one finding per line). */
export function sortFindings<K, F extends StateFinding<K>>(list: F[], path: (k: K) => string): F[] {
  const by = new Map(list.map((f) => [labelOf(f, path), f]));
  return [...by.keys()].sort().map((l) => by.get(l)!);
}

/**
 * Every state finding in a tree, from scratch and uncapped, in `sortFindings`' order: complexity over the
 * limit in source files, hubs over source code, file cycles (members in path order), module cycles under
 * the facts' key, and layering rule breaks over every import from code.
 */
export function findingsOf<K>(facts: Facts<K>): StateFinding<K>[] {
  const path = (k: K) => facts.paths.get(k)!;
  const byPath = new Map([...facts.paths].map(([k, p]) => [p, k]));
  const source = (k: K) => facts.code.has(k) && !isTestFile(path(k));
  const out: StateFinding<K>[] = [];
  for (const [k, fns] of facts.code) {
    if (!source(k)) continue;
    const names = symbolNames(fns.map((f) => f.name));
    fns.forEach((f, i) => {
      if (f.cyclomatic > CYCLOMATIC_LIMIT) out.push({ ...RULES.cyclomatic, severity: severity(f.cyclomatic, CYCLOMATIC_LIMIT), subjects: { file: k, symbol: names[i]! } });
    });
  }
  const g: Graph = new Map();
  for (const [a, b] of facts.edges) if (facts.code.has(a) && facts.code.has(b)) (g.get(path(a)) ?? g.set(path(a), new Map()).get(path(a))!).set(path(b), 1);
  for (const c of cyclesOf(g)) out.push({ ...RULES.fileCycle, severity: 1, subjects: { members: [...c.members].sort().map((p) => byPath.get(p)!) } });
  for (const h of hubsOf(collapse(g, (p) => (source(byPath.get(p)!) ? p : null)))) out.push({ ...RULES.hub, severity: hubAt(h.fanIn, h.fanOut)!, subjects: { file: byPath.get(h.path)! } });
  const { root, depth } = facts.key;
  for (const c of cyclesOf(collapse(g, (p) => (under(p, root) ? moduleOf(p, root, depth) : null)))) out.push({ ...RULES.moduleCycle, severity: 1, subjects: { modules: [...c.members].sort() } });
  const match = ruleMatcher(facts.rules);
  for (const [a, b] of facts.edges) {
    for (const rule of match(path(a), path(b))) out.push({ ...RULES.layerBreak, severity: 1, subjects: { rule, from: a, to: b } });
  }
  return sortFindings(out, path);
}
