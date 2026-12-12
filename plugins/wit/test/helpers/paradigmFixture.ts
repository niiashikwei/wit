// The seeded model every paradigm is checked against: frozen tool answers for every view
// (test/fixtures/paradigm-data.json) and the page states each view is rendered in.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { DEFINITIONS } from "../../src/core/definitions.ts";
import { KEY_NUMBERS, VIEWS } from "../../web/src/nav.js";

export const FIXTURES = join(import.meta.dirname, "..", "fixtures");
const seeded = JSON.parse(readFileSync(join(FIXTURES, "paradigm-data.json"), "utf8"));
/** The frozen tool answers, keyed by tool name. */
export const DATA: Record<string, any> = seeded.data;
/** The clock the fixture was made at. */
export const NOW: number = seeded.now;
export const DEFS = DEFINITIONS as any[];

/**
 * wit_quality's `code` section (src/analyze/codeAnalysis.ts) as the page gets it: two hotspots (one
 * with no coverage measured), the worst functions, patch coverage, a three-layer pyramid with one
 * layer's covered lines not measured, notes, scanned five minutes before NOW.
 */
export const CODE = {
  hotspots: [
    { path: "src/analyze/pyramid.ts", churn: 420, relativeChurn: 0.84, maxCyclomatic: 23, p90Cyclomatic: 12, nloc: 500, coverage: 0.62, score: 19.32 },
    { path: "web/src/nav.js", churn: 300, relativeChurn: 0.5, maxCyclomatic: 14, p90Cyclomatic: 8, nloc: 600, coverage: null, score: 7 },
  ],
  complexity: {
    functions: 240, over10Share: 0.075, p50: 3, p90: 9, max: 23, approximate: true, limit: 10,
    worst: [
      { path: "src/analyze/pyramid.ts", name: "classify", line: 212, cyclomatic: 23, cognitive: 31, nesting: 4 },
      { path: "web/src/nav.js", name: "search", line: 563, cyclomatic: 14, cognitive: 18, nesting: 3 },
    ],
  },
  patchCoverage: { value: 0.71, changedLines: 820, measuredLines: 700, coveredLines: 497, files: 12, approximate: true },
  pyramid: {
    tests: 120, unitShare: 0.7, shape: "classic", inversion: false,
    layers: [
      { layer: "unit", tests: 84, share: 0.7, runtimeShare: 0.2, coverageShare: 0.6 },
      { layer: "integration", tests: 30, share: 0.25, runtimeShare: 0.5, coverageShare: 0.3 },
      { layer: "e2e", tests: 6, share: 0.05, runtimeShare: 0.3, coverageShare: null },
    ],
    confidence: { tests: 120, explicit: 0.4, assumed: 0.35 },
  },
  notes: [
    "Complexity figures are approximate: a token-based scanner, not a parser. Test files are scanned but left out of hotspots and complexity.",
    "Patch coverage is estimated from file-level coverage: each changed file's added lines are taken as covered at that file's line rate.",
  ],
  scannedAt: NOW - 5 * 60_000, filesScanned: 180, filesSkipped: 4, pending: 0, approximate: true,
};
DATA.wit_quality = { ...DATA.wit_quality, code: CODE };

/** Each page state a view is pinned in: the default, each "Why?" open, details shown, a product lens, still loading. */
export function states(view: string): { key: string; s: Record<string, any>; data: Record<string, any> }[] {
  const base: Record<string, any> = { canApply: true, discover: { dismissed: [], scanning: false, now: NOW }, coachLine: view === "overview" ? "You named files in 9 of 10 prompts." : null };
  const out = [{ key: view, s: base, data: DATA }];
  for (const k of (KEY_NUMBERS as any)[view] ?? []) out.push({ key: `${view}?metric=${k.id}`, s: { ...base, metric: k.id }, data: DATA });
  out.push({ key: `${view}?details=1`, s: { ...base, details: true }, data: DATA });
  out.push({ key: `${view}?product=codex`, s: { ...base, product: "codex" }, data: DATA });
  out.push({ key: `${view}?readonly`, s: { ...base, canApply: false }, data: DATA });
  out.push({ key: `${view}#loading`, s: base, data: {} });
  return out;
}

/** Every view but the Glossary (whose content is the glossary itself, not a summary). */
export const SUMMARY_VIEWS: string[] = VIEWS.map((v: any) => v.key).filter((k: string) => k !== "glossary");
