// The merge notice (UX-24, UI-34): Quality became Code › Tests in 2.12. A link from before the merge
// shows it once on arrival; someone upgrading sees it on the Code tab until they dismiss it; someone
// new never does. It is a panel line with a button, never a toast or a live region.
import assert from "node:assert/strict";
import { test } from "node:test";
import { firstVisit, hxDisclosure, MERGE_KEY, MERGE_TEXT, mergeNotice, mergeShown, mergeStanding } from "../web/src/code/notices.js";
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
  assert.equal(at("#flow", "owed"), false, "only on the Code tab");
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
  assert.deepEqual(at("#code", "owed"), { merge: true, disclosure: true });
  assert.deepEqual(at("#code", "new"), { merge: false, disclosure: true });
  assert.deepEqual(at("#quality", "seen"), { merge: true, disclosure: false });
  assert.deepEqual(at("#flow", "owed"), null);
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
