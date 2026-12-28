/**
 * History's transport (ARCH-28, UX-26, UX-27, UX-24) in headless Chrome, on the releases seed
 * (test/sim/scenarios/releases.ts), range v2.10.1 → v2.11.1 (c11 → c21): step back and forward, ▶ playing a step
 * every 500 ms and ❚❚ writing where it stopped into the link, ◀ playing the same frames backwards, Back while playing
 * returning to the state before Play; "▶ Play the story" pausing at its chapters (the billing cycle at c13, then the
 * v2.11.0 tag at c17) with a focusable notice, i, Continue and Explore here; buffering on a frame not read yet; a
 * hidden page pausing; the keys only on the tree; and a step-touched file's pulse, or its corner tick under reduced
 * motion. The page's clock is paused (page.clock.pauseAt) and moved only by runFor, read with stepTo and settlePaused.
 *
 * Run: npm run build && npx playwright test code-history-play
 */
import assert from "node:assert/strict";
import { expect, type Route } from "@playwright/test";
import { releases } from "../sim/scenarios/releases.ts";
import { nudge, openPage, pauseNow, settlePaused, STEP_MS, stepTo, uiTest, type OpenOptions, type Opened, type Suite } from "./fixtures.ts";
import { historyAt, SHAS, seedScenario } from "./history.ts";

const test = uiTest("wit-play", { extra: seedScenario(releases) }, "running");
const sha12 = (id: string) => SHAS.get("releases")![id]!.slice(0, 12);
const shas = (...ids: string[]) => ids.map(sha12);
const RANGE = "#code?focus=src%2Fbilling&from=v2.10.1&to=v2.11.1";

/** The playhead the stage shows, the one the link names and how many entries the tab's history has. */
const where = (page: Opened["page"]) =>
  page.evaluate(() => ({
    at: document.querySelector("#code-stage")?.getAttribute("data-at") ?? null,
    link: new URLSearchParams(location.hash.split("?")[1]).get("at"),
    entries: history.length,
    playing: !!document.querySelector('#code-stage [data-pb="pause"]'),
  }));

/** What the stage's one polite status region says. */
const said = (page: Opened["page"]) => page.evaluate(() => document.querySelector("#hx-status")?.textContent ?? null);
/** A column's short SHA, as the status region names it. */
const sha7 = (id: string) => sha12(id).slice(0, 7);

/** Opens the range in History, waits for its strip and the Map at the playhead, then pauses the page's clock. */
async function paused(S: Suite, hash: string, opts: OpenOptions = {}, before?: (w: Opened) => Promise<void>): Promise<Opened> {
  const w = await openPage(S, hash, opts);
  await historyAt(w.page);
  await w.page.waitForSelector("#code-stage .pb [data-pb]", { timeout: 20_000 });
  await before?.(w);
  // Scrolled there while the clock runs: a paused page doesn't finish scrolling for a click.
  await w.page.locator("#code-stage .pb").scrollIntoViewIfNeeded();
  await pauseNow(w.page);
  await settlePaused(w.page, w);
  return w;
}

/** A click on the stage, then the page's time past the link's throttle, settled. */
async function press(w: Opened, sel: string) {
  await w.page.click(sel);
  await w.page.clock.runFor(STEP_MS);
  await settlePaused(w.page, w);
}

/** A click that starts play: settled, with no page time passed (the first step is a step's time away). */
async function tap(w: Opened, sel: string) {
  await w.page.click(sel);
  await settlePaused(w.page, w);
}

/**
 * Steps a playing page until play stops (at most `n` steps) and says where it stopped. (A step's settle moves page time
 * while reads are in flight, so a busy machine can take two steps inside one; a long play is read by where it ends.)
 */
async function playOut(w: Opened, n = 12) {
  for (let i = 0; i < n && (await where(w.page)).playing; i++) await stepTo(w.page, w, 1);
  return where(w.page);
}

/** Turns "Pause at chapters" off in the ⋯ menu. */
async function noChapters(w: Opened) {
  await press(w, '#code-stage [data-pb="menu"]');
  await press(w, '#code-stage [data-pb="chapters"]');
  assert.equal(await w.page.getAttribute('#code-stage [data-pb="chapters"]', "aria-pressed"), "false");
  await press(w, '#code-stage [data-pb="menu"]');
}

// @req ARCH-28 UX-27
test("the transport: step forward and back move the playhead a commit and replace at=; ▶ plays a step every 500 ms; ❚❚ writes where it stopped; ◀ plays the same frames backwards; Back while playing returns to the state before Play", async ({ S }) => {
  const w = await paused(S, `${RANGE}&at=${sha12("c12")}`);
  const { page } = w;
  // The strip's pictures keep to the strip (Flow's own .tl rules never stretch them over what is below).
  const boxes = await page.evaluate(() => ["#code-stage .tl-track", "#code-stage .tl-hist", "#code-stage .tl-over", "#code-stage .tl-over svg"].map((q) => Math.round(document.querySelector(q)!.getBoundingClientRect().height)));
  assert.deepEqual(boxes, [56, 56, 6, 6]);
  const start = await where(page);
  assert.equal(start.at, sha12("c12"));
  await press(w, '#code-stage [data-pb="fwd"]');
  assert.deepEqual(await where(page), { ...start, at: sha12("c13"), link: sha12("c13") }, "a step forward, replaced");
  await press(w, '#code-stage [data-pb="back"]');
  assert.deepEqual(await where(page), { ...start, at: sha12("c12"), link: sha12("c12") }, "and back");
  await noChapters(w);
  await tap(w, '#code-stage [data-pb="play"]');
  assert.deepEqual(await where(page), { ...start, link: sha12("c12"), entries: start.entries + 1, playing: true }, "the start of Play is pushed; nothing moves before a step's time");
  assert.deepEqual(await stepTo(page, w, 4), shas("c13", "c14", "c15", "c16"));
  assert.equal((await where(page)).link, sha12("c12"), "while playing the playhead is the stage's alone");
  await press(w, '#code-stage [data-pb="pause"]');
  assert.deepEqual(await where(page), { at: sha12("c16"), link: sha12("c16"), entries: start.entries + 1, playing: false }, "❚❚ writes where it stopped");
  // ◀: the same frames, reversed.
  await press(w, '#code-stage [data-pb="menu"]');
  await tap(w, '#code-stage [data-pb="rev"]');
  assert.deepEqual(await stepTo(page, w, 3), shas("c15", "c14", "c13"));
  // Back while playing: paused, at the state before this Play.
  await page.evaluate(() => history.back());
  await settlePaused(page, w);
  await page.clock.runFor(2 * STEP_MS);
  await settlePaused(page, w);
  assert.deepEqual(await where(page), { at: sha12("c16"), link: sha12("c16"), entries: start.entries + 2, playing: false });
  assert.deepEqual(w.errors, []);
  await page.close();
});

// @req ARCH-28 UX-24
test("▶ Play the story plays from the range's first commit and pauses at its chapters: the billing cycle at c13, a focusable notice that i reaches, then ▶ Continue on to the v2.11.0 tag at c17; Explore here ends the story there with at= in the link", async ({ S }) => {
  const w = await paused(S, RANGE);
  const { page } = w;
  await page.waitForSelector("#hx-panel #hs-play");
  assert.equal(await page.textContent("#hx-panel #hs-play"), "▶ Play the story (~5 s)");
  await tap(w, "#hx-panel #hs-play");
  assert.deepEqual(await stepTo(page, w, 1), shas("c13"), "the first chapter, c13 (the scenario's firstChapter)");
  assert.equal((await where(page)).playing, false, "paused there");
  assert.match((await said(page))!, new RegExp(`^Paused at a chapter: a cycle between src/billing/invoice\\.ts and src/billing/tax\\.ts.*, ${sha7("c13")} '`), "the pause said once");
  assert.match((await page.textContent("#pb-notice"))!, /Paused at a chapter.*a cycle between src\/billing\/invoice\.ts and src\/billing\/tax\.ts/);
  assert.equal(await page.getAttribute("#pb-notice", "tabindex"), "-1");
  assert.equal(await page.getAttribute("#pb-notice", "role"), null, "a panel line, not a live region or a toast");
  await page.focus("#hx-tree");
  await page.keyboard.press("i");
  assert.equal(await page.evaluate(() => document.activeElement?.id), "pb-notice", "i inspects it");
  await tap(w, '#pb-notice [data-pb="continue"]');
  assert.deepEqual(await stepTo(page, w, 4), shas("c14", "c15", "c16", "c17"));
  assert.match((await page.textContent("#pb-notice"))!, /Release v2\.11\.0/);
  // Narrow, the panel is a sheet and the transport carries an I chip, which opens the sheet onto the notice.
  await page.setViewportSize({ width: 600, height: 900 });
  // The narrow media query's change reaches the page in real time, whatever its paused clock: waited for, as the sheet it draws.
  await expect.poll(() => page.getAttribute("#code-stage", "data-sheet"), { message: "a sheet (I, wide, opened none)" }).toBe("peek");
  await settlePaused(page, w);
  await page.click('#code-stage [data-pb="inspect"]');
  await settlePaused(page, w);
  assert.equal(await page.evaluate(() => document.activeElement?.id), "pb-notice", "the chip inspects it");
  assert.equal(await page.getAttribute("#code-stage", "data-sheet"), "open", "the sheet opened onto it");
  await press(w, '#pb-notice [data-pb="explore"]');
  assert.equal(await page.$("#pb-notice"), null, "Explore here ends the story");
  assert.deepEqual([(await where(page)).at, (await where(page)).link, (await where(page)).playing], [sha12("c17"), sha12("c17"), false]);
  assert.deepEqual(w.errors, []);
  await page.close();
});

// @req ARCH-28
test("buffering: play never passes a frame not read yet; the stage says data-buffering and holds, then steps once the frame comes; a range still being read is read again", async ({ S, context }) => {
  // A range not yet at its target tier is read again on the loader's ladder (1 s first): the first answer here says
  // tier2, so the loader asks again, and the real answer (complete) ends it.
  let polled = 0;
  const tier2 = async (r: Route) => {
    polled += 1;
    const res = await r.fetch();
    const body = await res.text();
    await r.fulfill({ response: res, body: polled === 1 ? body.replaceAll('"readiness":"complete"', '"readiness":"tier2"') : body });
  };
  await context.route((u) => u.pathname === "/api/wit_evolution_frames", tier2);
  const w = await paused(S, `${RANGE}&at=${sha12("c12")}`);
  await w.page.clock.runFor(1000);
  await settlePaused(w.page, w);
  assert.ok(polled >= 2, `read again after a tier2 answer (${polled} reads)`);
  await context.unroute((u) => u.pathname === "/api/wit_evolution_frames", tier2);
  const { page } = w;
  const held: { r: Route | null } = { r: null };
  await page.route((u) => u.pathname === "/api/wit_evolution_page" && u.searchParams.get("detail") === "map" && u.searchParams.get("at") === sha12("c14"), (r) => { held.r = r; });
  await noChapters(w);
  await tap(w, '#code-stage [data-pb="play"]');
  // c13's step (its frame read ahead); c14's frame, asked ahead now, is held, so nothing settles: read the stage directly.
  await page.clock.runFor(STEP_MS);
  await page.waitForFunction((c13) => document.querySelector("#code-stage")?.getAttribute("data-at") === c13, sha12("c13"));
  await page.clock.runFor(4 * STEP_MS);
  await page.waitForFunction(() => document.querySelector("#code-stage")?.getAttribute("data-buffering") === "true");
  assert.equal((await where(page)).at, sha12("c13"), "held at the last frame read");
  assert.equal(await said(page), "Waiting for history…", "said once the step holds");
  assert.ok(held.r, "c14's frame was asked for");
  await held.r.continue();
  await settlePaused(page, w);
  assert.equal((await where(page)).at, sha12("c14"), "the step taken once it came");
  assert.equal(await page.getAttribute("#code-stage", "data-buffering"), null);
  assert.deepEqual(w.errors, []);
  await page.close();
});

// @req ARCH-28
test("leaving History while the loader waits to read a range again drops that read: back on Now, no read of the range follows", async ({ S, context }) => {
  let reads = 0;
  const tier2 = async (r: Route) => {
    reads += 1;
    const res = await r.fetch();
    await r.fulfill({ response: res, body: (await res.text()).replaceAll('"readiness":"complete"', '"readiness":"tier2"') });
  };
  await context.route((u) => u.pathname === "/api/wit_evolution_frames", tier2);
  const w = await openPage(S, RANGE);
  const { page } = w;
  await page.waitForSelector('#code-stage[data-time="history"]', { timeout: 20_000 });
  await pauseNow(page);
  await settlePaused(page, w);
  const before = reads;
  assert.ok(before >= 1);
  await page.evaluate(() => { location.hash = "#code?focus=src%2Fbilling"; });
  await settlePaused(page, w);
  await page.clock.runFor(60_000);
  await settlePaused(page, w);
  assert.equal(await page.getAttribute("#code-stage", "data-time"), "now");
  assert.equal(reads, before, "the waiting read was dropped");
  await context.unroute((u) => u.pathname === "/api/wit_evolution_frames", tier2);
  assert.deepEqual(w.errors, []);
  await page.close();
});

// @req ARCH-28
test("a hidden page pauses play at 2× by commit (both picked in the menu): the playhead stays where it was and the link names it", async ({ S }) => {
  const w = await paused(S, `${RANGE}&at=${sha12("c12")}`);
  const { page } = w;
  await noChapters(w);
  await press(w, '#code-stage [data-pb="menu"]');
  await press(w, '#code-stage [data-pb-speed="2"]');
  await press(w, '#code-stage [data-pb-unit="commit"]');
  assert.equal(await page.getAttribute('#code-stage [data-pb-unit="commit"]', "aria-pressed"), "true", "Step by Commit, picked in the menu");
  await press(w, '#code-stage [data-pb="menu"]');
  await tap(w, '#code-stage [data-pb="play"]');
  assert.deepEqual(await stepTo(page, w, 1), shas("c14"), "2×: two commits a step");
  await page.evaluate(() => {
    Object.defineProperty(document, "visibilityState", { value: "hidden", configurable: true });
    document.dispatchEvent(new Event("visibilitychange"));
  });
  await page.clock.runFor(4 * STEP_MS);
  await settlePaused(page, w);
  assert.deepEqual(await where(page), { ...(await where(page)), at: sha12("c14"), link: sha12("c14"), playing: false });
  assert.match((await said(page))!, new RegExp(`^Paused at ${sha7("c14")} '.*\\(the page was hidden\\)\\.$`));
  assert.deepEqual(w.errors, []);
  await page.close();
});

// @req UX-26
test("the keys work only on the tree: . and , step, L plays and K pauses, ] goes to the next chapter, A sets the range's start at the playhead, ? lists the keys; typing in From and Space on a focused button leave play alone", async ({ S }) => {
  const w = await paused(S, `${RANGE}&at=${sha12("c12")}`);
  const { page } = w;
  const key = async (k: string) => {
    await page.keyboard.press(k);
    await page.clock.runFor(STEP_MS);
    await settlePaused(page, w);
  };
  await page.focus("#hx-tree");
  await key(".");
  assert.equal((await where(page)).at, sha12("c13"));
  await key(",");
  assert.equal((await where(page)).at, sha12("c12"));
  await key("]");
  assert.equal((await where(page)).at, sha12("c13"), "the next chapter: the cycle at c13");
  await key("]");
  assert.equal((await where(page)).at, sha12("c17"), "then the v2.11.0 tag");
  await key("?");
  assert.match((await page.textContent("#pb-help"))!, /J plays backwards, again faster.*\? lists these keys/);
  assert.equal(await page.getAttribute('#code-stage [data-pb="help"]', "aria-expanded"), "true", "the Keys button says the list is open");
  await press(w, '#code-stage [data-pb="help"]');
  assert.equal(await page.$("#pb-help"), null, "Keys closes it");
  await page.focus("#hx-tree");
  await page.keyboard.press("l");
  await settlePaused(page, w);
  assert.equal((await where(page)).playing, true);
  await page.keyboard.press("k");
  await settlePaused(page, w);
  assert.equal((await where(page)).playing, false);
  await key("[");
  assert.equal((await where(page)).at, sha12("c13"), "[ the previous chapter");
  await key("]");
  await page.keyboard.press(" ");
  await settlePaused(page, w);
  assert.equal((await where(page)).playing, true, "Space plays");
  await page.keyboard.press(" ");
  await settlePaused(page, w);
  assert.equal((await where(page)).playing, false, "and pauses");
  await key("a");
  const hashQ = async () => new URLSearchParams((await page.evaluate(() => location.hash)).split("?")[1]);
  const q = await hashQ();
  assert.equal(q.get("from"), "v2.11.0", "A at the playhead: the tag there");
  // A and B push the link: the page draws what they said on the hashchange, which the browser delivers in real time.
  await expect.poll(() => said(page)).toBe("Range start (A) set to v2.11.0.");
  await settlePaused(page, w);
  await page.focus("#hx-tree");
  await key(",");
  await key("b");
  assert.equal((await hashQ()).get("to"), sha12("c20"), "B at the playhead, one commit before the old end");
  await expect.poll(() => said(page)).toBe(`Range end (B) set to ${sha7("c20")}.`);
  await settlePaused(page, w);
  await page.focus("#hx-tree");
  await key("t");
  assert.equal((await hashQ()).get("details"), "1", "T opens As table");
  // Typing in From moves nothing, and starts nothing.
  const before = await where(page);
  await page.fill("#tl-from", "");
  await page.type("#tl-from", "v2.11.1 ");
  await page.clock.runFor(4 * STEP_MS);
  await settlePaused(page, w);
  assert.deepEqual(await where(page), before);
  // Space on a focused button is the button's: it opens the menu, it doesn't play.
  await page.focus('#code-stage [data-pb="menu"]');
  await key(" ");
  assert.equal(await page.getAttribute('#code-stage [data-pb="menu"]', "aria-expanded"), "true");
  assert.equal((await where(page)).playing, false);
  assert.deepEqual(w.errors, []);
  await page.close();
});

// @req UX-26
test("in Matrix, Backspace on a focused ▶ is the stage's: it doesn't fly up a level or move focus", async ({ S }) => {
  const m = await paused(S, `${RANGE}&at=${sha12("c12")}`, { paradigm: "matrix" });
  const level = await m.page.getAttribute("[data-mx-level]", "data-mx-level");
  await m.page.focus('#code-stage [data-pb="play"]');
  await m.page.keyboard.press("Backspace");
  await m.page.clock.runFor(STEP_MS);
  await settlePaused(m.page, m);
  assert.equal(await m.page.getAttribute("[data-mx-level]", "data-mx-level"), level);
  assert.equal(await m.page.evaluate(() => document.activeElement?.getAttribute("data-pb")), "play");
  assert.equal((await where(m.page)).playing, false);
  assert.deepEqual(m.errors, []);
  await m.page.close();
});

// @req UX-26 ARCH-28
test("the status region says each step by hand (its commit, place and change), the play state once when play starts, a pause where it stopped, and the end reached, B forwards and A backwards, with at= written there", async ({ S }) => {
  const w = await paused(S, `${RANGE}&at=${sha12("c12")}`);
  const { page } = w;
  const day = "'[^']*' \\d+ \\w+ \\d{4}";
  await press(w, '#code-stage [data-pb="fwd"]');
  assert.match((await said(page))!, new RegExp(`^${sha7("c13")} ${day}, 2 of 10: \\d+ files? changed, \\d+ flags? introduced$`), "c13: the cycle comes");
  await press(w, '#code-stage [data-pb="back"]');
  assert.match((await said(page))!, new RegExp(`^${sha7("c12")} ${day}, 1 of 10: \\d+ files? changed$`), "back to c12: the files differ, no flag is new");
  await noChapters(w);
  await tap(w, '#code-stage [data-pb="play"]');
  assert.equal(await said(page), "Playing forwards at 1×");
  assert.deepEqual(await stepTo(page, w, 2), shas("c13", "c14"));
  assert.equal(await said(page), "Playing forwards at 1×", "continuous play says nothing more");
  await press(w, '#code-stage [data-pb="pause"]');
  assert.match((await said(page))!, new RegExp(`^Paused at ${sha7("c14")} ${day}\\.$`));
  await tap(w, '#code-stage [data-pb="play"]');
  const atB = await playOut(w);
  assert.deepEqual([atB.at, atB.link, atB.playing], [sha12("c21"), sha12("c21"), false], "play ends at B, written into the link");
  assert.match((await said(page))!, new RegExp(`^Reached B: ${sha7("c21")} ${day}\\.$`));
  await press(w, '#code-stage [data-pb="menu"]');
  await tap(w, '#code-stage [data-pb="rev"]');
  assert.equal(await said(page), "Playing backwards at 1×");
  const atA = await playOut(w);
  assert.deepEqual([atA.at, atA.link, atA.playing], [sha12("c12"), sha12("c12"), false], "backwards, play ends at A + 1");
  assert.match((await said(page))!, new RegExp(`^Reached A: ${sha7("c12")} ${day}\\.$`));
  assert.deepEqual(w.errors, []);
  await page.close();
});

// @req ARCH-28 UX-27
test("a link whose at= is a tag (v2.11.0, c17): a step from it marks the files it touched, from the frame read for the tag's column", async ({ S }) => {
  const w = await paused(S, `${RANGE}&at=v2.11.0`);
  const { page } = w;
  assert.equal((await where(page)).at, sha12("c17"));
  await press(w, '#code-stage [data-pb="fwd"]');
  assert.equal((await where(page)).at, sha12("c18"));
  assert.match((await page.getAttribute('#hx-tree a.hx-cell[data-path="src/billing/invoice.ts"]', "aria-label"))!, /changed at this step/, "c18 broke test-first in invoice.ts");
  assert.match((await said(page))!, /, 7 of 10: 1 file changed, 1 flag introduced$/);
  assert.deepEqual(w.errors, []);
  await page.close();
});

// @req UX-27
test("a cell touched by consecutive steps keeps one pulse: invoice.ts, touched at c13 and again at c14, keeps its element and its pulse class through every draw (data-pulses counts each pulse started)", async ({ S }) => {
  const w = await paused(S, `${RANGE}&at=${sha12("c12")}`, { motion: true });
  const { page } = w;
  const cell = '#hx-tree a.hx-cell[data-path="src/billing/invoice.ts"]';
  const pulses = async () => Number(await page.getAttribute("#code-stage", "data-pulses") ?? 0);
  await press(w, '#code-stage [data-pb="fwd"]');
  await page.waitForFunction(() => Number(document.querySelector("#code-stage")?.getAttribute("data-pulses") ?? 0) > 0);
  const first = await pulses();
  assert.ok(await page.$(`${cell}.hx-pulse`), "c13: invoice.ts pulses");
  await page.evaluate((sel) => { (document.querySelector(sel) as unknown as { __kept: boolean }).__kept = true; }, cell);
  await press(w, '#code-stage [data-pb="fwd"]');
  assert.match((await page.getAttribute(cell, "aria-label"))!, /changed at this step/, "c14 touched it again");
  assert.deepEqual(await page.evaluate((sel) => { const el = document.querySelector(sel)!; return { kept: !!(el as unknown as { __kept?: boolean }).__kept, pulse: el.classList.contains("hx-pulse") }; }, cell), { kept: true, pulse: true });
  assert.equal(await pulses(), first, "no pulse started again");
  assert.deepEqual(w.errors, []);
  await page.close();
});

// @req ARCH-28
test("leaving the range or the Code tab while playing stops play without writing the playhead: the new link names no at=, no step follows, the status region says play stopped, and the tab left stays left", async ({ S }) => {
  const w = await paused(S, `${RANGE}&at=${sha12("c12")}`);
  const { page } = w;
  await noChapters(w);
  await tap(w, '#code-stage [data-pb="play"]');
  assert.deepEqual(await stepTo(page, w, 2), shas("c13", "c14"));
  const { entries } = await where(page);
  // A on the tree while playing: the range's start at the playhead, a link change made in the page (no popstate).
  await page.focus("#hx-tree");
  await page.keyboard.press("a");
  await settlePaused(page, w);
  await page.clock.runFor(4 * STEP_MS);
  await settlePaused(page, w);
  assert.equal(new URLSearchParams((await page.evaluate(() => location.hash)).split("?")[1]).get("from"), sha12("c14"));
  assert.deepEqual(await where(page), { at: sha12("c21"), link: null, entries: entries + 1, playing: false }, "another range: play stopped, nothing written");
  assert.equal(await said(page), "Play stopped.", "and the status region says so, rather than still saying it plays");
  await tap(w, '#code-stage [data-pb="play"]');
  assert.deepEqual(await stepTo(page, w, 1), shas("c16"), "from B, play starts again at A + 1 (c15), then steps");
  await page.evaluate(() => { location.hash = "#overview"; });
  await settlePaused(page, w);
  await page.clock.runFor(4 * STEP_MS);
  await settlePaused(page, w);
  assert.deepEqual(await page.evaluate(() => ({ hash: location.hash, entries: history.length })), { hash: "#overview", entries: entries + 3 }, "Overview stays: no at= written after leaving");
  assert.deepEqual(w.errors, []);
  await page.close();
});

// @req UX-26
test("during 2× play the status region says the play state once and nothing more: the fill completing, a history event and a changed event on the live stream leave its text as it was", async ({ S, context }) => {
  let complete = false;
  let after = 0;
  const filling = async (r: Route) => {
    if (complete) after += 1;
    const res = await r.fetch();
    const body = await res.text();
    await r.fulfill({ response: res, body: complete ? body : body.replaceAll('"readiness":"complete"', '"readiness":"tier2"') });
  };
  await context.route((u) => u.pathname === "/api/wit_evolution_frames", filling);
  const pokes: Record<string, (w: Opened) => Promise<void>> = {};
  const w = await paused(S, `#code?focus=src%2Fbilling&from=v2.0.0&to=v2.11.1&at=${sha12("c03")}`, {}, async (o) => {
    pokes.history = await nudge(o.page, S, "history");
    pokes.changed = await nudge(o.page, S, "changed");
  });
  const { page } = w;
  await noChapters(w);
  await press(w, '#code-stage [data-pb="menu"]');
  await press(w, '#code-stage [data-pb-speed="2"]');
  await press(w, '#code-stage [data-pb="menu"]');
  await tap(w, '#code-stage [data-pb="play"]');
  const line = await said(page);
  assert.equal(line, "Playing forwards at 2×");
  complete = true;
  assert.deepEqual(await stepTo(page, w, 1), shas("c05"));
  await pokes.history!(w);
  assert.ok(after >= 1, "the range was read again, complete");
  await pokes.changed!(w);
  assert.equal(await said(page), line, "the region's text is unchanged");
  assert.equal((await where(page)).playing, true, "still playing");
  await context.unroute((u) => u.pathname === "/api/wit_evolution_frames", filling);
  assert.deepEqual(w.errors, []);
  await page.close();
});

// @req UX-26 UI-32
test("in the desktop app, during 2× play, the status region says the play state once and nothing more: the fill completing and History's probe finding it moved leave its text as it was", async ({ S, context }) => {
  let complete = false;
  let after = 0;
  const filling = async (r: Route) => {
    if (complete) after += 1;
    const res = await r.fetch();
    const body = await res.text();
    await r.fulfill({ response: res, body: complete ? body : body.replaceAll('"readiness":"complete"', '"readiness":"tier2"') });
  };
  const moving = async (r: Route) => {
    const res = await r.fetch();
    const d = await res.json();
    await r.fulfill({ response: res, json: complete ? { ...d, inputs_version: `${d.inputs_version}+moved` } : d });
  };
  const isFrames = (u: URL) => u.pathname === "/api/wit_evolution_frames";
  const isProbe = (u: URL) => u.pathname === "/api/wit_evolution" && u.searchParams.get("detail") === "version";
  await context.route(isFrames, filling);
  await context.route(isProbe, moving);
  const w = await paused(S, `#code?focus=src%2Fbilling&from=v2.0.0&to=v2.11.1&at=${sha12("c03")}`, { host: true });
  const { page } = w;
  const probes = () => page.evaluate(() => ((window as any).__inputs as [string, { detail?: string }, number][]).filter(([t, i]) => t === "wit_evolution" && i.detail === "version").map((x) => x[2]));
  assert.ok(!w.requests.some((u) => u.includes("/api/stream")), "no live stream in the desktop app");
  // The first probe only notes where History is; the next comes 30 s after it.
  await page.clock.runFor(30_000);
  await settlePaused(page, w);
  const [first] = await probes();
  assert.ok(first, "the first probe was asked");
  await noChapters(w);
  await press(w, '#code-stage [data-pb="menu"]');
  await press(w, '#code-stage [data-pb-speed="2"]');
  await press(w, '#code-stage [data-pb="menu"]');
  // Play starts a step before the next probe.
  await page.clock.runFor(Math.max(0, first! + 30_000 - (await page.evaluate(() => Date.now())) - STEP_MS));
  await settlePaused(page, w);
  await tap(w, '#code-stage [data-pb="play"]');
  const line = await said(page);
  assert.equal(line, "Playing forwards at 2×");
  complete = true;
  await stepTo(page, w, 2);
  assert.ok((await probes()).length >= 2, "the probe came during play");
  assert.ok(after >= 1, "the probe's signal read the range again, complete");
  assert.equal(await said(page), line, "the region's text is unchanged");
  assert.equal((await where(page)).playing, true, "still playing");
  await context.unroute(isFrames, filling);
  await context.unroute(isProbe, moving);
  assert.deepEqual(w.errors.filter((e) => !/Failed to load resource/.test(e)), []);
  await page.close();
});

// One test each: the context's clock, once paused, stays paused for its next page.
for (const motion of [true, false]) {
  // @req UX-27
  test(`a step-touched file ${motion ? "pulses, the stage's transitions timed from the motion table" : "carries a static corner tick under reduced motion, never a pulse, and every stage transition is a 0 ms cut"}`, async ({ S }) => {
    const w = await paused(S, `${RANGE}&at=${sha12("c12")}`, { motion });
    const { page } = w;
    await press(w, '#code-stage [data-pb="fwd"]');
    const cell = '#hx-tree a.hx-cell[data-path="src/billing/tax.ts"]';
    const seen = await page.evaluate((sel) => ({ pulse: !!document.querySelector(`${sel}.hx-pulse`), tick: !!document.querySelector(`${sel} .hx-tick`), style: document.querySelector<HTMLElement>("#code-stage")!.style.getPropertyValue("--m-pulse") }), cell);
    assert.deepEqual(seen, motion ? { pulse: true, tick: false, style: "600ms" } : { pulse: false, tick: true, style: "0ms" });
    assert.match((await page.getAttribute(cell, "aria-label"))!, /changed at this step/);
    // Turning reduced motion on (or off) redraws the stage with the other: the tick for the pulse, 0 ms for 600.
    await page.emulateMedia({ reducedMotion: motion ? "reduce" : "no-preference" });
    // The media query's change reaches the page in its own time: wait for the redraw it makes.
    await page.waitForFunction(([sel, m]) => !!document.querySelector(`${sel}.hx-pulse`) === !m && !!document.querySelector(`${sel} .hx-tick`) === m, [cell, motion] as const, { polling: 50, timeout: 10_000 });
    await settlePaused(page, w);
    const now = await page.evaluate((sel) => ({ pulse: !!document.querySelector(`${sel}.hx-pulse`), tick: !!document.querySelector(`${sel} .hx-tick`) }), cell);
    assert.deepEqual(now, { pulse: !motion, tick: motion });
    assert.deepEqual(w.errors, []);
    await page.close();
  });
}

for (const motion of [true, false]) {
  // @req UX-27
  test(`the same play from A + 1 to B ${motion ? "pulses each file a step touches once (data-pulses counts the pulses started over every draw: one for each cell that starts pulsing, none again for a cell still pulsing)" : "under reduced motion starts no pulse (data-pulses stays 0) and ticks the files each step touched"}`, async ({ S }) => {
    const w = await paused(S, `${RANGE}&at=${sha12("c12")}`, { motion });
    const { page } = w;
    await noChapters(w);
    // From c12 (A + 1), nine steps of a commit each to B.
    await tap(w, '#code-stage [data-pb="play"]');
    let was = new Set<string>();
    let started = 0;
    let ticked = 0;
    for (let i = 0; i < 9; i++) {
      await stepTo(page, w, 1);
      const now = await page.evaluate(() => ({ pulse: [...document.querySelectorAll<HTMLElement>("#hx-tree a.hx-cell.hx-pulse")].map((e) => e.dataset.path!), tick: document.querySelectorAll("#hx-tree a.hx-cell .hx-tick").length }));
      started += now.pulse.filter((p) => !was.has(p)).length;
      ticked += now.tick;
      was = new Set(now.pulse);
    }
    assert.equal((await where(page)).at, sha12("c21"));
    const pulses = Number((await page.getAttribute("#code-stage", "data-pulses")) ?? 0);
    if (motion) {
      assert.ok(started > 0, "some step touched a file");
      assert.equal(pulses, started, "one pulse each time a cell starts pulsing");
      assert.equal(ticked, 0);
    } else {
      assert.deepEqual([pulses, started], [0, 0], "no pulse under reduced motion");
      assert.ok(ticked > 0, "the touched files ticked");
    }
    assert.deepEqual(w.errors, []);
    await page.close();
  });
}
