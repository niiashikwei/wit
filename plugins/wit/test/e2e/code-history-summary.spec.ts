/**
 * History's summary in the stage's panel (ARCH-27, SNAP-6, UX-26) in headless Chrome, on the releases seed
 * (test/sim/scenarios/releases.ts), range v2.10.1 → v2.11.1: the server's headline with its one action, "▶ Play
 * the story"; the six sections in order with the server's counts; the drill section → item → commits → Show me,
 * whose link sets the focus, filter and selection and keeps the range; the same tree in As table; Copy as
 * Markdown, which writes the page's Markdown for the range to the clipboard and says so in the stage's one live
 * region; and that region the only one on the Code tab in History, in every design. API and Data are entities
 * (2.14, ARCH-38): "What did v2.11 add to the API?" in at most 2 actions from landing, and "When did the schema
 * last change?" in at most 3 through ⌘K, each answer the scenario's own truth.
 *
 * Run: npm run build && npx playwright test code-history-summary
 */
import assert from "node:assert/strict";
import { PARADIGMS } from "../../web/src/paradigms/index.js";
import { entityTruth, mainLine } from "../sim/lifecycle.ts";
import { entityStates, same } from "../sim/scenario-types.ts";
import { releases } from "../sim/scenarios/releases.ts";
import { axe, openPage, settle, uiTest, type Page } from "./fixtures.ts";
import { historyAt, nowAt, SHAS, seedScenario, task, timeOf } from "./history.ts";

const test = uiTest("wit-summary", { extra: seedScenario(releases) });
const DESIGNS: string[] = (PARADIGMS as { id: string }[]).map((p) => p.id);
const sha7 = (id: string) => SHAS.get("releases")![id]!.slice(0, 7);
const RANGE = "#code?from=v2.10.1&to=v2.11.1";

/** Waits for History's summary: the server's headline drawn in the panel. */
async function summaryAt(page: Page) {
  await historyAt(page);
  await page.waitForFunction(() => !!document.querySelector("#hx-panel .hs-head")?.textContent?.trim(), null, { timeout: 30_000 });
  await settle(page);
}

/** The panel's sections as drawn: title, change and whether the drill is open. */
const sections = (page: Page) => page.$$eval("#hx-panel .hs-sec > .hs-d", (bs) => bs.map((b) => [b.querySelector(".hs-t")!.textContent, b.querySelector(".hs-c")!.textContent, b.getAttribute("aria-expanded")]));

// @req ARCH-27
test("the panel renders the server's summary: its headline with one action, ▶ Play the story (how long it plays); six sections in order with their counts; the drill section → item → commits → Show me, which sets the focus, filter and selection and keeps the range; the same tree in As table", async ({ S }) => {
  const { page, errors } = await openPage(S, RANGE);
  await summaryAt(page);
  const head = await page.textContent("#hx-panel .hs-head");
  assert.equal(head, `v2.10.1 → v2.11.1: 5 more flags than were fixed; a cycle between src/billing/invoice.ts and src/billing/tax.ts introduced in ${sha7("c13")}`);
  assert.deepEqual(await page.$$eval("#hx-panel .hs-lead button", (bs) => bs.map((b) => b.textContent)), ["▶ Play the story (~5 s)"], "the headline's one action, with how long it plays");
  assert.deepEqual(await sections(page), [
    ["Architecture", "1 → 2", "false"],
    ["Design", "No change", "false"],
    ["Tests", "0 → 0 · 4 events", "false"],
    ["API", "1 → 3", "false"],
    ["Data", `2 → 2 · 1 event · schema last changed in ${sha7("c20")}`, "false"],
    ["Infra", "No change", "false"],
  ]);
  // Section → its items, in the server's rank order.
  await page.click("#hs-d-architecture");
  await page.waitForSelector("#hs-architecture .hs-item");
  assert.equal(await page.getAttribute("#hs-d-architecture", "aria-expanded"), "true");
  assert.deepEqual(await page.$$eval("#hs-architecture .hs-item > .hs-d .hs-story", (xs) => xs.map((x) => x.textContent)), [
    `a cycle between src/billing/invoice.ts and src/billing/tax.ts introduced in ${sha7("c13")}`,
    `a cycle between src/api/handler.ts and src/api/auth.ts introduced at or before ${sha7("c11")}`,
  ]);
  // Item → its commits and Show me.
  await page.locator("#hs-architecture .hs-item > .hs-d").first().click();
  const commit = page.locator("#hs-architecture .hs-item").first().locator(".hs-commit");
  await commit.first().waitFor();
  assert.deepEqual(await commit.allTextContents(), [`introduced in ${sha7("c13")} “feat: tax reads invoices” · no AI mark`]);
  const show = page.locator("#hs-architecture .hs-item").first().locator("a.hs-show");
  const href = await show.getAttribute("href");
  // As table: the same tree, every level open, its Show me the same link.
  const t = await openPage(S, `${RANGE}&details=1`);
  await summaryAt(t.page);
  await t.page.waitForSelector("#hs-table");
  const rows = await t.page.$$eval("#hs-table tbody tr", (trs) => trs.map((tr) => [...tr.children].map((c) => c.textContent!.trim()).join(" | ")));
  assert.equal(rows.length, 6 + 6 + 2 + 1 + 2 + 2, "a row per section, per flag, per entity changed and per file of API and Data");
  assert.equal(rows[0], "Architecture: 1 → 2");
  assert.match(rows[1]!, new RegExp(`^#1 \\| introduced \\| a cycle between src/billing/invoice\\.ts and src/billing/tax\\.ts introduced in ${sha7("c13")} \\| ${sha7("c13")} “feat: tax reads invoices” \\| no AI mark \\| Show me$`));
  assert.equal(await t.page.locator("#hs-table a.hs-show").first().getAttribute("href"), href, "the table's Show me is the panel's");
  assert.deepEqual(t.errors, []);
  await t.page.close();
  // Show me: the focus, the filter and the selection set, the range kept.
  await show.click();
  await page.waitForFunction(() => /[?&]sel=/.test(location.hash), null, { timeout: 10_000 });
  await historyAt(page);
  const at = await timeOf(page);
  const q = new URLSearchParams(at.hash.split("?")[1]);
  assert.deepEqual([q.get("focus"), q.get("only"), q.get("sel"), q.get("from"), q.get("to")], ["src/billing", "cycles", "src/billing/invoice.ts", "v2.10.1", "v2.11.1"]);
  assert.equal(at.time, "history");
  assert.equal(await page.getAttribute("#code-stage", "data-sel"), "src/billing/invoice.ts");
  // ▶ Play the story plays from the range's first commit and pauses at its first chapter, the cycle at c13, writing it as at=
  // (code-history-play.spec.ts steps it frame by frame).
  await page.click("#hx-panel #hs-play");
  await page.waitForFunction(() => /[?&]at=/.test(location.hash), null, { timeout: 10_000 });
  await historyAt(page);
  assert.equal((await timeOf(page)).at, SHAS.get("releases")!.c13!.slice(0, 12));
  assert.ok(await page.$("#pb-notice"), "the chapter's notice");
  assert.deepEqual(errors, []);
  await page.close();
});

// @req SNAP-6
test("Copy as Markdown writes the page's Markdown for the range to the clipboard and says so in the stage's live region", async ({ S, context }) => {
  await context.grantPermissions(["clipboard-read", "clipboard-write"], { origin: new URL(S.base).origin });
  const { page, errors } = await openPage(S, RANGE);
  await summaryAt(page);
  await page.click("#hx-panel #hs-copy");
  await page.waitForFunction(() => document.querySelector("#hx-status")?.textContent === "Copied as Markdown.", null, { timeout: 20_000 });
  const md = await page.evaluate(() => navigator.clipboard.readText());
  assert.match(md, /^# v2\.10\.1 → v2\.11\.1 \(10 commits\)\n\nv2\.10\.1 → v2\.11\.1: 5 more flags than were fixed/);
  assert.match(md, /\n## Architecture: 1 → 2\n- a cycle between src\/billing\/invoice\.ts and src\/billing\/tax\.ts introduced in [0-9a-f]{7} \([0-9a-f]{7}, no AI mark\): feat: tax reads invoices\n/);
  assert.match(md, /\n## Infra: No change\n$/);
  assert.deepEqual(errors, []);
  await page.close();
});

// @req UX-26 ARCH-27
test("on the Code tab in History the stage's polite status region is the one live region, in every design: no aria-live, status, alert, log or aria-busy outside the stage, and the stamp is quiet; axe is clean on the summary drilled open", async ({ S }) => {
  for (const id of DESIGNS) {
    const { page, errors } = await openPage(S, `${RANGE}&focus=src/billing&only=cycles`, { paradigm: id });
    await summaryAt(page);
    const live = await page.evaluate(() => {
      const shown = (el: Element) => !el.closest("[hidden]");
      const sel = '[aria-live]:not([aria-live="off"]), [role="status"], [role="alert"], [role="log"], [aria-busy="true"]';
      const all = [...document.querySelectorAll('section[data-view="code"]')].flatMap((s) => [...s.querySelectorAll(sel)]).filter(shown);
      return {
        outside: all.filter((el) => !el.closest("[data-keep]")).map((el) => el.outerHTML.slice(0, 120)),
        inside: all.filter((el) => el.closest("[data-keep]")).map((el) => el.id),
        stamp: document.querySelector("#stamp")?.getAttribute("aria-live"),
      };
    });
    assert.deepEqual(live, { outside: [], inside: ["hx-status"], stamp: "off" }, id);
    await page.click("#hs-d-architecture");
    await page.locator("#hs-architecture .hs-item > .hs-d").first().click();
    await page.locator("#hs-architecture a.hs-show").first().waitFor();
    assert.deepEqual(await axe(page, [], "#hx-panel"), [], `${id}: axe on the drilled summary`);
    // Back to Now: the stamp speaks again.
    await page.evaluate(() => { location.hash = "#code"; });
    await page.waitForSelector('#code-stage[data-time="now"]', { timeout: 20_000 });
    assert.equal(await page.getAttribute("#stamp", "aria-live"), "polite", `${id}: the stamp is live again in Now`);
    assert.deepEqual(errors, []);
    await page.close();
  }
});

// @req UX-26
test("the Tests View's details in History keep quiet: while the code scan is read, its line is plain text, not a status", async ({ S, context }) => {
  // The scan's answer never comes, so the details stay on "Reading the code scan…".
  await context.route(/\/api\/wit_quality\b/, () => {});
  const { page, errors } = await openPage(S, "#code?pic=tests&details=1&from=v2.10.1&to=v2.11.1");
  await page.waitForSelector("#code-analysis", { timeout: 20_000 });
  const reading = page.locator("#code-analysis .note", { hasText: "Reading the code scan…" });
  await reading.waitFor();
  assert.deepEqual([await reading.getAttribute("role"), await reading.getAttribute("aria-busy")], [null, null]);
  assert.deepEqual(errors, []);
  await page.close();
});

/** The step that last changed the schema (a table or column added, changed or removed), by the scenario's declarations alone. */
function schemaLastChanged(): string {
  const steps = mainLine(releases).steps;
  const states = entityStates(releases);
  const schema = (id: string) => [...states.get(id)!.values()].filter((e) => e.kind === "table" || e.kind === "column");
  return steps.filter((st, i) => i > 0 && !same(schema(steps[i - 1]!.id), schema(st.id))).at(-1)!.id;
}

// @req ARCH-38
test("\"What did v2.11 add to the API?\" in at most 2 actions from the Code tab: the teaser opens v2.11 and its API section lists the endpoints it added, an OpenAPI operation and its code endpoint as one, each with its commit", async ({ S }) => {
  const truth = entityTruth(releases, "c11", "c21").filter((e) => e.kind === "endpoint" && e.class === "added");
  const names = new Map(releases.steps.flatMap((st) => st.entities?.adds ?? []).map((e) => [e.id, e.name]));
  const { page, errors } = await openPage(S, "#code");
  await nowAt(page);
  const t = task(page, 2);
  await t.click("#hx-panel .tl-teaser");
  await summaryAt(page);
  await t.click("#hs-d-api");
  await page.waitForSelector("#hs-api .hs-entity");
  t.done();
  const added = await page.$$eval("#hs-api .hs-entity", (ls) => ls.filter((l) => l.querySelector(".hs-cls")!.textContent === "added").map((l) => [l.getAttribute("data-key"), l.querySelector(".hs-story")!.textContent]));
  assert.deepEqual(added.map(([k]) => k).sort(), truth.map((e) => `api:${names.get(e.id)}`).sort(), "the endpoints v2.11 added, by the scenario's truth");
  assert.deepEqual(added.map(([, story]) => story), [
    `endpoint POST /invoices added in ${sha7("c12")} (code and OpenAPI)`,
    `endpoint GET /invoices/:id added in ${sha7("c16")}`,
  ], "in the server's order: by commit");
  assert.deepEqual(errors, []);
  await page.close();
});

// @req ARCH-38
test("\"When did the schema last change?\" in at most 3 actions through ⌘K: History opens on the Data root and the Data section names the commit, the scenario's truth", async ({ S }) => {
  const { page, errors } = await openPage(S, "#code");
  await nowAt(page);
  const t = task(page, 3);
  await t.press("Control+k");
  await page.waitForSelector("#pal:not([hidden])", { state: "attached" });
  await t.type("when did the schema last change?");
  await page.locator("#pal-res li[data-i]").first().waitFor();
  await t.press("Enter");
  await summaryAt(page);
  t.done();
  assert.equal(new URLSearchParams((await timeOf(page)).hash.split("?")[1]).get("focus"), "db:");
  assert.equal(await page.textContent('#hx-panel .hs-sec[data-section="data"] .hs-last'), `schema last changed in ${sha7(schemaLastChanged())}`);
  assert.deepEqual(errors, []);
  await page.close();
});
