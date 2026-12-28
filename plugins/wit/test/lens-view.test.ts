// The dashboard's Wit 2.0 surfaces as pure functions: the product lens (PROD-13, UI-18), Discover's
// decision card and Scan's disclosure (DISC-7), trials (TRIAL-4), benchmarks (BENCH-7), the Compare
// drawer (CMP-8), Wit's own budget (BUD-5), products and the ranking (INV-3), "What changed"
// (TIME-3), targets (TARGET-5) and the project switcher (UI-19).
import assert from "node:assert/strict";
import { test } from "node:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import {
  benchConfirm, budgetCard, compareInput, compareSentence, compareSpec, decisionCard, discoverExtra, gradeBadge, honestCost, LENS_VIEWS, lensChips, lensNote,
  lensProducts, parseCompare, PRODUCT_ORDER, productColor, productLabel, renderBench, renderChanges, renderCompare, renderNeeds, renderProducts, renderRanking,
  renderSwitcher, renderTrials, SCAN_HOSTS, scanDisclosure, scanPanel, targetsDriver, targetsLead, targetsShow, valueText,
} from "../web/src/lens.js";
import { fmtDate } from "../web/src/format.js";

const has = (html: string, ...parts: string[]) => {
  for (const p of parts) assert.ok(html.includes(p), `expected ${JSON.stringify(p)} in ${html.slice(0, 300)}`);
};
const not = (html: string, ...parts: string[]) => {
  for (const p of parts) assert.ok(!html.includes(p), `did not expect ${JSON.stringify(p)}`);
};
const NOW = Date.UTC(2026, 11, 1);
const DAY = 86_400_000;

// @req PROD-13 UI-18
test("the product lens: fixed identity colours by product, chips with names, URL-kept choice, and a note where a view isn't split", () => {
  assert.equal(PRODUCT_ORDER.length, 7);
  assert.deepEqual(PRODUCT_ORDER.map(productColor), ["var(--s1)", "var(--s2)", "var(--s3)", "var(--s4)", "var(--s5)", "var(--s6)", "var(--s7)"], "slots, never cycled");
  assert.equal(productColor("someday"), "var(--muted)");
  assert.deepEqual([productLabel("codex"), productLabel("someday")], ["Codex CLI", "someday"]);
  const list = lensProducts({ products: [{ family: "zeta", sessions: 1 }, { family: "codex", sessions: 2 }, { family: "claude-code", sessions: 3 }], found: [] });
  assert.deepEqual(list, ["claude-code", "codex", "zeta"], "the fixed order first, then any other");
  assert.deepEqual(lensProducts(null), []);
  assert.equal(lensChips(["claude-code"], null), "", "one product: no lens to choose");
  const chips = lensChips(list, "codex");
  has(chips, 'role="group" aria-label="AI product"', '>All</button>', 'data-product="codex" aria-pressed="true"', 'data-product="" aria-pressed="false"', "Claude Code", 'class="sw"', "var(--s2)");
  has(lensChips(list, null), 'data-product="" aria-pressed="true"');
  has(lensChips(["claude-code"], "aider"), 'data-product="aider" aria-pressed="true"', "Aider");
  assert.deepEqual(LENS_VIEWS, ["cost", "practices"]);
  assert.equal(lensNote("flow", null), "");
  assert.equal(lensNote("cost", "codex"), "");
  has(lensNote("flow", "codex"), "Showing every product here", "Codex CLI lens");
  assert.deepEqual([honestCost({ cost: null, tokens: null }), honestCost({ cost: null, tokens: 5 }), honestCost({ cost: 1.75, approx: true, unpriced: 0 }), honestCost({ cost: 2, approx: false, unpriced: 4000 })],
    ["tokens not recorded", "unpriced", "≈$1.75", "$2.00 + 4.0k tokens unpriced"], "unpriced is never $0; ≈ marks family prices");
});

// @req UI-25
test("lens chips come only from products with sessions in the range; one only set up is listed in Setup, with no chip", () => {
  const setUpOnly = { days: 30, products: [{ family: "claude-code", label: "Claude Code", sessions: 2, prompts: 4, tokens: 1000, cost: 3, approx: false, unpriced: 0 }], found: [{ family: "claude-code", label: "Claude Code", scope: "project", standingTokens: 0 }, { family: "codex", label: "Codex CLI", scope: "user", standingTokens: 0 }] };
  assert.deepEqual(lensProducts(setUpOnly), ["claude-code"], "Codex is only set up: no chip");
  assert.equal(lensChips(lensProducts(setUpOnly), null), "", "one product with sessions: no lens");
  has(renderProducts(setUpOnly), "Set up here", "Codex CLI", "set up, no sessions yet");
  assert.equal(renderProducts(setUpOnly).match(/set up, no sessions yet/g)!.length, 1, "Claude Code has sessions");
  const used = { ...setUpOnly, products: [...setUpOnly.products, { family: "codex", label: "Codex CLI", sessions: 1, prompts: 1, tokens: 10, cost: 0.01, approx: false, unpriced: 0 }] };
  assert.deepEqual(lensProducts(used), ["claude-code", "codex"], "a chip once it has a session");
  not(renderProducts(used), "set up, no sessions yet");
  assert.deepEqual(lensProducts({ products: [{ family: "codex", sessions: 0 }], found: [] }), [], "no sessions, no chip");
});

// @req UI-13
test("a table that may scroll sideways (the Compare drawer's, Setup's) is a named region reachable by keyboard", () => {
  has(renderRanking({ ranking: [{ kind: "mcp", name: "github", products: [], uses: 1, lastAt: NOW }] }, NOW), '<div class="ltbl" tabindex="0" role="region" aria-label="Everything used, most first"><table>');
});

// @req DISC-12
test("every value Discover shows is a counterfactual, so it always carries ≈, whatever its grade or kind", () => {
  for (const kind of ["keep", "reconsider", "switch", "try"])
    for (const grade of ["A", "B", "C", "D"]) assert.match(valueText(rec({ kind, evidence: { grade, label: "", basis: "" } })), /^≈\$/, `${kind} ${grade}`);
  assert.equal(valueText(rec({ evidence: { grade: "A", label: "", basis: "" }, value: { monthly: null, low: null, high: null, basis: "" } })), "Not known yet", "nothing to hedge");
});

// @req UI-23
test("where something is set up reads the same everywhere: This project, Home folder · all projects, a plugin, or built-in", async () => {
  const { scopeLabel } = await import("../web/src/format.js");
  assert.deepEqual(["project", "user", "plugin", "other", undefined].map(scopeLabel), ["This project", "Home folder · all projects", "A plugin", "Built-in or elsewhere", "Built-in or elsewhere"]);
  // 2.16: Practices › Tools' scope tables are headed the same way.
  const tools = readFileSync(join(import.meta.dirname, "..", "web", "src", "practices.js"), "utf8");
  assert.ok(tools.includes('[["wit", "Wit"], ["project", "This project"], ["home", "Home folder"]]'), "Tools' scope tables use the same words");
});

// @req INV-3 PROD-12
test("Setup lists each product's activity honestly, where each is set up, and one ranking across products", () => {
  has(renderProducts(null), "Waiting");
  const d = { days: 30, products: [{ family: "claude-code", label: "Claude Code", sessions: 2, prompts: 4, tokens: 1000, cost: 3, approx: false, unpriced: 0 }, { family: "copilot", label: "GitHub Copilot", sessions: 1, prompts: 2, tokens: null, cost: null, approx: false, unpriced: 0 }],
    found: [{ family: "cursor", label: "Cursor", scope: "project", standingTokens: 120 }, { family: "codex", label: "Codex CLI", scope: "user", standingTokens: 0 }] };
  const html = renderProducts(d);
  has(html, "AI products", "Last 30 days", "Claude Code", "$3.00", "not recorded", "tokens not recorded", "This project", "about 120 tokens of rules", "Home folder · all projects", '<th scope="col" class="num">Sessions</th>');
  has(renderProducts({ days: 7, products: [], found: [] }), "No AI product worked here");
  not(renderProducts({ days: 7, products: [], found: [] }), "Set up here");
  assert.equal(renderRanking(null), "");
  const r = renderRanking({ ranking: [{ kind: "mcp", name: "github", products: ["claude-code", "codex"], uses: 12, lastAt: NOW - 3_600_000 }, { kind: "odd", name: "x", products: [], uses: 1, lastAt: NOW }] }, NOW);
  has(r, "Most used", "MCP server", "github", "Claude Code", "Codex CLI", ">12<", "1 h ago", ">odd<");
  // Every column has a header a screen reader can say, the rank column included.
  has(r, '<th scope="col" class="num">Rank</th>');
  not(r, '<th scope="col" class="num"></th>');
  has(renderRanking({ ranking: [] }), "Nothing used in this range");
  has(renderRanking({}), "Nothing used in this range");
});

// @req TIME-3
test("What changed lists the toolset's changes newest first, each a click from a before/after comparison", () => {
  assert.equal(renderChanges(null), "");
  const ev = (kind: string, label: string, detail: string | null = null) => ({ at: NOW, kind, id: `skill:${label}`, label, detail });
  const html = renderChanges({ events: [ev("added", "ship"), ev("updated", "lint", "1.0 → 1.1"), ev("weird", "x")], total: 40 }, 2);
  has(html, "What changed", "Added", "ship", "Updated", "1.0 → 1.1", 'data-act="compare-at"', `data-at="${NOW}"`, 'data-label="Added ship"', "38 older changes not shown");
  not(html, ">weird<");
  has(renderChanges({ events: [ev("weird", "x")], total: 1 }), ">weird<");
  not(renderChanges({ events: [ev("tuned", "x")], total: 1 }), "older changes");
  has(renderChanges({ events: [], total: 0 }), "No changes recorded yet");
});

// @req TARGET-5
test("the Overview reads targets: met of measured, the missed ones, and where to change them", () => {
  const t = { met: 3, measured: 5, missed: ["Test-first share"], sentence: "3 of 5 targets met." };
  assert.deepEqual([targetsShow(t), targetsShow({ measured: 0 }), targetsShow(null)], ["3 of 5", "–", "–"]);
  assert.deepEqual([targetsLead(t), targetsLead(undefined)], ["3 of 5 targets met", null]);
  has(targetsDriver(t), "Missed: <b>Test-first share</b>", "goals.yml", "wit targets init");
  has(targetsDriver({ ...t, missed: [] }), "No target is missed");
  assert.equal(targetsDriver(null), "");
});

// @req BUD-5
test("Cost shows Wit's own spend by part and its budget, set or cleared on Wit's own page", () => {
  assert.equal(budgetCard(null), "");
  const parts = [{ label: "The Coach's judge", unit: "prompt", count: 3, cost: 0.02, unpriced: 0 }, { label: "Scans", unit: "request", count: 1, cost: 0, unpriced: 1 }, { label: "Bench", unit: "run", count: 0, cost: 0, unpriced: 0 }];
  const none = budgetCard({ days: 30, cost: 0.02, parts, budget: null }, { canChange: true });
  has(none, "Wit's own spend", "Last 30 days", "3 prompts", "1 request", "1 unpriced", "No budget set", 'id="bud-amt"', '<option value="month" selected>', 'data-act="budget-set"');
  not(none, "Bench", 'data-act="budget-clear"');
  const st = (spent: number) => ({ amount: 10, period: "week", spent, left: 10 - spent, share: spent / 10, warn: spent >= 8, over: spent >= 10 });
  has(budgetCard({ days: 7, cost: 1, parts: [], budget: st(1) }, { canChange: true }), "Within budget", "$1.00 of $10.00 a week", "$9.00 left", 'aria-valuenow="10"', 'value="10"', '<option value="week" selected>', 'data-act="budget-clear"', "s-good");
  has(budgetCard({ days: 7, cost: 9, parts: [], budget: st(9) }), "Past 80%", "s-warn", "wit budget 10 month");
  has(budgetCard({ days: 7, cost: 12, parts: [], budget: st(12) }), "benchmark runs are blocked", "$0 left", 'aria-valuenow="100"', "s-bad");
});

// @req BUD-5 BUD-2
test("a part of Wit's own spend with no price says how many were unpriced, never $0", () => {
  const parts = [{ label: "Scans", unit: "request", count: 3, cost: 0, unpriced: 1 }, { label: "Bench", unit: "run", count: 2, cost: 0.5, unpriced: 1 }];
  const html = budgetCard({ days: 7, cost: 0.5, parts, budget: null });
  has(html, "3 requests · 1 unpriced", "2 runs · $0.50 · 1 unpriced");
  not(html, "$0 · 1 unpriced");
});

const rec = (over: Record<string, unknown> = {}) => ({
  id: "try:mcp:playwright", rank: 1, kind: "try", title: "Try Playwright MCP", why: "A web front end with no browser tests.", need: "browser-tests", toolId: "mcp:playwright",
  listing: { id: "mcp:playwright", name: "Playwright MCP" }, evidence: { grade: "C", label: "widely used", basis: "Many downloads." },
  trust: { score: 72, known: 7, checks: [{ id: "reviewed", label: "Reviewed before listing", status: "pass" }, { id: "secrets", label: "Needs no secrets", status: "fail" }, { id: "local", label: "Runs on this machine", status: "unknown" }] },
  switching: { effort: "minute", label: "A minute", steps: ["claude mcp add playwright"], undo: ["claude mcp remove playwright"] },
  value: { monthly: 12, low: 5, high: 20, basis: "From the need's estimate." }, trial: null, ...over,
});

// @req DISC-7
test("Discover's decision card: the recommendation, evidence grade, worth, switching cost, expandable trust checks and two choices", () => {
  assert.deepEqual([valueText(rec()), valueText(rec({ evidence: { grade: "A", label: "measured here", basis: "" }, value: { monthly: 30, low: null, high: null, basis: "" } })), valueText(rec({ value: { monthly: null, low: null, high: null, basis: "" } }))],
    ["≈$12.00 a month ($5.00–$20.00)", "≈$30.00 a month", "Not known yet"], "≈ on every value, measured here or not; never $0 for unknown");
  has(gradeBadge({ grade: "C", label: "widely used", basis: "b" }), 'grade g-C low', "<b>C</b> widely used", 'title="b"');
  not(gradeBadge({ grade: "A", label: "measured here", basis: "b" }), " low");
  const card = decisionCard(rec(), { canChange: true }, true);
  has(card, 'class="dcard primary"', 'aria-labelledby="dc-try-mcp-playwright"', ">Try<", "Try Playwright MCP", "≈$12.00 a month", "Switching cost", "A minute", "Trust", "72/100",
    "<code>claude mcp add playwright</code>", "To undo:", "claude mcp remove playwright", "Trust 72/100 · 7 of 3 checks known", "ck-pass", "passed", "ck-fail", "failed", "ck-unknown", "unknown",
    'data-act="trial-start" data-listing="mcp:playwright"', "Start a 14-day trial", 'class="btn solid"', 'data-act="rec-dismiss" data-id="try:mcp:playwright"');
  has(decisionCard(rec(), {}), "wit trial start mcp:playwright");
  has(decisionCard(rec(), { canChange: true }), 'class="btn" data-act="trial-start"');
  not(decisionCard(rec(), {}), "dcard primary");
  has(decisionCard(rec({ trial: 4 }), { canChange: true }), "Trial running");
  const keep = decisionCard(rec({ kind: "keep", listing: null, trust: null }), { canChange: true });
  not(keep, "trial-start", "Trust");
  has(decisionCard(rec({ kind: "odd" })), ">odd<");
});

// @req DISC-7
test("Discover shows one primary recommendation, the rest under More, dismissed ones hidden until asked, and Scan with its hosts", () => {
  assert.equal(discoverExtra(null), "");
  const d = { recommendations: [rec(), rec({ id: "remove:x", kind: "remove", title: "Remove x", listing: null }), rec({ id: "keep:y", kind: "keep", title: "Keep y", listing: null })], catalog: { fetchedAt: null, stale: false, listings: 40 }, topics: ["playwright"] };
  const html = discoverExtra(d, { canChange: true });
  assert.equal(html.match(/class="dcard primary"/g)!.length, 1);
  has(html, "More recommendations (2)", "Remove x", "Keep y", "40 listings from this machine only", 'data-act="scan-open"', "Scan the registries…");
  // More stays as the user left it when the page draws again: closed at first, open once opened.
  has(html, '<details class="more-recs"><summary>');
  has(discoverExtra(d, { moreOpen: true }), '<details class="more-recs" open><summary>');
  const dismissed = discoverExtra(d, { dismissed: ["try:mcp:playwright", "gone"], canChange: true });
  has(dismissed, "Remove x", "More recommendations (1)", "Show 1 dismissed");
  assert.match(dismissed, /dcard primary[^]*Remove x/);
  const only = discoverExtra({ ...d, recommendations: [rec()] }, {});
  not(only, "More recommendations", "Show ");
  has(discoverExtra({ ...d, recommendations: [] }), "Nothing to recommend right now");
  has(scanPanel({ fetchedAt: NOW - 2 * DAY, stale: false, listings: 90 }, { now: NOW, canChange: true, scanning: true }), "90 listings, scanned 2 d ago", "Scanning…", "disabled");
  has(scanPanel({ fetchedAt: NOW - 9 * DAY, stale: true, listings: 90 }, { now: NOW }), "older than 7 days", "wit scan");
  assert.deepEqual(SCAN_HOSTS, ["registry.modelcontextprotocol.io", "registry.npmjs.org", "api.npmjs.org", "api.github.com"]);
  const disc = scanDisclosure(["stripe", "playwright"]);
  for (const h of SCAN_HOSTS) has(disc, `<code>${h}</code>`);
  has(disc, 'id="scan-h"', 'id="scan-d"', "HTTPS GET only", "<code>stripe</code>", "Never your project's name, paths, code or prompts", "7 days");
  not(scanDisclosure(), ": <code>");
  has(renderNeeds([{ label: "Browser tests", evidence: "React, no Playwright", candidates: 1 }, { label: "Review", evidence: "e", candidates: 3 }]), "Browser tests", "1 listing fit", "3 listings fit");
  has(renderNeeds([]), "No gaps found");
});

// @req TRIAL-4
test("trials show where each stands, its verdict with confounders, and keep or revert on Wit's own page", () => {
  has(renderTrials([]), "No trials yet");
  const t = (status: string, over: Record<string, unknown> = {}) => ({ id: 3, name: "Playwright MCP", status, startedAt: NOW - 20 * DAY, arrived: null, sessions: { before: 0, since: 0 }, verdict: null, decision: null, ...over });
  const html = renderTrials([
    t("waiting"),
    t("running", { arrived: { at: NOW - 10 * DAY }, sessions: { before: 4, since: 2 } }),
    t("ready", { verdict: { advice: "keep", label: "Helping", headline: "Helping since it arrived." } }),
    t("ended", { decision: "revert", verdict: { advice: "inconclusive", label: "No difference", headline: "No measurable difference." } }),
  ], { canChange: true });
  has(html, "Waiting for it to show up", "Running", "arrived", "4 sessions before, 2 since", "Ready to decide", "Keep", "Helping since it arrived.", "Confounders: Before and since", "Ended", "you chose to revert", "Inconclusive", 'data-act="trial-end" data-id="3" data-decision="keep"', 'data-decision="revert"');
  assert.equal(html.match(/data-act="trial-end"/g)!.length, 6, "three open trials, two buttons each");
  not(renderTrials([t("running")]), "trial-end");
  has(renderTrials([t("ready", { verdict: { advice: "revert", label: "Hurting", headline: "h" } })]), "p-bad", "Revert");
});

// @req BENCH-7 DISC-13
test("benchmarks: the plan, its likely cost against the budget, a confirm that names --yes, and results by arm", () => {
  has(renderBench(undefined), "wit serve", "wit bench run");
  has(renderBench({ suite: null }), "No benchmark suite", "wit bench init", "bench.json");
  const suite = { runs: 2, tasks: [{ id: "t" }], arms: [{ id: "base" }, { id: "tdd" }] };
  const cmp = (verdict: string, label: string) => ({ verdict, label });
  const b = (plan: Record<string, unknown>, budget: unknown = null, rounds: unknown[] = []) => ({ suite, plan: { runs: [1, 2, 3, 4], done: 0, estimate: null, unknown: 4, blocked: null, ...plan }, budget, rounds });
  const fresh = renderBench(b({}), { canChange: true });
  has(fresh, "4 runs to go (1 tasks × 2 arms × 2 each)", "Cost not known yet", "No budget set", 'data-act="bench-open"', "Run the benchmark…", "fresh git clone");
  has(renderBench(b({ estimate: 3, unknown: 1 }, { amount: 20, left: 12, period: "month" }), { canChange: true, running: true }), "About $3.00, plus 1 runs with no estimate", "$12.00 left of Wit's $20.00 a month", "Running…", "disabled");
  has(renderBench(b({ estimate: 3, unknown: 0 }, { amount: 20, left: -1, period: "month" })), "About $3.00.", "$0 left", "wit bench run --yes");
  has(renderBench(b({ blocked: "Wit's budget has nothing left." })), "Blocked", "nothing left");
  has(renderBench(b({ runs: [] }), { canChange: true }), "wit bench run --yes");
  const round = { id: 1, startedAt: NOW, status: "done", note: "stopped early", runs: 4, results: [{ arm: "base", runs: 2, passed: 2, passRate: null, cost: null, minutes: null }, { arm: "tdd", runs: 2, passed: 1, passRate: cmp("hurting", "Hurting"), cost: cmp("helping", "Helping"), minutes: cmp("early", "Too early") }] };
  const two = renderBench(b({}, null, [round, { ...round, id: 2, note: null, startedAt: NOW + 86_400_000 }]));
  has(two, "Round 1", "stopped early", "Round 2", "2 of 2", "baseline", "Hurting", "Helping", "Too early");
  // The benchmarks are not a tile: the section leads with the last round, its date and arms, and Bench → goes to its results.
  assert.ok(two.startsWith(`<section aria-labelledby="bench-h"><h2 id="bench-h">Benchmarks</h2><p class="bench-last">Last round: ${fmtDate(NOW + 86_400_000)}, base against tdd (<a href="#improvements?pic=catalogue" data-act="bench-round" data-round="2">Bench →</a>)</p>`), two.slice(0, 300));
  has(two, '<li id="bench-round-2" tabindex="-1"><b>Round 2</b>', '<li id="bench-round-1" tabindex="-1"><b>Round 1</b>');
  not(fresh, "bench-last");
  assert.ok(fresh.startsWith('<section aria-labelledby="bench-h"><h2 id="bench-h">Benchmarks</h2><p class="note">Each run is a fresh git clone'), "with no round, the note leads");
  has(benchConfirm(b({ estimate: 3 })), "Run 4 benchmark runs?", "about $3.00", "wit bench run --yes", 'id="bench-dlg-h"', 'id="bench-dlg-d"');
  has(benchConfirm(b({})), "isn't known yet");
});

const metric = (over: Record<string, unknown> = {}) => ({ id: "costPerPrompt", name: "Cost per prompt", unit: "usd", a: 0.4, b: 0.25, delta: -0.15, lo: -0.2, hi: -0.1, verdict: "helping", label: "Helping", ...over });
const comparison = (over: Record<string, unknown> = {}) => ({ labelA: "Claude Code", labelB: "Codex CLI", unitsA: 12, unitsB: 9, verdict: "helping", label: "Helping", mixed: false, gains: ["Cost per prompt"], losses: [], confounders: ["The model mix differs."], metrics: [metric()], ...over });

// @req CMP-8
test("Compare: the question lives in the URL, the verdict has its interval and confounders, mixed and too-early are said plainly", () => {
  assert.deepEqual(parseCompare("products:claude-code,codex"), { mode: "products", a: "claude-code", b: "codex" });
  assert.deepEqual(parseCompare("products:"), { mode: "products", a: null, b: null });
  assert.deepEqual(parseCompare(null), { mode: "products", a: null, b: null });
  assert.deepEqual(parseCompare("at:1700000000000:codex"), { mode: "at", at: 1700000000000, product: "codex" });
  assert.deepEqual(parseCompare("at:"), { mode: "at", at: null, product: null });
  assert.equal(compareSpec(parseCompare("at:5:codex")), "at:5:codex");
  assert.equal(compareSpec({ mode: "at", at: null, product: null }), "at:");
  assert.equal(compareSpec(parseCompare("products:a,b")), "products:a,b");
  assert.equal(compareSpec({ mode: "products", a: null, b: null }), "products:,");
  assert.deepEqual(compareInput(parseCompare("at:5:codex"), 30), { at: "5", days: 30, product: "codex" });
  assert.deepEqual(compareInput(parseCompare("at:5"), 30), { at: "5", days: 30 });
  assert.equal(compareInput(parseCompare("at:"), 30), null);
  assert.deepEqual(compareInput(parseCompare("products:a,b"), 7), { days: 7, a: "a", b: "b" });
  assert.deepEqual(compareInput(parseCompare("products:"), 7), { days: 7 });
  // With and without a tool: its id may hold colons of its own.
  assert.deepEqual(parseCompare("tool:agent:wit:scout"), { mode: "tool", tool: "agent:wit:scout" });
  assert.deepEqual(parseCompare("tool:"), { mode: "tool", tool: null });
  assert.equal(compareSpec(parseCompare("tool:mcp:docs")), "tool:mcp:docs");
  assert.equal(compareSpec({ mode: "tool", tool: null }), "tool:");
  assert.deepEqual(compareInput(parseCompare("tool:mcp:docs"), 30), { days: 30, mode: "tool", tool: "mcp:docs" });
  assert.deepEqual(compareInput(parseCompare("tool:"), 30), { days: 30, mode: "tool" });

  assert.equal(compareSentence({ note: "Needs two products." }), "Needs two products.");
  assert.equal(compareSentence({}), "Nothing to compare yet.");
  assert.match(compareSentence(comparison({ verdict: "early" })), /^Too early to say: 12 sessions in Claude Code and 9 in Codex CLI/);
  assert.equal(compareSentence(comparison({ mixed: true, gains: ["Cost per prompt"], losses: ["Tool calls that fail"] })), "Mixed: Codex CLI does better on cost per prompt but worse on tool calls that fail than Claude Code.");
  assert.equal(compareSentence(comparison({ verdict: "none" })), "No clear difference between Claude Code and Codex CLI yet.");
  assert.equal(compareSentence(comparison()), "Codex CLI does better than Claude Code on cost per prompt.");
  assert.equal(compareSentence(comparison({ verdict: "hurting", losses: ["Tokens per prompt"] })), "Codex CLI does worse than Claude Code on tokens per prompt.");

  const ui = { spec: parseCompare("products:claude-code,codex"), products: ["claude-code", "codex"], label: "Added ship" };
  const html = renderCompare(comparison({ mixed: true, metrics: [metric(), metric({ id: "cacheHit", name: "Input served from cache", unit: "pct", a: 0.5, b: 0.6, delta: 0.1, lo: null, hi: null, verdict: "early", label: "Too early" }), metric({ unit: "tokens", a: null, b: null, delta: null }), metric({ delta: 0, lo: 0, hi: 0.1, verdict: "hurting", label: "Hurting" })] }), ui);
  has(html, 'data-act="compare-mode" data-mode="products" aria-pressed="true"', 'id="cmp-a"', '<option value="claude-code" selected>', '<option value="codex" selected>', 'data-act="compare-run"', "Added ship",
    "Helping", "Mixed", "Cost per prompt", "$0.40", "$0.25", "−$0.15 (90%: −$0.20 to −$0.10)", "+10.0% (too few sessions for an interval)", "Too early", "$0 (90%: $0 to +$0.10)", "Hurting",
    "What else might explain it", "The model mix differs.", "Sessions per side: 12 and 9", "aria-live");
  has(renderCompare(null, { spec: parseCompare("at:"), products: ["codex"] }), 'aria-pressed="true">Before / after', 'id="cmp-at" value=""', "Every product", "Pick the date of the change.");
  has(renderCompare(null, { spec: parseCompare(`at:${NOW}:codex`), products: ["codex"] }), `value="${new Date(NOW).getFullYear()}-`, '<option value="codex" selected>', "Comparing…");
  has(renderCompare(null), "Busiest", "Comparing…");
  const toolUi = { spec: parseCompare("tool:mcp:docs"), tools: [{ id: "mcp:docs", label: "docs", with: 6, without: 18 }, { id: "skill:ship", label: "ship", with: 1, without: 23 }] };
  has(renderCompare(comparison({ labelA: "Without docs", labelB: "With docs", commitsA: null, metrics: [metric({ id: "filesPerCommit", name: "Code files per commit", unit: "count", a: 2.25, b: 4, delta: 1.75, lo: 1, hi: 2.5 })] }), toolUi),
    'data-mode="tool" aria-pressed="true">With / without a tool', 'id="cmp-t"', "Most evidence", '<option value="mcp:docs" selected>docs (6 with, 18 without)</option>', "skill:ship", "2.3", ">4<", "+1.8 (90%: +1 to +2.5)", "Sessions per side: 12 and 9. ", "never per session");
  has(renderCompare(comparison({ commitsA: 3, commitsB: 4 }), {}), "Sessions per side: 12 and 9; commits: 3 and 4.");
  has(renderCompare(comparison({ metrics: [metric({ id: "filesPerCommit", name: "Code files per commit", unit: "count", a: null, b: 4, delta: null })] }), {}), "<td class=\"num\">–</td>");
  has(renderCompare(null, { spec: parseCompare("tool:") }), "Most evidence", "Comparing…");
  has(renderCompare(null, { error: "boom" }), 'role="alert"', "boom");
  const early = renderCompare({ mode: "products", verdict: "early", note: "Comparing products needs sessions in two of them in the range.", products: [] }, {});
  has(early, "needs sessions in two of them");
  not(early, "Sessions per side");
  not(early, "What else might explain it", "<table");
  not(renderCompare(comparison({ confounders: [] }), {}), "What else might explain it");
});

// @req UI-19
test("the project switcher offers siblings, recent projects, a folder dialog on Wit's own page and a pasted path", () => {
  has(renderSwitcher(null), "Loading…");
  const ch = { current: { shown: "~/code/wit" }, siblings: [{ root: "/u/code/app", name: "app", shown: "~/code/app" }], recent: [] };
  const html = renderSwitcher(ch, { canChange: true, error: "~/nope is not a folder on this machine." });
  has(html, "Now: <code>~/code/wit</code>", "Next to this project", 'data-act="proj-go" data-root="/u/code/app"', "~/code/app", 'for="proj-path"', 'data-act="proj-paste"', 'data-act="proj-pick"', 'role="alert"', "not a folder");
  not(html, ">Recent<");
  const plain = renderSwitcher({ ...ch, siblings: [], recent: [{ root: "/r", name: "r", shown: "/r", sessions: 1 }, { root: "/s", name: "<s>", shown: "/s", sessions: 527 }] });
  has(plain, "Recent", "/r · 1 session<", "/s · 527 sessions<", "&lt;s&gt;");
  not(plain, "proj-pick", "Next to this project", 'role="alert"', 'id="proj-filter"');
  // Every project with sessions is listed, as the scope bar's old list was; past 12 a filter narrows them by name.
  const many = (n: number) => renderSwitcher({ ...ch, siblings: [], recent: Array.from({ length: n }, (_, i) => ({ root: `/p${i}`, name: `p${i}`, shown: `/p${i}`, sessions: 2 })) });
  not(many(12), 'id="proj-filter"');
  has(many(13), '<label for="proj-filter">Filter projects</label>', 'id="proj-filter" type="search"', 'data-act="proj-go" data-root="/p12" data-name="p12"');
});

// @req UI-20
test("the design checklist covers hierarchy, density, copy and focus order, and every new or changed surface was walked against it", async () => {
  const { readFileSync } = await import("node:fs");
  const doc = readFileSync(new URL("../../../docs/design-checklist.md", import.meta.url), "utf8");
  for (const h of ["### Hierarchy", "### Density", "### Copy", "### Focus order and keyboard"]) assert.ok(doc.includes(h), h);
  const rows = doc.split("\n").filter((l) => /^\| [A-Z]/.test(l) && !l.startsWith("| Surface"));
  // 2.12's walk: the Code tab's Views, the Map's legend, its zoom levels, 2.5D and the stage island. 2.13's: History's
  // strip, the narrow sheet, the brush, play, step, following a summary item, and Mute.
  for (const s of ["Scope bar", "Overview", "Cost", "Setup", "Discover", "Scan dialog", "Bench dialog", "Compare drawer", "Project switcher", "Code › Map", "Code › Dependencies, Matrix, Tests", "Map legend", "Map zoom levels", "Map 2.5D", "Map stage island", "History strip", "History sheet", "History brush", "History play", "History step", "Following a summary item", "Mute"]) {
    const row = rows.find((r) => r.startsWith(`| ${s}`));
    assert.ok(row, s);
    assert.equal(row!.split("|").slice(2, 6).map((c) => c.trim()).join(""), "✓✓✓✓", `${s} passes every group`);
  }
});

// @req UI-24
test("a product lens with no sessions in the range says so, instead of $0 and a healthy headline", async () => {
  const { renderSummary } = await import("../web/src/nav.js");
  const { DEFINITIONS } = await import("../src/core/definitions.ts");
  const defs = DEFINITIONS as any[];
  const none = { wit_tasks: { totals: { tasks: 0, cost: 0, cacheHit: null, costPerTask: null, avoidable: 0, tokensCached: 0, tokensNew: 0 }, days: [], byCategory: [], byModel: [], overpowered: [] }, wit_overview: { kpis: { sessions: 0, hookRuns: 0, hookP95: null, hints: 0, hintsConverted: 0, skillLoads: 0, agentRuns: 0 }, days: [] } };
  const cost = renderSummary("cost", none, defs, { product: "codex" });
  assert.ok(cost.includes("No sessions for Codex CLI in this range."), cost.slice(0, 300));
  assert.ok(!cost.includes("$0.00") && !/healthy/.test(cost), "no $0 and no healthy headline");
  assert.ok(renderSummary("practices", none, defs, { product: "codex", pic: "tools" }).includes("No sessions for Codex CLI in this range."));
  assert.ok(!renderSummary("cost", none, defs, {}).includes("No sessions for"), "without a lens it is the whole project's numbers");
  const some = { ...none, wit_tasks: { ...none.wit_tasks, totals: { ...none.wit_tasks.totals, tasks: 3, cost: 1.5 } } };
  assert.ok(!renderSummary("cost", some, defs, { product: "codex" }).includes("No sessions for"));
});

// @req UI-23 PROD-12
test("Cost under the lens of a product whose tokens Wit can't read says “tokens not recorded”, never $0 or a healthy headline", async () => {
  const { renderSummary } = await import("../web/src/nav.js");
  const { DEFINITIONS } = await import("../src/core/definitions.ts");
  const defs = DEFINITIONS as any[];
  // Aider's one session in the range: a task, but no tokens, so no cost.
  const data = {
    wit_tasks: { totals: { tasks: 1, cost: 0, cacheHit: null, costPerTask: 0, avoidable: 0, tokensCached: 0, tokensNew: 0 }, days: [], byCategory: [], byModel: [], overpowered: [] },
    wit_products: { days: 7, products: [{ family: "claude-code", label: "Claude Code", sessions: 2, tokens: 100, cost: 1 }, { family: "aider", label: "Aider", sessions: 1, prompts: 1, tokens: null, cost: null }], found: [] },
  };
  const cost = renderSummary("cost", data, defs, { product: "aider" });
  assert.ok(cost.includes("Tokens not recorded for Aider in this range: Wit can't read its tokens, so it shows no cost."), cost.slice(0, 400));
  assert.ok(!/\$0\b/.test(cost) && !/healthy/i.test(cost), "no $0 and no healthy headline");
  assert.equal((cost.match(/<span class="num-val">tokens not recorded<\/span>/g) ?? []).length, 4, "each key number says so");
  // Another product's lens, or none, keeps its numbers; Setup is not about tokens.
  assert.ok(!renderSummary("cost", data, defs, { product: "claude-code" }).includes("not recorded"));
  assert.ok(!renderSummary("cost", data, defs, {}).includes("not recorded"));
  assert.ok(!renderSummary("setup", { ...data, wit_overview: { kpis: { sessions: 1, hookRuns: 0, hookP95: null, hints: 0, hintsConverted: 0, skillLoads: 0, agentRuns: 0 }, days: [] } }, defs, { product: "aider" }).includes("not recorded"));
});

// @req UI-24
test("a range is shown only when its two ends differ as displayed; equal ends are one value", async () => {
  const { fmtSpan, fmtMoney } = await import("../web/src/format.js");
  assert.equal(fmtSpan(5, 20, fmtMoney), "$5.00–$20.00");
  assert.equal(fmtSpan(106, 106, fmtMoney), "$106");
  assert.equal(fmtSpan(105.999, 106.001, fmtMoney), "$106", "ends that round to the same text are one value");
  assert.equal(fmtSpan(null, 20, fmtMoney), "$20.00", "a missing end is not invented");
  assert.equal(fmtSpan(null, null, fmtMoney), "–");
  const same = rec({ evidence: { grade: "A", label: "measured here", basis: "" }, value: { monthly: 106, low: 106, high: 106, basis: "" } });
  assert.equal(valueText(same), "≈$106 a month", "no ($106–$106)");
});

// @req UI-24
test("Practices saved/time spans collapse equal ends too", async () => {
  const { rangeUsd, rangeTime } = await import("../web/src/views.js");
  assert.deepEqual([rangeUsd([1, 3]), rangeUsd([2, 2]), rangeTime([5, 12]), rangeTime([7, 7]), rangeTime([72, 120]), rangeTime([90, 90])],
    ["$1.00–$3.00", "$2.00", "about 5–12 min", "about 7 min", "about 1.2–2.0 h", "about 1.5 h"]);
});
