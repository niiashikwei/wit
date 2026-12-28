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
  with: 78, without: 31, nWith: 46, nWithout: 12, sWith: 30, sWithout: 9, needed: 10, neededSessions: 8, typicalSessions: 16, holdoutEvery: 5, verdict: "helping", state: "helping", history: null,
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
const routerCard = { id: "router", label: "Model router", group: "Cost", responsibility: "Routes prompts.", rule: null, agent: "hook", on: true, state: "counterfactual" };
const history = (over: Record<string, unknown> = {}) => ({
  label: "since you switched it on", evidence: "weaker", at: T - 20 * 86_400_000, nBefore: 60, nSince: 36, sBefore: 30, sSince: 18, before: 12, since: 64, verdict: "helping",
  confounders: ["Before and after are different periods: anything else that changed in that time (models, the work itself, other tools) may explain some of the difference."], disagrees: false, ...over,
});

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
  assert.match(html, /role="switch" aria-checked="true" aria-label="TDD" aria-expanded="false" data-act="practice-toggle" data-id="tdd" data-on="false">/);
  assert.match(html, /<section class="pr-group" aria-labelledby="pr-g-Testing"><h2 id="pr-g-Testing">Testing<\/h2>/, "each group under an h2");
  assert.match(html, /<article class="pr-card" data-id="tdd" id="practice-tdd" tabindex="-1">/, "each card has the id Needs a look links to");
  assert.ok(!/disabled/.test(html.replace(/ROUTER BODY/, "")), "switches work when the page can toggle");
  const ro = renderPractices(data([card()]), { canToggle: false });
  assert.match(ro, /data-on="false" disabled>/);
});

// @req ROUTE-10
test("the Router card has the same switch as every practice, wired to the router toggle, with the router markup under it", () => {
  const html = renderPractices(data([routerCard]), { canToggle: true, routerHtml: `<div class="pwr"><button role="switch" data-act="router-toggle">Router on</button></div>` });
  assert.match(html, /<div class="pr-router"><div class="pwr">/);
  assert.match(html, /class="pr-sw" role="switch" aria-checked="true" aria-label="Model router" aria-expanded="false" data-act="router-toggle" data-id="router" data-on="false">/);
  assert.ok(!/practice-toggle/.test(html));
  const off = renderPractices(data([{ ...routerCard, on: false }]), { canToggle: false });
  assert.match(off, /pr-card off" data-id="router"/);
  assert.match(off, /aria-checked="false"[^>]*data-act="router-toggle"[^>]*data-on="true" disabled>/);
  assert.ok(!/with vs without/i.test(html));
  assert.match(renderPractices(data([routerCard]), {}), /<div class="pr-router"><\/div>/, "no router data yet");
});

// @req PRAC-8
test("verdicts: too early counts the sessions without it, helping, hurting, no clear difference", () => {
  const v = (over: Record<string, unknown>) => renderPractices(data([card({ gain: null, ...over })]), { canToggle: true });
  assert.match(v({ verdict: "early", state: "early", sWithout: 4 }), /Too early \(4 of 8 sessions without\)/);
  assert.match(v({ verdict: "helping" }), /p-good[^>]*>.*Helping/s);
  assert.match(v({ verdict: "hurting", state: "hurting" }), /p-bad[^>]*>.*Hurting/s);
  assert.match(v({ verdict: "none", state: "none" }), /p-warn[^>]*>.*No clear difference/s);
});

// @req PRAC-19
test("too early says why: the sessions and tasks it needs without it, what it has, that the holdout is on purpose, and what a typical effect needs", () => {
  const early = renderPractices(data([card({ gain: null, verdict: "early", state: "early", nWithout: 12, sWithout: 3 })]), { open: ["tdd"] });
  assert.match(early, /Needs 8 sessions without it; you have 3\. 1 session in 5 runs without it on purpose\./);
  assert.match(early, /A typical effect \(20 points\) needs about 16 sessions without it\./);
  assert.ok(!/tasks without it; you have/.test(early), "tasks enough: not mentioned");
  const fewTasks = renderPractices(data([card({ gain: null, verdict: "early", state: "early", nWithout: 6, sWithout: 9, nWith: 40, sWith: 30 })]), { open: ["tdd"] });
  assert.match(fewTasks, /Needs 10 tasks without it; you have 6\./);
  assert.ok(!/sessions without it; you have/.test(fewTasks), "sessions enough: not mentioned");
  assert.match(fewTasks, /Too early \(6 of 10 tasks without\)/, "the pill names what is short");
  assert.match(renderPractices(data([card({ verdict: "early", state: "early", gain: null, sWith: 2 })]), {}), /Too early \(2 of 8 sessions with\)/);
  assert.match(renderPractices(data([card({ verdict: "early", state: "early", gain: null, nWith: 4 })]), {}), /Too early \(4 of 10 tasks with\)/);
  assert.match(renderPractices(data([card({ verdict: "early", state: "early", gain: null })]), {}), /Too early<\/span>/, "nothing short by count: just too early");
  const fewWith = renderPractices(data([card({ gain: null, verdict: "early", state: "early", sWith: 2, nWith: 5 })]), { open: ["tdd"] });
  assert.match(fewWith, /Needs 8 sessions with it; you have 2\./);
  assert.match(fewWith, /Needs 10 tasks with it; you have 5\./);
  assert.match(early, /46 tasks in 30 sessions with · 12 tasks in 3 sessions without/, "the arm counts, sessions and tasks");
  assert.match(early, /Not enough data to claim a gain yet: no savings are claimed until the holdout has a verdict\./);
  const one = renderPractices(data([card({ gain: null, verdict: "early", state: "early", nWith: 1, sWith: 1, nWithout: 1, sWithout: 1, history: history({ nBefore: 1, sBefore: 1 }) })]), { open: ["tdd"] });
  assert.match(one, /1 task in 1 session with · 1 task in 1 session without/, "one is singular");
  assert.match(one, /\(1 task, 1 session\)/);
  assert.match(renderPractices(data([card({ gain: null, verdict: "early", state: "early", sWith: 1 })]), {}), /1 session with · 9 without/);
  const decided = renderPractices(data([card()]), { open: ["tdd"] });
  assert.match(decided, /Judged session by session: 30 sessions with it, 9 without\./);
});

// @req PRAC-19
test("before/after shows its result with its weaker-evidence label and the period confounder, and decides the gist when the holdout is too early", () => {
  const ba = card({ gain: null, verdict: "early", state: "before-after", sWithout: 2, history: history() });
  const open = renderPractices(data([ba]), { open: ["tdd"] });
  assert.match(open, /Since you switched it on/);
  assert.match(open, /weaker evidence than the holdout/);
  assert.match(open, /Before: <b>12%<\/b> \(60 tasks, 30 sessions\) · since: <b>64%<\/b> \(36 tasks, 18 sessions\)/);
  assert.match(open, /different periods/);
  assert.match(open, /p-good[^>]*>.*Helping since you switched it on/s);
  const gist = renderPractices(data([ba]), {});
  assert.match(gist, /pr-gist"><span class="pill p-good"><span aria-hidden="true">✓<\/span> Helping since you switched it on<\/span>/);
  assert.match(gist, /<span>Before<\/span> <b>12%<\/b> <span>vs since<\/span> <b>64%<\/b>/);
  const flagged = renderPractices(data([card({ verdict: "none", state: "none", history: history({ disagrees: true }) })]), { open: ["tdd"] });
  assert.match(flagged, /It disagrees with the holdout: the holdout's verdict \(No clear difference\) stands\./);
  const agrees = renderPractices(data([card({ history: history() })]), { open: ["tdd"] });
  assert.match(agrees, /It agrees with the holdout\./);
  const early = renderPractices(data([card({ verdict: "early", state: "early", gain: null, history: history({ verdict: "early", before: null, since: 70 }) })]), { open: ["tdd"] });
  assert.match(early, /Too early since you switched it on/);
  assert.match(early, /Before: <b>–<\/b>/);
  assert.ok(!/agrees|disagrees/.test(early), "nothing to agree with");
});

// @req PRAC-19
test("an off practice with nothing measured says how it would start; reviewer findings and the parallel unit are spelled out", () => {
  const off = renderPractices(data([card({ on: false, state: "off", verdict: "early", gain: null, nWith: 0, nWithout: 0, sWith: 0, sWithout: 0, with: null, without: null })]), { open: ["tdd"] });
  assert.match(off, /pill p-unknown[^>]*>.*Off</s);
  assert.match(off, /Off\. Switch it on to start measuring: 1 session in 5 will run without it on purpose, to compare against\./);
  assert.ok(!/Too early/.test(off));
  const rev = renderPractices(data([card()]), { open: ["tdd"] });
  assert.match(rev, /pr-reviewer">Reviewer \(practice-tests\): 3 of 4 verdicts passed/);
  const noRev = renderPractices(data([card({ reviewer: null })]), { open: ["tdd"] });
  assert.match(noRev, /pr-reviewer">Reviewer \(practice-tests\): no PRACTICE-VERDICT yet/);
  assert.ok(!/pr-reviewer/.test(renderPractices(data([card({ agent: null, reviewer: null })]), { open: ["tdd"] })), "a rule-only practice has no reviewer");
  const par = renderPractices(data([card({ id: "parallel", better: "lower", with: 55, without: 100 })]), { open: ["parallel"] });
  assert.match(par, /% is the agents' wall time as a share of their summed time: 100% one after another, 50% two side by side\. Lower is more parallel\./);
  assert.ok(!/wall time as a share/.test(rev));
});

// @req PRAC-17
test("the router card says it has no holdout: its numbers are a replay, not a with/without contrast", () => {
  const html = renderPractices(data([routerCard]), { open: ["router"], routerHtml: "<div>ROUTER BODY</div>" });
  assert.match(html, /No holdout: the router handles every prompt while it is on, so this card shows what each prompt would have cost under today's rules \(a replay\), not a with\/without contrast\./);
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
  const early = renderPractices(data([card({ gain: null, verdict: "early", state: "early", nWith: 20, nWithout: 6 })]), {});
  assert.match(early, /Not enough data to claim a gain yet: no savings are claimed until the holdout has a verdict\./);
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
  // Where nothing can be changed (a snapshot), no button: it says where scoring can run.
  const readOnly = renderPractices(data([solid]), { canToggle: false });
  assert.doesNotMatch(readOnly, /practice-score/);
  assert.match(readOnly, /Open the dashboard with wit serve to score it\./);
});

// @req PRAC-8
test("bars, the weekly trend and the Details table cope with empty and partial data", () => {
  const html = renderPractices(data(), {});
  assert.match(html, /<svg [^>]*role="img" aria-label="TDD: Tasks with a failing test first, with versus without, by week"/);
  assert.match(html, /<title>week of 2026-11-13 · with: 78%<\/title>/);
  assert.match(html, /width:100%/);
  assert.match(html, /Rule: tests before code/);
  assert.match(html, /fix &lt;login&gt;/);
  assert.match(html, /class="num">80%</);
  assert.match(html, /class="num">–</);
  const bare = renderPractices(data([card({ weeks: [], tasks: [], rule: null, reviewer: null, with: null, without: null })]), {});
  assert.match(bare, /No measurements yet/);
  assert.match(bare, /weekly trend appears once there are numbers/);
  assert.match(bare, /No tasks measured yet/);
  assert.ok(!/Rule:/.test(bare));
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
  assert.equal(v.question, "Are my practices and tools helping?");
  assert.deepEqual(v.tools, ["wit_practices", "wit_router", "wit_overview", "wit_tokens", "wit_model_fit", "wit_products", "wit_what_changed", "wit_resources", "wit_discover"], "Tools reads Discover for its candidates to remove (PRAC-39)");
});

// @req PRAC-13
test("a collapsed card gives the gist, shows the switch, and says it can be expanded", () => {
  const html = renderPractices(data([card(), card({ id: "plan", verdict: "early", state: "early", gain: null, sWithout: 3 }), card({ id: "solid", needsScore: true, state: "not-scored", gain: null }), routerCard]), {
    canToggle: true,
    routerData: { would: { a: { all: 5 }, b: { all: 112 } }, real: { saved: 3 }, quality: { avg: 82 } },
    routerHtml: "<div>ROUTER BODY</div>",
  });
  assert.match(html, /aria-expanded="false" aria-controls="pr-body-tdd"/);
  assert.match(html, /<div class="pr-detail" id="pr-body-tdd" hidden>/);
  assert.match(html, /Show details ▾/);
  assert.match(html, /<div class="pr-gist"><span class="pill p-good"><span aria-hidden="true">✓<\/span> Helping<\/span><span class="pr-g"><span>With<\/span> <b>78%<\/b> <span>vs without<\/span> <b>31%<\/b><\/span><span class="pr-g"><span>Saved so far<\/span> <b>/);
  assert.match(html, /Too early \(3 of 8 sessions without\)/);
  assert.match(html, /30 sessions with · 3 without/);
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
test("one button above the cards turns the practices that are off on, never a mixed switch; each card keeps its own", () => {
  const sw = (cards: unknown[], state: object = { canToggle: true }) => renderPractices(data(cards), state);
  const some = sw([card(), card({ id: "plan", on: false }), card({ id: "solid", on: false })]);
  assert.match(some, /<h2>All practices<\/h2><p class="meta">1 of 3 are on\.<\/p><\/div><button type="button" class="btn" data-act="practice-all" data-on="true">Turn the other 2 on<\/button>/);
  assert.ok(!/aria-checked="mixed"/.test(some), "no mixed-state switch");
  assert.match(sw([card()]), /All 1 practices are on\./);
  assert.ok(!/data-act="practice-all"/.test(sw([card()])), "nothing to turn on, no button");
  assert.match(sw([card({ on: false })], {}), /data-act="practice-all" data-on="true" disabled>Turn the other 1 on/);
  assert.ok(!/practice-all/.test(sw([])), "no cards, no button");
});

// @req PRAC-15
test("the SOLID card shows its free git layer: files per commit, new-file share, large-file growth and 30-day survival; no commits says so, never zeros", () => {
  const solid = (proxies: unknown) => card({ id: "solid", label: "SOLID design", group: "Design", agent: "practice-design", unit: "score", state: "not-scored", verdict: "early", needsScore: true, with: null, without: null, gain: null, weeks: [], tasks: [], proxies });
  const html = renderPractices(data([solid({ commits: 4, filesPerCommit: 1, newFileShare: 1, largeFileGrowth: 0.25, survivalAi: null, survivalOther: 0.9 })]), { open: ["solid"] });
  for (const t of ["From git, last 30 days (4 commits)", "1 source file per commit (median)", "100% of added lines in new files", "25% into files already 400+ lines", "Not redone within 30 days: AI –, others 90%"]) assert.ok(html.includes(t), t);
  const none = renderPractices(data([solid({ commits: 0, filesPerCommit: null, newFileShare: null, largeFileGrowth: null, survivalAi: null, survivalOther: null })]), { open: ["solid"] });
  assert.ok(none.includes("No commits in the last 30 days, so no git signals yet."));
  assert.ok(!none.includes("0% of added lines"));
  assert.ok(!renderPractices(data([card({ proxies: null })]), { open: ["tdd"] }).includes("From git"), "only SOLID carries the git layer");
  const two = renderPractices(data([solid({ commits: 3, filesPerCommit: 2.5, newFileShare: 0, largeFileGrowth: 0, survivalAi: 0.5, survivalOther: null })]), { open: ["solid"] });
  assert.ok(two.includes("2.5 source files per commit (median)") && two.includes("AI 50%, others –"));
});

const runs = (over: Record<string, unknown> = {}) => ({ nWith: 14, nWithout: 11, prompted: 3, with: 92, without: 40, verdict: "helping", ...over });
const early = { verdict: "early", state: "early", gain: null, sWithout: 0, nWithout: 0, verdictBy: null };

// @req PRAC-37 PRAC-34
test("a card measured on sessions and subagent runs shows both units, each with its own verdict, and counts the prompted runs and the tasks left out as mixed", () => {
  const both = renderPractices(data([card({ runs: runs(), verdictBy: "sessions" })]), {});
  assert.match(both, /Your sessions: 46 tasks in 30 sessions with · 12 tasks in 9 sessions without · Helping/);
  assert.match(both, /Subagent runs: 14 with · 11 without · Helping\. 3 left out of without: their delegation prompt already asked for it\./);
  assert.match(both, /p-good"><span aria-hidden="true">[^<]*<\/span> Helping · your sessions</, "the pill names the unit of its verdict");
  const one = renderPractices(data([card({ runs: runs({ nWith: 1, nWithout: 1, prompted: 0, verdict: "early" }), verdictBy: "sessions" })]), {});
  assert.match(one, /Subagent runs: 1 with · 1 without · Too early\.</, "nothing prompted: no exclusion line");
  assert.ok(!/left out of your sessions/.test(both), "no mixed task: no line for it");
  const mixed = renderPractices(data([card({ runs: runs(), mixed: 2, verdictBy: "sessions" })]), {});
  assert.match(mixed, /Your sessions: 46 tasks in 30 sessions with · 12 tasks in 9 sessions without · Helping\. 2 tasks left out of your sessions: each delegated a subagent run on the other arm, so its work was done both with the rule and without it\.</);
  assert.match(renderPractices(data([card({ runs: runs(), mixed: 1, verdictBy: "sessions" })]), {}), /Helping\. 1 task left out of your sessions: each delegated/);
  const plain = renderPractices(data([card()]), {});
  assert.ok(!/Your sessions:|Subagent runs:/.test(plain), "a card without runs keeps its one line");
  assert.match(plain, /p-good"><span aria-hidden="true">[^<]*<\/span> Helping</);
});

// @req PRAC-37
test("the pill shows the first verdict reached: the subagent runs' while the sessions are still too early", () => {
  const html = renderPractices(data([card({ ...early, state: "helping", verdictBy: "runs", runs: runs() })]), {});
  assert.match(html, /p-good"><span aria-hidden="true">[^<]*<\/span> Helping · subagent runs</);
  assert.match(html, /Judged run by run: 14 subagent runs with it, 11 without\. Your sessions are still too early: needs 8 sessions without it; you have 0\./);
  assert.ok(!/Saved so far/.test(html), "no gain is claimed from runs");
  const enough = renderPractices(data([card({ verdict: "early", state: "helping", gain: null, verdictBy: "runs", runs: runs() })]), {});
  assert.match(enough, /Your sessions are still too early\.</, "enough sessions by count, no verdict yet: nothing to name as short");
  const hurt = renderPractices(data([card({ ...early, state: "hurting", verdictBy: "runs", runs: runs({ verdict: "hurting" }) })]), {});
  assert.match(hurt, /p-bad"><span aria-hidden="true">[^<]*<\/span> Hurting · subagent runs</);
  const none = renderPractices(data([card({ ...early, runs: runs({ verdict: "early" }) })]), {});
  assert.match(none, /Too early \(0 of 8 sessions without\)/, "neither has a verdict: the sessions' shortfall");
});

// @req PRAC-34 PRAC-37
test("plan, mockup and parallel say they are measured on sessions only", () => {
  const html = renderPractices(data([card({ id: "plan", group: "Process", agent: null, sessionOnly: true })]), {});
  assert.match(html, /Measured on your sessions only: this practice is about how the main thread works with its subagents, so a subagent run is not a unit\./);
  assert.ok(!/sessions only/.test(renderPractices(data([card()]), {})));
});

// @req PRAC-36
test("a card says when the project's CLAUDE.md already asks for its practice", () => {
  const html = renderPractices(data([card({ claudeMd: true })]), {});
  assert.match(html, /Your CLAUDE\.md asks for this too, and it reaches every session and most subagents whichever arm they are in: the holdout measures Wit's rule on top of CLAUDE\.md\./);
  assert.ok(!/CLAUDE\.md/.test(renderPractices(data([card()]), {})));
  assert.match(renderPractices(data([card({ ...early, claudeMd: true })]), {}), /on top of CLAUDE\.md/, "too early says it too");
});
