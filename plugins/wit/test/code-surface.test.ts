// The Code analysis section on the surfaces (CODE-9): wit_quality's `code` answer (API, MCP, page), the
// `wit quality` text, and the section's metric definitions.
import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { codeView, project, refreshSdlc, TOOLS } from "../src/surfaces/api.ts";
import { handle } from "../src/surfaces/mcp.ts";
import { codeSummary, type Io, main } from "../src/surfaces/cli.ts";
import { DEFINITIONS, definition } from "../src/core/definitions.ts";
import { BUDGET_MS, type ScanOptions, type ScanResult } from "../src/collect/codescan.ts";
import type { DatabaseSync } from "node:sqlite";
import { DAY, Repo, tmp } from "./sdlc-helpers.ts";

const NOW = Date.now();
const quality = TOOLS.find((t) => t.name === "wit_quality")!;
const HOT = `export function route(a, b, c) {\n${Array.from({ length: 12 }, (_, i) => `  if (a === ${i} && b) return ${i};`).join("\n")}\n  return c ? 1 : 0;\n}\n`;

function fixture() {
  const r = new Repo();
  r.write("src/router.ts", HOT);
  r.write("src/util.ts", "export const id = (x) => x;\n");
  r.write("tests/test_router.py", "def test_route():\n    assert True\n");
  r.commit("Add router", {}, NOW - 2 * DAY);
  r.commit("Tune router", { "src/router.ts": `${HOT}// tuned\n` }, NOW - DAY);
  r.write("coverage/lcov.info", "SF:src/router.ts\nLF:20\nLH:15\nend_of_record\n");
  return r;
}

const ENV = ["WIT_DB", "WIT_HOME"] as const;
const saved = Object.fromEntries(ENV.map((k) => [k, process.env[k]]));
before(() => {
  process.env.WIT_DB = ":memory:";
  process.env.WIT_HOME = tmp();
});
after(() => {
  for (const k of ENV) if (saved[k] === undefined) delete process.env[k];
  else process.env[k] = saved[k];
});

// @req CODE-9
test("wit_quality carries the code section: scanned on first ask, rescanned at most every 15 s, over MCP too", () => {
  const r = fixture();
  const p = project(r.root, { db: ":memory:", projectsDir: tmp() });
  refreshSdlc(p, NOW);
  const q = quality.run(p, { range: "30d" }, NOW) as { commits: number; code: ReturnType<typeof codeView> };
  assert.ok(q.commits >= 2, "the rest of the answer is unchanged");
  const c = q.code;
  assert.deepEqual(Object.keys(c), ["hotspots", "complexity", "patchCoverage", "pyramid", "notes", "scannedAt", "filesScanned", "filesSkipped", "pending", "approximate"]);
  assert.deepEqual([c.filesScanned, c.filesSkipped, c.pending], [3, 0, 0], "src/router.ts, src/util.ts and the Python test file");
  assert.equal(c.hotspots.length, 1);
  assert.deepEqual([c.hotspots[0]!.path, c.hotspots[0]!.maxCyclomatic, c.hotspots[0]!.coverage], ["src/router.ts", 26, 0.75]);
  assert.deepEqual([c.complexity.functions, c.complexity.max, c.complexity.worst[0]!.path], [2, 26, "src/router.ts"]);
  assert.equal(c.pyramid.tests, 1);
  // Only router.ts is measured, at 75%.
  assert.equal(c.patchCoverage.value, 0.75);
  const util = () => (p.db.prepare("select max_cyclomatic as m from code_files where path = 'src/util.ts'").get() as { m: number }).m;
  assert.equal(util(), 1);
  r.write("src/util.ts", "export const id = (x) => (x ? x : null);\n");
  codeView(p, "30d", NOW + 5_000);
  assert.equal(util(), 1, "not rescanned within 15 s");
  codeView(p, "30d", NOW + 20_000);
  assert.equal(util(), 2, "rescanned after 15 s");
  const list = handle({ jsonrpc: "2.0", id: 1, method: "tools/list" }, { call: () => null }) as { result: { tools: { name: string; description: string; annotations: { readOnlyHint: boolean } }[] } };
  const t = list.result.tools.find((x) => x.name === "wit_quality")!;
  assert.equal(t.annotations.readOnlyHint, true);
  assert.match(t.description, /code\.hotspots/);
  assert.ok(!list.result.tools.some((x) => x.name === "wit_code"), "no new tool: the section fits in wit_quality");
});

/** Captures what a command prints. */
function io() {
  const out: string[] = [];
  const err: string[] = [];
  return { out, err, io: { log: (l: string) => void out.push(l), error: (l: string) => void err.push(l), status: () => {}, exit: () => {} } satisfies Partial<Io> };
}

// @req CODE-9
test("wit quality prints the code section as short text", async () => {
  const r = fixture();
  const c = io();
  await main(["quality", "--project", r.root, "--range", "30d"], c.io);
  const text = c.out.join("\n");
  assert.match(text, /^Code analysis \(approximate\): 3 files scanned, 0 skipped/);
  assert.match(text, /Hotspots: 1\n {2}src\/router\.ts: relative churn [\d.]+, max cyclomatic 26, coverage 75%/);
  assert.match(text, /Complexity: 2 functions, 50% over 10 · p50 1 · p90 26 · max 26/);
  assert.match(text, /Patch coverage: 75% of \d+ changed lines measured \(estimated/);
  assert.match(text, /Test pyramid: 1 test · unit 100% · integration 0% · e2e 0% \(classic\)/);
  assert.deepEqual(c.err, []);
});

// @req CODE-9
test("the text says what is missing, and why, rather than printing zeros", () => {
  const empty = {
    hotspots: [],
    complexity: { functions: 0, over10Share: null, p50: null, p90: null, max: null, worst: [], approximate: true, limit: 10, reason: "the code has not been scanned yet" },
    patchCoverage: { value: null, changedLines: 0, measuredLines: 0, coveredLines: null, files: 0, approximate: true, reason: "no source lines added in the range" },
    pyramid: { tests: 0, unitShare: null, shape: null, inversion: false, layers: [], confidence: null, reason: "no tests found" },
    notes: ["The code has not been scanned yet."],
    scannedAt: null,
    filesScanned: 0,
    filesSkipped: 0,
    pending: 4,
    approximate: true,
  } as unknown as ReturnType<typeof codeView>;
  assert.deepEqual(codeSummary(empty).split("\n"), [
    "Code analysis (approximate): 0 files scanned, 0 skipped, 4 still to scan",
    "Hotspots: none",
    "Complexity: not measured (the code has not been scanned yet)",
    "Patch coverage: not measured (no source lines added in the range)",
    "Test pyramid: not measured (no tests found)",
    "- The code has not been scanned yet.",
  ]);
  const layers = [
    { layer: "unit", tests: 1, share: 0.25, runtimeShare: null, coverageShare: null },
    { layer: "integration", tests: 0, share: 0, runtimeShare: null, coverageShare: null },
    { layer: "e2e", tests: 3, share: 0.75, runtimeShare: null, coverageShare: null },
  ];
  const some = {
    ...empty,
    hotspots: [{ path: "a.ts", churn: 9, relativeChurn: 1.5, maxCyclomatic: 12, p90Cyclomatic: 12, nloc: 6, coverage: null, score: 18 }],
    complexity: { ...empty.complexity, functions: 1, over10Share: 1, p50: 12, p90: 12, max: 12, worst: [{ path: "a.ts", name: "f", line: 3, cyclomatic: 12, cognitive: 4, nesting: 1 }], reason: undefined },
    pyramid: { tests: 4, unitShare: 0.25, shape: "inverted", inversion: true, layers, confidence: { tests: 4, explicit: 0, assumed: 1 } },
    notes: [],
    pending: 0,
  } as unknown as ReturnType<typeof codeView>;
  assert.deepEqual(codeSummary(some).split("\n"), [
    "Code analysis (approximate): 0 files scanned, 0 skipped",
    "Hotspots: 1",
    "  a.ts: relative churn 1.5, max cyclomatic 12, coverage not measured",
    "Complexity: 1 functions, 100% over 10 · p50 12 · p90 12 · max 12",
    "  worst: a.ts:3 f (cyclomatic 12, cognitive 4)",
    "Patch coverage: not measured (no source lines added in the range)",
    "Test pyramid: 4 tests · unit 25% · integration 0% · e2e 75% (differs from the classic pyramid)",
  ]);
});

// @req CODE-9 UI-34
test("the Code analysis metrics are defined under Code (hotspots and complexity on the Map, the pyramid and patch coverage on Tests), with provisional bands and existing related ids", () => {
  const ids = ["code.hotspots", "code.complexity", "code.patchCoverage", "code.pyramidShape"];
  for (const id of ids) {
    const d = definition(id)!;
    assert.ok(d, id);
    assert.equal(d.view, "code");
    for (const r of d.related) assert.ok(definition(r), `${id} → ${r}`);
  }
  assert.deepEqual(ids.map((id) => [definition(id)!.group, definition(id)!.pic ?? null]), [["Code analysis", null], ["Code analysis", null], ["Test coverage", "tests"], ["Code analysis", "tests"]]);
  assert.deepEqual(definition("code.hotspots")!.bands, { good: 0, ok: 5 });
  assert.deepEqual(definition("code.complexity")!.bands, { good: 0.05, ok: 0.1 });
  assert.deepEqual(definition("code.patchCoverage")!.bands, { good: 0.8, ok: 0.6 });
  assert.equal(definition("code.pyramidShape")!.bands, undefined);
  assert.equal(definition("code.pyramidShape")!.direction, "neutral");
  for (const id of ["code.hotspots", "code.complexity", "code.patchCoverage"]) assert.match(definition(id)!.definition, /provisional/i, id);
  assert.equal(DEFINITIONS.filter((d) => d.group === "Code analysis").length, 5, "2.14 adds code.designBreaks, SOLID's likely L and I");
  assert.deepEqual(
    Object.entries(quality.metrics!).filter(([, id]) => id.startsWith("code.")),
    [["code.hotspots", "code.hotspots"], ["code.complexity.over10Share", "code.complexity"], ["code.patchCoverage.value", "code.patchCoverage"], ["code.pyramid.unitShare", "code.pyramidShape"]],
  );
});

/** A scanner that records its calls and scans nothing. */
function fakeScanner() {
  const calls: { db: DatabaseSync; root: string; opts: ScanOptions }[] = [];
  const scan = (db: DatabaseSync, root: string, opts: ScanOptions = {}): ScanResult => {
    calls.push({ db, root, opts });
    return { listed: 0, scanned: 0, skipped: 0, cached: 0, removed: 0, pending: 0, complete: true };
  };
  return { calls, scan };
}

// @req CODE-9
test("codeView takes its scanner and clock injected: one scan per project per 15 s, with the 1.5 s budget and the clock passed through", () => {
  const p = project(fixture().root, { db: ":memory:", projectsDir: tmp() });
  const q = project(fixture().root, { db: ":memory:", projectsDir: tmp() });
  const f = fakeScanner();
  const clock = () => 7;
  codeView(p, "30d", NOW, { scan: f.scan, clock });
  assert.equal(f.calls.length, 1, "the first ask scans");
  assert.deepEqual([f.calls[0]!.db, f.calls[0]!.root, f.calls[0]!.opts.budgetMs, f.calls[0]!.opts.now], [p.db, p.root, BUDGET_MS, clock]);
  assert.equal(BUDGET_MS, 1500);
  codeView(p, "30d", NOW + 14_999, { scan: f.scan, clock });
  assert.equal(f.calls.length, 1, "not again within 15 s");
  codeView(q, "30d", NOW + 14_999, { scan: f.scan, clock });
  assert.equal(f.calls.length, 2, "the throttle is per project");
  codeView(p, "30d", NOW + 15_000, { scan: f.scan, clock });
  assert.equal(f.calls.length, 3, "again after 15 s");
  codeView(p, "30d", NOW + 15_001, { scan: f.scan, minMs: 0, budgetMs: 40 });
  assert.deepEqual([f.calls.length, f.calls[3]!.opts.budgetMs], [4, 40], "the throttle and budget are settings");
});

// @req CODE-9
test("a scanner that fails does not break the read: the section answers from the store, and the next scan waits its 15 s", () => {
  const p = project(fixture().root, { db: ":memory:", projectsDir: tmp() });
  let tries = 0;
  const scan = (): ScanResult => {
    tries++;
    throw new Error("database is locked");
  };
  const c = codeView(p, "30d", NOW, { scan });
  assert.equal(tries, 1);
  assert.deepEqual([c.filesScanned, c.scannedAt, c.complexity.functions], [0, null, 0]);
  assert.ok(c.notes.includes("The code has not been scanned yet."));
  codeView(p, "30d", NOW + 1_000, { scan });
  assert.equal(tries, 1, "a failed scan is throttled like any other");
});

// @req CODE-9
test("codeView reads through the injected analysis with the range, the pyramid and the generated-file test", () => {
  const p = project(fixture().root, { db: ":memory:", projectsDir: tmp() });
  const seen: unknown[] = [];
  const answer = { stub: true } as unknown as ReturnType<typeof codeView>;
  const analyse = (db: DatabaseSync, opts: Record<string, unknown>) => {
    seen.push(db, opts);
    return answer;
  };
  const out = codeView(p, "7d", NOW, { scan: fakeScanner().scan, analyse: analyse as never });
  assert.equal(out, answer);
  const opts = seen[1] as { from: number; now: number; pyramid: { node: { tests: number } }; generated: (path: string) => boolean };
  assert.equal(seen[0], p.db);
  assert.deepEqual([opts.from, opts.now], [NOW - 7 * DAY, NOW]);
  assert.equal(opts.pyramid.node.tests, 1);
  assert.equal(opts.generated("src/router.ts"), false);
  assert.equal(opts.generated("package-lock.json"), true);
});
