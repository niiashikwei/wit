// The seeded model every paradigm is checked against: frozen tool answers for every view
// (test/fixtures/paradigm-data.json) and the page states each view is rendered in.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { DEFINITIONS } from "../../src/core/definitions.ts";
import { keyNumbersFor, VIEWS } from "../../web/src/nav.js";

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

/**
 * wit_briefing's answer with two switches among the changes: Gemini's (expected $72) counted, Codex's
 * ($63) instead of it, so in no total: $465 + $72 = $537, from 4 of the 5 priced.
 */
export function switchedBriefing(): Record<string, any> {
  const b = JSON.parse(JSON.stringify(DATA.wit_briefing));
  const at = b.items.findIndex((x: any) => x.id === "agent-model-x");
  const sw = (id: string, label: string, worth: number, expected: number, alternativeTo: string | null) => ({
    ...b.items[at], id: `switch:${id}`, title: `Move more work to ${label}`, kind: "Switch", source: "discover", valueUsdMonth: { low: worth, high: worth }, confidence: 0.9, confidenceSource: "grade", expectedUsdMonth: expected, alternativeTo,
  });
  b.items.splice(at, 1, sw("gemini", "Gemini CLI", 80, 72, null), b.items[at], sw("codex", "Codex CLI", 70, 63, "switch:gemini"));
  b.items = b.items.map((x: any, k: number) => ({ ...x, rank: k + 1 }));
  b.totals = { ...b.totals, priced: 5, expectedUsdMonth: 537, tokenUsd: 140 };
  return b;
}

/** A module as wit_codebase lists it (src/analyze/codebaseTypes.ts ModuleNode). */
const mod = (path: string, o: Record<string, unknown> = {}) => ({ path, name: path.split("/").pop() || path, files: 4, nloc: 400, functions: 30, symbols: 6, maxCyclomatic: 8, churn: 120, coverage: 0.8, hotspots: 0, fanIn: 1, fanOut: 1, instability: 0.5, children: [], ...o });
const scanned = { files: 180, skipped: 4, at: NOW - 5 * 60_000, pending: 0 };
/** A file on the Map as wit_codebase gives it (src/analyze/codebaseTypes.ts MapFile). */
const mfile = (path: string, group: string, bytes: number, o: Record<string, unknown> = {}) => ({ path, group, bytes, scanned: true, nloc: Math.round(bytes / 30), complexity: 6, churn: 40, coverage: 0.8, who: null, flags: [], ...o });
const obs = (family: string) => ({ family, observed: true });
/** The Map's files (HEAD's tree): one not scanned, one with markup in its path, flags in every family. */
const MAP_FILES = [
  mfile("Dockerfile", "", 800, { scanned: false, nloc: null, complexity: null, coverage: null }),
  mfile("src/<b>x</b>/y.ts", "src/<b>x</b>", 1500, { coverage: null }),
  mfile("src/analyze/code/scan.ts", "src/analyze", 9000, { complexity: 9 }),
  mfile("src/analyze/dora.ts", "src/analyze", 7000, { coverage: null }),
  mfile("src/analyze/pyramid.ts", "src/analyze", 16000, { complexity: 23, coverage: 0.62, churn: 420, who: "claude-code", flags: [obs("cycles"), obs("complexity"), obs("hotspot")] }),
  mfile("src/core/store.ts", "src/core", 6000, { flags: [obs("coupling"), obs("cycles")] }),
  mfile("src/surfaces/api.ts", "src/surfaces", 12000, { nloc: 450, who: "codex", flags: [{ family: "solid", observed: false }] }),
];
/**
 * wit_codebase's answers (CodebaseAnswer) at each level: the system with four modules, a cycle between
 * analyze and core, a rule break and ranked insights; the module src/analyze; the file
 * src/analyze/pyramid.ts; its function classify. One module's name carries markup, which must stay text.
 */
export const CODEBASE: Record<string, any> = {
  system: {
    level: "system", focus: "", depth: 1, scanned, approximate: true, notes: [],
    key: { modules: 4, cycles: 1, ruleBreaks: 1, hotspots: 2 },
    modules: [
      mod("src/surfaces", { nloc: 900, maxCyclomatic: 14, fanIn: 0, fanOut: 2, instability: 1 }),
      mod("src/analyze", { nloc: 2400, maxCyclomatic: 23, hotspots: 2, coverage: 0.62, fanIn: 2, fanOut: 1 }),
      mod("src/core", { nloc: 700, fanIn: 2, fanOut: 1 }),
      mod("src/<b>x</b>", { name: "<b>x</b>", nloc: 50, coverage: null, maxCyclomatic: null, fanIn: 0, fanOut: 1, instability: 1 }),
    ],
    edges: [
      { from: "src/surfaces", to: "src/analyze", weight: 12, cyclic: false },
      { from: "src/surfaces", to: "src/core", weight: 5, cyclic: false },
      { from: "src/analyze", to: "src/core", weight: 9, cyclic: true },
      { from: "src/core", to: "src/analyze", weight: 1, cyclic: true },
      { from: "src/<b>x</b>", to: "src/core", weight: 2, cyclic: false },
    ],
    cycles: [{ members: ["src/analyze", "src/core"], edges: 10 }],
    ruleBreaks: [{ rule: "src/core/** mustNot src/analyze/**", from: "src/core/store.ts", to: "src/analyze/pyramid.ts", line: 14, spec: "../analyze/pyramid.ts" }],
    insights: [
      { kind: "cycle", severity: "bad", title: "analyze and core import each other", evidence: "10 imports in a cycle of 2 modules", focus: "src/analyze", metric: "arch.cycles" },
      { kind: "rule", severity: "bad", title: "core imports analyze, against a rule", evidence: "src/core/store.ts:14 imports ../analyze/pyramid.ts", focus: "src/core/store.ts", metric: "arch.ruleBreaks" },
      { kind: "hotspot-in-hub", severity: "warn", title: "pyramid.ts is a hotspot inside a hub", evidence: "420 lines changed, complexity 23", focus: "src/analyze/pyramid.ts", metric: "code.hotspots" },
      { kind: "external", severity: "info", title: "node:fs is used by 40 files", evidence: "the most-used package", focus: "", metric: "arch.modules" },
    ],
    external: [{ name: "node:fs", files: 40 }, { name: "@scope/pkg", files: 3 }],
    map: { files: MAP_FILES, other: 3, capped: 0 },
  },
};
CODEBASE.module = {
  ...CODEBASE.system, level: "module", focus: "src/analyze",
  modules: [mod("src/analyze/code", { nloc: 800, hotspots: 1 }), mod("src/analyze/pyramid.ts", { name: "pyramid.ts", files: 1, nloc: 500, maxCyclomatic: 23, hotspots: 1, coverage: 0.62 }), mod("src/analyze/dora.ts", { name: "dora.ts", files: 1, nloc: 300, coverage: null })],
  edges: [
    { from: "src/analyze/pyramid.ts", to: "src/analyze/code", weight: 3, cyclic: false },
    { from: "src/analyze/dora.ts", to: "src/analyze/code", weight: 1, cyclic: false },
    { from: "src/analyze/pyramid.ts", to: "src/core", weight: 9, cyclic: true },
    { from: "src/core", to: "src/analyze/code", weight: 1, cyclic: true },
    { from: "src/surfaces", to: "src/analyze/pyramid.ts", weight: 12, cyclic: false },
  ],
  insights: [CODEBASE.system.insights[0], CODEBASE.system.insights[2]],
  ruleBreaks: [],
  map: { files: MAP_FILES.filter((f) => f.group.startsWith("src/analyze")).map((f) => ({ ...f, group: f.path.startsWith("src/analyze/code/") ? "src/analyze/code" : "src/analyze" })), other: 0, capped: 0 },
};
CODEBASE.file = {
  ...CODEBASE.system, level: "file", focus: "src/analyze/pyramid.ts", modules: [], edges: [], cycles: [], ruleBreaks: [], insights: [CODEBASE.system.insights[2]],
  file: {
    path: "src/analyze/pyramid.ts", language: "typescript", nloc: 500,
    imports: [{ target: "src/analyze/code/scan.ts", spec: "./code/scan.ts", line: 3, external: false }, { target: "node:fs", spec: "node:fs", line: 1, external: true }],
    importers: [{ path: "src/surfaces/api.ts", line: 22 }],
    symbols: [{ name: "Layer", kind: "type", line: 8, exported: true }, { name: "classify", kind: "function", line: 212, exported: true }, { name: "Inner", kind: "interface", line: 30, exported: false }],
    functions: [{ name: "classify", startLine: 212, cyclomatic: 23, cognitive: 31, nloc: 80, flags: [{ family: "complexity", observed: true }] }, { name: "layerOf", startLine: 40, cyclomatic: 4, cognitive: 3, nloc: 12, flags: [] }],
    churn: 420, coverage: 0.62, hotspot: true, claude: { reads: 14, edits: 3 },
  },
};
CODEBASE.function = {
  // A function's answer carries its file (ARCH-23: the symbol level draws it).
  ...CODEBASE.file, level: "function", focus: "src/analyze/pyramid.ts#classify", insights: [],
  fn: { path: "src/analyze/pyramid.ts", name: "classify", startLine: 212, endLine: 300, nloc: 80, params: 2, cyclomatic: 23, cognitive: 31, nesting: 4 },
};
/** No scan yet: nothing counted, a scan started with files pending. */
CODEBASE.none = { ...CODEBASE.system, scanned: { files: 0, skipped: 0, at: null, pending: 12 }, key: { modules: 0, cycles: 0, ruleBreaks: 0, hotspots: 0 }, modules: [], edges: [], cycles: [], ruleBreaks: [], insights: [], external: [] };
DATA.wit_codebase = CODEBASE.system;

/**
 * Each page state a view is pinned in: the default, each "Why?" open, details shown, a product lens,
 * still loading; on the Code tab the Map's, then Tests' (what the Quality tab was) as `code?pic=tests…`
 * and Delivery's (what the Flow tab was) as `code?pic=delivery…`.
 */
export function states(view: string): { key: string; s: Record<string, any>; data: Record<string, any> }[] {
  const base: Record<string, any> = { canApply: true, discover: { dismissed: [], scanning: false, now: NOW }, coachLine: view === "overview" ? "You named files in 9 of 10 prompts." : null };
  const out = [{ key: view, s: base, data: DATA }];
  for (const k of keyNumbersFor(view, null)) out.push({ key: `${view}?metric=${k.id}`, s: { ...base, metric: k.id }, data: DATA });
  out.push({ key: `${view}?details=1`, s: { ...base, details: true }, data: DATA });
  out.push({ key: `${view}?product=codex`, s: { ...base, product: "codex" }, data: DATA });
  out.push({ key: `${view}?readonly`, s: { ...base, canApply: false }, data: DATA });
  out.push({ key: `${view}#loading`, s: base, data: {} });
  // The Code view at each level (focus in the URL, the answer for it), in its other pictures, with no scan, and while a new focus is read.
  if (view === "code") {
    const tests = { ...base, pic: "tests" };
    out.push({ key: "code?pic=tests", s: tests, data: DATA });
    for (const k of keyNumbersFor("code", "tests")) out.push({ key: `code?pic=tests&metric=${k.id}`, s: { ...tests, metric: k.id }, data: DATA });
    out.push({ key: "code?pic=tests&details=1", s: { ...tests, details: true }, data: DATA });
    out.push({ key: "code?pic=tests&product=codex", s: { ...tests, product: "codex" }, data: DATA });
    out.push({ key: "code?pic=tests&readonly", s: { ...tests, canApply: false }, data: DATA });
    out.push({ key: "code?pic=tests#loading", s: tests, data: {} });
    // Code › Delivery (what the Flow tab was, FLOW-14) in the same states.
    const dl = { ...base, pic: "delivery" };
    out.push({ key: "code?pic=delivery", s: dl, data: DATA });
    for (const k of keyNumbersFor("code", "delivery")) out.push({ key: `code?pic=delivery&metric=${k.id}`, s: { ...dl, metric: k.id }, data: DATA });
    out.push({ key: "code?pic=delivery&details=1", s: { ...dl, details: true }, data: DATA });
    out.push({ key: "code?pic=delivery&product=codex", s: { ...dl, product: "codex" }, data: DATA });
    out.push({ key: "code?pic=delivery&readonly", s: { ...dl, canApply: false }, data: DATA });
    out.push({ key: "code?pic=delivery#loading", s: dl, data: {} });
    const at = (key: string, s: Record<string, any>, answer: any) => out.push({ key, s: { ...base, ...s }, data: { ...DATA, wit_codebase: answer } });
    at("code?focus=src/analyze", { focus: "src/analyze" }, CODEBASE.module);
    at("code?focus=src/analyze/pyramid.ts", { focus: "src/analyze/pyramid.ts" }, CODEBASE.file);
    at("code?focus=src/analyze/pyramid.ts#classify", { focus: "src/analyze/pyramid.ts#classify" }, CODEBASE.function);
    at("code?colour=coverage", { colour: "coverage" }, CODEBASE.system);
    at("code?pic=deps", { pic: "deps" }, CODEBASE.system);
    at("code?pic=matrix", { pic: "matrix" }, CODEBASE.system);
    at("code?pic=deps&details=1", { pic: "deps", details: true }, CODEBASE.system);
    at("code#noscan", {}, CODEBASE.none);
    at("code?focus=src/core#reading", { focus: "src/core" }, CODEBASE.system);
  }
  return out;
}

/** Every view but the Glossary (whose content is the glossary itself, not a summary). */
export const SUMMARY_VIEWS: string[] = VIEWS.map((v: any) => v.key).filter((k: string) => k !== "glossary");
