/**
 * The strip's sliders (UX-26) in headless Chrome, on the releases seed: A and B are one APG multi-thumb
 * slider (each thumb bounded by the other), the playhead a slider of its own over (A, B]; each says its
 * commit as "<sha> '<subject>' <date>"; arrows, Page Up/Down, Home and End move them, a range moved by
 * the keys is pushed into the link once they stop (Back restores it), and the playhead is replaced in it
 * (at=). Typing in the From picker moves nothing until it is applied.
 *
 * Run: npm run build && npx playwright test code-history-keys
 */
import assert from "node:assert/strict";
import { releases } from "../sim/scenarios/releases.ts";
import { openPage, settle, uiTest, type Page } from "./fixtures.ts";
import { historyAt, SHAS, seedScenario, timeOf } from "./history.ts";

const test = uiTest("wit-histkeys", { extra: seedScenario(releases) });
const sha = (id: string) => SHAS.get("releases")![id]!;
/** A commit as a slider says it: its short SHA, subject in quotes and day (UTC). */
const said = (id: string) => {
  const step = releases.steps.find((s) => s.id === id)!;
  const d = new Date(step.at);
  const day = `${d.getUTCDate()} ${["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"][d.getUTCMonth()]} ${d.getUTCFullYear()}`;
  return `${sha(id).slice(0, 7)} '${step.msg}' ${day}`;
};
/** A slider's role, name, bounds, value and words. */
/** What the stage's status region says. */
const status = (page: Page) => page.$eval("#hx-status", (e) => e.textContent);
const slider = (page: Page, id: string) => page.$eval(`#${id}`, (e) => ({ role: e.getAttribute("role"), name: e.getAttribute("aria-label"), min: Number(e.getAttribute("aria-valuemin")), max: Number(e.getAttribute("aria-valuemax")), now: Number(e.getAttribute("aria-valuenow")), text: e.getAttribute("aria-valuetext") }));

// @req UX-26 ARCH-28
test("A and B are an APG multi-thumb slider in a Range group, each bounded by the other, and the playhead a slider of its own; each names its commit as <sha> '<subject>' <date>", async ({ S }) => {
  const { page, errors } = await openPage(S, "#code?from=v2.10.1&to=v2.11.1");
  await historyAt(page);
  assert.equal(await page.$eval("#tl-a", (e) => e.closest("[role=group]")?.getAttribute("aria-label")), "Range");
  // The domain is c10 … c24: A at c11 is 1, B at c21 is 11.
  assert.deepEqual(await slider(page, "tl-a"), { role: "slider", name: "From", min: 0, max: 10, now: 1, text: said("c11") });
  assert.deepEqual(await slider(page, "tl-b"), { role: "slider", name: "To", min: 2, max: 14, now: 11, text: said("c21") });
  assert.deepEqual(await slider(page, "tl-at"), { role: "slider", name: "Playhead", min: 2, max: 11, now: 11, text: said("c21") });
  assert.deepEqual(errors, []);
  await page.close();
});

// @req UX-26 ARCH-28
test("the keys: arrows step a commit, Page Up/Down ten, Home and End go to the bound the other thumb sets; the range is pushed once the keys stop, and Back restores it", async ({ S }) => {
  const { page, errors } = await openPage(S, "#code?from=v2.10.1&to=v2.11.1");
  await historyAt(page);
  const depth = await page.evaluate(() => history.length);
  await page.focus("#tl-b");
  const steps: [string, number, string][] = [["ArrowLeft", 10, "c20"], ["Home", 2, "c12"], ["End", 14, "c24"], ["PageDown", 4, "c14"], ["ArrowUp", 5, "c15"], ["PageUp", 14, "c24"], ["ArrowDown", 13, "c23"]];
  for (const [key, now, id] of steps) {
    await page.keyboard.press(key);
    const b = await slider(page, "tl-b");
    assert.deepEqual([b.now, b.text], [now, said(id)], key);
  }
  await page.focus("#tl-a");
  await page.keyboard.press("End");
  assert.deepEqual(await slider(page, "tl-a").then((a) => [a.now, a.max, a.text]), [12, 12, said("c22")], "A's End is one short of B");
  assert.equal((await slider(page, "tl-b")).min, 13, "B's lower bound follows A");
  await page.waitForFunction((to) => location.hash.includes(`to=${to}`), sha("c23").slice(0, 12), { timeout: 5_000 });
  await historyAt(page);
  const moved = await timeOf(page);
  assert.deepEqual([moved.from, moved.to], [sha("c22"), sha("c23")]);
  assert.equal(await page.evaluate(() => history.length), depth + 1, "one entry for the keys' burst");
  await page.goBack();
  await page.waitForFunction(() => location.hash.includes("from=v2.10.1"));
  await historyAt(page);
  const back = await timeOf(page);
  assert.deepEqual([back.from, back.to], [sha("c11"), sha("c21")]);
  assert.deepEqual(await slider(page, "tl-b").then((b) => [b.now, b.text]), [11, said("c21")]);
  assert.deepEqual(errors, []);
  await page.close();
});

// @req UX-26 ARCH-28
test("the playhead's keys move it within (A, B], replaced in the link as at= with no new entry; typing in the From picker moves nothing until Enter applies it", async ({ S }) => {
  const { page, errors } = await openPage(S, "#code?from=v2.10.1&to=v2.11.1");
  await historyAt(page);
  const depth = await page.evaluate(() => history.length);
  await page.focus("#tl-at");
  await page.keyboard.press("Home");
  assert.deepEqual(await slider(page, "tl-at").then((a) => [a.now, a.text]), [2, said("c12")]);
  await page.waitForFunction((at) => location.hash.includes(`at=${at}`), sha("c12").slice(0, 12), { timeout: 5_000 });
  await settle(page);
  assert.equal(await page.evaluate(() => history.length), depth, "at= is replaced, never pushed");
  assert.equal((await timeOf(page)).at, sha("c12").slice(0, 12));
  await page.fill("#tl-from", "v2.11.0");
  await settle(page);
  assert.equal((await timeOf(page)).at, sha("c12").slice(0, 12), "typing moved nothing");
  await page.press("#tl-from", "Enter");
  await page.waitForFunction(() => location.hash.includes("from=v2.11.0"), null, { timeout: 5_000 });
  await historyAt(page);
  const at = await timeOf(page);
  assert.deepEqual([at.from, at.to], [sha("c17"), sha("c21")]);
  assert.ok(!/[?&]at=/.test(at.hash), "a new range drops a playhead outside it");
  assert.deepEqual(errors, []);
  await page.close();
});

/** Where a column's centre is on the strip, and a y on a thumb: its lower half holds a range thumb, its upper half the playhead (which sits on B until moved). */
const spot = (page: Page, col: number, half: "lower" | "upper") => page.$eval("#code-stage .tl-track", (t, [c, h]) => {
  const r = t.getBoundingClientRect();
  const n = document.querySelectorAll("#code-stage .tl-hist .tl-col").length;
  return { x: r.left + ((Number(c) + 0.5) / n) * r.width, y: r.top + r.height * (h === "lower" ? 0.8 : 0.2) };
}, [col, half] as const);
/** Presses on a thumb's half at its column, moves through `cols` (asserting the drafts each shows, nothing pushed meanwhile) and lets go. */
async function drag(page: Page, from: number, half: "lower" | "upper", moves: [number, string, number][]) {
  await page.$eval("#code-stage .tl-track", (t) => t.scrollIntoView({ block: "center" }));
  const start = await spot(page, from, half);
  const hash = await page.evaluate(() => location.hash);
  await page.mouse.move(start.x, start.y);
  await page.mouse.down();
  for (const [col, id, now] of moves) {
    const p = await spot(page, col, half);
    await page.mouse.move(p.x, start.y, { steps: 4 });
    assert.equal((await slider(page, id)).now, now, `dragged to ${col}: ${id} shows ${now}`);
  }
  assert.equal(await page.evaluate(() => location.hash), hash, "nothing is pushed while the thumb is held");
  await page.mouse.up();
}

// @req UX-26 ARCH-28
test("a drag: B's thumb follows the pointer within its bounds (never at or before A) and the range is pushed once, on release; the playhead's follows it within (A, B] and is replaced in the link (at=) on release; the playhead sitting on B leaves B's thumb to be dragged", async ({ S }) => {
  const { page, errors } = await openPage(S, "#code?from=v2.10.1&to=v2.11.1");
  await historyAt(page);
  const depth = await page.evaluate(() => history.length);
  // B (11, with the playhead on it): left past A clamps at A + 1 (2); then to c23 (13).
  await drag(page, 11, "lower", [[0, "tl-b", 2], [13, "tl-b", 13]]);
  await page.waitForFunction((to) => location.hash.includes(`to=${to}`), sha("c23").slice(0, 12), { timeout: 5_000 });
  await historyAt(page);
  const moved = await timeOf(page);
  assert.deepEqual([moved.from, moved.to], [sha("c11"), sha("c23")]);
  assert.equal(await page.evaluate(() => history.length), depth + 1, "one entry for the drag");
  assert.equal(await status(page), `Range end (B) set to ${sha("c23").slice(0, 7)}.`, "the brush's move is said: only the end it moved");
  // The new range has its own domain (10% of it before A): the playhead (on B) past B clamps at B; then to c15, four after A.
  const [a, b] = [(await slider(page, "tl-a")).now, (await slider(page, "tl-b")).now];
  await drag(page, b, "upper", [[b + 1, "tl-at", b], [a + 4, "tl-at", a + 4]]);
  await page.waitForFunction((at) => location.hash.includes(`at=${at}`), sha("c15").slice(0, 12), { timeout: 5_000 });
  await settle(page);
  assert.equal(await page.evaluate(() => history.length), depth + 1, "at= is replaced, never pushed");
  assert.equal((await timeOf(page)).at, sha("c15").slice(0, 12));
  assert.deepEqual(errors, []);
  await page.close();
});

// @req UX-26
test("a range moved at both ends in one burst says both ends once, A before B", async ({ S }) => {
  const { page, errors } = await openPage(S, "#code?from=v2.10.1&to=v2.11.1");
  await historyAt(page);
  await page.focus("#tl-a");
  await page.keyboard.press("ArrowLeft");
  await page.focus("#tl-b");
  await page.keyboard.press("ArrowRight");
  await page.waitForFunction((to) => location.hash.includes(`to=${to}`), sha("c22").slice(0, 12), { timeout: 5_000 });
  await historyAt(page);
  assert.equal(await status(page), `Range start (A) set to ${sha("c10").slice(0, 7)}. Range end (B) set to ${sha("c22").slice(0, 7)}.`);
  assert.deepEqual(errors, []);
  await page.close();
});

/** The tree's level as its badge names it, its focus, its items and how many are flagged, as the page draws them. */
const levelOf = (page: Page) => page.evaluate(() => {
  const t = document.querySelector<HTMLElement>("#hx-tree")!;
  const items = [...t.querySelectorAll('[role="treeitem"]')];
  return { word: document.querySelector("#code-stage .hx-level")!.textContent!.replace(/^L\d+ /, ""), focus: t.dataset.focus!, n: items.length, k: items.filter((i) => (i.getAttribute("data-flags") ?? "") !== "" || /flagged/.test(i.getAttribute("aria-label") ?? "") && !/ 0 flagged/.test(i.getAttribute("aria-label") ?? "")).length };
});

// @req UX-26
test("in History a drill and a level up each say the level once it is drawn: \"<level>: <focus>, n items, k flagged\", the project at the system level", async ({ S }) => {
  const { page, errors } = await openPage(S, "#code?from=v2.10.1&to=v2.11.1&sel=src%2Fbilling");
  await historyAt(page);
  await page.focus("#hx-tree");
  await page.keyboard.press("Enter");
  await page.waitForFunction(() => document.querySelector<HTMLElement>("#hx-tree")?.dataset.focus === "src/billing", null, { timeout: 20_000 });
  await historyAt(page);
  const mod = await levelOf(page);
  assert.equal(await status(page), `${mod.word}: src/billing, ${mod.n} ${mod.n === 1 ? "item" : "items"}, ${mod.k} flagged`);
  assert.ok(mod.n > 0);
  // Up, level by level, to the system level.
  for (let was = "src/billing"; was !== ""; ) {
    await page.keyboard.press("Backspace");
    await page.waitForFunction((f) => document.querySelector<HTMLElement>("#hx-tree")?.dataset.focus !== f, was, { timeout: 20_000 });
    await historyAt(page);
    const up = await levelOf(page);
    assert.equal(await status(page), `${up.word}: ${up.focus || "the project"}, ${up.n} ${up.n === 1 ? "item" : "items"}, ${up.k} flagged`);
    was = up.focus;
  }
  assert.deepEqual(errors, []);
  await page.close();
});
