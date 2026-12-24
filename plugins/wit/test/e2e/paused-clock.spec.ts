/**
 * The paused-clock helpers on today's page (fixtures.ts: nudge, settlePaused, stepTo): with the page's
 * clock paused, a transcript line still reaches the page on the live stream (UI-27) and the page reads
 * its view's answers again, driven only by runFor; History's fill moving on (S.fill.resume) reaches it
 * as `event: history`, and the page settles. Skips with a message when no Chrome is installed.
 *
 * Run: npx playwright test paused-clock
 */
import assert from "node:assert/strict";
import { nudge, openPage, pauseNow, settlePaused, stepTo, uiTest } from "./fixtures.ts";

// The page's clock runs on from NOW until the test pauses it.
const test = uiTest("wit-paused", {}, "running");
const overviewReads = (requests: string[]) => requests.filter((u) => new URL(u).pathname === "/api/wit_overview").length;

// @req UI-27
test("with the page's clock paused, a changed event on the live stream reads the view on screen again", async ({ S }) => {
  const w = await openPage(S, "#overview");
  const poke = await nudge(w.page, S, "changed");
  await pauseNow(w.page);
  // Past the 3 s an answer must reach before a change reads it again.
  await w.page.clock.runFor(3_000);
  await settlePaused(w.page, w);
  const before = overviewReads(w.requests);
  await poke(w);
  assert.ok(overviewReads(w.requests) > before, "Overview's answer was read again");
  assert.equal(w.inflight.size, 0, "and nothing is left in flight once settled");
  // stepTo reads the stage's data-at after each step: a stand-in stage proves it reads the right element.
  await w.page.evaluate(() => {
    const stage = document.createElement("div");
    stage.id = "code-stage";
    stage.setAttribute("data-at", "x");
    document.body.append(stage);
  });
  assert.deepEqual(await stepTo(w.page, w, 2), ["x", "x"], "each step reads the stage's data-at");
  assert.deepEqual(w.errors, []);
});

// @req UI-27
test("with the page's clock paused, a history event on the live stream reaches the page (S.fill.resume), which then settles", async ({ S }) => {
  const w = await openPage(S, "#overview");
  const poke = await nudge(w.page, S, "history");
  await pauseNow(w.page);
  await settlePaused(w.page, w);
  await poke(w);
  assert.equal(w.inflight.size, 0, "nothing left in flight once settled");
  assert.deepEqual(w.errors, []);
});
