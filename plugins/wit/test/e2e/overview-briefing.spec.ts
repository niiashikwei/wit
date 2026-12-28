/**
 * Overview as one ranked briefing (OVER-1), on a project with every source of data (test/sim/project.ts):
 * the headline, the four key numbers, Right now collapsed, the top 5 cards with their value block and
 * Details, Also flagged, All of it with its tab filter, the tab index with its #n links and not-ranked
 * reasons, all of it read from wit_briefing as is; what changed since you looked over two visits; the
 * same briefing in Classic, Samsara and Matrix (the three designs left from 2.12); Classic's Ask the
 * briefing (Hybrid's, moved); Matrix's Next tracing briefing #1; the phone's 44 px targets; axe.
 */
import assert from "node:assert/strict";
import { simulate } from "../sim/project.ts";
import { axe, openPage, settle, uiTest, watch, type Page } from "./fixtures.ts";

const test = uiTest("wit-brief", { codex: true, extra: (r, t) => { simulate(r, t, "small"); } });
/** The designs Wit keeps from 2.12: Bleach, Stormlight and Hybrid are cut. */
const IDS = ["classic", "samsara", "matrix"];

type Item = { id: string; rank: number; tier: number; title: string; band: string | null; unpriced: boolean; expectedUsdMonth: number | null; basis: string | null; evidence: { tab: string } };
type Brief = { totals: { critical: number; expectedUsdMonth: number }; items: Item[]; flagged: string[]; tabs: { tab: string; band: string | null; ids: string[]; notRanked: { text: string }[] }[]; keep: { id: string } | null };

/** The briefing the page reads: wit_briefing over the page's range, every item in full. */
const briefingOf = (page: Page) => page.evaluate(() => fetch("/api/wit_briefing?range=7d&full=1").then((r) => r.json())) as Promise<Brief>;
/** Waits for the briefing's cards to be drawn. */
const cards = async (page: Page) => {
  await page.waitForSelector("#sum-overview .brief-cards > li", { state: "attached", timeout: 30_000 });
  await settle(page);
};

// @req OVER-1 ACT-12 TARGET-4
test("Overview leads with the briefing: its headline, four key numbers, Right now collapsed, the top 5 cards with their value block, Also flagged, All of it and the tab index, all from wit_briefing", async ({ S }) => {
  const { page, errors } = await openPage(S, "#overview");
  await cards(page);
  const b = await briefingOf(page);
  const top = b.items.slice(0, 5);
  const win = b.items.filter((x) => x.tier === 2 && !x.unpriced)[0]!;
  const n = b.totals.critical;
  const headline = await page.$eval("#sum-overview .headline", (p) => p.textContent);
  assert.ok(headline!.startsWith(`${n} ${n === 1 ? "needs" : "need"} you now; the biggest win is “${win.title}” (≈$${win.expectedUsdMonth}/month expected`), headline!);
  assert.deepEqual(await page.$$eval("#sum-overview .nums .num", (t) => t.map((x) => (x as HTMLElement).dataset.metric)), ["briefing.critical", "briefing.flagged", "briefing.valueUsdMonth", "health.score"]);
  assert.match(await page.$eval('#sum-overview .num[data-metric="briefing.critical"] .num-val', (x) => x.textContent!), new RegExp(`^${n}`));
  assert.equal(await page.$eval("#rightnow", (d) => (d as HTMLDetailsElement).open), false, "Right now is collapsed");
  // The top 5, in the briefing's order, each heading starting with its rank (and Critical) for a screen reader.
  assert.deepEqual(await page.$$eval("#sum-overview .brief-cards > li", (l) => l.map((x) => x.id)), top.map((x) => `card-${x.id}`));
  const first = await page.$eval("#sum-overview .brief-cards > li h3", (h) => h.textContent!);
  assert.ok(first.startsWith(top[0]!.tier === 1 ? "1. Critical: " : "1. "), first);
  // Details opens the card in place to its evidence, how to do it and undo it, and how it was ranked.
  const btn = page.locator("#sum-overview .brief-cards > li").first().locator('[data-act="brief-details"]');
  assert.equal(await btn.getAttribute("aria-expanded"), "false");
  await btn.click();
  await page.waitForFunction(() => document.querySelector('#sum-overview .brief-cards > li [data-act="brief-details"]')?.getAttribute("aria-expanded") === "true");
  const panel = await page.$eval("#sum-overview .brief-cards > li .brief-why", (p) => ({ id: p.id, text: p.textContent! }));
  assert.equal(panel.id, `why-${top[0]!.id}`);
  assert.match(panel.text, /How this was ranked/);
  // Details again closes it.
  await page.locator("#sum-overview .brief-cards > li").first().locator('[data-act="brief-details"]').click();
  await page.waitForFunction(() => document.querySelector('#sum-overview .brief-cards > li [data-act="brief-details"]')?.getAttribute("aria-expanded") === "false");
  // Also flagged: the briefing's flagged ids, in order.
  assert.deepEqual(await page.$$eval("#also-flagged li", (l) => l.map((x) => x.id)), b.flagged.map((id) => `flag-${id}`));
  // All of it: every item a row, always in the DOM; the tab filter hides the rest, never removes them.
  assert.deepEqual(await page.$$eval("#all-of-it tbody tr", (r) => r.map((x) => x.id)), [...b.items.map((x) => `brief-${x.id}`), ...(b.keep ? [`brief-${b.keep.id}`] : [])]);
  await page.click("#all-of-it > summary");
  const code = b.items.filter((x) => x.evidence.tab === "Code").length;
  await page.click('#all-of-it [data-act="brief-tab"][data-tab="Code"]');
  await page.waitForFunction(() => document.querySelector('#all-of-it [data-tab="Code"]')?.getAttribute("aria-pressed") === "true");
  assert.equal(await page.$$eval("#all-of-it tbody tr:not([hidden])", (r) => r.length), code);
  assert.equal(await page.$$eval("#all-of-it tbody tr", (r) => r.length), b.items.length + (b.keep ? 1 : 0));
  // The tab index: one row per tab, the #n links of a warn or bad row in rank order, and its reasons it can't rank.
  const rows = await page.$$eval("#brief-index li", (l) => l.map((x) => ({ tab: x.querySelector(".brief-tab")!.textContent, refs: [...x.querySelectorAll("a.brief-ref")].map((a) => a.textContent), why: [...x.querySelectorAll(".brief-why-not a")].map((a) => a.textContent) })));
  assert.deepEqual(rows.map((r) => r.tab), b.tabs.map((t) => t.tab));
  for (const t of b.tabs) {
    const row = rows.find((r) => r.tab === t.tab)!;
    const ranks = t.ids.map((id) => b.items.find((x) => x.id === id)!.rank).sort((x, y) => x - y);
    assert.deepEqual(row.refs.map((r) => r!.replace(/:.*$/, "")), t.band === "warn" || t.band === "bad" ? ranks.map((r) => `#${r}`) : [], t.tab);
    assert.deepEqual(row.why, t.notRanked.map((x) => x.text), t.tab);
  }
  assert.deepEqual(await axe(page), []);
  assert.deepEqual(errors.filter((e) => !/EventSource|net::/.test(e)), []);
  await page.close();
});

// @req OVER-1
test("a #n link in the tab index opens All of it at that row and focuses it", async ({ S }) => {
  const { page } = await openPage(S, "#overview");
  await cards(page);
  const b = await briefingOf(page);
  const deep = b.items.find((x) => x.rank > 5 && !b.flagged.includes(x.id) && b.tabs.some((t) => (t.band === "warn" || t.band === "bad") && t.ids.includes(x.id)))!;
  await page.click(`#brief-index a.brief-ref[href$="item=${encodeURIComponent(deep.id)}"]`);
  await page.waitForFunction((id) => document.activeElement?.id === `brief-${id}`, deep.id);
  assert.equal(await page.$eval("#all-of-it", (d) => (d as HTMLDetailsElement).open), true);
  await page.close();
});

// @req OVER-1
test("what changed since you looked: nothing on a first visit; after 30 minutes away, the new and the resolved items", async ({ S }) => {
  const one = await openPage(S, "#overview");
  await cards(one.page);
  assert.equal(await one.page.$("#brief-since"), null, "a first visit has nothing to compare");
  // The visit was saved: move it two hours back, with one item it didn't have and without one it had.
  const key = await one.page.evaluate(() => Object.keys(localStorage).find((k) => k.startsWith("wit-brief-seen:"))!);
  assert.ok(key);
  const b = await briefingOf(one.page);
  await one.page.evaluate(([k, gone]) => {
    const seen = JSON.parse(localStorage.getItem(k)!);
    seen.at -= 2 * 3_600_000;
    delete seen.items[gone];
    seen.items["old-thing"] = [2, 40, "Make session-start.sh faster"];
    localStorage.setItem(k, JSON.stringify(seen));
  }, [key, b.items[0]!.id] as const);
  await one.page.close();
  const two = await openPage(S, "#overview");
  await cards(two.page);
  const line = await two.page.$eval("#brief-since", (p) => ({ text: p.textContent!.replace(/\s+/g, " "), live: p.getAttribute("aria-live") }));
  assert.match(line.text, /^Since you looked today \d\d:\d\d: new #1\b/);
  assert.match(line.text, /resolved: “Make session-start\.sh faster”/);
  assert.equal(line.live, null, "not a live region");
  await two.page.close();
});

/** Overview's live regions and busy marks: the briefing's placeholders add none. */
const lives = (page: Page) => page.$$eval('#sum-overview [aria-live]:not([aria-live="off"]), #sum-overview [role="status"], #sum-overview [role="alert"], #sum-overview [aria-busy]', (l) => l.length);

for (const id of IDS) {
  // @req PERF-6 OVER-1 UX-2
  test(`${id}: Overview shows its first content before wit_briefing answers (headline, Right now, the health score), the briefing's parts as quiet placeholders that fill in without moving focus`, async ({ S }) => {
    const page = await S.browser.newPage();
    const { errors } = watch(page);
    await page.setViewportSize({ width: 1440, height: 900 });
    // wit_briefing's answer is held back until the first content has been checked; wit_overview's too, so a redraw
    // before the briefing comes can be checked for focus.
    let release!: () => void;
    const held = new Promise<void>((r) => (release = r));
    let answered = false;
    await page.route((u) => u.pathname === "/api/wit_briefing", async (r) => { await held; answered = true; await r.continue().catch(() => {}); });
    let releaseOverview!: () => void;
    const heldOverview = new Promise<void>((r) => (releaseOverview = r));
    await page.route((u) => u.pathname === "/api/wit_overview", async (r) => { await heldOverview; await r.continue().catch(() => {}); });
    await page.goto(`${S.base}#overview?paradigm=${id}`, { waitUntil: "domcontentloaded" });
    // First content: the headline and the health score, nothing busy (the bench's and the tab click's test of "shown").
    await page.waitForFunction(() => {
      const sum = document.getElementById("sum-overview");
      return !!sum?.querySelector(".headline") && !!sum.querySelector('.num[data-metric="health.score"] [data-act="why"]') && !sum.querySelector('[aria-busy="true"]');
    }, undefined, { timeout: 20_000 });
    assert.equal(answered, false, "shown while the briefing is still held back");
    assert.ok(await page.$("#sum-overview #rightnow"), "Right now, from wit_status");
    assert.equal(await page.$eval("#rightnow", (d) => (d as HTMLDetailsElement).open), false, "collapsed");
    // The briefing's own parts wait as placeholders: its three tiles, the cards, Also flagged and the tab index.
    assert.deepEqual(await page.$$eval("#sum-overview .num.pending", (t) => t.map((x) => (x as HTMLElement).dataset.metric)), ["briefing.critical", "briefing.flagged", "briefing.valueUsdMonth"]);
    assert.equal(await page.$$eval("#sum-overview .brief-wait .sk", (s) => s.length > 0 && s.every((x) => !!x.closest('[aria-hidden="true"]'))), true, "placeholders hidden from a screen reader");
    assert.equal(await page.$$eval("#sum-overview .brief-cards > li", (l) => l.length), 0);
    const waiting = await lives(page);
    assert.deepEqual(await axe(page), []);
    const focused = (sel: string) => page.evaluate((s) => document.activeElement?.matches(s) ?? false, sel);
    // Focus on the health score's Why? stays there when another answer redraws the page before the briefing comes.
    const why = '#sum-overview .num[data-metric="health.score"] [data-act="why"]';
    await page.focus(why);
    const overview = page.waitForResponse((r) => new URL(r.url()).pathname === "/api/wit_overview");
    releaseOverview();
    await overview;
    await settle(page);
    assert.equal(await focused(why), true, "focus did not move on a redraw while waiting");
    assert.equal(answered, false, "the briefing still held back");
    // Focus on Right now (shown before the briefing) stays there when the briefing's answer fills the page in.
    const now = "#sum-overview #rightnow > summary";
    await page.focus(now);
    release();
    await page.waitForSelector("#sum-overview .brief-cards > li", { state: "attached", timeout: 30_000 });
    await settle(page);
    assert.equal(await focused(now), true, "focus did not move when the briefing filled in");
    assert.equal(await page.$$eval("#sum-overview .num.pending, #sum-overview .brief-wait", (l) => l.length), 0, "every placeholder filled in");
    assert.equal(await lives(page), waiting, "the placeholders added no live region");
    assert.deepEqual(errors.filter((e) => !/EventSource|net::/.test(e)), []);
    await page.close();
  });
}

for (const id of IDS) {
  // @req OVER-1 UX-2
  test(`${id}: the Overview shows the same briefing, its top 5, Also flagged, All of it and the tab index`, async ({ S }) => {
    const { page, errors } = await openPage(S, "#overview", { paradigm: id });
    await cards(page);
    const b = await briefingOf(page);
    assert.deepEqual(await page.$$eval("#sum-overview .brief-cards > li", (l) => l.map((x) => x.id)), b.items.slice(0, 5).map((x) => `card-${x.id}`));
    assert.deepEqual(await page.$$eval("#sum-overview #also-flagged li", (l) => l.map((x) => x.id)), b.flagged.map((f) => `flag-${f}`));
    assert.ok(await page.$("#sum-overview #all-of-it"));
    assert.equal(await page.$$eval("#sum-overview #brief-index li", (l) => l.length), b.tabs.length);
    // One shape set for bands: every band mark in the briefing is a statusDot.
    assert.ok(await page.$$eval("#sum-overview #brief-index li", (l) => l.every((x) => !!x.querySelector("svg.sd"))));
    assert.deepEqual(errors.filter((e) => !/EventSource|net::/.test(e)), []);
    await page.close();
  });
}

// @req OVER-1
test("Classic: Ask the briefing sits under the headline, before the key numbers and the top 5; a Try chip and a typed question are answered from wit_briefing, newest first", async ({ S }) => {
  const { page, errors } = await openPage(S, "#overview");
  await cards(page);
  const order = await page.evaluate(() => {
    const at = (sel: string) => document.querySelector(`#sum-overview ${sel}`)!;
    const after = (a: Element, b: Element) => !!(a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING);
    return { headlineFirst: after(at(".headline"), at("#brief-ask")), beforeNumbers: after(at("#brief-ask"), at(".nums")), beforeCards: after(at("#brief-ask"), at(".brief-cards")) };
  });
  assert.deepEqual(order, { headlineFirst: true, beforeNumbers: true, beforeCards: true });
  assert.equal(await page.$eval("#brief-ask h2", (h) => h.textContent), "Ask the briefing");
  assert.equal(await page.$eval("#brief-ask .brief-ask-empty", (p) => p.textContent), "Answers appear here when you ask, newest first.");
  const b = await briefingOf(page);
  await page.click('#brief-ask [data-act="brief-try"][data-q="what needs me?"]');
  await page.waitForSelector("#brief-ask .brief-answers > li");
  const first = await page.$eval("#brief-ask .brief-answers > li", (li) => li.textContent!.replace(/\s+/g, " "));
  assert.match(first, /“what needs me\?”/);
  assert.ok(first.includes(b.items[0]!.title), first);
  await page.fill("#brief-q", "what should I fix first?");
  await page.press("#brief-q", "Enter");
  await page.waitForFunction(() => document.querySelectorAll("#brief-ask .brief-answers > li").length === 2);
  const qs = await page.$$eval("#brief-ask .brief-answers > li .brief-aq", (l) => l.map((x) => x.textContent));
  assert.deepEqual(qs.map((q) => q!.replace(/^You asked\s*/, "")), ["“what should I fix first?”", "“what needs me?”"], "newest first");
  assert.equal(await page.$("#brief-ask .brief-ask-empty"), null);
  await page.waitForFunction(() => document.getElementById("brief-ask-live")?.textContent === "Answer ready");
  assert.equal(await page.evaluate(() => document.activeElement?.id), "brief-q", "focus stays in the question box");
  assert.equal(await page.$eval("#brief-ask .brief-answers", (l) => l.closest("[aria-live]")), null, "a list, not a live region");
  assert.deepEqual(await axe(page), []);
  assert.deepEqual(errors.filter((e) => !/EventSource|net::/.test(e)), []);
  await page.close();
});

// @req OVER-1
test("Ask the briefing: an empty question adds no answer and keeps focus in the box", async ({ S }) => {
  const { page } = await openPage(S, "#overview");
  await cards(page);
  await page.fill("#brief-q", "   ");
  await page.press("#brief-q", "Enter");
  await settle(page);
  assert.equal(await page.$("#brief-ask .brief-answers"), null, "no answer was added");
  assert.ok(await page.$("#brief-ask .brief-ask-empty"));
  assert.equal(await page.evaluate(() => document.activeElement?.id), "brief-q", "focus stays in the question box");
  await page.close();
});

// @req OVER-1 FLOW-4
test("Right now, once opened, stays open when the page draws again (a card's Details)", async ({ S }) => {
  const { page } = await openPage(S, "#overview");
  await cards(page);
  await page.click("#rightnow > summary");
  await page.waitForFunction(() => (document.getElementById("rightnow") as HTMLDetailsElement).open);
  await page.locator('#sum-overview .brief-cards > li [data-act="brief-details"]').first().click();
  await page.waitForFunction(() => document.querySelector('#sum-overview .brief-cards > li [data-act="brief-details"]')?.getAttribute("aria-expanded") === "true");
  assert.equal(await page.$eval("#rightnow", (d) => (d as HTMLDetailsElement).open), true, "Right now is still open after the redraw");
  await page.close();
});

// @req OVER-1
test("the Also flagged tile's subtitle jumps to the first flagged card and focuses it", async ({ S }) => {
  const { page } = await openPage(S, "#overview");
  await cards(page);
  const b = await briefingOf(page);
  assert.ok(b.flagged.length > 0, "the simulated project flags something");
  await page.click('#sum-overview .num[data-metric="briefing.flagged"] a.num-sub');
  await page.waitForFunction((id) => document.activeElement?.id === `flag-${id}`, b.flagged[0]);
  await page.close();
});

/** Each element's box, for the phone's target sizes. */
const boxes = (page: Page, sel: string) => page.$$eval(sel, (l) => l.map((e) => { const r = e.getBoundingClientRect(); return { w: Math.round(r.width), h: Math.round(r.height) }; }));

// @req OVER-1 UI-13
test("on a phone (360 px) the same top 5 cards, the flagged strip and the tab index, each #n link 44 px square", async ({ S }) => {
  const { page } = await openPage(S, "#overview", { width: 360, height: 780 });
  await cards(page);
  const b = await briefingOf(page);
  assert.deepEqual(await page.$$eval("#sum-overview .brief-cards > li", (l) => l.map((x) => x.id)), b.items.slice(0, 5).map((x) => `card-${x.id}`));
  const refs = await boxes(page, "#brief-index a.brief-ref");
  assert.ok(refs.length > 0);
  assert.deepEqual(refs.filter((r) => r.w < 44 || r.h < 44), []);
  assert.deepEqual((await boxes(page, '#sum-overview .brief-cards [data-act="brief-details"]')).filter((r) => r.h < 44), []);
  assert.deepEqual((await boxes(page, "#brief-index a.brief-tab")).filter((r) => r.h < 44), [], "each tab-name link is 44 px tall");
  // Since you looked is kept to two lines on a phone.
  const key = await page.evaluate(() => Object.keys(localStorage).find((k) => k.startsWith("wit-brief-seen:"))!);
  await page.evaluate((k) => { const seen = JSON.parse(localStorage.getItem(k)!); seen.at -= 2 * 3_600_000; seen.items = {}; localStorage.setItem(k, JSON.stringify(seen)); }, key);
  await page.reload();
  await cards(page);
  assert.equal(await page.$eval("#brief-since", (p) => getComputedStyle(p).webkitLineClamp), "2");
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= 360), "nothing wider than the phone");
  assert.deepEqual(await axe(page), []);
  await page.close();
});

