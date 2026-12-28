/**
 * The shell's side of the paradigm contract, in headless Chrome, with a fake paradigm added to the
 * page's registry: mount gets the page API; ctx.items reads a view's rows from Wit's own server on
 * demand (scope included, the Glossary none); `alt` goes in the URL without reading data again;
 * ⌘K offers "Ask: <text>" first only for a design with `ask`, hands the answer back in
 * ctx.answers and fills #ask through askSlot; switching design clears both. Skips without Chrome.
 *
 * Run: npm run build && npx playwright test contract
 */
import assert from "node:assert/strict";
import { apiQuiet, axe, offsite, openPage, ready, uiTest, type Page } from "./fixtures.ts";

const test = uiTest("wit-contract");

/** Adds the fake design to the page's registry (Classic's tabs and views, plus every optional hook) and opens it. */
async function openFake(page: Page, hash: string) {
  await page.evaluate(() => {
    const w = window as any;
    // @ts-expect-error W is the page's module namespace
    const R = W;
    w.fakeLog = [];
    R.PARADIGMS.push({
      ...R.paradigmOf("classic"),
      id: "fake",
      label: "Fake",
      blurb: "A stand-in.",
      mount(_doc: Document, _win: Window, api: unknown) { w.fakePage = api; w.fakeLog.push("mount"); return () => { w.fakeLog.push("dispose"); w.fakePage = null; }; },
      ask(text: string, ctx: any) { w.fakeLog.push(`ask:${text}:${ctx.view}:${typeof ctx.data}:${typeof ctx.items}`); return text === "nothing" ? null : Promise.resolve({ answer: `<p class="fake-a">${R.esc ? R.esc(text) : text}</p>`, evidence: [{ view: "cost", metric: "cost.estimated" }] }); },
      askSlot(ctx: any) { return ctx.answers.length ? `<ol class="fake-answers" aria-label="Answers">${ctx.answers.map((a: any) => `<li>${a.answer}<span class="meta"> ${a.evidence.map((e: any) => e.view).join(",")}</span></li>`).join("")}</ol>` : ""; },
    });
  });
  await page.evaluate((h: string) => { location.hash = h; }, hash);
  await page.waitForFunction(() => document.documentElement.dataset.paradigm === "fake" && !!(window as any).fakePage);
}
/** Opens ⌘K and types into it. */
async function palette(page: Page, text: string) {
  await page.keyboard.down("Control");
  await page.keyboard.press("k");
  await page.keyboard.up("Control");
  await page.waitForSelector("#pal:not([hidden])", { state: "attached" });
  await page.keyboard.type(text);
}

// @req UX-14 UX-15 UX-9
test("a design's mount gets the page API: items for any view from Wit's own server, none for the Glossary; alt goes in the URL and reads nothing again", async ({ S }) => {
  const opened = await openPage(S, "#cost");
  const { page, errors, requests } = opened;
  await openFake(page, "#cost?paradigm=fake");
  await ready(page, "cost", "fake");
  const cost = await page.evaluate(() => (window as any).fakePage.items("cost"));
  assert.equal(cost.title, "Tasks");
  assert.deepEqual(cost.columns, ["When", "Category", "Prompt", "Cost", "Time"]);
  assert.ok(cost.rows.length >= 2 && cost.rows.every((r: any) => r.cells.length === 5), `${cost.rows.length} task rows`);
  assert.ok(cost.rows.some((r: any) => r.cells[2] === "add a feature to the parser"), "the seeded prompts");
  const health = await page.evaluate(() => (window as any).fakePage.items("overview", "health.score"));
  assert.equal(health.title, "Improvement backlog", "a metric picks a closer list");
  // Setup's agent runs are Practices › Tools' (2.16): the View on screen picks the page's list.
  await page.evaluate(() => (window as any).fakePage.go({ view: "practices", pic: "tools" }));
  await ready(page, "practices", "fake");
  const tools = await page.evaluate(() => (window as any).fakePage.items("practices", "agents.runs"));
  assert.deepEqual(tools.rows.map((r: any) => r.cells[0]), ["reviewer"]);
  assert.equal((await page.evaluate(() => (window as any).fakePage.items("setup"))).rows.length, 0, "Setup is no page of its own");
  assert.deepEqual(await page.evaluate(() => (window as any).fakePage.items("glossary")), { title: "", columns: [], rows: [], more: 0 });
  assert.ok(requests.some((u) => u.includes("/api/wit_items?") && u.includes("kind=agent") && u.includes("range=7d")), "read with the page's scope");
  // alt: in the URL, kept by state(), and no tool is read again for it (counted once the page's prefetch has finished).
  await apiQuiet(opened);
  const before = requests.filter((u) => u.includes("/api/wit_")).length;
  await page.evaluate(() => (window as any).fakePage.go({ alt: "3:cost.estimated" }));
  await page.waitForFunction(() => location.hash.includes("alt=3%3Acost.estimated"));
  assert.equal(await page.evaluate(() => (window as any).fakePage.state().alt), "3:cost.estimated");
  assert.equal(requests.filter((u) => u.includes("/api/wit_")).length, before, "alt alone reads no data again");
  assert.deepEqual(offsite(S, requests), []);
  assert.deepEqual(errors, []);
  await page.close();
});

// @req UX-15 UI-10 UI-13
test("⌘K asks a design with `ask`: \"Ask: <text>\" first, Enter hands back the answer in ctx.answers and #ask, as the mount's page.ask does; other designs' ⌘K is unchanged", async ({ S }) => {
  const { page, errors } = await openPage(S, "#overview");
  // Classic: no Ask row, the intent first as before.
  await palette(page, "why is ci slow");
  await page.waitForFunction(() => document.querySelector("#pal li[aria-selected=true]")?.textContent?.includes("CI"));
  assert.equal(await page.$("#pal .k-ask"), null, "no Ask row without `ask`");
  await page.keyboard.press("Escape");
  await openFake(page, "#overview?paradigm=fake");
  await ready(page, "overview", "fake");
  assert.equal(await page.$eval("#ask", (a) => a.innerHTML), "", "the slot is empty before any answer");
  await palette(page, "why is cost up");
  await page.waitForFunction(() => document.querySelector("#pal li[aria-selected=true]")?.textContent === "askAsk: why is cost upAnswered from your data");
  assert.deepEqual(await axe(page), [], "the palette with an Ask row");
  await page.keyboard.press("Enter");
  await page.waitForSelector("#ask .fake-answers li .fake-a", { state: "attached" });
  assert.equal(await page.$eval("#ask .fake-a", (p) => p.textContent), "why is cost up");
  assert.equal(await page.$eval("#ask .fake-answers .meta", (p) => p.textContent), " cost");
  assert.deepEqual(await page.evaluate(() => (window as any).fakeLog), ["mount", "ask:why is cost up:overview:object:function"]);
  // A second answer goes on top; a null one adds nothing.
  await palette(page, "and flow");
  await page.keyboard.press("Enter");
  await page.waitForFunction(() => document.querySelectorAll("#ask .fake-answers li").length === 2);
  assert.equal(await page.$eval("#ask .fake-a", (p) => p.textContent), "and flow");
  await palette(page, "nothing");
  await page.keyboard.press("Enter");
  await page.waitForFunction(() => (window as any).fakeLog.length === 4);
  assert.equal(await page.$$eval("#ask .fake-answers li", (l) => l.length), 2);
  // The mount's page.ask asks as ⌘K does: the answer goes on top.
  await page.evaluate(() => (window as any).fakePage.ask("from the page"));
  await page.waitForFunction(() => document.querySelectorAll("#ask .fake-answers li").length === 3);
  assert.equal(await page.$eval("#ask .fake-a", (p) => p.textContent), "from the page");
  assert.equal((await page.evaluate(() => (window as any).fakeLog))[4], "ask:from the page:overview:object:function");
  // An ordinary result still navigates as before in the fake design.
  await palette(page, "flaky tests");
  await page.keyboard.press("ArrowDown");
  await page.keyboard.press("Enter");
  await page.waitForFunction(() => location.hash.startsWith("#code") && location.hash.includes("pic=tests") && location.hash.includes("tests.flaky"));
  assert.equal(await page.$$eval("#ask .fake-answers li", (l) => l.length), 3, "answers stay across views");
  assert.deepEqual(await axe(page), []);
  // Switching design disposes the fake, clears the answers and the slot.
  await page.$eval('#paradigms [data-paradigm="classic"]', (b) => (b as HTMLElement).click());
  await page.waitForFunction(() => document.documentElement.dataset.paradigm === "classic");
  assert.equal(await page.$eval("#ask", (a) => a.innerHTML), "");
  assert.deepEqual(await page.evaluate(() => (window as any).fakeLog.slice(-1)), ["dispose"]);
  assert.deepEqual(errors, []);
  await page.close();
});
