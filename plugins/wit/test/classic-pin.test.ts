// Classic is pinned: the HTML every view produces for a seeded model is byte-identical to the
// committed snapshot (test/fixtures/classic-views.json), so the paradigm work never moves it.
// Re-pin on purpose only: WIT_UPDATE_SNAPSHOT=1 node --test --import ./plugins/wit/test/setup.ts plugins/wit/test/classic-pin.test.ts
import assert from "node:assert/strict";
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { renderGlossary, renderSummary, renderTabs, VIEWS } from "../web/src/nav.js";
import { paradigmOf, presentView } from "../web/src/paradigms/index.js";
import { DEFS, FIXTURES, SUMMARY_VIEWS, states } from "./helpers/paradigmFixture.ts";

const SNAP = join(FIXTURES, "classic-views.json");

/** Today's Classic output, page by page. */
function classicPages(): Record<string, string> {
  const pages: Record<string, string> = {};
  for (const v of SUMMARY_VIEWS) for (const { key, s, data } of states(v)) pages[key] = renderSummary(v, data, DEFS, s);
  pages.glossary = renderGlossary(DEFS);
  pages["glossary?q=cache&metric=tokens.cacheHitRate"] = (renderGlossary as any)(DEFS, "cache", "tokens.cacheHitRate");
  pages.tabs = renderTabs(VIEWS);
  return pages;
}

if (process.env.WIT_UPDATE_SNAPSHOT) writeFileSync(SNAP, JSON.stringify(classicPages(), null, 1) + "\n");

// @req UI-9 UI-3 UX-3
test("Classic is pinned: every view's summary at every level, and the Glossary, match the committed snapshot byte for byte", () => {
  const pinned = JSON.parse(readFileSync(SNAP, "utf8"));
  const now = classicPages();
  assert.deepEqual(Object.keys(now), Object.keys(pinned));
  for (const k of Object.keys(pinned)) assert.equal(now[k], pinned[k], k);
  assert.ok(Object.keys(pinned).length >= 9 * 6, "every view in several states");
});

// @req UI-9 UI-3
test("Classic through the paradigm pipeline (present, frame, nav) is the same bytes as the pinned Classic", () => {
  const pinned = JSON.parse(readFileSync(SNAP, "utf8"));
  const classic = paradigmOf("classic") as any;
  for (const v of SUMMARY_VIEWS) for (const { key, s, data } of states(v)) assert.equal(presentView(classic, v, data, DEFS, s), pinned[key], key);
  assert.equal(classic.nav(VIEWS, { view: "overview", defs: DEFS }), pinned.tabs);
});
