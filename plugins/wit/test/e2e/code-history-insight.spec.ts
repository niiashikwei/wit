/**
 * The three default-range insight tasks (ARCH-25, ARCH-28; the plan's Releases table), each on its own
 * scenario-built seed that forces one rule of the default range: from the Code tab's landing, the teaser
 * names the range by its rule's label and one press of it opens History on that range (from and to pushed
 * into the link), the strip open with its ends at the oracle's commits and the panel holding the label
 * and, once History has read the range, its headline. Each counts its actions with task().
 *
 * Run: npm run build && npx playwright test code-history-insight
 */
import assert from "node:assert/strict";
import { defaultRange } from "../sim/lifecycle.ts";
import { rangeRule1 } from "../sim/scenarios/range-rule1.ts";
import { rangeRule2 } from "../sim/scenarios/range-rule2.ts";
import { rangeRule3 } from "../sim/scenarios/range-rule3.ts";
import type { Scenario } from "../sim/scenario-types.ts";
import { openPage, uiTest, type Suite } from "./fixtures.ts";
import { historyAt, nowAt, SHAS, seedScenario, task, timeOf } from "./history.ts";

/** The task: from #code, the teaser's label is the rule's; one press opens the range, its ends and headline the oracle's. */
async function insight(S: Suite, s: Scenario, max: number) {
  const truth = defaultRange(s);
  const shas = SHAS.get(s.name)!;
  const { page, errors } = await openPage(S, "#code");
  await nowAt(page);
  assert.equal((await page.textContent("#hx-panel .tl-teaser"))?.trim(), truth.label, "the teaser names the range by its rule");
  const t = task(page, max);
  await t.click("#hx-panel .tl-teaser");
  await historyAt(page);
  const at = await timeOf(page);
  assert.deepEqual([at.time, at.strip, at.height, at.from, at.to], ["history", "open", 56, shas[truth.from], shas[truth.to]]);
  assert.match(at.hash, /[?&]from=[^&]+/);
  assert.match(at.hash, /[?&]to=[^&]+/);
  assert.equal(at.label, truth.label);
  await page.waitForFunction(() => !!document.querySelector("#hx-panel .hs-head")?.textContent?.trim(), null, { timeout: 30_000 });
  t.done();
  assert.deepEqual(errors, []);
  await page.close();
}

{
  const test = uiTest("wit-insight1", { extra: seedScenario(rangeRule1) });
  // @req ARCH-25 ARCH-28
  test("rule 1: \"What changed since the last release?\" in at most 2 actions from the Code tab: the teaser reads Since v1.0.0, and pressing it opens v1.0.0 → HEAD", async ({ S }) => {
    await insight(S, rangeRule1, 2);
  });
}
{
  const test = uiTest("wit-insight2", { extra: seedScenario(rangeRule2) });
  // @req ARCH-25 ARCH-28
  test("rule 2: \"What changed in the last release?\" in at most 3 actions from the Code tab: the teaser reads What v2.11 shipped, and pressing it opens v2.10.1 → v2.11.1", async ({ S }) => {
    await insight(S, rangeRule2, 3);
  });
}
{
  const test = uiTest("wit-insight3", { extra: seedScenario(rangeRule3) });
  // @req ARCH-25 ARCH-28
  test("rule 3: \"What changed recently?\" in at most 2 actions from the Code tab, with fewer than 2 release tags: the teaser reads Last 50 commits, and pressing it opens them", async ({ S }) => {
    await insight(S, rangeRule3, 2);
  });
}
