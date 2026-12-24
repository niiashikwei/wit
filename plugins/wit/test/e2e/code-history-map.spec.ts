/**
 * The Map in History (ARCH-29, ARCH-26) in headless Chrome, on a small seed with a release, a cycle an AI product's
 * commit made, a rename, a removal and a file added after it: at the playhead, the range's files HEAD lacks are
 * dashed ghosts in their place, a renamed file has its arrow from its old place, a file not added yet is dotted, a
 * changed file has its solid stroke and the "+" pip when a flag is new there; the legend's change rows, New · n
 * (only=new) and Fixed · n; selecting a file puts each flag's lifecycle in the panel with the commit's AI mark and
 * basis, and each flag's source and confidence (git's test-first proxy: likely); moving the playhead moves no rectangle;
 * axe is clean in every design.
 *
 * Run: npm run build && npx playwright test code-history-map.spec
 */
import assert from "node:assert/strict";
import { PARADIGMS } from "../../web/src/paradigms/index.js";
import { scenario } from "../sim/scenario-types.ts";
import { DAY, NOW } from "../sim/time.ts";
import { axe, openPage, settle, uiTest, type Page } from "./fixtures.ts";
import { historyAt, SHAS, seedScenario } from "./history.ts";

const mod = (name: string, imports: string[] = []) => `${imports.map((p, i) => `import { v as i${i} } from "./${p}";\n`).join("")}export const v = "${name}";\nexport const ${name} = () => v${imports.map((_, i) => ` + i${i}`).join("")};\n`;
const OLD = `${mod("old")}export const keep = [${Array.from({ length: 40 }, (_, i) => i).join(", ")}];\n`;
const lifecycle = scenario({
  name: "lifecycle",
  steps: [
    { id: "c0", at: NOW - 5 * DAY, msg: "feat: start", files: { "src/api/a.ts": mod("a", ["b.ts"]), "src/api/b.ts": mod("b"), "src/api/c.ts": mod("c"), "src/api/old.ts": OLD, "src/db/q.ts": mod("q") } },
    { id: "c1", at: NOW - 4 * DAY, msg: "chore: release", files: { "README.md": "# lifecycle\n" }, tag: "v1.0.0" },
    { id: "c2", at: NOW - 3 * DAY, msg: "feat: b reads a\n\nCo-Authored-By: Claude <noreply@anthropic.com>", files: { "src/api/b.ts": mod("b", ["a.ts"]) } },
    { id: "c3", at: NOW - 2 * DAY, msg: "chore: tidy", files: { "src/api/old.ts": null, "src/api/new.ts": OLD, "src/api/c.ts": null } },
    { id: "c4", at: NOW - DAY, msg: "feat: d", files: { "src/api/d.ts": mod("d") } },
  ],
  expect: {},
});

const test = uiTest("wit-history-map", { extra: seedScenario(lifecycle) }, "running");
const DESIGNS: string[] = (PARADIGMS as { id: string }[]).map((p) => p.id);
const sha = (id: string) => SHAS.get("lifecycle")![id]!;
/** The Map at the playhead read and drawn: the change legend is there. */
const mapAt = async (page: Page) => {
  await historyAt(page);
  await page.waitForSelector('.hx-map .hx-legend [aria-label="Change in range"]', { timeout: 30_000 });
  await settle(page);
};
/** Each file cell's stroke class (changed, ghost, not yet), whether it has the pip and its rename arrow, by path. */
const cells = (page: Page) =>
  page.$$eval("#hx-tree a.hx-cell", (as) =>
    Object.fromEntries(as.map((a) => [a.getAttribute("data-path"), [["hx-chg", "hx-gone", "hx-later"].find((c) => a.classList.contains(c)) ?? null, !!a.querySelector(".hx-pip"), !!a.querySelector('path.hx-ren[marker-end="url(#hx-arw)"]'), a.classList.contains("hx-dim")]])),
  );
const rects = (page: Page) => page.$$eval("#hx-tree [role=treeitem] > rect:first-child", (rs) => rs.map((r) => `${r.parentElement!.id} ${["x", "y", "width", "height"].map((k) => r.getAttribute(k)).join(",")}`).sort());

// @req ARCH-29 ARCH-26 ARCH-30
test("at the playhead the Map draws the range's union with each file's change, the pip on a new flag and the change legend; New in range filters to only=new; a selected file's flags say when they came with the commit's AI mark; the playhead moves no rectangle", async ({ S }) => {
  const { page, errors } = await openPage(S, `#code?focus=src%2Fapi&from=v1.0.0&to=HEAD&at=${sha("c3")}`);
  await mapAt(page);
  const at3 = await cells(page);
  assert.deepEqual(at3["src/api/a.ts"], [null, true, false, false], "a's cycle came in c2: the pip; a itself unchanged");
  assert.deepEqual(at3["src/api/b.ts"], ["hx-chg", true, false, false]);
  assert.deepEqual(at3["src/api/c.ts"], ["hx-gone", false, false, false], "removed in c3: a ghost in its place");
  assert.deepEqual(at3["src/api/old.ts"], ["hx-gone", false, false, false]);
  assert.deepEqual(at3["src/api/new.ts"], ["hx-chg", false, true, false], "renamed in c3: its arrow from old.ts");
  assert.deepEqual(at3["src/api/d.ts"], ["hx-later", false, false, false], "added in c4, after the playhead");
  const legend = await page.$eval(".hx-map .hx-legend", (l) => ({
    change: [...l.querySelectorAll('[aria-label="Change in range"] li')].map((li) => li.textContent!.replace(": select to show only these", "")),
  }));
  assert.deepEqual(legend.change, ["Changed in range", "Removed in range", "Not yet added", "Renamed from", "New in range2", "Fixed0", "Ticked: changed at this step"]);
  const before = await rects(page);
  // The selected file's flags in the panel: the cycle, introduced in c2 by an AI product's commit (its trailer).
  await page.goto(`${S.base}#code?focus=src%2Fapi&from=v1.0.0&to=HEAD&at=${sha("c3")}&sel=src%2Fapi%2Fa.ts`);
  await mapAt(page);
  const flag = await page.locator("#hx-panel .hm-sel .hm-flag .hm-line").first().textContent();
  assert.equal(flag, `Import cycles · introduced · observed, certain: introduced in ${sha("c2").slice(0, 7)} “feat: b reads a” · AI (Claude Code) (trailer)`);
  // b's change in c2 came with no test: git's proxy event, likely, beside the cycle (ARCH-30).
  await page.goto(`${S.base}#code?focus=src%2Fapi&from=v1.0.0&to=HEAD&at=${sha("c3")}&sel=src%2Fapi%2Fb.ts`);
  await mapAt(page);
  await page.waitForSelector("#hx-panel #hm-sel-h:text-is('src/api/b.ts')");
  const tdd = await page.locator("#hx-panel .hm-sel .hm-flag", { hasText: "Test-first broken" }).locator(".hm-line").textContent();
  assert.equal(tdd, `Test-first broken · introduced · proxy, likely: introduced in ${sha("c2").slice(0, 7)} “feat: b reads a” · AI (Claude Code) (trailer)`);
  // New in range: only=new, the files with no new flag fade.
  await page.click('.hx-map .hx-legend [data-family="new"] a');
  await page.waitForFunction(() => location.hash.includes("only=new"));
  await mapAt(page);
  const only = await cells(page);
  assert.deepEqual([only["src/api/a.ts"]![3], only["src/api/b.ts"]![3], only["src/api/d.ts"]![3], only["src/api/new.ts"]![3]], [false, false, true, true]);
  // The playhead to c4: d is added, nothing moves.
  await page.goto(`${S.base}#code?focus=src%2Fapi&from=v1.0.0&to=HEAD&at=${sha("c4")}`);
  await mapAt(page);
  await page.waitForFunction(() => document.querySelector('#hx-tree a.hx-cell[data-path="src/api/d.ts"]')?.classList.contains("hx-chg"));
  assert.deepEqual(await rects(page), before, "the playhead moved no rectangle");
  assert.deepEqual(errors, []);
});

// @req ARCH-29
test("a Map at the playhead that fails to read leaves HEAD's files and the plain selection line, and is read again when the playhead moves", async ({ S }) => {
  const { page } = await openPage(S, "#code");
  let fail = true;
  let asked = 0;
  await page.route((u) => u.pathname === "/api/wit_evolution_page" && u.searchParams.get("detail") === "map", async (r) => {
    asked++;
    if (fail) return r.fulfill({ status: 500, json: { error: "History is busy" } });
    return r.continue();
  });
  await page.goto(`${S.base}#code?focus=src%2Fapi&from=v1.0.0&to=HEAD&at=${sha("c3")}&sel=src%2Fapi%2Fa.ts`);
  await historyAt(page);
  await page.waitForFunction(() => document.querySelector("#hx-panel .tl-sel")?.textContent === "Selected: src/api/a.ts");
  assert.ok(asked >= 1 && !(await page.$("#hx-tree a.hx-cell.hx-gone")), "no ghost without the Map at the playhead");
  fail = false;
  await page.goto(`${S.base}#code?focus=src%2Fapi&from=v1.0.0&to=HEAD&at=${sha("c4")}&sel=src%2Fapi%2Fa.ts`);
  await mapAt(page);
  await page.waitForSelector("#hx-panel .hm-sel");
});

// @req ARCH-29
test("axe is clean on the Map in History, with its ghosts, arrow, pips, change legend and the selected file's flags, in every design", async ({ S }) => {
  for (const paradigm of DESIGNS) {
    const { page } = await openPage(S, `#code?focus=src%2Fapi&from=v1.0.0&to=HEAD&at=${sha("c3")}&sel=src%2Fapi%2Fa.ts`, { paradigm });
    await mapAt(page);
    assert.deepEqual(await axe(page, [], ".hx-map"), [], paradigm);
    assert.deepEqual(await axe(page, [], "#hx-panel"), [], `${paradigm}: the panel`);
    await page.close();
  }
});

/** The canvas scene's boxes as the page drew them: each file's change outline, pip and tick, and its height, by key. */
const city = (page: Page) =>
  page.evaluate(() => {
    const c = document.querySelector<HTMLCanvasElement>("#hx-tree canvas");
    const scene = c ? (JSON.parse(c.dataset.scene!) as { mode: string; sel: string | null; boxes: { key: string; change?: string; pip?: boolean; touched?: boolean; z?: number }[] }) : null;
    return scene && { mode: scene.mode, sel: scene.sel, boxes: Object.fromEntries(scene.boxes.map((b) => [b.key, [b.change ?? null, !!b.pip, !!b.touched]])) };
  });

// @req ARCH-29 ARCH-24
test("in 2.5D the city stands at the playhead: each roof carries its file's change (changed, removed, not yet added) and the new flag's pip; a step moves the city on and ticks the file it touched; a selected file x-rays what stands in front of it", async ({ S }) => {
  const { page, errors } = await openPage(S, `#code?focus=src%2Fapi&from=v1.0.0&to=HEAD&at=${sha("c3")}&d3=0`);
  await historyAt(page);
  await page.waitForFunction(() => document.querySelector("#code-stage")?.getAttribute("data-renderer") === "canvas", null, { timeout: 30_000 });
  await page.waitForFunction(() => /hx-gone/.test(document.querySelector<HTMLCanvasElement>("#hx-tree canvas")?.dataset.scene ?? ""), null, { timeout: 30_000 });
  await settle(page);
  const at3 = (await city(page))!;
  assert.equal(at3.mode, "3d");
  assert.deepEqual(at3.boxes["src/api/b.ts"], ["hx-chg", true, false], "b changed in range, its cycle new: a solid outline and the pip on its roof");
  assert.deepEqual(at3.boxes["src/api/a.ts"], [null, true, false], "a unchanged, its cycle new");
  assert.deepEqual(at3.boxes["src/api/c.ts"], ["hx-gone", false, false], "removed in c3: a ghost");
  assert.deepEqual(at3.boxes["src/api/d.ts"], ["hx-later", false, false], "added in c4, after the playhead");
  // A step forward to c4: d is added there and ticked as the file the step touched.
  await page.focus("#hx-tree");
  await page.keyboard.press(".");
  await page.waitForFunction((s) => document.querySelector("#code-stage")?.getAttribute("data-at") === s, sha("c4").slice(0, 12));
  await page.waitForFunction(() => /"key":"src\/api\/d\.ts"[^}]*"change":"hx-chg"/.test(document.querySelector<HTMLCanvasElement>("#hx-tree canvas")?.dataset.scene ?? ""), null, { timeout: 30_000 });
  await settle(page);
  assert.deepEqual((await city(page))!.boxes["src/api/d.ts"], ["hx-chg", true, true], "c4: d added with no test (git's test-first proxy new there: the pip), and the step touched it");
  // X-ray: with a file selected, the buildings in front of it fade, and the stage says how many.
  await page.keyboard.press("End");
  await page.waitForFunction(() => location.hash.includes("sel="));
  await settle(page);
  assert.ok((await city(page))!.sel, "the selection is the scene's");
  assert.match((await page.getAttribute("#code-stage", "data-xray")) ?? "", /^\d+$/);
  assert.deepEqual(errors, []);
  await page.close();
});
