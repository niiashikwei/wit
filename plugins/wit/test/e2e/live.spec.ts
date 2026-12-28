/**
 * Every tab is live and ready when it is clicked (UI-26, UI-27, UI-28): with every API answer held
 * back a few hundred milliseconds, once the page has painted and its prefetch has finished, clicking
 * each tab shows its content within one animation frame with no loading placeholder, in every design
 * of the registry, in light and dark; a changed event on the live stream reads a tab that is not on
 * screen again before it is opened; a hidden page reads nothing in the background; an exported
 * snapshot stays static. Skips with a message when no Chrome is installed.
 *
 * Run: npm run build && npx playwright test live
 */
import assert from "node:assert/strict";
import { appendFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { PARADIGMS } from "../../web/src/paradigms/index.js";
import { axe, media, NOW, offsite, ready, VIEWS, uiTest, type Page, type Suite } from "./fixtures.ts";

// The page's clock runs on from NOW: the live data's ages (what is due for a read) are measured by it.
const test = uiTest("wit-live", {}, "running");
const IDS: string[] = (PARADIGMS as { id: string }[]).map((p) => p.id);
/** How long each API answer is held back. */
const DELAY_MS = 300;

type Req = { url: string; tool: string; at: number };
type Watched = { page: Page; errors: string[]; requests: string[]; api: Req[]; inflight: Set<unknown> };

const toolOf = (url: string) => new URL(url).pathname.replace(/^\/api\//, "");

/** Opens the dashboard with every /api answer (not the stream) held back DELAY_MS, recording each read. */
async function openDelayed(S: Suite, hash: string, paradigm: string): Promise<Watched> {
  const page = await S.browser.newPage();
  const w: Watched = { page, errors: [], requests: [], api: [], inflight: new Set() };
  page.on("console", (m) => { if (m.type() === "error") w.errors.push(m.text()); });
  page.on("pageerror", (e) => w.errors.push(String(e)));
  page.on("request", (r) => w.requests.push(r.url()));
  await page.route((u) => u.href.startsWith(S.base) && u.pathname.startsWith("/api/") && u.pathname !== "/api/stream", (route) => {
    const r = route.request();
    w.api.push({ url: r.url(), tool: toolOf(r.url()), at: Date.now() });
    w.inflight.add(r);
    setTimeout(() => route.continue().catch(() => {}), DELAY_MS);
  });
  const done = (r: unknown) => w.inflight.delete(r);
  page.on("requestfinished", done);
  page.on("requestfailed", done);
  await page.setViewportSize({ width: 1440, height: 900 });
  await media(page, {});
  await page.goto(`${S.base}${hash}${hash.includes("?") ? "&" : "?"}paradigm=${paradigm}`, { waitUntil: "domcontentloaded" });
  await ready(page, hash.replace(/^#/, "").split("?")[0] || "overview", paradigm);
  return w;
}

/** Waits until no API read has been in flight for `quietMs` (the prefetch window), at most `capMs`. */
async function prefetched(w: Watched, quietMs = 1000, capMs = 60_000) {
  const end = Date.now() + capMs;
  let since = Date.now();
  while (Date.now() < end) {
    if (w.inflight.size) since = Date.now();
    else if (Date.now() - since >= quietMs) return;
    await new Promise((r) => setTimeout(r, 50));
  }
  throw new Error(`still reading after ${capMs} ms: ${[...w.inflight].length} in flight`);
}

/**
 * Clicks a view's tab and reports whether its content (headline; the Glossary: an entry) was there with
 * no loading placeholder when the page took the click, and one animation frame later; and how long it
 * took to show (ms, waited for up to 20 s when it was not there).
 */
function clickTab(page: Page, view: string) {
  return page.evaluate(async (v: string) => {
    const shown = () => {
      const sum = document.getElementById(`sum-${v}`);
      const filled = v === "glossary" ? !!document.querySelector("#v-glossary .g-item") : !!sum?.querySelector(".headline");
      return filled && !sum?.querySelector('[aria-busy="true"]');
    };
    const tab = document.querySelector<HTMLElement>(`#tabbar a[data-view="${v}"]`)!;
    const nav = new Promise((r) => addEventListener("hashchange", r, { once: true }));
    const t0 = performance.now();
    tab.click();
    await nav;
    const atClick = shown();
    await new Promise((r) => requestAnimationFrame(r));
    const atFrame = shown();
    while (!shown() && performance.now() - t0 < 20_000) await new Promise((r) => setTimeout(r, 16));
    return { atClick, atFrame, ms: Math.round(performance.now() - t0), stamp: document.getElementById("stamp")!.textContent ?? "" };
  }, view);
}

/** Appends a reply to the seeded session's transcript: the server's watcher then sends a changed event. */
async function grow(S: Suite, n: number) {
  const { slug } = await import("../../src/core/paths.ts");
  const file = join(S.tmp, "claude", "projects", slug(S.root), "s1.jsonl");
  appendFileSync(file, `${JSON.stringify({ sessionId: "s1", cwd: S.root, gitBranch: "main", type: "assistant", timestamp: new Date(NOW).toISOString(), uuid: `live-${n}-${Date.now()}`, message: { model: "claude-sonnet-4-5", role: "assistant", usage: { input_tokens: 10, output_tokens: 5 }, content: [{ type: "text", text: "ok" }] } })}\n`);
}

/** Tab order starting after `from` and ending on it, so every tab is clicked once. */
const around = (from: string) => { const i = VIEWS.indexOf(from); return [...VIEWS.slice(i + 1), ...VIEWS.slice(0, i + 1)]; };

// @req UI-26 PERF-6 UI-3
test("once prefetched, every tab shows its content within one animation frame of its click, with no loading placeholder, in every design, light and dark", async ({ S }) => {
  const problems: string[] = [];
  const times: number[] = [];
  for (const id of IDS) {
    const w = await openDelayed(S, "#overview", id);
    await prefetched(w);
    let at = "overview";
    for (const dark of [false, true]) {
      await media(w.page, { dark });
      for (const v of around(at)) {
        const r = await clickTab(w.page, v);
        times.push(r.ms);
        if (!r.atClick || !r.atFrame) problems.push(`${id} ${dark ? "dark" : "light"} ${v}: not ready on click (${r.ms} ms to show)`);
        if (!/^Updated \d+ (s|min) ago$/.test(r.stamp)) problems.push(`${id} ${v}: the stamp reads "${r.stamp}"`);
        at = v;
      }
      const found = await axe(w.page);
      if (found.length) problems.push(`${id} ${dark ? "dark" : "light"}: ${found.join("; ")}`);
    }
    assert.deepEqual(offsite(S, w.requests), [], `${id}: only Wit's own server`);
    assert.deepEqual(w.errors.filter((e) => !/EventSource|net::/.test(e)), [], `${id}: console errors`);
    await w.page.close();
  }
  times.sort((a, b) => a - b);
  console.log(`# click to content, ${times.length} tab clicks with ${DELAY_MS} ms answers: median ${times[times.length >> 1]} ms, max ${times.at(-1)} ms`);
  assert.deepEqual(problems, []);
});

// @req UI-27
test("a changed event on the live stream reads a tab that is not on screen again, before it is opened", async ({ S }) => {
  const w = await openDelayed(S, "#overview", "classic");
  await prefetched(w);
  const dora = () => w.api.filter((r) => r.tool === "wit_dora").length;
  const before = dora();
  assert.ok(before >= 1, "Code's wit_dora (Code › Delivery's, Flow's until 2.16) was prefetched");
  // Past the background's minimum age, a change on disk: wit_dora is read again while Overview stays on screen.
  const last = w.api.filter((r) => r.tool === "wit_dora").at(-1)!.at;
  await new Promise((r) => setTimeout(r, Math.max(0, last + 10_500 - Date.now())));
  const end = Date.now() + 20_000;
  for (let n = 0; dora() === before && Date.now() < end; n++) {
    await grow(S, n);
    await new Promise((r) => setTimeout(r, 500));
  }
  assert.ok(dora() > before, "Code's data was read again after the change");
  assert.equal(await w.page.evaluate(() => location.hash.split("?")[0]), "#overview", "while Code was not open");
  await prefetched(w, 500);
  const r = await clickTab(w.page, "code");
  assert.ok(r.atClick && r.atFrame, "and it shows at once");
  assert.match(r.stamp, /^Updated \d+ s ago$/);
  await w.page.close();
});

// @req UI-27
test("a hidden page reads nothing in the background, and catches up when shown again", async ({ S }) => {
  const w = await openDelayed(S, "#overview", "classic");
  await prefetched(w);
  // A second listener on the live stream, opened before the page is hidden, notes when each changed event arrives.
  await w.page.evaluate(() => new Promise((ok) => {
    const es = new EventSource("/api/stream");
    (window as unknown as { changedAt: number[] }).changedAt = [];
    es.addEventListener("changed", () => (window as unknown as { changedAt: number[] }).changedAt.push(Date.now()));
    es.onopen = ok;
  }));
  await w.page.evaluate(() => {
    Object.defineProperty(document, "visibilityState", { configurable: true, get: () => "hidden" });
    Object.defineProperty(document, "hidden", { configurable: true, get: () => true });
    document.dispatchEvent(new Event("visibilitychange"));
  });
  const from = w.api.length;
  const fromAny = w.requests.length;
  // The page's clock and the worker's differ (the page's starts at NOW), so each side keeps its own.
  const hiddenAt = Date.now();
  const hiddenAtPage = await w.page.evaluate(() => Date.now());
  // Changes on disk and Overview's own 10-second status read, all while hidden.
  for (let n = 0; n < 12; n++) {
    await grow(S, 100 + n);
    await new Promise((r) => setTimeout(r, 1000));
  }
  const hiddenMs = Date.now() - hiddenAt;
  assert.deepEqual(w.requests.slice(fromAny).filter((u) => toolOf(u) !== "wit_overhead"), [], "no request at all while hidden, but Wit's own-spend chip");
  // The spend chip reads once on each changed event (BUD-11: Wit's own tokens move without a reload) and polls at most once per 10 s.
  const pageOffset = hiddenAtPage - hiddenAt;
  const events = (await w.page.evaluate((t: number) => (window as unknown as { changedAt: number[] }).changedAt.filter((at) => at >= t), hiddenAtPage)).map((at) => at - pageOffset);
  const spend = w.api.slice(from).filter((r) => r.tool === "wit_overhead").map((r) => r.at);
  const polled = spend.filter((at) => !events.some((e) => e <= at && at - e < 1500));
  assert.ok(spend.length <= events.length + 1, `the spend chip reads once per changed event: ${spend.length} reads for ${events.length} events`);
  assert.ok(polled.length <= Math.floor(hiddenMs / 10_000) + 1, `and polls at most once per 10 s: ${polled.length} reads with no event before them in ${hiddenMs} ms`);
  for (let i = 1; i < polled.length; i++) assert.ok(polled[i]! - polled[i - 1]! >= 9_000, `polls ${polled[i]! - polled[i - 1]!} ms apart`);
  await w.page.evaluate(() => {
    Object.defineProperty(document, "visibilityState", { configurable: true, get: () => "visible" });
    Object.defineProperty(document, "hidden", { configurable: true, get: () => false });
    document.dispatchEvent(new Event("visibilitychange"));
  });
  await w.page.waitForFunction(() => true);
  const end = Date.now() + 10_000;
  while (!w.api.slice(from).some((r) => r.tool !== "wit_overhead") && Date.now() < end) await new Promise((r) => setTimeout(r, 100));
  assert.ok(w.api.slice(from).some((r) => r.tool !== "wit_overhead"), "shown again, the changes are read");
  await w.page.close();
});

// @req UI-28 SNAP-1
test("an exported snapshot stays static: every tab shows from the page itself and nothing is requested", async ({ S }) => {
  const { exportPage, snapshot } = await import("../../src/surfaces/export.ts");
  const { answer } = await import("../../src/surfaces/api.ts");
  const at = NOW;
  const file = join(S.env.WIT_HOME!, "live-snapshot.html");
  const snap = await snapshot((n, i) => answer(n, i, { root: S.root, now: at }));
  writeFileSync(file, exportPage(snap.answers, { project: S.root, at, evolution: snap.meta }));
  const page = await S.browser.newPage();
  const requests: string[] = [];
  const errors: string[] = [];
  page.on("request", (r) => requests.push(r.url()));
  page.on("pageerror", (e) => errors.push(String(e)));
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto(`file://${file}#overview`);
  await ready(page, "overview");
  for (const v of around("overview")) {
    const r = await clickTab(page, v);
    assert.ok(r.atFrame, `${v} shows within a frame`);
  }
  // A minute of a live page's background work, sped up: nothing goes out.
  await new Promise((r) => setTimeout(r, 6000));
  assert.deepEqual(requests.filter((u) => !u.startsWith("file:") && !u.startsWith("data:")), [], "no request at all");
  assert.deepEqual(errors, []);
  await page.close();
});
