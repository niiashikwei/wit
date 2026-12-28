// Code › Delivery's page (FLOW-14, CI-9, UI-34): the headline, the CI-on-main alert, deploy frequency's
// subtitle, the footnote and each section, from wit_dora, wit_ci and wit_quality answers.
import assert from "node:assert/strict";
import { test } from "node:test";
import { deliveryAlert, deliveryFoot, deliveryHeadline, deploySub, deploySubWarn, DL_NOTE, dlFailing, dlFor, dlRange, renderDelivery } from "../web/src/code/delivery.js";
import { FLOW_TEXT, MERGE_TEXT, mergeNotice } from "../web/src/code/notices.js";
import { PICS } from "../web/src/code/pics.js";
import { edgeMore, keyNumbersFor, LEGACY_TABS, numberTile, pageHeading, pageTitle, parseHash, picOf, renderSummary, summaryParts, toHash, VIEWS } from "../web/src/nav.js";
import { DEFINITIONS } from "../src/core/definitions.ts";

const NOW = Date.UTC(2026, 11, 22, 12);
const HOUR = 3_600_000;
const DAY = 24 * HOUR;
const failing = { workflow: "CI", failing: true, sha: "bbbbbbbbbb", since: NOW - 2 * HOUR, jobs: ["integration"], stage: "integration", behind: 3, tests: 2, green: "aaaaaaaaaa", subject: "feat: break it" };
const deploy = (over: Record<string, unknown> = {}) => ({ id: "tag:v1.2.0", at: NOW - DAY, sha: "c0ffee1234", status: "success", leadMs: 2 * HOUR, subject: "feat: ship", ai: false, failed: null, commits: 3, files: 4, worst: { path: "src/a.ts", score: 48, fn: "big" }, covered: 0.8, ...over });
const dora = (over: Record<string, unknown> = {}) => ({
  range: "30d", source: "git", rule: "tag:v*", ruleDetected: true, deploys: 6,
  frequency: { perDay: 0.2, perWeek: 1.4, band: "high" }, leadTime: { p50: 2 * DAY, p90: 4 * DAY, samples: 6, band: "high" },
  failureRate: { rate: 0.17, failed: 1, band: "low" }, restore: { p50: 45 * 60_000, samples: 1, band: "elite", values: [45 * 60_000] },
  weeks: [{ week: NOW - 14 * DAY, deploys: 2, failed: 1, leadP50: DAY }, { week: NOW - 7 * DAY, deploys: 4, failed: 0, leadP50: DAY }],
  leadHistogram: [{ label: "< 1 h", count: 1 }, { label: "< 1 day", count: 0 }, { label: "< 1 week", count: 5 }, { label: "< 1 month", count: 0 }, { label: "longer", count: 0 }],
  recent: [deploy(), deploy({ id: "git:abc", worst: { path: "src/b.ts", score: 12, fn: "f" }, covered: 1, failed: { cause: "revert", by: "dddddddddd", restoreMs: HOUR }, status: "success" }), deploy({ id: "gh:9", worst: null, covered: null, failed: { cause: "incident", by: null, restoreMs: null }, subject: null, files: undefined }), deploy({ id: "other", status: "pending" })],
  ci: { runs: 30, passRate: 0.9, p50: 12 * 60_000, workflows: [] },
  pipeline: { runs: 3, failed: 1, stopped: 1, failRate: 0.5, ms: 720_000, lostMs: 180_000, steps: [{ step: "npm run test:e2e", label: "Run e2e tests", runs: 2, failed: 1, stopped: 0, ms: 360_000, lostMs: 180_000, p50: 180_000 }, { step: "ship.sh", label: null, runs: 1, failed: 0, stopped: 1, ms: 360_000, lostMs: 0, p50: null }] },
  review: { commits: 12, viaPr: 3, batches: 8, approvals: 9, reviewedLandings: 5 },
  cost: { total: 31.14, perDeploy: 5.19 },
  ciMain: [failing, { ...failing, workflow: "Docs", failing: false }],
  ...over,
});
const ci = (over: Record<string, unknown> = {}) => ({
  range: "30d", runs: 30, medianPathMs: 1_015_000, meanPathMs: 990_000, runsPerWeek: 7,
  bottlenecks: [{ stage: "queue", minutesPerWeek: 3.5, shareOfCriticalPath: 0.03, trend: "falling" }, { stage: "e2e", minutesPerWeek: 51, shareOfCriticalPath: 0.44, trend: "rising" }, { stage: "unit", minutesPerWeek: 40.2, shareOfCriticalPath: 0.35, trend: "steady" }],
  week: [{ stage: "e2e", minutesPerWeek: 60, shareOfCriticalPath: 0.5, trend: "steady" }], heatmap: { periods: [], stages: [], minutes: [] }, paths: [], recentRuns: [],
  ...over,
});
const quality = (over: Record<string, unknown> = {}) => ({ process: { hookWaitMs: 4000, hookWait: { byHook: { lint: 1000, guard: 3000 } } }, waiting: { totalMs: 60_000, answered: 1 }, ...over });
const text = (html: string) => html.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim();
const defs = DEFINITIONS;

// @req FLOW-14
test("the headline leads with CI on main, inferred, then the delivery number that needs a look most; never 'nothing can deploy'", () => {
  const nums = [{ value: 0.17, status: "bad", name: "Change failure rate", display: "17%" }, { value: 1, status: "warn", name: "Lead time", display: "2 d" }];
  const h = deliveryHeadline({ wit_dora: dora() }, nums, NOW)!;
  assert.equal(h, "CI on main has failed for 2 h, so a release now would likely ship a failing build (inferred); change failure rate needs attention at 17%.");
  assert.match(deliveryHeadline({ wit_dora: dora() }, [nums[1]!], NOW)!, /; lead time needs a look at 2 d\.$/);
  assert.match(deliveryHeadline({ wit_dora: dora() }, [{ value: null, status: "unknown", name: "x", display: "–" }], NOW)!, /\(inferred\)\.$/);
  assert.match(deliveryHeadline({ wit_dora: dora() }, [])!, /^CI on main has failed for/);
  assert.equal(deliveryHeadline({ wit_dora: dora({ ciMain: [] }) }, nums, NOW), null, "no CI failing: the usual sentence");
  assert.equal(deliveryHeadline({}, nums, NOW), null);
  assert.ok(!/nothing can deploy/i.test(h));
  assert.deepEqual(dlFailing(dora({ ciMain: [{ ...failing, workflow: "B", since: NOW - HOUR }, failing] })).map((c: { workflow: string }) => c.workflow), ["CI", "B"], "the longest failing first");
  assert.equal(dlFor(NOW - 2 * HOUR, NOW), "2 h");
  assert.match(dlFor(Date.now() - 5 * 60_000), /^5 min$/);
});

// @req FLOW-14
test("CI on main's alert names the failed jobs, the first failing commit after the last green one, the commits waiting and the tests failing there", () => {
  const a = text(deliveryAlert(dora(), { now: NOW }));
  assert.equal(a, "CI on main fails: the integration job , since bbbbbbb “feat: break it”, the first failing commit after the last green one ( aaaaaaa ), 2 h ago; 3 commits waiting behind it; 2 tests failing at that commit in local results. See it in History");
  const bare = text(deliveryAlert(dora({ ciMain: [{ ...failing, jobs: [], subject: null, green: null, behind: 0, tests: null }] })));
  assert.match(bare, /^CI on main fails: the CI workflow , since bbbbbbb , the first failing run Wit read, \d+ (s|min|h|d) ago\. See it in History$/);
  assert.match(text(deliveryAlert(dora({ ciMain: [{ ...failing, jobs: ["unit", "e2e", "lint"], behind: 1, tests: 1 }] }), { now: NOW })), /the unit, e2e and lint jobs .* 1 commit waiting behind it; 1 test failing/);
  assert.match(text(deliveryAlert(dora({ ciMain: [{ ...failing, jobs: ["unit", "e2e"] }] }), { now: NOW })), /the unit and e2e jobs/);
  // See it in History opens History from the last green commit to the first failing one (else to that commit alone).
  assert.match(deliveryAlert(dora(), { now: NOW }), /<a href="#code\?from=aaaaaaaaaa&amp;to=bbbbbbbbbb">See it in History<\/a>/);
  assert.match(deliveryAlert(dora({ ciMain: [{ ...failing, green: null }] }), { now: NOW }), /<a href="#code\?to=bbbbbbbbbb">See it in History<\/a>/);
  assert.equal(deliveryAlert(dora({ ciMain: [] })), "");
  assert.equal(deliveryAlert(undefined), "");
  assert.ok(!deliveryAlert(dora()).includes("aria-live"), "a panel line, not a live region");
  assert.match(deliveryAlert(dora()), /id="dl-alert"/);
});

// @req FLOW-7 FLOW-14
test("deploy frequency's subtitle: cost per deploy (≈), the last deploy, and CI failing as its warn part", () => {
  assert.match(deploySub(dora())!, /^≈\$5\.19 per deploy · last \d+ (s|min|h|d) ago$/);
  assert.equal(deploySub(dora({ cost: { total: 0, perDeploy: null }, recent: [] })), "no deploys in range");
  assert.equal(deploySub(null), null);
  assert.match(deploySubWarn(dora())!, /^CI on main failing for \d+ (s|min|h|d)$/);
  assert.equal(deploySubWarn(dora({ ciMain: [] })), null);
  const n = { id: "dora.deployFrequency", name: "Deploy frequency", status: "good", value: 1, display: "1.4/wk", sub: "≈$5.19 per deploy", subWarn: "CI on main failing for 2 h", trend: null };
  const tile = numberTile(n);
  assert.match(tile, /<p class="num-sub">≈\$5\.19 per deploy · <span class="sub-warn"><span aria-hidden="true">!<\/span> CI on main failing for 2 h<\/span><\/p>/);
  assert.ok(!numberTile({ ...n, subWarn: null }).includes("sub-warn"));
});

// @req FLOW-14
test("the footnote says the figures are the range's, not one commit's, and names the deploy rule", () => {
  assert.match(text(deliveryFoot(dora())), /^These figures are for the whole range \(30 days\), not one commit\. A deploy is each release tag matching v\* \(rule tag:v\* , picked from/);
  assert.match(text(deliveryFoot(dora({ rule: "main", ruleDetected: false }))), /each commit landed on main \(rule main \)\.$/);
  assert.match(text(deliveryFoot(dora({ rule: "gh-deployments", source: "gh", ruleDetected: false }))), /GitHub's deploys/);
  assert.match(text(deliveryFoot(dora({ rule: "odd", source: "git", ruleDetected: false }))), /A deploy is odd/);
  assert.equal(deliveryFoot(null), "");
  assert.deepEqual(["1h", "7d", "90d", "all", "x"].map(dlRange), ["the last 7 days", "7 days", "90 days", "everything recorded", "x"]);
});

// @req FLOW-14 CI-9 FLOW-9
test("the page: deploys per week hatched, lead time by each deploy's median, CI adding up, recent deploys, review, the local pipeline and waiting, in order", () => {
  const href = (focus: string, to: { pic?: string }) => `#code?focus=${focus}&pic=${to.pic}`;
  const html = renderDelivery({ wit_dora: dora(), wit_ci: ci(), wit_quality: quality() }, "<nav class=\"cv-views\"></nav>", { defs, href, scope: { range: "30d" } });
  const ids = [...html.matchAll(/<section class="dl-sec" id="([\w-]+)"/g)].map((m) => m[1]);
  assert.deepEqual(ids, ["dl-deploys", "dl-lead", "dl-ci", "dl-recent", "dl-review", "dl-pipeline", "dl-waiting"]);
  assert.ok(html.indexOf("dl-foot") < html.indexOf("cv-views") && html.indexOf("cv-views") < html.indexOf(DL_NOTE), "the footnote, the View nav, its question");
  assert.match(html, /url\(#dl-hatch\)/, "deploys that needed a fix are hatched");
  // Each wide table scrolls sideways on a phone, so each is a region a keyboard can reach (axe: scrollable-region-focusable).
  for (const label of ["Recent deploys", "Background runs by step"]) assert.match(html, new RegExp(`<div class="ltbl[^"]*" role="region" aria-label="${label}, scrolls sideways" tabindex="0">`), label);
  assert.match(text(html), /Needed a fix \(hatched\): 1 deploy of 6/);
  assert.match(text(html), /Time to restore: median 45 min \(45 min\)/);
  assert.match(text(html), /Each deploy's median commit lead time \(6 deploys\)\. Median of deploys 2\.0 d · p90 4\.0 d \./);
  assert.match(text(html), /Runs passing: 90% of 30 runs ! below 100%: 3 failed · median run 12 min/);
  assert.match(text(html), /Critical-path min\/wk over 30 days, all branches: 115\.5 min \(7 runs a week, 16\.5 min average\)/);
  assert.match(text(html), /e2e averages 51 of 115\.5 min a week over 30 days, and is rising: 60 min a week in the last 7 days, the window Improvements reads\./);
  assert.match(html, /<a class="dl-impr" href="#improvements\?range=30d">/);
  assert.match(html, /var\(--s4\)/, "queue is its own bar");
  // Recent deploys: a table and cards, each figure below its mark with the warn mark and its reason.
  assert.match(text(html), /CRAP 48 ! risky ≥30/);
  assert.match(text(html), /≈80% ! below 100%/);
  assert.match(text(html), /CRAP 12 ≈100% /);
  assert.match(text(html), /needed a fix : revert · fixed in 1\.0 h, fixed by ddddddd/);
  // The fixing commit links to History from the deploy to the fix (2.16 §6), not to the Map today.
  assert.match(html, /fixed by <a href="#code\?from=c0ffee1234&amp;to=dddddddddd"><code>ddddddd<\/code><\/a>/);
  assert.doesNotMatch(html, /fixed by <a href="#code">/);
  assert.match(text(html), /9 c0ffee1234 0 not measured not measured 2\.0 h ✕ needed a fix : incident/);
  assert.match(html, /href="#code\?focus=src\/a\.ts&amp;pic=map">On the Map/);
  assert.match(html, /<tr data-deploy="other">.*pending/);
  assert.equal((html.match(/<li data-deploy=/g) ?? []).length, 4, "the same deploys as cards");
  assert.match(text(html), /estimated from each touched file's line rate in today's report/);
  // Review per landing, in the registry's names.
  assert.match(text(html), /Changes landed by merge or PR : 3 of 12 changes Landings approved by a review agent : 8 of 8 landings Landings reviewed by either route : 5 of 8 landings/);
  // FLOW-6: background runs, the share failing (stopped by hand counts as neither), time lost, and per step its usual time.
  assert.match(text(html), /Background runs: 3 · failing 50% \(runs stopped by hand count as neither\) · time lost to failed runs: 3 min/);
  assert.match(text(html), /npm run test:e2e Run e2e tests 2 · 1 · 0 3 min 3 min ship\.sh 1 · 0 · 1 – – All 3 · 1 · 1 – 3 min/);
  assert.match(html, /<th scope="col" class="num">Usual time<\/th>/);
  assert.match(text(html), /Practices › Machine counts a different set/);
  assert.match(text(html), /In all: 1 min On hooks: 4\.0 s guard 3\.0 s lint 1\.0 s On you: 1 min 1 answer/);
});

// @req FLOW-14
test("lead time's chart marks the median and p90 of deploys over the buckets they fall in", () => {
  const H = [{ label: "< 1 h", count: 1, upTo: HOUR }, { label: "< 1 day", count: 0, upTo: DAY }, { label: "< 1 week", count: 4, upTo: 7 * DAY }, { label: "< 1 month", count: 1, upTo: 30 * DAY }, { label: "longer", count: 0, upTo: null }];
  const lead = (over: Record<string, unknown>) => renderDelivery({ wit_dora: dora({ leadHistogram: H, ...over }) }, "").match(/<section class="dl-sec" id="dl-lead"[\s\S]*?<\/section>/)![0];
  const marks = (html: string) => [...html.matchAll(/<g class="hist-mark" data-bucket="([^"]+)">[\s\S]*?<text[^>]*>([^<]+)<\/text><\/g>/g)].map((m) => [m[1], m[2]]);
  const apart = lead({ leadTime: { p50: 2 * DAY, p90: 10 * DAY, samples: 6 } });
  assert.deepEqual(marks(apart), [["&lt; 1 week", "median"], ["&lt; 1 month", "p90"]]);
  assert.match(apart, /aria-label="Deploys by their median commit lead time; median in &lt; 1 week, p90 in &lt; 1 month"/);
  assert.deepEqual(marks(lead({ leadTime: { p50: 2 * DAY, p90: 4 * DAY, samples: 6 } })), [["&lt; 1 week", "median · p90"]], "one bucket, one mark naming both");
  assert.deepEqual(marks(lead({ leadTime: { p50: 90 * DAY, p90: 99 * DAY, samples: 6 } })), [["longer", "median · p90"]], "the open-ended last bucket");
  // An older answer whose buckets carry no bounds: no marks, the caption still names both.
  const old = renderDelivery({ wit_dora: dora() }, "");
  assert.ok(!old.includes("hist-mark"));
  assert.match(text(old), /Median of deploys 2\.0 d · p90 4\.0 d/);
});

// @req FLOW-14
test("the page with little data says so, section by section", () => {
  const empty = dora({ deploys: 0, recent: [], leadTime: { p50: null, p90: null, samples: 0, band: null }, failureRate: { rate: null, failed: 0, band: null }, restore: { p50: null, samples: 0, band: null }, ci: { runs: 0, passRate: null, p50: null, workflows: [] }, pipeline: { runs: 0, steps: [] }, review: { commits: 0 } });
  const t = text(renderDelivery({ wit_dora: empty, wit_ci: null, wit_quality: null }, ""));
  for (const s of ["No deploys in this range.", "no deploy needed a fix", "No deploy in this range has a lead time", "No CI runs read", "No changes landed", "No background commands", "Loading…"]) assert.ok(t.includes(s), s);
  const fixLate = text(renderDelivery({ wit_dora: dora({ restore: { p50: null, samples: 0, band: null } }), wit_ci: ci({ runs: 0 }), wit_quality: { process: {}, waiting: undefined } }, "", { defs: [] }));
  assert.match(fixLate, /no deploy has shipped the fix yet/);
  assert.match(fixLate, /In all: 0 ms On hooks: 0 ms On you: 0 ms 0 answers/);
  assert.match(fixLate, /Changes landed by merge or PR/, "the registry's names, kept when no definitions came");
  const noPipe = text(renderDelivery({ wit_dora: dora({ pipeline: undefined, review: undefined, ci: { runs: 4, passRate: 1, p50: 1000, workflows: [] } }), wit_ci: ci({ bottlenecks: [] }) }, ""));
  assert.match(noPipe, /No background commands/);
  assert.match(noPipe, /Runs passing: 100% of 4 runs · median run/, "all passing: no warn mark");
  const onlyQueue = text(renderDelivery({ wit_dora: dora(), wit_ci: ci({ bottlenecks: [{ stage: "queue", minutesPerWeek: 2, shareOfCriticalPath: 1, trend: "steady" }], week: undefined }) }, ""));
  assert.match(onlyQueue, /queue averages 2 of 115\.5 min a week over 30 days, and is steady: 0 min a week in the last 7 days/);
  assert.match(text(renderDelivery({ wit_dora: undefined }, "<nav></nav>")), /Loading…/);
});

// @req UI-34 FLOW-14
test("Delivery is Code's fifth View: Flow's metrics live there, #flow lands there with its own notice, the h1 and title name it", () => {
  assert.deepEqual(PICS.code.map((p: { key: string }) => p.key), ["map", "deps", "matrix", "tests", "delivery"]);
  assert.equal(PICS.code.at(-1)!.hint, DL_NOTE);
  assert.ok(!VIEWS.some((v: { key: string }) => v.key === "flow"), "no Flow tab");
  const delivery = DEFINITIONS.filter((d) => d.pic === "delivery");
  assert.equal(delivery.length, 24);
  for (const d of delivery) assert.equal(picOf(d.id), "delivery", d.id);
  assert.ok(DEFINITIONS.every((d) => (d.pic === "delivery") === (picOf(d.id) === "delivery")));
  assert.deepEqual(keyNumbersFor("code", "delivery").map((k: { id: string }) => k.id), ["dora.deployFrequency", "dora.leadTime", "dora.changeFailureRate", "ci.criticalPath"]);
  assert.deepEqual(LEGACY_TABS.flow, { view: "code", pic: "delivery", notice: "flow" });
  for (const h of ["#flow", "#delivery?range=30d"]) {
    const p = parseHash(h);
    assert.deepEqual([p.view, p.pic, p.legacyFrom], ["code", "delivery", h.slice(1).split("?")[0]]);
  }
  assert.equal(parseHash("#flow?metric=ci.criticalPath").pic, "delivery");
  assert.equal(toHash({ view: "code", metric: "dora.leadTime" }), "#code?metric=dora.leadTime&pic=delivery");
  assert.match(mergeNotice({ from: "flow" }), new RegExp(`${FLOW_TEXT}\\.`));
  assert.match(mergeNotice({ from: "delivery" }), new RegExp(FLOW_TEXT));
  assert.ok(mergeNotice({ from: "quality" }).includes(MERGE_TEXT) && mergeNotice().includes(MERGE_TEXT));
  assert.equal(pageHeading("code", "delivery"), 'Code <span class="tt-view">› Delivery</span>');
  assert.equal(pageHeading("overview", null), "Overview");
  assert.equal(pageHeading("nope", null), "nope");
  assert.equal(pageTitle("code", "delivery"), "Delivery · Code");
  assert.equal(pageTitle("code", null), "Map · Code");
  assert.equal(pageTitle("cost", null), "Cost");
  assert.equal(pageTitle("nope", null), "nope");
  assert.deepEqual([edgeMore(0, 500, 300), edgeMore(100, 500, 300), edgeMore(200, 500, 300), edgeMore(0, 300, 300)], ["right", "both", "left", "none"]);
});

// @req FLOW-14
test("the summary on Code › Delivery: its headline, the alert, the four tiles with the subtitle and the page; Classic draws the alert under the headline", () => {
  const data = { wit_dora: dora(), wit_ci: ci(), wit_quality: quality(), wit_codebase: undefined };
  const p = summaryParts("code", data, defs, { pic: "delivery", now: NOW, notice: { from: "flow" }, scope: {} }) as unknown as { headline: string; alert: string; lens: string; extra: string };
  assert.match(p.headline, /^CI on main has failed for 2 h/);
  assert.match(p.alert, /CI on main fails/);
  assert.match(p.lens, new RegExp(FLOW_TEXT));
  assert.match(p.extra, /id="dl-recent"/);
  assert.match(p.extra, /<nav class="cv-lens cv-views"/);
  const html = renderSummary("code", data, defs, { pic: "delivery", now: NOW });
  assert.ok(html.indexOf('class="headline"') < html.indexOf('id="dl-alert"') && html.indexOf('id="dl-alert"') < html.indexOf('class="nums"'));
  assert.match(html, /class="sub-warn"/);
  const calm = summaryParts("code", { ...data, wit_dora: dora({ ciMain: [] }) }, defs, { pic: "delivery", now: NOW });
  assert.equal(calm.alert, "");
  assert.match(calm.headline, /^Delivery: /);
  const none = summaryParts("code", { wit_dora: null, wit_ci: null, wit_quality: null }, defs, { pic: "delivery" });
  assert.equal(none.headline, "No numbers here yet. Deploys come from git tags or merges; CI needs gh turned on.");
  assert.equal(summaryParts("code", { wit_codebase: null }, defs, { pic: "map" }).alert, "");
});
