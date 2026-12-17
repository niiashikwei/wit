// The Code view's metrics scorecard as the page draws it (ARCH-17).
import assert from "node:assert/strict";
import { test } from "node:test";
import { cvCopies, cvMetrics, CV_METRIC_IDS, cvMetricRows } from "../web/src/code/metrics.js";
import { DEFINITIONS } from "../src/core/definitions.ts";

const HOUR = 3_600_000;
const DAY = 24 * HOUR;
const metrics = {
  complexity: 0.04, cognitive: 0.12, nesting: 0.02, maintainability: 42.5,
  duplication: { share: 0.06, lines: 300, copies: [] }, size: { nloc: 5000, files: 40, functions: 300 },
  coverageLines: 0.91, coverageBranches: null, churnPerWeek: 812.5, instability: 0.47, hotspots: 3, cycles: 0,
};
const dora = { deploys: 9, frequency: { perWeek: 14, band: "elite" }, leadTime: { p50: 3 * DAY, band: "high" }, failureRate: { rate: 0.12, band: "medium" }, restore: { p50: null, band: null } };
const rows = () => cvMetricRows(metrics, dora, DEFINITIONS);
const byId = (id: string) => rows().find((r) => r.id === id)!;

// @req ARCH-17
test("sixteen rows in a fixed order: the DORA four, then static analysis, then quality and design; each defined in the registry", () => {
  assert.deepEqual(rows().map((r) => r.id), CV_METRIC_IDS);
  assert.equal(CV_METRIC_IDS.length, 16);
  assert.deepEqual(CV_METRIC_IDS.slice(0, 4), ["dora.deployFrequency", "dora.leadTime", "dora.changeFailureRate", "dora.timeToRestore"]);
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
  assert.equal(byId("arch.instability").shown, "0.47");
  assert.deepEqual([byId("code.hotspots").shown, byId("code.hotspots").status], ["3", "warn"]);
  assert.deepEqual([byId("arch.cycles").shown, byId("arch.cycles").status], ["0", "good"]);
  // A neutral metric is never rated: it has no word.
  assert.equal(byId("code.size").word, null);
  assert.equal(byId("arch.instability").word, null);
});

// @req ARCH-17
test("with no deploys or no DORA answer yet, the four DORA rows are empty with the reason; no scan leaves every code row empty", () => {
  const none = cvMetricRows(metrics, { ...dora, deploys: 0, frequency: { perWeek: 0, band: null } }, DEFINITIONS);
  assert.equal(none[0]!.shown, "–");
  assert.match(none[0]!.why!, /no deploys/i);
  const reading = cvMetricRows(metrics, undefined, DEFINITIONS);
  assert.ok(reading.slice(0, 4).every((r) => r.shown === "–" && /reading/i.test(r.why!)));
  const blank = cvMetricRows(undefined, dora, DEFINITIONS);
  assert.ok(blank.slice(4).every((r) => r.shown === "–" && r.status === "unknown"), "no scan: every code row empty");
  assert.match(blank[4]!.why!, /no code scan/i);
  // A metric missing from the registry still draws, by its id.
  const bare = cvMetricRows(metrics, dora, []);
  assert.equal(bare[0]!.name, "dora.deployFrequency");
  assert.equal(bare[0]!.what, "");
  // Before the registry has loaded at all, likewise.
  assert.deepEqual(cvMetricRows(metrics, dora, undefined).map((r) => r.name), CV_METRIC_IDS);
});

// @req ARCH-17
test("the table: a caption, column headers, one row per metric with its value, a rating pill in words, what it is, how it's measured and links", () => {
  const html = cvMetrics(rows(), { flowHref: "#flow?project=%2Fx" });
  assert.match(html, /<section class="cv-metrics" aria-labelledby="cv-met-h"><h3 id="cv-met-h">Metrics<\/h3>/);
  assert.match(html, /<caption>/);
  for (const h of ["Metric", "Now", "Rating", "What it is", "How Wit measures it"]) assert.match(html, new RegExp(`<th scope="col"[^>]*>${h}</th>`));
  assert.equal((html.match(/<th scope="row">/g) ?? []).length, 16);
  assert.match(html, /<a href="#glossary\?metric=code\.maintainability">Maintainability index<\/a>/);
  assert.match(html, /Elite/);
  assert.match(html, /No data/, "an empty row's pill says so in words");
  assert.match(html, /Code size<\/a><\/th><td class="num">5.0k lines · 40 files · 300 functions<\/td><td><span class="meta">Not rated<\/span>/, "a neutral metric is shown, not rated");
  assert.equal((html.match(/href="#flow\?project=%2Fx"/g) ?? []).length, 4, "each DORA row links to Flow's charts");
  assert.match(html, /<span class="meta">No failed deploy in the range/);
  const evil = cvMetrics([{ ...rows()[4]!, name: "<b>x</b>", what: "a&b", how: '"q"' }], { flowHref: "#flow" });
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
