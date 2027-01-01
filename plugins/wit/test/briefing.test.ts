// The briefing (OVER-1): one ranking of what matters most and what it's worth, from the other tools'
// answers. Tier 1 by the five critical rules in order, tier 2 by expected dollars a month, the
// unpriced last by band and then how sure, Keep apart; one item one row; the 8 KB answer; privacy.
import assert from "node:assert/strict";
import test from "node:test";
import {
  askLine, type BriefingSources, briefingOf, compactBriefing, effortLabel, expectedOf, GRADE_CONFIDENCE, MAX_BYTES, minutesToMonth, rateOf, TEXT_MAX,
  UNDO_BY_AREA, weekToMonth,
} from "../src/analyze/briefing.ts";
import { RULE_NAMES } from "../src/improve/guardrails.ts";

const NOW = Date.UTC(2026, 11, 22, 22, 14);
const MIN = 60_000;
const DAY = 86_400_000;
const rates = {};

/** An improvement as wit_improvements gives one. */
const imp = (id: string, minutesPerWeek: number, more: Record<string, unknown> = {}) => ({
  id, title: `Fix ${id}`, evidence: `evidence for ${id}`, how: `how to fix ${id}`, area: "hook" as const, minutesPerWeek, effortHours: 2, link: null, ...more,
});
/** An action as wit_actions gives one. */
const act = (id: string, more: Record<string, unknown> = {}) => ({
  id, kind: "agent-model", what: `Do ${id}`, why: `why ${id}`, impact: { unit: "usd" as const, low: 16, high: 28, text: "saves ~$16–28/week" }, confidence: 0.72, effortHours: 0.1, do: "apply" as const, status: "suggested" as const,
  evidence: [{ text: "SECRET EVIDENCE" }], snippet: "SECRET SNIPPET", ...more,
});
/** A recommendation as wit_discover gives one. */
const rec = (id: string, kind: string, more: Record<string, unknown> = {}) => ({
  id, kind, title: `Rec ${id}`, why: `why ${id}`, toolId: null, listing: null, evidence: { grade: "C" }, switching: { effort: "minute", undo: ["Undo it by hand"] },
  value: { monthly: null }, trial: null, ...more,
});
const stage = (key: string, label: string, status: string, metrics: { id: string; status: string; label?: string }[] = []) => ({ key, label, status, metrics: metrics.map((m) => ({ label: m.id, value: 1, ...m })) });

const busy = (): BriefingSources => ({
  range: "7d",
  status: { waiting: [{ session: "s-1", title: "billing retries", kind: "ask", text: "May I run `npm run db:migrate`?", since: NOW - 14 * MIN }] },
  ciMain: [{ workflow: "CI", failing: true, sha: "c4e91a2aaaa", since: NOW - 2 * 3_600_000, jobs: ["integration"], stage: "e2e", behind: 3, tests: 3 }],
  health: { stages: [stage("build", "Build & CI", "bad", [{ id: "ci.passRate", status: "bad" }]), stage("plan", "Plan", "good")] },
  targets: { from: null, targets: [] },
  improvements: [imp("ci-e2e", 74, { area: "flow", confidence: 0.5 }), imp("slow-hook-coverage-gate.sh", 36, { link: { kind: "hook", name: "coverage-gate.sh" } }), imp("unused-skills", 5, { area: "skill", effortHours: 1.5 })],
  actions: [act("agent-model-Explore", { what: "Run Explore on Haiku", wraps: "model-agent-Explore" }), act("success-check", { kind: "success", do: "practise", impact: { unit: "points", low: 6, high: 6, text: "+6 points" }, confidence: 0.7 })],
  discover: {
    recommendations: [
      rec("remove:unused-skills", "remove", { evidence: { grade: "A" } }),
      rec("try:ts-ls", "try", { toolId: "mcp:ts-ls", listing: { kind: "mcp" } }),
      rec("keep:context7", "keep", { evidence: { grade: "B" }, value: { monthly: 57 } }),
    ],
    trials: [{ id: 3, name: "ast-grep MCP", startedAt: NOW - 3.5 * DAY, status: "running" }],
  },
  guardrails: { results: [{ rule: "coverage.lines", ok: true, detail: "" }] },
  tests: { failed: 3, sha: "f90c6d1" },
  dora: { failureRate: { rate: 2 / 18, failed: 2, band: "medium" }, deploys: 18 },
  cost: { usd: 412.8, before: 349.8 },
  code: { changeRisk: { worst: [{ path: "billing/webhooks.ts", score: 48 }] }, cycles: 0, ruleBreaks: 0 },
});

// @req OVER-1
test("the briefing's arithmetic: effort buckets and their edges, the undo by area, the rate in use, and the conversions to dollars a month", () => {
  assert.deepEqual([0.02, 0.01, 0.1, 1, 1.5, 8, 9, 24, 30].map(effortLabel), ["a minute", "up to a minute", "up to an hour", "an hour", "up to a day", "a day", "up to days", "days", "up to days"]);
  assert.deepEqual(UNDO_BY_AREA, { flow: "revert the CI config", hook: "revert the hook", skill: "restore from git", mcp: "remove one MCP entry" });
  assert.deepEqual([rateOf({}), rateOf({ developerHourUsd: 80 }), rateOf({ developerHourUsd: 80, projectUsd: 150 }), rateOf({ developerHourUsd: null, projectUsd: null })], [
    { usdPerHour: 100, isDefault: true }, { usdPerHour: 80, isDefault: false }, { usdPerHour: 150, isDefault: false }, { usdPerHour: 100, isDefault: true },
  ], "the project's rate wins over the machine's; neither set is $100/h, the default");
  assert.deepEqual([minutesToMonth(74, 100), minutesToMonth(36, 100), weekToMonth(16), weekToMonth(28), expectedOf({ low: 69, high: 121 }, 0.72)], [534, 260, 69, 121, 68], "× 4.33, ÷ 60 × the rate; whole dollars, then the midpoint × how sure");
  assert.deepEqual(GRADE_CONFIDENCE, { A: 0.9, B: 0.7, C: 0.4, D: 0.2 });
});

// @req OVER-1
test("the busy briefing: the waiting session and CI on main first, then the priced by expected value, then the unpriced by band and how sure; the Keep apart; one item one row", () => {
  const b = briefingOf(busy(), rates, NOW);
  assert.deepEqual(b.items.map((x) => [x.id, x.tier, x.rule, x.valueUsdMonth && [x.valueUsdMonth.low, x.valueUsdMonth.high], x.confidence, x.expectedUsdMonth, x.band, x.effort, x.undo]), [
    ["waiting:s-1", 1, "waiting", null, null, null, null, null, null],
    ["ci-main:CI", 1, "ci-main", null, null, null, null, null, null],
    ["ci-e2e", 2, "value", [534, 534], 0.5, 267, null, "up to a day", "revert the CI config"],
    ["slow-hook-coverage-gate.sh", 2, "value", [260, 260], 0.5, 130, null, "up to a day", "revert the hook"],
    ["agent-model-Explore", 2, "value", [69, 121], 0.72, 68, null, "up to an hour", "undo any time (Apply's own undo)"],
    ["hotspot:billing/webhooks.ts", 2, "unpriced", null, null, null, "bad", null, null],
    ["dora.changeFailureRate", 2, "unpriced", null, null, null, "warn", null, null],
    ["cost.estimated", 2, "unpriced", null, null, null, "warn", null, null],
    ["remove:unused-skills", 2, "unpriced", null, 0.9, null, null, "a minute", "restore from git"],
    ["success-check", 2, "unpriced", null, 0.7, null, null, "up to an hour", "nothing to undo"],
    ["try:ts-ls", 2, "unpriced", null, 0.4, null, null, "a minute", "remove one MCP entry"],
  ]);
  assert.deepEqual(b.items.map((x) => x.rank), [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11]);
  assert.deepEqual(b.totals, { critical: 2, priced: 3, expectedUsdMonth: 465, timeUsd: 397, tokenUsd: 68, unpriced: 6, minutesPerWeek: 110, expectedMinutesPerWeek: 55 });
  assert.deepEqual(b.keep, { id: "keep:context7", title: "Rec keep:context7", valueUsdMonth: 57, grade: "B", expectedUsdMonth: 40 }, "already earning: graded B, value × 0.7, outside every sum");
  assert.deepEqual(b.flagged, ["hotspot:billing/webhooks.ts", "dora.changeFailureRate", "cost.estimated"]);
  assert.deepEqual([b.rate, b.v, b.range, b.more], [{ usdPerHour: 100, isDefault: true }, 1, "7d", { count: 0 }]);
  // Tests failing locally at the sha CI already names: CI's item counts them; the tests rule adds nothing.
  assert.ok(!b.items.some((x) => x.id === "tests-main" || x.id === "unused-skills" || x.id.startsWith("health:")));
  const [w, ci, e2e, hook, explore] = b.items;
  assert.match(w!.title, /billing retries/);
  assert.equal(w!.why, "asks to run npm run db:migrate");
  assert.match(w!.impact!, /14 min/);
  assert.deepEqual([w!.open, w!.act.by, w!.evidence.tab, w!.confidenceSource], [{ tool: "wit_status", args: {} }, "you", "Overview", null]);
  assert.equal(ci!.title, "CI on main fails: the integration job");
  assert.match(ci!.why, /c4e91a2.*e2e stage.*3 tests fail locally at c4e91a2.*3 commits/);
  assert.match(ci!.impact!, /inferred, not measured/);
  const one = briefingOf({ ...busy(), ciMain: busy().ciMain!.map((c) => ({ ...c, tests: 1 })) }, rates, NOW);
  assert.match(one.items.find((x) => x.id === "ci-main:CI")!.why, /; 1 test fails locally at c4e91a2/, "one is one");
  assert.deepEqual([ci!.open.tool, ci!.page, ci!.evidence.tab], ["wit_ci", { view: "code", pic: "delivery", metric: "ci.runs", item: "CI" }, "Code"]);
  assert.equal(e2e!.basis, "74 min/week × 4.33 ÷ 60 × $100/h · CI over the last 7 days (Improvements' rules), if you wait on each run");
  assert.deepEqual([e2e!.confidenceSource, e2e!.evidence.page, e2e!.page], ["unknown", { view: "code", pic: "delivery", metric: null, item: null }, { view: "improvements", pic: "next", metric: null, item: "ci-e2e" }]);
  assert.match(e2e!.rankWhy, /#3.*\$267/);
  assert.deepEqual([hook!.evidence.tab, hook!.basis], ["Practices", "36 min/week × 4.33 ÷ 60 × $100/h · Improvements' rules over the last 7 days"]);
  assert.equal(explore!.basis, "$16–$28/week × 4.33 · the action's evidence over the last 14 days");
  assert.deepEqual([explore!.title, explore!.confidenceSource, explore!.act, explore!.open], ["Run Explore on Haiku", "item", { by: "dashboard", how: "Apply… in Improvements › Next, or `wit apply agent-model-Explore`" }, { tool: "wit_actions", args: {} }]);
  const unpriced = b.items.slice(5);
  assert.ok(unpriced.every((x) => x.unpriced && x.basis === null && x.expectedUsdMonth === null));
  assert.match(b.items[5]!.why, /CRAP 48, risky at 30 or more/);
  assert.equal(b.items[6]!.title, "Change failure rate 11%: 2 of 18 deploys needed a fix");
  assert.match(b.items[7]!.why, /up ≈\$63 \(18%\) on the 30 days before.*#5 Run Explore on Haiku/);
  // Cost rising names the model-fit action that carries the saving, not whichever token-paid item ranks first.
  const switched = briefingOf({ ...busy(), discover: { ...busy().discover!, recommendations: [rec("switch:codex", "switch", { evidence: { grade: "A" }, value: { monthly: 400 } })] } }, rates, NOW);
  assert.deepEqual(switched.items.slice(2, 4).map((x) => x.id), ["switch:codex", "ci-e2e"]);
  assert.match(switched.items.find((x) => x.id === "cost.estimated")!.why, /the saving the briefing can act on is #6 Run Explore on Haiku\.$/);
  const noFit = briefingOf({ ...busy(), actions: [] }, rates, NOW);
  assert.equal(noFit.items.find((x) => x.id === "cost.estimated")!.why, "up ≈$63 (18%) on the 30 days before.", "no model-fit action: nothing to name");
  assert.equal(b.items[8]!.confidenceSource, "grade");
  assert.match(b.items[9]!.rankWhy, /not priced/i);
  // The tab index: one line per tab, the ids whose evidence is there, and what it flags but can't rank.
  const tab = (t: string) => b.tabs.find((x) => x.tab === t)!;
  assert.deepEqual(b.tabs.map((t) => t.tab), ["Overview", "Code", "Cost", "Practices", "Coach", "Improvements"]);
  assert.deepEqual([tab("Overview").ids, tab("Overview").band, tab("Code").ids, tab("Code").band, tab("Practices").ids, tab("Practices").band, tab("Coach").ids, tab("Coach").band, tab("Improvements").band], [
    ["waiting:s-1"], "bad", ["ci-main:CI", "ci-e2e", "hotspot:billing/webhooks.ts", "dora.changeFailureRate"], "bad", ["slow-hook-coverage-gate.sh", "agent-model-Explore", "remove:unused-skills"], "warn", ["success-check"], "warn", "warn",
  ], "a tab is warn wherever any item of its own is (a slow hook, an overpowered agent), and bad where one is critical or bad");
  // What a tab flags but can't rank names its page; the web turns it into a link (toHash), the briefing never builds one.
  assert.deepEqual(tab("Improvements").notRanked, [{ text: "ast-grep MCP: day 4 of 14", page: { view: "improvements", pic: "trials", metric: null, item: "3" } }]);
  assert.deepEqual([tab("Cost").line, tab("Coach").line], ["1 in the briefing: #8 Spend is rising: ≈$412.80 in 30 days", "1 in the briefing: #10 Do success-check"]);
});

// @req OVER-1 TARGET-3
test("a missed target says its own 30 days, and is named behind a stage only when its metric is what grades that stage", () => {
  // Targets are scored over 30 days, the scorecard over the page's range: a target missed there can be met here.
  const over = (status: string, cacheHit: string) => briefingOf({
    range: "7d",
    health: { stages: [stage("ai", "AI efficiency", status, [{ id: "tokens.cacheHitRate", status: cacheHit }, { id: "process.toolErrorRate", status: "warn" }])] },
    targets: { from: "goals.yml", targets: [{ id: "cache_hit", label: "Cache", status: "missed", metric: { id: "tokens.cacheHitRate" }, value: 0.6, target: 0.95, unit: "pct" }] },
  }, rates, NOW);
  const missed = over("warn", "good");
  const item = missed.items.find((x) => x.id === "target:cache_hit")!;
  assert.deepEqual([item.why, item.impact], ["60% against your target 95%, over the last 30 days.", "Your own target is missed."]);
  assert.deepEqual(missed.stages.map((s) => [s.key, s.item, s.why]), [["ai", null, null]], "the week's cache figure meets the target: something else makes the stage need a look");
  assert.deepEqual(over("bad", "bad").stages.map((s) => [s.key, s.item, s.why]), [["ai", "target:cache_hit", "missed target"]]);
});

// @req OVER-1
test("what the pages read is sent, never worked out again on the web: each item's kind, what it is paid in, what it assumes and why it isn't priced; the top count, the five rules' labels, and each stage's page and the item behind it", () => {
  const b = briefingOf(busy(), rates, NOW);
  assert.equal(b.top, 5);
  assert.deepEqual(b.items.map((x) => [x.id, x.kind, x.paidIn, x.assumes, x.noPriceWhy]), [
    ["waiting:s-1", "Waiting on you", null, null, null],
    ["ci-main:CI", "Failing on main", null, null, null],
    ["ci-e2e", "Fix", "time", "if you wait on each run", null],
    ["slow-hook-coverage-gate.sh", "Fix", "time", null, null],
    ["agent-model-Explore", "Action", "tokens", null, null],
    ["hotspot:billing/webhooks.ts", "Hotspot", null, null, "Not priced: no dollar estimate yet"],
    ["dora.changeFailureRate", "Delivery", null, null, "Not priced: no dollar estimate yet"],
    ["cost.estimated", "Cost", null, null, "Not priced: a rise is not a saving"],
    ["remove:unused-skills", "Drop", null, null, "Not priced: removals aren't valued yet"],
    ["success-check", "Action", null, null, "Points, not dollars"],
    ["try:ts-ls", "Try", null, null, "Value unknown until trialled"],
  ]);
  assert.deepEqual(b.rules, [
    { id: "waiting", label: "waiting", text: "a session waits on you", clear: "no session waits on you" },
    { id: "ci-main", label: "failing on main", text: "failing on main", clear: "nothing fails on main: CI's latest run on main and the tests there pass" },
    { id: "guardrail", label: "guardrail broken at HEAD", text: "a guardrail broken at HEAD", clear: "the guardrails hold" },
    { id: "target", label: "missed target", text: "a missed target from your goals file", clear: "no target from your goals file is missed (you have none; defaults rank in tier 2)" },
    { id: "health", label: "bad stage", text: "a bad health stage", clear: "no health stage is bad" },
  ]);
  // What each rule says when it finds nothing: the guardrails at the commit they were checked at, a goals file you have.
  const clear = briefingOf({ range: "7d", guardrails: { results: [{ rule: "coverage.lines", ok: true, detail: "", sha: "f90c6d1aaa" }], sha: "f90c6d1aaa" }, targets: { from: ".claude/wit/goals.yml", targets: [] } }, rates, NOW).rules;
  assert.deepEqual([clear[2]!.clear, clear[3]!.clear], ["the guardrails hold at f90c6d1", "no target from your goals file is missed"]);
  // A stage that isn't good: its page, and the item that makes it so (its own, else the critical item that explains it).
  assert.deepEqual(b.stages, [{ key: "build", status: "bad", page: { view: "code", pic: "delivery", metric: null, item: null }, item: "ci-main:CI", why: "CI failing on main" }]);
  const more = briefingOf({
    range: "7d",
    health: { stages: [
      stage("test", "Test", "bad", [{ id: "tests.failingShare", status: "bad" }]), stage("deploy", "Deploy", "bad", [{ id: "dora.leadTime", status: "bad" }]),
      stage("ai", "AI efficiency", "bad", [{ id: "tokens.cacheHitRate", status: "bad" }]), stage("code", "Code", "warn"), stage("odd", "Odd", "warn"), stage("plan", "Plan", "good"),
    ] },
    tests: { failed: 1, sha: "f90c6d1aaa" },
    targets: { from: "goals.yml", targets: [{ id: "cache_hit", label: "Cache", status: "missed", metric: { id: "tokens.cacheHitRate" }, value: 0.6, target: 0.95, unit: "pct" }] },
    guardrails: { results: [{ rule: "coverage.lines", ok: false, detail: "" }] },
    improvements: [imp("zero", 0)],
    actions: [act("ctx", { kind: "context", impact: { unit: "points", low: 1, high: 1, text: "" } })],
    discover: { recommendations: [rec("switch:codex", "switch", { value: { monthly: 40 } }), rec("reconsider:mcp:x", "reconsider", { value: { monthly: 20 } }), rec("switch:none", "switch")], trials: [{ id: 2, name: "x", startedAt: NOW - DAY, status: "ready" }] },
    code: { cycles: 1, ruleBreaks: 1 },
    history: { file: "a.ts", title: "a.ts", band: "warn" },
  }, rates, NOW);
  const k = (id: string) => { const x = more.items.find((i) => i.id === id)!; return [x.kind, x.noPriceWhy]; };
  assert.deepEqual(
    ["tests-main", "guardrail:coverage.lines", "target:cache_hit", "health:deploy", "zero", "ctx", "switch:codex", "reconsider:mcp:x", "switch:none", "trial:2", "arch.ruleBreaks", "arch.cycles", "history:a.ts"].map(k),
    [["Failing on main", null], ["Guardrail", null], ["Missed target", null], ["Bad stage", null], ["Fix", "Not priced: no dollar estimate yet"], ["Action", "Points, not dollars"], ["Switch", null], ["Drop", null],
      ["Switch", "Value unknown until trialled"], ["Trial", "Verdict ready: keep or revert"], ["Architecture", "Not priced: no dollar estimate yet"], ["Architecture", "Not priced: no dollar estimate yet"], ["History", "Not priced: no dollar estimate yet"]],
  );
  assert.deepEqual(more.stages.map((st) => [st.key, st.status, st.page.view, st.page.pic, st.item, st.why]), [
    ["test", "bad", "code", "tests", "tests-main", "tests failing on main"], ["deploy", "bad", "code", "delivery", "health:deploy", null],
    ["ai", "bad", "cost", null, "target:cache_hit", "missed target"], ["code", "warn", "code", "map", null, null], ["odd", "warn", "overview", null, null, null],
  ], "a stage's own item first, else what explains it; a warn stage has its page; an unknown stage is Overview's");
  const dflt = briefingOf({ range: "7d", targets: { from: null, targets: [{ id: "tool_errors", label: "Tool errors", status: "missed", metric: null, value: 0.2, target: 0.05, unit: "pct" }] } }, rates, NOW).items[0]!;
  assert.deepEqual([dflt.kind, dflt.noPriceWhy, dflt.why], ["Missed target", "Not priced: no dollar estimate yet", "20% against your target 5%, over the last 30 days."], "a default target says its window too");
  // A recommendation of a kind the briefing has no word for is a Try.
  const odd = briefingOf({ range: "7d", discover: { recommendations: [rec("upgrade:x", "upgrade")], trials: [] } }, rates, NOW).items.find((x) => x.id === "upgrade:x")!;
  assert.equal(odd.kind, "Try");
  // The compact answer (MCP's) keeps each item's own words, and leaves out the dashboard's layout aids, the rules' labels and the stages, to stay in 8 KB.
  const c = compactBriefing(b);
  assert.deepEqual([c.top, "rules" in c, "stages" in c, (c.items[2] as { assumes: string }).assumes], [5, false, false, "if you wait on each run"]);
});

// @req OVER-1
test("tier 1's five rules in order, none counted twice: waiting, failing on main (CI per workflow, else local tests), a guardrail broken at HEAD, a goals file's missed target, a bad stage not explained by another item", () => {
  const s: BriefingSources = {
    range: "7d",
    health: {
      stages: [
        stage("deploy", "Deploy", "bad", [{ id: "dora.leadTime", status: "bad" }]),
        stage("ai", "AI efficiency", "bad", [{ id: "tokens.cacheHitRate", status: "bad" }]),
        stage("test", "Test", "bad", [{ id: "tests.failingShare", status: "bad" }, { id: "x", status: "good" }]),
        stage("plan", "Plan", "unknown"),
      ],
    },
    targets: { from: ".claude/wit/goals.yml", targets: [{ id: "cache_hit", label: "Input served from cache", status: "missed", metric: { id: "tokens.cacheHitRate" }, value: 0.6, target: 0.95, unit: "pct" }, { id: "met", label: "Met", status: "met", metric: null, value: 1, target: 1, unit: "count" }] },
    guardrails: { results: [{ rule: "tests.not-skipped", ok: false, detail: "a.test.ts: it.skip(" }, { rule: "tests.not-skipped", ok: false, detail: "b.test.ts: it.skip(" }, { rule: "tests.count", ok: true, detail: "" }], sha: "f90c6d1aaa" },
    tests: { failed: 2, sha: "f90c6d1aaa" },
    ciMain: [{ workflow: "Docs", failing: false, sha: null, since: null, jobs: [], stage: null, behind: 0, tests: null }],
  };
  const b = briefingOf(s, rates, NOW);
  assert.deepEqual(b.items.map((x) => [x.id, x.rule]), [["tests-main", "ci-main"], ["guardrail:tests.not-skipped", "guardrail"], ["target:cache_hit", "target"], ["health:deploy", "health"]], "the Test stage is bad because of the failing tests, AI efficiency because of the missed target: neither is added");
  assert.match(b.items[0]!.why, /2 tests fail locally at f90c6d1/);
  assert.match(b.items[1]!.why, /2 problems at HEAD \(f90c6d1\)/);
  // A report's guardrail names its report's commit, and says HEAD only when that is HEAD.
  const report = (sha: string | null, head: string | null) => briefingOf({ range: "7d", guardrails: { results: [{ rule: "coverage.lines", ok: false, detail: "", sha }], sha: head } }, rates, NOW).items[0]!;
  assert.deepEqual([report("f90c6d1aaa", "f90c6d1aaa").title, report("f90c6d1aaa", "f90c6d1aaa").why], ["A guardrail is broken at HEAD: coverage.lines", "1 problem at HEAD (f90c6d1)."]);
  assert.deepEqual([report("abc1234fff", "f90c6d1aaa").title, report("abc1234fff", null).why], ["A guardrail is broken: coverage.lines", "1 problem at abc1234, the newest report's commit, not HEAD."]);
  assert.equal(report(null, "f90c6d1aaa").why, "1 problem in the newest reports, at a commit not known.");
  assert.match(b.items[2]!.why, /60% against your target 95%/);
  assert.match(b.items[3]!.why, /dora\.leadTime/);
  assert.ok(b.items.every((x) => x.tier === 1 && x.impact && x.valueUsdMonth === null));
  assert.equal(b.totals.critical, 4);
  // A target with no metric or value: shown on the Overview, its value a dash.
  const odd = briefingOf({ range: "7d", targets: { from: "goals.yml", targets: [{ id: "deploys", label: "Deploys a week", status: "missed", metric: null, value: null, target: 2.5, unit: "perWeek" }] } }, rates, NOW).items[0]!;
  assert.deepEqual([odd.why, odd.evidence.tab, odd.page, odd.act.how], ["– against your target 2.5, over the last 30 days.", "Overview", { view: "overview", pic: null, metric: null, item: "deploys" }, "Work toward it, or change it in .claude/wit/goals.yml"]);
  // A green CI on main and passing tests raise nothing; tests not known to be on main raise nothing.
  assert.deepEqual(briefingOf({ range: "7d", tests: { failed: 0, sha: "x" } }, rates, NOW).items, []);
  assert.deepEqual(briefingOf({ range: "7d", tests: { failed: 3, sha: null } }, rates, NOW).items, []);
  // Without a goals file, a missed target is tier 2, unpriced, warn; its bad stage is explained by it.
  const d = briefingOf({ ...s, targets: { ...s.targets!, from: null }, guardrails: undefined, tests: undefined }, rates, NOW);
  assert.deepEqual(d.items.map((x) => [x.id, x.tier, x.band]), [["health:deploy", 1, null], ["health:test", 1, null], ["target:cache_hit", 2, "warn"]]);
  // Failing tests explain only the failing share, and CI on main only the pass rate: another bad number in the stage is its own item, named alone.
  const mixed = briefingOf({
    range: "7d",
    health: { stages: [
      stage("test", "Test", "bad", [{ id: "tests.failingShare", status: "bad", label: "Failing tests" }, { id: "coverage.lines", status: "bad", label: "Line coverage" }]),
      stage("build", "Build & CI", "bad", [{ id: "ci.passRate", status: "bad", label: "CI runs passing" }, { id: "build.minutes", status: "bad", label: "Build minutes" }]),
    ] },
    tests: { failed: 2, sha: "f90c6d1aaa" },
    ciMain: [{ workflow: "CI", failing: true, sha: "abc1234fff", since: NOW - DAY, jobs: [], stage: null, behind: 0, tests: null }],
  }, rates, NOW);
  assert.deepEqual(mixed.items.map((x) => [x.id, x.why]), [["ci-main:CI", "Since abc1234."], ["health:test", "Graded bad by Failing tests and Line coverage."], ["health:build", "Graded bad by Build minutes."]], "CI on main explains the pass rate alone; with CI failing, no local tests item explains the failing share");
  const testsOnly = briefingOf({ range: "7d", health: { stages: [stage("test", "Test", "bad", [{ id: "tests.failingShare", status: "bad" }, { id: "coverage.lines", status: "bad", label: "Line coverage" }])] }, tests: { failed: 2, sha: "f90c6d1aaa" } }, rates, NOW);
  assert.deepEqual(testsOnly.items.map((x) => [x.id, x.why]), [["tests-main", "2 tests fail locally at f90c6d1."], ["health:test", "Graded bad by Line coverage."]]);
  assert.deepEqual(briefingOf({ range: "7d", health: { stages: [stage("test", "Test", "bad")] } }, rates, NOW).items, [], "a stage bad with no bad number of its own adds nothing");
  // Each failing workflow on main is its own item, named, in the order given; a failure with no job names says so.
  const two = briefingOf({ range: "7d", ciMain: [
    { workflow: "Nightly", failing: true, sha: "abc1234ffff", since: NOW - DAY, jobs: [], stage: null, behind: 0, tests: null },
    { workflow: "CI", failing: true, sha: "def5678ffff", since: NOW - 3 * 3_600_000, jobs: ["build", "lint"], stage: "build", behind: 1, tests: null },
  ] }, rates, NOW);
  assert.deepEqual(two.items.map((x) => x.title), ["Nightly on main fails", "CI on main fails: the build and lint jobs"]);
  assert.match(two.items[0]!.why, /^Since abc1234\.$/);
  assert.match(two.items[1]!.why, /1 commit waits behind it/);
});

// @req OVER-1
test("tier 2: a fixed window per source, the range midpoint × how sure, the grade map, a missing confidence counted as 50%, the unpriced last by band; Keep outside every sum", () => {
  const s: BriefingSources = {
    range: "1h",
    improvements: [imp("a", 60, { confidence: 0.9, area: "tokens" }), imp("b", 0), imp("model-agent-Plan", 30), imp("c", 10, { area: "agent" }), imp("model-route-questions", 20), imp("model-default-sonnet", 9)],
    actions: [
      act("routing-Plan", { what: "Route Plan's light work", impact: { unit: "usd", low: 10, high: 10, text: "" }, confidence: 0.5, do: "copy", wraps: "model-agent-Plan" }),
      act("applied", { status: "applied" }),
      act("context", { kind: "context", impact: { unit: "usd", low: 0, high: 2, text: "" }, confidence: 0.6, do: "copy" }),
      act("default-model", { kind: "default-model", impact: { unit: "points", low: 1, high: 1, text: "" }, wraps: "model-default-sonnet" }),
    ],
    discover: {
      recommendations: [
        rec("switch:codex", "switch", { evidence: { grade: "A" }, value: { monthly: 100.4 }, switching: { effort: "day", undo: ["Go back"] } }),
        rec("reconsider:mcp:x", "reconsider", { evidence: { grade: "D" }, value: { monthly: 50 }, toolId: "mcp:x" }),
        rec("try:skill-y", "try", { evidence: { grade: "B" }, listing: { kind: "skill" } }),
        rec("try:trialled", "try", { trial: 7 }),
        rec("remove:idle-product-codex", "remove", { evidence: { grade: "A" } }),
        rec("keep:small", "keep", { evidence: { grade: "C" }, value: { monthly: 10 } }),
        rec("keep:big", "keep", { evidence: { grade: "B" }, value: { monthly: 30 } }),
        rec("keep:none", "keep", { evidence: { grade: "B" }, value: { monthly: null } }),
        rec("switch:unknown", "switch", { evidence: { grade: "Z" }, switching: { effort: "hour", undo: [] } }),
      ],
      trials: [{ id: 9, name: "ast-grep MCP", startedAt: NOW - 20 * DAY, status: "ready" }, { id: 10, name: "old", startedAt: NOW - 40 * DAY, status: "ended" }],
    },
  };
  const b = briefingOf(s, { developerHourUsd: 60 }, NOW);
  const row = (id: string) => b.items.find((x) => x.id === id)!;
  assert.deepEqual(b.items.map((x) => [x.id, x.expectedUsdMonth]), [
    ["a", 234], ["switch:codex", 90], ["model-route-questions", 44], ["c", 22], ["routing-Plan", 22], ["reconsider:mcp:x", 10], ["context", 3],
    ["remove:idle-product-codex", null], ["default-model", null], ["try:skill-y", null], ["b", null], ["switch:unknown", null], ["trial:9", null],
  ], "ties by id; the unpriced by how sure, then the plan's order of inputs");
  assert.deepEqual([row("a").valueUsdMonth, row("a").confidence, row("a").confidenceSource, row("a").evidence.tab], [{ low: 260, high: 260 }, 0.9, "item", "Cost"], "60 min a week at $60/h, whatever the page's range");
  assert.deepEqual([row("c").confidence, row("c").confidenceSource, row("c").undo], [0.5, "unknown", null], "no confidence: odds unknown, counted as 50%; an agent has no undo by area");
  assert.deepEqual([row("switch:codex").valueUsdMonth, row("switch:codex").confidence, row("switch:codex").basis, row("switch:codex").effort, row("switch:codex").undo], [{ low: 100, high: 100 }, 0.9, "$100/month · the Catalogue's recommendations over the last 30 days", "a day", "Go back"]);
  assert.deepEqual([row("reconsider:mcp:x").confidence, row("reconsider:mcp:x").undo], [0.2, "remove one MCP entry"]);
  assert.deepEqual([row("try:skill-y").confidence, row("try:skill-y").undo, row("try:skill-y").why], [0.7, "restore from git", "why try:skill-y"]);
  assert.deepEqual([row("switch:unknown").confidence, row("switch:unknown").confidenceSource, row("switch:unknown").undo], [0.5, "unknown", "nothing to undo"], "an unknown grade counts as 50%");
  assert.deepEqual([row("trial:9").title, row("trial:9").act.by, row("trial:9").open], ["Verdict ready: keep or revert ast-grep MCP", "you", { tool: "wit_discover", args: { days: 30 } }]);
  assert.deepEqual([row("b").unpriced, row("b").basis], [true, null], "no minutes: not priced");
  assert.deepEqual([row("routing-Plan").valueUsdMonth, row("routing-Plan").basis, row("routing-Plan").undo, row("routing-Plan").act.by], [{ low: 43, high: 43 }, "$10/week × 4.33 · the action's evidence over the last 14 days", "nothing to undo", "you"]);
  assert.equal(row("context").evidence.tab, "Cost");
  assert.ok(!b.items.some((x) => ["model-agent-Plan", "model-default-sonnet", "applied", "try:trialled"].includes(x.id)), "a model-fit pattern is its action's row: the one the action says it wraps; an applied action and a trialled recommendation aren't next steps");
  assert.deepEqual(b.keep, { id: "keep:big", title: "Rec keep:big", valueUsdMonth: 30, grade: "B", expectedUsdMonth: 21 }, "the Keep worth most; never summed");
  assert.equal(b.totals.expectedUsdMonth, 234 + 90 + 44 + 22 + 22 + 10 + 3);
  assert.deepEqual([b.totals.timeUsd, b.totals.tokenUsd], [300, 125]);
  assert.equal(briefingOf({ range: "7d", discover: { recommendations: [rec("keep:none", "keep", { evidence: { grade: "B" }, value: { monthly: null } })], trials: [] } }, rates, NOW).keep!.expectedUsdMonth, null);
  assert.equal(briefingOf({ range: "7d" }, rates, NOW).keep, null);
  assert.equal(briefingOf({ range: "7d", discover: { recommendations: [rec("keep:z", "keep", { evidence: { grade: "Z" }, value: { monthly: 30 } })], trials: [] } }, rates, NOW).keep!.expectedUsdMonth, 15, "an unknown grade counts as 50%");
  // The unpriced: band first (bad, warn, none), then how sure, then the plan's order of inputs.
  const u = briefingOf({
    range: "7d",
    code: { changeRisk: { worst: [{ path: "low.ts", score: 12 }] }, cycles: 2, ruleBreaks: 1 },
    dora: { failureRate: { rate: 0.5, failed: 3, band: "low" }, deploys: 6 },
    cost: { usd: 300, before: 100 },
  }, rates, NOW);
  assert.deepEqual(u.items.map((x) => [x.id, x.band]), [["dora.changeFailureRate", "bad"], ["cost.estimated", "bad"], ["arch.ruleBreaks", "bad"], ["arch.cycles", "warn"]], "a file under the CRAP line isn't flagged");
  assert.deepEqual(u.flagged, [], "Also flagged lists only what is below the top 5");
  for (const quiet of [{ failureRate: { rate: 0, failed: 0, band: "elite" }, deploys: 4 }, { failureRate: { rate: null, failed: 0, band: null }, deploys: 0 }])
    assert.deepEqual(briefingOf({ range: "7d", dora: quiet }, rates, NOW).items, []);
  for (const cost of [{ usd: 105, before: 100 }, { usd: 10, before: 0 }, { usd: null, before: 5 }, { usd: 5, before: null }, { usd: 90, before: 100 }])
    assert.deepEqual(briefingOf({ range: "7d", cost }, rates, NOW).items, [], JSON.stringify(cost));
  const rising = briefingOf({ range: "7d", cost: { usd: 120, before: 100 } }, rates, NOW).items[0]!;
  assert.deepEqual([rising.band, rising.why], ["warn", "up ≈$20 (20%) on the 30 days before."]);
});

// @req OVER-1 DISC-10
test("switches away from the busiest product are priced on the same prompts: only the one worth most is in the totals, and each other names it", () => {
  const sw = (id: string, grade: string, monthly: number | null) => rec(`switch:${id}`, "switch", { evidence: { grade }, value: { monthly } });
  const of = (recommendations: ReturnType<typeof rec>[], more: Partial<BriefingSources> = {}) => briefingOf({ range: "7d", discover: { recommendations, trials: [] }, ...more }, rates, NOW);
  const alt = (b: ReturnType<typeof of>) => b.items.map((x) => [x.id, x.rank, x.expectedUsdMonth, x.alternativeTo]);
  // A drop is priced on its own tool's sessions, so it isn't an alternative to a switch.
  const two = of([sw("codex", "A", 70), sw("gemini", "A", 80), rec("reconsider:mcp:x", "reconsider", { evidence: { grade: "D" }, value: { monthly: 50 } })], { improvements: [imp("hook-a", 36)] });
  assert.deepEqual(alt(two), [["hook-a", 1, 130, null], ["switch:gemini", 2, 72, null], ["switch:codex", 3, 63, "switch:gemini"], ["reconsider:mcp:x", 4, 10, null]], "still ranked and priced as before");
  assert.deepEqual(two.totals, { critical: 0, priced: 4, expectedUsdMonth: 212, timeUsd: 130, tokenUsd: 82, unpriced: 0, minutesPerWeek: 36, expectedMinutesPerWeek: 18 }, "72 + 10 of tokens, not 63 more");
  // The one worth most is by expected value, not by its worth if it works; three switches still count one.
  const three = of([sw("a", "D", 200), sw("b", "A", 80), sw("c", "B", 90)]);
  assert.deepEqual([alt(three), three.totals.tokenUsd], [[["switch:b", 1, 72, null], ["switch:c", 2, 63, "switch:b"], ["switch:a", 3, 40, "switch:b"]], 72]);
  const one = of([sw("codex", "A", 70)]);
  assert.deepEqual([alt(one), one.totals.expectedUsdMonth], [[["switch:codex", 1, 63, null]], 63], "one switch alone is counted");
  const equal = of([sw("gemini", "A", 70), sw("codex", "A", 70)]);
  assert.deepEqual([alt(equal), equal.totals.expectedUsdMonth], [[["switch:codex", 1, 63, null], ["switch:gemini", 2, 63, "switch:codex"]], 63], "of two worth the same, the first by id");
  const unpriced = of([sw("gemini", "A", null), sw("codex", "D", 70)]);
  assert.deepEqual([alt(unpriced), unpriced.totals.expectedUsdMonth], [[["switch:codex", 1, 14, null], ["switch:gemini", 2, null, null]], 14], "a switch with no value never counts and is never marked");
  // An agent reads it too: the items given in full say so, and the answer still fits.
  const compact = compactBriefing(two);
  assert.equal((compact.items[2] as { alternativeTo: string | null }).alternativeTo, "switch:gemini");
  assert.ok(Buffer.byteLength(JSON.stringify(compact)) <= MAX_BYTES);
  // From the sixth on an item is compact: no value to add up, so nothing to say it is left out of.
  const six = compactBriefing(of([sw("codex", "D", 10), sw("gemini", "A", 80)], { improvements: ["a", "b", "c", "d"].map((x) => imp(`hook-${x}`, 36)) }));
  assert.deepEqual(six.items[5], { id: "switch:codex", rank: 6, title: six.items[5]!.title, band: null, unpriced: false });
  assert.equal(six.totals.tokenUsd, 72, "its total still counts the one switch");
});

// @req OVER-1
test("property: tier 1 always comes before tier 2, expected value orders the priced, the unpriced come last, ranks run 1..n and no id appears twice", () => {
  let seed = 7;
  const rnd = () => ((seed = (seed * 1_103_515_245 + 12_345) % 2 ** 31) / 2 ** 31);
  const pick = <T>(xs: T[]) => xs[Math.floor(rnd() * xs.length)]!;
  for (let round = 0; round < 300; round++) {
    const n = (k: number) => Math.floor(rnd() * k);
    const s: BriefingSources = {
      range: "7d",
      status: { waiting: Array.from({ length: n(3) }, (_, k) => ({ session: `s${k}`, title: null, kind: pick(["ask", "plan", "question", "api"]), text: pick([null, "Run `x`?", "What now?"]), since: NOW - n(100) * MIN })) },
      ciMain: Array.from({ length: n(3) }, (_, k) => ({ workflow: `W${k}`, failing: rnd() < 0.5, sha: "abcdef12", since: NOW - MIN, jobs: ["j"], stage: "build", behind: n(4), tests: pick([null, 2]) })),
      guardrails: { results: Array.from({ length: n(3) }, () => ({ rule: pick(["coverage.lines", "tests.count"]), ok: rnd() < 0.5, detail: "" })) },
      improvements: Array.from({ length: n(8) }, (_, k) => imp(`i${k}`, n(120), { confidence: pick([undefined, 0.3, 0.8]), area: pick(["hook", "flow", "skill", "tokens"]) })),
      actions: Array.from({ length: n(4) }, (_, k) => act(`a${k}`, { impact: { unit: pick(["usd", "points"]), low: n(10), high: 10 + n(20), text: "" }, confidence: rnd() })),
      discover: { recommendations: Array.from({ length: n(4) }, (_, k) => rec(`${pick(["switch", "try", "remove", "keep"])}:r${k}`, "x", { evidence: { grade: pick(["A", "B", "C", "D"]) }, value: { monthly: pick([null, n(200)]) } })).map((r) => ({ ...r, kind: r.id.split(":")[0]! })), trials: [] },
      code: { changeRisk: { worst: [{ path: "f.ts", score: n(80) }] }, cycles: n(2), ruleBreaks: n(2) },
    };
    const b = briefingOf(s, rates, NOW);
    const tiers = b.items.map((x) => x.tier);
    assert.deepEqual(tiers, [...tiers].sort(), "tier 1 before tier 2");
    const t2 = b.items.filter((x) => x.tier === 2);
    const firstUnpriced = t2.findIndex((x) => x.unpriced);
    assert.ok(firstUnpriced === -1 || t2.slice(firstUnpriced).every((x) => x.unpriced), "the unpriced last");
    const priced = t2.filter((x) => !x.unpriced);
    assert.ok(priced.every((x, k) => k === 0 || priced[k - 1]!.expectedUsdMonth! >= x.expectedUsdMonth!), "expected value orders the priced");
    assert.deepEqual(b.items.map((x) => x.rank), b.items.map((_, k) => k + 1));
    assert.equal(new Set(b.items.map((x) => x.id)).size, b.items.length, "one item, one row");
    const counted = priced.filter((x) => x.alternativeTo === null);
    assert.equal(b.totals.expectedUsdMonth, counted.reduce((t, x) => t + x.expectedUsdMonth!, 0), "the total is the priced that are not instead of another");
    assert.equal(b.totals.timeUsd + b.totals.tokenUsd, b.totals.expectedUsdMonth, "split by what it is paid in");
    const switches = priced.filter((x) => x.kind === "Switch");
    assert.deepEqual(b.items.filter((x) => x.alternativeTo !== null).map((x) => [x.id, x.alternativeTo]), switches.slice(1).map((x) => [x.id, switches[0]!.id]), "at most one switch counts, the first ranked");
  }
});

// @req DISC-7 OVER-1
test("what Improvements reads is sent too: a Fix's minutes a week, and the guardrails once, at the latest report's commit, saying whether that is HEAD; the compact answer leaves the guardrails out", () => {
  const b = briefingOf(busy(), rates, NOW);
  assert.deepEqual(b.items.filter((x) => x.minutesPerWeek !== null).map((x) => [x.id, x.minutesPerWeek]), [["ci-e2e", 74], ["slow-hook-coverage-gate.sh", 36]], "only a priced Fix has minutes; the unused skills' placeholder 5 minutes are the Drop's, not priced");
  assert.deepEqual(b.guardrails, { ok: true, at: null, head: false, results: [{ rule: "coverage.lines", name: "Lines covered never drop", ok: true, detail: "" }] });
  const at = (sha: string | null, head: string | null) => briefingOf({ range: "7d", guardrails: { results: [{ rule: "coverage.lines", ok: true, detail: "96.8% → 96.8%", sha }, { rule: "tests.not-weakened", ok: false, detail: "an assertion removed" }], sha: head } }, rates, NOW).guardrails!;
  assert.deepEqual(at("f90c6d1aaa", "f90c6d1aaa"), { ok: false, at: "f90c6d1aaa", head: true, results: [{ rule: "coverage.lines", name: "Lines covered never drop", ok: true, detail: "96.8% → 96.8%" }, { rule: "tests.not-weakened", name: "Tests not weakened", ok: false, detail: "an assertion removed" }] });
  assert.deepEqual([at("f90c6d1aaa", "0abc").at, at("f90c6d1aaa", "0abc").head], ["f90c6d1aaa", false], "the report's commit, not HEAD");
  assert.deepEqual([at(null, "0abc").at, at(null, "0abc").head], ["0abc", true], "only HEAD's diff known: at HEAD");
  assert.equal(briefingOf({ range: "7d" }, rates, NOW).guardrails, null);
  assert.equal("guardrails" in compactBriefing(b), false);
  // What only Next reads stays out of an agent's 8 KB answer, so it never pushes a ranked item out.
  const compact = compactBriefing(b);
  assert.deepEqual(["changeKinds" in compact, compact.items.some((x) => "change" in x || "expectedMinutesPerWeek" in x)], [false, false]);
});

// @req DISC-7
test("the server says which items are changes, each one's expected minutes and the changes' minutes in total, the change kinds in order, and each guardrail's name", () => {
  const b = briefingOf(busy(), rates, NOW);
  const changes = b.items.filter((x) => x.change);
  assert.ok(changes.length > 0 && changes.every((x) => x.tier === 2 && ["improvements", "actions", "discover"].includes(x.source)), "a change is a tier-2 item from Improvements, an action or Discover");
  assert.ok(b.items.filter((x) => !x.change).every((x) => x.tier === 1 || !["improvements", "actions", "discover"].includes(x.source)));
  assert.deepEqual(b.items.filter((x) => x.expectedMinutesPerWeek !== null).map((x) => [x.id, x.minutesPerWeek, x.expectedMinutesPerWeek]), [["ci-e2e", 74, 37], ["slow-hook-coverage-gate.sh", 36, 18]], "minutes × the odds, unknown odds at 50%");
  assert.deepEqual([b.totals.minutesPerWeek, b.totals.expectedMinutesPerWeek], [110, 55]);
  const sure = briefingOf({ range: "7d", improvements: [imp("hook-a", 30, { confidence: 0.8 }), imp("hook-b", 11, { confidence: 0.3 })] }, rates, NOW);
  assert.deepEqual([sure.totals.minutesPerWeek, sure.totals.expectedMinutesPerWeek, sure.items.map((x) => x.expectedMinutesPerWeek)], [41, 27, [24, 3]], "each rounded, the total of the unrounded");
  assert.deepEqual(briefingOf({ range: "7d" }, rates, NOW).totals.minutesPerWeek, 0);
  assert.deepEqual(b.changeKinds, ["Fix", "Action", "Try", "Switch", "Drop"]);
  assert.equal(RULE_NAMES["tests.count"], "No test lost");
  const odd = briefingOf({ range: "7d", guardrails: { results: [{ rule: "tests.something-new", ok: true, detail: "" }] } }, rates, NOW).guardrails!;
  assert.equal(odd.results[0]!.name, "tests.something-new", "a rule with no name keeps its id");
});

// @req OVER-1
test("an ask is only its tidied command or a short excerpt; plans and failing sign-ins say what they are", () => {
  assert.equal(askLine("ask", "May I run `npm run db:migrate` now?"), "asks to run npm run db:migrate");
  assert.equal(askLine("question", "Shall I run npm test?"), "asks to run npm test");
  assert.equal(askLine("plan", "A plan to approve"), "a plan to approve");
  assert.equal(askLine("api", "API calls are failing: the sign-in may have expired"), "API calls are failing: the sign-in may have expired");
  assert.equal(askLine("question", null), "a question");
  assert.equal(askLine("question", "x".repeat(400)).length, 160);
  assert.equal(askLine("question", "Which branch?"), "asks: Which branch?");
  const w = briefingOf({ range: "7d", status: { waiting: [{ session: "s-9", title: null, kind: "plan", text: "A plan to approve", since: NOW - 3 * 3_600_000 }] } }, rates, NOW).items[0]!;
  assert.deepEqual([w.title, w.why], ["A session waits on you: s-9", "a plan to approve"]);
  assert.match(w.impact!, /3 h/);
  const old = briefingOf({ range: "7d", status: { waiting: [{ session: "s-8", title: "t", kind: "question", text: null, since: NOW - 3 * DAY }] } }, rates, NOW).items[0]!;
  assert.deepEqual([old.why, old.impact], ["a question", "Waiting 3 days on you; it can't go on until you answer."]);
});

// @req OVER-1
test("later inputs are optional: History's top finding, the wait by hook, each deploy's files and the views' pics change the briefing only when given", () => {
  const base = busy();
  const without = briefingOf(base, rates, NOW);
  const withAll = briefingOf({
    ...base,
    history: { file: "billing/webhooks.ts", title: "billing/webhooks.ts changed in most deploys", band: "warn" },
    hookWait: { byHook: { "coverage-gate.sh": 2.6 * 3_600_000 } },
    deployCommits: { deploys: 18, byFile: { "billing/webhooks.ts": 9 } },
    pics: { code: ["map", "delivery", "history"], practices: ["cards", "tools"], improvements: ["next", "trials"], overview: [] },
  }, rates, NOW);
  const id = (b: typeof without, x: string) => b.items.find((i) => i.id === x)!;
  assert.ok(!without.items.some((x) => x.source === "history"));
  const h = id(withAll, "history:billing/webhooks.ts");
  assert.deepEqual([h.tier, h.band, h.evidence.page, h.open], [2, "warn", { view: "code", pic: "history", metric: null, item: "billing/webhooks.ts" }, { tool: "wit_codebase", args: { focus: "billing/webhooks.ts" } }]);
  assert.doesNotMatch(id(without, "slow-hook-coverage-gate.sh").why, /waited/);
  assert.match(id(withAll, "slow-hook-coverage-gate.sh").why, /you waited 2\.6 h on it in 30 days/);
  assert.doesNotMatch(id(without, "hotspot:billing/webhooks.ts").why, /deploys/);
  assert.match(id(withAll, "hotspot:billing/webhooks.ts").why, /changed in 9 of 18 deploys/);
  // A page the views don't have falls back to the view's first pic.
  const pics = briefingOf({ ...base, pics: { code: ["map"], improvements: ["next"] } }, rates, NOW);
  assert.deepEqual(id(pics, "ci-main:CI").page.pic, "map");
  assert.deepEqual(id(pics, "slow-hook-coverage-gate.sh").evidence.page.pic, "tools", "a view not listed keeps its pic");
  assert.deepEqual(id(withAll, "ci-main:CI").page.pic, "delivery");
});

// @req OVER-1
test("the answer stays under 8 KB: the first 5 items in full, the rest compact, text cut at 200 characters, and what still doesn't fit counted in more", () => {
  const long = "word ".repeat(100);
  const many = (n: number, more: Record<string, unknown>, tail = "") => ({ range: "7d", improvements: Array.from({ length: n }, (_, k) => imp(`improvement-${k}${tail}`, 200 - k, { title: long, ...more })) });
  const full = briefingOf(many(120, {}), rates, NOW);
  assert.ok(full.items.every((x) => x.title.length === TEXT_MAX && x.why.length <= TEXT_MAX && x.act.how.length <= TEXT_MAX));
  const c = compactBriefing(full);
  const size = (x: unknown) => Buffer.byteLength(JSON.stringify(x));
  assert.ok(size(c) <= MAX_BYTES, `${size(c)} bytes`);
  assert.deepEqual(Object.keys(c.items[0]!).sort(), Object.keys(full.items[0]!).filter((k) => k !== "change" && k !== "expectedMinutesPerWeek").sort(), "the first 5 in full, but for what only Next reads");
  assert.deepEqual(Object.keys(c.items[5]!).sort(), ["band", "id", "rank", "title", "unpriced"]);
  assert.deepEqual([c.items.length + c.more.count, c.items.at(-1)!.rank], [120, c.items.length]);
  assert.ok(c.more.count > 0 && c.tabs.find((t) => t.tab === "Practices")!.ids.length === c.items.length, "what doesn't fit is counted, and left out of the index");
  // Five items long in every field still fit: their text is cut shorter.
  const longest = compactBriefing(briefingOf({ ...many(40, { evidence: long, how: long }, "-".repeat(150)), status: { waiting: [{ session: "s", title: long, kind: "ask", text: long, since: NOW }] } }, rates, NOW));
  assert.ok(size(longest) <= MAX_BYTES, `${size(longest)} bytes`);
  assert.deepEqual([longest.items.length, longest.more.count, (longest.items[0] as { title: string }).title.length < TEXT_MAX], [5, 36, true]);
  const flags = compactBriefing(briefingOf({ ...busy(), improvements: Array.from({ length: 60 }, (_, k) => imp(`improvement-${k}`, 200 - k, { title: long })) }, rates, NOW));
  assert.ok(flags.flagged.every((id) => flags.items.some((x) => x.id === id)), "a flagged id is always one of the items given");
  // Every text field is cut at 200 characters, whichever rule wrote it.
  const longName = briefingOf({
    range: "7d",
    ciMain: [{ workflow: long, failing: true, sha: "abc1234fff", since: NOW - DAY, jobs: [long, long], stage: long, behind: 0, tests: null }],
    targets: { from: "goals.yml", targets: [{ id: "t", label: long, status: "missed", metric: null, value: 1, target: 2, unit: "count" }] },
    health: { stages: [stage("plan", long, "bad", [{ id: "p", status: "bad", label: long }])] },
    guardrails: { results: [{ rule: long, ok: false, detail: "" }] },
  }, rates, NOW);
  const texts = longName.items.flatMap((x) => [x.title, x.why, x.impact ?? "", x.basis ?? "", x.rankWhy, x.act.how]);
  assert.ok(longName.items.length === 4 && texts.every((t) => t.length <= TEXT_MAX), texts.map((t) => t.length).join(" "));
  const small = compactBriefing(briefingOf(busy(), rates, NOW));
  assert.deepEqual([small.items.length, small.more.count], [11, 0]);
});

// @req OVER-1
test("privacy: an action's evidence and snippet, a commit author and the ask's own words beyond its command never reach the answer", () => {
  const s = busy();
  s.status!.waiting[0]!.text = "please run the billing migration, my card ends 4242 — run `npm run db:migrate`";
  const text = JSON.stringify(compactBriefing(briefingOf(s, rates, NOW)));
  for (const secret of ["SECRET EVIDENCE", "SECRET SNIPPET", "4242", "card ends"]) assert.ok(!text.includes(secret), secret);
  assert.ok(text.includes("asks to run npm run db:migrate"));
});
