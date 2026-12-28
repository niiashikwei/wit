// The merge notice (UX-24, UI-34): Quality became Code › Tests in 2.12. A link from before the merge
// shows it once on arrival; someone upgrading sees it on the Code tab until they dismiss it; someone
// new never does. It is a panel line with a button, never a toast or a live region.
import assert from "node:assert/strict";
import { test } from "node:test";
import { DISCOVER_TEXT, firstVisit, hxDisclosure, MERGE_KEY, MERGE_KEY_216, MERGE_TEXT, merge216Standing, mergeNotice, mergeShown, mergeStanding, mergeText } from "../web/src/code/notices.js";
import { parseHash, renderSummary, summaryParts } from "../web/src/nav.js";
import { PARADIGMS, presentView } from "../web/src/paradigms/index.js";
import { DATA, DEFS } from "./helpers/paradigmFixture.ts";
import { attr, tags } from "./helpers/htmlReach.ts";

const from = (o: Record<string, string>) => (k: string) => o[k] ?? null;

// @req UX-24
test("the merge notice is a panel line in its exact words with a Dismiss button, never a toast or a live region", () => {
  assert.equal(MERGE_TEXT, "Quality is now Code › Tests; the import graph is Dependencies");
  assert.equal(MERGE_KEY, "wit-merge-notice");
  const html = mergeNotice();
  assert.ok(html.startsWith('<p class="merge-notice">'), html);
  assert.ok(html.includes(MERGE_TEXT.replace("›", "›")));
  const t = tags(html);
  const button = t.find((x) => x.name === "button")!;
  assert.deepEqual([attr(button, "type"), attr(button, "data-act")], ["button", "merge-dismiss"]);
  assert.ok(html.includes(">Dismiss<"), "the button says what it does");
  assert.ok(!/role="(status|alert)"|aria-live|toast/.test(html), "no live region, no toast");
});

// @req UX-24 UI-34
test("who sees it: anyone arriving by a legacy link, once; someone upgrading on the Code tab until dismissed; someone new never", () => {
  // Where this browser stands, from what it kept.
  assert.equal(mergeStanding(from({})), "new", "nothing from before 2.12: nothing to tell");
  for (const k of ["wit-range", "wit-paradigm", "wit-tests-grouping", "wit-project", "wit-table"]) assert.equal(mergeStanding(from({ [k]: "x" })), "owed", `${k}: someone upgrading`);
  assert.equal(mergeStanding(from({ [MERGE_KEY]: "1", "wit-range": "7d" })), "seen", "dismissed");
  assert.equal(mergeStanding(from({ [MERGE_KEY]: "owed" })), "owed", "still owed on the next visit");
  assert.equal(mergeStanding(from({ [MERGE_KEY]: "new", "wit-range": "7d" })), "new", "new stays new, though it has since saved settings");
  // When it shows.
  const at = (hash: string, standing: string) => mergeShown({ ...parseHash(hash), standing });
  assert.equal(at("#quality", "seen"), true, "a legacy link always tells, even after a dismissal");
  assert.equal(at("#code?lens=matrix", "new"), true);
  assert.equal(at("#quality?metric=ai.rework", "seen"), true, "on the metric's new home, Cost");
  assert.equal(at("#code", "owed"), true, "an upgrader on the Code tab");
  assert.equal(at("#code?pic=tests", "owed"), true);
  assert.equal(at("#cost", "owed"), false, "only on the Code tab");
  assert.equal(at("#flow", "seen"), true, "an old Flow link is a legacy link: it tells (FLOW-14)");
  assert.equal(at("#code", "seen"), false);
  assert.equal(at("#code", "new"), false);
  assert.equal(at("#code?pic=deps", "seen"), false, "a new link is no arrival");
});

// @req UX-24 UI-34
test("every design shows it where the page's lens note goes, above the headline, on the page it lands on", () => {
  const s = { notice: true };
  for (const view of ["code", "cost"]) {
    const p = summaryParts(view, DATA, DEFS, s);
    assert.ok(p.lens!.startsWith(mergeNotice()), view);
    assert.ok(renderSummary(view, DATA, DEFS, s).indexOf("merge-notice") < renderSummary(view, DATA, DEFS, s).indexOf('class="headline'), `${view}: above the headline`);
    assert.ok(!summaryParts(view, DATA, DEFS, {}).lens!.includes("merge-notice"), `${view}: not unless owed`);
  }
  for (const p of PARADIGMS as any[]) {
    for (const [view, extra] of [["code", { pic: "tests" }], ["cost", {}]] as const) {
      const html = presentView(p, view, DATA, DEFS, { ...extra, notice: true });
      assert.equal(html.split('class="merge-notice"').length - 1, 1, `${p.id} ${view}: once`);
    }
  }
});

// @req UX-24 ARCH-25
test("the first-visit card on the Code tab carries History's disclosure as a sub-line: an upgrader's beside the merge notice, someone new's alone (never the merge words); a legacy link elsewhere, or once dismissed, none", () => {
  assert.equal(hxDisclosure(1_000), "Reading this release's changes now at low priority; the rest of history only when you open History, up to ~20 MB. To read only the ranges you open, set \"history\": {\"background\": false} in wit.json.");
  assert.ok(hxDisclosure(10).includes("up to ~1 MB"), "never under 1 MB");
  assert.ok(!hxDisclosure(null).includes("MB"), "the size once History has counted its commits");
  const at = (hash: string, standing: string) => firstVisit({ ...parseHash(hash), standing });
  assert.deepEqual(at("#code", "owed"), { merge: true, disclosure: true, from: null });
  assert.deepEqual(at("#code", "new"), { merge: false, disclosure: true, from: null });
  assert.deepEqual(at("#quality", "seen"), { merge: true, disclosure: false, from: "quality" });
  // An old #flow link lands on Code › Delivery (2.16): the card says so, with the old tab it named.
  assert.deepEqual(at("#flow", "seen"), { merge: true, disclosure: false, from: "flow" });
  assert.deepEqual(at("#cost", "owed"), null);
  assert.deepEqual(at("#code", "seen"), null);
  const both = mergeNotice({ merge: true, disclosure: hxDisclosure(500) });
  assert.ok(both.startsWith('<p class="merge-notice">') && both.includes(MERGE_TEXT) && both.includes('<span class="first-visit-sub">Reading this release'));
  const alone = mergeNotice({ merge: false, disclosure: hxDisclosure(500) });
  assert.ok(alone.startsWith('<p class="first-visit">') && !alone.includes(MERGE_TEXT) && alone.includes("up to ~10 MB") && alone.includes('data-act="merge-dismiss"'));
  assert.ok(!/role="(status|alert)"|aria-live|toast/.test(alone), "a panel line, never a toast");
  assert.equal(mergeNotice({ merge: true, disclosure: null }), mergeNotice());
  const p = summaryParts("code", DATA, DEFS, { notice: { merge: false, disclosure: hxDisclosure(500) } });
  assert.ok(p.lens!.startsWith('<p class="first-visit">'));
});

// @req UX-24 UI-35 UI-26
test("2.16's notice: someone upgrading sees one line naming all three moves, each a link, on every page until they dismiss it under wit-merge-notice-216; on Practices it names the other Views; someone new never sees it", () => {
  // Where this browser stands with 2.16's line: anyone who kept a setting (2.12's standing included) is upgrading.
  assert.equal(merge216Standing(from({})), "new", "nothing kept: nothing to tell");
  assert.equal(merge216Standing(from({ [MERGE_KEY]: "1" })), "owed", "used Wit since 2.12");
  assert.equal(merge216Standing(from({ [MERGE_KEY]: "new" })), "owed", "even someone 2.12 found new");
  assert.equal(merge216Standing(from({ "wit-range": "30d" })), "owed");
  assert.equal(merge216Standing(from({ [MERGE_KEY_216]: "1", [MERGE_KEY]: "1" })), "seen", "dismissed");
  assert.deepEqual([merge216Standing(from({ [MERGE_KEY_216]: "owed" })), merge216Standing(from({ [MERGE_KEY_216]: "new", "wit-range": "7d" }))], ["owed", "new"], "kept as found");
  // On every page while owed; an old link's own variant comes first.
  const at = (hash: string, standing216: string, standing = "seen") => firstVisit({ ...parseHash(hash), standing, standing216, dismissed216: standing216 === "seen" });
  for (const hash of ["#overview", "#cost", "#practices?pic=machine", "#improvements?pic=trials", "#coach"]) assert.deepEqual(at(hash, "owed"), { merge: true, disclosure: false, from: null, moves: true }, hash);
  assert.deepEqual(at("#code", "owed", "new"), { merge: true, disclosure: true, from: null, moves: true }, "History's disclosure beside it on Code");
  assert.deepEqual([at("#cost", "new"), at("#cost", "seen")], [null, null]);
  assert.deepEqual(at("#setup", "owed"), { merge: true, disclosure: false, from: "setup" }, "an old link's own variant, not the line");
  // 2.12's words come first where they are owed (an old #quality link, or Code for someone from before 2.12), so its
  // Dismiss (under wit-merge-notice) is heard; the line follows on the next page.
  assert.deepEqual(at("#quality", "owed"), { merge: true, disclosure: false, from: "quality" }, "an old 2.12 link's own words, not the line");
  assert.deepEqual(at("#code", "owed", "owed"), { merge: true, disclosure: true, from: null }, "2.12's Code words for someone from before 2.12");
  assert.deepEqual(at("#cost", "owed", "owed"), { merge: true, disclosure: false, from: null, moves: true }, "and the line on every other page");
  // The line: Setup, Discover and Flow, each a link to its page, and where the Timeline and Right now went.
  const line = mergeNotice({ moves: true, view: "cost" });
  assert.equal(line, `<p class="merge-notice"><span class="merge-notice-t">Wit has seven tabs now: Setup is <a href="#practices?pic=tools">Practices › Tools</a>, with the Timeline; Discover is <a href="#improvements">Improvements › Next</a>; Flow is <a href="#code?pic=delivery">Code › Delivery</a>; what's running right now is on <a href="#overview">Overview</a>.</span> <button type="button" class="btn" data-act="merge-dismiss" data-key="${MERGE_KEY_216}">Dismiss<span class="sr"> the notice</span></button></p>`);
  // Practices' words name its other Views.
  const pr = mergeNotice({ moves: true, view: "practices", pic: "cards" });
  assert.match(pr, /Setup is <a href="#practices\?pic=tools">Practices › Tools<\/a> now, with the Timeline; the other Views are By practice, Products and Machine\. Discover is <a href="#improvements">Improvements › Next<\/a> and Flow is <a href="#code\?pic=delivery">Code › Delivery<\/a>\./);
  // An old link's 2.16 variant wins over the line.
  assert.match(mergeNotice({ moves: true, from: "flow", view: "code" }), /You opened Flow; it's Code › Delivery now\./);
  // Every design shows it where the lens note goes, once.
  for (const p of PARADIGMS as any[]) for (const [view, pic] of [["overview", null], ["practices", "tools"], ["code", "delivery"], ["coach", null]] as const) {
    const html = presentView(p, view, DATA, DEFS, { pic, notice: { merge: true, moves: true } });
    const words = view === "practices" ? "the other Views are By practice, Products and Machine" : "Wit has seven tabs now";
    assert.equal(html.split(words).length - 1, 1, `${p.id} ${view}: once`);
  }
});

// @req UI-26 UI-35
test("an old #discover link lands on Improvements › Next with its own variant, dismissed under 2.16's key", () => {
  assert.equal(DISCOVER_TEXT, "You opened Discover; it's Improvements › Next now");
  const s = parseHash("#discover");
  assert.deepEqual([s.view, s.pic, s.legacyFrom], ["improvements", "next", "discover"]);
  assert.equal(mergeText("discover"), DISCOVER_TEXT);
  assert.match(mergeNotice({ from: "discover" }), new RegExp(`${DISCOVER_TEXT}\\..*data-key="${MERGE_KEY_216}"`));
  assert.equal(mergeShown({ legacyFrom: "discover", view: "improvements", standing: "seen", dismissed216: true }), false, "dismissed: the next old link lands without it");
  const cmp = parseHash("#discover?metric=compare.costPerPrompt");
  assert.equal(cmp.pic, "trials", "a comparison's link opens Trials");
  assert.equal(mergeText(cmp.legacyFrom, cmp.pic), `${DISCOVER_TEXT}. The metric it named is on Improvements › Trials`, "and the notice says which View it opened");
  assert.equal(mergeText("discover", "next"), DISCOVER_TEXT);
});
