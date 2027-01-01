// The Router section, shown in the Practices view's Router card: pure data in, HTML out (ROUTE-10).
import assert from "node:assert/strict";
import { test } from "node:test";
import { renderRouter, ROUTER_PAGE, routerBuckets, weekStart } from "../web/src/views.js";
import { VIEWS } from "../web/src/nav.js";

const T = new Date(2026, 11, 8, 12).getTime();
const row = (i: number, over: Record<string, unknown> = {}) => ({
  at: T - i * 60_000, session: "s", text: `prompt number ${i}`, model: "claude-opus-5-5", actual: 2, route: "haiku", source: "rules", why: "a read-only search",
  estA: 1, estB: 0.5, routed: null, saveA: 1, saveB: 1.5, ...over,
});
const rec = (over: Record<string, unknown> = {}) => ({
  at: T, session: "s", text: "find where it lives", routedTo: "haiku", wouldHave: "opus", source: "llm", effect: "cheaper", followed: true, score: 100, grade: "good",
  notes: ["saved $0.120"], saved: 0.12, actual: 1, confidence: 0.9, reason: "lookup", template: false, ...over,
});
const report = (over: Record<string, unknown> = {}) => ({
  enabled: true, since: T - 86_400_000 * 30, prompts: 40, spend: 200,
  would: { a: { all: 5, week: 1 }, b: { all: 60, week: 12 } },
  mix: { main: 30, haiku: 5, sonnet: 3, opus: 2 },
  days: [
    { day: "2026-12-02", spend: 10, a: 0.5, b: 4 }, { day: "2026-12-03", spend: 12, a: 1, b: 5 },
    { day: "2026-12-07", spend: 9, a: 0.2, b: 3 }, { day: "2026-12-08", spend: 11, a: -0.1, b: 2 },
  ],
  real: { saved: 0.4, rerouted: 3 },
  quality: { n: 3, avg: 82, good: 2, mixed: 1, poor: 0, followed: 2 },
  record: [rec(), rec({ routedTo: "opus", grade: "mixed", score: 60, source: "mystery", wouldHave: "weird", notes: ["hint ignored: no opus subagent ran", "<b>x</b>"] }), rec({ grade: "poor", score: 30, source: "override" })],
  rows: [row(1), row(2, { route: "opus", source: "override", model: null, saveA: 0, saveB: 0.001 }), row(3, { route: "main", source: "followup", saveA: -0.2, saveB: 0 })],
  levers: [
    { title: "Run your sessions on Sonnet", why: "Most of it ran on Opus.", value: 9.6, minutes: 1, unit: "$/wk", roi: 9.6 },
    { title: "Log the Claude CLI back in", why: "Haiku is down.", value: null, minutes: 2, unit: "unblocks Haiku routing", roi: 4.5 },
  ],
  doing: [{ title: "Learns", why: "3 examples", status: "active", score: 60 }, { title: "Tunes", why: "waiting", status: "waiting for data", score: 40 }],
  tuning: { min_conf: 0.7, examples: [], notes: ["Learned 1 labelled examples."] },
  sources: {},
  ...over,
});
const count = (html: string, re: RegExp) => (html.match(re) ?? []).length;

// @req ROUTE-10
test("the Router section shows the switch, what it would have saved, the lists, the record and every prompt", () => {
  const html = renderRouter(report(), { canToggle: true });
  assert.ok(!/role="switch"/.test(html), "the switch sits in the Practices card, like every other practice");
  assert.match(html, /Off by default\. Turning it on adds its hook/);
  assert.match(html, /Would have saved<\/span><b>\$60\.00<\/b><small>30% of \$200 across 40 prompts/);
  assert.match(html, /Last 7 days<\/span><b>\$12\.00/);
  assert.match(html, /Really saved<\/span><b>\$0\.40<\/b><small>3 reroutes/);
  assert.match(html, /Reroute score<\/span><b>82\/100<\/b><small>2 good · 1 mixed · 0 poor/);
  assert.match(html, /kpi good/);
  assert.match(html, /aria-pressed="true">Router \+ Sonnet</, "Sonnet is the default estimate");
  assert.match(html, /aria-pressed="false">Router only</);
  assert.match(html, /aria-pressed="true">Day</);
  assert.match(html, /<svg[^>]*aria-label="Would have saved per day"/);
  assert.match(html, /How this is estimated/);
  assert.match(html, /30 Main model · 5 Haiku · 3 Sonnet · 2 Opus/);
  assert.match(html, /Run your sessions on Sonnet<\/b> <span class="meta">\$9\.60 \$\/wk · about 1 min/);
  assert.match(html, /unblocks Haiku routing · about 2 min/);
  assert.match(html, /<ol class="plain">/);
  assert.match(html, /Learned 1 labelled examples\./);
  assert.match(html, /Where the router sent your prompts/);
  assert.match(html, /<td>Haiku<\/td><td>Opus<\/td><td>Haiku<\/td>/, "sent to, would have gone, by");
  assert.match(html, /<td>mystery<\/td>/, "an unknown source shows as it is");
  assert.match(html, /weird/);
  assert.match(html, /&lt;b&gt;x&lt;\/b&gt;/, "notes are escaped");
  assert.match(html, /100 good/);
  assert.match(html, /60 mixed/);
  assert.match(html, /30 poor/);
  assert.match(html, /3 prompts · biggest saving first/);
  assert.match(html, /prompt number 1/);
  assert.ok(html.indexOf("prompt number 1") < html.indexOf("prompt number 2"), "the biggest saving first");
  assert.match(html, /<td>–<\/td>/, "a prompt with no model");
  assert.match(html, /Main model <span class="meta">short follow-up/);
  assert.ok(!/router-more/.test(html), "everything fits on the first page");
});

// @req ROUTE-4
test("how it is estimated says how many prompts were replayed without their line count, when any were", () => {
  assert.match(renderRouter(report({ withoutLines: 12 })), /Prompts read before Wit 2\.16\.1 have no line count and are replayed as one line: 12 of 40\./);
  assert.ok(!/line count/.test(renderRouter(report({ withoutLines: 0 }))));
});

// @req ROUTE-10
test("the estimate can be router-only, by week, and read-only when the page can't switch the router", () => {
  const html = renderRouter(report({ enabled: false }), { scenario: "a", period: "week", canToggle: false });
  assert.match(html, /wit router on/);
  assert.match(html, /Would have saved<\/span><b>\$5\.00/);
  assert.match(html, /Last 7 days<\/span><b>\$1\.00/);
  assert.match(html, /aria-pressed="true">Router only</);
  assert.match(html, /aria-pressed="true">Week</);
  assert.match(html, /Would have saved per week/);
  assert.ok(html.indexOf("prompt number 1") < html.indexOf("prompt number 3"), "ordered by the router-only saving here");
  assert.match(html, /<td class="num">\$1\.00<\/td><td class="num">\$1\.00<\/td>/, "would have cost, would have saved");
  assert.match(html, /<td class="num">\$0<\/td>/, "a negative saving shows as nothing saved");
  assert.match(renderRouter(report(), {}), /<td class="num">&lt;\$0\.01<\/td>/, "a cent's fraction is escaped");
  assert.equal(renderRouter(report(), { scenario: "nonsense", period: "nonsense" }).includes('aria-pressed="true">Router + Sonnet'), true);
});

// @req ROUTE-10
test("every prompt can be narrowed to a replayed route or to what would have saved something, and paged", () => {
  const many = Array.from({ length: ROUTER_PAGE + 5 }, (_, i) => row(i + 1, { saveB: 1 + i / 100 }));
  const html = renderRouter(report({ rows: many }), {});
  assert.equal(count(html, /<td class="prompt">prompt number/g), ROUTER_PAGE, "one page of rows");
  assert.match(html, /data-action="router-more">Show 5 more \(5 left\)/);
  const more = renderRouter(report({ rows: many }), { show: ROUTER_PAGE + 5 });
  assert.ok(!/router-more/.test(more));
  const tie = renderRouter(report({ rows: [row(5, { saveB: 2 }), row(1, { saveB: 2 })] }), {});
  assert.ok(tie.indexOf("prompt number 1") < tie.indexOf("prompt number 5"), "the same saving: newest first");
  const route = renderRouter(report(), { route: "opus" });
  assert.match(route, /1 prompt · biggest saving first/);
  assert.match(route, /aria-pressed="true">Opus</);
  assert.ok(route.includes("prompt number 2") && !route.includes("prompt number 1"));
  const only = renderRouter(report(), { only: true });
  assert.match(only, /1 prompt · biggest saving first/);
  assert.match(only, /class="chip" data-action="router-only" aria-pressed="true"/);
  const onlyA = renderRouter(report(), { only: true, scenario: "a" });
  assert.match(onlyA, /1 prompt · biggest saving first/, "the router-only saving: one prompt clears a cent");
  const none = renderRouter(report(), { route: "sonnet" });
  assert.match(none, /No prompt matches\./);
});

// @req ROUTE-10
test("the Router section copes with a router that has nothing yet", () => {
  const html = renderRouter(
    report({ enabled: false, prompts: 0, spend: 0, since: null, would: { a: { all: 0, week: 0 }, b: { all: 0, week: 0 } }, days: [], record: [], rows: [], levers: [], doing: [], tuning: { min_conf: 0.7, examples: [], notes: [] }, real: { saved: -1, rerouted: 0 }, quality: { n: 0, avg: null, good: 0, mixed: 0, poor: 0, followed: 0 } }),
    {},
  );
  assert.match(html, /No prompts yet\./);
  assert.match(html, /No prompt has been rerouted yet\. Turn the router on/);
  assert.match(html, /Reroute score<\/span><b>–<\/b>/);
  assert.ok(!/kpi (good|warn|bad)/.test(html));
  assert.match(html, /No prompt matches\./);
  assert.match(html, /Would have saved<\/span><b>\$0<\/b><small>–/, "no spend: no share");
  assert.ok(!/class="note">Learned/.test(html));
  assert.match(renderRouter(null), /Waiting for the first numbers/);
  for (const [avg, status] of [[85, "good"], [60, "warn"], [20, "bad"]] as const)
    assert.match(renderRouter(report({ quality: { n: 1, avg, good: 0, mixed: 0, poor: 0, followed: 0 } }), {}), new RegExp(`kpi ${status}`));
});

// @req ROUTE-10
test("days group into weeks that start on Monday, with the chosen estimate", () => {
  assert.equal(weekStart("2026-12-07"), "2026-12-07", "a Monday");
  assert.equal(weekStart("2026-12-08"), "2026-12-07");
  assert.equal(weekStart("2026-12-13"), "2026-12-07", "a Sunday belongs to the week before");
  assert.equal(weekStart("2026-12-14"), "2026-12-14");
  const days = report().days;
  const day = routerBuckets(days, "b", "day");
  assert.equal(day.length, 4);
  assert.deepEqual([day[0]!.key, day[0]!.spend, day[0]!.saved], ["2026-12-02", 10, 4]);
  const week = routerBuckets(days, "a", "week");
  assert.deepEqual(week.map((w) => w.key), ["2026-11-30", "2026-12-07"]);
  assert.equal(week[0]!.spend, 22);
  assert.ok(Math.abs(week[0]!.saved - 1.5) < 1e-9 && Math.abs(week[1]!.saved - 0.1) < 1e-9);
  assert.match(week[0]!.label, /^wk /);
});

// @req ROUTE-10
test("the Router numbers load with the Practices view, not the Cost view", () => {
  assert.ok(VIEWS.find((v: any) => v.key === "practices")!.tools.includes("wit_router"));
  assert.ok(!VIEWS.find((v: any) => v.key === "cost")!.tools.includes("wit_router"));
});
