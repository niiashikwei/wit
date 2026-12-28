// Now or History in the link (ARCH-25): from, to and at on the Code tab, validated as the server's ref grammar
// reads them, at dropped unless an end is named; the Code renderers' links keep the range and leave it (Now);
// ⌘K's range intents; and the stage's own keys, the playhead among them.
import assert from "node:assert/strict";
import { test } from "node:test";
import { REF_PATTERN } from "../src/analyze/history/refs.ts";
import { HX_REF, hxRefOf, rangeIntents } from "../web/src/history/range.js";
import { codeCtx, codeIntents, DEFAULTS, parseHash, toHash } from "../web/src/nav.js";
import { SC_STAGE_KEYS, scStageOnly, scStepOnly } from "../web/src/scene/stage.js";

// @req ARCH-25
test("from, to and at live in the Code tab's link: a ref the server's grammar takes (a tag, release name, SHA or HEAD), else none; at only beside an end; off Code, none", () => {
  assert.equal(HX_REF.source, new RegExp(REF_PATTERN).source, "the client reads refs as the server does");
  assert.deepEqual([DEFAULTS.from, DEFAULTS.to, DEFAULTS.at], [null, null, null]);
  for (const ok of ["v2.10", "v2.10.1", "HEAD", "a1b2c3d", "release/2.1", "v1+build"]) assert.equal(hxRefOf(ok), ok, ok);
  for (const bad of [null, "", "a..b", "x.lock", "2026-01-02", "-x", "x y", "a".repeat(101)]) assert.equal(hxRefOf(bad), null, String(bad));
  const s = parseHash("#code?from=v2.10.1&to=HEAD&at=abc1234");
  assert.deepEqual([s.from, s.to, s.at], ["v2.10.1", "HEAD", "abc1234"]);
  assert.equal(toHash(s), "#code?from=v2.10.1&to=HEAD&at=abc1234");
  assert.deepEqual(parseHash(toHash(s)), s);
  assert.deepEqual([parseHash("#code?to=v2.11").from, parseHash("#code?to=v2.11").to], [null, "v2.11"], "one end is History: the server names the other");
  assert.equal(parseHash("#code?at=abc1234").at, null, "at without an end is dropped");
  assert.equal(toHash({ view: "code", at: "abc1234" }), "#code", "and never written");
  assert.deepEqual([parseHash("#code?from=a..b&to=x.lock").from, parseHash("#code?from=a..b&to=x.lock").to], [null, null]);
  const off = parseHash("#cost?from=v1&to=v2");
  assert.deepEqual([off.from, off.to, off.at], [null, null, null], "only the Code tab has time");
  assert.equal(toHash({ view: "cost", from: "v1", to: "v2" }), "#cost");
  assert.equal(toHash({ view: "code", focus: "src", from: "v1", to: "v2", sel: "src/a.ts" }), "#code?focus=src&from=v1&to=v2&sel=src%2Fa.ts", "the range sits before the stage's own keys");
});

// @req ARCH-25 UX-22
test("the Code renderers' links keep the range (a level, a View) and the time links leave or set it: Now drops from, to and at, a range link names both ends and drops at", () => {
  const scope = { view: "code", focus: "src", from: "v1", to: "v2", at: "abc1234", sel: "src/a.ts" };
  const c = codeCtx({ focus: "src", sel: "src/a.ts", from: "v1", to: "v2", at: "abc1234", scope });
  assert.equal(c.href("src/b"), "#code?focus=src%2Fb&from=v1&to=v2&at=abc1234");
  assert.equal(c.nowHref, "#code?focus=src&sel=src%2Fa.ts");
  assert.equal(c.rangeHref("v2", "HEAD"), "#code?focus=src&from=v2&to=HEAD&sel=src%2Fa.ts");
  assert.equal(c.rangeHref("v2", "HEAD", "abc"), "#code?focus=src&from=v2&to=HEAD&at=abc&sel=src%2Fa.ts");
  assert.deepEqual([c.from, c.to, c.at], ["v1", "v2", "abc1234"]);
  const now = codeCtx({});
  assert.deepEqual([now.from, now.to, now.at, now.time], [null, null, null, null]);
  const time = { history: false };
  assert.equal(codeCtx({ time }).time, time, "the shell's time passes through to the stage");
});

// @req ARCH-25 UI-10 ARCH-38
test("⌘K's range intents: compare P to Q, since X, what X shipped, play from X and when the schema last changed open History on the Code tab's Map; a name that isn't a ref asks nothing", () => {
  const t = (q: string) => rangeIntents(q).map((r: any) => [r.label, r.hint, r.target]);
  assert.deepEqual(t("compare v2.10 to v2.11"), [["Compare v2.10 to v2.11", "Code › Map › History", { view: "code", pic: "map", from: "v2.10", to: "v2.11" }]]);
  assert.deepEqual(t("Compare v2.10 with v2.11?"), [["Compare v2.10 to v2.11", "Code › Map › History", { view: "code", pic: "map", from: "v2.10", to: "v2.11" }]]);
  assert.deepEqual(t("v2.10..v2.11"), [["Compare v2.10 to v2.11", "Code › Map › History", { view: "code", pic: "map", from: "v2.10", to: "v2.11" }]]);
  assert.deepEqual(t("since v2.11.0"), [["Since v2.11.0", "Code › Map › History", { view: "code", pic: "map", from: "v2.11.0", to: "HEAD" }]]);
  assert.deepEqual(t("what changed since `v2.11.0`"), [["Since v2.11.0", "Code › Map › History", { view: "code", pic: "map", from: "v2.11.0", to: "HEAD" }]]);
  assert.deepEqual(t("what v2.11 shipped"), [["What v2.11 shipped", "Code › Map › History", { view: "code", pic: "map", to: "v2.11" }]]);
  assert.deepEqual(t("v2.11 shipped"), [["What v2.11 shipped", "Code › Map › History", { view: "code", pic: "map", to: "v2.11" }]]);
  assert.deepEqual(t("play from v2.0"), [["Play from v2.0", "Code › Map › History", { view: "code", pic: "map", from: "v2.0", to: "HEAD" }]]);
  for (const q of ["", "compare", "since", "since a..b", "compare a to x.lock", "what shipped", "since 2026-01-02"]) assert.deepEqual(rangeIntents(q), [], q);
  // 2.14: when the schema last changed, History to HEAD on the Map's Data root, where Data's section says.
  const schema = { view: "code", pic: "map", focus: "db:", to: "HEAD" };
  for (const q of ["when did the schema last change?", "When did the schema change", "when was the schema last changed", "last schema change", "when did the database schema last change"]) assert.deepEqual(t(q), [["When the schema last changed", "Code › Map › History › Data", schema]], q);
  assert.deepEqual(rangeIntents("when did the schema"), []);
  assert.deepEqual(codeIntents("since v2.11.0").map((r: any) => r.label), ["Since v2.11.0"], "the palette's code intents include them");
  assert.equal(codeIntents("since v2.11.0")[0]!.kind, "intent");
});

// @req UX-22 ARCH-25
test("the playhead is the stage's own key: moving it alone redraws in place; a new range does not", () => {
  assert.ok(SC_STAGE_KEYS.includes("at"));
  const was = { view: "code", pic: "map", from: "v1", to: "v2", at: null };
  assert.equal(scStageOnly(was, { ...was, at: "abc1234" }), true);
  assert.equal(scStageOnly(was, { ...was, from: "v0" }), false);
  assert.equal(scStageOnly(was, { ...was, to: null, from: null }), false);
});

// @req UX-22 ARCH-29 PERF-8
test("a step is a link change of the playhead alone, on the Code tab's Map (PERF-8's step redraws the figure alone); any other key with it, another View or tab, or no change is not", () => {
  const was = { view: "code", pic: "map", from: "v1", to: "v2", at: null };
  assert.equal(scStepOnly(was, { ...was, at: "abc1234" }), true);
  assert.equal(scStepOnly({ ...was, pic: undefined }, { ...was, pic: undefined, at: "abc1234" }), true, "the Map is the default View");
  assert.equal(scStepOnly(was, was), false, "no change");
  assert.equal(scStepOnly(was, { ...was, at: "abc1234", sel: "src/a.ts" }), false);
  assert.equal(scStepOnly(was, { ...was, at: "abc1234", from: "v0" }), false);
  assert.equal(scStepOnly({ ...was, pic: "deps" }, { ...was, pic: "deps", at: "abc1234" }), false);
  assert.equal(scStepOnly({ ...was, view: "flow" }, { ...was, view: "flow", at: "abc1234" }), false);
});
