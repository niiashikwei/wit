/**
 * SOLID L and I as design evidence (ARCH-30, ARCH-33, ARCH-34) in headless Chrome, on a small seed where a subtype
 * refuses a member its base implements (L: `Square.setWidth`, at c2) and an implementer stubs part of its interface (I:
 * `Cache : Store`, at c3). History's Design section lists both as introduced in their commits, each a "likely" flag
 * with its evidence sentence; on the Map, at the playhead and in Now, each file carries the L or I glyph hollow
 * (likely), and Now's insights give the same sentences. In every design.
 *
 * Run: npm run build && npx playwright test code-history-flags
 */
import assert from "node:assert/strict";
import { PARADIGMS } from "../../web/src/paradigms/index.js";
import { scenario } from "../sim/scenario-types.ts";
import { DAY, NOW } from "../sim/time.ts";
import { openPage, settle, uiTest, type Page } from "./fixtures.ts";
import { historyAt, SHAS, seedScenario } from "./history.ts";

const RECT = "export class Rectangle {\n  setWidth(w: number) {\n    this.w = w;\n  }\n  area() {\n    return this.w * this.h;\n  }\n}\n";
const SQUARE = 'export class Square extends Rectangle {\n  setWidth(w: number) {\n    throw new Error("Not implemented");\n  }\n}\n';
const STORE = "export interface Store {\n  get(k: string): string;\n  put(k: string, v: string): void;\n}\n";
const CACHE = 'export class Cache implements Store {\n  get(k: string) {\n    const v = this.m.get(k);\n    return v ?? "";\n  }\n  put(k: string, v: string) {\n    throw new Error("Not implemented");\n  }\n}\n';
const flags = scenario({
  name: "flags",
  steps: [
    { id: "c0", at: NOW - 5 * DAY, msg: "feat: shapes and a store", files: { "src/shapes/rectangle.ts": RECT, "src/store/store.ts": STORE } },
    { id: "c1", at: NOW - 4 * DAY, msg: "chore: release", files: { "README.md": "# flags\n" }, tag: "v1.0.0" },
    { id: "c2", at: NOW - 3 * DAY, msg: "feat: a square", files: { "src/shapes/square.ts": SQUARE } },
    { id: "c3", at: NOW - 2 * DAY, msg: "feat: a cache", files: { "src/store/cache.ts": CACHE } },
    { id: "c4", at: NOW - DAY, msg: "docs: notes", files: { "NOTES.md": "notes\n" } },
  ],
  expect: {},
});

const test = uiTest("wit-history-flags", { extra: seedScenario(flags) }, "running");
const DESIGNS: string[] = (PARADIGMS as { id: string }[]).map((p) => p.id);
const sha7 = (id: string) => SHAS.get("flags")![id]!.slice(0, 7);
const L = "Square.setWidth refuses what its base Rectangle implements";
const I = "Cache stubs put of Store while it implements get";

/** Waits for the Map's tree with a cell, then settles. */
async function cellAt(page: Page, path: string) {
  await page.waitForSelector(`#sum-code #hx-tree [data-path="${path}"]`, { timeout: 30_000 });
  await settle(page);
}
/** A cell's SOLID glyphs (each its family and fill) and its name: History's test-first events (no test came with c2 or c3) draw their own T beside them. */
const cell = (page: Page, path: string) =>
  page.$eval(`#hx-tree [data-path="${path}"]`, (a) => ({
    glyphs: [...a.querySelectorAll("g.sc-g[class*='sc-g-solid']")].map((g) => [...g.classList].filter((c) => c.startsWith("sc-g-") || c === "sc-lik" || c === "sc-obs").join(" ")),
    name: a.getAttribute("aria-label")!,
  }));

// @req ARCH-30 ARCH-33 ARCH-34
test("History's Design section lists an L and an I flag, each likely with its evidence sentence and the commit that introduced it; the Map at the playhead and Now's Map draw their glyphs hollow, and Now's insights give the same sentences, in every design", async ({ S }) => {
  for (const paradigm of DESIGNS) {
    const { page, errors } = await openPage(S, "#code?from=v1.0.0&to=HEAD", { paradigm });
    await historyAt(page);
    await page.waitForFunction(() => !!document.querySelector("#hx-panel .hs-head")?.textContent?.trim(), null, { timeout: 30_000 });
    await page.click("#hs-d-design");
    await page.waitForSelector("#hs-design .hs-item .hs-story");
    const stories = await page.$$eval("#hs-design .hs-item", (ls) => ls.map((l) => [l.querySelector(".hs-cls")!.textContent, l.querySelector(".hs-story")!.textContent]));
    // Equal on class, weight, severity and blame, the two keep the summary's last tie-break (by fid), so read them as a set.
    assert.deepEqual([...stories].sort((a, b) => (a[1]! < b[1]! ? -1 : 1)), [
      ["introduced", `likely: ${I} in src/store/cache.ts introduced in ${sha7("c3")}`],
      ["introduced", `likely: ${L} in src/shapes/square.ts introduced in ${sha7("c2")}`],
    ], paradigm);
    await cellAt(page, "src/store/cache.ts");
    const square = await cell(page, "src/shapes/square.ts");
    const cache = await cell(page, "src/store/cache.ts");
    assert.deepEqual(square.glyphs, ["sc-g-solid-l sc-lik"], `${paradigm}: the L glyph, hollow`);
    assert.deepEqual(cache.glyphs, ["sc-g-solid-i sc-lik"], `${paradigm}: the I glyph, hollow`);
    assert.match(square.name, /Liskov substitution \(likely\)/);
    assert.match(cache.name, /interface segregation \(likely\)/);

    await page.goto(`${S.base}#code?paradigm=${paradigm}`);
    await cellAt(page, "src/store/cache.ts");
    assert.deepEqual((await cell(page, "src/shapes/square.ts")).glyphs, ["sc-g-solid-l sc-lik"], `${paradigm}: Now's L glyph, hollow`);
    assert.deepEqual((await cell(page, "src/store/cache.ts")).glyphs, ["sc-g-solid-i sc-lik"], `${paradigm}: Now's I glyph, hollow`);
    const insights = await page.$$eval(".cv-ins li", (ls) => ls.map((l) => l.textContent!));
    assert.ok(insights.some((t) => t.includes("Likely Liskov break: Square.setWidth") && t.includes(`${L}.`)), `${paradigm}: Now's L insight in ${insights.join(" | ")}`);
    assert.ok(insights.some((t) => t.includes("Likely interface too wide: Cache : Store") && t.includes(`${I}.`)), `${paradigm}: Now's I insight in ${insights.join(" | ")}`);
    assert.deepEqual(errors, [], paradigm);
    await page.close();
  }
});
