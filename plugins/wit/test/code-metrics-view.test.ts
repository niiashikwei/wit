// The Code view's metrics scorecard as the page draws it (ARCH-17).
import assert from "node:assert/strict";
import { test } from "node:test";
import { cvCopies, cvFiles, cvMetrics, CV_METRIC_GROUPS, CV_METRIC_IDS, cvMetricRows } from "../web/src/code/metrics.js";
import { DEFINITIONS } from "../src/core/definitions.ts";

const HOUR = 3_600_000;
const DAY = 24 * HOUR;
const metrics = {
  complexity: 0.04, cognitive: 0.12, nesting: 0.02, maintainability: 42.5,
  duplication: { share: 0.06, lines: 300, copies: [] }, size: { nloc: 5000, files: 40, functions: 300 },
  coverageLines: 0.91, coverageBranches: null, churnPerWeek: 812.5, instability: 0.47, hotspots: 3, cycles: 0,
  coupling: { median: 3, share: 0.075 }, changeRisk: { share: 0.025, risky: 1, measured: 40, worst: [] },
  cohesion: { share: 0.55, classes: 6, worst: [] }, testedness: 12.34,
};
const pipeline = { buildDurationP50: 12 * 60_000, buildSuccess: 0.99, builds: 120, commitsToMainPerWeek: 23.5, mainBranch: "main" };
const dora = { deploys: 9, frequency: { perWeek: 14, band: "elite" }, leadTime: { p50: 3 * DAY, band: "high" }, failureRate: { rate: 0.12, band: "medium" }, restore: { p50: null, band: null }, delivery: pipeline };
const rows = () => cvMetricRows(metrics, dora, DEFINITIONS);
const byId = (id: string) => rows().find((r) => r.id === id)!;

// @req ARCH-17
test("twenty-three rows in two groups, Pipeline then Code, in a fixed order; each defined in the registry", () => {
  assert.deepEqual(rows().map((r) => r.id), CV_METRIC_IDS);
  assert.deepEqual(CV_METRIC_GROUPS.map((g) => [g.name, g.ids.length]), [["Pipeline", 7], ["Code", 16]]);
  assert.deepEqual(CV_METRIC_IDS, CV_METRIC_GROUPS.flatMap((g) => g.ids));
  assert.deepEqual(CV_METRIC_IDS.slice(0, 7), ["dora.deployFrequency", "dora.leadTime", "dora.changeFailureRate", "dora.timeToRestore", "ci.buildDuration", "ci.buildSuccess", "git.commitsToMain"]);
  for (const id of ["tests.testedness", "code.changeRisk", "arch.coupling", "code.cohesion"]) assert.ok(CV_METRIC_GROUPS[1]!.ids.includes(id), id);
  assert.deepEqual([...new Set(rows().map((r) => r.group))], ["Pipeline", "Code"]);
  for (const r of rows()) {
    const d = DEFINITIONS.find((x) => x.id === r.id)!;
    assert.ok(d, r.id);
    assert.equal(r.name, d.name);
    assert.equal(r.what, d.short);
    assert.equal(r.how, `${d.formula}. From ${d.source}.`);
  }
});

// @req ARCH-17
test("values in their units; DORA rated by its own band (elite to low), code by the registry's bands; empty values say why", () => {
  assert.deepEqual([byId("dora.deployFrequency").shown, byId("dora.deployFrequency").status, byId("dora.deployFrequency").word], ["2.0/day", "good", "Elite"]);
  assert.deepEqual([byId("dora.leadTime").shown, byId("dora.leadTime").word], ["3.0 d", "High"]);
  assert.deepEqual([byId("dora.changeFailureRate").shown, byId("dora.changeFailureRate").status, byId("dora.changeFailureRate").word], ["12%", "warn", "Medium"]);
  assert.deepEqual([byId("dora.timeToRestore").shown, byId("dora.timeToRestore").status], ["–", "unknown"]);
  assert.match(byId("dora.timeToRestore").why!, /no failed deploy/i);
  assert.deepEqual([byId("code.complexity").shown, byId("code.complexity").status], ["4.0%", "good"]);
  assert.deepEqual([byId("code.cognitive").shown, byId("code.cognitive").status], ["12%", "bad"]);
  assert.deepEqual([byId("code.maintainability").shown, byId("code.maintainability").status], ["42.5", "good"]);
  assert.deepEqual([byId("code.duplication").shown, byId("code.duplication").status], ["6.0% · 300 lines", "warn"]);
  assert.deepEqual([byId("code.size").shown, byId("code.size").status], ["5.0k lines · 40 files · 300 functions", "unknown"]);
  assert.deepEqual([byId("coverage.lines").shown, byId("coverage.lines").status], ["91%", "good"]);
  assert.deepEqual([byId("coverage.branches").shown, byId("coverage.branches").status], ["–", "unknown"]);
  assert.match(byId("coverage.branches").why!, /no coverage report/i);
  assert.equal(byId("code.churn").shown, "813 lines/wk");
  assert.deepEqual([byId("arch.instability").shown, byId("arch.instability").status, byId("arch.instability").word], ["0.47", "bad", "Bad"]);
  // The pipeline rows, rated by the registry's bands (green builds over 10 minutes are too slow).
  assert.deepEqual([byId("ci.buildDuration").shown, byId("ci.buildDuration").status], ["12 min", "bad"]);
  assert.deepEqual([byId("ci.buildSuccess").shown, byId("ci.buildSuccess").status], ["99% · 120 builds", "good"]);
  assert.deepEqual([byId("git.commitsToMain").shown, byId("git.commitsToMain").status, byId("git.commitsToMain").word], ["23.5/wk", "unknown", null]);
  // The design and testing rows.
  assert.deepEqual([byId("code.changeRisk").shown, byId("code.changeRisk").status], ["2.5% · 1 of 40 files", "good"]);
  assert.deepEqual([byId("code.cohesion").shown, byId("code.cohesion").status], ["55% · 6 classes", "warn"]);
  assert.deepEqual([byId("arch.coupling").shown, byId("arch.coupling").word], ["3 files · 7.5% of the others", null]);
  assert.deepEqual([byId("tests.testedness").shown, byId("tests.testedness").word], ["12.3 per 100 lines", null]);
  assert.deepEqual([byId("code.hotspots").shown, byId("code.hotspots").status], ["3", "warn"]);
  assert.deepEqual([byId("arch.cycles").shown, byId("arch.cycles").status], ["0", "good"]);
  // A neutral metric is never rated: it has no word.
  assert.equal(byId("code.size").word, null);
});

// @req ARCH-17 ARCH-18 ARCH-19 ARCH-20 ARCH-21 FLOW-10
test("the new rows' singular forms and their reasons when empty", () => {
  const one = cvMetricRows({ ...metrics, coupling: { median: 0, share: null }, cohesion: { share: 1, classes: 1, worst: [] }, changeRisk: { share: 0, risky: 0, measured: 1, worst: [] } }, { ...dora, delivery: { ...pipeline, builds: 1 } }, DEFINITIONS);
  const at = (id: string) => one.find((r) => r.id === id)!;
  assert.equal(at("arch.coupling").shown, "0 files", "one file has no others to share");
  assert.equal(at("code.cohesion").shown, "100% · 1 class");
  assert.equal(at("code.changeRisk").shown, "0% · 0 of 1 file");
  assert.equal(at("ci.buildSuccess").shown, "99% · 1 build");
  const none = cvMetricRows(
    { ...metrics, coupling: { median: null, share: null }, cohesion: { share: null, classes: 0, worst: [] }, changeRisk: { share: null, risky: 0, measured: 0, worst: [] }, testedness: null },
    { ...dora, delivery: { buildDurationP50: null, buildSuccess: null, builds: 0, commitsToMainPerWeek: null, mainBranch: "trunk" } },
    DEFINITIONS,
  );
  const why = (id: string) => none.find((r) => r.id === id)!.why;
  assert.match(why("arch.coupling")!, /no source files/i);
  assert.match(why("code.cohesion")!, /no class with two or more methods/i);
  assert.match(why("code.changeRisk")!, /no coverage report/i);
  assert.match(why("tests.testedness")!, /no source lines/i);
  assert.match(why("ci.buildDuration")!, /no CI runs on trunk/i);
  assert.match(why("ci.buildSuccess")!, /no CI runs on trunk/i);
  assert.match(why("git.commitsToMain")!, /no git history/i);
  // A green build count but no duration (runs without timings).
  const timeless = cvMetricRows(metrics, { ...dora, delivery: { ...pipeline, buildDurationP50: null } }, DEFINITIONS);
  assert.match(timeless.find((r) => r.id === "ci.buildDuration")!.why!, /no green build/i);
  // A DORA answer from before the pipeline part existed, or none yet: reading, never an error.
  // Git hasn't named the main branch: the reason says so in words.
  const unnamed = cvMetricRows(metrics, { ...dora, delivery: { ...pipeline, builds: 0, buildSuccess: null, mainBranch: null } }, DEFINITIONS);
  assert.match(unnamed.find((r) => r.id === "ci.buildSuccess")!.why!, /no CI runs on the main branch/i);
  const old = cvMetricRows(metrics, { ...dora, delivery: undefined }, DEFINITIONS);
  assert.match(old.find((r) => r.id === "ci.buildSuccess")!.why!, /reading/i);
  assert.match(cvMetricRows(metrics, undefined, DEFINITIONS).find((r) => r.id === "git.commitsToMain")!.why!, /reading/i);
});

// @req ARCH-17
test("with no deploys or no DORA answer yet, the four DORA rows are empty with the reason; no scan leaves every code row empty", () => {
  const none = cvMetricRows(metrics, { ...dora, deploys: 0, frequency: { perWeek: 0, band: null } }, DEFINITIONS);
  assert.equal(none[0]!.shown, "–");
  assert.match(none[0]!.why!, /no deploys/i);
  const reading = cvMetricRows(metrics, undefined, DEFINITIONS);
  assert.ok(reading.slice(0, 7).every((r) => r.shown === "–" && /reading/i.test(r.why!)));
  const blank = cvMetricRows(undefined, dora, DEFINITIONS);
  assert.ok(blank.slice(7).every((r) => r.shown === "–" && r.status === "unknown"), "no scan: every code row empty");
  assert.match(blank[7]!.why!, /no code scan/i);
  // A metric missing from the registry still draws, by its id.
  const bare = cvMetricRows(metrics, dora, []);
  assert.equal(bare[0]!.name, "dora.deployFrequency");
  assert.equal(bare[0]!.what, "");
  // Before the registry has loaded at all, likewise.
  assert.deepEqual(cvMetricRows(metrics, dora, undefined).map((r) => r.name), CV_METRIC_IDS);
});

// @req ARCH-17
test("the table: a caption, column headers, one row per metric with its value, a rating pill in words, what it is, how it's measured and links", () => {
  const html = cvMetrics(rows(), { deliveryHref: "#code?project=%2Fx&pic=delivery" });
  assert.match(html, /<section class="cv-metrics" aria-labelledby="cv-met-h"><h3 id="cv-met-h">Metrics<\/h3>/);
  assert.match(html, /<caption>/);
  for (const h of ["Metric", "Now", "Rating", "What it is", "How Wit measures it"]) assert.match(html, new RegExp(`<th scope="col"[^>]*>${h}</th>`));
  assert.equal((html.match(/<th scope="row">/g) ?? []).length, 23);
  assert.match(html, /<tbody><tr class="cv-met-group"><th scope="rowgroup" colspan="5">Pipeline<\/th><\/tr>/);
  assert.match(html, /<\/tbody><tbody><tr class="cv-met-group"><th scope="rowgroup" colspan="5">Code<\/th><\/tr>/);
  assert.equal((html.match(/<tbody>/g) ?? []).length, 2);
  assert.match(html, /<a href="#glossary\?metric=code\.maintainability">Maintainability index<\/a>/);
  assert.match(html, /Elite/);
  assert.match(html, /No data/, "an empty row's pill says so in words");
  assert.match(html, /Code size<\/a><\/th><td class="num">5.0k lines · 40 files · 300 functions<\/td><td><span class="meta">Not rated<\/span>/, "a neutral metric is shown, not rated");
  assert.equal((html.match(/href="#code\?project=%2Fx&amp;pic=delivery">See delivery</g) ?? []).length, 4, "each DORA row links to Code › Delivery");
  assert.match(html, /<span class="meta">No failed deploy in the range/);
  const evil = cvMetrics([{ ...rows()[7]!, name: "<b>x</b>", what: "a&b", how: '"q"' }], { deliveryHref: "#code?pic=delivery" });
  assert.ok(!evil.includes("<b>x</b>") && evil.includes("&lt;b&gt;") && evil.includes("a&amp;b") && evil.includes("&quot;q&quot;"));
});

// @req ARCH-15
test("the duplicated copies: largest first, each place a link to its file with its lines; none says so", () => {
  const href = (f: string) => `#code?focus=${encodeURIComponent(f)}`;
  const html = cvCopies([[{ path: "src/a.ts", startLine: 1, endLine: 30 }, { path: "src/<b>.ts", startLine: 5, endLine: 34 }], [{ path: "src/c.ts", startLine: 2, endLine: 9 }]], href);
  assert.match(html, /<section class="cv-dups" aria-labelledby="cv-dup-h"><h3 id="cv-dup-h">Duplicated code<\/h3>/);
  assert.equal((html.match(/<li>/g) ?? []).length, 2);
  assert.match(html, /<a href="#code\?focus=src%2Fa\.ts"[^>]*>src\/a\.ts<\/a> lines 1–30/);
  assert.match(html, /src\/&lt;b&gt;\.ts<\/a> lines 5–34/);
  assert.match(html, /<span class="meta">60 lines in 2 places<\/span>/);
  assert.match(html, /<span class="meta">8 lines in 1 place<\/span>/, "a run repeated inside one range counts its one place");
  assert.match(cvCopies([], href), /No duplicated code: no run of 50 tokens appears twice\./);
});

// @req ARCH-18 ARCH-20
test("the riskiest files and least cohesive classes: each a link to its file with its line and figure; none says so", () => {
  const href = (f: string) => `#code?focus=${encodeURIComponent(f)}`;
  const risky = cvFiles("cv-risk-h", "Riskiest files to change", [{ path: "src/<a>.ts", line: 12, label: "route", figure: "81.2" }], href, "No file the coverage report measures.");
  assert.match(risky, /<section class="cv-files" aria-labelledby="cv-risk-h"><h3 id="cv-risk-h">Riskiest files to change<\/h3>/);
  assert.match(risky, /<li><a href="#code\?focus=src%2F%3Ca%3E\.ts" data-focus="src\/&lt;a&gt;\.ts">src\/&lt;a&gt;\.ts<\/a> line 12 <code>route<\/code> <span class="meta">81\.2<\/span><\/li>/);
  assert.match(cvFiles("x", "T", [], href, "Nothing <here>."), /<p class="meta">Nothing &lt;here&gt;\.<\/p>/);
});

// @req FLOW-10 ARCH-17 ARCH-18
test("the ratings at their edges: build success, build duration, instability and cohesion", () => {
  const rate = (id: string, over: { m?: object; d?: object }) =>
    cvMetricRows({ ...metrics, ...over.m }, { ...dora, delivery: { ...pipeline, ...over.d } }, DEFINITIONS).find((r) => r.id === id)!.status;
  // Build success: 98% and over good, 95% to 98% moderate, under 95% poor.
  assert.deepEqual([0.98, 0.97, 0.95, 0.949].map((v) => rate("ci.buildSuccess", { d: { buildSuccess: v } })), ["good", "warn", "warn", "bad"]);
  // Build duration: 10 minutes or less good, longer poor (no moderate band).
  assert.deepEqual([600_000, 600_001].map((v) => rate("ci.buildDuration", { d: { buildDurationP50: v } })), ["good", "bad"]);
  // Instability: 0.20 or less good, to 0.40 moderate, over that poor.
  assert.deepEqual([0.2, 0.3, 0.4, 0.41].map((v) => rate("arch.instability", { m: { instability: v } })), ["good", "warn", "warn", "bad"]);
  // Cohesion: 70% and over good, 40% to 70% moderate, under 40% poor.
  assert.deepEqual([0.7, 0.55, 0.4, 0.39].map((v) => rate("code.cohesion", { m: { cohesion: { share: v, classes: 3, worst: [] } } })), ["good", "warn", "warn", "bad"]);
});
