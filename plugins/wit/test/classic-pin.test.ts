// Classic is pinned: the HTML every view produces for a seeded model is byte-identical to the
// committed snapshot (test/fixtures/classic-views.json), so the paradigm work never moves it.
// Re-pin on purpose only, never on CI (refused when CI is set): WIT_UPDATE_SNAPSHOT=1 node --test --import ./plugins/wit/test/setup.ts plugins/wit/test/classic-pin.test.ts
import assert from "node:assert/strict";
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { renderGlossary, renderSummary, renderTabs, VIEWS } from "../web/src/nav.js";
import { paradigmOf, paradigmSwitcher, presentView } from "../web/src/paradigms/index.js";
import { DEFS, FIXTURES, SUMMARY_VIEWS, states } from "./helpers/paradigmFixture.ts";
import { repinMode } from "./helpers/repin.ts";
import { overhead } from "../src/core/budget.ts";
import { overheadChip, overheadPopover } from "../web/src/nav.js";

const SNAP = join(FIXTURES, "classic-views.json");

/** Today's Classic output, page by page. */
function classicPages(): Record<string, string> {
  const pages: Record<string, string> = {};
  for (const v of SUMMARY_VIEWS) for (const { key, s, data } of states(v)) pages[key] = renderSummary(v, data, DEFS, s);
  pages.glossary = renderGlossary(DEFS);
  pages["glossary?q=cache&metric=tokens.cacheHitRate"] = (renderGlossary as any)(DEFS, "cache", "tokens.cacheHitRate");
  pages.tabs = renderTabs(VIEWS);
  // The page's own structure: the design bar above the header (UX-11), as a Classic page opens.
  pages["design-bar"] = paradigmSwitcher("classic");
  // The header's "Wit used" chip and its popover (BUD-10), over the pinned spend fixture, live 3 s after reading.
  const at = Date.UTC(2026, 11, 10, 12);
  const spend = readFileSync(join(FIXTURES, "overhead-spend.jsonl"), "utf8").split("\n").filter((l) => l.startsWith("{")).map((l) => JSON.parse(l));
  const o = overhead(at, spend);
  pages["wit-used"] = overheadChip(o, { state: "live", now: at }) + overheadPopover(o, { state: "live", now: at + 3000, okAt: at });
  return pages;
}

const repin = repinMode(process.env);
if (repin.write) {
  console.warn(repin.notice);
  writeFileSync(SNAP, JSON.stringify(classicPages(), null, 1) + "\n");
}

// @req UI-9 UI-3 UX-3
test("Classic is pinned: every view's summary at every level, and the Glossary, match the committed snapshot byte for byte", () => {
  const pinned = JSON.parse(readFileSync(SNAP, "utf8"));
  const now = classicPages();
  assert.deepEqual(Object.keys(now), Object.keys(pinned));
  for (const k of Object.keys(pinned)) assert.equal(now[k], pinned[k], k);
  assert.ok(Object.keys(pinned).length >= 9 * 6, "every view in several states");
});

// @req UX-11 UX-3
test("the design bar is pinned with Classic: its markup as a Classic page opens is the committed one", () => {
  const pinned = JSON.parse(readFileSync(SNAP, "utf8"));
  assert.equal(pinned["design-bar"], paradigmSwitcher("classic"));
  assert.match(pinned["design-bar"], /role="radiogroup"/);
});

// @req UI-9 UI-3
test("Classic through the paradigm pipeline (present, frame, nav) is the same bytes as the pinned Classic", () => {
  const pinned = JSON.parse(readFileSync(SNAP, "utf8"));
  const classic = paradigmOf("classic") as any;
  for (const v of SUMMARY_VIEWS) for (const { key, s, data } of states(v)) assert.equal(presentView(classic, v, data, DEFS, s), pinned[key], key);
  assert.equal(classic.nav(VIEWS, { view: "overview", defs: DEFS }), pinned.tabs);
});

// @req UX-3
test("re-pinning is on purpose only: refused when CI is set, and loud when it writes", () => {
  assert.deepEqual(repinMode({}), { write: false, notice: null });
  assert.deepEqual(repinMode({ CI: "true" }), { write: false, notice: null }, "CI alone just checks");
  for (const CI of ["true", "1", "yes"]) assert.throws(() => repinMode({ WIT_UPDATE_SNAPSHOT: "1", CI }), /refused in CI/, CI);
  for (const CI of ["", "0", "false"]) assert.equal(repinMode({ WIT_UPDATE_SNAPSHOT: "1", CI }).write, true, `CI=${JSON.stringify(CI)} is not CI`);
  const m = repinMode({ WIT_UPDATE_SNAPSHOT: "1" });
  assert.equal(m.write, true);
  assert.match(m.notice!, /RE-PINNING/);
  assert.match(m.notice!, /classic-views\.json/);
  assert.match(m.notice!, /review the diff/i);
});
