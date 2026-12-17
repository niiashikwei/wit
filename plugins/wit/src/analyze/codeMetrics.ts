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
}

type FnRow = { path: string; nloc: number; cyclomatic: number; cognitive: number; nesting: number; halstead: number };

const share = (n: number, of: number) => (of ? n / of : null);
const round = (x: number | null, places: number) => (x === null ? null : Math.round(x * 10 ** places) / 10 ** places);
const sum = <T>(xs: Iterable<T>, f: (x: T) => number) => {
  let t = 0;
  for (const x of xs) t += f(x);
  return t;
};

export function codeMetrics(db: DatabaseSync, x: MetricsInput): CodeMetrics {
  const src = new Set(x.sources);
  const fns = (db.prepare("select path, nloc, cyclomatic, cognitive, nesting, halstead from code_functions").all() as unknown as FnRow[]).filter((f) => src.has(f.path));
  const nloc = new Map((db.prepare("select path, nloc from code_files").all() as { path: string; nloc: number }[]).filter((f) => src.has(f.path)).map((f) => [f.path, f.nloc]));
  const prints = (db.prepare("select path, hash, start_line as startLine, end_line as endLine from code_fingerprints").all() as { path: string; hash: number; startLine: number; endLine: number }[]).filter((r) => src.has(r.path));
  const over = (pick: (f: FnRow) => number, limit: number) => share(fns.filter((f) => pick(f) > limit).length, fns.length);
  const fnLines = sum(fns, (f) => f.nloc);
  const cov = [...x.coverage].filter(([p]) => src.has(p)).map(([, c]) => c);
  const weeks = (x.now - x.from) / WEEK;
  const unstable = x.instability.filter((v): v is number => v !== null);
  return {
    complexity: over((f) => f.cyclomatic, COMPLEX),
    cognitive: over((f) => f.cognitive, COGNITIVE),
    nesting: over((f) => f.nesting, NESTING),
    maintainability: round(share(sum(fns, (f) => f.nloc * maintainability(f.halstead, f.cyclomatic, f.nloc)), fnLines), 1),
    duplication: duplicated(prints, nloc),
    size: { nloc: sum(nloc.values(), (n) => n), files: nloc.size, functions: fns.length },
    coverageLines: share(sum(cov, (c) => c.lh), sum(cov, (c) => c.lt)),
    coverageBranches: share(sum(cov, (c) => c.bh ?? 0), sum(cov, (c) => c.bt ?? 0)),
    churnPerWeek: weeks > 0 ? round(sum([...x.churn].filter(([p]) => src.has(p)), ([, n]) => n) / weeks, 1) : null,
    instability: round(share(sum(unstable, (v) => v), unstable.length), 2),
    hotspots: x.hotspots,
    cycles: x.cycles,
  };
}
