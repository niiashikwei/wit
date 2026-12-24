import assert from "node:assert/strict";
import { bandOf } from "../web/src/format.js";
import { test } from "node:test";
import { DEFINITIONS } from "../src/core/definitions.ts";
import {
  byId, crumbs, DEFAULTS, emptyState, filterDefs, fmtMetric, headline, infoPopover, INTENTS, KEY_NUMBERS, keyNumbers, keyNumbersFor, LEGACY_TABS, levelOf,
  picOf, pageTools, VIEW_PAGES, pageKey, METRIC_HOMES, codeCtx,
  numberTile, parseHash, RANGE_LABEL, renderGlossary, renderImprovements, renderResults, renderSummary, scopeText, search, searchIndex, skeleton,
  toHash, trendOf, VIEWS, whyPanel, withScope, projectButton, projectName, THEMES, themeOf, nextTheme, themeAttr, themeLabel,
} from "../web/src/nav.js";
import { COLOUR_DEFAULT, PIC_DEFAULT, PICS } from "../web/src/code/pics.js";

const defs = DEFINITIONS as any[];
const has = (html: string, ...parts: string[]) => {
  for (const p of parts) assert.ok(html.includes(p), `expected ${JSON.stringify(p)} in output`);
};
const NOW = Date.UTC(2026, 11, 1);

/** Tool answers shaped like the API's, enough for every view's key numbers and drivers. */
function data(over: Record<string, any> = {}): any {
  return {
    wit_status: { waiting: [{ kind: "question", label: "Pick a plan", title: "s1" }, { kind: "approve", title: null }], inFlight: [{ kind: "agent", label: "review", p50: 60_000 }] },
    wit_health: {
      score: 62, stages: [{ label: "Plan", status: "good" }, { label: "Test", status: "warn" }, { label: "Build", status: "bad" }, { label: "Ops", status: "unknown" }],
      dora: { deploys: 4, frequency: { perDay: 0.5, perWeek: 3.5 }, weeks: [{ week: NOW, deploys: 2, failed: 1, leadP50: 1000 }, { week: NOW + 6e8, deploys: 4, failed: 0, leadP50: 2000 }] },
      pyramid: { tests: 10, failed: 0, flaky: 0, coverage: null, children: [] },
      improvements: [{ title: "Old style", score: 3, minutesPerWeek: 0 }],
    },
    wit_dora: {
      deploys: 4, frequency: { perDay: 0.5, perWeek: 3.5 }, leadTime: { p50: 3 * 86_400_000 }, failureRate: { rate: 0.2 },
      weeks: [{ week: NOW, deploys: 2, failed: 1, leadP50: 1000 }, { week: NOW + 6e8, deploys: 0, failed: 0, leadP50: null }, { week: NOW + 12e8, deploys: 4, failed: 0, leadP50: 4000 }],
      leadHistogram: [{ label: "<1d", count: 2 }, { label: "1–7d", count: 1 }],
    },
    wit_ci: { medianPathMs: 600_000, bottlenecks: [{ stage: "test", shareOfCriticalPath: 0.6, minutesPerWeek: 40, trend: "rising" }] },
    wit_tests: { pyramid: { tests: 20, failed: 1, flaky: 2, coverage: { lines: 0.7 }, children: [{ key: "unit", label: "Unit", tests: 15, failed: 1, coverage: { lines: 0.8 } }, { key: "e2e", tests: 5, failed: 0, coverage: null }] }, flaky: [{ name: "a.test" }, { test: "b" }, { id: "c" }, {}] },
    wit_improvements: {
      backlog: { ranked: [{ title: "Trim agent", evidence: "e", how: "h", area: "agent", score: 9.4, minutesPerWeek: 18, effortHours: 1, risk: 0 }, { title: "Time hooks", evidence: "e2", how: "h2", area: "setup", score: 4, minutesPerWeek: 0, effortHours: 0.25, risk: 1 }], held: [{ title: "Big one", problems: ["estimated 340 changed lines exceeds 200; split it"] }, { title: "Bigger", problems: ["missing hypothesis", "missing target metric"] }] },
      guardrails: { ok: false, results: [{ rule: "coverage.lines", ok: true, detail: "90% -> 90%" }, { rule: "tests", ok: false, detail: "fewer" }] },
      experiments: [{ name: "cache", verdict: { kind: "adopt", reasons: ["faster"] } }, { name: "b", verdict: { kind: "reject", reasons: ["slower", "guardrail x failed"] } }, { name: "c", verdict: { kind: "inconclusive", reasons: [] } }],
      savings: { tokens: { last_30d: 5000 }, developerHours: { perWeek: 1.5, allTime: 12 } },
    },
    wit_tasks: { totals: { cost: 12.5, cacheHit: 0.45, costPerTask: 0.4, tokensCached: 100, tokensNew: 50 }, days: [{ day: "a", x: 10 }, { day: "b" }, { day: "c", x: 30, y: 5 }], byCategory: [{ category: "feature", cost: 10, tasks: 3 }], byModel: [{ model: "m", cost: 12.5, tokensNew: 50 }] },
    wit_quality: {},
    wit_tokens: { agents: [{ type: "reviewer", runs: 3 }] },
    wit_overview: { kpis: { hookRuns: 30, hookP95: 400, hints: 4, hintsConverted: 1, skillLoads: 5, agentRuns: 3 }, days: [{ day: "2026-12-01", hookMs: 100, agentMs: 1000 }, { day: "2026-12-02", hookMs: 300, agentMs: 500 }] },
    wit_resources: {},
    wit_definitions: { definitions: defs },
    ...over,
  };
}

// @req UI-8 UI-34
test("five views (Quality now inside Code), the Coach, Discover, Improvements and the Glossary, each answering one question, absorb every old tab", () => {
  assert.deepEqual(VIEWS.map((v) => v.key), ["overview", "flow", "code", "cost", "practices", "setup", "coach", "discover", "improvements", "glossary"]);
  for (const v of VIEWS) assert.ok(v.question.endsWith("?") && v.tools.length, v.key);
  assert.match(VIEWS.find((v) => v.key === "code")!.question, /tested/, "Code's question asks about tests too");
  assert.deepEqual(VIEWS.find((v) => v.key === "code")!.tools, ["wit_codebase", "wit_tests", "wit_quality", "wit_improvements", "wit_dora"]);
  assert.deepEqual(Object.keys(LEGACY_TABS).sort(), ["ai", "delivery", "health", "live", "process", "quality", "resources", "status", "tests", "tokens"]);
  for (const target of Object.values(LEGACY_TABS) as { view: string; pic?: string }[]) assert.ok(VIEWS.some((v) => v.key === target.view));
  assert.deepEqual([LEGACY_TABS.quality, LEGACY_TABS.tests], [{ view: "code", pic: "tests", notice: true }, { view: "code", pic: "tests", notice: true }]);
  // Every key number is a registry metric, and every page but the glossary has 3–4 of them.
  for (const pg of VIEW_PAGES) {
    const list = keyNumbersFor(pg.view, pg.pic);
    if (pg.view !== "glossary") assert.ok(list.length >= 3 && list.length <= 4, pg.key);
    for (const k of list) assert.ok(byId(defs, k.id), k.id);
  }
  // Every tool the old tabs read is read by some view.
  const read = new Set(VIEWS.flatMap((v) => v.tools));
  for (const t of ["wit_status", "wit_health", "wit_dora", "wit_ci", "wit_tests", "wit_tasks", "wit_quality", "wit_resources", "wit_overview", "wit_tokens", "wit_improvements", "wit_definitions"]) assert.ok(read.has(t), t);
});

// @req UI-34
test("the Code tab's Views are Map, Dependencies, Matrix and Tests; each (view, pic) page has its key, label and tools, and the roll-ups walk them", () => {
  assert.deepEqual(PICS.map((p: any) => [p.key, p.label]), [["map", "Map"], ["deps", "Dependencies"], ["matrix", "Matrix"], ["tests", "Tests"]]);
  assert.deepEqual(VIEW_PAGES.map((p: any) => p.key), ["overview", "flow", "code:map", "code:deps", "code:matrix", "code:tests", "cost", "practices", "setup", "coach", "discover", "improvements", "glossary"]);
  assert.equal(VIEW_PAGES.find((p: any) => p.key === "code:tests").label, "Code › Tests");
  assert.deepEqual([pageKey("code", null), pageKey("code", "deps"), pageKey("flow", "tests"), pageKey("code", "nope")], ["code:map", "code:deps", "flow", "code:map"]);
  assert.deepEqual(pageTools("code", "tests"), ["wit_tests", "wit_quality", "wit_improvements"]);
  assert.deepEqual(pageTools("code", null), ["wit_codebase", "wit_dora", "wit_quality"]);
  assert.deepEqual(pageTools("code", "deps"), ["wit_codebase", "wit_dora"]);
  assert.deepEqual(pageTools("flow"), ["wit_dora", "wit_ci", "wit_quality"]);
  assert.deepEqual(pageTools("nope"), []);
  // Each page's tools are its view's: the Views split the Code tab's reads, never add one.
  const code = VIEWS.find((v) => v.key === "code")!.tools;
  for (const p of PICS as any[]) for (const t of p.tools) assert.ok(code.includes(t), `${p.key} ${t}`);
  assert.deepEqual([...new Set((PICS as any[]).flatMap((p) => p.tools))].sort(), [...code].sort(), "and together they read all of them");
  // One list says each View's ⌘K line and the words that find it besides its name.
  const found = searchIndex().filter((e: any) => e.kind === "view" && e.target.pic);
  assert.deepEqual(found.map((e: any) => [e.target.pic, e.hint]), (PICS as any[]).map((p) => [p.key, p.hint]));
  for (const p of PICS as any[]) assert.ok(p.hint && p.aliases && found.find((e: any) => e.target.pic === p.key)!.terms.endsWith(p.aliases), p.key);
});

// @req UI-34
test("each Code View's key numbers come from one accessor: the Map, Dependencies and Matrix share four, Tests keeps Quality's four", () => {
  const ids = (view: string, pic?: string | null) => keyNumbersFor(view, pic).map((k: any) => k.id);
  const map = ["code.hotspots", "arch.cycles", "arch.ruleBreaks", "code.changeRisk"];
  assert.deepEqual([ids("code"), ids("code", "map"), ids("code", "deps"), ids("code", "matrix"), ids("code", "zzz")], [map, map, map, map, map]);
  assert.deepEqual(ids("code", "tests"), ["tests.failingShare", "coverage.lines", "tests.flaky", "guardrails.ok"]);
  assert.deepEqual(ids("flow", "tests"), ["dora.deployFrequency", "dora.leadTime", "dora.changeFailureRate", "ci.criticalPath"], "pic is only the Code tab's");
  assert.deepEqual([ids("quality"), ids("nope"), ids("glossary")], [[], [], []]);
  assert.equal(KEY_NUMBERS.quality, undefined, "no table is keyed by quality");
  // Values: the Tests View reads wit_tests and wit_improvements, the Map reads wit_codebase.
  const tests = keyNumbers("code", data(), defs, "tests");
  assert.deepEqual(tests.map((n: any) => n.value), [null, 0.7, 2, false]);
  const scanned = { focus: "", level: "system", scanned: { at: 1, files: 3, skipped: 0, pending: 0 }, key: { modules: 2, cycles: 1, ruleBreaks: 0, hotspots: 4, hubs: 0, orphans: 0 }, modules: [{ path: "src", nloc: 10, files: 2, hotspots: 4 }], cycles: [{ members: ["a", "b"], edges: 2 }], ruleBreaks: [], edges: [], insights: [], notes: [], metrics: { changeRisk: { share: 0.25, risky: 1, measured: 4, worst: [{ path: "src/a.ts", fn: "f", line: 3, score: 40 }] } } };
  const m = keyNumbers("code", data({ wit_codebase: scanned }), defs, "deps");
  assert.deepEqual(m.map((n: any) => n.value), [4, 1, 0, 0.25]);
  has(whyPanel("code", "code.changeRisk", data({ wit_codebase: scanned }), defs, {}, "map"), "src/a.ts", "CRAP 40");
  has(whyPanel("code", "code.changeRisk", data({ wit_codebase: { ...scanned, metrics: null } }), defs, {}, "map"), "No code scan yet");
  has(whyPanel("code", "tests.flaky", data(), defs, {}, "tests"), "a.test");
  assert.equal(keyNumbers("code", data({ wit_codebase: { ...scanned, metrics: null } }), defs)[3].value, null, "no metrics yet: no change risk, never 0");
});

// @req UI-34
test("picOf names the Code View a metric lives on (Tests for the testing metrics, else none: the Map), as the registry says", () => {
  const tests = ["tests.count", "tests.failingShare", "tests.flaky", "tests.slowest", "tests.duration", "tests.pyramidShape", "tests.ratio", "guardrails.ok", "coverage.lines", "coverage.branches", "coverage.changedCode", "code.patchCoverage", "code.pyramidShape"];
  for (const id of tests) assert.equal(picOf(id), "tests", id);
  for (const id of ["code.hotspots", "code.complexity", "quality.hotspots", "arch.cycles", "cost.estimated", null, undefined, "nope"]) assert.equal(picOf(id as any), null, String(id));
  // The registry agrees: every metric with pic tests, and no other.
  assert.deepEqual(defs.filter((d) => d.pic === "tests").map((d) => d.id).sort(), [...tests].sort());
  for (const d of defs) if (d.pic) assert.equal(d.view, "code", `${d.id} has a pic only on Code`);
});

// @req UI-34 UI-11
test("pic and colour live in the link: invalid values read as the default, defaults are left out, and toHash picks the View a metric lives on", () => {
  assert.deepEqual([DEFAULTS.pic, DEFAULTS.colour, DEFAULTS.only, PIC_DEFAULT, COLOUR_DEFAULT], [null, null, null, "map", "flags"], "off the Code tab there is none; on it, none means the Map coloured by Flags");
  const pic = (h: string) => parseHash(h).pic;
  assert.deepEqual([pic("#code"), pic("#code?pic=deps"), pic("#code?pic=matrix"), pic("#code?pic=tests"), pic("#code?pic=zzz"), pic("#code?pic=")], ["map", "deps", "matrix", "tests", "map", "map"]);
  assert.deepEqual([pic("#flow?pic=tests"), parseHash("#flow?colour=churn").colour], [null, null], "only the Code tab has a View and a colour");
  const colour = (h: string) => parseHash(h).colour;
  assert.deepEqual([colour("#code"), colour("#code?colour=complexity"), colour("#code?colour=churn"), colour("#code?colour=coverage"), colour("#code?colour=size"), colour("#code?colour=who"), colour("#code?colour=flags"), colour("#code?colour=red")], ["flags", "complexity", "churn", "coverage", "size", "who", "flags", "flags"]);
  assert.equal(toHash({ view: "code", pic: "map", colour: "flags" }), "#code");
  assert.equal(toHash({ view: "code", colour: "complexity" }), "#code?colour=complexity", "an old colour stays in the link");
  // The legend's filter (ARCH-22): a family the Map draws, only on the Code tab.
  const only = (h: string) => parseHash(h).only;
  assert.deepEqual([only("#code"), only("#code?only=cycles"), only("#code?only=solid"), only("#code?only=tdd"), only("#code?only=x"), only("#flow?only=cycles"), only("#code?only=new")], [null, "cycles", "solid", "tdd", null, null, "new"]);
  assert.deepEqual([only("#code?only=cycles,hotspot"), only("#code?only=x,tdd,hotspot"), only("#code?only=x,y")], ["cycles", "tdd", null], "a list keeps its first family the Map draws: it filters by one");
  assert.equal(toHash({ view: "code", only: "hotspot", colour: "size" }), "#code?colour=size&only=hotspot");
  // 2.5D (ARCH-24): d3= is the yaw, one of 0, 90, 180 and 270; anything else is 2D; only on the Code tab.
  const d3 = (h: string) => parseHash(h).d3;
  assert.deepEqual([d3("#code"), d3("#code?d3=0"), d3("#code?d3=270"), d3("#code?d3=45"), d3("#code?d3=x"), d3("#flow?d3=90")], [null, "0", "270", null, null, null]);
  assert.equal(toHash({ view: "code", d3: "0", zoom: "2_1_1" }), "#code?zoom=2_1_1&d3=0");
  assert.equal(toHash({ view: "flow", d3: "90" }), "#flow");
  const c = codeCtx({ focus: "src", d3: "90", scope: { view: "code" } });
  assert.equal(c.d3, "90");
  assert.match(c.href("src/a"), /d3=90/, "another level keeps 2.5D");
  assert.doesNotMatch(c.href("src", { d3: null }), /d3=/);
  assert.equal(codeCtx({}).d3, null);
  assert.equal(toHash({ view: "flow", only: "hotspot" }), "#flow");
  assert.equal(toHash(parseHash("#code?focus=src&only=cycles")), "#code?focus=src&only=cycles");
  assert.equal(toHash({ view: "code", pic: "deps", focus: "src/x" }), "#code?focus=src%2Fx&pic=deps");
  assert.equal(toHash({ view: "code", colour: "churn" }), "#code?colour=churn");
  assert.equal(toHash({ view: "flow", pic: "tests", colour: "churn" }), "#flow", "never on another view");
  assert.equal(toHash({ view: "code", metric: "tests.flaky" }), "#code?metric=tests.flaky&pic=tests", "a Tests metric opens Tests");
  assert.equal(toHash({ view: "code", metric: "arch.cycles", pic: "deps" }), "#code?metric=arch.cycles&pic=deps", "a page's own View wins");
  assert.equal(toHash({ view: "code", metric: "code.hotspots" }), "#code?metric=code.hotspots");
  for (const h of ["#code?pic=tests&metric=tests.flaky", "#code?pic=deps&focus=src", "#code?colour=size", "#code"]) assert.equal(toHash(parseHash(h)), h.includes("metric") ? "#code?metric=tests.flaky&pic=tests" : h.replace("pic=deps&focus=src", "focus=src&pic=deps"), h);
  assert.equal(parseHash("#code?metric=coverage.lines").pic, "tests", "a link with a Tests metric and no pic reads the same as toHash writes it");
});

// @req UI-34 UX-24
test("old links land: #quality and #tests on Tests, every old lens by the migration table, a legacy metric on its new home; each says it came from before the merge", () => {
  const at = (h: string) => { const s = parseHash(h); return [s.view, s.pic, s.colour, s.metric, s.legacyFrom]; };
  assert.deepEqual(at("#quality"), ["code", "tests", "flags", null, "quality"]);
  assert.deepEqual(at("#tests/unit"), ["code", "tests", "flags", null, "tests"]);
  assert.deepEqual(at("#quality?details=1").slice(0, 2), ["code", "tests"]);
  assert.deepEqual(at("#code?lens=map"), ["code", "deps", "flags", null, "lens"]);
  assert.deepEqual(at("#code?lens=treemap"), ["code", "map", "complexity", null, "lens"]);
  assert.deepEqual(at("#code?lens=treemap:churn"), ["code", "map", "churn", null, "lens"]);
  assert.deepEqual(at("#code?lens=treemap:coverage"), ["code", "map", "coverage", null, "lens"]);
  assert.deepEqual(at("#code?lens=treemap:size"), ["code", "map", "size", null, "lens"]);
  assert.deepEqual(at("#code?lens=matrix"), ["code", "matrix", "flags", null, "lens"]);
  assert.deepEqual(at("#code?lens=zzz"), ["code", "map", "flags", null, null], "an unknown lens is no lens");
  assert.deepEqual(at("#code?lens=map&pic=matrix").slice(0, 2), ["code", "matrix"], "a pic the link names wins over its old lens");
  assert.deepEqual(at("#code"), ["code", "map", "flags", null, null], "a lens-less #code is the Map, coloured by Flags");
  assert.equal(toHash(parseHash("#code?lens=treemap")), "#code?colour=complexity", "the old treemap was coloured by complexity, and still is");
  assert.deepEqual(at("#flow?lens=map"), ["flow", null, null, null, null], "lens means nothing off the Code tab");
  assert.deepEqual(at("#status"), ["overview", null, null, null, null], "older tab names land without the merge notice");
  assert.equal(toHash(parseHash("#code?lens=treemap:churn&focus=src")), "#code?focus=src&colour=churn", "the rewritten link reads one way only");
  assert.equal(toHash(parseHash("#quality?range=30d&metric=tests.flaky")), "#code?range=30d&metric=tests.flaky&pic=tests");
  // Every metric that lived on Quality lands on its home, the notice still owed.
  const moved = defs.filter((d) => METRIC_HOMES[d.id]);
  assert.equal(moved.length, 23);
  for (const d of moved) {
    const s = parseHash(`#quality?metric=${d.id}`);
    assert.deepEqual([s.view, s.pic, s.metric, s.legacyFrom], [d.view, d.view === "code" ? (picOf(d.id) ?? "map") : null, d.id, "quality"], d.id);
    assert.equal(METRIC_HOMES[d.id], d.view, `${d.id}: the client's table agrees with the registry`);
  }
  assert.deepEqual(at("#tests?metric=cost.estimated").slice(0, 2), ["code", "tests"], "a metric that never lived on Quality leaves the old tab's target");
});

// @req UI-34
test("the Code renderers' links keep the page's scope, View and filter while they move the focus, and switch the View, colour and filter", () => {
  const c = codeCtx({ focus: "src", pic: "deps", colour: "churn", scope: { view: "code", range: "30d", project: "/p", pic: "deps", colour: "churn" } });
  assert.deepEqual([c.focus, c.pic, c.colour], ["src", "deps", "churn"]);
  assert.equal(c.href("src/a"), "#code?range=30d&project=%2Fp&focus=src%2Fa&pic=deps&colour=churn");
  assert.equal(c.href("", { pic: "tests" }), "#code?range=30d&project=%2Fp&pic=tests&colour=churn");
  assert.equal(c.href("src", { colour: "size" }), "#code?range=30d&project=%2Fp&focus=src&pic=deps&colour=size");
  const f = codeCtx({ only: "cycles", scope: { view: "code", only: "cycles" } });
  assert.equal(f.only, "cycles");
  assert.deepEqual([f.href("src"), f.href("", { only: null }), f.href("", { only: "hotspot" }), f.href("", { colour: "who" })], ["#code?focus=src&only=cycles", "#code", "#code?only=hotspot", "#code?colour=who&only=cycles"]);
  assert.equal(c.tablesHref, "#code?range=30d&project=%2Fp&details=1&focus=src&pic=deps&colour=churn", "Show all as table keeps the level and opens the details");
  const bare = codeCtx({});
  assert.deepEqual([bare.focus, bare.pic, bare.colour, bare.only], ["", "map", "flags", null]);
  assert.equal(bare.href("x"), "#code?focus=x");
  assert.ok(!("pics" in bare) && !("colours" in bare), "the renderers read the Views and colours from code/pics.js, not from the context");
});

// @req UI-11
test("the scope and disclosure state round-trip through the URL hash, defaults left out", () => {
  assert.deepEqual(parseHash(""), DEFAULTS);
  assert.deepEqual(parseHash(undefined), DEFAULTS);
  assert.equal(parseHash("#nope").view, "overview");
  assert.equal(parseHash("#tests/unit").view, "code", "old tab links land on the view that absorbed them");
  assert.equal(parseHash("#live").view, "setup");
  const s = parseHash("#flow?range=30d&branch=main&session=abc&project=%2Fx&metric=dora.leadTime&details=1");
  assert.deepEqual(s, { view: "flow", range: "30d", branch: "main", session: "abc", project: "/x", product: null, compare: null, metric: "dora.leadTime", details: true, paradigm: "classic", alt: null, focus: null, pic: null, colour: null, only: null, sel: null, zoom: null, d3: null, from: null, to: null, at: null, legacyFrom: null });
  assert.equal(toHash(s), "#flow?range=30d&project=%2Fx&branch=main&session=abc&metric=dora.leadTime&details=1");
  assert.deepEqual(parseHash(toHash(s)), s);
  assert.equal(parseHash("#cost?range=forever").range, "7d", "an unknown range falls back to 7 days");
  const lens = parseHash("#cost?product=codex&compare=products%3Aclaude-code%2Ccodex");
  assert.deepEqual([lens.product, lens.compare], ["codex", "products:claude-code,codex"], "the product lens and an open Compare live in the URL");
  assert.equal(toHash(lens), "#cost?product=codex&compare=products%3Aclaude-code%2Ccodex");
  assert.equal(parseHash("#cost?product=DROP%20TABLE").product, null, "only a product id is taken from a link");
  assert.equal(scopeText({ range: "7d", product: "codex" }), "Last 7 days · Codex CLI · all branches");
  assert.equal(toHash({ view: "cost", range: "7d" }), "#cost");
  assert.equal(toHash({}), "#overview");
  assert.deepEqual([levelOf({}), levelOf({ metric: "x" }), levelOf({ metric: "x", details: true })], [2, 3, 4]);
  assert.equal(scopeText({ range: "30d", branch: "main", session: "abcdefghijk" }), "Last 30 days · branch main · session abcdefgh");
  assert.equal(scopeText({ range: "zzz" }), `${RANGE_LABEL["7d"]} · all branches`);
});

// @req UI-9
test("the breadcrumb shows the disclosure depth, each level above a link back up", () => {
  const c = crumbs({ view: "flow", metric: "dora.leadTime", details: true }, defs);
  has(c, 'aria-label="Breadcrumb"', '<a href="#flow">Flow</a>', `href="#flow?metric=dora.leadTime">${byId(defs, "dora.leadTime").name}</a>`, 'aria-current="location">Details');
  has(crumbs({ view: "x", metric: "un.known" }), "Overview", 'aria-current="location">un.known');
  assert.ok(!crumbs({ view: "cost" }, defs).includes("<a "), "the top level is not a link to itself");
});

// @req UI-9
test("bands come from the registry in the metric's direction, DORA bands included; trends say which way is better", () => {
  const d = (id: string) => byId(defs, id);
  assert.deepEqual([0.8, 0.6, 0.3].map((v) => bandOf(d("tokens.cacheHitRate"), v)), ["good", "warn", "bad"]);
  assert.deepEqual([0.02, 0.12, 0.5].map((v) => bandOf(d("dora.changeFailureRate"), v)), ["good", "warn", "bad"]);
  assert.deepEqual([2, 0.05, 0.001].map((v) => bandOf(d("dora.deployFrequency"), v)), ["good", "warn", "bad"]);
  assert.equal(bandOf(d("pipeline.failRate"), 0.1), "warn");
  assert.deepEqual([bandOf(d("status.waiting"), 3), bandOf(d("tokens.cacheHitRate"), null), bandOf(d("tokens.cacheHitRate"), NaN), bandOf(null, 1)], ["unknown", "unknown", "unknown", "unknown"]);
  assert.deepEqual([bandOf(d("guardrails.ok"), true), bandOf(d("guardrails.ok"), false)], ["good", "bad"]);
  assert.equal(trendOf([1]), null);
  assert.equal(trendOf(null as any), null);
  assert.deepEqual(trendOf([10, 10, 20], "lower"), { dir: "up", pct: 0.5, status: "bad", arrow: "↑" });
  assert.equal(trendOf([10, null, 5], "lower")!.status, "good");
  assert.equal(trendOf([10, 5], "higher")!.arrow, "↓");
  assert.equal(trendOf([10, 10.2], "higher")!.dir, "flat");
  assert.equal(trendOf([0, 0])!.pct, 0);
  assert.equal(trendOf([0, 3])!.pct, 1);
  assert.equal(trendOf([1, 3])!.status, "unknown", "neutral metrics get no good/bad trend");
  assert.deepEqual([fmtMetric(d("dora.leadTime"), 60_000), fmtMetric(d("cost.estimated"), 3.456), fmtMetric(d("tokens.cacheHitRate"), 0.5), fmtMetric(d("savings.developerHours"), 2), fmtMetric(d("savings.developerHours"), null), fmtMetric(d("improvements.minutesPerWeek"), 5), fmtMetric(d("improvements.minutesPerWeek"), null), fmtMetric(d("health.score"), 61.6), fmtMetric(d("health.score"), null), fmtMetric(d("guardrails.ok"), true), fmtMetric(d("guardrails.ok"), false), fmtMetric(d("guardrails.ok"), null), fmtMetric(d("tokens.new"), 12_000), fmtMetric(null, 3)],
    ["1 min", "$3.46", "50%", "2 h", "–", "5 min", "–", "62", "–", "Holding", "Broken", "–", "12k", "3"]);
});

// @req UI-9 COST-1
test("a headline never calls a band-less number healthy while it moves the wrong way (spend rising)", () => {
  const rising = { name: "Estimated cost", value: 40, status: "unknown", display: "$40", trend: { dir: "up", pct: 0.5, status: "bad" } };
  const falling = { name: "Cache hit rate", value: 0.4, status: "unknown", display: "40%", trend: { dir: "down", pct: -0.5, status: "bad" } };
  const good = { name: "Other", value: 1, status: "unknown", display: "1", trend: { dir: "down", pct: -0.9, status: "good" } };
  assert.equal(headline("cost", [rising] as any), "Spend: estimated cost is rising ($40).");
  assert.equal(headline("cost", [rising, good] as any), "Spend: estimated cost is rising ($40); other fell 90% lately.");
  assert.equal(headline("code", [falling] as any, {}, "tests"), "Testing: cache hit rate is falling (40%).");
  assert.equal(headline("code", [{ ...falling, trend: null }] as any, {}, "tests"), "Testing is healthy.");
  assert.equal(headline("overview", [rising] as any, { wit_status: { waiting: [], inFlight: [] } }), "Nothing waits on you, nothing running; estimated cost is rising ($40).");
  // A real band still wins, and spend that is falling is still fine.
  assert.equal(headline("cost", [{ ...rising, trend: { dir: "down", pct: -0.5, status: "good" } }] as any), "Spend is healthy; estimated cost fell 50% lately.");
  const cost = keyNumbers("cost", data({ wit_tasks: { ...data().wit_tasks, totals: { ...data().wit_tasks.totals, cacheHit: 0.95 }, days: [{ day: "a", x: 1 }, { day: "b", x: 1 }, { day: "c", x: 9 }, { day: "d", x: 9 }] } }), defs);
  assert.match(headline("cost", cost), /^Spend: estimated cost is rising/);
});

// @req UI-9
test("each view's key numbers carry value, band, trend and definition; headlines are one plain sentence from the data", () => {
  const all = data();
  for (const v of VIEWS) {
    const nums = keyNumbers(v.key, all, defs);
    for (const n of nums) assert.ok(n.def && n.name && typeof n.display === "string", `${v.key} ${n.id}`);
    const h = headline(v.key, nums, all);
    assert.ok(h.endsWith(".") && !h.includes("\n"), `${v.key}: ${h}`);
  }
  const flow = keyNumbers("flow", all, defs);
  assert.equal(flow.find((n: any) => n.id === "dora.changeFailureRate")!.status, "bad");
  assert.equal(flow[0].display, "3.5/wk");
  assert.equal(flow[0].trend!.dir, "flat");
  assert.equal(flow[1].trend!.dir, "up");
  assert.equal(headline("flow", flow, all), `Delivery: change failure rate needs attention at 20%; ${flow[1].name.toLowerCase()} rose 300% lately.`);
  assert.equal(headline("overview", keyNumbers("overview", all, defs), all), `2 things wait on you, 1 running now; ${byId(defs, "health.score").name.toLowerCase()} worth a look (62).`);
  // Scored against your targets: the headline opens with how many are met.
  const targets = data({ wit_overview: { ...data().wit_overview, targets: { met: 3, measured: 5, total: 6, missed: ["Test-first share"], sentence: "3 of 5 targets met." } } });
  const tn = keyNumbers("overview", targets, defs).find((n: any) => n.id === "targets.met")!;
  assert.deepEqual([tn.value, tn.display], [3, "3 of 5"]);
  assert.match(headline("overview", keyNumbers("overview", targets, defs), targets), /^3 of 5 targets met; 2 things wait on you/);
  const calmTargets = data({ wit_status: { waiting: [], inFlight: [] }, wit_overview: targets.wit_overview });
  assert.match(headline("overview", keyNumbers("overview", calmTargets, defs), calmTargets), /^3 of 5 targets met; nothing waits on you/);
  const one = data({ wit_status: { waiting: [{ kind: "q" }], inFlight: [] }, wit_health: { ...data().wit_health, score: 95 } });
  assert.equal(headline("overview", keyNumbers("overview", one, defs), one), "1 thing waits on you, nothing running.");
  const calm = data({ wit_status: { waiting: [], inFlight: [] } });
  assert.match(headline("overview", keyNumbers("overview", calm, defs), calm), /^Nothing waits on you, nothing running/);
  assert.equal(headline("overview", keyNumbers("overview", calm, defs)), headline("overview", keyNumbers("overview", calm, defs), {}));
  const healthy = [{ name: "X", value: 1, status: "good", display: "1", trend: { dir: "flat", pct: 0 } }];
  assert.equal(headline("setup", healthy as any), "Your setup looks healthy.");
  assert.equal(headline("cost", healthy as any), "Spend is healthy.");
  assert.match(headline("flow", []), /No numbers here yet\. Deploys come from git/);
  assert.match(headline("cost", []), /No numbers here yet\. They appear/);
  // With nothing loaded every number says so instead of inventing one.
  for (const v of VIEWS) for (const n of keyNumbers(v.key, {}, defs)) assert.equal(n.value, null, `${v.key} ${n.id}`);
  assert.deepEqual(keyNumbers("nope", all, defs), []);
  assert.equal(keyNumbers("overview", data({ wit_overview: { ...data().wit_overview, targets: { met: 0, measured: 0, total: 6, missed: [] } } }), defs)[3].display, "–");
  assert.equal(keyNumbers("flow", data({ wit_dora: { ...data().wit_dora, deploys: 0 } }), defs)[0].display, "–");
  assert.equal(keyNumbers("code", data({ wit_tests: undefined, wit_health: { pyramid: { tests: 0 } } }), defs, "tests")[0].value, null);
  assert.equal(keyNumbers("setup", data({ wit_overview: { kpis: { hints: 0 }, days: [] } }), defs)[2].value, null);
  assert.equal(keyNumbers("improvements", data({ wit_improvements: { ...data().wit_improvements, backlog: { ranked: [], held: [] } } }), defs)[0].value, null);
  assert.equal(keyNumbers("cost", data({ wit_improvements: { ...data().wit_improvements, savings: { developerHours: null } } }), defs)[3].value, null);
});

// @req UI-9 UI-13
test("a key number is a button that opens Why?, with an ⓘ that names it, a trend and a band in words", () => {
  const n = keyNumbers("flow", data(), defs)[1];
  const t = numberTile({ ...n, status: "good" }, true);
  has(t, 'data-act="why"', 'aria-expanded="true"', 'class="num s-good open"', "↑", "trend up", 'data-act="info"', `aria-label="What is ${n.name}?"`, "✓", "Good");
  has(numberTile({ ...n, status: "unknown", value: null, trend: null, display: "–" }), "No data yet", 'aria-expanded="false"');
  assert.ok(!numberTile({ ...n, status: "unknown", value: 3, trend: null, display: "3" }).includes("No data yet"));
  has(numberTile({ ...n, status: "bad" }), "✕", "Bad");
  const pop = infoPopover(byId(defs, "tokens.cacheHitRate"));
  has(pop, 'role="dialog"', "Formula", "Source", 'href="#glossary?metric=tokens.cacheHitRate"', ">higher<");
  has(infoPopover(byId(defs, "status.running")), "read in context");
  assert.equal(infoPopover(null), "");
});

// @req UI-9
test("Why? shows the driver chart and Related chips that link to each metric's own view", () => {
  const all = data();
  for (const pg of VIEW_PAGES) for (const k of keyNumbersFor(pg.view, pg.pic)) {
    const html = whyPanel(pg.view, k.id, all, defs, {}, pg.pic);
    has(html, 'id="why-panel"', "Why?", 'data-act="close-why"');
    const empty = whyPanel(pg.view, k.id, {}, defs, {}, pg.pic);
    has(empty, 'class="why-chart"');
  }
  const why = whyPanel("flow", "ci.criticalPath", all, defs);
  has(why, "test", "60%", "40 min/wk · rising", 'href="#flow?metric=ci.bottleneckShare"', 'data-act="related"');
  has(whyPanel("flow", "ci.criticalPath", data({ wit_ci: { medianPathMs: null, bottlenecks: [] } }), defs), "gh");
  has(whyPanel("overview", "health.score", all, defs), "ring", "needs a look", "no data", ">bad<", ">good<");
  has(whyPanel("code", "tests.flaky", all, defs, {}, "tests"), "a.test", "<code>b</code>", "<code>c</code>");
  has(whyPanel("code", "tests.flaky", data({ wit_tests: { pyramid: {}, flaky: [] } }), defs, {}, "tests"), "No flaky tests");
  has(whyPanel("overview", "status.waiting", all, defs), "Pick a plan", "approve");
  has(whyPanel("overview", "status.waiting", data({ wit_status: { waiting: [], inFlight: [] } }), defs), "Nothing waits on you.");
  has(whyPanel("cost", "savings.developerHours", data({ wit_improvements: { savings: {} } }), defs), "Tokens saved");
  has(whyPanel("glossary", "tokens.cacheHitRate", all, defs), "Show details");
  has(whyPanel("cost", "cost.perTask", {}, defs), "Not enough data");
  assert.equal(whyPanel("flow", "no.such", all, defs), "");
  // A related metric with no registry entry is left out rather than shown blank.
  const fake = [{ ...byId(defs, "ci.runs"), related: ["missing.one", "ci.passRate"] }, byId(defs, "ci.passRate")];
  assert.equal((whyPanel("flow", "ci.runs", all, fake).match(/class="chip"/g) ?? []).length, 1);
  has(whyPanel("flow", "ci.runs", all, [{ ...byId(defs, "ci.runs"), related: [] }]), "Why?");
});

// @req UI-9 UI-12
test("a summary shows levels 1–2 only; Why? and details appear when asked; skeleton while loading", () => {
  const all = data();
  const s = renderSummary("flow", all, defs);
  has(s, 'class="headline"', 'class="nums"', "Show details", 'aria-expanded="false"');
  assert.ok(!s.includes('id="why-panel"'), "no Why? by default");
  has(renderSummary("flow", all, defs, { metric: "dora.leadTime", details: true }), 'id="why-panel"', "Hide details", 'aria-expanded="true"');
  assert.ok(!renderSummary("flow", all, defs, { metric: "tokens.new" }).includes('id="why-panel"'), "a metric from another view opens nothing here");
  has(renderSummary("flow", all, defs, { metric: "ci.medianRun" }), 'id="why-panel"', "under “Show details”");
  has(renderSummary("overview", all, defs), "Top improvements", "Trim agent", "saves ~18 min/wk", 'href="#improvements"');
  has(renderSummary("overview", data({ wit_improvements: undefined }), defs), "Old style");
  assert.ok(!renderSummary("overview", data({ wit_improvements: undefined, wit_health: { ...data().wit_health, improvements: undefined } }), defs).includes("Top improvements"));
  has(renderSummary("cost", {}, defs), 'aria-busy="true"');
  assert.equal(skeleton().match(/sk-num/g)!.length, 4);
  has(renderSummary("glossary", {}, defs), "Show details");
  has(emptyState("None", "do <code>x</code>"), 'role="status"', "<b>None</b>", "<code>x</code>");
});

// @req IMPR-1 IMPR-3 IMPR-4 UI-12
test("Improvements lists the ranked backlog, held items with why, guardrails and experiments with verdicts and reasons, with empty states", () => {
  const d = data().wit_improvements;
  const html = renderImprovements(d);
  has(html, "Ranked backlog", "Trim agent", ">9<", "Held back", "Big one", "estimated 340 changed lines exceeds 200; split it", "Bigger", "missing hypothesis; missing target metric", "A guardrail broke", "Experiments", "p-good", "p-bad", "faster", "slower; guardrail x failed");
  // The verdict's word, never the object it is kept in.
  has(html, "</span> adopt</span>", "</span> reject</span>", "</span> inconclusive</span>");
  assert.ok(!html.includes("[object Object]"));
  const none = renderImprovements({ backlog: { ranked: [], held: [] }, guardrails: { ok: true, results: [] }, experiments: [], savings: {} });
  has(none, "Nothing to improve right now", "All holding", "No guardrail checked yet", "No experiments yet", "wit.json");
  assert.ok(!none.includes("Held back"));
  has(renderImprovements(null), "aria-busy");
});

// @req UI-14
test("the glossary lists every metric by view, filters by words, highlights one and links to its view", () => {
  const all = renderGlossary(defs);
  for (const d of defs) assert.ok(all.includes(`id="g-${d.id.replace(/\./g, "-")}"`), d.id);
  has(all, "Formula:", "Source:", 'href="#glossary?metric=', "Show in Flow");
  has(renderGlossary(defs, "", "tokens.cacheHitRate" as any), 'g-item hl" id="g-tokens-cacheHitRate"');
  assert.ok(filterDefs(defs, "cache").every((d: any) => `${d.id} ${d.name} ${d.short} ${d.definition}`.toLowerCase().includes("cache")));
  assert.equal(filterDefs(defs, "  ").length, defs.length);
  assert.equal(filterDefs(defs, null).length, defs.length);
  has(renderGlossary(defs, "zzzzqqq"), "No metric matches");
  has(renderGlossary(null), "aria-busy");
  has(renderGlossary([{ ...defs[0], related: ["gone"] }]), ">gone<");
  has(renderGlossary([{ ...defs[0], related: [] }]), defs[0].name);
});

// @req UI-10 UI-13
test("⌘K matches questions, views, metrics (by name, id and synonyms) and items, intents first", () => {
  const idx = searchIndex(defs, [{ kind: "hook", name: "route-prompt" }, { kind: "session", name: "b5f0c0e2" }]);
  const top = (q: string) => search(idx, q)[0];
  assert.deepEqual(top("why is CI slow")!.target, { view: "flow", metric: "ci.criticalPath" });
  assert.deepEqual(top("what costs the most")!.target, { view: "cost", metric: "cost.estimated" });
  assert.deepEqual(top("flaky tests")!.target, { view: "code", pic: "tests", metric: "tests.flaky" });
  // Quality and tests are still words ⌘K knows: both open Code › Tests.
  for (const q of ["quality", "tests"]) assert.deepEqual([search(idx, q).find((e: any) => e.kind === "view")!.target, search(idx, q).find((e: any) => e.kind === "view")!.label], [{ view: "code", pic: "tests" }, "Code › Tests"], q);
  assert.deepEqual(search(idx, "dependencies").find((e: any) => e.kind === "view")!.target, { view: "code", pic: "deps" });
  assert.equal(search(idx, "flaky tests")[0].hint, "Code › Tests › Flaky tests");
  assert.equal(searchIndex(defs).find((e: any) => e.kind === "metric" && e.target.metric === "coverage.lines")!.hint.startsWith("Code › Tests · "), true);
  assert.deepEqual(searchIndex(defs).find((e: any) => e.kind === "metric" && e.target.metric === "coverage.lines")!.target, { view: "code", pic: "tests", metric: "coverage.lines" });
  assert.equal(top("cache hit")!.target.metric, "tokens.cacheHitRate");
  assert.equal(top("money")!.target.view, "cost", "synonyms find metrics");
  assert.equal(top("route-prompt")!.kind, "item");
  assert.equal(top("b5f0")!.target.item.kind, "session");
  assert.equal(top("lead tme")!.target.metric, "dora.leadTime", "letters in order match fuzzily");
  assert.deepEqual(search(idx, "qqqzzz"), []);
  assert.equal(search(idx, "").every((e: any) => e.kind === "view" || e.kind === "intent"), true);
  assert.ok(search(idx, "how").length > 0, "a query of only filler words still searches");
  assert.equal(search(idx, "a", 3).length, 3);
  assert.ok(INTENTS.every((i: any) => VIEWS.some((v) => v.key === i.target.view) || i.target.compare || i.target.switcher));
  assert.deepEqual(top("compare claude vs codex")!.target, { compare: "products:claude-code,codex" });
  assert.equal(top("before after enabling")!.target.compare, "at");
  assert.equal(top("switch project")!.target.switcher, true);
  assert.equal(top("scan registries")!.target.view, "discover");
  const more = searchIndex(defs, [], [{ label: "Before/after adding ship", terms: "compare before after enabling ship", target: { compare: "at:5" } }]);
  assert.deepEqual(search(more, "before after ship")[0].target, { compare: "at:5" });
  assert.equal(search(more, "before after ship")[0].hint, "Opens the Compare drawer");
  assert.equal(search(more, "switch project")[0].hint, "Opens the project switcher");
  assert.ok(searchIndex().length > 0, "works before the registry has loaded");
  assert.ok(searchIndex([], []).some((e: any) => e.hint.includes("ci.criticalPath")), "an intent names its metric id until definitions load");
  const html = renderResults(search(idx, "flaky"), 1);
  has(html, 'role="listbox"', 'role="option"', 'id="pal-0"', 'aria-selected="false"', 'id="pal-1" data-i="1" aria-selected="true"');
  has(renderResults([]), "No match", 'role="status"');
});

// @req UI-9
test("view logic copes with missing pieces: no registry, unlabeled rows, unknown views", () => {
  assert.equal(byId(undefined, "x"), null);
  assert.equal(keyNumbers("flow", data(), [])[0].name, "dora.deployFrequency", "falls back to the id before definitions load");
  const d = data({ wit_tests: { pyramid: { tests: 1, failed: 0, coverage: { lines: 1 }, children: [{ key: "k", coverage: { lines: 0.5 } }] } } });
  has(whyPanel("code", "coverage.lines", d, defs, {}, "tests"), ">k<");
  const imp = data({ wit_improvements: { ...data().wit_improvements, backlog: { ranked: [{ title: "t", score: 1 }], held: [] } } });
  assert.equal(keyNumbers("improvements", imp, defs)[1].value, 0);
  assert.match(headline("cost", [{ name: "X", value: 1, status: "good", display: "1", trend: { dir: "down", pct: -0.5 } }] as any), /fell 50%/);
  assert.match(headline("cost", [{ name: "X", value: 1, status: "good", display: "1", trend: { dir: "up", pct: 29 } }] as any), /rose sharply/);
  assert.equal(headline("improvements", keyNumbers("improvements", data(), defs), data()), "2 improvements ranked; start with “Trim agent”, but a quality guardrail broke.");
  const one = data({ wit_improvements: { ...data().wit_improvements, guardrails: { ok: true, results: [] }, backlog: { ranked: [{ title: "t", score: 1 }], held: [] } } });
  assert.equal(headline("improvements", keyNumbers("improvements", one, defs), one), "1 improvement ranked; start with “t”.");
  has(whyPanel("nope", "ci.runs", data(), defs), "Show details");
  has(whyPanel("flow", "ci.runs", data(), [{ ...byId(defs, "ci.runs"), related: ["odd"] }, { ...byId(defs, "ci.runs"), id: "odd", view: "elsewhere" }]), "elsewhere");
  has(renderSummary("nope", {}, defs), "aria-busy");
});

// @req UI-11 UI-19
test("the scope bar's one project control names the project in the link or saved, else the one the server reads, never the first listed", () => {
  assert.deepEqual(projectButton("/w/busy", "/w/served"), { text: "Project: busy ▾", title: "/w/busy", aria: "Project: busy. Switch project" }, "a saved or linked choice wins");
  assert.equal(projectButton(null, "/w/served").text, "Project: served ▾");
  assert.equal(projectButton("/w/trailing/", null).text, "Project: trailing ▾");
  assert.deepEqual(projectButton(null, undefined), { text: "Project ▾", title: "", aria: "Switch project" }, "nothing known: nothing named");
  assert.deepEqual([projectName("/w/sheild"), projectName("/w/x/"), projectName(null)], ["sheild", "x", ""]);
});

// @req UI-13
test("the theme toggle cycles system, light and dark and only forces a theme off system", () => {
  assert.deepEqual(THEMES, ["system", "light", "dark"]);
  assert.deepEqual([undefined, null, "", "neon", "light", "dark", "system"].map(themeOf), ["system", "system", "system", "system", "light", "dark", "system"]);
  assert.deepEqual(["system", "light", "dark", "bogus"].map(nextTheme), ["light", "dark", "system", "light"]);
  assert.deepEqual(["system", "light", "dark", null].map(themeAttr), [null, "light", "dark", null]);
  assert.deepEqual(themeLabel("dark"), { text: "Theme: Dark", aria: "Colour theme: Dark. Activate to switch to System." });
});

// @req DISC-7 TRIAL-4
test("Discover's key numbers, headline and Why? read the recommendations, their value and open trials", () => {
  const rec = (kind: string, title: string, monthly: number | null) => ({ id: `${kind}:${title}`, kind, title, evidence: { grade: "B", label: "tried here", basis: "" }, value: { monthly, low: null, high: null, basis: "" }, why: "w", listing: null, trust: null, switching: { label: "A minute", steps: [], undo: [] } });
  const d = data({ wit_discover: { recommendations: [rec("try", "Playwright MCP", 12), rec("remove", "Old hook", null), rec("try", "Linter", 3)], trials: [{ name: "Zod", status: "running", sessions: { before: 4, since: 2 } }, { name: "Gone", status: "ended", sessions: { before: 1, since: 1 } }] } });
  const nums = keyNumbers("discover", d, defs);
  assert.deepEqual(nums.map((n: any) => n.value), [3, 12, 1]);
  assert.equal(nums[1].display, "≈$12.00/mo");
  assert.equal(headline("discover", nums, d), "3 recommendations; start with “Playwright MCP” (B evidence, ≈$12.00 a month).");
  has(whyPanel("discover", "discover.recommendations", d, defs), "Try", "Remove");
  has(whyPanel("discover", "discover.value", d, defs), "Playwright MCP", "B evidence");
  has(whyPanel("discover", "trials.open", d, defs), "Zod", "running · 4 sessions before, 2 since");
  assert.ok(!whyPanel("discover", "trials.open", d, defs).includes("Gone"));
  has(whyPanel("discover", "trials.open", data({ wit_discover: { recommendations: [], trials: [] } }), defs), "No trial is running");
  const none = data({ wit_discover: { recommendations: [], trials: [] } });
  assert.equal(headline("discover", keyNumbers("discover", none, defs), none), "Nothing to recommend yet: scan the registries, or come back after more sessions.");
  assert.equal(keyNumbers("discover", none, defs)[1].display, "–");
  const one = data({ wit_discover: { recommendations: [rec("keep", "X", null)], trials: [] } });
  assert.match(headline("discover", keyNumbers("discover", one, defs), one), /^1 recommendation; start with “X” \(B evidence\)\.$/);
  has(renderSummary("discover", data({ wit_discover: { ...d.wit_discover, catalog: { fetchedAt: null, stale: false, listings: 0 }, topics: [] } }), defs, { discover: { dismissed: [] } }), "dcard primary", "Playwright MCP");
  has(renderSummary("cost", data({ wit_budget: { days: 7, cost: 0, parts: [], budget: null } }), defs, { canApply: true, product: "codex" }), "Wit's own spend", 'data-act="budget-set"');
  has(renderSummary("flow", data(), defs, { product: "codex" }), "Showing every product here");
});

// @req PRICE-2
test("a cost key number whose totals include a model priced as its family is shown with ≈; exact totals, or no data, are not", () => {
  const show = (totals: any) => keyNumbers("cost", data({ wit_tasks: { ...data().wit_tasks, totals: { ...data().wit_tasks.totals, ...totals } } }), defs).filter((n: any) => n.id === "cost.estimated" || n.id === "cost.perTask").map((n: any) => n.display);
  assert.deepEqual(show({ approx: false }), ["$12.50", "$0.40"]);
  assert.deepEqual(show({}), ["$12.50", "$0.40"]);
  assert.deepEqual(show({ approx: true }), ["≈$12.50", "≈$0.40"]);
  assert.deepEqual(show({ approx: true, cost: null, costPerTask: null }), ["–", "–"]);
});

// @req QUAL-3
test("Quality's failing-tests number is failures among tests that ran, as its definition and the scorecard say: never-run and skipped tests are left out", () => {
  const ran = (pyramid: Record<string, number>) => keyNumbers("code", data({ wit_tests: { pyramid: { children: [], ...pyramid }, flaky: [] } }), defs, "tests")[0];
  // 8 tests: 5 passed, 1 failed, 1 skipped, 1 never ran: 1 of 6 ran failed.
  assert.equal(ran({ tests: 8, passed: 5, failed: 1, skipped: 1 }).value, 1 / 6);
  assert.equal(ran({ tests: 8, passed: 5, failed: 1, skipped: 1 }).display, "17%");
  // Tests found but none ran: no data, not 0%.
  assert.equal(ran({ tests: 3, passed: 0, failed: 0, skipped: 0 }).value, null);
});

// @req UI-30
test("a link that doesn't name the project, range or AI product keeps the ones chosen; one that names them wins; drill-downs aren't carried", () => {
  const prev = { project: "/work/app", range: "30d", product: "codex", branch: "main", session: "s1" };
  // Every design's view links are bare (#flow): the scope chosen stays.
  const bare = withScope("#flow", prev);
  assert.deepEqual([bare.view, bare.project, bare.range, bare.product], ["flow", "/work/app", "30d", "codex"]);
  assert.deepEqual([bare.branch, bare.session], [null, null], "branch and session belong to the view they were picked in");
  // The rest of the page state comes from the link.
  const deep = withScope("#cost?metric=cost.total&details=1", prev);
  assert.deepEqual([deep.view, deep.metric, deep.details, deep.project], ["cost", "cost.total", true, "/work/app"]);
  // A link that names them wins, each on its own.
  assert.equal(withScope("#flow?project=%2Fwork%2Fother", prev).project, "/work/other");
  assert.equal(withScope("#flow?range=today", prev).range, "today");
  assert.equal(withScope("#flow?range=7d", prev).range, "7d", "even the default, when the link names it");
  assert.equal(withScope("#flow?product=claude-code", prev).product, "claude-code");
  assert.deepEqual([withScope("#flow?range=today", prev).project, withScope("#flow?project=%2Fx", prev).range], ["/work/app", "30d"]);
  // No hash at all (a first visit): Overview, in the scope chosen.
  assert.deepEqual([withScope(undefined, prev).view, withScope(undefined, prev).project], ["overview", "/work/app"]);
  // Nothing chosen yet: the server's own project and the defaults.
  assert.deepEqual(withScope("#flow", {}), parseHash("#flow"));
  assert.deepEqual(withScope("#flow", { project: null, range: undefined }), parseHash("#flow"));
});
