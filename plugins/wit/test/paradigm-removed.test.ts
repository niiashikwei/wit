// Three designs from 2.12 (UX-29): Bleach, Stormlight and Hybrid were removed. A link or a saved choice
// that names one opens Classic, and the page it lands on says so once: a panel line above the
// headline with a Dismiss button, never a toast or a live region, dismissed under its own key.
import assert from "node:assert/strict";
import { test } from "node:test";
import { MERGE_KEY } from "../web/src/code/notices.js";
import { renderSummary, summaryParts } from "../web/src/nav.js";
import { paradigmFrom, PARADIGMS, presentView, removedFrom } from "../web/src/paradigms/index.js";
import { DESIGN_NOTICE_KEY, REMOVED_DESIGNS, removedNotice, removedOwed, removedText } from "../web/src/paradigms/removed.js";
import { DATA, DEFS } from "./helpers/paradigmFixture.ts";
import { attr, tags } from "./helpers/htmlReach.ts";

const from = (o: Record<string, string>) => (k: string) => o[k] ?? null;

// @req UX-29 UX-1
test("three designs: the removed ones are Bleach, Stormlight and Hybrid, none of them in the registry, and each lands on Classic", () => {
  assert.deepEqual((PARADIGMS as any[]).map((p) => p.id), ["classic", "samsara", "matrix"]);
  assert.deepEqual(REMOVED_DESIGNS, { bleach: "Bleach", stormlight: "Stormlight", hybrid: "Hybrid" });
  for (const id of Object.keys(REMOVED_DESIGNS)) {
    assert.equal(paradigmFrom(`#coach?paradigm=${id}`, "samsara"), "classic", `${id}: a link`);
    assert.equal(paradigmFrom("#coach", id), "classic", `${id}: a saved choice`);
    assert.equal(paradigmFrom("#coach", "samsara", `?paradigm=${id}`), "classic", `${id}: before the #`);
  }
});

// @req UX-29 UX-1
test("the removed design a page was asked for, by the rule that picks its design: the hash's, else before the #, else the saved choice", () => {
  assert.equal(removedFrom("#coach?paradigm=hybrid", "samsara"), "hybrid", "a link");
  assert.equal(removedFrom("#coach", "bleach"), "bleach", "a saved choice");
  assert.equal(removedFrom("#coach", "samsara", "?paradigm=stormlight"), "stormlight", "before the #");
  assert.equal(removedFrom("#coach?paradigm=matrix", "hybrid"), null, "the link's own design wins over a removed saved one");
  assert.equal(removedFrom("#coach?paradigm=bleach", "samsara", "?paradigm=matrix"), "bleach", "the hash wins");
  assert.equal(removedFrom("#coach", "hybrid", "?paradigm=samsara"), null, "a design named before the # wins over the saved one");
  for (const id of ["classic", "samsara", "matrix", "neon", "", "__proto__", "toString", "Hybrid"]) assert.equal(removedFrom(`#coach?paradigm=${id}`, "classic"), null, `${id}: no removed design`);
  assert.equal(removedFrom("#coach", null), null);
  assert.equal(removedFrom(undefined, undefined), null);
});

// @req UX-29
test("the notice is owed for a removed design until it is dismissed, under its own key", () => {
  assert.equal(DESIGN_NOTICE_KEY, "wit-design-notice");
  assert.notEqual(DESIGN_NOTICE_KEY, MERGE_KEY);
  assert.equal(removedOwed("hybrid", from({})), "hybrid");
  assert.equal(removedOwed("bleach", from({ [MERGE_KEY]: "1" })), "bleach", "the merge notice's dismissal is not this one's");
  assert.equal(removedOwed("hybrid", from({ [DESIGN_NOTICE_KEY]: "1" })), null, "dismissed, it never shows again");
  for (const id of [null, undefined, "", "classic", "samsara", "neon", "__proto__"]) assert.equal(removedOwed(id as any, from({})), null, String(id));
});

// @req UX-29
test("the notice is one panel line in its exact words with a Dismiss button, never a toast or a live region", () => {
  assert.equal(removedText("hybrid"), "Hybrid was removed in Wit 2.12, so this is Classic");
  assert.equal(removedText("stormlight"), "Stormlight was removed in Wit 2.12, so this is Classic");
  const html = removedNotice("bleach");
  assert.ok(html.startsWith('<p class="design-notice">'), html);
  assert.ok(html.includes("Bleach was removed in Wit 2.12, so this is Classic."));
  const button = tags(html).find((x) => x.name === "button")!;
  assert.deepEqual([attr(button, "type"), attr(button, "data-act")], ["button", "design-dismiss"]);
  assert.ok(html.includes(">Dismiss<"), "the button says what it does");
  assert.ok(!/role="(status|alert)"|aria-live|toast/.test(html), "no live region, no toast");
  assert.equal((html.match(/<p\b/g) ?? []).length, 1, "one line");
});

// @req UX-29 UX-2
test("every design shows it where the page's lens note goes, above the headline, after the merge notice when both are owed", () => {
  for (const view of ["coach", "cost", "code"]) {
    const s = { removed: "hybrid" };
    const p = summaryParts(view, DATA, DEFS, s);
    assert.ok(p.lens!.startsWith(removedNotice("hybrid")), view);
    const html = renderSummary(view, DATA, DEFS, s);
    assert.ok(html.indexOf("design-notice") < html.indexOf('class="headline'), `${view}: above the headline`);
    assert.ok(!summaryParts(view, DATA, DEFS, {}).lens!.includes("design-notice"), `${view}: not unless owed`);
    const both = summaryParts(view, DATA, DEFS, { ...s, notice: true }).lens!;
    assert.ok(both.indexOf("merge-notice") < both.indexOf("design-notice"), `${view}: the merge notice first`);
  }
  for (const p of PARADIGMS as any[]) {
    const html = presentView(p, "coach", DATA, DEFS, { removed: "stormlight" });
    assert.equal((html.match(/class="design-notice"/g) ?? []).length, 1, `${p.id}: once`);
    assert.ok(html.indexOf("design-notice") < html.indexOf('class="headline'), `${p.id}: above the headline`);
  }
});
