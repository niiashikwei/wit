// Practices' renderers at their edges (2.16 slice 4's mutation check of practices.js): each boundary,
// each count of names, each fallback and each decorative mark pinned, so a small wrong change to any of
// them makes a test here fail. The Views themselves are in practices-page.test.ts.
import assert from "node:assert/strict";
import { test } from "node:test";
import {
  cardTools, gainDriver, gainName, gainSub, linkNames, needsLook, overlapWith, OVERLAPS, practicesHeadline, practicesHeadlineHtml, practicesTop, prTime, renderPracticeTools, togglePanel, usageChart,
} from "../web/src/practices.js";
import { renderItems, renderMachine, renderPractices, renderResources } from "../web/src/views.js";
import { statusMark } from "../web/src/briefing.js";
import { card, CARDS, cost, missed, P, PA, tool, tools } from "./practices-fixtures.ts";
import { PARADIGMS, presentView } from "../web/src/paradigms/index.js";
import { DATA, DEFS } from "./helpers/paradigmFixture.ts";

/** The report with these tools in place of the fixture's (its counts kept). */
const withTools = (list: unknown[], over: object = {}) => ({ ...P, tools: { ...tools, tools: list, ...over } });
/** Every `role="img"` mark in the html: a decorative dot beside its own words has none. */
const imgs = (html: string) => (html.match(/role="img"/g) ?? []).length;

// @req PRAC-10
test("prTime switches unit exactly at a minute and an hour, rounds at the half, and keeps tenths only under 10 s", () => {
  assert.deepEqual([prTime(3_600_000), prTime(3_599_999), prTime(60_000), prTime(59_999)], ["1 h", "60 min", "1 min", "60 s"]);
  assert.deepEqual([prTime(5_580_000), prTime(90_000), prTime(6_250), prTime(10_500)], ["1.6 h", "2 min", "6.3 s", "11 s"]);
});

// @req PRAC-10
test("the gain tile: its name over today, everything or n days; its line names the two longest waits and the router's tokens only when they saved something", () => {
  assert.deepEqual([gainName({ range: "today" }), gainName({ range: "all" }), gainName({ range: "7d" }), gainName(null)], ["Gain today, net", "Gain over everything recorded, net", "Gain in 7 days, net", "Gain in 30 days, net"]);
  assert.equal(gainSub(P, null), "gained ≈$147 (task time × $100/h), spent ≈$260 waiting on coverage-gate and guard");
  assert.equal(gainSub(P, { real: { saved: 0 } }), gainSub(P, null), "a router that saved nothing isn't named");
  assert.match(gainSub(P, { real: { saved: 0.5 } }), /; router's \$0\.50 of tokens apart$/);
});

// @req PRAC-10
test("why the net is what it is: each on practice that saved, waited or saved tokens, never an off one or one with nothing to say", () => {
  const p = (cards: unknown[], cost: object) => ({ ...P, cards, tools: { ...tools, cost } });
  assert.equal(gainDriver(undefined), "");
  assert.equal(gainDriver({ cards: [] }), "");
  assert.equal(gainDriver(p([card("a", { on: false })], { a: cost({ timeUsd: 5, waitUsd: 2 }) })), "", "an off practice is left out");
  assert.equal(gainDriver(p([card("a"), card("b")], { a: cost() })), "", "nothing saved or waited, and no cost at all: nothing to say");
  const one = (k: object) => gainDriver(p([card("a")], { a: cost(k) }));
  assert.equal(one({ waitUsd: 2 }), '<ul class="plain pr-net"><li>A: saved ≈$0, its tools waited ≈$2.00</li></ul>');
  assert.equal(one({ tokensUsd: 3 }), '<ul class="plain pr-net"><li>A: saved ≈$0, its tools waited ≈$0 ($3.00 of tokens, apart)</li></ul>');
  assert.match(one({ timeUsd: 4 }), /A: saved ≈\$4\.00/);
});

// @req PRAC-10
test("linkNames links each name where it first stands free: at the very start, side by side, in text order, past an earlier link's span", () => {
  const L = (name: string) => ({ name, href: `#${name}` });
  assert.equal(linkNames("x then y", [L("y"), L("x")]), '<a href="#x">x</a> then <a href="#y">y</a>');
  assert.equal(linkNames("ab", [L("a"), L("b")]), '<a href="#a">a</a><a href="#b">b</a>');
  assert.equal(linkNames("ab", [L("b"), L("a")]), '<a href="#a">a</a><a href="#b">b</a>');
  assert.equal(linkNames("ab a", [L("ab"), L("a")]), '<a href="#ab">ab</a> <a href="#a">a</a>', "a name inside an earlier link is found again after it");
  assert.equal(linkNames("xaa", [L("xa"), L("a")]), '<a href="#xa">xa</a><a href="#a">a</a>', "right after it");
});

// @req PRAC-10
test("the headline links the longest wait to its own practice's card, encoded, and only that one: a later wait named in the sentence stays text", () => {
  const net = (spentOn: unknown[]) => ({ wit_practices: withTools([], { net: { ...tools.net, spentOn } }) });
  const d = net([{ name: "stop-checks", waitMs: 3_600_000, usd: 60, practices: ["plan"] }, { name: "Opus", waitMs: 1, usd: 0, practices: ["tdd"] }]);
  assert.equal(practicesHeadlineHtml("cards", d), '3 practices on, net ≈−$113 of your time in 30 days: <a href="#practices?pic=cards&amp;item=plan">stop-checks</a>\'s 1 h of waiting outweighs what they save.');
  const opus = { wit_practices: { ...d.wit_practices, tools: { ...d.wit_practices.tools, tools: [{ ...missed, name: "scout", warn: { code: "overpowered", reason: "on Opus", item: null }, practices: [] }] } } };
  assert.ok(!practicesHeadlineHtml("cards", opus)!.includes('href="#Opus"') && !practicesHeadlineHtml("cards", opus)!.includes(">Opus</a>"), "the second wait isn't linked");
  assert.match(practicesHeadlineHtml("cards", net([{ name: "g", waitMs: 1, usd: 0, practices: ["a&b"] }]))!, /href="#practices\?pic=cards&amp;item=a%26b"/);
});

// @req PRAC-10
test("By practice's sentence: a loss only below zero, a gain only above it, two other warned tools at most; Tools' names three", () => {
  const top = [{ name: "gate", waitMs: 60_000, usd: 1 }];
  const at = (netUsd: number) => practicesHeadline("cards", { wit_practices: withTools([], { net: { ...tools.net, netUsd, spentOn: top } }) });
  assert.equal(at(0), "3 practices on, net ≈$0 of your time in 30 days.");
  assert.equal(at(0.5), "3 practices on, net ≈$0.50 of your time in 30 days: they save more than their tools' waiting costs.");
  const warned = (n: number) => Array.from({ length: n }, (_, i) => tool({ name: `t${i}`, warn: { code: "missed", reason: `missed ${i}`, item: null } }));
  assert.match(practicesHeadline("cards", { wit_practices: withTools(warned(3)) })!, /; also t0 missed 0 and t1 missed 1\.$/);
  assert.equal(practicesHeadline("tools", { wit_practices: withTools(warned(4)) }), "4 tools need a look: t0 (missed 0), t1 (missed 1) and t2 (missed 2).");
});

// @req PRAC-10
test("each View's question is its own, and Machine's disk share rounds the percentage", () => {
  assert.match(practicesTop("tools"), /<p class="meta imp-note">Which tools need a look\?<\/p>$/);
  assert.match(practicesTop("machine"), /<p class="meta imp-note">Is this machine keeping up\?<\/p>$/);
  assert.equal(practicesHeadline("machine", { wit_resources: { machine: { now: null, diskFree: 50.5, diskTotal: 101 }, commands: { test: { p50: null } } } }), "This machine is at no load sampled yet, 50% of its disk free; tests take – at the median.");
});

// @req PRAC-10 UI-12
test("Machine with an answer that has no machine or commands part: the headline says nothing was sampled yet, in every design, rather than the page failing", () => {
  const empty = "This machine is at no load sampled yet; tests take – at the median.";
  assert.equal(practicesHeadline("machine", { wit_resources: {} }), empty);
  assert.equal(practicesHeadline("machine", { wit_resources: { machine: { now: { cpu: 12 }, diskFree: null, diskTotal: null } } }), "This machine is at 12% load; tests take – at the median.");
  // The seeded model every design is checked against has such an answer (wit_resources: {}).
  for (const p of (PARADIGMS as any[]).filter((x) => ["classic", "samsara", "matrix"].includes(x.id))) assert.ok(presentView(p, "practices", DATA, DEFS, { pic: "machine", canApply: true }).includes(empty), p.id);
});

// @req PRAC-10
test("a card's tools cost: net ≈$0 or a small gain is no loss; a dot beside its own words is decorative", () => {
  for (const netUsd of [0, 0.5]) {
    const html = cardTools(card("coverage"), { ...P, tools: { ...tools, cost: { ...tools.cost, coverage: cost({ waitMs: 60_000, waitUsd: 1, netUsd, why: null }) } } });
    assert.match(html, new RegExp(`<p class="pr-cost">Its tools cost: ≈1 min waiting \\(≈\\$1\\.00\\) in 30 days · net ${netUsd ? "≈\\$0\\.50" : "≈\\$0"}</p>`));
    assert.ok(!html.includes("costs more than it saves"));
  }
  const loss = cardTools(card("coverage"), P);
  assert.match(loss, /<p class="pr-cost warn"><svg class="sd sd-warn" aria-hidden="true"/);
  assert.match(loss, /<li class="pr-tool warn"><svg class="sd sd-warn" aria-hidden="true"/);
  assert.equal(imgs(loss), 0);
});

// @req PRAC-10
test("Needs a look's warn dot sits beside the practice's name, so it is decorative; its own link encodes the practice, as every link of Practices' own does", () => {
  assert.match(needsLook({ ...P, tools: { ...tools, needs: [{ id: "a&b", label: "AB", reasons: ["r"] }] } }), /href="#practices\?pic=cards&amp;item=a%26b"/);
  const html = needsLook(P);
  assert.match(html, /<li><svg class="sd sd-warn" aria-hidden="true"[^>]*>.*<\/svg><b>COVERAGE<\/b>/);
  assert.equal(imgs(html), 0);
});

// @req PRAC-38
test("the toggle panel: a net of zero is measured, rework needs both sides, and an off practice offers no hook to also switch off", () => {
  const c = card("coverage", { shared: { rework: [null, 25] } });
  const zero = togglePanel(c, { ...P, tools: { ...tools, cost: { ...tools.cost, coverage: cost({ netUsd: 0 }) } } });
  assert.match(zero, /<dt>Rework<\/dt><dd>not measured yet<\/dd>[^]*<dt>Net<\/dt><dd>≈\$0<\/dd>/);
  const off = togglePanel(card("coverage", { on: false }), P);
  assert.ok(off.includes("Switch COVERAGE on?") && !off.includes("Also switch off"), "switching on: no hook to switch off with it");
  assert.deepEqual(overlapWith(OVERLAPS.find((o) => o.id === "judgement")!, PA), ["router", "tdd", "coverage", "solid", "pyramid", "requirements"], "the router once, then each card with a reviewer");
});

// @req PRAC-39
test("Tools' scope tables: Agents keeps them, a status or candidates filter alone says so when a scope is empty, the home note only on the home scope", () => {
  const agents = renderPracticeTools(P, { filter: { kind: "agent" } });
  assert.ok(agents.includes('class="pr-scope"') && agents.includes(">scout</button></th>") && !agents.includes(">coverage-gate</button></th>"));
  assert.match(renderPracticeTools(P, { filter: { status: "idle" } }), /id="pr-scope-wit">Wit <span class="meta">0<\/span><\/h2><p class="meta">None with these filters\.<\/p>/);
  assert.match(renderPracticeTools(P, { filter: { cand: true } }), /id="pr-scope-wit">Wit <span class="meta">0<\/span><\/h2><p class="meta">None with these filters\.<\/p>/);
  const html = renderPracticeTools(P);
  assert.equal((html.match(/Set in your home folder/g) ?? []).length, 1);
  assert.match(html, /<h2 id="pr-scope-home">Home folder <span class="meta">1<\/span><\/h2><p class="note">Set in your home folder/);
});

// @req PRAC-39
test("a phone's scope shows all of exactly three with no Show all; each dot beside its words is decorative, the row's warn mark named", () => {
  const three = renderPracticeTools(withTools([0, 1, 2].map((i) => tool({ id: `h${i}`, name: `h-${i}` }))));
  assert.ok(!three.includes("pr-show-all") && !/ hidden>/.test(three));
  const discover = { recommendations: [{ id: "remove:unused-skills", kind: "remove", tools: [{ kind: "skill", name: "lint" }] }] };
  const html = renderPracticeTools(P, { discover });
  assert.match(html, /<span class="pr-cand"><svg class="sd sd-warn" aria-hidden="true"/);
  assert.match(html, /<span class="pr-ro"><svg class="sd sd-good" aria-hidden="true"/);
  assert.match(html, /<p class="pr-why"><svg class="sd sd-warn" aria-hidden="true"/);
  // The only named marks: each warned row's (its reason as the label) and the chart.
  assert.equal(imgs(html), 3 + 1);
  assert.match(html, /<th scope="row"><svg class="sd sd-warn" role="img" aria-label="p95 41 s, over Stop's 10 s budget"/);
});

// @req PRAC-39
test("a Wit skill is a candidate under its own name; Only candidates to remove shows no rules or MCP tables", () => {
  const wit = tool({ id: "skill:wit:foo", kind: "skill", group: "wit", name: "wit:foo", practices: [] });
  const discover = { recommendations: [{ id: "remove:unused-skills", kind: "remove", tools: [{ kind: "skill", name: "foo" }] }] };
  assert.match(renderPracticeTools(withTools([wit]), { discover }), /<td><span class="pr-cand">/);
  const rules = [{ name: "r", blocks: 1, warns: 0, around: 0, lastAt: null }];
  const mcp = [{ name: "Read", label: "Read", kind: "built-in", runs: 3, p95: 1000, status: "active", lastAt: 1 }];
  const only = renderPracticeTools(withTools([wit], { rules, mcp }), { discover, filter: { cand: true } });
  assert.ok(!only.includes("pr-rules") && !only.includes("pr-mcp"));
  assert.match(renderPracticeTools(withTools([wit], { rules, mcp })), /<td class="num">1 s<\/td>/, "an MCP tool's p95 of 1000 ms reads 1 s");
  assert.match(renderPracticeTools(withTools([wit], { rules, mcp: [{ ...mcp[0], p95: 400 }] })), /<td class="num">400 ms<\/td>/);
});

// @req PRAC-39
test("Usage, speed and effect: the points, axes and labels where the scales put them", () => {
  const t = (name: string, runs: number, p95: number | null, over: object = {}) => tool({ name, runs, p95, warn: null, ...over });
  const pts = [t("a", 1, 10), t("b", 10, 100, { status: "idle" }), t("c", 100, 1000, { practices: [] }), t("z", 0, 50), t("y", 3, null)];
  const html = usageChart(withTools(pts));
  const mark = (band: string, x: number, y: number, name: string, ly = y) =>
    `<line class="pr-lead" x1="${x.toFixed(1)}" y1="${y.toFixed(1)}" x2="414" y2="${ly.toFixed(1)}"/><g class="pr-pt"><circle cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="8" class="pr-halo"/>${statusMark(band, Math.round(x), Math.round(y))}</g><text x="418" y="${(ly + 4).toFixed(1)}" font-size="11.5">${name}</text>`;
  const axes = '<line class="pr-axis" x1="52" y1="206" x2="400" y2="206"/><line class="pr-axis" x1="52" y1="16" x2="52" y2="206"/><text x="400" y="232" text-anchor="end" font-size="11">runs in 30 days →</text><text x="46" y="20" text-anchor="end" font-size="11">1 s</text><text x="46" y="206" text-anchor="end" font-size="11">10 ms</text><text x="52" y="220" font-size="11">1</text><text x="400" y="220" text-anchor="end" font-size="11">100</text>';
  assert.ok(html.includes(`<svg viewBox="0 0 560 240" width="560" height="240" role="img"`), html.slice(0, 400));
  assert.ok(html.includes(`>${axes}${mark("none", 400, 16, "c")}${mark("unknown", 226, 111, "b")}${mark("good", 52, 206, "a")}</svg>`), html);
  assert.match(html, /<div class="pr-legend" aria-hidden="true"><span><svg class="sd sd-good" aria-hidden="true"/);
  assert.equal(imgs(html), 1, "only the chart is named; the legend's marks are decorative");
  // One tool: across by its runs on a scale of at least ten, up at the middle.
  const one = usageChart(withTools([t("solo", 5, 41_000)]));
  assert.ok(one.includes(mark("good", 52 + Math.log10(5) * 348, 111, "solo")), one);
  assert.ok(one.includes('<text x="400" y="220" text-anchor="end" font-size="11">10</text>'));
  // Forty runs at most: the end label is rounded.
  assert.ok(usageChart(withTools([t("a", 2, 10), t("b", 40, 20)])).includes('text-anchor="end" font-size="11">40</text>'));
  // A label pushed under the bottom by half a pixel brings the column up by that half.
  const mid = 10 ** (1 + (3 * 15.5) / 190);
  const pushed = usageChart(withTools([t("lo", 10, 10), t("md", 10, mid), t("hi", 10, 10_000)]));
  assert.deepEqual([...pushed.matchAll(/<text x="418" y="([\d.]+)" font-size="11.5">(\w+)<\/text>/g)].map((m) => [m[2], m[1]]), [["hi", "19.5"], ["md", "194.0"], ["lo", "210.0"]]);
});

// @req PRAC-39
test("Usage, speed and effect with many tools grows 16 px a tool, its labels exactly 16 px apart", () => {
  const many = usageChart(withTools(Array.from({ length: 20 }, (_, i) => tool({ name: `t${i}`, warn: null }))));
  assert.match(many, / width="560" height="380" /);
  const ys = [...many.matchAll(/<text x="418" y="([\d.]+)" font-size="11.5">/g)].map((m) => Number(m[1]));
  assert.deepEqual(ys.slice(1).map((y, i) => y - ys[i]!), Array(19).fill(16));
  assert.equal(ys.at(-1), 380 - 34 + 4, "the last label sits on the bottom");
});

// @req PRAC-14 PRAC-38
test("renderPractices gives each card the report itself (the shell passes none): its own tools and, while open, its panel alone; the router's card is a link target with its panel", () => {
  const html = renderPractices({ ...P, cards: CARDS }, { canToggle: true, panel: "coverage" });
  assert.match(html, /<article class="pr-card" data-id="coverage" id="practice-coverage" tabindex="-1">[^]*Its own tools[^]*<div class="pr-panel" id="pr-panel-coverage" role="dialog"/);
  assert.equal((html.match(/role="dialog"/g) ?? []).length, 1);
  assert.equal((html.match(/aria-expanded="true" aria-controls="pr-panel-/g) ?? []).length, 1, "only the open card's switch controls a panel");
  const router = renderPractices({ ...P, cards: [...CARDS, card("router", { group: "Cost", agent: "hook" })] }, { canToggle: true, panel: "router" });
  assert.match(router, /<article class="pr-card" data-id="router" id="practice-router" tabindex="-1">/);
  assert.match(router, /id="pr-panel-router" role="dialog"/);
  assert.equal(renderPractices({ ...P, cards: [] }, {}).includes("pr-all"), false, "no cards: no Turn the other n on");
});

// @req PRAC-39
test("Machine has the resources and reads the Build row from the build command; a home item's row has no off note", () => {
  const cmd = (p50: number | null) => ({ p50, p95: p50, runs: 4, failed: 1, totalMs: 0 });
  const r = {
    sampledAt: 0, machine: { cores: 8, memTotal: 16 * 1024 ** 3, diskTotal: 1000, now: { cpu: 42.4, rss: 8 * 1024 ** 3 }, diskFree: 50 },
    now: { claude: { cpu: 5, rss: 300 * 1024 ** 2, procs: 3 }, mcp: null, hook: null, tools: null, wit: null }, peak: { claude: 1, mcp: 0, hook: 0, tools: 0, wit: 0 },
    cpu: { machine: [{ at: 1, v: 42 }] }, memory: { machine: [{ at: 1, v: 3 }] }, disk: { at: 0, latest: { project: 900, dependencies: 500, git: 0 }, series: {}, freeSeries: [] },
    commands: { test: cmd(41_000), build: cmd(null), recent: [] },
  };
  const html = renderMachine(r, { at: 0, now: 0 });
  assert.match(html, /<th scope="row">Build commands<\/th><td class="num">–<\/td>/);
  assert.ok(html.includes(`</div>${renderResources(r)}<section aria-labelledby="mc-cmd-h">`), "the resources between the live line and the commands");
  const item = { id: "skill:home:2", kind: "skill", name: "tidy", event: null, matcher: null, file: "~/.claude/skills", command: null, on: true, off: "Off stops tidy.", also: [], used: true, locked: null, capture: false, expect: "e" };
  const list = renderItems({ on: 1, total: 1, note: "n", groups: [{ key: "home", label: "Home directory", note: "h", on: 1, total: 1, readOnly: true, kinds: [{ label: "Skills", items: [item] }] }] });
  assert.ok(!list.includes("it-off") && !list.includes("Off stops tidy."));
});
