// Practices' four Views (2.16 §1): the Views nav, each View's headline, By practice's rate line,
// Needs a look, shared carriers, each card's own tools and cost, "Turn the other n on", the toggle
// panel and its OVERLAPS table, Tools' filters and scope tables, Machine, and the merge notices.
import assert from "node:assert/strict";
import { test } from "node:test";
import { DEFINITIONS } from "../src/core/definitions.ts";
import { FLOW_TEXT, mergeNotice, mergeShown, mergeText, MERGE_KEY_216, MERGE_TEXT } from "../web/src/code/notices.js";
import { KEY_NUMBERS, keyNumbers, parseHash, renderSummary } from "../web/src/nav.js";
import {
  approxUsd, cardTools, linkNames, practicesHeadlineHtml, usageChart, gainDriver, needsLook, OVERLAPS, overlapsFor, overlapWith, PR_FIRST, practicesExtra, practicesHeadline, practicesTop, prTime, prWindow,
  rateLine, renderPracticeTools, sharedLine, togglePanel, turnOthersOn,
} from "../web/src/practices.js";
import { renderItems, renderMachine, renderPractices } from "../web/src/views.js";
import { statusDot, statusMark } from "../web/src/briefing.js";
import { viewModel } from "../web/src/paradigms/model.js";
import { presentView } from "../web/src/paradigms/index.js";
import { samsaraParadigm } from "../web/src/paradigms/samsara.js";
import { matrixParadigm } from "../web/src/paradigms/matrix.js";
import { PICS } from "../web/src/code/pics.js";
import { fmtBytes } from "../web/src/format.js";
import { cost, tool, card, slow, missed, big, skill, TOOLS, tools, CARDS, P, PA } from "./practices-fixtures.ts";

const defs = DEFINITIONS as any[];

// @req PRAC-10
test("the Practices Views are links in one nav, the open one aria-current, each with its question; an unknown View is By practice", () => {
  const nav = practicesTop("tools");
  assert.match(nav, /^<nav class="cv-lens pr-views" aria-label="Practices views">/);
  assert.match(nav, /<a href="#practices" data-pic="cards">By practice<\/a><a href="#practices\?pic=tools" data-pic="tools" aria-current="page">Tools<\/a><a href="#practices\?pic=products" data-pic="products">Products<\/a><a href="#practices\?pic=machine" data-pic="machine">Machine<\/a><\/nav>/);
  assert.equal((nav.match(/aria-current/g) ?? []).length, 1);
  assert.match(practicesTop("bogus"), /data-pic="cards" aria-current="page"/);
  assert.match(practicesTop("cards", { href: (k: string) => `/x/${k}` }), /href="\/x\/machine"/, "the page's own links keep its scope");
});

// @req PRAC-10
test("money and time read plainly: ≈ with a real minus, the plainest unit, the window in words", () => {
  assert.deepEqual([approxUsd(-113.33), approxUsd(146.67), approxUsd(null), approxUsd(Infinity)], ["≈−$113", "≈$147", "–", "–"]);
  assert.deepEqual([prTime(9_360_000), prTime(720_000), prTime(41_000), prTime(6_240)], ["2.6 h", "12 min", "41 s", "6.2 s"]);
  assert.deepEqual([prWindow({ range: "7d" }), prWindow({ range: "all" }), prWindow({}), prWindow(null)], ["7 days", "everything recorded", "30 days", "30 days"]);
});

// @req PRAC-10
test("each View has its own headline: By practice the net, Tools what needs a look, Products who worked most, Machine the load and tests", () => {
  const d = { wit_practices: P };
  assert.equal(practicesHeadline("cards", d), "3 practices on, net ≈−$113 of your time in 30 days: coverage-gate's 2.6 h of waiting outweighs what they save; also practice-tests missed 2 of 9 tasks and scout runs on Opus, mostly light work.");
  const gain = { wit_practices: { ...P, on: 1, tools: { ...tools, tools: [], net: { ...tools.net, netUsd: 40 } } } };
  assert.equal(practicesHeadline("cards", gain), "1 practice on, net ≈$40.00 of your time in 30 days: they save more than their tools' waiting costs.");
  const even = { wit_practices: { ...P, tools: { ...tools, tools: [], net: { ...tools.net, netUsd: 0, spentOn: [] } } } };
  assert.equal(practicesHeadline("cards", even), "3 practices on, net ≈$0 of your time in 30 days.");
  assert.equal(practicesHeadline("cards", {}), null);
  assert.equal(practicesHeadline("tools", d), "3 tools need a look: coverage-gate (p95 41 s, over Stop's 10 s budget), practice-tests (missed 2 of 9 tasks) and scout (on Opus, mostly light work).");
  assert.equal(practicesHeadline("tools", { wit_practices: { ...P, tools: { ...tools, tools: [slow] } } }), "1 tool needs a look: coverage-gate (p95 41 s, over Stop's 10 s budget).");
  assert.equal(practicesHeadline("tools", { wit_practices: { ...P, tools: { ...tools, tools: [tool()] } } }), "1 tools, none needs a look.");
  assert.equal(practicesHeadline("tools", {}), null);
  const products = (list: unknown[]) => practicesHeadline("products", { wit_products: { products: list } });
  assert.equal(products([{ label: "Claude Code", sessions: 12 }, { label: "Codex CLI", sessions: 30 }, { label: "Aider", sessions: 0 }]), "2 AI products worked here; Codex CLI the most, with 30 sessions.");
  assert.equal(products([{ label: "Claude Code", sessions: 1 }]), "1 AI product worked here; Claude Code the most, with 1 session.");
  assert.equal(products([]), "No AI product worked here in this range.");
  assert.equal(practicesHeadline("products", {}), null);
  const machine = (m: object, p50: number | null) => practicesHeadline("machine", { wit_resources: { machine: m, commands: { test: { p50 } } } });
  assert.equal(machine({ now: { cpu: 41.6 }, diskFree: 25, diskTotal: 100 }, 41_000), "This machine is at 42% load, 25% of its disk free; tests take 41 s at the median.");
  assert.equal(machine({ now: null, diskFree: null, diskTotal: 100 }, null), "This machine is at no load sampled yet; tests take – at the median.");
  assert.equal(machine({ now: null, diskFree: 3, diskTotal: 0 }, null), "This machine is at no load sampled yet; tests take – at the median.");
  assert.equal(practicesHeadline("machine", {}), null);
});

// @req PRAC-10
test("By practice's extra: the rate line and Needs a look once the tools are read; the other Views have none", () => {
  const html = practicesExtra("cards", { wit_practices: P }, { canToggle: true });
  assert.ok(html.startsWith('<div class="pr-rate">'));
  assert.match(html, /<h2 id="pr-needs-h">Needs a look \(1\)<\/h2>/);
  assert.equal(practicesExtra("cards", { wit_practices: { ...P, tools: undefined } }), "");
  for (const pic of ["tools", "products", "machine"]) assert.equal(practicesExtra(pic, { wit_practices: P }), "", pic);
});

// @req PRAC-10
test("the rate line: your time per hour, (default) with the warn mark, and Change opens the form, or says how to change it read-only", () => {
  const html = rateLine({ usdPerHour: 100, isDefault: true }, { canToggle: true });
  assert.match(html, /Your time: <b>\$100\/h<\/b> \(default\)<\/span> · <details class="pr-rate-d"><summary>Change<\/summary><form class="pr-rate-f" data-rate-form>/);
  assert.match(html, /<input type="number" min="1" step="1" name="usd" value="100" inputmode="decimal">/);
  assert.match(html, /The default rate is in use/);
  assert.match(html, /~\/\.claude\/wit\/rates\.json/);
  const mine = rateLine({ usdPerHour: 150, isDefault: false });
  assert.ok(!mine.includes("(default)") && !mine.includes("default rate"));
  assert.match(mine, /Open the dashboard with wit serve to change it\./);
  assert.ok(!mine.includes("data-rate-form"));
});

// @req PRAC-10
test("Needs a look lists each practice with its reasons and a link to its card; none, nothing", () => {
  const html = needsLook(P);
  assert.match(html, /<b>COVERAGE<\/b> <span class="meta">coverage-gate: p95 41 s, over Stop's 10 s budget; its tools cost more than it saves<\/span> <a href="#practices\?pic=cards&amp;item=coverage">Go to the card →<\/a>/);
  assert.match(needsLook(P, { link: (x: any) => `#L-${x.item}` }), /href="#L-coverage"/);
  assert.equal(needsLook({ ...P, tools: { ...tools, needs: [] } }), "");
});

// @req PRAC-10
test("a carrier several practices share is named once above the cards, with the practices it carries", () => {
  assert.match(sharedLine(P), /Shared by several practices: <b>practice-tests<\/b> \(TDD and COVERAGE\)\. Each card lists only the tools that carry it alone\./);
  assert.match(sharedLine({ ...P, cards: [] }), /\(tdd and coverage\)/, "a practice the answer doesn't list keeps its id");
  assert.equal(sharedLine({ ...P, tools: { ...tools, shared: [] } }), "");
  assert.equal(sharedLine({ cards: [] }), "");
});

// @req PRAC-10
test("each card's own tools with their numbers, its tools' cost and net, warn marks with reasons and next steps, and how it was worked out", () => {
  const cov = cardTools(card("coverage"), P);
  assert.match(cov, /<div class="eyebrow">Its own tools<\/div><ul class="plain pr-tools"><li class="pr-tool warn">/);
  assert.match(cov, /<b>coverage-gate<\/b> <span class="meta">40 runs · p95 41 s · 3 blocks · 1 worked around<\/span> <span class="pr-why">p95 41 s, over Stop's 10 s budget<\/span>/);
  assert.match(cov, /<a class="pr-next" href="#improvements\?pic=next&amp;item=slow-hook-coverage-gate">Improvements › Next →<\/a>/);
  assert.match(cov, /<p class="pr-cost warn">.*Its tools cost: ≈2\.6 h waiting \(≈\$260\) in 30 days · net ≈−\$250 <span class="pr-why">Helping, but its tools cost more than it saves<\/span>/);
  assert.match(cov, /<summary>How worked out<\/summary><p class="note">Task time saved with it on: 4–8 min in 30 days \(the difference in task duration, Claude's wall time, over 12 tasks\); midpoint 6 min × your rate = ≈\$10\.00\. Task time saved × your rate assumes you wait on the task\. Its tokens are apart: \$0 saved\.<\/p>/);
  const tdd = cardTools(card("tdd"), P);
  assert.match(tdd, /none of its own \(only the shared carriers above\)/);
  assert.match(tdd, /Its tools cost: no hooks of its own, so no waiting · net ≈\$25\.00<\/p>/);
  assert.ok(!tdd.includes("pr-cost warn"));
  const solid = cardTools(card("solid"), P);
  assert.match(solid, /<b>lint<\/b> <span class="meta">no runs · matched by name<\/span><\/li>/);
  assert.match(solid, /no waiting \(SessionStart hooks aren't counted as waits\) · no saving in dollars to net it against/);
  assert.ok(!solid.includes("How worked out"));
  assert.match(cardTools(card("plan"), P), /none of its own<\/span>/);
  assert.equal(cardTools(card("router"), P), "", "the router card has its own section");
  assert.equal(cardTools(card("tdd"), { ...P, tools: undefined }), "");
  // A missed agent links its missed tasks, each in the session it fell in.
  const own = { ...P, tools: { ...tools, own: { tdd: [missed, { ...missed, id: "a2", misses: [], warn: { ...(missed.warn as any), item: null } }] } } };
  const m = cardTools(card("tdd"), own);
  assert.match(m, /<details class="pr-missed"><summary>See the 2 missed tasks →<\/summary><ul class="plain"><li><a href="#practices\?pic=tools&amp;session=s-1">s-1<\/a> <span class="meta">2026-12-20 09:30<\/span><\/li><li><a href="#practices\?pic=tools">a session<\/a>/);
  assert.match(cardTools(card("tdd"), { ...own, tools: { ...own.tools, own: { tdd: [{ ...missed, misses: [missed.misses[0]] }] } } }), /See the 1 missed task →/);
  assert.match(m, /<b>practice-tests<\/b> <span class="meta">7 runs<\/span> <span class="pr-why">missed 2 of 9 tasks<\/span><\/li>/, "missed with nothing to list and no improvement: no next step");
});

// @req PRAC-14
test("the Turn the other n on button is disabled read-only and gone when every practice is on", () => {
  assert.match(turnOthersOn(P, { canToggle: true }), /3 of 4 are on\.<\/p><\/div><button type="button" class="btn" data-act="practice-all" data-on="true">Turn the other 1 on<\/button>/);
  assert.match(turnOthersOn(P), /data-on="true" disabled>Turn the other 1 on/);
  assert.equal(turnOthersOn({ cards: [card("a")] }), '<div class="pr-all"><p class="meta">All 1 practices are on.</p></div>');
});

// @req PRAC-38
test("OVERLAPS is one table: each entry names the practices it ties, its kind and what switching off or on does; the router's entry only leads from the router or onto a reviewer", () => {
  for (const o of OVERLAPS as any[]) {
    const ids = overlapWith(o, PA);
    assert.ok(o.id && ids.length && o.kind && typeof o.how(PA) === "string" && o.how(PA).length > 20, o.id);
    for (const id of ids) for (const on of [[], ids]) for (const dir of ["off", "on"]) assert.equal(typeof o[dir](id, on, PA), "string", `${o.id} ${id} ${dir}`);
  }
  const ids = (id: string, dir: string) => overlapsFor(id, dir, PA).map((o: any) => o.id);
  assert.deepEqual(ids("tdd", "off"), ["reviewer"]);
  assert.deepEqual(ids("tdd", "on"), ["reviewer", "judgement"]);
  assert.deepEqual(ids("coverage", "off"), ["reviewer", "per-req"]);
  assert.deepEqual(ids("plan", "off"), ["approval", "autonomy", "order"]);
  assert.deepEqual(ids("router", "off"), ["judgement"]);
  assert.deepEqual(ids("research", "on"), ["order"]);
  assert.deepEqual(ids("mockup", "on"), ["approval"]);
  assert.deepEqual(ids("ship", "off"), []);
  const say = (o: string, dir: string, id: string, on: string[]) => (OVERLAPS as any[]).find((x) => x.id === o)[dir](id, on, PA);
  assert.equal(say("reviewer", "off", "tdd", ["tdd", "coverage"]), "practice-tests keeps running for COVERAGE; it stops only when all three are off.");
  assert.equal(say("reviewer", "off", "tdd", ["tdd"]), "practice-tests stops: all three would be off.");
  assert.equal(say("reviewer", "on", "pyramid", ["tdd", "coverage"]), "practice-tests already runs for TDD and COVERAGE; it checks this too, in the same run.");
  assert.equal((OVERLAPS as any[]).find((x) => x.id === "reviewer").how(PA), "TDD, COVERAGE and PYRAMID share one reviewer, practice-tests.");
  assert.match((OVERLAPS as any[]).find((x) => x.id === "judgement").how(PA), /\(practice-tests, practice-design, practice-requirements\)\.$/);
  assert.equal(say("reviewer", "on", "pyramid", []), "practice-tests starts running: none of the three is on now.");
  assert.match(say("per-req", "off", "coverage", []), /What goes is the gate on every line and branch/);
  assert.match(say("per-req", "off", "requirements", []), /what goes is practice-requirements' check/);
  assert.match(say("per-req", "on", "coverage", []), /this adds every line and branch/);
  assert.match(say("per-req", "on", "requirements", []), /this adds practice-requirements' check/);
  assert.equal(say("approval", "off", "plan", []), "Work stops for approval only where Mockup asks.");
  assert.equal(say("approval", "off", "mockup", []), "Work stops for approval only where Plan first asks.");
  assert.match(say("approval", "on", "plan", ["mockup"]), /^Mockup is on/);
  assert.match(say("approval", "on", "plan", []), /^Mockup is off/);
  assert.match(say("approval", "on", "mockup", []), /asks once, with the mockup/);
  assert.match(say("order", "off", "research", []), /research's tokens up front go/);
  assert.match(say("order", "off", "plan", []), /nothing waits for a plan/);
  assert.match(say("order", "on", "plan", ["research"]), /^Research first is on/);
  assert.match(say("order", "on", "plan", []), /^Research first is off/);
  assert.match(say("order", "on", "research", []), /^Research runs before the plan/);
  assert.match(say("judgement", "on", "router", []), /^The router may move/);
  assert.match(say("judgement", "on", "tdd", []), /^The model router is on/);
});

// @req PRAC-38
test("the toggle panel: a dialog beside the card (a modal sheet on a phone) with the overlaps, the trade-off measured or not yet, also-switch-off hooks, Cancel and Confirm", () => {
  const covOn = togglePanel(card("coverage"), P);
  assert.match(covOn, /^<div class="pr-panel" id="pr-panel-coverage" role="dialog" aria-modal="false" aria-labelledby="pr-panel-coverage-h"><h3 id="pr-panel-coverage-h">Switch COVERAGE off\?<\/h3><h4>It overlaps with \(2\)<\/h4>/);
  assert.match(covOn, /<li><b>Share a reviewer<\/b><p class="note">TDD and COVERAGE share one reviewer, practice-tests\.<\/p><p>practice-tests keeps running for TDD; it stops only when both are off\.<\/p><\/li>/);
  assert.match(covOn, /<h4>The trade-off, if the next 30 days run like the last 30 days<\/h4><dl class="pr-trade"><dt>Waiting<\/dt><dd>≈2\.6 h on its own tools \(≈\$260\)<\/dd><dt>Task time<\/dt><dd>4–8 min saved with it on<\/dd><dt>Rework<\/dt><dd>not measured yet<\/dd><dt>Cost<\/dt><dd>not measured yet<\/dd><dt>Net<\/dt><dd>≈−\$250<\/dd><\/dl>/);
  assert.match(covOn, /<label class="pr-also"><input type="checkbox" data-also="hook:project:gate" data-expect="e1"> Also switch off coverage-gate <span class="meta">\(this project's hook; its waiting stops only then\)<\/span><\/label>/);
  assert.match(covOn, /<button type="button" class="btn" data-act="practice-cancel" data-id="coverage">Cancel<\/button><button type="button" class="btn primary" data-act="practice-confirm" data-id="coverage" data-on="false">Switch off<\/button><\/div><\/div>$/);
  const sheet = togglePanel(card("solid", { on: false, shared: { rework: [10, 25] } }), P, { modal: true });
  assert.match(sheet, /class="pr-panel sheet" id="pr-panel-solid" role="dialog" aria-modal="true"/);
  assert.match(sheet, /Switch SOLID on\?<\/h3><h4>It overlaps with \(1\)<\/h4>[^]*May weaken<\/b>/);
  assert.match(sheet, /<dt>Waiting<\/dt><dd>none from its own tools<\/dd>[^]*<dt>Rework<\/dt><dd>10% of tasks redone with it, 25% without<\/dd>/);
  assert.ok(!sheet.includes("Also switch off"), "nothing to also switch when switching on");
  // An overlap that pulls against something outside the practices names it.
  assert.match(togglePanel(card("plan"), P), /<li><b>Pulls against<\/b> <span class="meta">Long autonomous goals and delegated builders<\/span>/);
  const plain = togglePanel(card("ship", { label: "Ship <it>", shared: { rework: [5, null] } }), { ...P, tools: undefined });
  assert.match(plain, /<h4>It overlaps with \(0\)<\/h4><p class="note">No other practice does the same work\.<\/p>/);
  assert.match(plain, /Switch Ship &lt;it&gt; off\?/);
  assert.equal((plain.match(/not measured yet/g) ?? []).length, 5, "every row not measured yet");
  const tdd = togglePanel(card("tdd"), { ...P, tools: { ...tools, own: { tdd: [tool({ id: "h2", expect: undefined }), tool({ id: "h3", group: "wit" }), tool({ id: "h4", on: false }), tool({ id: "h5", kind: "skill" })] } } });
  assert.match(tdd, /<dt>Cost<\/dt><dd>\$12\.50 of tokens saved with it on<\/dd><dt>Net<\/dt><dd>≈\$25\.00<\/dd>/);
  assert.equal((tdd.match(/data-also=/g) ?? []).length, 1, "only this project's own hooks that are on");
  assert.match(tdd, /data-also="h2" data-expect=""/);
});

// @req PRAC-39 UI-29
test("Tools: Needs a look first, filters by kind and status with counts (selects on a phone), then the three scope tables", () => {
  const html = renderPracticeTools(P);
  assert.ok(html.startsWith('<section class="pr-needs" aria-labelledby="pr-tneeds-h"><h2 id="pr-tneeds-h">Needs a look (3)</h2>'));
  assert.match(html, /<div class="seg" role="group" aria-label="Kind"><button type="button" data-act="pr-filter" data-f="kind" data-v="all" aria-pressed="true">All 4<\/button><button type="button" data-act="pr-filter" data-f="kind" data-v="hook" aria-pressed="false">Hooks 1<\/button>/);
  assert.match(html, /<div class="seg" role="group" aria-label="Status"><button type="button" data-act="pr-filter" data-f="status" data-v="any" aria-pressed="true">Any status<\/button><button type="button" data-act="pr-filter" data-f="status" data-v="active" aria-pressed="false">Active<\/button><button type="button" data-act="pr-filter" data-f="status" data-v="missed" aria-pressed="false">Missed 1<\/button><button type="button" data-act="pr-filter" data-f="status" data-v="idle" aria-pressed="false">Idle 1<\/button><\/div>/);
  assert.match(html, /<select data-act="pr-filter-sel" data-f="kind"><option value="all" selected>All 4<\/option>/);
  assert.match(html, /<select data-act="pr-filter-sel" data-f="status"><option value="any" selected>Any status<\/option><option value="active">Active<\/option><option value="missed">Missed 1<\/option>/);
  const at = (s: string) => html.indexOf(s);
  assert.ok(at('id="pr-scope-wit"') < at('id="pr-scope-project"') && at('id="pr-scope-project"') < at('id="pr-scope-home"'));
  assert.match(html, /<thead><tr><th scope="col">On<\/th><th scope="col">Name<\/th><th scope="col">Kind<\/th><th scope="col">Wit's usage check<\/th><th scope="col" class="num">Runs<\/th><th scope="col" class="num">p95<\/th><th scope="col" class="num">Blocks \(around\)<\/th><th scope="col">Skill hints<\/th><th scope="col">Practice served<\/th><th scope="col">Agent model fit<\/th><\/tr><\/thead>/);
  assert.match(html, /<tr class="warn"><td><span class="pr-swc"><button type="button" class="pr-sw" role="switch" aria-checked="true" aria-label="This project hook coverage-gate" data-act="item-toggle" data-id="hook:project:gate" data-on="false" data-expect="e1" disabled><\/button><span class="pr-on" aria-hidden="true">On<\/span><\/span><\/td><th scope="row">.*coverage-gate<\/button><\/th><td>hook<\/td><td>active<\/td><td class="num">40<\/td><td class="num">41 s<\/td><td class="num">3 \(1\)<\/td><td>–<\/td><td>COVERAGE<\/td><td>–<\/td><\/tr>/);
  assert.match(html, /practice-tests<\/button><\/th><td>agent<\/td><td>missed 2<\/td><td class="num">7<\/td><td class="num">–<\/td><td class="num">–<\/td><td>–<\/td><td>TDD, COVERAGE<\/td><td>fits<\/td>/);
  assert.match(html, /scout<\/button><\/th><td>agent<\/td>[^]*<td>no practice<\/td><td>on Opus, mostly light work<\/td>/);
  // A home item: read-only, where to change it, never a switch.
  assert.match(html, /<p class="note">Set in your home folder \(~\/\.claude\): shown here, changed there\.<\/p>/);
  assert.match(html, /<td><span class="pr-ro">.*On · set in ~\/\.claude; change it there<\/span><\/td><th scope="row"><button[^>]*>lint<\/button> <span class="meta">built in<\/span><\/th><td>skill<\/td><td>idle 30 days<\/td>[^]*<td>3 of 4 followed<\/td><td>SOLID \(matched by name\)<\/td>/);
  assert.ok(!/<td><span class="pr-ro">[^]*?role="switch"[^]*?<\/td><th scope="row"><button[^>]*>lint</.test(html), "a home item has no switch");
  // Each name opens its item's runs, as Setup's coverage rows did (UI-29).
  assert.match(html, /<button type="button" class="link" data-act="pr-open" data-kind="hook" data-name="coverage-gate">coverage-gate<\/button>/);
  assert.match(html, /<b><button type="button" class="link" data-act="pr-open" data-kind="agent" data-name="scout">scout<\/button><\/b>/, "and on a phone's card");
  assert.equal(renderPracticeTools(undefined), '<div class="notice"><p>Waiting for the first numbers…</p></div>');
  assert.equal(renderPracticeTools({ ...P, tools: undefined }), "");
  assert.ok(!renderPracticeTools({ ...P, tools: { ...tools, tools: [tool()], counts: { kind: {}, status: {} } } }).includes("pr-tneeds-h"), "nothing warned, no Needs a look");
  assert.match(renderPracticeTools({ ...P, tools: { ...tools, counts: { kind: {}, status: {} } } }), /Hooks 0<\/button>[^]*Missed 0<\/button>/, "a kind or status with none counts 0");
});

// @req PRAC-39
test("Tools' filters keep the rows of that kind and status, each empty scope says so, and the state reads off the status", () => {
  const hooks = renderPracticeTools(P, { filter: { kind: "hook" } });
  assert.match(hooks, /data-v="hook" aria-pressed="true"/);
  assert.match(hooks, /<option value="hook" selected>Hooks 1<\/option>/);
  assert.match(hooks, /id="pr-scope-wit">Wit <span class="meta">0<\/span><\/h2><p class="meta">None with these filters\.<\/p>/);
  assert.ok(hooks.includes("coverage-gate</button></th>") && !hooks.includes("scout</button></th>"));
  const missedOnly = renderPracticeTools(P, { filter: { status: "missed" } });
  assert.ok(missedOnly.includes("practice-tests</button></th>") && !missedOnly.includes("coverage-gate</button></th>"));
  assert.match(missedOnly, /<option value="missed" selected>Missed 1<\/option>/);
  assert.match(renderPracticeTools({ ...P, tools: { ...tools, tools: [] } }), /id="pr-scope-wit">Wit <span class="meta">0<\/span><\/h2><p class="meta">None\.<\/p>/);
  const off = renderPracticeTools({ ...P, tools: { ...tools, tools: [tool({ on: false, status: "missed", misses: [] }), tool({ id: "h", group: "home", readOnly: true, on: false })] } });
  assert.match(off, /aria-checked="false"[^>]*data-on="true"[^>]*><\/button><span class="pr-on" aria-hidden="true">Off<\/span>[^]*<td>missed<\/td>/);
  assert.match(off, /Off · set in ~\/\.claude/);
});

// @req PRAC-39
test("on a phone each scope is a card list of its first few, with Show all n (aria-expanded, aria-controls) and Show fewer", () => {
  const many = Array.from({ length: PR_FIRST + 2 }, (_, i) => tool({ id: `h${i}`, name: `hook-${i}`, warn: i === 0 ? slow.warn : null }));
  const p = { ...P, tools: { ...tools, tools: many } };
  const html = renderPracticeTools(p);
  assert.match(html, /<ul class="plain pr-cards" id="pr-cards-project"><li class="pr-tcard warn"><div><b><button[^>]*>hook-0<\/button><\/b> <span class="meta">hook · active · 40 runs<\/span><p class="pr-why">.*p95 41 s/);
  assert.equal((html.match(/<li class="pr-tcard[^"]*" hidden>/g) ?? []).length, 2, "past the first few, hidden");
  assert.match(html, /<button type="button" class="btn ghost pr-showall" data-act="pr-show-all" data-g="project" aria-expanded="false" aria-controls="pr-cards-project">Show all 5<\/button>/);
  const all = renderPracticeTools(p, { all: ["project"] });
  assert.ok(!/ hidden>/.test(all));
  assert.match(all, /aria-expanded="true" aria-controls="pr-cards-project">Show fewer<\/button>/);
  assert.ok(!renderPracticeTools(P).includes("pr-show-all"), "a few: no button");
});

// @req PRAC-10 PRAC-14
test("By practice: Turn the other n on, the shared line, h2 groups, each card's own tools, and its toggle panel while open", () => {
  const html = renderPractices({ ...P, cards: CARDS }, { canToggle: true, report: P });
  assert.ok(html.indexOf('data-act="practice-all"') < html.indexOf("pr-carriers") && html.indexOf("pr-carriers") < html.indexOf('<h2 id="pr-g-Testing">'));
  assert.match(html, /<article class="pr-card" data-id="coverage" id="practice-coverage" tabindex="-1">[^]*Its own tools/, "a link to the card focuses it");
  assert.ok(!html.includes('role="dialog"'));
  const open = renderPractices({ ...P, cards: CARDS }, { canToggle: true, report: P, panel: "coverage" });
  assert.match(open, /aria-label="COVERAGE" aria-expanded="true" aria-controls="pr-panel-coverage" data-act="practice-toggle"/);
  assert.match(open, /<div class="pr-panel" id="pr-panel-coverage" role="dialog" aria-modal="false"/);
  assert.match(renderPractices({ ...P, cards: CARDS }, { canToggle: true, report: P, panel: "coverage", modal: true }), /aria-modal="true"/);
});

// @req PRAC-39
test("Machine: when it last updated, the live cadence or paused, Pause live updates (aria-pressed), the resources and the Test and Build command rows; no live region", () => {
  const cmd = (p50: number | null) => ({ p50, p95: p50 && p50 * 2, runs: 4, failed: 1, totalMs: 0 });
  const r = {
    sampledAt: 0, machine: { cores: 8, memTotal: 16 * 1024 ** 3, diskTotal: 1000, now: { cpu: 42.4, rss: 8 * 1024 ** 3 }, diskFree: 50 },
    now: { claude: { cpu: 5, rss: 300 * 1024 ** 2, procs: 3 }, mcp: null, hook: null, tools: null, wit: null }, peak: { claude: 1, mcp: 0, hook: 0, tools: 0, wit: 0 },
    cpu: { machine: [{ at: 1, v: 42 }] }, memory: { machine: [{ at: 1, v: 3 }] }, disk: { at: 0, latest: { project: 900, dependencies: 500, git: 0 }, series: {}, freeSeries: [] },
    commands: { test: cmd(41_000), build: cmd(null), recent: [] },
  };
  const html = renderMachine(r, { at: 1000, now: 6_000 });
  assert.match(html, /^<div class="mc-live"><p class="meta">Updated 5 s ago · every 5 s<\/p><button type="button" class="btn" data-act="machine-pause" aria-pressed="false">Pause live updates<\/button><\/div>/);
  assert.match(html, /<th scope="row">Test commands<\/th><td class="num">41(\.0)? ?s<\/td>/);
  assert.match(html, /<th scope="row">Build commands<\/th>/);
  assert.match(html, /Code › Delivery's Local pipeline counts a different set/);
  assert.ok(!html.includes("aria-live"), "no live region: the numbers update quietly");
  assert.match(renderMachine(r, { paused: true }), /Updated not yet · paused<\/p><button type="button" class="btn" data-act="machine-pause" aria-pressed="true">/);
  assert.match(renderMachine(r, { at: 9_000, now: 1_000 }), /Updated 0 s ago/, "a clock that runs behind never shows a negative age");
  assert.match(renderMachine(r, { at: Date.now() - 2_000 }), /Updated [23] s ago/, "now, when the page doesn't say");
  assert.match(renderMachine(undefined), /Waiting for the first numbers/);
});

// @req UI-26 PRAC-39
test("an old Setup, process, live or resources link has its own merge notice, dismissed under 2.16's key; others keep 2.12's", () => {
  assert.equal(mergeText("setup"), "You opened Setup; it's Practices › Tools now. The other Views are By practice, Products and Machine");
  assert.match(mergeText("live"), /what's running is on Overview, and the Timeline is in Practices › Tools now/);
  assert.match(mergeText("resources"), /^You opened Resources; it's Practices › Machine now/);
  assert.equal(mergeText("quality"), MERGE_TEXT);
  assert.equal(mergeText(null), MERGE_TEXT);
  assert.equal(mergeText("toString"), MERGE_TEXT, "only the variants' own keys");
  assert.match(mergeNotice({ from: "process" }), new RegExp(`data-act="merge-dismiss" data-key="${MERGE_KEY_216}">Dismiss`));
  assert.match(mergeNotice(), /data-act="merge-dismiss">Dismiss/);
  assert.equal(MERGE_KEY_216, "wit-merge-notice-216");
  // Once dismissed, an old Setup, process, live or resources link lands without it; 2.12's links keep their own standing.
  assert.equal(mergeShown({ legacyFrom: "setup", view: "practices", standing: "seen", dismissed216: true }), false);
  assert.equal(mergeShown({ legacyFrom: "setup", view: "practices", standing: "seen" }), true);
  assert.equal(mergeShown({ legacyFrom: "quality", view: "code", standing: "seen", dismissed216: true }), true);
});

// @req UI-26 PRAC-39 UI-35
test("an old Setup or Resources link that names a metric opens its View, and the notice names the View it opened, not the old tab's", () => {
  const says = (hash: string) => { const s = parseHash(hash); return mergeText(s.legacyFrom, s.pic); };
  assert.equal(says("#resources?metric=hooks.p95"), "You opened Resources; it's Practices › Machine now. The metric it named is on Practices › Tools; the other Views are By practice, Products and Machine");
  assert.equal(says("#setup?metric=resources.freeDisk"), "You opened Setup; it's Practices › Tools now. The metric it named is on Practices › Machine; the other Views are By practice, Tools and Products");
  assert.equal(says("#live?metric=products.used"), "You opened Setup's Running now; what's running is on Overview, and the Timeline is in Practices › Tools now. The metric it named is on Practices › Products; the other Views are By practice, Tools and Machine");
  // Landing on the old tab's own View keeps today's words.
  assert.deepEqual([says("#setup"), says("#setup?metric=hooks.p95"), says("#resources?metric=resources.cpu"), says("#process")], [mergeText("setup"), mergeText("setup"), mergeText("resources"), mergeText("process")]);
  // 2.12's and Flow's words don't list Views: a View is no reason to change them.
  assert.deepEqual([mergeText("quality", "map"), mergeText("flow", "map"), mergeText(null, "tools")], [MERGE_TEXT, FLOW_TEXT, MERGE_TEXT]);
  // The page passes the View it landed on.
  const html = renderSummary("practices", { wit_practices: P }, defs, { pic: "tools", notice: { from: "resources" } });
  assert.ok(html.includes(`${says("#resources?metric=hooks.p95")}.`), "the summary's notice names Tools");
});

// @req PRAC-10 UI-9
test("each Practices View's summary: the Views nav on top, its own key numbers and headline, a merge notice for an old link", () => {
  const all = { wit_practices: P, wit_router: { would: { a: { all: 1, week: 0.5 }, b: { all: 60, week: 12 } } } };
  const html = renderSummary("practices", all, defs, { pic: "cards" });
  assert.match(html, /aria-label="Practices views"/);
  assert.match(html, /net ≈−\$113 of your time in 30 days/);
  assert.match(html, /pr-rate/);
  assert.ok(!html.includes("data-rate-form"), "a page that can't change anything says how to");
  assert.match(renderSummary("practices", all, defs, { pic: "cards", canApply: true }), /data-rate-form/, "the page that can change things has the form");
  const tools = renderSummary("practices", all, defs, { pic: "tools", notice: { from: "setup" } });
  assert.match(tools, /data-pic="tools" aria-current="page"/);
  assert.match(tools, /3 tools need a look/);
  assert.match(tools, /You opened Setup; it's Practices › Tools now|You opened Setup; it's Practices › Tools now/);
  assert.deepEqual(keyNumbers("practices", all, defs, "products").map((k: any) => k.id), ["products.used", "products.cost", "products.uses"]);
  assert.deepEqual(keyNumbers("practices", all, defs, "machine").map((k: any) => k.id), ["resources.cpu", "resources.memory", "resources.freeDisk", "commands.testTime"]);
  assert.deepEqual(keyNumbers("practices", {}, defs, "machine").map((k: any) => k.display), ["–", "–", "–", "–"], "nothing read yet");
});

// @req PRAC-39 PROD-13
test("Products' and Machine's key numbers read their answers, each explained by what's behind it; a partial answer shows a dash, never a throw", () => {
  const prodNums = (KEY_NUMBERS.practices as any).products;
  const prod = { wit_products: { products: [{ label: "Claude Code", sessions: 9, cost: 4.5 }, { label: "Codex CLI", sessions: 0, cost: null }], ranking: [{ name: "ship", uses: 8 }, { name: "reviewer", uses: 4 }] } };
  assert.deepEqual(prodNums.map((k: any) => k.get(prod)), [1, 4.5, 12]);
  assert.deepEqual(prodNums.map((k: any) => k.get({})), [null, null, null]);
  assert.equal(prodNums[2].get({ wit_products: { products: [] } }), 0, "no ranking: no uses");
  for (const k of prodNums) {
    assert.match(k.driver(prod), /<|^$/, k.id);
    assert.equal(typeof k.driver({}), "string", k.id);
    assert.equal(typeof k.driver({ wit_products: { products: [] } }), "string", k.id);
  }
  assert.match(prodNums[0].driver(prod), /Claude Code/);
  assert.match(prodNums[2].driver(prod), /ship/);
  const mc = (KEY_NUMBERS.practices as any).machine;
  const res = { wit_resources: { machine: { now: { cpu: 41 }, diskFree: 25, diskTotal: 100 }, now: { claude: { cpu: 5, rss: 300 }, mcp: null }, disk: { latest: { project: 900, git: 0 } }, commands: { test: { p50: 2000, runs: 4, failed: 1 }, build: { p50: null } } } };
  // CPU use is the processes' (Σ CPU %, as a share: 5% here), not the machine's load; memory is in bytes.
  assert.deepEqual(mc.map((k: any) => k.get(res)), [0.05, 300, 0.25, 2000]);
  assert.deepEqual(keyNumbers("practices", { wit_resources: { ...res.wit_resources, now: { claude: { cpu: 5, rss: 8 * 1024 ** 3 } } } }, defs, "machine").map((k: any) => k.display).slice(0, 3), ["5%", fmtBytes(8 * 1024 ** 3), "25%"]);
  assert.match(mc[0].driver(res), /claude/);
  assert.match(mc[1].driver(res), /claude/);
  assert.match(mc[2].driver(res), /project/);
  assert.ok(!mc[2].driver(res).includes("git"), "an empty folder isn't listed");
  assert.match(mc[3].driver(res), /Test commands[^]*Build commands/);
  assert.equal(mc[3].sub(res), "4 runs, 1 failed");
  for (const part of [{}, { wit_resources: {} }, { wit_resources: { machine: { now: null, diskFree: null, diskTotal: 10 }, commands: { test: { p50: null, runs: 0, failed: 0 }, build: { p50: 3 } } } }, { wit_resources: { machine: { diskFree: 5, diskTotal: 0 } } }]) {
    assert.deepEqual(mc.map((k: any) => k.get(part)).slice(0, 3).concat(part.wit_resources?.commands ? [] : [mc[3].get(part)]).filter((v: unknown) => v != null), [], JSON.stringify(part));
    for (const k of mc) assert.equal(typeof k.driver(part), "string", `${k.id} ${JSON.stringify(part)}`);
    assert.ok(mc[3].sub(part) === null || /runs/.test(mc[3].sub(part)));
  }
});

// @req PRAC-38
test("the shared reviewer and the reviewers' judgement come from the cards' own agents: which practices share one, how many, and its name", () => {
  const two = { ...P, cards: [card("tdd", { label: "TDD", agent: "practice-tests" }), card("pyramid", { label: "Pyramid", agent: "practice-tests" }), card("coverage", { label: "Coverage", agent: "practice-gate" }), card("router", { agent: "hook" })] };
  const rev = overlapsFor("tdd", "off", two).find((o) => o.id === "reviewer")!;
  assert.equal(rev.how(two), "TDD and Pyramid share one reviewer, practice-tests.");
  assert.equal(rev.off("tdd", ["tdd"], two), "practice-tests stops: both would be off.");
  assert.equal(rev.on("tdd", ["pyramid"], two), "practice-tests already runs for Pyramid; it checks this too, in the same run.");
  assert.equal(overlapsFor("coverage", "off", two).some((o) => o.id === "reviewer"), false, "coverage has a reviewer of its own here");
  const judge = overlapsFor("router", "off", two).find((o) => o.id === "judgement")!;
  assert.match(judge.how(two), /weaken the reviewers' judgement \(practice-tests, practice-gate\)/);
  assert.deepEqual(overlapsFor("coverage", "on", two).map((o) => o.id), ["per-req", "judgement"]);
});

// @req PRAC-10
test("the headline's tool names link to their practice's card: the longest wait and the tools also named, each once, escaped; a tool that carries no practice stays text", () => {
  assert.equal(linkNames("a <b> waits; b too", [{ name: "<b>", href: "#x?item=1" }, { name: "b", href: "#y" }, { name: "zz", href: "#z" }]), 'a <a href="#x?item=1">&lt;b&gt;</a> waits; <a href="#y">b</a> too');
  assert.equal(linkNames("x & y", []), "x &amp; y");
  const loss = { ...P, tools: { ...tools, net: { ...tools.net, spentOn: [{ name: "coverage-gate", waitMs: 9_360_000, usd: 260, practices: ["coverage"] }] }, tools: [slow, missed, big] } };
  const html = practicesHeadlineHtml("cards", { wit_practices: loss }, { link: (patch: any) => `#practices?item=${patch.item}&pic=${patch.pic}` });
  assert.equal(html, '3 practices on, net ≈−$113 of your time in 30 days: <a href="#practices?item=coverage&amp;pic=cards">coverage-gate</a>\'s 2.6 h of waiting outweighs what they save; also <a href="#practices?item=tdd&amp;pic=cards">practice-tests</a> missed 2 of 9 tasks and scout runs on Opus, mostly light work.');
  assert.match(practicesHeadlineHtml("cards", { wit_practices: loss })!, /<a href="#practices\?pic=cards&amp;item=coverage">coverage-gate<\/a>/, "a link of its own without the page's");
  assert.match(practicesHeadlineHtml("tools", { wit_practices: loss })!, /^3 tools need a look: <a href="#practices\?pic=cards&amp;item=coverage">coverage-gate<\/a> \(p95/);
  assert.equal(practicesHeadlineHtml("products", { wit_products: { products: [] } }), "No AI product worked here in this range.");
  assert.equal(practicesHeadlineHtml("cards", {}), null);
  assert.equal(practicesHeadlineHtml("tools", { wit_practices: { ...P, tools: undefined } }), null, "no tools yet, no headline to link");
  // Every design shows the linked headline; the plain headline stays for what reads it as text.
  const data = { wit_practices: loss, wit_router: { would: { a: { all: 1, week: 0.5 }, b: { all: 60, week: 12 } } } };
  const m = viewModel("practices", data, { defs, pic: "cards" });
  assert.match(m.headlineHtml!, /<a href="#practices\?item=coverage">coverage-gate<\/a>/);
  assert.ok(!m.headline.includes("<a"));
  assert.match(renderSummary("practices", data, defs, { pic: "cards" }), /<p class="headline" aria-live="polite">3 practices on, net ≈−\$113 of your time in 30 days: <a href="#practices\?item=coverage">coverage-gate<\/a>/);
  for (const d of [samsaraParadigm, matrixParadigm]) assert.match(presentView(d as any, "practices", data, defs, { pic: "cards" }), /class="headline"[^>]*>[^<]*<a href="#practices\?item=coverage">coverage-gate<\/a>/, (d as any).key);
  assert.equal(viewModel("cost", {}, { defs }).headlineHtml, "", "loading: nothing to link");
  assert.equal(viewModel("glossary", {}, { defs }).headlineHtml, "What does each number mean?", "the glossary's question");
});

// @req PRAC-39 PRAC-23
test("Tools: each scope table's row and phone card has the item's switch (disabled read-only or locked); a home item never one; the list under the tables has none", () => {
  const html = renderPracticeTools(P, { canToggle: true });
  assert.match(html, /<td><span class="pr-swc"><button type="button" class="pr-sw" role="switch" aria-checked="true" aria-label="This project hook coverage-gate" data-act="item-toggle" data-id="hook:project:gate" data-on="false" data-expect="e1"><\/button>/);
  assert.match(html, /<li class="pr-tcard warn"><div><b><button[^>]*>coverage-gate<\/button><\/b>[^]*?<\/div><span class="pr-swc"><button type="button" class="pr-sw" role="switch"[^>]*data-id="hook:project:gate"/, "and on its phone card");
  assert.match(renderPracticeTools({ ...P, tools: { ...tools, tools: [tool({ locked: "A rule locks it." })] } }, { canToggle: true }), /data-expect="e1" disabled>/, "locked");
  assert.match(renderPracticeTools({ ...P, tools: { ...tools, tools: [tool({ group: "wit", expect: null })] } }, { canToggle: true }), /aria-label="Wit hook coverage-gate" data-act="item-toggle" data-id="hook:project:gate" data-on="false" data-expect="">/);
  const items = { on: 1, total: 2, note: "n", groups: [{ key: "project", label: "This project", note: "p", on: 1, total: 1, readOnly: false, kinds: [{ label: "Hooks", items: [{ id: "hook:project:1", kind: "hook", name: "fmt", event: "Stop", matcher: null, file: ".claude/settings.json", command: "fmt.sh", on: true, off: "Off stops it.", also: [], used: true, locked: null, capture: false, expect: "e" }] }] }, { key: "home", label: "Home directory", note: "h", on: 1, total: 1, readOnly: true, kinds: [{ label: "Skills", items: [{ id: "skill:home:2", kind: "skill", name: "tidy", event: null, matcher: null, file: "~/.claude/skills", command: null, on: true, off: "", also: [], used: true, locked: null, capture: false, expect: "e" }] }] }] };
  const list = renderItems(items, { canToggle: true });
  assert.ok(!list.includes('role="switch"'), "the switches are in the scope tables");
  assert.match(list, /<li class="it-row" data-id="hook:project:1"><div class="it-main"><span class="it-name">fmt<\/span>[^]*<span class="it-word">on<\/span><\/li>/);
});

// @req PRAC-39
test("an idle tool says for how long, over the page's range; the status filter counts Missed and Idle, Active not", () => {
  const idle = (range: string) => renderPracticeTools({ ...P, range, tools: { ...tools, tools: [skill] } }).match(/<td>skill<\/td><td>([^<]*)<\/td>/)![1];
  assert.deepEqual(["30d", "7d", "90d", "today", "1h", "all", undefined].map((r) => idle(r as string)), ["idle 30 days", "idle 7 days", "idle 90 days", "idle today", "idle in the last hour", "idle over everything recorded", "idle 30 days"]);
  assert.match(renderPracticeTools(P), /<span class="meta">skill · idle 30 days · 0 runs<\/span>/, "on its card too");
});

// @req PRAC-39
test("Rules and MCP & built-in are kinds with their counts and their own tables, shown for All or their kind (and Any or Active); the scope tables give way to them", () => {
  const rules = [{ name: "Lines covered below 100%", blocks: 9, warns: 0, around: 2, lastAt: Date.UTC(2026, 11, 22, 21, 51) }];
  const mcp = [{ name: "Read", label: "Read", kind: "built-in", runs: 4812, p95: 40, status: "active", lastAt: 1 }, { name: "mcp__github__*", label: "github", kind: "MCP", runs: 19, p95: null, status: "active", lastAt: 1 }];
  // The kinds with tables of their own are counted from their rows, as All counts them: the report counts only the scope tables' kinds.
  const p = { ...P, tools: { ...tools, rules, mcp } };
  const all = renderPracticeTools(p);
  assert.match(all, /data-v="agent" aria-pressed="false">Agents 2<\/button><button type="button" data-act="pr-filter" data-f="kind" data-v="rule" aria-pressed="false">Rules 1<\/button><button type="button" data-act="pr-filter" data-f="kind" data-v="tool" aria-pressed="false">MCP &amp; built-in 2<\/button><\/div>/);
  assert.match(all, /<option value="tool">MCP &amp; built-in 2<\/option>/);
  assert.match(all, /All 7<\/button>/, "every kind counted in All");
  assert.match(all, /<section class="pr-rules" aria-labelledby="pr-rules-h"><h2 id="pr-rules-h">Rules that blocked or warned <span class="meta">1<\/span><\/h2>[^]*<thead><tr><th scope="col">Rule<\/th><th scope="col" class="num">Blocked \(around\)<\/th><th scope="col" class="num">Warned<\/th><th scope="col">Last<\/th><\/tr><\/thead><tbody><tr><th scope="row">Lines covered below 100%<\/th><td class="num">9 \(2\)<\/td><td class="num">0<\/td><td>2026-12-22 21:51<\/td><\/tr>/);
  assert.match(all, /<section class="pr-mcp" aria-labelledby="pr-mcp-h"><h2 id="pr-mcp-h">MCP and built-in tools <span class="meta">2<\/span><\/h2>[^]*<thead><tr><th scope="col">Tool<\/th><th scope="col">Kind<\/th><th scope="col" class="num">Calls<\/th><th scope="col" class="num">p95<\/th><th scope="col">Status<\/th><\/tr><\/thead><tbody><tr><th scope="row">Read<\/th><td>built-in<\/td><td class="num">4.8k<\/td><td class="num">40 ms<\/td><td>active<\/td><\/tr><tr><th scope="row">github<\/th><td>MCP<\/td><td class="num">19<\/td><td class="num">–<\/td>/);
  assert.ok(all.includes("pr-scope") && all.indexOf('class="pr-scope"') < all.indexOf('class="pr-rules"'));
  const onlyRules = renderPracticeTools(p, { filter: { kind: "rule" } });
  assert.ok(onlyRules.includes("pr-rules") && !onlyRules.includes('class="pr-scope"') && !onlyRules.includes("pr-mcp"));
  const onlyMcp = renderPracticeTools(p, { filter: { kind: "tool", status: "active" } });
  assert.ok(onlyMcp.includes("pr-mcp") && !onlyMcp.includes('class="pr-scope"') && !onlyMcp.includes("pr-rules"));
  const hooks = renderPracticeTools(p, { filter: { kind: "hook" } });
  assert.ok(!hooks.includes("pr-rules") && !hooks.includes("pr-mcp"));
  assert.ok(!renderPracticeTools(p, { filter: { status: "missed" } }).includes("pr-rules"), "rules and MCP tools are active or absent");
  assert.ok(!renderPracticeTools(P).includes("pr-rules"), "none read, no tables");
  assert.match(renderPracticeTools({ ...p, tools: { ...p.tools, rules: [], mcp: [] } }, { filter: { kind: "rule" } }), /<p class="meta">None with these filters\.<\/p>/);
  assert.match(renderPracticeTools({ ...p, tools: { ...p.tools, rules: [], mcp: [] } }, { filter: { kind: "tool" } }), /<section class="pr-mcp"[^]*<p class="meta">None with these filters\.<\/p><\/section>/);
  assert.match(renderPracticeTools({ ...p, tools: { ...p.tools, rules: [{ ...rules[0]!, lastAt: null }] } }), /<td class="num">0<\/td><td>–<\/td>/, "a rule with no time says so");
});

// @req PRAC-39
test("a tool Discover recommends removing is a candidate to remove, linking to that row in Improvements › Next; Only candidates to remove (n) keeps those alone", () => {
  const discover = { recommendations: [{ id: "remove:unused-skills", kind: "remove", tools: [{ kind: "skill", name: "lint" }] }, { id: "remove:idle-product-cursor", kind: "remove" }, { id: "keep:skill:lint", kind: "keep" }] };
  const link = (patch: any) => `#${patch.view}?pic=${patch.pic}&item=${patch.item}`;
  const html = renderPracticeTools(P, { discover, link });
  assert.match(html, /<td>SOLID \(matched by name\) <span class="pr-cand">.*candidate to remove <a href="#improvements\?pic=next&amp;item=remove:unused-skills">Improvements › Next →<\/a><\/span><\/td>/);
  assert.equal((html.match(/class="pr-cand"/g) ?? []).length, 2, "its row and its phone card");
  assert.match(html, /<label class="pr-only"><input type="checkbox" data-act="pr-only"> Only candidates to remove \(1\)<\/label>/);
  const only = renderPracticeTools(P, { discover, filter: { cand: true } });
  assert.match(only, /<input type="checkbox" data-act="pr-only" checked>/);
  assert.ok(only.includes(">lint</button>") && !only.includes(">coverage-gate</button></th>"));
  const none = renderPracticeTools({ ...P, tools: { ...tools, tools: [big] } }, { discover: { recommendations: [] } });
  assert.match(none, /<td>no practice<\/td>/);
  assert.match(none, /Only candidates to remove \(0\)/);
  assert.match(renderPracticeTools(P), /Only candidates to remove \(0\)/, "before Discover answers, none");
  const bare = renderPracticeTools({ ...P, tools: { ...tools, tools: [{ ...big, kind: "skill", name: "spare" }, tool({ practices: ["gone"] })] } }, { discover: { recommendations: [{ id: "remove:unused-skills", kind: "remove", tools: [{ kind: "skill", name: "spare" }] }] } });
  assert.match(bare, /<td><span class="pr-cand">/, "a candidate that serves no practice says only that");
  assert.match(bare, /<td>gone<\/td>/, "a practice the report has no card for is named by its id");
  assert.match(renderPracticeTools(P, { discover }), /href="#improvements\?pic=next&amp;item=remove%3Aunused-skills"/, "a link of its own without the page's");
});

// @req PRAC-39
test("Usage, speed and effect: each timed tool by runs across and p95 up, its own state as a shape, its label set apart with a leader line, each state in the svg's label and the four shapes in the legend", () => {
  const html = usageChart(P);
  assert.match(html, /^<section class="pr-usage" id="pr-usage" aria-labelledby="pr-usage-h"><h2 id="pr-usage-h">Usage, speed and effect<\/h2>/);
  assert.match(html, /<svg [^>]*role="img" aria-label="Each tool by runs in 30 days \(across\) and p95 time \(up\), marked by its own state: coverage-gate 40 runs, p95 41 s, needs a look"/);
  assert.equal((html.match(/class="pr-pt"/g) ?? []).length, 1, "only tools with runs and a p95");
  assert.equal((html.match(/<line class="pr-lead"/g) ?? []).length, 1);
  assert.match(html, /width="\d+" height="\d+"/, "drawn at a fixed pixel size, so 1 unit is 1 px");
  assert.ok(!/font-size="(?:[0-9]|10)(?:\.\d+)?"/.test(html), "chart text at least 11 px");
  assert.match(html, /<div class="pr-legend" aria-hidden="true">.*Good.*Needs a look.*Too early to judge.*No practice/);
  const bands = usageChart({ ...P, tools: { ...tools, tools: [tool({ name: "a", warn: null }), tool({ name: "b", warn: null, status: "idle" }), tool({ name: "c", warn: null, practices: [] }), tool({ name: "d", warn: null, runs: 2000, p95: 5 })] } });
  assert.match(bands, /a 40 runs, p95 41 s, good; b 40 runs, p95 41 s, too early to judge; c 40 runs, p95 41 s, no practice; d 2.0k runs, p95 5 ms, good/);
  assert.equal(usageChart({ ...P, tools: { ...tools, tools: [skill] } }), "", "nothing timed, no chart");
  // Twenty tools at one speed: the labels' column is pulled up so the last still sits on the chart.
  const many = usageChart({ ...P, tools: { ...tools, tools: Array.from({ length: 20 }, (_, i) => tool({ name: `t${i}`, warn: null })) } });
  const H = Number(many.match(/ height="(\d+)"/)![1]);
  const ys = [...many.matchAll(/<text x="\d+" y="([\d.]+)" font-size="11.5">/g)].map((m) => Number(m[1]));
  assert.equal(ys.length, 20);
  assert.ok(Math.max(...ys) <= H - 34 + 4 && ys.every((y, i) => i === 0 || y - ys[i - 1]! >= 16), ys.join());
  assert.equal(usageChart({ ...P, tools: undefined }), "");
  assert.ok(renderPracticeTools(P).includes('id="pr-usage"'));
});

// @req PRAC-39
test("one shape set: a ring for too early to judge beside the check, diamond and dashed ring, as a mark to place in an svg", () => {
  assert.match(statusDot("unknown"), /class="sd sd-unknown" role="img" aria-label="Too early to judge"[^>]*><circle cx="7" cy="7" r="5.6" fill="none" stroke="currentColor" stroke-width="1.6"\/><\/svg>/);
  assert.equal(statusMark("warn", 10, 20), '<svg class="sd sd-warn" x="3" y="13" width="14" height="14" viewBox="0 0 14 14" fill="currentColor" aria-hidden="true"><path d="M7 .9 13.1 7 7 13.1 .9 7Z"/></svg>');
  assert.match(statusMark("bogus", 0, 0), /class="sd sd-none"/);
});

// @req PRAC-39 UI-26
test("Practices › Tools reads wit_discover too, for its candidates to remove", () => {
  assert.ok(PICS.practices.find((p) => p.key === "tools")!.tools.includes("wit_discover"));
});

// @req PRAC-28
test("the shared reviewer reads its count from the cards: none shared by one card, neither of two, all three, all 11", () => {
  const r = OVERLAPS.find((o) => o.id === "reviewer")!;
  const cards = (n: number) => ({ cards: Array.from({ length: n }, (_, i) => ({ id: `p${i}`, label: `P${i}`, agent: "practice-tests" })) });
  assert.deepEqual(overlapWith(r, cards(1)), [], "one card shares with nobody");
  assert.equal(r.on("p0", [], cards(2)), "practice-tests starts running: neither is on now.");
  assert.equal(r.on("p0", [], cards(3)), "practice-tests starts running: none of the three is on now.");
  assert.equal(r.off("p0", [], cards(3)), "practice-tests stops: all three would be off.");
  assert.equal(r.off("p0", [], cards(11)), "practice-tests stops: all 11 would be off.");
  assert.equal(r.on("p0", [], cards(11)), "practice-tests starts running: none of the 11 is on now.");
});
