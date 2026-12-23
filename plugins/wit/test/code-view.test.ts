// The Code analysis section of Quality's details (CODE-10..CODE-12): renderCodeAnalysis draws
// wit_quality's `code` as four lead tiles (hotspots, complexity, the test pyramid, coverage where it
// matters) and three tables, honest about what is approximate or not measured; the one-line link to
// it from the Quality page; ⌘K entries that open it; and its place in every design's details.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { esc } from "../web/src/format.js";
import { INTENTS, search, searchIndex, toHash } from "../web/src/nav.js";
import { itemsOf, itemsSource } from "../web/src/paradigms/items.js";
import { DETAIL_SECTIONS } from "../web/src/paradigms/model.js";
import { codeAnalysisLink, renderCodeAnalysis } from "../web/src/views.js";
import { CODE, DEFS, NOW } from "./helpers/paradigmFixture.ts";

const ctx = { defs: DEFS, now: NOW };
const has = (html: string, ...parts: string[]) => { for (const p of parts) assert.ok(html.includes(p), `expected ${JSON.stringify(p)} in output`); };
const lacks = (html: string, ...parts: string[]) => { for (const p of parts) assert.ok(!html.includes(p), `did not expect ${JSON.stringify(p)} in output`); };
const clone = <T>(o: T): T => structuredClone(o);
const deepFreeze = <T>(o: T): T => { if (o && typeof o === "object") { for (const v of Object.values(o)) deepFreeze(v); Object.freeze(o); } return o; };
/** One tile's markup, by its data-tile name. */
const tileOf = (html: string, name: string) => {
  const at = html.indexOf(`data-tile="${name}"`);
  assert.ok(at >= 0, `the ${name} tile`);
  const end = html.indexOf('data-tile="', at + 10);
  return html.slice(at, end < 0 ? html.indexOf("</div><!--tiles-->", at) : end);
};
const SHELL = readFileSync(join(import.meta.dirname, "..", "web", "src", "shell.html"), "utf8");

// @req CODE-10
test("the section: an anchor, the approximate badge, when it was scanned, and four lead tiles in order", () => {
  const html = renderCodeAnalysis(CODE, ctx);
  has(html, '<section class="code-an" id="code-analysis" tabindex="-1" aria-labelledby="code-analysis-h">', '<h2 id="code-analysis-h">Code analysis');
  has(html, '<span class="tag code-approx">approximate</span>', "estimated from a token-based scan", "Scanned 5 min ago", "180 files scanned", "4 skipped");
  const order = ["hotspots", "complexity", "pyramid", "coverage"].map((t) => html.indexOf(`data-tile="${t}"`));
  assert.ok(order.every((i) => i > 0) && order.every((i, k) => k === 0 || i > order[k - 1]!), `tiles in order: ${order}`);
  has(tileOf(html, "hotspots"), "<span>Hotspots</span>", "<b>2</b>", "files changing often with complex code", '<code class="code-path">src/analyze/pyramid.ts</code>');
  has(tileOf(html, "complexity"), "<span>Complexity</span>", "<b>8%</b>", "of 240 functions over 10", "median 3", "90th percentile 9", "<code>classify</code>", '<code class="code-path">src/analyze/pyramid.ts:212</code>', "cyclomatic 23");
  has(tileOf(html, "pyramid"), "<span>Test pyramid</span>", "<b>70% unit</b>", "Unit", "Integration", "End-to-end");
  has(tileOf(html, "coverage"), "<span>Coverage where it matters</span>", "<b>71%</b>", "of 700 changed lines measured", "820 changed, in 12 files", "estimated from per-file coverage", "On hotspots: 62% of their lines covered (1 of 2 measured)");
  for (const n of CODE.notes) has(html, esc(n));
});

// @req CODE-10
test("each tile's Why? is a disclosure with the definition, its bands and a glossary link, never a data-act=\"why\" control", () => {
  const html = renderCodeAnalysis(CODE, ctx);
  assert.doesNotMatch(html, /data-act="why"/, "the page's 3–4 Why? controls stay the key numbers'");
  for (const id of ["code.hotspots", "code.complexity", "code.pyramidShape", "code.patchCoverage"]) {
    const def = DEFS.find((d) => d.id === id);
    has(html, `<a href="#glossary?metric=${id}">`, esc(def.definition), `<summary>Why?<span class="sr"> ${esc(def.name)}</span></summary>`);
  }
  has(tileOf(html, "hotspots"), "Provisional bands: good 0, needs a look 5");
  has(tileOf(html, "complexity"), "Provisional bands: good 5%, needs a look 10%");
  has(tileOf(html, "pyramid"), "Read in context: described, never graded");
  const unbanded = DEFS.map((d) => (d.id === "code.hotspots" ? { ...d, bands: undefined } : d));
  const nb = tileOf(renderCodeAnalysis(CODE, { defs: unbanded, now: NOW }), "hotspots");
  has(nb, esc(DEFS.find((d) => d.id === "code.hotspots").formula));
  lacks(nb, "Provisional bands");
  const bare = renderCodeAnalysis(CODE, { now: NOW });
  has(bare, '<a href="#glossary?metric=code.hotspots">', "<summary>Why?<span class=\"sr\"> code.hotspots</span></summary>");
});

// @req CODE-10
test("below the tiles: the hotspots table, the worst functions and the pyramid's layers, each a labelled, focusable region", () => {
  const html = renderCodeAnalysis(CODE, ctx);
  for (const t of ["Hotspots", "Most complex functions", "Test pyramid layers"]) has(html, `<div class="ltbl code-tbl" role="region" aria-label="${t}" tabindex="0">`);
  has(html, "<th scope=\"col\">File</th><th scope=\"col\" class=\"num\">Churn</th><th scope=\"col\" class=\"num\">Max complexity</th><th scope=\"col\" class=\"num\">Coverage</th>");
  has(html, '<td class="mono">src/analyze/pyramid.ts</td><td class="num">420</td><td class="num">23</td><td class="num">62%</td>');
  has(html, '<td class="mono">web/src/nav.js</td><td class="num">300</td><td class="num">14</td><td class="num">not measured</td>');
  has(html, "<th scope=\"col\">Where</th>", "Cognitive (approx.)", '<td class="mono">src/analyze/pyramid.ts:212</td><td class="num">23</td><td class="num">31</td><td class="num">4</td>');
  has(html, "Share of tests", "Share of run time", "Share of covered lines", "<th scope=\"row\">End-to-end</th><td class=\"num\">6</td><td class=\"num\">5%</td><td class=\"num\">30%</td><td class=\"num\">not measured</td>");
});

// @req CODE-11
test("nulls read as 'not measured' with the reason, never as 0", () => {
  const nulls = {
    ...clone(CODE),
    hotspots: [],
    complexity: { functions: 0, over10Share: null, p50: null, p90: null, max: null, worst: [], approximate: true, limit: 10, reason: "no functions found in the scanned code" },
    patchCoverage: { value: null, changedLines: 40, measuredLines: 0, coveredLines: null, files: 0, approximate: true, reason: "no coverage report found" },
    pyramid: { tests: 0, unitShare: null, shape: null, inversion: false, layers: [], confidence: null, reason: "no tests found" },
  };
  const html = renderCodeAnalysis(nulls, ctx);
  assert.doesNotMatch(html, />0%</, "a null is never drawn as 0%");
  has(tileOf(html, "hotspots"), "<b>0</b>", "no file both changes often and holds complex code");
  has(tileOf(html, "complexity"), "<b>not measured</b>", "no functions found in the scanned code");
  has(tileOf(html, "pyramid"), "<b>not measured</b>", "no tests found", "How sure the layers are: not measured.");
  has(tileOf(html, "coverage"), "<b>not measured</b>", "no coverage report found", "On hotspots: no hotspots in this range");
  has(html, "No hotspots in this range.", "No functions scanned yet.", "No tests sorted into layers yet.");
  // A pyramid whose run time and coverage are unknown: bars only for what was measured.
  const partial = renderCodeAnalysis({ ...clone(CODE), pyramid: { ...clone(CODE.pyramid), layers: [{ layer: "unit", tests: 3, share: 1, runtimeShare: null, coverageShare: null }], confidence: { tests: 3, explicit: null, assumed: null } } }, ctx);
  const p = tileOf(partial, "pyramid");
  assert.equal((p.match(/<i style="width:/g) ?? []).length, 1, "one bar: the share of tests");
  has(p, '<i style="width:100%">', "How sure the layers are: not measured.");
  // Hotspots none of which a report measures.
  has(renderCodeAnalysis({ ...clone(CODE), hotspots: [{ ...CODE.hotspots[1] }] }, ctx), "On hotspots: not measured");
  // Bars stay inside their track whatever the share says.
  const wild = renderCodeAnalysis({ ...clone(CODE), pyramid: { ...clone(CODE.pyramid), layers: [{ layer: "contract", tests: 1, share: 1.7, runtimeShare: -0.2, coverageShare: 0 }] } }, ctx);
  has(wild, '<i style="width:100%">', '<i style="width:0%">', ">contract<");
});

// @req CODE-11
test("the pyramid's shape is described, never graded: no verdict word or colour on it", () => {
  const classic = tileOf(renderCodeAnalysis(CODE, ctx), "pyramid");
  has(classic, "More unit tests than end-to-end: the classic pyramid's shape.", "A description, not a grade");
  const inverted = tileOf(renderCodeAnalysis({ ...clone(CODE), pyramid: { ...clone(CODE.pyramid), unitShare: 0.1, shape: "inverted", inversion: true } }, ctx), "pyramid");
  has(inverted, "More end-to-end than unit tests: an inverted pyramid.", "<b>10% unit</b>");
  for (const t of [classic, inverted]) {
    assert.doesNotMatch(t, /\b(good|bad|healthy|unhealthy|poor|fail(?:ing|ed)?)\b/i, "no grade in words");
    assert.doesNotMatch(t, /class="kpi[^"]*\b(good|warn|bad)\b/, "no grade in colour");
  }
  has(classic, "How sure the layers are: 40% of 120 tests sorted by an explicit marker, config or import; 35% assumed unit (no rule matched).");
});

// @req CODE-11
test("loading, unavailable, nothing scanned yet and still scanning are said in plain words; the anchor is always there", () => {
  const loading = renderCodeAnalysis(undefined, ctx);
  has(loading, 'id="code-analysis"', 'aria-busy="true"', "Reading the code scan…");
  const gone = renderCodeAnalysis(null, ctx);
  has(gone, 'id="code-analysis"', "This Wit server does not send code analysis yet");
  const fresh = renderCodeAnalysis({ ...clone(CODE), scannedAt: null, filesScanned: 0, filesSkipped: 0, pending: 0, hotspots: [], notes: ["The code has not been scanned yet."] }, ctx);
  has(fresh, 'id="code-analysis"', '<div class="notice" role="status"><p>Nothing scanned yet: open this view again in a moment.</p></div>', "The code has not been scanned yet.", "approximate");
  lacks(fresh, 'data-tile="', "Scanned ");
  const scanning = renderCodeAnalysis({ ...clone(CODE), pending: 37 }, ctx);
  has(scanning, '<p class="note code-pending" role="status">Still scanning: 37 files pending. The figures fill in on the next refresh.</p>', 'data-tile="hotspots"');
  has(renderCodeAnalysis({ ...clone(CODE), pending: 1 }, ctx), "Still scanning: 1 file pending.");
  has(renderCodeAnalysis({ ...clone(CODE), hotspots: [CODE.hotspots[0]], filesSkipped: 0 }, ctx), "<b>1</b>", "file changing often with complex code", "180 files scanned.");
  has(renderCodeAnalysis({ ...clone(CODE), notes: undefined, hotspots: undefined, complexity: undefined, patchCoverage: undefined, pyramid: undefined }, ctx), "<b>not measured</b>");
  assert.ok(renderCodeAnalysis(CODE).includes("Scanned "), "the clock defaults to now");
  // Scanned, but no source file had figures: hotspots are not measured rather than none.
  const nothing = renderCodeAnalysis({ ...clone(CODE), filesScanned: 0, hotspots: [] }, ctx);
  has(nothing, "0 files scanned", "Scanned 5 min ago");
  has(tileOf(nothing, "hotspots"), "<b>not measured</b>");
  // A share over the limit with no worst function listed.
  const noWorst = tileOf(renderCodeAnalysis({ ...clone(CODE), complexity: { ...clone(CODE.complexity), worst: [] } }, ctx), "complexity");
  has(noWorst, "<b>8%</b>");
  lacks(noWorst, "Most complex:");
});

// @req CODE-11 PKG-10
test("hostile strings in paths, names, notes and reasons stay text; the input is never written to", () => {
  const BAD = '"><img src=x onerror=alert(1)>';
  const evil = deepFreeze({
    ...clone(CODE),
    hotspots: [{ ...CODE.hotspots[0], path: `src/${BAD}.ts` }],
    complexity: { ...clone(CODE.complexity), worst: [{ ...CODE.complexity.worst[0], path: `a${BAD}`, name: `fn${BAD}` }] },
    patchCoverage: { ...clone(CODE.patchCoverage), value: null, reason: `r${BAD}` },
    pyramid: { ...clone(CODE.pyramid), unitShare: null, shape: null, reason: `p${BAD}`, layers: [{ layer: `l${BAD}`, tests: 1, share: 1, runtimeShare: null, coverageShare: null }] },
    notes: [`n${BAD}`],
  });
  const before = structuredClone(evil);
  const html = renderCodeAnalysis(evil, ctx);
  assert.doesNotMatch(html, /<img/);
  has(html, esc(BAD));
  assert.deepEqual(evil, before);
  const frozen = deepFreeze(clone(CODE));
  assert.doesNotThrow(() => renderCodeAnalysis(frozen, ctx), "a frozen payload renders: nothing sorts or writes in place");
  assert.deepEqual(frozen, CODE);
});

// @req CODE-12
test("a long path wraps in its cell and tile instead of widening the page, and is never cut", () => {
  const long = `src/${"very-long-directory-name/".repeat(12)}file.ts`;
  const html = renderCodeAnalysis({ ...clone(CODE), hotspots: [{ ...CODE.hotspots[0], path: long }] }, ctx);
  has(html, `<code class="code-path">${long}</code>`, `<td class="mono">${long}</td>`);
  has(SHELL, ".code-path{overflow-wrap:anywhere", ".code-an .ltbl table{min-width:0");
});

// @req CODE-12 UI-34
test("Code › Tests links to the section: the link keeps the scope, opens the details and targets the anchor", () => {
  const s = { view: "code", pic: "tests", range: "30d", project: "/p", metric: "coverage.lines", details: false, paradigm: "matrix", alt: "w:3" };
  const html = codeAnalysisLink(s);
  has(html, `href="${esc(toHash({ ...s, metric: null, details: true, alt: null }))}"`, 'data-act="code-jump"', 'aria-describedby="code-link-d"', "Code analysis");
  assert.match(html, /range=30d/);
  assert.match(html, /details=1/);
  assert.match(html, /pic=tests/);
  assert.doesNotMatch(html, /metric=|alt=/);
  // The page holds it under Tests' summary, and the click jumps to the anchor.
  has(SHELL, '<div class="code-link" id="code-link-code"></div>', 'act === "code-jump"', 'jumpTo("code-analysis")');
});

// @req CODE-12 UI-34
test("⌘K: hotspots and complexity open the Map at their Why?; the test pyramid and patch coverage open Code › Tests' details at the section", () => {
  const idx = searchIndex(DEFS, []);
  const want = { view: "code", pic: "tests", details: true, section: "code-analysis" };
  for (const q of ["test pyramid", "patch coverage", "test layers"]) {
    const top = search(idx, q)[0];
    assert.deepEqual(top.target, want, q);
    assert.equal(top.hint, "Code › Tests › Code analysis", q);
  }
  for (const [q, metric] of [["hotspots", "code.hotspots"], ["complexity", "code.complexity"], ["cyclomatic", "code.complexity"]]) {
    const top = search(idx, q)[0];
    assert.deepEqual(top.target, { view: "code", pic: "map", metric }, q);
    assert.ok(top.hint.startsWith("Code › Map › "), q);
  }
  assert.equal(INTENTS.filter((i: any) => i.target.section === "code-analysis").length, 2);
  const other = searchIndex(DEFS, [], [{ label: "Elsewhere", terms: "zzqq", target: { view: "code", pic: "tests", details: true, section: "elsewhere" } }]);
  assert.equal(search(other, "zzqq")[0].hint, "Code › Tests › elsewhere", "a section with no label is named by its id");
  assert.deepEqual(search(idx, "flaky tests")[0].target, { view: "code", pic: "tests", metric: "tests.flaky" }, "the old intents still win their own words");
  assert.equal(search(idx, "quality")[0].kind, "view");
  // The palette follows the section and the definitions stay searchable as metrics, with their glossary entries.
  has(SHELL, "if (r.target.section) jumpTo(r.target.section)");
  for (const id of ["code.hotspots", "code.complexity", "code.pyramidShape", "code.patchCoverage"]) assert.ok(idx.some((e: any) => e.kind === "metric" && e.target.metric === id), id);
});

// @req CODE-10 UI-34
test("every design shows it: Code analysis is Code › Tests' last detail section in the shared model, drawn by the page into #v-code", () => {
  assert.deepEqual(DETAIL_SECTIONS.code.tests.at(-1), { key: "code", label: "Code analysis" });
  has(SHELL, '<div class="view" id="v-code"></div>', "code: () => W.renderCodeAnalysis(");
});

// @req CODE-10 UX-14 UI-34
test("items: hotspot files and the most complex functions are the Map's rows for those metrics, linking back to the section on Code › Tests", () => {
  assert.equal(itemsSource("code", "code.hotspots", "map")?.kind, "code-hotspots");
  assert.equal(itemsSource("code", "code.complexity", "map")?.kind, "code-functions");
  const q = { code: CODE };
  const h = itemsOf(itemsSource("code", "code.hotspots", "map"), q, NOW);
  assert.deepEqual(h.columns, ["File", "Churn", "Max complexity", "Coverage"]);
  assert.deepEqual(h.rows.map((r: any) => r.cells), [["src/analyze/pyramid.ts", "420", "23", "62%"], ["web/src/nav.js", "300", "14", "not measured"]]);
  assert.ok(h.rows.every((r: any) => r.href === "#code?pic=tests&details=1"));
  const f = itemsOf(itemsSource("code", "code.complexity", "map"), q, NOW);
  assert.deepEqual(f.columns, ["Function", "Where", "Cyclomatic", "Cognitive (approx.)", "Nesting"]);
  assert.deepEqual(f.rows[0], { id: "src/analyze/pyramid.ts:212:classify", cells: ["classify", "src/analyze/pyramid.ts:212", "23", "31", "4"], href: "#code?pic=tests&details=1" });
  for (const a of [undefined, null, {}, { code: null }]) assert.deepEqual(itemsOf(itemsSource("code", "code.hotspots", "map"), a, NOW).rows, []);
});
