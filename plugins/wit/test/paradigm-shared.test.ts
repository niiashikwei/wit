// The pieces the paradigms share (web/src/paradigms/shared.js): a trend's size in words, a band's
// word, how much a verdict needs a look, and a tally of verdicts in words. One place, so Samsara,
// Google Earth and Hybrid cannot word the same thing differently.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { MODULES } from "../build/inline.ts";
import { BAND_WORD, pctText, SEVERITY, tallyOf } from "../web/src/paradigms/shared.js";

const DIR = join(import.meta.dirname, "..", "web", "src", "paradigms");

// @req UX-2 UX-5
test("shared: a trend's size is a whole percentage, or 'sharply' past 300%, either way round", () => {
  assert.equal(pctText(0.123), "12%");
  assert.equal(pctText(-0.5), "50%");
  assert.equal(pctText(3), "300%");
  assert.equal(pctText(3.01), "sharply");
  assert.equal(pctText(-4), "sharply");
  assert.equal(pctText(0), "0%");
});

// @req UX-2 UX-5
test("shared: band words and severity: bad needs a look most, then warn, good, and unknown least", () => {
  assert.deepEqual(BAND_WORD, { good: "Good", warn: "Needs a look", bad: "Bad" });
  assert.deepEqual(Object.entries(SEVERITY).sort((a, b) => b[1] - a[1]).map(([k]) => k), ["bad", "warn", "good", "unknown"]);
});

// @req UX-2 UX-5
test("shared: a tally counts verdicts in the words' order, leaves zeros out, and a word can agree with its count", () => {
  const words = { good: "helping", warn: (n: number) => (n === 1 ? "needs a look" : "need a look"), bad: "hurting" };
  assert.deepEqual(tallyOf(["bad", "good", "warn", "good", "unknown"], words), [["good", "2 helping"], ["warn", "1 needs a look"], ["bad", "1 hurting"]]);
  assert.deepEqual(tallyOf(["warn", "warn"], words), [["warn", "2 need a look"]]);
  assert.deepEqual(tallyOf([], words), []);
});

// @req UX-5 UI-3
test("shared: bundled before the paradigms, and the paradigms word these things through it, not their own copies", () => {
  assert.ok(MODULES.indexOf("paradigms/shared.js") >= 0 && MODULES.indexOf("paradigms/shared.js") < MODULES.indexOf("paradigms/samsara.js"));
  for (const f of ["samsara.js", "earth.js", "hybrid.js"]) {
    const src = readFileSync(join(DIR, f), "utf8");
    assert.match(src, /from "\.\/shared\.js"/, f);
    assert.doesNotMatch(src, /"sharply"/, `${f}: the trend size comes from pctText`);
    assert.doesNotMatch(src, /"Needs a look"/, `${f}: the band word comes from BAND_WORD`);
  }
});
