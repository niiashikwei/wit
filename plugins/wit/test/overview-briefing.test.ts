// Overview's page (OVER-1, slice 2): wit_briefing rendered as is, in Classic, Samsara and Matrix (the
// three designs left from 2.12). The headline, the since-you-looked line, Classic's Ask the briefing,
// the top 5 cards with their value block and Details, Also flagged, All of it with its tab filter, the
// tab index with its #n links and not-ranked reasons, Right now collapsed, the four key numbers, the
// honest states; links to where each item's evidence is and where to act; Matrix's L1 and Next and
// Samsara's hub read the same answer.
import assert from "node:assert/strict";
import { test } from "node:test";
import {
  BRIEF_AWAY_MS, BRIEF_LOOK, BRIEF_TRY, briefAll, briefAskBlock, briefCard, briefCriticalSub, briefFlagged, briefFlaggedSub, briefHeadline, briefHealthHref, briefHealthSub, briefHref, briefIndex, briefKeep,
  briefLookKey, briefPageLabel, briefRightNow, briefSeenKey, briefSeenNext, briefSeenRecord, briefSince, briefSinceLine, briefTarget, briefValue, briefValueSub, briefWhen,
  renderBriefing, statusDot,
} from "../web/src/briefing.js";
import { briefAsk } from "../web/src/briefing-ask.js";
import { MATRIX_BRIEF, matrixMainframePanel, matrixTrace } from "../web/src/paradigms/matrix.js";
import { SAM_BRIEF } from "../web/src/paradigms/samsara.js";
import { paradigmOf, presentView } from "../web/src/paradigms/index.js";
import { viewModel } from "../web/src/paradigms/model.js";
import { headline, keyNumbers, numberTile, parseHash, renderSummary, summaryParts, toHash, VIEWS } from "../web/src/nav.js";
import { DATA, DEFS, NOW, switchedBriefing } from "./helpers/paradigmFixture.ts";

const B = DATA.wit_briefing;
const clone = () => JSON.parse(JSON.stringify(B));
const has = (html: string | undefined, ...parts: string[]) => { for (const p of parts) assert.ok(html!.includes(p), `expected ${JSON.stringify(p)} in ${html!.slice(0, 300)}…`); };
const ctx = (over: Record<string, unknown> = {}) => ({ look: BRIEF_LOOK, open: [], tab: null, all: false, rightNow: false, canApply: true, actions: DATA.wit_actions, status: DATA.wit_status, now: NOW, ...over });

// @req OVER-1 UX-2
test("statusDot is one shape set for bands: a ticked circle, a diamond, a triangle and a dashed ring, each named in words", () => {
  const good = statusDot("good");
  has(good, '<svg class="sd sd-good" role="img" aria-label="Good"', "<circle", "<path");
  has(statusDot("warn"), 'class="sd sd-warn"', 'aria-label="Needs a look"', 'd="M7 .9 13.1 7 7 13.1 .9 7Z"');
  has(statusDot("bad"), 'class="sd sd-bad"', 'aria-label="Needs attention"', 'd="M7 1.2 13.2 12.6H.8Z"');
  has(statusDot("none"), 'class="sd sd-none"', 'aria-label="No band"', "stroke-dasharray");
  assert.equal(statusDot(null), statusDot("none"));
  has(statusDot("bad", "Critical"), 'aria-label="Critical"');
  assert.equal(statusDot("good", "", true).includes('aria-hidden="true"'), true, "decorative beside its word");
});

// @req OVER-1
test("a briefing page is a link to today's page: Code › Delivery is Flow, Practices' and Improvements' Views are their own, with its metric and item", () => {
  const p = (view: string, pic: string | null = null, metric: string | null = null, item: string | null = null) => ({ view, pic, metric, item });
  assert.equal(briefHref(p("code", "delivery", "ci.runs", "ci")), "#code?metric=ci.runs&item=ci&pic=delivery", "Code › Delivery is a page of its own now (FLOW-14)");
  assert.equal(briefHref(p("code", "map", "code.changeRisk", "billing/webhooks.ts")), "#code?metric=code.changeRisk&item=billing%2Fwebhooks.ts");
  assert.equal(briefHref(p("code", "tests", "tests.failingShare")), "#code?metric=tests.failingShare&pic=tests");
  assert.equal(briefHref(p("code", "history", null, "a.ts")), "#code?item=a.ts");
  assert.equal(briefHref(p("practices", "tools")), "#practices?pic=tools");
  assert.equal(briefHref(p("practices", "cards")), "#practices");
  assert.equal(briefHref(p("improvements", "next", null, "ci-e2e")), "#improvements?item=ci-e2e");
  assert.equal(briefHref(p("improvements", "next", null, "try:mcp:context7")), "#improvements?item=try%3Amcp%3Acontext7", "Discover's recommendations are on Improvements › Next (slice 5)");
  assert.equal(briefHref(p("improvements", "trials", null, "1")), "#improvements?item=1&pic=trials");
  assert.equal(briefHref(p("improvements", "guardrails", "guardrails.ok")), "#improvements?metric=guardrails.ok&pic=guardrails");
  assert.equal(briefHref(p("cost", null, "cost.estimated")), "#cost?metric=cost.estimated");
  assert.equal(briefHref(p("overview", null, "status.waiting", "s1")), "#overview?metric=status.waiting&item=s1");
  assert.equal(briefPageLabel(p("code", "delivery")), "Code › Delivery");
  assert.equal(briefPageLabel(p("practices", "tools")), "Practices › Tools");
  assert.equal(briefPageLabel(p("cost")), "Cost");
  assert.equal(briefPageLabel(p("improvements", "odd")), "Improvements", "an unknown View is the tab alone");
});

// @req OVER-1 UI-11
test("an item in the link: #overview?item=<id> is kept on every view, by shape only", () => {
  assert.equal(parseHash("#overview?item=ci-main%3Aci").item, "ci-main:ci");
  assert.equal(parseHash("#overview").item, null);
  assert.equal(parseHash(`#overview?item=${"a".repeat(201)}`).item, null, "too long");
  assert.equal(parseHash("#overview?item=a%00b").item, null, "a control character");
  assert.equal(toHash({ view: "overview", item: "ci-main:ci" }), "#overview?item=ci-main%3Aci");
  assert.equal(toHash(parseHash("#improvements?item=ci-e2e")), "#improvements?item=ci-e2e");
});

// @req OVER-1
test("the headline: who needs you now and the biggest win, with its assumption named; calm and empty say so", () => {
  assert.equal(briefHeadline(B), "2 need you now; the biggest win is “Shorten the e2e stage of CI” (≈$267/month expected, if you wait on each run).");
  const one = clone();
  one.totals.critical = 1;
  one.items = one.items.slice(1);
  assert.match(briefHeadline(one)!, /^1 needs you now; the biggest win/);
  const calm = clone();
  calm.totals.critical = 0;
  calm.items = calm.items.filter((x: any) => x.tier === 2);
  assert.equal(briefHeadline(calm), "Nothing needs you now; the biggest win is “Shorten the e2e stage of CI” (≈$267/month expected, if you wait on each run).");
  const tokens = clone();
  tokens.items = tokens.items.filter((x: any) => x.source !== "improvements");
  assert.equal(briefHeadline(tokens), "2 need you now; the biggest win is “Run x on Haiku” (≈$68/month expected).");
  const unpriced = clone();
  unpriced.items = unpriced.items.filter((x: any) => x.tier === 1 || x.unpriced);
  assert.equal(briefHeadline(unpriced), "2 need you now; nothing else has a dollar value yet.");
  assert.equal(briefHeadline({ ...clone(), totals: { ...B.totals, critical: 0 }, items: [] }), "Nothing needs you now, and nothing is ranked yet.");
  assert.equal(briefHeadline(undefined), null);
});

// @req OVER-1
test("since you looked: nothing on a first look; new, resolved, a tier change and a move of 25% or more after 30 minutes away", () => {
  const at = NOW - 2 * 3_600_000;
  const rec = briefSeenRecord(B, at);
  assert.equal(rec.at, at);
  assert.deepEqual(rec.items["ci-e2e"], [2, 267, "Shorten the e2e stage of CI"]);
  assert.deepEqual(rec.items["waiting:billing-retries"], [1, null, "A session waits on you: billing retries"]);
  const long = clone();
  long.items[2].title = "x".repeat(120);
  assert.equal(briefSeenRecord(long, at).items["ci-e2e"][2].length, 80, "a title is kept to 80 characters");
  assert.equal(briefSince(B, null, NOW), null, "no record: nothing to compare");
  assert.equal(briefSince(undefined, rec, NOW), null);
  const same = briefSince(B, rec, NOW)!;
  assert.deepEqual([same.at, same.added, same.resolved, same.changed], [at, [], [], []]);
  const before = { at, items: { ...rec.items } as Record<string, unknown[]> };
  delete before.items["waiting:billing-retries"];
  before.items["old"] = [2, 40, "Make session-start.sh faster"];
  before.items["ci-e2e"] = [2, 200, "Shorten the e2e stage of CI"];
  before.items["slow-hook-coverage-gate.sh"] = [2, 120, "Make coverage-gate.sh faster"];
  before.items["ci-main:ci"] = [2, 10, "ci on main fails: the integration job"];
  const d = briefSince(B, before, NOW)!;
  assert.deepEqual(d.added.map((x: any) => x.id), ["waiting:billing-retries"]);
  assert.deepEqual(d.resolved, ["Make session-start.sh faster"]);
  assert.deepEqual(d.changed.map((c: any) => [c.item.id, c.why]), [["ci-main:ci", "now critical"], ["ci-e2e", "≈$200 → ≈$267"]], "coverage-gate's 8% move is left out");
  const line = briefSinceLine(d);
  has(line, '<p class="brief-since" id="brief-since">', `Since you looked ${briefWhen(at, NOW)}:`, 'new <a class="brief-ref" href="#overview?item=waiting%3Abilling-retries">#1<span class="sr">: A session waits on you: billing retries</span></a> A session waits on you: billing retries', "#2", "now critical", "resolved: “Make session-start.sh faster”");
  assert.doesNotMatch(line, /aria-live/);
  assert.equal(briefSinceLine(same), `<p class="brief-since" id="brief-since">Nothing new since you looked ${briefWhen(at, NOW)}.</p>`);
  assert.equal(briefSinceLine(null), "");
  // A record moves on only after more than 30 minutes away.
  assert.equal(briefSeenNext(null, B, NOW)!.at, NOW, "the first look is saved");
  assert.equal(briefSeenNext(rec, B, at + BRIEF_AWAY_MS), null, "30 minutes is not away");
  assert.equal(briefSeenNext(rec, B, at + BRIEF_AWAY_MS + 1)!.at, at + BRIEF_AWAY_MS + 1);
  assert.equal(briefSeenNext(rec, undefined, NOW), null);
  assert.equal(briefSeenKey("/w/acme", "30d"), "wit-brief-seen:/w/acme:30d");
  assert.equal(briefSeenKey(null, "7d"), "wit-brief-seen::7d");
  // Just after a range change the briefing in memory is still the old range's: its look is neither read nor saved under the new range's key.
  assert.equal(briefLookKey(B, "/w/acme", "7d"), "wit-brief-seen:/w/acme:7d");
  assert.equal(briefLookKey(B, "/w/acme", "30d"), null, "the 7d briefing isn't the 30d look");
  assert.equal(briefLookKey(undefined, null, "7d"), null);
});

// @req OVER-1
test("when you looked, as a person says it: today, yesterday, else the date", () => {
  const day = (d: number, h: number, m: number) => new Date(2026, 11, d, h, m).getTime();
  assert.equal(briefWhen(day(22, 18, 40), day(22, 22, 14)), "today 18:40");
  assert.equal(briefWhen(day(21, 18, 40), day(22, 9, 5)), "yesterday 18:40");
  assert.equal(briefWhen(day(19, 8, 3), day(22, 9, 5)), "19 Dec 08:03");
});

// @req OVER-1
test("a card's value block: a critical item's impact (inferred named), the expected value with worth, how sure, effort and undo, or why it isn't priced", () => {
  const [wait, ci, e2e, hook, act, hot, , , tryIt, remove, points] = B.items;
  has(briefValue(wait, B), "Waiting 14 min on you; it can't go on until you answer.");
  assert.doesNotMatch(briefValue(wait, B), /inferred/);
  const c = briefValue(ci, B);
  has(c, "Main has failed CI for 2 h; a release now would ship a failing build.", '<span class="bv-inf">inferred, not measured</span>');
  has(briefValue(e2e, B), '<span class="bv-ev">≈$267</span>', "a month, expected", "your time, if you wait on each run", "worth $534 if it works", "odds unknown, counted as 50%", '<span class="sr">Effort and undo: </span>up to a day · revert the CI config');
  has(briefValue(hook, B), "your time", "worth $260 if it works");
  assert.doesNotMatch(briefValue(hook, B), /if you wait/);
  has(briefValue(act, B), "a month, expected · tokens", "worth $69–$121 if it works (unweighted)", "72% sure", "a minute · undo any time (Apply's own undo)");
  has(briefValue(hot, B), "Not priced", "no dollar estimate yet", statusDot("bad", "", true), "Needs attention");
  has(briefValue(tryIt, B), "Value unknown until trialled", "70% sure", "up to an hour · remove one MCP entry");
  has(briefValue(remove, B), "Not priced: removals aren't valued yet", "odds unknown, counted as 50%");
  has(briefValue(points, B), "Points, not dollars", "60% sure");
  const ready = { ...points, id: "trial:1", source: "trials", confidence: null, confidenceSource: null, effort: null, undo: null, noPriceWhy: "Verdict ready: keep or revert" };
  has(briefValue(ready, B), "Verdict ready", "keep or revert");
  const set = { ...clone(), rate: { usdPerHour: 120, isDefault: false } };
  assert.doesNotMatch(briefValue(e2e, set), /default/);
  has(briefValue(e2e, B), "at $100/h, the default");
});

// @req OVER-1 ACT-12
test("a card: its h3 starts with its rank (and Critical), then why, value, chips and actions; Open, Evidence and Details name their card; Apply… on an action", () => {
  const c = briefCard(B.items[1], 1, B, ctx());
  has(c, '<li class="brief-card brief-t1" id="card-ci-main:ci" tabindex="-1">', '<h3 id="bt-ci-main:ci"><span class="sr">2. Critical: </span>ci on main fails: the integration job</h3>', '<span class="brief-crit" aria-hidden="true">', "from Code › Delivery",
    '<a class="brief-open" href="#improvements?item=ci-e2e"'.replace("improvements?item=ci-e2e", "code?metric=ci.runs&amp;item=ci&amp;pic=delivery"), 'aria-describedby="bt-ci-main:ci"', 'aria-controls="why-ci-main:ci"', 'aria-expanded="false"', 'data-act="brief-details" data-id="ci-main:ci"');
  assert.ok(c.indexOf("<h3") < c.indexOf('class="brief-say"') && c.indexOf('class="brief-say"') < c.indexOf('class="brief-value') && c.indexOf('class="brief-value') < c.indexOf('class="brief-chips"') && c.indexOf('class="brief-chips"') < c.indexOf('class="brief-acts"'), "DOM order: heading, why, value, chips, actions");
  const e = briefCard(B.items[2], 2, B, ctx());
  has(e, '<span class="sr">3. </span>Shorten the e2e stage of CI', "Open Improvements › Next", "Evidence: Code › Delivery");
  assert.doesNotMatch(e, /brief-crit/);
  const a = briefCard(B.items[4], 4, B, ctx());
  has(a, 'data-act="action-apply" data-id="agent-model-x"', "Apply…");
  assert.doesNotMatch(briefCard(B.items[4], 4, B, ctx({ canApply: false })), /data-act="action-apply"/);
  assert.doesNotMatch(briefCard(B.items[4], 4, B, ctx({ actions: undefined })), /action-apply|<code>wit apply/, "no action read yet: no button");
  // Details open: the evidence, how to do it and undo it, and how it was ranked, inside the card.
  const open = briefCard(B.items[4], 4, B, ctx({ open: ["agent-model-x"] }));
  has(open, 'aria-expanded="true"', '<div class="brief-why" id="why-agent-model-x">', "Evidence", "It only reads files.", "$16–$28/week × 4.33", "How to do it, and how to undo it", "Apply… in Improvements › Next", "Undo: undo any time", "How this was ranked", "#5 by expected value", "Basis", "Rate", "$100/h, the default", 'data-act="action-dismiss" data-id="agent-model-x"');
  assert.ok(open.indexOf('id="why-agent-model-x"') < open.indexOf("</li>"), "inside its card");
  const crit = briefCard(B.items[0], 0, B, ctx({ open: ["waiting:billing-retries"] }));
  has(crit, "Critical, rule 1 of 5", "Answer the session (billing retries)");
  assert.doesNotMatch(crit, /Dismiss|Basis/);
  // A flag's card: its band mark.
  has(briefCard(B.items[5], 5, B, ctx()), statusDot("bad", "", true));
});

// @req OVER-1
test("Also flagged: the briefing's flagged ids as compact cards (h2, then h3s), each with its band mark, one line, its rank and Open", () => {
  const f = briefFlagged(B, ctx());
  has(f, '<section class="brief-flagged" id="also-flagged" aria-labelledby="af-h"><h2 id="af-h">Also flagged, not priced</h2>', '<li id="flag-hotspot:billing/webhooks.ts" tabindex="-1">', '<span class="sr">6. </span>billing/webhooks.ts is the riskiest file to change', "CRAP 48", "#6 · Needs attention · from Code › Map", 'aria-describedby="fl-hotspot:billing/webhooks.ts"');
  assert.deepEqual([...f.matchAll(/<li id="flag-([^"]+)"/g)].map((m) => m[1]), B.flagged);
  assert.equal(briefFlagged({ ...clone(), flagged: [] }, ctx()), "");
  assert.equal(briefFlagged({ ...clone(), flagged: ["gone"] }, ctx()), "", "an id the answer doesn't hold is skipped");
});

// @req OVER-1
test("the Keep is apart: already earning, in tokens, with its grade; never counted", () => {
  has(briefKeep(B), '<p class="brief-keep">', "Keep", "Already earning ≈$40 a month in tokens: Keep the context7 MCP", "B · weaker evidence (before vs since)", "not a change, so it isn't counted in the value a month");
  has(briefKeep({ ...clone(), keep: { ...B.keep, expectedUsdMonth: -3 } }), "Already earning: Keep the context7 MCP (no saving in dollars measured yet)");
  assert.equal(briefKeep({ ...clone(), keep: null }), "");
});

// @req OVER-1
test("All of it: every item a row (always in the DOM), the Keep apart, a filter by the tab the evidence is on with per-tab counts", () => {
  const all = briefAll(B, ctx());
  has(all, '<details class="brief-all" id="all-of-it" data-brief="all">', "11 items ranked", "Code 4", "Practices 3", '<button type="button" class="brief-f" data-act="brief-tab" data-tab="" aria-pressed="true">All 11</button>', 'data-tab="Code" aria-pressed="false">Code 4</button>', '<tr id="brief-keep:mcp:context7"');
  assert.deepEqual([...all.matchAll(/<tr id="brief-([^"]+)"/g)].map((m) => m[1]), [...B.items.map((x: any) => x.id), B.keep.id]);
  assert.doesNotMatch(all, /<details[^>]* open/, "closed by default");
  const code = briefAll(B, ctx({ all: true, tab: "Code" }));
  has(code, 'id="all-of-it" data-brief="all" open>', 'data-tab="Code" aria-pressed="true"');
  assert.equal([...code.matchAll(/<tr id="brief-[^"]+" tabindex="-1">/g)].length, 4, "Code's rows shown");
  assert.equal([...code.matchAll(/<tr id="brief-[^"]+" tabindex="-1" hidden>/g)].length, 8, "the rest and the Keep hidden, not removed");
  has(code, '<tr id="brief-keep:mcp:context7" tabindex="-1" hidden>');
  has(all, '<a href="#code?metric=ci.runs&amp;item=ci&amp;pic=delivery">ci on main fails: the integration job</a>', "critical: ranks first", "≈$267", "worth $534 if it works · odds unknown, counted as 50%");
});

// @req OVER-1
test("the tab index: a mark and a headline per tab, #n links in rank order to the card, flag or row, each naming its item, and what it can't rank", () => {
  const ix = briefIndex(B, ctx());
  has(ix, '<section class="brief-index" id="brief-index" aria-labelledby="ix-h"><h2 id="ix-h">Every tab, in a line</h2>', '<a class="brief-tab" href="#code">Code</a>',
    'In the briefing: <a class="brief-ref" href="#overview?item=ci-main%3Aci">#2<span class="sr">: ci on main fails: the integration job</span></a> · <a class="brief-ref" href="#overview?item=ci-e2e">#3',
    '<span class="brief-why-not">not ranked: <a href="#improvements?item=1&amp;pic=trials">context7 MCP: day 4 of 14</a></span>');
  assert.equal([...ix.matchAll(/<li /g)].length, 6);
  const calm = clone();
  calm.tabs[2] = { ...calm.tabs[2], band: null, ids: [], line: "Nothing in the briefing" };
  has(briefIndex(calm, ctx()), statusDot("good", "Nothing to act on"));
  has(briefIndex(B, ctx({ look: MATRIX_BRIEF })), ">L1 · each terminal, read from the briefing</h2>");
  has(briefIndex(B, ctx({ look: undefined })), ">Every tab, in a line</h2>");
  // Samsara: the hub and its realms, then the next turn (Improvements), in one index.
  const sam = briefIndex(B, ctx({ look: SAM_BRIEF }));
  has(sam, ">The hub and the realms, a line each</h2>", '<h3 id="ix-next">The next turn</h3>');
  assert.equal([...sam.matchAll(/<li /g)].length, 6, "every tab once");
  assert.ok(sam.indexOf('href="#improvements">Improvements') > sam.indexOf("ix-next"), "Improvements is the next turn");
  assert.equal(briefTarget(B, "ci-e2e"), "card");
  assert.equal(briefTarget(B, "cost.estimated"), "flag");
  assert.equal(briefTarget(B, "success-check"), "brief");
  assert.equal(briefTarget(B, "nope"), null);
  assert.equal(briefTarget(undefined, "x"), null);
});

// @req OVER-1 FLOW-4
test("Right now is collapsed: its line keeps the waiting count only when card #1 isn't the waiting item; open, it shows the status", () => {
  const status = { waiting: [{ kind: "question", since: NOW - 60_000, session: "s", title: "t", text: "q?" }], inFlight: [{ kind: "agent", label: "a", startedAt: NOW - 1000 }], sessions: [{ state: "working", session: "s", lastAt: NOW }], recent: [{ status: "completed", kind: "bash", at: NOW - 5000 }, { status: "failed", kind: "bash", at: NOW - 5000 }], updates: [] };
  const r = briefRightNow(status, B, ctx());
  has(r, '<details class="brief-now" id="rightnow" data-brief="rightnow">', "Right now", "1 running · 2 finished lately, 1 failed");
  assert.doesNotMatch(r.slice(0, r.indexOf("</summary>")), /waiting/, "card #1 is the waiting item: the line leaves it out");
  assert.doesNotMatch(r, /data-brief="rightnow" open/, "collapsed");
  const late = clone();
  late.items = late.items.slice(1);
  has(briefRightNow(status, late, ctx()), "1 waiting · 1 running");
  const open = briefRightNow(status, B, ctx({ rightNow: true }));
  has(open, "data-brief=\"rightnow\" open>", "Waiting on you");
  has(briefRightNow(undefined, B, ctx()), "Not read yet");
});

// @req OVER-1 DEF-8
test("the key numbers' subtitles: the critical items by rule, the flagged by tab, the value a month split by basis, the worst stage linked to its item", () => {
  assert.equal(briefCriticalSub(B), "1 waiting · 1 failing on main");
  assert.equal(briefCriticalSub({ ...clone(), totals: { ...B.totals, critical: 0 }, items: [] }), "none of the 5 critical rules applies");
  assert.equal(briefFlaggedSub(B), "Code 2 · Cost 1 · of 6 not priced");
  assert.equal(briefFlaggedSub({ ...clone(), flagged: [] }), "none below the cards · of 6 not priced");
  assert.equal(briefValueSub(B), "$397 of your time ($267 if you wait on CI; odds unknown) + $68 of tokens (72% sure)");
  const time = clone();
  time.items = time.items.filter((x: any) => x.source !== "actions");
  time.totals = { ...time.totals, tokenUsd: 0, timeUsd: 397 };
  assert.equal(briefValueSub(time), "$397 of your time ($267 if you wait on CI; odds unknown)");
  assert.equal(briefValueSub({ ...clone(), totals: { ...B.totals, timeUsd: 0, tokenUsd: 0, expectedUsdMonth: 0 } }), "nothing priced yet");
  const health = { score: 62, stages: [{ key: "plan", label: "Plan", status: "good" }, { key: "build", label: "Build & CI", status: "bad" }] };
  assert.equal(briefHealthSub(health, B), "Worst stage: Build & CI, CI failing on main → #2", "the item that makes it bad");
  const own = { ...clone(), items: [...clone().items, { ...B.items[1], id: "health:build", rule: "health", rank: 12 }], stages: [{ ...B.stages[0], item: "health:build", why: null }] };
  assert.equal(briefHealthSub(health, own), "Worst stage: Build & CI → #12");
  assert.equal(briefHealthSub({ ...health, stages: [{ key: "test", label: "Test", status: "warn" }] }, B), "Worst stage: Test");
  const tests = { ...clone(), items: [...clone().items, { ...B.items[1], id: "tests-main", rank: 3 }], stages: [{ key: "test", status: "bad", page: B.stages[1].page, item: "tests-main", why: "tests failing on main" }] };
  assert.equal(briefHealthSub({ ...health, stages: [{ key: "test", label: "Test", status: "bad" }] }, tests), "Worst stage: Test, tests failing on main → #3");
  // The subtitle links to that item on Overview, else through the stage's page (as today's tabs hold it).
  assert.equal(briefHealthHref(health, B), "#overview?item=ci-main%3Aci");
  assert.equal(briefHealthHref({ ...health, stages: [{ key: "test", label: "Test", status: "warn" }] }, B), "#code?pic=tests");
  assert.equal(briefHealthHref({ ...health, stages: [{ key: "ai", label: "AI efficiency", status: "bad" }] }, B), "#cost");
  assert.equal(briefHealthHref({ ...health, stages: [{ key: "odd", label: "Odd", status: "bad" }] }, B), null, "a stage the briefing doesn't send");
  assert.equal(briefHealthHref(health, undefined), null, "the briefing not read yet");
  assert.equal(briefHealthHref({ score: 100, stages: [] }, B), null);
  assert.equal(briefHealthHref(undefined, B), null);
  assert.equal(briefHealthSub({ score: 100, stages: [{ key: "plan", label: "Plan", status: "good" }] }, B), "Every stage good");
  assert.equal(briefHealthSub(undefined, B), null);
});

// @req OVER-1 DEF-8
test("of two switches the page counts the one the briefing counts: the subtitle, Why? and the Ask agree with the total, and the other's card and row say it isn't in it", () => {
  const b = switchedBriefing();
  const [gemini, codex] = ["switch:gemini", "switch:codex"].map((id) => b.items.find((x: any) => x.id === id));
  // How sure is the counted ones': Explore's 72%, not a switch left out.
  codex.confidence = 0.2;
  assert.equal(briefValueSub(b), "$397 of your time ($267 if you wait on CI; odds unknown) + $140 of tokens (72% sure)");
  const note = "Instead of #5, so not in the total";
  has(briefCard(codex, 6, b, ctx()), "≈$63</span> a month, expected · tokens", `<p class="bv-sub">${note}</p>`);
  assert.doesNotMatch(briefCard(gemini, 4, b, ctx()), /not in the total/);
  const all = briefAll(b, ctx());
  has(all.slice(all.indexOf('id="brief-switch:codex"')).split("</tr>")[0], `≈$63<div class="meta">worth $70 if it works · 20% sure</div><div class="meta">${note}</div>`);
  assert.equal(all.split(note).length, 2, "that row alone");
  const why = renderSummary("overview", { ...DATA, wit_briefing: b }, DEFS, { metric: "briefing.valueUsdMonth" });
  const chart = why.slice(why.indexOf('<div class="why-chart">')).split("</div>")[0]!;
  has(chart, "#5</a> Move more work to Gemini CLI");
  assert.doesNotMatch(chart, /Codex CLI/, "what makes the number leaves out what isn't in it");
  const worth = briefAsk("what is it worth?", b, DEFS)!.answer;
  has(worth, "≈$537 a month expected from 4 priced changes: $397 of your time", "#7</a>: Instead of #5, so not in the total.");
  assert.doesNotMatch(briefAsk("what is it worth?", B, DEFS)!.answer, /Instead of/);
});

// @req OVER-1 ACT-12 DEF-8
test("Overview's key numbers are the briefing's: critical, also flagged, the value a month and the health score, each with its subtitle", () => {
  const nums = keyNumbers("overview", DATA, DEFS);
  assert.deepEqual(nums.map((n: any) => n.id), ["briefing.critical", "briefing.flagged", "briefing.valueUsdMonth", "health.score"]);
  assert.deepEqual(nums.map((n: any) => [n.display, n.status]), [["2", "bad"], ["3", "warn"], ["≈$465", "unknown"], ["62", "warn"]]);
  assert.equal(nums[0].sub, "1 waiting · 1 failing on main");
  assert.equal(nums[2].sub, briefValueSub(B));
  assert.equal(nums[3].sub, "Worst stage: Build");
  assert.equal(nums[1].subHref, "#overview?item=hotspot%3Abilling%2Fwebhooks.ts", "Also flagged links to the strip's first card");
  has(numberTile(nums[1]), '<a class="num-sub" id="m-briefing-flagged-sub" href="#overview?item=hotspot%3Abilling%2Fwebhooks.ts">Code 2 · Cost 1 · of 6 not priced</a>');
  has(numberTile(nums[0]), '<p class="num-sub">1 waiting · 1 failing on main</p>');
  assert.equal(keyNumbers("overview", { ...DATA, wit_briefing: { ...clone(), flagged: [] } }, DEFS)[1].subHref, null);
  assert.ok(VIEWS.find((v: any) => v.key === "overview")!.tools.includes("wit_briefing"));
  assert.equal(headline("overview", nums, DATA), briefHeadline(B));
  // Before the briefing is read, the old sentence stands.
  assert.match(headline("overview", keyNumbers("overview", { ...DATA, wit_briefing: undefined }, DEFS), { ...DATA, wit_briefing: undefined }), /wait on you/);
});

// @req OVER-1 ACT-12 FLOW-4
test("Overview's page in Classic: the headline, the rate notice, the key numbers, Right now, the briefing's cards, Also flagged, the Keep, All of it and the tab index; the old Do this next is gone", () => {
  const html = renderSummary("overview", DATA, DEFS, { canApply: true, brief: { open: [], all: false, tab: null, rightNow: false } });
  has(html, briefHeadline(B)!, '<p class="brief-rate">', "No hourly rate set", '<section class="brief" id="briefing" aria-labelledby="br-h">', '<h2 id="br-h">The briefing</h2>', '<ol class="brief-cards" role="list">', 'id="also-flagged"', 'class="brief-keep"', 'id="all-of-it"', 'id="brief-index"', 'id="rightnow"', "From the briefing: one ranking every design shows.");
  assert.equal([...html.matchAll(/<li class="brief-card/g)].length, B.top);
  assert.doesNotMatch(html, /do-next|Top improvements/);
  assert.ok(html.indexOf('id="rightnow"') < html.indexOf('id="briefing"') && html.indexOf('id="briefing"') < html.indexOf('id="brief-index"'));
  // Since you looked, under the headline.
  const seen = briefSeenRecord({ ...clone(), items: B.items.slice(1) }, NOW - 3 * 3_600_000);
  has(renderSummary("overview", DATA, DEFS, { brief: { seen } }), '<p class="brief-since"');
  // A set rate: no notice.
  assert.doesNotMatch(renderSummary("overview", { ...DATA, wit_briefing: { ...clone(), rate: { usdPerHour: 90, isDefault: false } } }, DEFS, {}), /brief-rate/);
  // Not read yet: the briefing's placeholders wait (PERF-6); nothing measured: it says what's missing and where to look.
  has(summaryParts("overview", { ...DATA, wit_briefing: undefined }, DEFS, {}).extra, 'class="brief-wait"');
  const empty = summaryParts("overview", { ...DATA, wit_briefing: { ...clone(), totals: { critical: 0, priced: 0, expectedUsdMonth: 0, timeUsd: 0, tokenUsd: 0, unpriced: 0 }, items: [], flagged: [], keep: null } }, DEFS, {}).extra;
  // What Wit reads is on Practices › Tools: the link and its words name no removed tab (2.16).
  has(empty, "Nothing measured yet", 'href="#practices?pic=tools"', "Practices › Tools</a> shows what Wit reads");
  assert.doesNotMatch(empty!, /#setup|Setup/);
  assert.doesNotMatch(empty!, /brief-cards/);
});

// @req OVER-1 UX-2
test("renderBriefing in each of the three designs' words, each design declaring its own (the shared model names none): the cards', Also flagged's, All of it's and the index's headings, the same items everywhere", () => {
  const ids = (h: string) => [...h.matchAll(/<li class="brief-card[^"]*" id="card-([^"]+)"/g)].map((m) => m[1]);
  const looks = { classic: BRIEF_LOOK, samsara: SAM_BRIEF, matrix: MATRIX_BRIEF };
  const classic = renderBriefing(B, ctx());
  for (const [d, look] of Object.entries(looks)) {
    const h = renderBriefing(B, ctx({ look }));
    assert.deepEqual(ids(h), ids(classic), d);
    const w = (t: string) => t.replace(/>/g, "&gt;");
    has(h, `>${w(look.words.cards)}</h2>`, `>${w(look.words.index)}</h2>`, `>${w(look.words.flagged)}</h2>`, `>${w(look.words.all)}</span>`);
  }
  assert.equal(looks.samsara.words.cards, "The turns, most pressing first");
  assert.equal(looks.matrix.words.cards, "> wit_briefing --top 5");
  assert.equal(looks.matrix.words.flagged, "> also flagged, not priced");
  assert.deepEqual([BRIEF_LOOK.nextApart, looks.samsara.nextApart, looks.matrix.nextApart], [false, true, false], "Samsara puts Improvements apart, as the next turn");
  assert.deepEqual([paradigmOf("samsara"), paradigmOf("matrix")].map((p) => (p as { brief?: unknown }).brief), [SAM_BRIEF, MATRIX_BRIEF], "each design declares its own");
  assert.doesNotMatch(classic, /hyb-|In this briefing/, "Hybrid's margin is dropped");
  const m = viewModel("overview", DATA, { defs: DEFS }) as Record<string, any>;
  assert.ok(!("briefingHtml" in m), "the model holds the briefing's parts, not each design's html");
  assert.equal(m.briefingParts.data.wit_briefing, B);
});

// @req OVER-1 UX-2
test("Ask the briefing is Classic's: after the headline and before the top 5, its Try chips and no pre-filled answer", () => {
  const ask = briefAskBlock([]);
  has(ask, '<section class="brief-ask" id="brief-ask" aria-labelledby="ask-h"><h2 id="ask-h">Ask the briefing</h2>', "Answered from the briefing (wit_briefing) · nothing leaves this machine.", 'aria-describedby="brief-ask-note"', '<form class="brief-askf" role="search" aria-label="Ask the briefing a question" data-brief-ask>', '<label class="sr" for="brief-q">Your question</label>', '<input id="brief-q" name="q" type="text"', '<button type="submit" class="btn">Ask</button>', '<p class="brief-ask-empty meta">Answers appear here when you ask, newest first.</p>');
  assert.deepEqual([...ask.matchAll(/data-act="brief-try" data-q="([^"]+)"/g)].map((m) => m[1]), BRIEF_TRY);
  assert.equal(BRIEF_TRY[0], "what needs me?");
  // Answers, newest first; the empty line goes.
  const two = briefAskBlock([{ q: "what should I fix first?", answer: "<p>B</p>", evidence: [], at: 2 }, { q: "what needs me?", answer: "<p>A</p>", evidence: [], at: 1 }]);
  has(two, '<ol class="brief-answers" aria-label="Answers, newest first">', "You asked", "“what should I fix first?”", "<p>B</p>", "Answered from the briefing · nothing leaves this machine");
  assert.ok(two.indexOf("<p>B</p>") < two.indexOf("<p>A</p>"), "newest first");
  assert.doesNotMatch(two, /Answers appear here/);
  assert.doesNotMatch(ask, /aria-live/, "a list, not a live region");
  // Classic's Overview: the headline and since-you-looked, then the Ask, then the key numbers and the cards; Samsara and Matrix keep their own placements.
  const seen = briefSeenRecord({ ...clone(), items: B.items.slice(1) }, NOW - 3 * 3_600_000);
  const html = renderSummary("overview", DATA, DEFS, { brief: { answers: [], seen } });
  const at = (x: string) => html.indexOf(x);
  assert.ok(at('class="headline"') < at('id="brief-since"') && at('id="brief-since"') < at('id="brief-ask"') && at('id="brief-ask"') < at('class="nums"') && at('class="nums"') < at('class="brief-cards"'), "headline, since you looked, Ask, key numbers, top 5");
  has(renderSummary("overview", DATA, DEFS, { brief: { answers: [{ q: "what needs me?", answer: "<p>A</p>", evidence: [], at: 1 }] } }), "<p>A</p>");
  for (const d of ["samsara", "matrix"]) assert.doesNotMatch(presentView(paradigmOf(d), "overview", DATA, DEFS, { now: NOW }), /brief-ask/, d);
  assert.doesNotMatch(renderSummary("overview", { ...DATA, wit_briefing: undefined }, DEFS, {}), /brief-ask/, "not before the briefing is read");
});

// @req OVER-1
test("the briefing answers what you ask from wit_briefing alone: what needs you, what to fix first, a word in the items, what it's worth, what's flagged, a tab, a term; else it says it can't", () => {
  const a = (q: string, b: any = B) => briefAsk(q, b, DEFS)!;
  const needs = a("what needs me?");
  has(needs.answer, "2 need you now", '<a class="brief-ref" href="#overview?item=waiting%3Abilling-retries">#1', "A session waits on you: billing retries", "ci on main fails: the integration job", "Waiting 14 min on you");
  assert.deepEqual(needs.evidence, [{ view: "overview" }]);
  has(a("What needs me now", { ...clone(), totals: { ...B.totals, critical: 0 }, items: clone().items.filter((x: any) => x.tier === 2) }).answer, "Nothing needs you now", "The biggest win is");
  const fix = a("what should I fix first?");
  has(fix.answer, "The biggest win is <a", '#3</a> “Shorten the e2e stage of CI”: ≈$267 a month expected, if you wait on each run.', "First, the 2 that need you now: <a", "#2<span class=\"sr\">: ci on main fails", "Open Improvements › Next");
  has(a("what should i do", { ...clone(), items: clone().items.filter((x: any) => x.unpriced) }).answer, "Nothing in the briefing has a dollar value yet; the first is <a", "#6</a> “billing/webhooks.ts is the riskiest file to change”");
  has(a("why is ci slow?").answer, "2 items in the briefing match “ci”", "#2", "#3", "Shorten the e2e stage of CI", "≈$267");
  has(a("what is it worth?").answer, "≈$465 a month expected from 3 priced changes", "$397 of your time", "$68 of tokens", "Critical items and the Keep are in no sum.");
  has(a("what's flagged?").answer, "3 flagged, not priced", "#6", "billing/webhooks.ts is the riskiest file to change", "#8");
  has(a("flagged", { ...clone(), flagged: [] }).answer, "Nothing is flagged below the cards.");
  has(a("cost").answer, "Cost: 1 in the briefing: #8 Spend is rising", '#cost">Open Cost</a>', "#8");
  has(a("explain cache hit rate").answer, "<b>Cache hit rate</b>:", 'href="#glossary?metric=tokens.cacheHitRate"');
  const no = a("zzz qqq");
  has(no.answer, "I can't answer “zzz qqq” from the briefing.", "Try: what needs me?");
  assert.equal(briefAsk("   ", B, DEFS), null, "an empty question");
  has(briefAsk("what needs me?", undefined, DEFS)!.answer, "The briefing isn't read yet");
});

// @req OVER-1 UX-2 UX-12
test("Matrix reads the briefing: L1's terminals carry its tabs' #n items and bands, and the trace's Next on Overview is briefing #1", () => {
  const m = viewModel("overview", DATA, { defs: DEFS });
  const l1 = matrixMainframePanel("overview", m);
  // The tab's line as the server words it, and its #n links made from the tab's item ids (never by matching "#n" in markup), beside the button.
  has(l1, '<span class="mx-go-s">4 in the briefing: #2 ci on main fails: the integration job</span></button><p class="mx-brief">In the briefing: <a class="brief-ref" href="#overview?item=ci-main%3Aci">#2<span class="sr">: ', '<a class="brief-ref" href="#overview?item=dora.changeFailureRate">#7<span class="sr">');
  has(l1, '<span class="mx-go-s">1 in the briefing: #1 A session waits on you: billing retries</span></button><p class="mx-brief">In the briefing: <a class="brief-ref" href="#overview?item=waiting%3Abilling-retries">#1');
  // What a tab flags but can't rank, a link to where it is shown.
  has(l1, '<span class="brief-why-not">not ranked: <a href="#improvements?item=1&amp;pic=trials">context7 MCP: day 4 of 14</a></span>');
  assert.doesNotMatch(l1, /In the briefing: #/, "no #n as bare text");
  assert.match(l1, /mx-t-bad[^>]*><button[^>]*data-mx-focus="code"/, "Code's terminal is bad, as the briefing says");
  // A colour in the line stays text: the links come from the ids alone.
  const odd = clone();
  odd.tabs[2] = { ...odd.tabs[2], line: "1 in the briefing: #5cff94 the colour" };
  const l1odd = matrixMainframePanel("overview", viewModel("overview", { ...DATA, wit_briefing: odd }, { defs: DEFS }));
  has(l1odd, '<span class="mx-go-s">1 in the briefing: #5cff94 the colour</span>', 'href="#overview?item=cost.estimated">#8');
  assert.doesNotMatch(l1odd, /href="[^"]*5cff94/);
  const next = matrixTrace("overview", m);
  has(next, '<span class="mx-lk">Next</span>', "Briefing #1: A session waits on you: billing retries", "Waiting 14 min on you");
  assert.doesNotMatch(matrixTrace("cost", viewModel("cost", DATA, { defs: DEFS })), /Briefing #1/, "other views keep their own next action");
  // Without the briefing, L1 reads as before.
  const bare = matrixMainframePanel("overview", viewModel("overview", { ...DATA, wit_briefing: undefined }, { defs: DEFS }));
  assert.doesNotMatch(bare, /In the briefing/);
});

// @req OVER-1 UX-2
test("Samsara's hub says how many are critical and the turns sit beside the wheel", () => {
  const h = presentView(paradigmOf("samsara"), "overview", DATA, DEFS, { now: NOW });
  has(h, ">2 critical</text>", '<div class="sam-turns">', 'class="brief-cards"');
  assert.ok(h.indexOf('class="sam-wheel"') < h.indexOf('class="sam-turns"') && h.indexOf('class="sam-turns"') < h.indexOf('class="sam-beads"'), "the turns beside the wheel, before the beads");
  const calm = presentView(paradigmOf("samsara"), "overview", { ...DATA, wit_briefing: { ...clone(), totals: { ...B.totals, critical: 0 } } }, DEFS, { now: NOW });
  has(calm, ">none critical</text>");
  assert.doesNotMatch(presentView(paradigmOf("samsara"), "cost", DATA, DEFS, { now: NOW }), /critical<\/text>|sam-turns/);
});

// @req OVER-1
test("the page shows what the briefing sends and works nothing out again: why an item isn't priced, what it is paid in and assumes, the rules' labels, each stage's item and page, and how many cards", () => {
  const b = clone();
  const [, , e2e, hook, , hot] = b.items;
  has(briefValue({ ...hot, noPriceWhy: "Not priced: a new reason" }, b), "Not priced: a new reason");
  has(briefValue({ ...hook, basis: "a basis with no minutes", paidIn: "time", assumes: "if you watch it" }, b), "your time, if you watch it", "at $100/h");
  assert.doesNotMatch(briefValue({ ...e2e, paidIn: "tokens", assumes: null }, b), /your time|if you wait/);
  b.rules = [...b.rules, { id: "new-rule", label: "a new rule", text: "a new rule applies" }];
  b.items = [...b.items, { ...b.items[0], id: "n:1", rule: "new-rule", rank: 12 }];
  assert.equal(briefCriticalSub(b), "1 waiting · 1 failing on main · 1 a new rule", "a new critical rule is named by its own label");
  const health = { score: 50, stages: [{ key: "build", label: "Build & CI", status: "bad" }] };
  b.stages = [{ key: "build", status: "bad", page: { view: "practices", pic: null, metric: null, item: null }, item: "hotspot:billing/webhooks.ts", why: "the hotspot" }];
  assert.equal(briefHealthSub(health, b), "Worst stage: Build & CI, the hotspot → #6");
  assert.equal(briefHealthHref(health, b), "#overview?item=hotspot%3Abilling%2Fwebhooks.ts");
  b.stages[0].item = null;
  assert.equal(briefHealthHref(health, b), "#practices", "the stage's page as the briefing sends it");
  const three = { ...clone(), top: 3 };
  assert.equal([...renderBriefing(three, ctx()).matchAll(/<li class="brief-card/g)].length, 3);
  assert.equal(briefTarget(three, three.items[3].id), "brief", "past the top count, a row");
});

// @req OVER-1
test("a card and a flagged card can always take focus, so a #n link's focus survives a live redraw (the page refocuses by id)", () => {
  has(briefCard(B.items[0], 0, B, ctx()), '<li class="brief-card brief-t1" id="card-waiting:billing-retries" tabindex="-1">');
  has(briefFlagged(B, ctx()), '<li id="flag-hotspot:billing/webhooks.ts" tabindex="-1">');
});

// @req OVER-1 UX-2
test("the boards' details: All of it's Kind column and a critical row's impact, the calm Critical tile's five checks, the flagged tile counting what is already a card, and Samsara's numbered beads on each item's realm", () => {
  const all = briefAll(B, ctx());
  has(all, '<th scope="col">Kind</th>', "<td>Fix</td>", "<td>Hotspot</td>", "Waiting 14 min on you; it can't go on until you answer.");
  // Nothing critical: the Critical tile's Why? lists the five checks, each as it found nothing.
  const calm = clone();
  calm.items = calm.items.filter((x: any) => x.tier === 2).map((x: any, k: number) => ({ ...x, rank: k + 1 }));
  calm.totals = { ...calm.totals, critical: 0 };
  calm.rules = calm.rules.map((r: any) => ({ ...r, clear: `clear: ${r.id}` }));
  calm.flagged = ["cost.estimated"];
  const crit = keyNumbers("overview", { ...DATA, wit_briefing: calm }, DEFS);
  const why = renderSummary("overview", { ...DATA, wit_briefing: calm }, DEFS, { metric: "briefing.critical", brief: { open: [], all: false, tab: null, rightNow: false } });
  has(why, "The 5 critical rules, checked:", "<li>clear: waiting</li>", "<li>clear: health</li>");
  // The flagged tile counts the strip and the banded items already a card.
  assert.deepEqual([crit[1].value, crit[1].sub], [3, "1 below, 2 in the cards · of 6 not priced"]);
  assert.deepEqual([keyNumbers("overview", DATA, DEFS)[1].value, keyNumbers("overview", DATA, DEFS)[1].sub], [3, "Code 2 · Cost 1 · of 6 not priced"], "all below: by tab");
  // Samsara: the briefing's items as numbered beads on the realm their evidence is in, critical ones marked.
  const sam = presentView(paradigmOf("samsara"), "overview", DATA, DEFS, { now: NOW });
  has(sam, '<g class="sam-ib crit" data-item="ci-main:ci">', '<g class="sam-ib" data-item="cost.estimated">');
  assert.match(sam, /<g class="sam-ib crit" data-item="ci-main:ci"><circle[^>]*\/><text[^>]*>2<\/text><\/g>/);
  assert.doesNotMatch(presentView(paradigmOf("samsara"), "cost", DATA, DEFS, { now: NOW }), /sam-ib/, "only on Overview");
});

// @req OVER-1
test("the briefing's edges: an unknown page's name, a critical item turned ordinary, a critical item with no impact line, no Keep, your time with no CI wait, and the Ask's one-item and empty answers", () => {
  assert.equal(briefPageLabel({ view: "glossary", pic: null, metric: null, item: null }), "glossary");
  const at = NOW - 2 * 3_600_000;
  const was = briefSeenRecord(B, at);
  was.items["ci-e2e"] = [1, 267, "Shorten the e2e stage of CI"];
  assert.deepEqual(briefSince(B, was, NOW)!.changed.map((c: any) => c.why), ["no longer critical"]);
  const bare = { ...B.items[1], impact: null };
  has(briefValue(bare, B), '<p class="bv-main"></p>');
  const noKeep = { ...clone(), keep: null };
  const all = briefAll(noKeep, ctx());
  has(all, "11 items ranked</span>");
  // A critical row with no impact line, and an unpriced row with no reason sent: the row says only what it has.
  const sparse = clone();
  sparse.items = sparse.items.map((x: any) => (x.tier === 1 ? { ...x, impact: null } : x.unpriced ? { ...x, noPriceWhy: null } : x));
  const sparseAll = briefAll(sparse, ctx({ all: true }));
  has(sparseAll, '<span class="brief-crit">critical: ranks first</span><div class="meta"></div>', "Not priced");
  assert.doesNotMatch(all, /and the Keep|brief-keep/);
  const hookOnly = clone();
  hookOnly.items = hookOnly.items.filter((x: any) => x.id !== "ci-e2e" && x.source !== "actions");
  hookOnly.totals = { ...hookOnly.totals, timeUsd: 130, tokenUsd: 0 };
  assert.equal(briefValueSub(hookOnly), "$130 of your time (odds unknown)");
  const unbanded = clone();
  unbanded.tabs = [{ ...unbanded.tabs[2], band: null }];
  has(briefIndex(unbanded, ctx()), statusDot("none"));
  const a = (q: unknown, b: any = B) => briefAsk(q as string, b, DEFS)!;
  assert.equal(briefAsk(undefined as unknown as string, B, DEFS), null);
  const oneCrit = { ...clone(), totals: { ...B.totals, critical: 1 }, items: clone().items.slice(1) };
  has(a("what needs me?", oneCrit).answer, "1 needs you now");
  has(a("what should I fix first?", oneCrit).answer, "First, the 1 that needs you now");
  const nothing = { ...clone(), totals: { ...B.totals, critical: 0, expectedUsdMonth: 0, timeUsd: 0, tokenUsd: 0 }, items: [], flagged: [] };
  assert.equal(a("what needs me?", nothing).answer, '<p class="brief-a-lede">Nothing needs you now: none of the 5 critical rules applies.</p>');
  has(a("what should I fix first?", nothing).answer, "The briefing has nothing to change yet.");
  const one = { ...clone(), items: clone().items.filter((x: any) => x.id !== "ci-e2e" && x.id !== "slow-hook-coverage-gate.sh"), totals: { ...B.totals, expectedUsdMonth: 68, timeUsd: 0 } };
  has(a("what is it worth?", one).answer, "from 1 priced change:");
  const empty = clone();
  empty.tabs[0] = { ...empty.tabs[0], ids: [] };
  assert.doesNotMatch(a("overview", empty).answer, /brief-a-list/);
  has(a("explain zzz").answer, "I can't answer “explain zzz” from the briefing.");
  has(a("webhooks").answer, "1 item in the briefing matches “webhooks”");
  const practices = a("practices").answer;
  assert.ok(practices.indexOf("#4</a>") < practices.indexOf("#5</a>") && practices.indexOf("#5</a>") < practices.indexOf("#10</a>"), "a tab's items in rank order");
});

// @req OVER-1 UX-2
test("Matrix's L1 and Next at their edges: a tab with no items and no band reads good, a priced #1 its value, an unpriced #1 not priced", () => {
  const b = clone();
  b.tabs[2] = { ...b.tabs[2], band: null, ids: [] };
  const m = viewModel("overview", { ...DATA, wit_briefing: b }, { defs: DEFS });
  assert.match(matrixMainframePanel("overview", m), /mx-t-good[^>]*><button[^>]*data-mx-focus="cost"[^]*?<span class="mx-go-s">1 in the briefing: #8 Spend is rising<\/span>/);
  const priced = { ...clone(), items: clone().items.slice(2) };
  has(matrixTrace("overview", viewModel("overview", { ...DATA, wit_briefing: priced }, { defs: DEFS })), "Briefing #1: Shorten the e2e stage of CI (≈$267 a month expected)");
  const unpriced = { ...clone(), items: clone().items.slice(5) };
  has(matrixTrace("overview", viewModel("overview", { ...DATA, wit_briefing: unpriced }, { defs: DEFS })), "(not priced)");
});

// @req UX-12 OVER-1
test("Samsara: a briefing item's bead is on the realm its evidence stands in: Practices › Machine on the Tools realm and Code › Delivery on its own (their SAM_SPLITS entries)", () => {
  const b = clone();
  const item = b.items.find((x: any) => x.tier === 2 && x.evidence);
  b.items = [{ ...item, id: "on-machine", evidence: { ...item.evidence, page: { view: "practices", pic: "machine" } } }, { ...item, id: "on-delivery", rank: 2, evidence: { ...item.evidence, page: { view: "code", pic: "delivery" } } }];
  const sam = presentView(paradigmOf("samsara"), "overview", { ...DATA, wit_briefing: b }, DEFS, { now: NOW });
  const sector = (href: string) => sam.split('<a href="').find((x: string) => x.startsWith(`${href}"`)) ?? "";
  assert.match(sector("#practices?pic=tools"), /data-item="on-machine"/);
  assert.match(sector("#code?pic=delivery"), /data-item="on-delivery"/);
  assert.doesNotMatch(sector("#practices"), /data-item=/, "By practice's realm has neither");
  assert.doesNotMatch(sector("#code"), /data-item=/, "nor Code's");
});

// ---------- before the briefing answers (PERF-6): first content from what is read, the briefing's parts as placeholders ----------
/** The page's data with every Overview answer in but wit_briefing. */
const NO_BRIEF = { ...DATA, wit_briefing: undefined };
/** Live regions and busy marks in some html: what a placeholder must never add. */
const lives = (h: string) => [...h.matchAll(/aria-live="(?!off)|role="status"|role="alert"|aria-busy/g)].length;

// @req OVER-1 PERF-6
test("before wit_briefing answers, Overview's key numbers say which wait for it: the briefing's three as quiet placeholders (no Why?, no 'No data yet'), the health score in full", () => {
  const nums = keyNumbers("overview", NO_BRIEF, DEFS);
  assert.deepEqual(nums.map((n: any) => !!n.pending), [true, true, true, false]);
  assert.equal(keyNumbers("overview", DATA, DEFS).some((n: any) => n.pending), false, "once read, none waits");
  assert.equal(keyNumbers("cost", DATA, DEFS).some((n: any) => n.pending), false, "a number that reads no briefing never waits");
  const tile = numberTile(nums[0]);
  has(tile, 'class="num s-unknown pending"', 'data-metric="briefing.critical"', 'id="m-briefing-critical"', '<span class="num-label">', 'class="sk sk-val" aria-hidden="true"', 'data-act="info"');
  assert.doesNotMatch(tile, /data-act="why"|No data yet|aria-busy|aria-live|role="status"/);
  has(numberTile(nums[3]), 'data-act="why" data-metric="health.score"', "62");
});

// @req OVER-1 PERF-6 FLOW-4
test("before wit_briefing answers, Overview shows its headline, key numbers and Right now, with the cards, Also flagged and the tab index as placeholders in the briefing's places: never busy, no live region added", () => {
  const html = renderSummary("overview", NO_BRIEF, DEFS, { brief: { open: [], all: false, tab: null, rightNow: false } });
  has(html, '<p class="headline"', "wait on you", 'id="rightnow"', "1 running", 'class="brief-wait"', "The briefing", "Every tab, in a line", "Also flagged, not priced", "Reading the briefing…");
  assert.doesNotMatch(html, /aria-busy|class="skel"|brief-cards|id="brief-index"|id="also-flagged"/, "no busy skeleton, and nothing a test or a #n link takes for the real parts");
  assert.equal(lives(html), lives(renderSummary("overview", DATA, DEFS, { brief: { open: [], all: false, tab: null, rightNow: false } })), "no live region beyond what the full page has");
  const wait = summaryParts("overview", NO_BRIEF, DEFS, {}).extra!;
  assert.ok(wait.indexOf('id="rightnow"') < wait.indexOf("brief-wait"), "Right now first, where it is once the briefing comes");
  assert.match(wait, /<ol class="brief-sk" aria-hidden="true">(<li class="sk sk-card"><\/li>){5}<\/ol>/, "five card placeholders, hidden from a screen reader");
  assert.equal(lives(wait), 0);
  // With wit_status not read either, Right now says so.
  has(summaryParts("overview", { ...NO_BRIEF, wit_status: undefined }, DEFS, {}).extra, "Not read yet");
});

// @req OVER-1 PERF-6 UX-2
test("before wit_briefing answers, every design shows Overview's first content in its own words: Samsara's turns and Matrix's notes hold the placeholders, its briefing tiles wait, nothing is busy", () => {
  const m = viewModel("overview", NO_BRIEF, { defs: DEFS }) as Record<string, any>;
  assert.equal(m.loading, false);
  assert.equal(m.briefing, null);
  assert.equal(m.briefingParts.data.wit_briefing, undefined, "the parts are there, so a design lays the wait out where the briefing goes");
  assert.deepEqual(m.keyNumbers.map((k: any) => !!k.pending), [true, true, true, false]);
  for (const [id, look] of [["classic", BRIEF_LOOK], ["samsara", SAM_BRIEF], ["matrix", MATRIX_BRIEF]] as const) {
    const h = presentView(paradigmOf(id), "overview", NO_BRIEF, DEFS, { now: NOW, brief: { open: [], all: false, tab: null, rightNow: false } });
    has(h, 'class="headline"', 'id="rightnow"', 'class="brief-wait"', look.words.cards.replace(/>/g, "&gt;"), 'data-metric="briefing.critical"', 'class="sk sk-val"');
    assert.doesNotMatch(h, /aria-busy|brief-cards|data-mx-display="–"/, id);
    assert.equal((h.match(/class="num [^"]*pending/g) ?? []).length, 3, `${id}: the briefing's three tiles wait`);
  }
  has(presentView(paradigmOf("samsara"), "overview", NO_BRIEF, DEFS, { now: NOW }), '<div class="sam-turns">');
  // Matrix decodes only the numbers it has: a waiting tile carries no value to decode.
  const mx = presentView(paradigmOf("matrix"), "overview", NO_BRIEF, DEFS, { now: NOW });
  assert.equal((mx.match(/data-mx-display=/g) ?? []).length, (presentView(paradigmOf("matrix"), "overview", DATA, DEFS, { now: NOW }).match(/data-mx-display=/g) ?? []).length - 3);
});

// @req OVER-1 PERF-6 UX-2
test("what can hold focus on Overview has an id, so a redraw (the briefing filling in, any later answer) finds it again: Right now's summary and a key number's subtitle link", () => {
  const ctx = { open: [], all: false, tab: null, rightNow: false };
  has(renderSummary("overview", NO_BRIEF, DEFS, { brief: ctx }), '<summary id="rightnow-sum">');
  has(renderSummary("overview", DATA, DEFS, { brief: ctx }), '<summary id="rightnow-sum">');
  has(numberTile(keyNumbers("overview", DATA, DEFS)[1]), '<a class="num-sub" id="m-briefing-flagged-sub" href="#overview?item=hotspot%3Abilling%2Fwebhooks.ts">');
});

// @req OVER-1 PERF-6 UX-2
test("Matrix's Trace says the briefing's three signals are not read yet while wit_briefing has not answered, as their tiles do, not '– · Not judged'", () => {
  const t = matrixTrace("overview", viewModel("overview", NO_BRIEF, { defs: DEFS }));
  assert.equal((t.match(/<span class="mx-lv">Not read yet<\/span>/g) ?? []).length, 3);
  assert.equal((t.match(/Not judged/g) ?? []).length, 0, "the waiting signals have no band word yet");
  has(t, '<span class="mx-lk">Health score</span><span class="mx-lv">62</span>');
  assert.doesNotMatch(matrixTrace("overview", viewModel("overview", DATA, { defs: DEFS })), /Not read yet/, "once read, every signal shows its value");
});
