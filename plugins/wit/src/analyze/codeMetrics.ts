// The Code view's metrics scorecard: the static-analysis values, read from the scan's tables over the
// source files (tests left out), with the figures the caller already has (churn, coverage, hotspots,
// cycles, instability) folded in. Each value is null when there is nothing to measure (ARCH-17).
import type { DatabaseSync } from "node:sqlite";
import { CYCLOMATIC_LIMIT } from "./codeAnalysis.ts";
import { duplicated, type Duplication } from "./code/clones.ts";
import { maintainability } from "./code/measure.ts";

/** Over these a function counts as complex (cyclomatic, the limit Quality's code analysis uses), hard to follow (cognitive) or deeply nested. */
export const COMPLEX = CYCLOMATIC_LIMIT;
export const COGNITIVE = 15;
export const NESTING = 4;
/** A file whose worst function scores this much or more is risky to change (the CRAP score's usual line). */
export const RISK_LIMIT = 30;
/** How many of the riskiest files and least cohesive classes the page lists. */
const SHOWN = 10;

const WEEK = 7 * 86_400_000;

export interface MetricsInput {
  /** The scanned source files (not tests, not skipped). */
  sources: string[];
  churn: Map<string, number>;
  /** Line coverage per file; branch counts where the report has them. */
  coverage: Map<string, { lt: number; lh: number; bt?: number; bh?: number }>;
  hotspots: number;
  cycles: number;
  /** Each shown module's instability, null when it has no imports either way. */
  instability: (number | null)[];
  /** Each source file's dependents plus dependencies in the import graph. */
  coupling: number[];
  from: number;
  now: number;
}

export interface CodeMetrics {
  complexity: number | null;
  cognitive: number | null;
  nesting: number | null;
  maintainability: number | null;
  duplication: Duplication;
  size: { nloc: number; files: number; functions: number };
  coverageLines: number | null;
  coverageBranches: number | null;
  churnPerWeek: number | null;
  instability: number | null;
  hotspots: number;
  cycles: number;
  /** The median file's links, and that as a share of the other files. */
  coupling: { median: number | null; share: number | null };
  /** Files the coverage report measures, those scoring RISK_LIMIT or more, and the worst few. */
  changeRisk: { share: number | null; risky: number; measured: number; worst: RiskyFile[] };
  /** Connected method pairs over all pairs in classes with two or more methods, and the least cohesive. */
  cohesion: { share: number | null; classes: number; worst: LooseClass[] };
  /** Assertions in test files per hundred source lines. */
  testedness: number | null;
}

export type LooseClass = { path: string; name: string; line: number; methods: number; share: number };

export type RiskyFile = { path: string; score: number; fn: string; line: number };

type FnRow = { path: string; name: string; line: number; nloc: number; cyclomatic: number; cognitive: number; nesting: number; halstead: number };

const share = (n: number, of: number) => (of ? n / of : null);
const round = (x: number | null, places: number) => (x === null ? null : Math.round(x * 10 ** places) / 10 ** places);
const median = (xs: number[]) => {
  if (!xs.length) return null;
  const s = [...xs].sort((a, b) => a - b);
  const m = s.length >> 1;
  return s.length % 2 ? s[m]! : (s[m - 1]! + s[m]!) / 2;
};
const sum = <T>(xs: Iterable<T>, f: (x: T) => number) => {
  let t = 0;
  for (const x of xs) t += f(x);
  return t;
};

type ClassRow = { path: string; name: string; line: number; methods: number; pairs: number; connected: number };

/** What the scan stored for the source files (and the assertions in the test files), read once. */
export type ScanRows = {
  fns: FnRow[];
  nloc: Map<string, number>;
  prints: { path: string; hash: number; startLine: number; endLine: number }[];
  classes: ClassRow[];
  testAsserts: number;
};

/** Reads the scan's tables, kept to the source files. */
export function scanRows(db: DatabaseSync, sources: string[]): ScanRows {
  const src = new Set(sources);
  const mine = <T extends { path: string }>(rows: T[]) => rows.filter((r) => src.has(r.path));
  return {
    fns: mine(db.prepare("select path, name, start_line as line, nloc, cyclomatic, cognitive, nesting, halstead from code_functions").all() as unknown as FnRow[]),
    nloc: new Map(mine(db.prepare("select path, nloc from code_files").all() as { path: string; nloc: number }[]).map((f) => [f.path, f.nloc])),
    prints: mine(db.prepare("select path, hash, start_line as startLine, end_line as endLine from code_fingerprints").all() as ScanRows["prints"]),
    classes: mine(db.prepare("select path, name, line, methods, pairs, connected from code_classes where pairs > 0 order by path, line").all() as ClassRow[]),
    testAsserts: (db.prepare("select coalesce(sum(asserts), 0) as n from code_files where is_test = 1").get() as { n: number }).n,
  };
}

export function codeMetrics(db: DatabaseSync, x: MetricsInput): CodeMetrics {
  return metricsOf(scanRows(db, x.sources), x);
}

/** Every value from the scan's rows and the caller's figures; pure. */
export function metricsOf({ fns, nloc, prints, classes, testAsserts }: ScanRows, x: MetricsInput): CodeMetrics {
  const src = new Set(x.sources);
  const over = (pick: (f: FnRow) => number, limit: number) => share(fns.filter((f) => pick(f) > limit).length, fns.length);
  const lines = sum(nloc.values(), (n) => n);
  const cov = [...x.coverage].filter(([p]) => src.has(p)).map(([, c]) => c);
  const weeks = (x.now - x.from) / WEEK;
  const unstable = x.instability.filter((v): v is number => v !== null);
  const links = median(x.coupling);
  return {
    complexity: over((f) => f.cyclomatic, COMPLEX),
    cognitive: over((f) => f.cognitive, COGNITIVE),
    nesting: over((f) => f.nesting, NESTING),
    maintainability: round(share(sum(fns, (f) => f.nloc * maintainability(f.halstead, f.cyclomatic, f.nloc)), sum(fns, (f) => f.nloc)), 1),
    duplication: duplicated(prints, nloc),
    size: { nloc: lines, files: nloc.size, functions: fns.length },
    coverageLines: share(sum(cov, (c) => c.lh), sum(cov, (c) => c.lt)),
    coverageBranches: share(sum(cov, (c) => c.bh ?? 0), sum(cov, (c) => c.bt ?? 0)),
    churnPerWeek: weeks > 0 ? round(sum([...x.churn].filter(([p]) => src.has(p)), ([, n]) => n) / weeks, 1) : null,
    instability: round(share(sum(unstable, (v) => v), unstable.length), 2),
    hotspots: x.hotspots,
    cycles: x.cycles,
    coupling: { median: links, share: links === null ? null : share(links, x.coupling.length - 1) },
    changeRisk: changeRiskOf(fns, x.coverage),
    cohesion: cohesionSummary(classes),
    testedness: round(share(100 * testAsserts, lines), 1),
  };
}

/** Cohesion over the source classes with method pairs; the least cohesive (not fully connected) first. */
function cohesionSummary(rows: ClassRow[]): CodeMetrics["cohesion"] {
  const worst = rows
    .filter((c) => c.connected < c.pairs)
    .map((c) => ({ path: c.path, name: c.name, line: c.line, methods: c.methods, share: c.connected / c.pairs }))
    .sort((a, b) => a.share - b.share);
  return { share: share(sum(rows, (c) => c.connected), sum(rows, (c) => c.pairs)), classes: rows.length, worst: worst.slice(0, SHOWN) };
}

/** A function's change risk (CRAP score): cyclomatic² × (1 − its file's line coverage)³ + cyclomatic. */
const riskOf = (cyclomatic: number, c: { lt: number; lh: number }) => round(cyclomatic ** 2 * (1 - (c.lt ? c.lh / c.lt : 1)) ** 3 + cyclomatic, 1)!;

/** The one rule for the complexity and change risk family (ARCH-22, ARCH-23): a function over COMPLEX, or with a change risk of
 *  RISK_LIMIT or more by its file's coverage (`c`; none measures it: no change risk). The Map flags a file by its functions. */
export const flaggedFn = (cyclomatic: number, c: { lt: number; lh: number } | undefined) => cyclomatic > COMPLEX || (!!c && riskOf(cyclomatic, c) >= RISK_LIMIT);

/** Each measured file's worst function by change risk (below); files the report doesn't measure are left out. */
export function fileRisks(fns: Pick<FnRow, "path" | "name" | "line" | "cyclomatic">[], coverage: MetricsInput["coverage"]): Map<string, RiskyFile> {
  const worst = new Map<string, RiskyFile>();
  for (const f of fns) {
    const c = coverage.get(f.path);
    if (!c) continue;
    const score = riskOf(f.cyclomatic, c);
    if (score > (worst.get(f.path)?.score ?? -1)) worst.set(f.path, { path: f.path, score, fn: f.name, line: f.line });
  }
  return worst;
}

/** The change risk (CRAP score) per function: cyclomatic² × (1 − its file's line coverage)³ + cyclomatic. A file scores its worst function;
 *  files the report doesn't measure are left out rather than counted as uncovered. */
function changeRiskOf(fns: FnRow[], coverage: MetricsInput["coverage"]): CodeMetrics["changeRisk"] {
  const files = [...fileRisks(fns, coverage).values()].sort((a, b) => b.score - a.score || a.path.localeCompare(b.path));
  const risky = files.filter((f) => f.score >= RISK_LIMIT).length;
  return { share: share(risky, files.length), risky, measured: files.length, worst: files.slice(0, SHOWN) };
}
