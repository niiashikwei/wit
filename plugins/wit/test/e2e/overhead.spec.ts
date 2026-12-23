/**
 * Wit's own tokens in the header (BUD-10, BUD-11), in headless Chrome: the "Wit used" chip on every
 * view in every design of the registry, light and dark, at 1440 and 360 px; its popover by keyboard,
 * axe clean with it open; the figure moving without a reload when a spend line (a hook injection) is
 * appended to Wit's data home (through the stream); "not live" while the connection is down and live
 * again after; an exported snapshot showing its own time. Skips with a message when no Chrome is installed.
 *
 * Run: npm run build && npx playwright test overhead
 * (WIT_UI_SHOTS=<dir> also saves the header on three views per design, light and dark, 1440 and 360 px.)
 */
import assert from "node:assert/strict";
import { appendFileSync, mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { PARADIGMS } from "../../web/src/paradigms/index.js";
import { HOUR } from "../sim/time.ts";
import { axe, NOW, openPage, ready, VIEWS, shots, uiTest, type Page, type Suite } from "./fixtures.ts";

/** Wit's spend log, seeded before the server starts: an injection now, a judge 2 h ago, a benchmark 3 days ago (before the frozen NOW). */
const line = (ago: number, part: string, tokens: number, est: boolean, usd: number | null) => `${JSON.stringify({ at: NOW - ago, part, usd, count: 1, tokens, est })}\n`;
// The page's clock runs on from NOW: the chip re-reads (and so notices a dropped connection) by its age.
const test = uiTest("wit-overhead", {
  extra: (_root, tmp) => {
    mkdirSync(join(tmp, "data"), { recursive: true });
    writeFileSync(join(tmp, "data", "spend.jsonl"), line(60_000, "inject", 1200, true, null) + line(2 * HOUR, "judge", 1500, true, 0.003) + line(72 * HOUR, "bench", 150_000, false, 0.9));
  },
}, "running");
const IDS: string[] = (PARADIGMS as { id: string }[]).map((p) => p.id);
const spendFile = (S: Suite) => join(S.env.WIT_HOME!, "spend.jsonl");

/** The chip: inside the sticky header, on screen, which windows show, its text and state. */
async function chip(page: Page) {
  await page.waitForFunction(() => document.getElementById("wit-used")?.dataset.state === "live", undefined, { timeout: 15_000 });
  return page.$eval("#wit-used", (b) => {
    const r = b.getBoundingClientRect();
    const shown = (sel: string) => (b.querySelector(sel) as HTMLElement).checkVisibility();
    return {
      inHeader: !!b.closest("header.top"),
      onScreen: b.scrollWidth <= b.clientWidth + 1 && r.right <= (b.closest(".top-in") as HTMLElement).getBoundingClientRect().right + 0.5 && r.width > 0 && r.height > 0 && r.left >= 0 && r.right <= window.innerWidth + 0.5 && r.top >= 0 && r.bottom <= window.innerHeight && b.checkVisibility(),
      windows: ["wo-h", "wo-d", "wo-m"].filter((c) => shown(`.${c}`)),
      label: shown(".wo-l"),
      text: (b as HTMLElement).innerText.replace(/\s+/g, " ").trim(),
      state: (b as HTMLElement).dataset.state,
      title: (b as HTMLElement).title,
    };
  });
}

/** The open popover: every cell has its dollars beside the tokens, there is no separate Dollars row, and the estimate is explained. */
async function dollarsBesideTokens(page: Page, id: string) {
  const cells = await page.$$eval("#wo-pop tbody td", (t) => t.map((x) => (x.textContent ?? "").trim()));
  assert.ok(cells.length >= 12, `${id}: every part by hour, day and 30 days, and the total`);
  assert.deepEqual(cells.filter((c) => !/^≈?[\d.]+[kMB]? \((≈?\$[\d,.]+|≈?<\$0\.01|unpriced)[^)]*\)$/.test(c)), [], `${id}: a cell without its dollars`);
  assert.deepEqual(await page.$$eval("#wo-pop tbody th", (t) => t.map((x) => x.textContent)).then((r) => r.filter((x) => x === "Dollars")), [], `${id}: no separate Dollars row`);
  const total = await page.$$eval("#wo-pop tbody tr:last-child td", (t) => t.map((x) => x.textContent));
  assert.deepEqual(total, ["≈1.2k (≈<$0.01)", "≈2.7k (≈<$0.01)", "≈153k (≈$0.91)"], `${id}: the total row`);
  assert.match(await page.$eval("#wo-pop", (p) => (p as HTMLElement).innerText), /estimated at Sonnet 4\.5 input price/);
}

/** Moves to another view in the same page (the header stays), and waits for it. */
async function goView(page: Page, v: string, id: string) {
  await page.evaluate((x) => { location.hash = x; }, `#${v}`);
  await ready(page, v, id);
  await page.evaluate(() => window.scrollTo(0, 0));
}

for (const id of IDS) {
  // @req BUD-10
  test(`${id}: every view shows "Wit used" 1h · 1d · 30d in the sticky header, light and dark, with no console error`, async ({ S }) => {
    for (const dark of [false, true]) {
      const { page, errors } = await openPage(S, "#overview", { paradigm: id, dark });
      const problems: string[] = [];
      for (const v of VIEWS) {
        if (v !== "overview") await goView(page, v, id);
        const c = await chip(page);
        if (!c.inHeader || !c.onScreen) problems.push(`${v}: not on screen in the header`);
        if (c.windows.join() !== "wo-h,wo-d,wo-m" || !c.label) problems.push(`${v}: shows ${c.windows.join()} label ${c.label}`);
        if (!/^Wit used 1h ≈1\.2k \(≈<\$0\.01\) · 1d ≈2\.7k \(≈<\$0\.01\) · 30d ≈153k \(≈\$0\.91\)/.test(c.text)) problems.push(`${v}: reads ${c.text}`);
        if (shots && ["overview", "cost", "coach"].includes(v)) await page.screenshot({ path: join(shots, `${id}-${v}-${dark ? "dark" : "light"}-1440.png`) });
      }
      assert.deepEqual(problems, [], `${id}${dark ? " dark" : ""}`);
      // Scrolled down, the sticky header (and the chip) stays in view where the design keeps it sticky.
      await page.evaluate(() => window.scrollTo(0, 2000));
      const top = await page.$eval("#wit-used", (b) => b.getBoundingClientRect().top);
      const sticky = await page.$eval("header.top", (h) => getComputedStyle(h).position === "sticky");
      if (sticky) assert.ok(top >= 0 && top < 900, `${id}: the chip scrolled away (${top})`);
      assert.deepEqual(errors, []);
      await page.close();
    }
  });

  // @req BUD-10
  test(`${id} at 360 px: only the day's figure, on screen, no sideways scroll; its popover shows all three; axe clean`, async ({ S }) => {
    for (const dark of [false, true]) {
      const { page, errors } = await openPage(S, "#overview", { paradigm: id, dark, width: 360, height: 780 });
      for (const v of ["overview", "cost", "coach"]) {
        if (v !== "overview") await goView(page, v, id);
        const c = await chip(page);
        assert.ok(c.inHeader && c.onScreen, `${id} ${v}: on screen`);
        assert.deepEqual([c.windows, c.label], [["wo-d"], false], `${id} ${v}`);
        assert.match(c.text, /^1d ≈2\.7k \(≈<\$0\.01\)/);
        assert.equal(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth), 0, `${id} ${v}: sideways scroll`);
        if (shots) await page.screenshot({ path: join(shots, `${id}-${v}-${dark ? "dark" : "light"}-360.png`) });
      }
      await page.click("#wit-used");
      await page.waitForSelector("#pop-wrap:not([hidden]) #wo-pop", { state: "attached" });
      assert.deepEqual(await page.$$eval("#wo-pop thead th", (t) => t.map((x) => x.textContent)), ["Part", "1 h", "1 day", "30 days"]);
      const pop = await page.$eval("#wo-pop", (p) => { const r = p.getBoundingClientRect(); return r.left >= 0 && r.right <= window.innerWidth; });
      assert.ok(pop, `${id}: the popover fits the screen`);
      await dollarsBesideTokens(page, id);
      assert.deepEqual(await axe(page), [], `${id}${dark ? " dark" : ""} 360 with the popover open`);
      if (shots) await page.screenshot({ path: join(shots, `${id}-popover-${dark ? "dark" : "light"}-360.png`) });
      assert.deepEqual(errors, []);
      await page.close();
    }
  });
}

// @req BUD-10
test("the chip is a real button in every design: by keyboard it opens the breakdown, focus moves in, Escape closes and returns focus; axe clean light and dark", async ({ S }) => {
  for (const [id, dark] of [...IDS.map((i) => [i, false] as const), ["classic", true] as const, ["matrix", true] as const]) {
    const { page, errors } = await openPage(S, "#cost", { dark, paradigm: id });
    await chip(page);
    assert.equal(await page.$eval("#wit-used", (b) => b.tagName + (b as HTMLButtonElement).type + b.getAttribute("aria-haspopup") + b.getAttribute("aria-expanded")), "BUTTONbuttondialogfalse");
    assert.equal(await page.$eval("#wit-used", (b) => b.closest("[aria-live]") === null && !b.querySelector("[aria-live], [role=status]")), true, "no live region");
    // Tab from the theme button reaches it.
    await page.focus("#theme-btn");
    await page.keyboard.press("Tab");
    assert.equal(await page.evaluate(() => document.activeElement?.id), "wit-used", id);
    assert.notEqual(await page.$eval("#wit-used", (b) => getComputedStyle(b).outlineStyle), "none", "a visible focus indicator");
    await page.keyboard.press("Enter");
    await page.waitForSelector("#pop-wrap:not([hidden]) #wo-pop", { state: "attached" });
    assert.equal(await page.evaluate(() => document.activeElement?.id), "wo-pop", "focus moves into the popover");
    assert.equal(await page.$eval("#wit-used", (b) => b.getAttribute("aria-expanded")), "true");
    const text = await page.$eval("#wo-pop", (p) => (p as HTMLElement).innerText);
    assert.match(text, /Injected \(hooks\)/);
    assert.match(text, /Judged \(Coach\)/);
    assert.match(text, /Benchmarks/);
    assert.match(text, /≈ marks an estimate/);
    await dollarsBesideTokens(page, id);
    assert.match(text, /Updated \d+ s ago/);
    assert.equal(await page.$eval("#wo-pop a", (a) => a.getAttribute("href")), "#glossary?metric=budget.witTokens");
    assert.deepEqual(await axe(page), [], `${id} popover${dark ? " dark" : ""}`);
    const fits = await page.$eval("#wo-pop", (p) => { const r = p.getBoundingClientRect(); return r.top >= 0 && r.bottom <= window.innerHeight && r.left >= 0 && r.right <= window.innerWidth; });
    assert.ok(fits, `${id}: the popover is on screen`);
    if (shots) await page.screenshot({ path: join(shots, `${id}-popover-${dark ? "dark" : "light"}-1440.png`) });
    await page.keyboard.press("Escape");
    assert.equal(await page.$eval("#pop-wrap", (w) => (w as HTMLElement).hidden), true);
    assert.equal(await page.evaluate(() => document.activeElement?.id), "wit-used", "focus returns to the chip");
    // "What is this?" opens the glossary entry.
    await page.click("#wit-used");
    await page.waitForSelector("#wo-pop a", { state: "attached" });
    await page.click("#wo-pop a");
    await page.waitForFunction(() => location.hash.startsWith("#glossary") && !!document.querySelector("#g-budget-witTokens"), undefined, { timeout: 15_000 });
    assert.deepEqual(errors, []);
    await page.close();
  }
});

// @req BUD-11
test("the figure updates without a reload when a hook injection is appended, and says not live while the connection is down", async ({ S, context }) => {
  const { page, errors } = await openPage(S, "#flow", { paradigm: "classic" });
  const before = await chip(page);
  assert.match(before.title, /^Wit's own tokens, updated \d+ s ago\./);
  await page.evaluate(() => { (window as unknown as { kept: number }).kept = 1; });
  // An injection of 50k tokens, as a hook writes it: through the server's watcher and the stream.
  appendFileSync(spendFile(S), line(0, "inject", 50_000, true, null));
  await page.waitForFunction(() => /1h ≈51k \(≈\$0\.15\)/.test((document.getElementById("wit-used") as HTMLElement).innerText.replace(/\s+/g, " ")), undefined, { timeout: 8_000 });
  assert.equal(await page.evaluate(() => (window as unknown as { kept?: number }).kept), 1, "no reload");
  // The popover, open, follows too.
  await page.click("#wit-used");
  await page.waitForSelector("#wo-pop", { state: "attached" });
  appendFileSync(spendFile(S), line(0, "inject", 100_000, true, null));
  await page.waitForFunction(() => /≈151k/.test(document.getElementById("wo-body")?.textContent ?? ""), undefined, { timeout: 8_000 });
  await page.keyboard.press("Escape");
  // The connection drops: greyed, "not live", never the old figure as live.
  await context.setOffline(true);
  await page.waitForFunction(() => document.getElementById("wit-used")?.dataset.state === "stale", undefined, { timeout: 15_000 });
  const down = await page.$eval("#wit-used", (b) => ({ text: (b as HTMLElement).innerText, title: (b as HTMLElement).title, color: getComputedStyle(b).borderStyle }));
  assert.match(down.text, /not live/i);
  assert.match(down.title, /^Not live/);
  assert.equal(down.color, "dashed");
  assert.deepEqual(await axe(page), [], "not live: still accessible");
  if (shots) await page.screenshot({ path: join(shots, "classic-not-live-light-1440.png") });
  // Back: live again on its own.
  await context.setOffline(false);
  await page.waitForFunction(() => document.getElementById("wit-used")?.dataset.state === "live", undefined, { timeout: 20_000 });
  assert.ok(errors.every((e) => /ERR_INTERNET_DISCONNECTED|Failed to load resource|EventSource|net::/.test(e)), `only the offline period's network errors: ${errors.join(" | ")}`);
  await page.close();
});

// @req BUD-11 SNAP-1
test("an exported snapshot shows the figure as of its own time, not as live", async ({ S }) => {
  const { exportPage } = await import("../../src/surfaces/export.ts");
  const { answer } = await import("../../src/surfaces/api.ts");
  const at = NOW - 5 * 60_000;
  const file = join(S.env.WIT_HOME!, "snapshot.html");
  writeFileSync(file, exportPage({ wit_overhead: answer("wit_overhead", {}, { root: S.root, now: at }), wit_definitions: answer("wit_definitions") }, { project: S.root, at }));
  const page = await S.browser.newPage();
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(String(e)));
  await page.goto(`file://${file}`);
  await page.waitForFunction(() => document.getElementById("wit-used")?.dataset.state === "snapshot", undefined, { timeout: 15_000 });
  const c = await page.$eval("#wit-used", (b) => ({ text: (b as HTMLElement).innerText, title: (b as HTMLElement).title }));
  const clock = await page.evaluate((t) => { const d = new Date(t); return `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`; }, at);
  assert.match(c.text, new RegExp(`as of ${clock}`, "i"));
  assert.match(c.title, /when this snapshot was taken/);
  assert.doesNotMatch(c.text, /not live/i);
  assert.deepEqual(errors, []);
  await page.close();
});

// @req BUD-12 BUD-10
test("with large figures and dollars the chip still fits the header in every design, and at 360 px", async ({ S }) => {
  // A benchmark run of 123M tokens costing $4,321.50 a few minutes ago: the widest the chip gets.
  appendFileSync(spendFile(S), line(5 * 60_000, "bench", 123_456_789, false, 4321.5));
  for (const id of IDS) {
    const wide = await openPage(S, "#overview", { paradigm: id });
    const c = await chip(wide.page);
    assert.match(c.text, /^Wit used 1h ≈?12[34]\.\dM \(≈?\$4,32\d\+?\) · 1d ≈?12[34]\.\dM \(≈?\$4,32\d\+?\) · 30d ≈?12[34]\.\dM \(≈?\$4,32\d/, `${id}: ${c.text}`);
    assert.ok(c.onScreen && c.inHeader, `${id}: the chip fits the header at 1440 (${c.text})`);
    assert.equal(await wide.page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth), 0, `${id}: sideways scroll`);
    await wide.page.close();
    const narrow = await openPage(S, "#overview", { paradigm: id, width: 360, height: 780 });
    const n = await chip(narrow.page);
    assert.ok(n.onScreen && n.inHeader, `${id}: the chip fits the header at 360 px (${n.text})`);
    assert.deepEqual(n.windows, ["wo-d"]);
    assert.equal(await narrow.page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth), 0, `${id}: sideways scroll at 360`);
    if (shots) await narrow.page.screenshot({ path: join(shots, `${id}-wide-chip-360.png`) });
    await narrow.page.close();
  }
});
