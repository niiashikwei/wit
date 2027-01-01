/**
 * Quality guardrails: a change must not lower coverage (beyond 0.1 points of rounding), lose
 * tests, or skip tests and drop assertions. Coverage and test counts come from the project's own
 * test-report history (collect/testreports.ts), comparing the run before a moment with the latest.
 */
import type { DatabaseSync } from "node:sqlite";
import { testHistory } from "../analyze/pyramid.ts";
import { isTestFile } from "../core/code.ts";

export interface Snapshot {
  /** Percent, 0–100; null when not measured. */
  lines: number | null;
  branches: number | null;
  testCount: number | null;
}
export interface GuardrailResult {
  rule: string;
  ok: boolean;
  detail: string;
}

/** Each rule's name as the page shows it (its id goes in a tooltip); a rule with no name here keeps its id. */
export const RULE_NAMES: Record<string, string> = {
  "coverage.lines": "Lines covered never drop",
  "coverage.branches": "Branches covered never drop",
  "tests.count": "No test lost",
  "tests.not-weakened": "Tests not weakened",
  "tests.not-skipped": "No test skipped",
  "tests.assertions-kept": "No assertion removed",
};

/** Coverage may wobble this many points from rounding without counting as a drop. */
export const COVERAGE_TOLERANCE = 0.1;
/** Slack for floating point: 90.2 − 90.1 is a hair over 0.1, and a drop of exactly 0.1 is allowed. Far below the 0.1 between two one-decimal values. */
const COVERAGE_EPSILON = 1e-9;

export function coverageHolds(before: Snapshot, after: Snapshot): GuardrailResult[] {
  return (["lines", "branches"] as const).flatMap((k) => {
    const [b, a] = [before[k], after[k]];
    if (b == null || a == null) return [];
    return [{ rule: `coverage.${k}`, ok: b - a <= COVERAGE_TOLERANCE + COVERAGE_EPSILON, detail: `${b}% -> ${a}%` }];
  });
}

/** Fewer tests fail, unless the change declares that many exact duplicates removed. */
export function testCountHolds(before: Snapshot, after: Snapshot, declaredDuplicates = 0): GuardrailResult[] {
  if (before.testCount == null || after.testCount == null) return [];
  return [{ rule: "tests.count", ok: after.testCount >= before.testCount - declaredDuplicates, detail: `${before.testCount} -> ${after.testCount} (declared duplicates: ${declaredDuplicates})` }];
}

/** A line that skips or disables a test, in any of the runners Wit reads. */
export const SKIP_PATTERNS = [/\b(it|test|describe)\.skip\s*\(/, /\bx(it|test|describe)\s*\(/, /@(Ignore|Disabled)\b/, /@pytest\.mark\.skip/, /\{\s*skip\s*:\s*true/];
const ASSERT_PATTERN = /\b(assert|expect|should|verify|XCTAssert)\w*\s*[.(]|^-\s*assert\s+\S/;

/** Disabled tests or removed assertions in test files, one failure per line; else one pass. */
export function testsNotWeakened(unifiedDiff: string): GuardrailResult[] {
  const problems: GuardrailResult[] = [];
  let file = "";
  for (const line of unifiedDiff.split("\n")) {
    if (line.startsWith("+++ ")) {
      file = line.slice(4).replace(/^b\//, "");
      continue;
    }
    if (line.startsWith("--- ") || !isTestFile(file)) continue;
    if (line.startsWith("+") && SKIP_PATTERNS.some((p) => p.test(line))) problems.push({ rule: "tests.not-skipped", ok: false, detail: `${file}: ${line.slice(1).trim()}` });
    if (line.startsWith("-") && ASSERT_PATTERN.test(line)) problems.push({ rule: "tests.assertions-kept", ok: false, detail: `${file}: removed ${line.slice(1).trim()}` });
  }
  return problems.length ? problems : [{ rule: "tests.not-weakened", ok: true, detail: "no skipped tests or removed assertions" }];
}

const pct = (v: number | null | undefined) => (v == null ? null : Math.round(v * 1000) / 10);

/** Coverage and test count as of a moment (the last report run at or before it), from history. */
export function snapshotAt(history: ReturnType<typeof testHistory>, at: number): Snapshot {
  const cov = history.coverage.filter((c) => c.at <= at).at(-1);
  const run = history.runs.filter((r) => r.at <= at).at(-1);
  return { lines: pct(cov?.lines), branches: pct(cov?.branches), testCount: run ? run.tests : null };
}

/** The guardrails between two moments; by default the report run before the latest and the latest. */
export function guardrails(db: DatabaseSync, opts: { before?: number; diff?: string; declaredDuplicates?: number } = {}) {
  const h = testHistory(db);
  const times = [...new Set([...h.runs, ...h.coverage].map((p) => p.at))].sort((a, b) => a - b);
  const latest = times.at(-1) ?? 0;
  const beforeAt = opts.before ?? times.at(-2) ?? -1;
  const before = snapshotAt(h, beforeAt);
  const after = snapshotAt(h, latest);
  const results = [...coverageHolds(before, after), ...testCountHolds(before, after, opts.declaredDuplicates), ...(opts.diff ? testsNotWeakened(opts.diff) : [])];
  return { ok: results.every((r) => r.ok), before, after, results };
}
