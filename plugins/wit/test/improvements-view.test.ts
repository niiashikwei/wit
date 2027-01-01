// Improvements, Discover's home since 2.16 (DISC-7, TRIAL-4, UI-35): its four Views as pure functions over
// the tools' answers. Next is the briefing's changes ranked, Trials the trials with the comparison so far,
// Guardrails the rules once at the latest report's commit with Held back, Catalogue needs, scan and benchmarks.
import assert from "node:assert/strict";
import { test } from "node:test";
import { DATA, DEFS, NOW, switchedBriefing } from "./helpers/paradigmFixture.ts";
import {
  catalogueHeadline, catalogueTop, catalogueView, guardAt, guardHeadline, guardView, IMP_VIEWS, impNav, improvementsExtra, improvementsTop, nextCritical, nextFlagged, nextHeadline, nextKinds, nextKeep, nextRow,
  nextRows, nextView, trialsHeadline, trialsView,
} from "../web/src/improvements.js";
import { headline, KEY_NUMBERS, keyNumbers, keyNumbersFor, renderSummary } from "../web/src/nav.js";
import { PICS } from "../web/src/code/pics.js";
import { PARADIGMS, presentView } from "../web/src/paradigms/index.js";

const has = (html: string, ...parts: string[]) => {
  for (const p of parts) assert.ok(html.includes(p), `expected ${JSON.stringify(p)} in ${html.slice(0, 400)}`);
};
const clone = () => JSON.parse(JSON.stringify(DATA.wit_briefing));
const B = DATA.wit_briefing;
const ctx = (o: Record<string, unknown> = {}) => ({ open: [], kind: null, canApply: true, dismissed: [], now: NOW, ...o });

// @req DISC-7
test("Next is the briefing's changes in its order, each keeping its briefing rank; one item, one row", () => {
  const rows = nextRows(B);
  assert.deepEqual(rows.map((x: any) => [x.rank, x.id]), [[3, "ci-e2e"], [4, "slow-hook-coverage-gate.sh"], [5, "agent-model-x"], [9, "try:mcp:context7"], [10, "remove:unused-skills"], [11, "success-check"]]);
  assert.deepEqual(nextKinds(rows, B.changeKinds), [["Fix", 2], ["Action", 2], ["Try", 1], ["Switch", 0], ["Drop", 1]], "every change kind the server names, a zero too");
  assert.deepEqual(nextKinds([{ kind: "Fix" }, { kind: "Odd" }], ["Fix"]), [["Fix", 1], ["Odd", 1]], "a kind the server didn't list still gets its button");
  // The server says which items are changes: an item it marks so is a row, whatever its source.
  const marked = { ...clone(), items: B.items.map((x: any) => ({ ...x, change: x.id === "ci-main:ci" })) };
  assert.deepEqual(nextRows(marked).map((x: any) => x.id), ["ci-main:ci"]);
  const html = nextView(DATA, ctx());
  assert.deepEqual([...html.matchAll(/<li id="next-([^"]+)"/g)].map((m) => m[1]), rows.map((x: any) => x.id));
  has(html, '<h2 class="sr" id="next-h">Every next step, ranked</h2><ol role="list" id="next-list" aria-labelledby="next-h">');
  has(html, '<span class="nx-rank" aria-hidden="true">3</span>', '<h3 id="nh-ci-e2e"><span class="sr">3. </span>Shorten the e2e stage of CI</h3>');
  // The dl: Expected a month · Worth if it works · Sure · Effort · undo; an unpriced row says why.
  has(html, "<dt>Expected a month</dt><dd>≈$267, if you wait on each run</dd>", "<dt>Worth if it works</dt>", "<dt>Sure</dt>", "<dt>Effort · undo</dt>");
  has(html, "<dd>Value unknown until trialled</dd>", "<dd>Not priced: removals aren't valued yet</dd>");
  has(html, 'evidence: <a href="#code?pic=delivery">Code › Delivery</a>');
  // The disclosure: closed, naming the row it opens.
  has(html, '<button type="button" class="nx-open" data-act="next-open" data-id="ci-e2e" aria-expanded="false" aria-controls="nx-ci-e2e" aria-describedby="nh-ci-e2e">Details</button>', '<div class="nx-more" id="nx-ci-e2e" hidden>');
});

// @req DISC-7
test("a row opens to its evidence and how to do and undo it; a Discover row to its decision card with Start trial and Dismiss; an action row offers Apply…", () => {
  const open = nextView(DATA, ctx({ open: ["ci-e2e", "try:mcp:context7", "agent-model-x"] }));
  has(open, 'aria-expanded="true" aria-controls="nx-ci-e2e"', '<div class="nx-more" id="nx-ci-e2e">');
  const disc = clone();
  const data = { ...DATA, wit_discover: { ...DATA.wit_discover, recommendations: [...DATA.wit_discover.recommendations, { ...DATA.wit_discover.recommendations[0], id: "try:mcp:context7", title: "Try the context7 MCP", listing: { id: "mcp:context7" } }] }, wit_briefing: disc };
  const withCard = nextView(data, ctx({ open: ["try:mcp:context7"] }));
  has(withCard, '<article class="dcard"', "Start a 14-day trial", 'data-act="rec-dismiss" data-id="try:mcp:context7"');
  // A dismissed recommendation's row is hidden in this browser, with Show dismissed to bring it back.
  const gone = nextView(data, ctx({ dismissed: ["try:mcp:context7"] }));
  assert.doesNotMatch(gone, /<li id="next-try:mcp:context7"/);
  has(gone, '<button type="button" class="link" data-act="rec-undismiss">Show 1 dismissed</button>');
  // An action that can be applied offers Apply… beside Details, naming the row.
  const act = DATA.wit_actions.actions[0];
  const b2 = clone();
  b2.items.find((x: any) => x.id === "agent-model-x").id = act.id;
  const applied = nextView({ ...DATA, wit_briefing: b2 }, ctx());
  has(applied, `data-act="action-apply"`, `aria-describedby="nh-${act.id}"`);
});

// @req DISC-7
test("the Kind filter: All and each kind with its count, as buttons and a phone's select; the other rows hidden, never removed", () => {
  const html = nextView(DATA, ctx({ kind: "Fix" }));
  has(html, '<div class="nx-kinds" id="next-kinds">', '<button type="button" class="brief-f" data-act="next-kind" data-kind="" aria-pressed="false">All 6</button>', 'data-kind="Fix" aria-pressed="true">Fix 2</button>', 'data-kind="Switch" aria-pressed="false">Switch 0</button>');
  has(html, '<option value="Switch">Switch 0</option>');
  has(html, '<select id="next-kind-select" data-act="next-kind-select" aria-label="Kind">', '<option value="Fix" selected>Fix 2</option>');
  assert.equal([...html.matchAll(/<li id="next-[^"]+" class="nx-row" data-kind="[^"]+" tabindex="-1" hidden>/g)].length, 4);
  assert.equal([...html.matchAll(/<li id="next-[^"]+" class="nx-row" data-kind="Fix" tabindex="-1">/g)].length, 2);
});

// @req PRAC-39 DISC-7
test("each row of Next is a focus target, so a link naming it (a candidate to remove's, item=<id>) can scroll to it and focus it", () => {
  const html = nextView(DATA, ctx());
  const rows = [...html.matchAll(/<li id="next-[^"]+"[^>]*>/g)].map((m) => m[0]);
  assert.ok(rows.length > 0 && rows.every((r) => r.includes(' tabindex="-1"')), rows.join("\n"));
});

// @req DISC-7
test("the critical items pinned above the list, as not changes, in briefing order; the note on the ranks; the Keep apart", () => {
  const crit = nextCritical(B);
  has(crit, '<section class="nx-crit" id="next-critical" aria-labelledby="nxc-h"><h2 id="nxc-h">2 critical first, not changes</h2>', '<li data-item="waiting:billing-retries">', '<li data-item="ci-main:ci">');
  assert.ok(crit.indexOf("waiting:billing-retries") < crit.indexOf("ci-main:ci"));
  assert.equal(nextCritical({ ...clone(), items: B.items.filter((x: any) => x.tier === 2) }), "");
  has(nextFlagged(B, nextRows(B)), "Rows carry their rank in Overview's briefing.", "#6, #7 and #8 are flagged, not changes", 'href="#overview?item=hotspot%3Abilling%2Fwebhooks.ts"');
  assert.equal(nextFlagged({ ...clone(), items: nextRows(B) }, nextRows(B)), '<p class="meta nx-note">Rows carry their rank in Overview\'s briefing.</p>');
  has(nextFlagged({ ...clone(), items: B.items.filter((x: any) => x.rank !== 7 && x.rank !== 8) }, nextRows(B)), "#6 is flagged, not a change");
  const keep = nextKeep(B);
  has(keep, '<section class="nx-keep" id="next-keep" aria-labelledby="nxk-h"><h2 id="nxk-h">Already earning</h2>', "Keep the context7 MCP", "not a change, so it isn't counted in the value a month");
  assert.equal(nextKeep({ ...clone(), keep: null }), "");
});

// @req DISC-7
test("Next's headline: after the critical items, the first priced change with its assumption, then the changes and what the priced ones are worth", () => {
  assert.equal(nextHeadline(B), "After the 2 critical items, start with “Shorten the e2e stage of CI” (≈$267/month expected, if you wait on each run); 6 changes, the 3 priced worth ≈$465/month expected.");
  const one = clone();
  one.items = one.items.filter((x: any) => x.id !== "waiting:billing-retries");
  assert.match(nextHeadline(one), /^After the 1 critical item, start with/);
  const calm = clone();
  calm.items = calm.items.filter((x: any) => x.tier === 2);
  assert.match(nextHeadline(calm), /^Start with “Shorten the e2e stage of CI”/);
  const unpriced = clone();
  unpriced.items = unpriced.items.filter((x: any) => x.tier === 2 && x.unpriced);
  assert.equal(nextHeadline(unpriced), "3 changes, none priced yet: start with “Try the context7 MCP”.");
  assert.equal(nextHeadline({ ...clone(), items: [] }), "Nothing to change next: the briefing has no change ranked.");
});

// @req DISC-7 OVER-1
test("a switch instead of another keeps its rank and value and says it isn't in the total; the headline's worth is the briefing's own total and says how many it counts", () => {
  const b = switchedBriefing();
  const html = nextView({ ...DATA, wit_briefing: b }, ctx());
  const li = (id: string) => html.slice(html.indexOf(`<li id="next-${id}"`)).split("</li>")[0]!;
  has(li("switch:codex"), '<span class="nx-rank" aria-hidden="true">7</span>', "<dt>Expected a month</dt><dd>≈$63. Instead of #5, so not in the total</dd>", "<dt>Worth if it works</dt><dd>$70</dd>");
  has(li("switch:gemini"), "<dt>Expected a month</dt><dd>≈$72</dd>");
  assert.equal(html.split("not in the total").length, 2, "only the one that isn't counted says so");
  assert.equal(nextHeadline(b), `After the 2 critical items, start with “Shorten the e2e stage of CI” (≈$267/month expected, if you wait on each run); 8 changes, 4 of the 5 priced worth ≈$${b.totals.expectedUsdMonth}/month expected (only one switch counts).`);
});

// @req DISC-7 UI-35 IMPR-10
test("the Views nav: Next · Trials · Guardrails · Catalogue as links, the current one marked as the page; each View's note is its question, its ⌘K hint", () => {
  const nav = impNav("trials", (pic: string) => `#improvements?pic=${pic}`);
  has(nav, '<nav class="cv-lens imp-views" aria-label="Improvements views">', '<a href="#improvements?pic=next" data-pic="next">Next</a>', '<a href="#improvements?pic=trials" data-pic="trials" aria-current="page">Trials</a>');
  for (const p of PICS.improvements) has(impNav(p.key, (k: string) => k), `<p class="meta imp-note">${p.hint}</p>`);
});

// @req UI-35 DISC-7 IMPR-10 IMPR-11
test("the Views nav, its question and Guardrails' red CI line come above the headline and the key numbers, in every design", () => {
  const s = { improvements: { open: [], kind: null }, discover: { dismissed: [], now: NOW }, canApply: true, scope: {} };
  has(improvementsTop("guardrails", DATA, s), 'aria-label="Improvements views"', "Is anything getting worse?", '<p class="nx-crit-line" id="guard-ci">', "CI on main fails");
  assert.doesNotMatch(improvementsTop("next", DATA, s), /guard-ci/, "the CI line is Guardrails' own");
  assert.doesNotMatch(improvementsTop("guardrails", { ...DATA, wit_briefing: undefined }, s), /guard-ci/, "no line before the briefing answers");
  assert.doesNotMatch(improvementsTop("guardrails", { ...DATA, wit_briefing: { ...clone(), items: [] } }, s), /guard-ci/, "no line while CI on main passes");
  for (const id of ["classic", "samsara", "matrix"]) {
    const p = (PARADIGMS as any[]).find((x) => x.id === id);
    const html = presentView(p, "improvements", DATA, DEFS, { ...s, pic: "guardrails" });
    const at = (part: string) => html.indexOf(part);
    assert.ok(at('aria-label="Improvements views"') >= 0 && at('aria-label="Improvements views"') < at('class="headline"'), `${id}: the nav above the headline`);
    assert.ok(at('id="guard-ci"') >= 0 && at('id="guard-ci"') < at('class="headline"'), `${id}: the CI line above the headline`);
    assert.ok(at('class="headline"') < at('data-metric="guardrails.ok"'), `${id}: the headline above the key numbers`);
    assert.equal(html.split('aria-label="Improvements views"').length, 2, `${id}: the nav once`);
  }
});

// @req DISC-7 UX-2
test("Next shows the same rows with their ranks in Classic, Samsara and Matrix", () => {
  const s = { improvements: { open: [], kind: null }, discover: { dismissed: [], now: NOW }, canApply: true, scope: {}, pic: "next" };
  const ranks = nextRows(B).map((x: any) => String(x.rank));
  for (const id of ["classic", "samsara", "matrix"]) {
    const p = (PARADIGMS as any[]).find((x) => x.id === id);
    const html = presentView(p, "improvements", DATA, DEFS, s);
    assert.deepEqual([...html.matchAll(/<span class="nx-rank" aria-hidden="true">(\d+)<\/span>/g)].map((m) => m[1]), ranks, id);
  }
});

// @req DISC-7 BUD-18
test("Next says what rate turns minutes into dollars, and where to set it", () => {
  has(nextView(DATA, ctx()), '<p class="meta nx-rate" id="next-rate"><span class="nx-rate-long">Minutes are turned into dollars at $100/h, the default. <a href="#practices">Set your rate in Practices</a></span><span class="nx-rate-short">Dollars at $100/h, the default · <a href="#practices">set yours</a></span></p>');
  const own = { ...clone(), rate: { usdPerHour: 150, isDefault: false } };
  has(nextView({ ...DATA, wit_briefing: own }, ctx()), "Minutes are turned into dollars at $150/h, your rate. ", "Dollars at $150/h, your rate · ");
});

// @req TRIAL-4
test("Trials: each trial, a running one with its comparison so far and its day, a finished one with its saved verdict, and Compare anything", () => {
  const d = { trials: [
    { id: 2, name: "Zod", status: "running", startedAt: NOW - 3.5 * 86_400_000, arrived: null, day: 4, days: 14, minSessions: 5, sessions: { before: 4, since: 3 }, verdict: null, decision: null, rows: [{ id: "cost", name: "Cost per prompt", unit: "usd", before: 0.4, since: 0.3, change: -0.1, lo: -0.2, hi: 0.05, clear: false, label: "not yet clear" }] },
    { id: 1, name: "context7", status: "ended", startedAt: NOW - 30 * 86_400_000, arrived: null, sessions: { before: 0, since: 0 }, verdict: { advice: "keep", label: "Helping", headline: "Helping since it arrived (Docs lookups)." }, decision: "keep", rows: [{ id: "calls", name: "Docs lookups", unit: "count", before: 4, since: 1, change: -3, lo: -3.5, hi: -2.5, clear: true, label: "Helping" }] },
  ] };
  const html = trialsView(d, { canChange: true, now: NOW });
  has(html, "Zod", "day 4 of 14", "Sessions since: 3 of 5", "The comparison so far", "Cost per prompt", "not yet clear", "90%");
  has(html, "context7", "you chose to keep", "Helping since it arrived (Docs lookups).", "Docs lookups", "4 → 1");
  has(html, "kept 1 · reverted 0", 'data-act="compare-open"', "a change, its 90% interval and a verdict");
  has(trialsView({ trials: [] }, {}), "No trials yet");
  // Past the sessions a verdict needs: never "51 of 5"; the trial's own day and rules, not the page's.
  const long = { trials: [{ ...d.trials[0], day: 9, days: 21, minSessions: 8, sessions: { before: 60, since: 51 } }] };
  has(trialsView(long, { now: NOW }), "day 9 of 21 · Sessions since: 51, past the 8 needed");
  assert.doesNotMatch(trialsView(long, { now: NOW }), /51 of/);
  assert.match(trialsView(undefined as any, {}), /aria-busy="true"/);
});

// @req DISC-7 IMPR-11
test("Guardrails: the rules once at the latest report's commit, ids in a tooltip, Held back with its problems, or the line saying when it appears", () => {
  const g = { ok: true, at: "f90c6d1aaaa", head: true, results: [{ rule: "coverage.lines", name: "Lines covered never drop", ok: true, detail: "96.8% → 96.8%" }, { rule: "tests.count", name: "No test lost", ok: true, detail: "418 → 419 (declared duplicates: 0)" }] };
  const html = guardView({ ...clone(), guardrails: g }, { backlog: { ranked: [], held: [{ title: "Big one", problems: ["estimated 340 changed lines exceeds 200; split it", "missing hypothesis"] }] } });
  has(html, '<p class="meta" id="guard-at">At f90c6d1, the latest report (HEAD)</p>', '<ul class="plain" id="guard-rules">', 'title="coverage.lines"', "96.8% → 96.8%", "Holds");
  has(html, '<b>Lines covered never drop</b> <span class="meta">96.8% → 96.8%</span>', "<b>No test lost</b>");
  assert.equal(html.split("f90c6d1").length, 2, "the commit named once");
  assert.doesNotMatch(html.replace(/title="[^"]*"/g, ""), /coverage\.lines|tests\.count/, "rule ids only in the tooltip");
  has(html, '<section id="held-back" aria-labelledby="held-h"><h2 id="held-h">Held back</h2>', "Big one", "estimated 340 changed lines exceeds 200; split it; missing hypothesis");
  const notHead = guardView({ ...clone(), guardrails: { ...g, head: false, results: [{ rule: "tests.not-weakened", name: "Tests not weakened", ok: false, detail: "an assertion removed" }] } }, { backlog: { ranked: [], held: [] } });
  has(notHead, "At f90c6d1, the latest report", "Broken", '<p class="meta" id="held-note">Held back appears only when the small-batch rule keeps an improvement out of Next.</p>');
  assert.doesNotMatch(notHead, /\(HEAD\)/);
  has(guardView({ ...clone(), guardrails: null }, undefined), "No guardrail checked yet");
  // While CI on main fails, the red line is above the headline (improvementsTop), not in the body, and the headline says what the rules don't cover.
  assert.doesNotMatch(guardView({ ...clone(), guardrails: g }, undefined), /guard-ci/);
  assert.equal(guardHeadline({ ...clone(), guardrails: g }), "The guardrails hold at f90c6d1; CI on main is failing, which guardrails don't check.");
  assert.equal(guardHeadline({ ...clone(), items: [], guardrails: g }), "The guardrails hold at f90c6d1.");
});

// @req DISC-7 BENCH-7 DISC-13
test("Catalogue: what the project needs, the scan and the benchmarks", () => {
  const html = catalogueView(DATA.wit_discover, undefined, { canChange: true, now: NOW });
  has(html, 'aria-labelledby="need-h"', '<div class="scan">', 'aria-labelledby="bench-h"');
  assert.match(catalogueView(undefined as any, undefined, {}), /aria-busy="true"/);
});

// @req UI-35 DISC-7 IMPR-10
test("one table of Improvements' Views, keyed as PICS is, gives each View its headline, its body and what goes above its headline", () => {
  assert.deepEqual(Object.keys(IMP_VIEWS), PICS.improvements.map((p) => p.key));
  for (const [key, v] of Object.entries(IMP_VIEWS) as [string, any][]) {
    assert.equal(typeof v.headline, "function", `${key}: a headline`);
    assert.equal(typeof v.body, "function", `${key}: a body`);
    assert.ok(v.top === undefined || typeof v.top === "function", `${key}: top, when it has one, is a function`);
    // The page's headline is the table's, for every View.
    assert.equal(headline("improvements", [], DATA, key), IMP_VIEWS[key as keyof typeof IMP_VIEWS].headline(DATA));
  }
  assert.deepEqual(Object.entries(IMP_VIEWS).filter(([, v]: [string, any]) => v.top).map(([k]) => k), ["guardrails"]);
  // Next with no briefing has no headline of its own: the page falls back to the backlog's sentence.
  assert.equal(IMP_VIEWS.next.headline({}), null);
});

// @req DISC-7 UI-35 IMPR-10 IMPR-11 DISC-13
test("Improvements' extras by View, and its key numbers per View", () => {
  const s = { improvements: { open: [], kind: null }, discover: { dismissed: [], now: NOW }, canApply: true, scope: {} };
  for (const pic of ["next", "trials", "guardrails", "catalogue"]) assert.doesNotMatch(improvementsExtra(pic, DATA, s), /Improvements views/, "the nav is above the headline, not in the body");
  has(improvementsExtra("next", DATA, s), 'id="next-list"');
  has(improvementsExtra("trials", DATA, s), "Zod");
  has(improvementsExtra("guardrails", DATA, s), 'id="guard-rules"');
  has(improvementsExtra("catalogue", DATA, s), 'aria-labelledby="need-h"');
  const ids = (pic: string | null) => keyNumbersFor("improvements", pic).map((k: any) => k.id);
  assert.deepEqual(ids(null), ["improvements.minutesPerWeek", "briefing.valueUsdMonth", "trials.open", "guardrails.ok"]);
  assert.deepEqual(ids("next"), ids(null));
  assert.deepEqual(ids("trials"), ["trials.open", "trials.finished", "trials.sessionsSince", "savings.developerHours"]);
  assert.deepEqual(ids("guardrails"), ["guardrails.ok", "trials.lastVerdict", "coverage.lines", "tests.count"]);
  assert.deepEqual(ids("catalogue"), ["discover.value", "discover.needs", "discover.lastScan", "discover.recommendations"]);
  const next = keyNumbers("improvements", DATA, DEFS, "next");
  assert.deepEqual(next.map((n: any) => [n.id, n.value]), [["improvements.minutesPerWeek", 110], ["briefing.valueUsdMonth", 465], ["trials.open", 1], ["guardrails.ok", true]]);
  assert.equal(next[0].name, "Minutes a week to win back");
  assert.equal(next[0].sub, "74 + 36 · ≈55 expected");
  // The minutes and what is expected of them are the server's: the page doesn't count unknown odds itself.
  const sent = { ...clone(), totals: { ...B.totals, minutesPerWeek: 120, expectedMinutesPerWeek: 61 } };
  const fromServer = keyNumbers("improvements", { ...DATA, wit_briefing: sent }, DEFS, "next")[0];
  assert.deepEqual([fromServer.value, fromServer.sub], [120, "74 + 36 · ≈61 expected"]);
  assert.equal(next[3].display, "Holding");
  assert.equal(next[3].sub, "4 of 4 at f90c6d1, the latest report (HEAD)");
  // Trials: Running, Finished and Sessions since, each with the trial's own rules.
  const trials = keyNumbers("improvements", DATA, DEFS, "trials");
  assert.deepEqual(trials.slice(0, 3).map((n: any) => [n.value, n.display ?? null, n.sub]), [[1, "1", "Zod, day 6 of 14"], [0, "kept 0 · reverted 0", "none finished yet"], [2, "2 of 5", "needed on each side before a verdict"]]);
  const ended = (decision: string, name: string, endedAt: number) => ({ ...DATA.wit_discover.trials[0], id: name, name, status: "ended", decision, endedAt, verdict: { advice: decision, label: "Helping", headline: `${name} helped.` } });
  const both = { ...DATA.wit_discover, trials: [ended("keep", "context7 MCP", NOW - 12 * 86_400_000), ended("revert", "prettier hook", NOW - 2 * 86_400_000)] };
  const done = keyNumbers("improvements", { ...DATA, wit_discover: both }, DEFS, "trials");
  assert.deepEqual(done.slice(0, 3).map((n: any) => [n.display ?? null, n.sub]), [["0", "none running"], ["kept 1 · reverted 1", "context7 MCP kept · prettier hook reverted"], ["–", "no trial running"]]);
  // Finished's Why?: each ended trial, newest first, with its decision, day and verdict.
  const finishedWhy = KEY_NUMBERS.improvements.trials[1].driver({ wit_discover: both });
  has(finishedWhy, "prettier hook <span class=\"meta\">reverted, 29 Nov · prettier hook helped.</span>", "context7 MCP <span class=\"meta\">kept, 19 Nov · context7 MCP helped.</span>");
  assert.ok(finishedWhy.indexOf("prettier hook") < finishedWhy.indexOf("context7 MCP"), "newest first");
  const past = keyNumbers("improvements", { ...DATA, wit_discover: { ...DATA.wit_discover, trials: [{ ...DATA.wit_discover.trials[0], sessions: { before: 9, since: 7 } }] } }, DEFS, "trials")[2];
  assert.equal(past.display, "7, past the 5 needed");
  // Guardrails: Holding, the last trial's verdict (linked to Trials), then the rules' own figures.
  const guard = keyNumbers("improvements", { ...DATA, wit_discover: both }, DEFS, "guardrails");
  assert.deepEqual([guard[1].name, guard[1].display, guard[1].sub, guard[1].subHref], ["Last trial's verdict", "Reverted", "prettier hook, 29 Nov · prettier hook helped.", "#improvements?pic=trials"]);
  assert.deepEqual([keyNumbers("improvements", DATA, DEFS, "guardrails")[1].display, keyNumbers("improvements", DATA, DEFS, "guardrails")[1].sub], ["None yet", "no trial has finished"]);
  // The latest ended trial was kept: "Kept", with its name and day.
  const keptLast = { ...DATA.wit_discover, trials: [ended("revert", "prettier hook", NOW - 12 * 86_400_000), ended("keep", "context7 MCP", NOW - 2 * 86_400_000)] };
  const kept = keyNumbers("improvements", { ...DATA, wit_discover: keptLast }, DEFS, "guardrails")[1];
  assert.deepEqual([kept.value, kept.display, kept.sub], ["keep", "Kept", "context7 MCP, 29 Nov · context7 MCP helped."]);
  // Holding's Why? lists the rules by name from the briefing, without the Tests page's answer.
  const why = KEY_NUMBERS.improvements.guardrails[0].driver({ wit_briefing: B });
  has(why, "Lines covered never drop", "No test lost", "Tests not weakened", "91.2% → 91.2%");
  assert.equal(KEY_NUMBERS.improvements.guardrails[0].driver({}), "");
  // Catalogue: the needs found, and the last scan with its candidates.
  const needs = [{ id: "lsp", label: "A language server", evidence: "TypeScript read 40 times", candidates: 2 }, { id: "cache", label: "Better cache use", evidence: "62% from cache", candidates: 0 }];
  const catN = (d: any) => keyNumbers("improvements", { ...DATA, wit_discover: d }, DEFS, "catalogue");
  const withNeeds = catN({ ...DATA.wit_discover, needs, catalog: { fetchedAt: NOW - 2 * 3_600_000, stale: false, listings: 214 } });
  assert.deepEqual([withNeeds[1].value, withNeeds[1].sub, withNeeds[2].sub], [2, "2 needs found · 0 in trial", "214 candidates"]);
  // A need is in trial while a trial of one of its candidates is open (the server's trial on the need); Discover finds only gaps, so none is "met".
  const trialled = catN({ ...DATA.wit_discover, needs: [{ ...needs[0], trial: 4 }, { ...needs[1], trial: null }] });
  assert.equal(trialled[1].sub, "2 needs found · 1 in trial");
  assert.equal(catN({ ...DATA.wit_discover, needs: [needs[0]] })[1].sub, "1 need found · 0 in trial");
  const needsWhy = KEY_NUMBERS.improvements.catalogue[1].driver({ wit_discover: { needs: [{ ...needs[0], trial: 4 }, needs[1]] } });
  has(needsWhy, "A language server <span class=\"meta\">TypeScript read 40 times · 2 listings fit · in trial</span>", "Better cache use <span class=\"meta\">62% from cache · 0 listings fit</span>");
  assert.ok(withNeeds[2].value >= 2, "hours since the scan");
  assert.match(withNeeds[2].display, /ago$/);
  const none = catN({ ...DATA.wit_discover, needs: [], catalog: { fetchedAt: null, stale: true, listings: 0 } });
  assert.deepEqual([none[1].value, none[1].sub, none[2].display, none[2].sub], [0, "no gaps found", "Never", "scan the registries"]);
  assert.match(catalogueHeadline({ ...DATA.wit_discover, needs }), /^2 needs \(A language server, Better cache use\); \d+ recommendations?; /);
  const cat = (d: any) => keyNumbers("improvements", { ...DATA, wit_discover: d }, DEFS, "catalogue")[0];
  assert.deepEqual([cat(DATA.wit_discover).display, cat(DATA.wit_discover).sub], ["≈$12.00/mo", "Playwright MCP"]);
  const keepOnly = { ...DATA.wit_discover, recommendations: [{ ...DATA.wit_discover.recommendations[0], id: "keep:x", kind: "keep", title: "Keep x", value: { monthly: 57, low: null, high: null, basis: "" } }] };
  assert.deepEqual([cat(keepOnly).display, cat(keepOnly).sub], ["Not priced", "none of its changes has a value yet"], "Catalogue's value never names a Keep");
  // The page itself: the headline is Next's, the nav is drawn, the other Views aren't.
  const page = renderSummary("improvements", DATA, DEFS, { ...s, pic: "next" });
  has(page, "After the 2 critical items, start with", 'id="next-list"');
  assert.doesNotMatch(page, /id="guard-rules"/);
});

// @req DISC-7 TRIAL-4
test("each View with less to show: a row with no confidence, effort, basis or undo; Next before the tools answer; trials without rows, a day or a verdict; guardrails with no commit or detail; nothing priced", () => {
  // A row with nothing known beyond its title and how: Sure, Effort · undo show –, and its details no basis or undo line.
  const bare = { ...nextRows(B).find((x: any) => x.id === "success-check"), confidence: null, effort: null, undo: null, basis: null };
  const row = nextRow(bare, ctx({ open: ["success-check"] }), [], []);
  has(row, "<dt>Sure</dt><dd>–</dd>", "<dt>Effort · undo</dt><dd>–</dd>", "<h4>How to do it, and how to undo it</h4>");
  assert.doesNotMatch(row, /Undo: |<p class="meta">null/);
  // Next before the briefing: the skeleton; with only the briefing (no Discover, no actions, nothing dismissed yet): every row.
  assert.match(nextView({}, ctx()), /aria-busy="true"/);
  const only = nextView({ wit_briefing: B }, { open: [], kind: null, canApply: false });
  assert.equal([...only.matchAll(/<li id="next-/g)].length, nextRows(B).length);
  // Trials: a waiting one with no day yet counts from when it started; a ready one with its own rows (a share, a count,
  // a figure missing, an interval not yet known); an ended one reverted, one with an unknown verdict, one with none saved.
  const T = (o: Record<string, unknown>) => ({ id: 9, name: "t", status: "ended", startedAt: NOW - 2 * 86_400_000, arrived: null, day: 2, days: 14, minSessions: 5, sessions: { before: 5, since: 5 }, verdict: null, decision: "revert", rows: [], ...o });
  const ready = T({ id: 3, name: "Ready", status: "ready", decision: null, arrived: { at: NOW - 1.5 * 86_400_000 }, rows: [
    { id: "cache", name: "Input served from cache", unit: "pct", before: 0.9, since: 0.92, change: 0.02, lo: null, hi: null, clear: false, label: "not yet clear" },
    { id: "files", name: "Code files per commit", unit: "count", before: 1.24, since: null, change: null, lo: null, hi: null, clear: false, label: "not yet clear" },
    { id: "odd", name: "Something else", unit: "other", before: 1200, since: 1100, change: -100, lo: -150, hi: -50, clear: true, label: "better" },
  ] });
  const html = trialsView({ trials: [ready, T({ id: 4, name: "Rev", verdict: { advice: "revert", label: "Hurting", headline: "Hurting." } }), T({ id: 5, name: "Odd", verdict: { advice: "none", label: "Unclear", headline: "Unclear." } }), T({ id: 6, name: "None" })] }, { now: NOW });
  has(html, "day 2 of 14", "90.0% → 92.0%", "1.2 → –", "too few sessions for an interval", "1.2k → 1.1k", "90%: -150 to -50", "Hurting.", "Unclear.");
  assert.doesNotMatch(html, /data-trial="6"/, "an ended trial with no verdict and no rows has nothing more to show");
  has(trialsView({ trials: [T({ id: 7, status: "running", decision: null, day: null })] }), '<p class="meta">Sessions since: 5, past the 5 needed'); // no day sent: no day shown
  assert.equal(trialsHeadline(undefined), "No trials yet: start one from a Try row in Next.");
  assert.equal(trialsHeadline({ trials: [ready, T({ id: 4 })] }), "1 trial running; 1 finished (kept 0 · reverted 1).");
  // Guardrails with no commit known, a rule with no detail, and no CI line: the latest report, Holds or Broken in words.
  const g = { ok: false, at: null, head: false, results: [{ rule: "coverage.lines", name: "Lines covered never drop", ok: true, detail: "" }, { rule: "tests.count", name: "No test lost", ok: false, detail: "" }] };
  const quiet = { ...clone(), items: [], guardrails: g };
  assert.equal(guardAt(g), "the latest report");
  has(guardView(quiet, undefined), "At the latest report", '</b> <span class="meta">holds</span></li>', '</b> <span class="meta">broken</span></li>');
  assert.equal(guardView(null as any, undefined), '<p class="meta">No guardrail checked yet: they compare the latest test and coverage report with the one before.</p>');
  assert.equal(guardHeadline(quiet), "1 guardrail broken.");
  assert.equal(guardHeadline({ ...quiet, guardrails: { ...g, at: "f90c6d1aaaa", results: [g.results[0]] } }), "The guardrails hold at f90c6d1.");
  assert.equal(guardHeadline(undefined), "No guardrail checked yet.");
  // Catalogue with nothing priced, and before Discover answers.
  const unpriced = { ...DATA.wit_discover, recommendations: DATA.wit_discover.recommendations.map((r: any) => ({ ...r, value: { ...r.value, monthly: null } })) };
  assert.equal(catalogueTop(undefined), null);
  assert.match(catalogueHeadline(unpriced), /recommendations?; none has a value yet\.$/);
  assert.equal(catalogueHeadline(undefined), "Nothing to recommend yet: scan the registries, or come back after more sessions.");
});
