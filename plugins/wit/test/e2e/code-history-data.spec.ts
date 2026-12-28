/**
 * The schema replay on the page (ARCH-35, ARCH-38) in headless Chrome, on the releases seed (test/sim/scenarios/releases.ts),
 * range v2.10.1 → v2.11.1: its Data section counts tables at A and B and lists each table and column the range changed
 * from the migrations replayed in order: a rename (invoices.total to amount) reads as the column changed, never a drop
 * and an add; a destructive migration (customers.name dropped) is a named Data event, naming its migration; the
 * migrations themselves follow, in the order they were applied. Show me opens the column on the Map's db: root.
 *
 * Run: npm run build && npx playwright test code-history-data
 */
import assert from "node:assert/strict";
import { entityTruth } from "../sim/lifecycle.ts";
import { releases } from "../sim/scenarios/releases.ts";
import { openPage, settle, uiTest, type Page } from "./fixtures.ts";
import { historyAt, SHAS, seedScenario, timeOf } from "./history.ts";

const test = uiTest("wit-data", { extra: seedScenario(releases) });
const sha7 = (id: string) => SHAS.get("releases")![id]!.slice(0, 7);
const TABLE = "sql:db.invoices";

/** Waits for History's summary: the server's headline drawn in the panel. */
async function summaryAt(page: Page) {
  await historyAt(page);
  await page.waitForFunction(() => !!document.querySelector("#hx-panel .hs-head")?.textContent?.trim(), null, { timeout: 30_000 });
  await settle(page);
}

// @req ARCH-35 ARCH-38
test("the Data section replays the migrations: a renamed column reads changed, never removed and added; a dropped column is a named Data event with its migration; the migrations follow in the order applied; Show me opens the column on the db: root", async ({ S }) => {
  const truth = entityTruth(releases, "c11", "c21").filter((e) => e.kind === "column" || e.kind === "table");
  assert.deepEqual(truth.map((e) => [e.id, e.class, e.step]), [["col-cname", "removed", "c16"], ["col-total", "changed", "c20"]], "the scenario's truth");
  const { page, errors } = await openPage(S, "#code?from=v2.10.1&to=v2.11.1");
  await summaryAt(page);
  await page.click("#hs-d-data");
  await page.waitForSelector("#hs-data .hs-entity");
  const rows = await page.$$eval("#hs-data .hs-entity", (ls) => ls.map((l) => [l.getAttribute("data-key"), l.querySelector(".hs-cls")!.textContent, l.querySelector(".hs-story")!.textContent]));
  assert.deepEqual(rows, [
    ["db:sql:db.customers.name", "removed", `column customers.name removed in ${sha7("c16")}: a Data event, by db/3_drop_name.sql`],
    [`db:${TABLE}.amount`, "changed", `column invoices.amount renamed from total in ${sha7("c20")}`],
  ]);
  assert.deepEqual(await page.$$eval("#hs-data .hs-file .hs-story", (xs) => xs.map((x) => x.textContent)), ["db/3_drop_name.sql", "db/4_amount.sql"], "the migrations, in the order applied");
  // The rename's Show me: its column on the Map, the range kept.
  await page.click(`#hs-data .hs-entity[data-key="db:${TABLE}.amount"] > .hs-d`);
  const show = page.locator(`#hs-data .hs-entity[data-key="db:${TABLE}.amount"] a.hs-show`);
  await show.waitFor();
  await show.click();
  await page.waitForFunction(() => /[?&]focus=db/.test(location.hash), null, { timeout: 10_000 });
  await historyAt(page);
  const q = new URLSearchParams((await timeOf(page)).hash.split("?")[1]);
  assert.deepEqual([q.get("focus"), q.get("sel"), q.get("from"), q.get("to")], [`db:${TABLE}.amount`, `db:${TABLE}.amount`, "v2.10.1", "v2.11.1"]);
  assert.deepEqual(errors, []);
  await page.close();
});
