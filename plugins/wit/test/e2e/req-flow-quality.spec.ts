/**
 * Quality's requirements, now on Code › Tests (UI-34), end to end (QUAL-1, QUAL-3, QUAL-5, QUAL-6, PYR-2, PYR-3, CODE-6..CODE-9), in
 * headless Chrome against a project seeded with source, tests in three layers, two JUnit runs and
 * coverage (req-flow-quality-seed.ts). The fixture stamps every file to one instant, which would fold
 * the two test runs into one; so this file puts the reports back at their run times and serves the
 * project with its own server (the same serve.ts under the same frozen clock). Every expected figure
 * comes from the tools' own answers (answersFor), formatted the way the page formats them.
 *
 * Run: npm run build && npx playwright test req-flow-quality
 */
import { expect } from "@playwright/test";
import assert from "node:assert/strict";
import { spawn, type ChildProcess } from "node:child_process";
import { join } from "node:path";
import { fmtMs, fmtNum, fmtPct, fmtUnit, STATUS_LABEL } from "../../web/src/format.js";
import { answersFor, NOW, openPage, settle, uiTest, type Page, type Suite } from "./fixtures.ts";
import { restampReports, seedQuality } from "./req-flow-quality-seed.ts";

const E2E = import.meta.dirname;
const base = uiTest("wit-qual", { extra: seedQuality });

/** This file's own server: the fixture's project with its reports at their run times, read fresh. */
const test = base.extend<{ Q: Suite }, { own: { base: string } }>({
  own: [async ({ served }, use) => {
    if (!served.root) return use({ base: "" });
    restampReports(served.root);
    const child: ChildProcess = spawn(process.execPath, ["--no-warnings", "--import", join(E2E, "clock.ts"), join(E2E, "serve.ts")], { env: served.env, stdio: ["ignore", "pipe", "pipe"] });
    const port = await new Promise<number>((ok, fail) => {
      let out = "";
      child.stdout!.on("data", (c) => { out += c; const m = out.match(/port (\d+)/); if (m) ok(Number(m[1])); });
      child.once("exit", (code) => fail(new Error(`the quality server exited (${code}) before listening`)));
    });
    const b = `http://localhost:${port}/`;
    // Its first reads (the store, the scan) before any page waits on them.
    for (const t of ["wit_quality?range=7d", "wit_tests?grouping=layer", "wit_health?range=7d", "wit_improvements?range=7d"]) await fetch(`${b}api/${t}`);
    await use({ base: b });
    child.kill();
  }, { scope: "worker" }],
  Q: async ({ S, own }, use) => use({ ...S, base: own.base }),
});

type Node = { key: string; label: string; tests: number; passed: number; failed: number; skipped: number; notRun: number; flaky: number; durationMs: number; coverage: { lines: number; branches: number | null } | null; coverageScope: string | null; children?: Node[]; leaf?: { line: number; status: string | null; flaky: boolean; rule: string; confidence: number; assumed: boolean; kind: string } };
type Tests = { node: Node; pyramid: Node; levels: string[]; layers: { layer: string; tests: number; share: number | null; runtimeShare: number | null; coverageShare: number | null }[]; confidence: { tests: number; explicit: number | null; assumed: number | null }; inversion: boolean; flaky: { name: string; file: string }[]; failing: { name: string }[] };
const tests = (Q: Suite, grouping: string, path = "") => answersFor(Q, [["wit_tests", { grouping, ...(path ? { path } : {}) }]])[0] as Tests;
const covText = (n: Node) => (n.coverage ? `${fmtPct(n.coverage.lines)} lines${n.coverage.branches != null ? ` · ${fmtPct(n.coverage.branches)} branches` : ""}` : "–");
const LAYER: Record<string, string> = { unit: "Unit", integration: "Integration", e2e: "End-to-end" };
const text = (page: Page, sel: string) => page.$eval(sel, (e) => (e as HTMLElement).innerText.replace(/\s+/g, " ").trim());

/** The rows of the drill-down table in the tests section, as their cells. */
const rows = (page: Page) => page.$$eval("#v-tests .ltbl tbody tr", (trs) => trs.map((tr) => [...tr.querySelectorAll("td")].map((td) => (td as HTMLElement).innerText.replace(/\s+/g, " ").trim())));
/** What a group's row should read: label, tests, passed, failed, not run, flaky, coverage, time. */
const rowOf = (c: Node) => [c.label, String(c.tests), String(c.passed), String(c.failed), String(c.notRun), String(c.flaky), covText(c), fmtMs(c.durationMs)];

/** Clicks a drill-down target and waits for the crumb trail to end in `crumb`. */
async function drill(page: Page, sel: string, crumb: string) {
  await page.click(sel);
  await page.waitForFunction((c) => [...document.querySelectorAll("#v-tests .crumbs .crumb")].at(-1)?.textContent === c, crumb, { timeout: 20_000 });
  await settle(page);
}

// @req QUAL-1
test("the pyramid lists every test found in source with its latest result, drilling layer › module › file › class › test, each level with counts, results, flaky, time and named coverage", async ({ Q }) => {
  const top = tests(Q, "layer");
  const { page, errors } = await openPage(Q, "#code?pic=tests&details=1");
  await page.waitForSelector("#v-tests .pyr-side .kbtn");
  // Every test in the source: the four JS/TS files' seven and the Python test that never ran.
  expect(await text(page, "#v-tests .kpis .kpi")).toBe(`Tests here ${top.node.tests} ${top.node.passed} passed · ${top.node.failed} failed · ${top.node.skipped} skipped`);
  assert.deepEqual([top.node.tests, top.node.passed, top.node.failed, top.node.skipped, top.node.notRun], [8, 5, 1, 1, 1]);
  // Each layer: count, its coverage and which coverage it is, results.
  const side = await page.$$eval("#v-tests .pyr-side .kbtn", (bs) => bs.map((b) => (b as HTMLElement).innerText.replace(/\s+/g, " ").trim()));
  assert.deepEqual(side, top.node.children!.map((c) => `${LAYER[c.key]} ${fmtNum(c.tests)} ${covText(c)}${c.coverageScope ? ` (${c.coverageScope})` : ""} ${c.passed} passed · ${c.failed} failed · ${c.notRun} not run`));
  assert.deepEqual(side, ["Unit 3 60% lines (layer report) 1 passed · 1 failed · 1 not run", "Integration 1 82% lines (all code) 1 passed · 0 failed · 0 not run", "End-to-end 4 20% lines (layer report) 3 passed · 0 failed · 0 not run"]);

  // Unit › its modules: the TypeScript folder and the Python one.
  await drill(page, '#v-tests .kbtn[data-path="unit"]', "Unit");
  const unit = tests(Q, "layer", "unit");
  assert.deepEqual(await rows(page), unit.node.children!.map(rowOf));
  assert.deepEqual(unit.node.children!.map((c) => c.label).sort(), ["tests", "tests/unit"]);
  // › file › class › test.
  await drill(page, '#v-tests tr[data-path="unit|tests/unit"]', "tests/unit");
  assert.deepEqual(await rows(page), tests(Q, "layer", "unit|tests/unit").node.children!.map(rowOf));
  await drill(page, '#v-tests tr[data-path="unit|tests/unit|tests/unit/parser.test.ts"]', "tests/unit/parser.test.ts");
  const cls = tests(Q, "layer", "unit|tests/unit|tests/unit/parser.test.ts");
  assert.deepEqual(await rows(page), cls.node.children!.map(rowOf));
  assert.deepEqual(cls.node.children!.map((c) => c.label), ["Parser"]);
  await drill(page, '#v-tests tr[data-path="unit|tests/unit|tests/unit/parser.test.ts|Parser"]', "Parser");
  const leaves = tests(Q, "layer", "unit|tests/unit|tests/unit/parser.test.ts|Parser").node.children!;
  const cells = await rows(page);
  assert.deepEqual(cells.map((c) => c.slice(0, 4)), leaves.map((l) => [`${l.label}${l.leaf!.flaky ? " flaky" : ""}`, String(l.leaf!.line), `${l.leaf!.status === "passed" ? "✓" : "✕"} ${l.leaf!.status}`, fmtMs(l.durationMs)]));
  assert.deepEqual(cells.map((c) => c.slice(0, 3)), [["parses numbers", "3", "✓ passed"], ["rejects junk flaky", "4", "✕ failed"]]);
  // The Python test, found in source and never run, says so.
  await page.click('#v-tests .crumb[data-path="unit"]');
  await page.waitForSelector('#v-tests tr[data-path="unit|tests"]');
  await drill(page, '#v-tests tr[data-path="unit|tests"]', "tests");
  await drill(page, '#v-tests tr[data-path="unit|tests|tests/test_calc.py"]', "tests/test_calc.py");
  await drill(page, '#v-tests tr[data-path="unit|tests|tests/test_calc.py|(no class)"]', "(no class)");
  assert.deepEqual((await rows(page)).map((c) => c.slice(0, 3)), [["test_adds", "1", "– not run"]]);
  assert.deepEqual(errors, []);
  await page.close();
});

// @req QUAL-1
test("by feature, tests group by requirement tag, else by module, and drill feature › file › class › test", async ({ Q }) => {
  const { page, errors } = await openPage(Q, "#code?pic=tests&details=1");
  await page.waitForSelector("#v-tests .pyr-side .kbtn");
  await page.click('#v-tests button[data-action="group"][data-path="feature"]');
  await page.waitForFunction(() => document.querySelector('#v-tests button[data-path="feature"]')?.getAttribute("aria-pressed") === "true" && document.querySelector("#v-tests .crumbs .crumb")?.textContent === "All features");
  await settle(page);
  const feat = tests(Q, "feature");
  assert.deepEqual(await rows(page), feat.node.children!.map(rowOf));
  // "buys" carries @req SHOP-1; the other tests fall back to their module.
  assert.deepEqual(feat.node.children!.map((c) => [c.label, c.tests]).sort(), [["SHOP-1", 1], ["e2e", 3], ["tests", 1], ["tests/integration", 1], ["tests/unit", 2]]);
  await drill(page, '#v-tests tr[data-path="SHOP-1"]', "SHOP-1");
  assert.deepEqual(await rows(page), tests(Q, "feature", "SHOP-1").node.children!.map(rowOf));
  assert.deepEqual(errors, []);
  await page.close();
});

// @req QUAL-5
test("a test that passed and failed on the same commit is flaky; one that passed and was skipped is not", async ({ Q }) => {
  const t = tests(Q, "layer");
  assert.deepEqual(t.flaky.map((f) => f.name), ["rejects junk"]);
  const { page, errors } = await openPage(Q, "#code?pic=tests&details=1");
  // The key number, the tile and the unstable list all say one; the key number once the tests' answer is in ("No data yet" before it, under a loaded machine).
  await expect(page.getByRole("button", { name: /^Flaky tests / })).toHaveText(/Flaky tests\s*1\s*! Needs a look/);
  await page.waitForSelector("#v-tests .pyr-side .kbtn");
  expect(await text(page, "#v-tests .kpis .kpi:nth-child(4)")).toBe(`Flaky ${t.node.flaky} passed and failed in recent runs`);
  const unstable = await page.$$eval("#v-tests ul.plain li", (l) => l.map((x) => (x as HTMLElement).innerText.replace(/\s+/g, " ").trim()));
  assert.deepEqual(unstable.filter((l) => l.includes("flaky")), ["! flaky rejects junk tests/unit/parser.test.ts"]);
  // "pays" passed in run 1 and was skipped in run 2: skipped, never flaky.
  await drill(page, '#v-tests .kbtn[data-path="e2e"]', "End-to-end");
  await drill(page, '#v-tests tr[data-path="e2e|e2e"]', "e2e");
  await drill(page, '#v-tests tr[data-path="e2e|e2e|e2e/checkout.spec.ts"]', "e2e/checkout.spec.ts");
  await drill(page, '#v-tests tr[data-path="e2e|e2e|e2e/checkout.spec.ts|(no class)"]', "(no class)");
  const pays = (await rows(page)).find((c) => c[0]!.startsWith("pays"))!;
  assert.deepEqual(pays.slice(0, 3), ["pays", "4", "– skipped"]);
  assert.deepEqual(errors, []);
  await page.close();
});

// @req QUAL-6
test("guardrails from the report history: line coverage dropping more than 0.1 points breaks one, the test count holds, unmeasured branches are not judged", async ({ Q }) => {
  const g = (answersFor(Q, [["wit_improvements", { range: "7d" }]])[0] as { guardrails: { ok: boolean; results: { rule: string; ok: boolean; detail: string }[] } }).guardrails;
  assert.deepEqual(g.results.map((r) => [r.rule, r.ok]), [["coverage.lines", false], ["tests.count", true]]);
  const { page, errors } = await openPage(Q, "#code?pic=tests");
  const key = page.getByRole("button", { name: /^Guardrails / });
  // The key number fills in once wit_improvements answers: waited for, not read once.
  await expect(key).toHaveText(/Guardrails\s*Broken\s*✕ Bad/);
  // Why? lists each guardrail with its before and after.
  await key.click();
  await page.waitForSelector("#why-panel:not([hidden]) li");
  const lines = await page.$$eval("#why-panel li", (l) => l.map((x) => (x as HTMLElement).innerText.replace(/\s+/g, " ").trim()));
  assert.deepEqual(lines, g.results.map((r) => `${r.ok ? "✓ holds" : "✕ broken"} ${r.rule} ${r.detail}`));
  assert.deepEqual(lines, ["✕ broken coverage.lines 71.7% -> 55.1%", "✓ holds tests.count 7 -> 9 (declared duplicates: 0)"]);
  assert.deepEqual(errors, []);
  await page.close();
});

type Health = { score: number; measured: number; stages: { key: string; label: string; status: string; question: string; hint: string | null; metrics: { label: string; value: number | string | null; unit: string; target: string; status: string }[] }[] };

// @req QUAL-3
test("the health scorecard grades each SDLC stage by its worst measured metric, shows each target, says how to enable a stage with no data, and leaves never-run tests out", async ({ Q }) => {
  const h = answersFor(Q, [["wit_health", { range: "7d" }]])[0] as Health;
  assert.deepEqual(h.stages.map((s) => s.key), ["plan", "code", "review", "test", "build", "deploy", "operate", "ai"]);
  const { page, errors } = await openPage(Q, "#overview?details=1");
  await page.waitForSelector("#v-health .stages .stage");
  const shown = await page.$$eval("#v-health .stage", (as) => as.map((a) => (a as HTMLElement).innerText.replace(/\s+/g, " ").trim()));
  assert.equal(shown.length, 8);
  for (const [i, s] of h.stages.entries()) {
    const want = `${s.label} ${s.status === "good" ? "✓" : s.status === "warn" ? "!" : s.status === "bad" ? "✕" : "–"} ${STATUS_LABEL[s.status as "good"]} ${s.question} ${s.metrics.map((m) => `${m.label} ${fmtUnit(m.value, m.unit)} target ${m.target}`).join(" ")}${s.hint ? ` ${s.hint}` : ""}`;
    assert.equal(shown[i], want, s.key);
  }
  const test_ = h.stages.find((s) => s.key === "test")!;
  // The Test stage is as healthy as its worst number: coverage 82% is good, 1 failing of the 6 that ran is bad.
  assert.deepEqual(test_.metrics.map((m) => [m.label, fmtUnit(m.value, m.unit), m.status]), [["Line coverage", "82%", "good"], ["Changed code covered", "82%", "good"], ["Failing tests", "17%", "bad"], ["Flaky tests", "1", "warn"]]);
  assert.equal(test_.status, "bad");
  // Build & CI has no data and says how to turn it on.
  expect(shown[4]).toContain('Build & CI – No data Does CI stay green? CI runs passing – target ≥ 90% Turn on GitHub data with "gh": true in .claude/wit.json (uses the gh CLI).');
  expect(await page.$eval("#v-health .hero .eyebrow", (e) => e.textContent)).toBe(`SDLC health · ${h.measured} of 8 stages measured`);
  // Code › Tests' own "Failing tests" number reads the same share: the Python test that never ran and the skip don't count.
  await page.evaluate(() => { location.hash = "#code?pic=tests"; });
  await page.waitForFunction(() => !!document.querySelector('#sum-code [data-metric="tests.failingShare"]'));
  await expect(page.getByRole("button", { name: /^Failing tests / })).toHaveText(/Failing tests\s*17%\s*✕ Bad/);
  assert.deepEqual(errors, []);
  await page.close();
});

type Code = {
  hotspots: { path: string; churn: number; relativeChurn: number; maxCyclomatic: number; p90Cyclomatic: number; nloc: number; coverage: number | null; score: number }[];
  complexity: { functions: number; over10Share: number; p50: number; p90: number; max: number; limit: number; approximate: true; worst: { path: string; name: string; line: number; cyclomatic: number; cognitive: number; nesting: number }[] };
  patchCoverage: { value: number; changedLines: number; measuredLines: number; coveredLines: number; files: number; approximate: true };
  pyramid: { tests: number; unitShare: number; shape: string; inversion: boolean; layers: Tests["layers"]; confidence: Tests["confidence"] };
  notes: string[]; scannedAt: number; filesScanned: number; filesSkipped: number; pending: number;
};
const code = (Q: Suite) => (answersFor(Q, [["wit_quality", { range: "7d" }]])[0] as { code: Code }).code;
/** Opens Code › Tests' details at the Code analysis section. */
async function section(Q: Suite) {
  const o = await openPage(Q, "#code?pic=tests&details=1");
  await o.page.waitForSelector('#v-code [data-tile="coverage"]', { state: "visible", timeout: 20_000 });
  await settle(o.page);
  return o;
}
const tableRows = (page: Page, label: string) => page.$$eval(`#v-code .code-tbl[aria-label="${label}"] tbody tr`, (trs) => trs.map((tr) => [...tr.children].map((td) => (td as HTMLElement).innerText.trim())));
const pctOrNot = (v: number | null) => (v == null ? "not measured" : fmtPct(v));

// @req CODE-6
test("code hotspots: the changed source file in the top tenth for relative churn with a function over 10, with churn, max cyclomatic and coverage; test files left out", async ({ Q }) => {
  const c = code(Q);
  assert.equal(c.hotspots.length, 1);
  const h = c.hotspots[0]!;
  // parser.ts: added 22 lines over two commits on 19 code lines, max cyclomatic 12, 20 of its 25 lines covered.
  assert.deepEqual([h.path, h.churn, h.maxCyclomatic, h.coverage, h.score], ["src/parser.ts", 22, 12, 0.8, h.relativeChurn * 12]);
  assert.equal(h.relativeChurn, 22 / h.nloc);
  const { page, errors } = await section(Q);
  expect(await text(page, '#v-code [data-tile="hotspots"]')).toMatch(/^Hotspots 1 file changing often with complex code; top: src\/parser\.ts/);
  assert.deepEqual(await tableRows(page, "Hotspots"), c.hotspots.map((x) => [x.path, fmtNum(x.churn), fmtNum(x.maxCyclomatic), pctOrNot(x.coverage)]));
  // Changed test files churned as much, but are never hotspots.
  const all = await page.$eval("#v-code", (s) => (s as HTMLElement).innerText);
  for (const t of ["e2e/checkout.spec.ts", "tests/unit/parser.test.ts"]) assert.ok(!all.includes(t), t);
  assert.deepEqual(errors, []);
  await page.close();
});

// @req CODE-7
test("the complexity summary covers every scanned non-test function: share over 10, median, 90th percentile, max and the worst functions in order, marked approximate", async ({ Q }) => {
  const x = code(Q).complexity;
  assert.deepEqual([x.functions, x.max, x.limit, x.approximate], [3, 12, 10, true]);
  const { page, errors } = await section(Q);
  expect(await page.$eval("#v-code .code-approx", (b) => b.textContent)).toBe("approximate");
  const w = x.worst[0]!;
  expect(await text(page, '#v-code [data-tile="complexity"]')).toMatch(new RegExp(`^Complexity ${fmtPct(x.over10Share)} of ${x.functions} functions over 10; median ${fmtNum(x.p50)}, 90th percentile ${fmtNum(x.p90)} Most complex: ${w.name} in ${w.path}:${w.line}, cyclomatic ${w.cyclomatic}`));
  assert.equal(fmtPct(x.over10Share), "33%");
  assert.deepEqual(await tableRows(page, "Most complex functions"), x.worst.map((f) => [f.name, `${f.path}:${f.line}`, fmtNum(f.cyclomatic), fmtNum(f.cognitive), fmtNum(f.nesting)]));
  assert.deepEqual(x.worst.map((f) => f.name), ["parse", "trim", "add"]);
  assert.deepEqual(errors, []);
  await page.close();
});

// @req CODE-8
test("patch coverage: the added source lines covered, estimated at each changed file's line rate over the files the report measures", async ({ Q }) => {
  const p = code(Q).patchCoverage;
  // 29 source lines added (four f*.ts, util.ts, parser.ts); 25 in the two files the report measures; 22 × 80% + 3 × 100%.
  assert.deepEqual([p.changedLines, p.measuredLines, p.files, p.coveredLines], [29, 25, 2, Math.round(22 * 0.8 + 3)]);
  assert.equal(p.value, (22 * 0.8 + 3) / 25);
  const { page, errors } = await section(Q);
  expect(await text(page, '#v-code [data-tile="coverage"]')).toMatch(new RegExp(`^Coverage where it matters ${fmtPct(p.value)} of ${p.measuredLines} changed lines measured \\(${p.changedLines} changed, in ${p.files} files\\), estimated from per-file coverage On hotspots: 80% of their lines covered \\(1 of 1 measured\\)`));
  expect(await text(page, "#v-code .code-notes")).toContain("Patch coverage is estimated from file-level coverage");
  assert.deepEqual(errors, []);
  await page.close();
});

// @req PYR-2
test("each layer's test count, share of tests, share of measured run time and share of covered lines from layer-tagged reports, null shown as not measured (never 0)", async ({ Q, request }) => {
  const res = await request.get(`${Q.base}api/wit_tests?grouping=layer`);
  expect(res.ok()).toBe(true);
  const api = (await res.json()) as Tests;
  const t = tests(Q, "layer");
  assert.deepEqual(api.layers, t.layers);
  // Integration has no layer-tagged report: null, not 0. Unit's report covers 15 lines, e2e's 5.
  assert.deepEqual(api.layers.map((l) => [l.layer, l.tests, l.share, l.coverageShare]), [["unit", 3, 3 / 8, 0.75], ["integration", 1, 1 / 8, null], ["e2e", 4, 4 / 8, 0.25]]);
  const timed = 20 + 30 + 500 + 2000 + 0 + 1000 + 1000;
  assert.equal(api.layers[2]!.runtimeShare, 4000 / timed);
  const { page, errors } = await section(Q);
  assert.deepEqual(await tableRows(page, "Test pyramid layers"), api.layers.map((l) => [LAYER[l.layer]!.toUpperCase(), fmtNum(l.tests), pctOrNot(l.share), pctOrNot(l.runtimeShare), pctOrNot(l.coverageShare)]));
  const bars = await page.$$eval('#v-code [data-tile="pyramid"] .code-layer', (ls) => ls.map((l) => (l as HTMLElement).innerText.replace(/\s+/g, " ").trim()));
  assert.deepEqual(bars, api.layers.map((l) => `${LAYER[l.layer]} tests ${pctOrNot(l.share)} run time ${pctOrNot(l.runtimeShare)} covered lines ${pctOrNot(l.coverageShare)}`));
  assert.deepEqual(errors, []);
  await page.close();
});

// @req PYR-3
test("each test carries its classifying rule and confidence; the summary gives the explicit and assumed shares and flags the inversion as a description, not a grade", async ({ Q, request }) => {
  const leaf = async (path: string) => ((await (await request.get(`${Q.base}api/wit_tests?grouping=layer&path=${encodeURIComponent(path)}`)).json()) as Tests).node.children!.map((c) => [c.label, c.leaf!.rule, c.leaf!.confidence, c.leaf!.assumed]);
  assert.deepEqual(await leaf("e2e|e2e|e2e/checkout.spec.ts|(no class)"), ["buys", "pays", "refunds", "cancels"].map((n) => [n, "import:playwright", 0.85, false]));
  assert.deepEqual(await leaf("integration|tests/integration|tests/integration/api.test.ts|Api"), [["serves health", "import:supertest", 0.85, false]]);
  assert.deepEqual(await leaf("unit|tests/unit|tests/unit/parser.test.ts|Parser"), [["parses numbers", "path:unit", 0.6, false], ["rejects junk", "path:unit", 0.6, false]]);
  assert.deepEqual(await leaf("unit|tests|tests/test_calc.py|(no class)"), [["test_adds", "default", 0.3, true]]);
  const t = tests(Q, "layer");
  // Five of eight sorted by an import; one assumed; four end-to-end against three unit.
  assert.deepEqual([t.confidence, t.inversion], [{ tests: 8, explicit: 5 / 8, assumed: 1 / 8 }, true]);
  const { page, errors } = await section(Q);
  const tile = await text(page, '#v-code [data-tile="pyramid"]');
  expect(tile).toContain("More end-to-end than unit tests: an inverted pyramid. A description, not a grade: no shape is proven better.");
  expect(tile).toContain(`How sure the layers are: ${fmtPct(5 / 8)} of 8 tests sorted by an explicit marker, config or import; ${fmtPct(1 / 8)} assumed unit (no rule matched).`);
  // Never graded: the tile carries no verdict.
  assert.equal(await page.$eval('#v-code [data-tile="pyramid"]', (k) => ["good", "warn", "bad"].some((s) => k.classList.contains(s))), false);
  assert.deepEqual(errors, []);
  await page.close();
});

// @req CODE-9
test("wit_quality carries the code section over the API, as the page shows it, and its metrics are defined under Code with provisional bands", async ({ Q, request }) => {
  const res = await request.get(`${Q.base}api/wit_quality?range=7d`);
  expect(res.ok()).toBe(true);
  const c = ((await res.json()) as { code: Code }).code;
  assert.deepEqual(Object.keys(c).sort(), ["approximate", "complexity", "filesScanned", "filesSkipped", "hotspots", "notes", "patchCoverage", "pending", "pyramid", "scannedAt"]);
  assert.deepEqual(c, code(Q));
  assert.deepEqual([c.pyramid.tests, c.pyramid.unitShare, c.pyramid.shape, c.pyramid.inversion, c.pyramid.confidence], [8, 3 / 8, "inverted", true, { tests: 8, explicit: 5 / 8, assumed: 1 / 8 }]);
  // Scanned once at the frozen instant: ten tracked files (four f*.ts, two sources, four tests), none skipped or pending.
  assert.deepEqual([c.scannedAt, c.filesScanned, c.filesSkipped, c.pending], [NOW, 10, 0, 0]);
  const { page, errors } = await section(Q);
  expect(await text(page, "#code-analysis > p.note")).toBe(`Approximate: estimated from a token-based scan, not a parser. Scanned 0 s ago · ${c.filesScanned} files scanned.`);
  expect(await text(page, '#v-code [data-tile="pyramid"] > b')).toBe(`${fmtPct(c.pyramid.unitShare)} unit`);
  // Each tile's Why? leads to its definition, in the Glossary's Code group (Quality's until UI-34), with provisional bands.
  await page.click('#v-code [data-tile="hotspots"] summary');
  expect(await text(page, '#v-code [data-tile="hotspots"] details')).toContain("Provisional bands: good 0, needs a look 5 (lower is better).");
  await page.click('#v-code [data-tile="hotspots"] a[href="#glossary?metric=code.hotspots"]');
  await page.waitForSelector("#g-code-hotspots.hl");
  expect(await text(page, "#g-code-hotspots")).toContain("The bands are provisional defaults.");
  for (const id of ["code.hotspots", "code.complexity", "code.patchCoverage", "code.pyramidShape"])
    expect(await page.$eval(`#g-${id.replace(/\./g, "-")}`, (g) => g.closest("section")?.querySelector("h2, h3")?.textContent ?? "")).toMatch(/^Code$/);
  assert.deepEqual(errors, []);
  await page.close();
});
