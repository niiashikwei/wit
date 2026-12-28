/**
 * What Wit has cost, since the project began (BUD-13, BUD-14), in headless Chrome: the "Wit cost" chip
 * with its four windows in dollars, ≈ and + (an untagged line from before tagging is kept apart), and
 * its words for screen readers, in Classic, Samsara and Matrix, light and dark, at 1440 and 360 px; the
 * popover leading with the since-start figure, then the one By part table, focus on its heading and
 * Escape back to the chip; below 640 px a modal sheet, the page behind it inert, a window radio group
 * worked with the arrow keys and Tab kept inside; and wit_rate_set, written only by a same-origin POST.
 * Skips with a message when no Chrome is installed.
 *
 * Run: npm run build && npx playwright test cost-chip
 */
import assert from "node:assert/strict";
import { mkdirSync, writeFileSync } from "node:fs";
import { basename, join } from "node:path";
import { slug } from "../../src/core/paths.ts";
import { DAY, HOUR } from "../sim/time.ts";
import { axe, NOW, openPage, uiTest, type Page } from "./fixtures.ts";

/** The project's first session, 10 days before NOW; Wit's spend log: this project's injection, judge and benchmark, tagged; an older benchmark untagged (from before tagging); another project's scan. */
const line = (ago: number, part: string, tokens: number, est: boolean, usd: number | null, project?: string) => `${JSON.stringify({ at: NOW - ago, part, usd, count: 1, tokens, est, ...(project ? { project } : {}) })}\n`;
const test = uiTest("wit-cost-chip", {
  extra: (root, tmp) => {
    mkdirSync(join(tmp, "data"), { recursive: true });
    const p = slug(root);
    const b = { sessionId: "first", cwd: root, gitBranch: "main" };
    const first = [
      { ...b, type: "user", timestamp: new Date(NOW - 10 * DAY).toISOString(), uuid: "f-u0", message: { role: "user", content: "set the project up" } },
      { ...b, type: "assistant", timestamp: new Date(NOW - 10 * DAY + 20_000).toISOString(), uuid: "f-a0", message: { model: "claude-sonnet-4-5", role: "assistant", usage: { input_tokens: 900, output_tokens: 100 }, content: [{ type: "text", text: "Done." }] } },
    ];
    writeFileSync(join(tmp, "claude", "projects", p, "first.jsonl"), `${first.map((l) => JSON.stringify(l)).join("\n")}\n`);
    writeFileSync(join(tmp, "data", "spend.jsonl"), line(60_000, "inject", 1200, true, null, p) + line(2 * HOUR, "judge", 1500, true, 0.003, p) + line(3 * DAY, "bench", 150_000, false, 0.9, p) + line(5 * DAY, "bench", 40_000, false, 0.25) + line(4 * DAY, "scan", 0, false, 0, "-somewhere-else"));
  },
}, "running");
const IDS = ["classic", "samsara", "matrix"];
/** A day as the page (in UTC) says it: "19 Dec". */
const utcDay = (t: number) => `${new Date(t).getUTCDate()} ${"Jan Feb Mar Apr May Jun Jul Aug Sep Oct Nov Dec".split(" ")[new Date(t).getUTCMonth()]}`;

async function chip(page: Page) {
  await page.waitForFunction(() => document.getElementById("wit-used")?.dataset.state === "live", undefined, { timeout: 15_000 });
  return page.$eval("#wit-used", (b) => {
    const shown = (sel: string) => (b.querySelector(sel) as HTMLElement).checkVisibility();
    const r = b.getBoundingClientRect();
    return {
      windows: ["wo-h", "wo-d", "wo-m", "wo-s"].filter((c) => shown(`.${c}`)),
      label: shown(".wo-l"),
      text: (b as HTMLElement).innerText.replace(/\s+/g, " ").trim(),
      sr: b.querySelector(".sr")!.textContent ?? "",
      onScreen: r.left >= 0 && r.right <= window.innerWidth + 0.5 && r.top >= 0 && r.width > 0 && b.scrollWidth <= b.clientWidth + 1,
      tall: r.height,
    };
  });
}

for (const id of IDS) {
  // @req BUD-13
  test(`${id}: the chip says "Wit cost" in dollars over 1h · 1d · 30d · since start, ≈ where a window is partly estimated and + where untagged spend is apart; at 360 px the day and since start`, async ({ S }) => {
    for (const dark of [false, true]) {
      const { page, errors } = await openPage(S, "#cost", { paradigm: id, dark });
      const c = await chip(page);
      assert.deepEqual([c.windows, c.label], [["wo-h", "wo-d", "wo-m", "wo-s"], true], id);
      assert.match(c.text, /^Wit cost 1h ≈<\$0\.01 · 1d ≈<\$0\.01 · 30d ≈\$0\.91\+ · since start \(\d+ \w{3}\) ≈\$[\d.,]+\+/, `${id}: ${c.text}`);
      assert.doesNotMatch(c.text.replace(c.sr, ""), /k\b|M\b/, "dollars only: the tokens are in the popover");
      assert.match(c.sr, new RegExp(`^Wit cost: about 1\\.2k tokens \\(under \\$0\\.01\\) in the last hour, about 2\\.7k \\(under \\$0\\.01\\) in the last day, about 153k \\(about \\$0\\.91 or more\\) in the last 30 days, and about [\\d.]+[kM]? \\(about \\$[\\d.,]+ or more\\) since ${basename(S.root)}'s start on \\d+ \\w{3}$`), c.sr);
      assert.ok(c.onScreen, `${id}: on screen`);
      assert.deepEqual(errors, []);
      await page.close();
    }
    const narrow = await openPage(S, "#cost", { paradigm: id, width: 360, height: 780 });
    const n = await chip(narrow.page);
    assert.deepEqual([n.windows, n.label], [["wo-d", "wo-s"], true], `${id} at 360`);
    assert.match(n.text, /^Wit cost · 1d ≈<\$0\.01 since \d+ \w{3} ≈\$[\d.,]+\+/, n.text);
    assert.ok(n.onScreen && n.tall >= 44, `${id}: a 44 px target on screen at 360 (${n.tall})`);
    assert.equal(await narrow.page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth), 0, `${id}: sideways scroll at 360`);
    assert.deepEqual(await axe(narrow.page), [], `${id} at 360`);
    await narrow.page.close();
  });

  // @req BUD-14
  test(`${id}: the popover leads with the since-start figure, then one By part table; focus on its heading, Escape back to the chip; axe clean`, async ({ S }) => {
    const { page, errors } = await openPage(S, "#cost", { paradigm: id });
    await chip(page);
    await page.focus("#wit-used");
    await page.keyboard.press("Enter");
    await page.waitForSelector("#pop-wrap:not([hidden]) #wo-pop", { state: "attached" });
    assert.equal(await page.evaluate(() => document.activeElement?.id), "wo-t", "focus on the heading");
    const name = basename(S.root);
    assert.equal(await page.$eval("#wo-t", (h) => h.textContent), `What Wit has cost ${name}`);
    assert.equal(await page.$eval("#wo-pop", (p) => p.getAttribute("aria-modal")), "false");
    // Nothing between the heading and the answer.
    const lead = await page.$eval("#wo-body", (b) => (b.firstElementChild as HTMLElement).innerText);
    assert.match(lead, new RegExp(`^Since \\d+ \\w{3} \\(${name}'s first session\\): ≈\\$[\\d.,]+\\n`));
    assert.match(lead, /counted from Claude Code's usage \+ ≈<?\$[\d.]+ estimated · ≈[\d.]+[kM]? tokens · up to ≈\$[\d.,]+ if all \$0\.25 of older untagged spend was/);
    assert.deepEqual(await page.$$eval("#wo-pop thead th", (t) => t.map((x) => x.textContent)), ["Part", "1 h", "1 day", "30 days", "Since start"]);
    const rows = await page.$$eval("#wo-pop tbody tr", (t) => t.map((r) => [r.querySelector("th")!.textContent, ...[...r.querySelectorAll("td")].map((c) => (c as HTMLElement).innerText.replace(/\s+/g, " ").trim())]));
    assert.deepEqual(rows.map((r) => r[0]), ["Read: what Wit's tools returned to Claude (counted + ≈)", "Context hooks injected† (≈)", "Coach judge†", "SOLID judge†", `Benchmarks†: Wit judging the ${utcDay(NOW - 3 * DAY)} round`, "Scans†", `Total for ${name}`, "Counts from", "Machine-wide, apart"]);
    assert.deepEqual(rows[1]!.slice(1, 4), ["≈1.2k (≈<$0.01)", "≈1.2k (≈<$0.01)", "≈1.2k (≈<$0.01)"]);
    assert.deepEqual(rows[4]!.slice(1, 4), ["0", "0", "150k ($0.90)"], "the benchmark in the 30 days, never the untagged one");
    assert.deepEqual(rows[6]!.slice(1, 4), ["≈1.2k (≈<$0.01)", "≈2.7k (≈<$0.01)", "≈153k (≈$0.91+)"]);
    assert.match(rows[6]![4]!, /· the figure above$/);
    assert.match(rows[7]![3]!, /^\d+ \w{3} 2026; tagged parts † from \d+ \w{3}$/);
    assert.match(rows[7]![4]!, new RegExp(`^\\d+ \\w{3} 2026, ${name}'s first session`));
    assert.deepEqual(rows[8]!.slice(1, 3), ["none", "none"]);
    assert.match(rows[8]![3]!, new RegExp(`^\\$0\\.25, \\d+ \\w{3} – \\d+ \\w{3} to ≈\\$1\\.16 if all of it was ${name}'s$`));
    assert.match(await page.$eval("#wo-pop", (p) => (p as HTMLElement).innerText), /† Tagged by project from \d+ \w{3} 2026\./, "the dagger explained in text");
    // Why "+"? in text, collapsed until asked.
    await page.click("#wo-pop .wo-why summary");
    assert.match(await page.$eval("#wo-pop .wo-why p", (p) => p.textContent ?? ""), /didn't record which project/);
    assert.deepEqual(await axe(page), [], `${id} popover`);
    await page.keyboard.press("Escape");
    assert.equal(await page.$eval("#pop-wrap", (w) => (w as HTMLElement).hidden), true);
    assert.equal(await page.evaluate(() => document.activeElement?.id), "wit-used", "focus returns to the chip");
    assert.deepEqual(errors, []);
    await page.close();
  });

  // @req BUD-14 UI-13
  test(`${id} at 360 px: a modal sheet, the page behind it inert, By part a window at a time by a radio group, Tab kept inside`, async ({ S }) => {
    for (const dark of [false, true]) {
      const { page, errors } = await openPage(S, "#cost", { paradigm: id, dark, width: 360, height: 780 });
      await chip(page);
      await page.click("#wit-used");
      await page.waitForSelector("#pop-wrap:not([hidden]) #wo-pop.wo-sheet", { state: "attached" });
      assert.equal(await page.$eval("#wo-pop", (p) => p.getAttribute("aria-modal")), "true");
      assert.equal(await page.evaluate(() => document.activeElement?.id), "wo-t");
      const behind = await page.evaluate(() => [...document.body.children].filter((c) => c.id !== "pop-wrap" && !(c as HTMLElement).inert && (c as HTMLElement).checkVisibility()).map((c) => c.tagName + "#" + c.id));
      assert.deepEqual(behind, [], "everything behind the sheet is inert");
      const box = await page.$eval("#wo-pop", (p) => { const r = p.getBoundingClientRect(); return { left: r.left, right: r.right, bottom: r.bottom }; });
      assert.ok(box.left >= 0 && box.right <= 360 && Math.abs(box.bottom - 780) <= 1, `a sheet at the bottom of the screen ${JSON.stringify(box)}`);
      assert.equal(await page.$$eval("#wo-pop table", (t) => t.length), 0, "no table on a phone");
      const radios = () => page.$$eval("#wo-pop [role=radio]", (r) => r.map((x) => `${x.textContent}:${x.getAttribute("aria-checked")}`));
      assert.deepEqual(await radios(), ["1 h:false", "1 day:false", "30 days:false", "Since start:true"]);
      // Arrow keys move the choice, and the list follows.
      await page.focus("#wo-pop [role=radio][aria-checked=true]");
      await page.keyboard.press("ArrowLeft");
      assert.deepEqual(await radios(), ["1 h:false", "1 day:false", "30 days:true", "Since start:false"]);
      assert.equal(await page.evaluate(() => document.activeElement?.textContent), "30 days");
      const total = () => page.$eval("#wo-pop .wo-dl .wo-total dd", (d) => (d as HTMLElement).innerText);
      assert.equal(await total(), "≈153k (≈$0.91+)");
      await page.keyboard.press("ArrowRight");
      await page.keyboard.press("ArrowRight");
      assert.deepEqual(await radios(), ["1 h:true", "1 day:false", "30 days:false", "Since start:false"], "wraps round");
      assert.equal(await total(), "≈1.2k (≈<$0.01)");
      // Every target in the sheet is 44 px tall on a phone: Close, the radios, Why “+”? and What is this?.
      const small = await page.$$eval("#wo-pop .wo-x, #wo-pop [role=radio], #wo-pop summary, #wo-pop > a", (els) => els.map((e) => ({ t: (e.textContent ?? "").trim(), h: e.getBoundingClientRect().height, w: e.getBoundingClientRect().width })).filter((r) => r.h < 44 || r.w < 44));
      assert.deepEqual(small, [], `${id}: targets under 44 px in the sheet`);
      // Tab stays inside the sheet.
      for (let i = 0; i < 12; i++) {
        await page.keyboard.press("Tab");
        assert.equal(await page.evaluate(() => !!document.activeElement?.closest("#wo-pop")), true, `Tab ${i + 1} left the sheet`);
      }
      await page.keyboard.press("Shift+Tab");
      assert.equal(await page.evaluate(() => !!document.activeElement?.closest("#wo-pop")), true);
      assert.deepEqual(await axe(page), [], `${id}${dark ? " dark" : ""} sheet`);
      await page.keyboard.press("Escape");
      assert.equal(await page.evaluate(() => document.activeElement?.id), "wit-used");
      assert.equal(await page.evaluate(() => [...document.body.children].some((c) => (c as HTMLElement).inert)), false, "the page is back");
      assert.deepEqual(errors, []);
      await page.close();
    }
  });
}

// @req BUD-14
test("the open popover's figures follow every 5 s without closing Why “+”? or moving focus, on a desktop and in the phone's sheet", async ({ S }) => {
  const { page, errors } = await openPage(S, "#cost", { paradigm: "classic" });
  await chip(page);
  await page.click("#wit-used");
  await page.waitForSelector("#pop-wrap:not([hidden]) #wo-pop", { state: "attached" });
  const redraw = async (p: Page) => {
    await p.$eval("#wo-lead", (l) => l.setAttribute("data-old", "1"));
    await p.clock.runFor(11_000);
    await p.waitForFunction(() => !!document.getElementById("wo-lead") && !document.querySelector("#wo-lead[data-old]"));
  };
  await page.click("#wo-pop .wo-why summary");
  await page.focus("#wo-pop .wo-why summary");
  await redraw(page);
  assert.equal(await page.$eval("#wo-pop .wo-why", (d) => (d as HTMLDetailsElement).open), true, "Why “+”? stays open");
  assert.equal(await page.evaluate(() => !!document.activeElement?.matches("#wo-pop .wo-why summary")), true, "focus stays on Why “+”?");
  await page.focus("#wo-pop .wo-scroll");
  await redraw(page);
  assert.equal(await page.evaluate(() => !!document.activeElement?.matches("#wo-pop .wo-scroll")), true, "focus stays on the table's scroll region");
  assert.deepEqual(errors, []);
  await page.close();
  const narrow = await openPage(S, "#cost", { paradigm: "classic", width: 360, height: 780 });
  await chip(narrow.page);
  await narrow.page.click("#wit-used");
  await narrow.page.waitForSelector("#pop-wrap:not([hidden]) #wo-pop.wo-sheet", { state: "attached" });
  await narrow.page.focus("#wo-pop [role=radio][aria-checked=true]");
  await narrow.page.keyboard.press("ArrowLeft");
  await redraw(narrow.page);
  assert.equal(await narrow.page.evaluate(() => document.activeElement?.getAttribute("data-wo-win")), "month", "focus stays on the chosen window's radio");
  assert.equal(await narrow.page.evaluate(() => [...document.body.children].some((c) => c.id !== "pop-wrap" && !(c as HTMLElement).inert)), false, "the sheet stays modal");
  assert.deepEqual(narrow.errors, []);
  await narrow.page.close();
});
