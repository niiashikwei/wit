// The Practices view: pure data in, HTML out (PRAC-8, PRAC-10).
import assert from "node:assert/strict";
import { test } from "node:test";
import { fmtPractice, renderPractices } from "../web/src/views.js";
import { VIEWS } from "../web/src/nav.js";

const T = new Date(2026, 11, 8, 12).getTime();
const week = (i: number, w: number | null, wo: number | null) => ({ week: `2026-11-${String(10 + i).padStart(2, "0")}`, with: w, without: wo });
const card = (over: Record<string, unknown> = {}) => ({
  id: "tdd", label: "TDD", group: "Testing", responsibility: "Write a failing <test> first.", rule: "tests before code", agent: "practice-tests",
  measure: "Tasks with a failing test first", better: "higher", unit: "%", on: true, since: T,
  with: 78, without: 31, nWith: 46, nWithout: 12, needed: 10, verdict: "helping",
  shared: { corrected: [9, 21], rework: [14, 6], cost: [2.1, 2.1], minutes: [null, 14] },
  gain: { usd: [12, 18], minutes: [90, 150], avoided: { n: 9, label: "fewer corrections" } },
  weeks: [week(0, 40, 30), week(1, 60, null), week(2, null, 29), week(3, 78, 31)],
  tasks: [{ at: T, prompt: "fix <login>", arm: "with", value: 80 }, { at: T - 1000, prompt: "other", arm: "without", value: null }],
  needsScore: false, reviewer: { verdicts: 4, pass: 3 },
  ...over,
});
const data = (cards: unknown[] = [card()], over: Record<string, unknown> = {}) => ({
  now: T, on: 1, total: 2, adherence: 71.4, gain: { usd: 30, minutes: 195 }, tooEarly: 2, cards, ...over,
});
const routerCard = { id: "router", label: "Model router", group: "Cost", responsibility: "Routes prompts.", rule: null, agent: "hook", on: true };

// @req PRAC-10
test("waits for the first numbers, and says how to switch practices when the page can't", () => {
  assert.match(renderPractices(null), /Waiting for the first numbers/);
  assert.match(renderPractices(undefined, {}), /Waiting/);
  const none = renderPractices(data([], { adherence: null }), { canToggle: true });
  assert.ok(!/pr-group/.test(none), "no cards, no groups");
  assert.ok(!/wit serve/.test(none));
  assert.match(renderPractices(data()), /wit serve/, "state defaults to read-only");
});

// @req PRAC-10
test("cards are grouped in order, escaped, tagged, and switches are accessible", () => {
  const cards = [card({ id: "plan", label: "Plan <b>", group: "Process", agent: null }), card(), card({ id: "solid", group: "Design", agent: "practice-design" }), routerCard];
  const html = renderPractices(data(cards), { canToggle: true, routerHtml: "<div>ROUTER BODY</div>" });
  assert.ok(html.indexOf(">Cost<") < html.indexOf(">Testing<") && html.indexOf(">Testing<") < html.indexOf(">Design<") && html.indexOf(">Design<") < html.indexOf(">Process<"));
  assert.ok(!/>Requirements</.test(html), "empty groups are left out");
  assert.match(html, /Plan &lt;b&gt;/);
  assert.match(html, /Write a failing &lt;test&gt; first/);
  assert.match(html, /rule only/);
  assert.match(html, /agent: practice-tests/);
  assert.match(html, /class="pr-tag">hook</);
  assert.match(html, /role="switch" aria-checked="true" aria-label="TDD" data-act="practice-toggle" data-id="tdd" data-on="false">/);
  assert.ok(!/disabled/.test(html.replace(/ROUTER BODY/, "")), "switches work when the page can toggle");
  const ro = renderPractices(data([card()]), { canToggle: false });
  assert.match(ro, /data-on="false" disabled>/);
});

// @req ROUTE-10
test("the Router card has the same switch as every practice, wired to the router toggle, with the router markup under it", () => {
  const html = renderPractices(data([routerCard]), { canToggle: true, routerHtml: `<div class="pwr"><button role="switch" data-act="router-toggle">Router on</button></div>` });
  assert.match(html, /<div class="pr-router"><div class="pwr">/);
  assert.match(html, /class="pr-sw" role="switch" aria-checked="true" aria-label="Model router" data-act="router-toggle" data-id="router" data-on="false">/);
  assert.ok(!/practice-toggle/.test(html));
  const off = renderPractices(data([{ ...routerCard, on: false }]), { canToggle: false });
  assert.match(off, /pr-card off" data-id="router"/);
  assert.match(off, /aria-checked="false"[^>]*data-act="router-toggle"[^>]*data-on="true" disabled>/);
  assert.ok(!/with vs without/i.test(html));
  assert.match(renderPractices(data([routerCard]), {}), /<div class="pr-router"><\/div>/, "no router data yet");
});

// @req PRAC-8
test("verdicts: too early counts the smaller arm, helping, hurting, no clear difference", () => {
  const v = (over: Record<string, unknown>) => renderPractices(data([card({ gain: null, ...over })]), { canToggle: true });
  assert.match(v({ verdict: "early", nWith: 9, nWithout: 4 }), /Too early \(4 of 10\)/);
  assert.match(v({ verdict: "early", nWith: 3, nWithout: 9 }), /Too early \(3 of 10\)/);
  assert.match(v({ verdict: "helping" }), /p-good[^>]*>.*Helping/s);
  assert.match(v({ verdict: "hurting" }), /p-bad[^>]*>.*Hurting/s);
  assert.match(v({ verdict: "none" }), /p-warn[^>]*>.*No clear difference/s);
});

// @req PRAC-8
test("the So far box shows ranges only with a gain, and otherwise claims nothing", () => {
  const helping = renderPractices(data(), { canToggle: true });
  for (const t of ["$12.00–$18.00", "about 1.5–2.5 h", "fewer corrections", ">9<"]) assert.ok(helping.includes(t), t);
  assert.ok(!/Not enough data/.test(helping));
  const short = renderPractices(data([card({ gain: { usd: [1, 3], minutes: [20, 45], avoided: null } })]), {});
  assert.match(short, /\$1\.00–\$3\.00/);
  assert.match(short, /about 20–45 min/);
  assert.ok(!/fewer corrections/.test(short));
  const early = renderPractices(data([card({ gain: null, verdict: "early", nWith: 20, nWithout: 6 })]), {});
  assert.match(early, /Not enough data to claim a gain yet: 6 of 10 runs without it\. No savings are claimed\./);
  assert.ok(!/Saved<\/span>/.test(early));
});

// @req PRAC-8
test("the four shared outcome cells colour by which side is better and handle gaps", () => {
  const html = renderPractices(data(), {});
  assert.match(html, /Corrected after<\/span><i class="good">9%<\/i> <em>vs 21%/);
  assert.match(html, /Rework<\/span><i class="bad">14%<\/i> <em>vs 6%/);
  assert.match(html, /Cost \/ task<\/span><i class="">\$2\.10<\/i> <em>vs \$2\.10/);
  assert.match(html, /Duration<\/span><i class="">–<\/i> <em>vs 14 min/);
});

// @req PRAC-10
test("an off practice is dimmed and says its numbers are the last measured", () => {
  const off = renderPractices(data([card({ on: false })]), { canToggle: true });
  assert.match(off, /class="pr-card off"/);
  assert.match(off, /paused: last measured numbers/);
  assert.match(off, /aria-checked="false"[^>]*data-on="true"/);
  const on = renderPractices(data(), {});
  assert.ok(!/paused/.test(on) && !/pr-card off/.test(on));
});

// @req PRAC-8
test("SOLID with no score offers to score it, and shows a scoring state", () => {
  const solid = card({ id: "solid", needsScore: true, on: false, with: null, without: null, gain: null, weeks: [], tasks: [], reviewer: null, verdict: "none" });
  const html = renderPractices(data([solid]), { canToggle: true });
  assert.match(html, /Not scored yet/);
  assert.match(html, /sends diffs to Claude and spends tokens/);
  assert.match(html, /data-act="practice-score">Score SOLID now</);
  assert.match(html, /appears after the first scoring run/);
  assert.ok(!/pr-bars|pr-shared/.test(html));
  const busy = renderPractices(data([solid]), { canToggle: true, scoring: true });
  assert.match(busy, /data-act="practice-score" disabled>Scoring…</);
});

// @req PRAC-8
test("bars, the weekly trend and the Details table cope with empty and partial data", () => {
  const html = renderPractices(data(), {});
  assert.match(html, /<svg [^>]*role="img" aria-label="TDD: Tasks with a failing test first, with versus without, by week"/);
  assert.match(html, /<title>week of 2026-11-13 · with: 78%<\/title>/);
  assert.match(html, /width:100%/);
  assert.match(html, /Reviewer findings: 3 of 4 verdicts passed/);
  assert.match(html, /Rule: tests before code/);
  assert.match(html, /fix &lt;login&gt;/);
  assert.match(html, /class="num">80%</);
  assert.match(html, /class="num">–</);
  const bare = renderPractices(data([card({ weeks: [], tasks: [], rule: null, reviewer: null, with: null, without: null })]), {});
  assert.match(bare, /No measurements yet/);
  assert.match(bare, /weekly trend appears once there are numbers/);
  assert.match(bare, /No tasks measured yet/);
  assert.ok(!/Reviewer findings|Rule:/.test(bare));
  const one = renderPractices(data([card({ weeks: [week(0, 5, null)], with: 5, without: null })]), {});
  assert.ok(!/<polyline/.test(one), "one point draws a dot, not a line");
  assert.match(one, /<circle/);
  assert.match(one, /width:0%/);
  assert.match(renderPractices(data([card({ with: null, without: 4 })]), {}), /width:0%/);
  assert.match(renderPractices(data([card({ weeks: [week(0, null, null), week(1, null, null)] })]), {}), /weekly trend appears/);
});

// @req PRAC-8
test("values are formatted by unit", () => {
  assert.deepEqual([fmtPractice(77.6, "%"), fmtPractice(1.5, "$"), fmtPractice(19.4, "min"), fmtPractice(2.66, "n"), fmtPractice(80.4, "score"), fmtPractice(3, "other"), fmtPractice(null, "%")], ["78%", "$1.50", "19 min", "2.7", "80", "3.0", "–"]);
});

// @req PRAC-10
test("the Practices view follows Cost, asks its question and reads wit_practices and wit_router", () => {
  const keys = VIEWS.map((v: any) => v.key);
  assert.equal(keys[keys.indexOf("cost") + 1], "practices");
  const v = VIEWS.find((x: any) => x.key === "practices")!;
  assert.equal(v.label, "Practices");
  assert.equal(v.question, "Which working practices are on, and are they paying off?");
  assert.deepEqual(v.tools, ["wit_practices", "wit_router"]);
});

// @req PRAC-13
test("a collapsed card gives the gist, shows the switch, and says it can be expanded", () => {
  const html = renderPractices(data([card(), card({ id: "plan", verdict: "early", gain: null }), card({ id: "solid", needsScore: true, gain: null }), routerCard]), {
    canToggle: true,
    routerData: { would: { a: { all: 5 }, b: { all: 112 } }, real: { saved: 3 }, quality: { avg: 82 } },
    routerHtml: "<div>ROUTER BODY</div>",
  });
  assert.match(html, /aria-expanded="false" aria-controls="pr-body-tdd"/);
  assert.match(html, /<div class="pr-detail" id="pr-body-tdd" hidden>/);
  assert.match(html, /Show details ▾/);
  assert.match(html, /<div class="pr-gist"><span class="pill p-good"><span aria-hidden="true">✓<\/span> Helping<\/span><span class="pr-g"><span>With<\/span> <b>78%<\/b> <span>vs without<\/span> <b>31%<\/b><\/span><span class="pr-g"><span>Saved so far<\/span> <b>/);
  assert.match(html, /Too early \(10 of 10\)|Too early \(/);
  assert.match(html, /46 with · 12 without/);
  assert.match(html, /Not scored yet/);
  assert.match(html, /Would have saved<\/span> <b>\$112<\/b>[\s\S]*Really saved<\/span> <b>\$3\.00<\/b>[\s\S]*Reroute score<\/span> <b>82\/100/);
  assert.match(html, /role="switch" aria-checked="true" aria-label="TDD"/, "the switch stays on a collapsed card");
});

// @req PRAC-13
test("an expanded card shows its details and a way back, and a collapsed router waits for data or shows no score", () => {
  const html = renderPractices(data([card(), routerCard]), { canToggle: true, open: ["tdd", "router"], routerHtml: "<div>ROUTER BODY</div>" });
  assert.match(html, /aria-expanded="true" aria-controls="pr-body-tdd"/);
  assert.match(html, /<div class="pr-detail" id="pr-body-tdd">/);
  assert.match(html, /Hide details ▴/);
  assert.ok(!/pr-gist/.test(html), "the gist gives way to the details");
  const closed = (r: unknown) => renderPractices(data([routerCard]), { routerData: r });
  assert.match(closed(undefined), /Waiting for the first numbers/);
  assert.match(closed({ would: { a: { all: -4 }, b: { all: -4 } }, real: { saved: -1 }, quality: { avg: null } }), /<b>\$0<\/b>[\s\S]*Reroute score<\/span> <b>–<\/b>/);
  assert.match(renderPractices(data([routerCard]), { routerScenario: "a", routerData: { would: { a: { all: 7 }, b: { all: 99 } }, real: { saved: 0 }, quality: { avg: 1 } } }), /<b>\$7\.00<\/b>/);
});

// @req PRAC-14
test("one switch above the cards turns every practice on or off, and shows a half state when only some are on", () => {
  const sw = (cards: unknown[], state: object = { canToggle: true }) => renderPractices(data(cards), state);
  const on = sw([card(), card({ id: "plan" })]);
  assert.match(on, /role="switch" aria-checked="true" aria-label="All practices" data-act="practice-all" data-on="false">/);
  assert.match(on, /All 2 are on\. Switch off to pause every practice\./);
  const none = sw([card({ on: false }), card({ id: "plan", on: false })]);
  assert.match(none, /aria-checked="false" aria-label="All practices" data-act="practice-all" data-on="true">/);
  assert.match(none, /All 2 are off\. Switch on to turn every practice on\./);
  const some = sw([card(), card({ id: "plan", on: false })]);
  assert.match(some, /aria-checked="mixed" aria-label="All practices" data-act="practice-all" data-on="true">/);
  assert.match(some, /1 of 2 are on\. Switch on to turn the rest on\./);
  assert.match(sw([card()], {}), /data-act="practice-all" data-on="false" disabled>/);
  assert.ok(!/practice-all/.test(sw([])), "no cards, no master switch");
});
