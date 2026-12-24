/**
 * Time on the Code tab (ARCH-25, ARCH-28, UX-22) in headless Chrome, on the releases seed
 * (test/sim/scenarios/releases.ts): Now is the link with neither from nor to, and its strip is collapsed
 * onto HEAD; the teaser and ⌘K's range intents enter History by pushing from and to, Back and the strip's
 * Now end leave it, and the Map's rectangles never move. The strip open in History draws its histogram,
 * tags, horizon and overview; it is part of the stage island, so live updates (a transcript line, History's
 * own event) leave the range, the playhead and keyboard focus alone; axe is clean on it in every design.
 *
 * Run: npm run build && npx playwright test code-history.spec
 */
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { PARADIGMS } from "../../web/src/paradigms/index.js";
import { releases } from "../sim/scenarios/releases.ts";
import { axe, MERGE_NOTICE, NOW, nudge, openPage, settle, settlePaused, uiTest, type Page } from "./fixtures.ts";
import { historyAt, nowAt, SHAS, seedScenario, timeOf } from "./history.ts";

const test = uiTest("wit-history", { extra: seedScenario(releases) }, "running");
const DESIGNS: string[] = (PARADIGMS as { id: string }[]).map((p) => p.id);
const sha = (id: string) => SHAS.get("releases")![id]!;

/** The Map's rectangles, by node id: what must not move between Now and History. */
const rects = (page: Page) => page.$$eval("#hx-tree [role=treeitem] > rect:first-child", (rs) => rs.map((r) => `${r.parentElement!.id} ${["x", "y", "width", "height"].map((k) => r.getAttribute(k)).join(",")}`).sort());

// @req ARCH-25 ARCH-28
test("the teaser enters History by pushing from and to (tags where they exist); the strip opens from 24 px to 56 px with its histogram, tags and horizon; Back, and the strip's Now end, return to Now; the Map's rectangles stay where they were", async ({ S }) => {
  const { page, errors } = await openPage(S, "#code");
  await nowAt(page);
  let at = await timeOf(page);
  assert.deepEqual([at.time, at.strip, at.height, at.from, at.to, at.at], ["now", "collapsed", 24, null, null, null]);
  const before = await rects(page);
  const depth = await page.evaluate(() => history.length);
  await page.click("#hx-panel .tl-teaser");
  await historyAt(page);
  at = await timeOf(page);
  assert.deepEqual([at.time, at.strip, at.height, at.from, at.to], ["history", "open", 56, sha("c11"), sha("c21")]);
  assert.match(at.hash, /[?&]from=v2\.10\.1(&|$)/);
  assert.match(at.hash, /[?&]to=v2\.11\.1(&|$)/);
  assert.equal(await page.evaluate(() => history.length), depth + 1, "entering History pushed one entry");
  assert.deepEqual(await rects(page), before, "the Map didn't move");
  // The open strip: a bar per commit from c10 to HEAD, each 2 px wide at least, the five tags marked, the horizon at HEAD, the overview with its window.
  const strip = await page.evaluate(() => {
    const bars = [...document.querySelectorAll<SVGRectElement>("#code-stage .tl-hist .tl-col")];
    return {
      cols: bars.length,
      narrowest: Math.min(...bars.map((b) => b.getBoundingClientRect().width)),
      tags: [...document.querySelectorAll("#code-stage .tl-tag")].map((t) => t.getAttribute("data-name")),
      horizon: !!document.querySelector("#code-stage .tl-horizon"),
      window: !!document.querySelector("#code-stage .tl-over .tl-window"),
    };
  });
  assert.deepEqual([strip.cols, strip.tags, strip.horizon, strip.window], [15, ["v2.10.1", "v2.11.0", "v2.11.1"], true, true]);
  assert.ok(strip.narrowest >= 2, `${strip.narrowest} px`);
  await page.goBack();
  await nowAt(page);
  assert.deepEqual([(await timeOf(page)).time, (await timeOf(page)).hash.includes("from=")], ["now", false]);
  assert.deepEqual(await rects(page), before, "nor back in Now");
  await page.goForward();
  await historyAt(page);
  await page.click("#code-stage #tl-now");
  await nowAt(page);
  at = await timeOf(page);
  assert.ok(!/[?&](from|to|at)=/.test(at.hash), `Now's link has no from, to or at: ${at.hash}`);
  await page.goBack();
  await historyAt(page);
  assert.equal((await timeOf(page)).from, sha("c11"), "Back from Now returns to History");
  assert.deepEqual(errors, []);
  await page.close();
});

// @req ARCH-25
test("⌘K's range intents: \"compare v2.10 to v2.11\" opens History on v2.10.1 → v2.11.1, and \"since v2.11.0\" on v2.11.0 → HEAD", async ({ S }) => {
  for (const [q, from, to] of [["compare v2.10 to v2.11", "c11", "c21"], ["since v2.11.0", "c17", "c24"]] as const) {
    const { page, errors } = await openPage(S, "#overview");
    await page.keyboard.press("Control+k");
    await page.waitForSelector("#pal:not([hidden])", { state: "attached" });
    await page.fill("#pal-q", q);
    await page.locator("#pal-res li[data-i]").first().waitFor();
    await page.keyboard.press("Enter");
    await page.waitForFunction(() => location.hash.startsWith("#code"), undefined, { timeout: 20_000 });
    await historyAt(page);
    const at = await timeOf(page);
    assert.deepEqual([at.from, at.to], [sha(from), sha(to)], q);
    assert.deepEqual(errors, []);
    await page.close();
  }
});

// @req UX-22 ARCH-28
test("the strip is part of the stage island: with the playhead moved and keyboard focus on it, a transcript line (changed) and History's own event (history) leave the range, the playhead, focus and the strip's elements in place", async ({ S }) => {
  const w = await openPage(S, "#code?from=v2.10.1&to=v2.11.1");
  const { page } = w;
  await historyAt(page);
  await page.focus("#tl-at");
  await page.keyboard.press("ArrowLeft");
  await page.waitForFunction(() => /[?&]at=/.test(location.hash), null, { timeout: 5_000 });
  await settle(page);
  const before = await timeOf(page);
  assert.equal(before.at, sha("c20").slice(0, 12));
  await page.evaluate(() => { (window as unknown as { __tl: Element[] }).__tl = [document.querySelector("#code-stage")!, document.querySelector("#code-stage .tl")!, document.querySelector("#tl-at")!]; });
  const same = () => page.evaluate(() => {
    const [host, strip, at] = (window as unknown as { __tl: Element[] }).__tl;
    return host === document.querySelector("#code-stage") && strip === document.querySelector("#code-stage .tl") && at === document.querySelector("#tl-at") && document.activeElement === at;
  });
  for (const kind of ["changed", "history"] as const) {
    const poke = await nudge(page, S, kind);
    await page.clock.pauseAt((await page.evaluate(() => Date.now())) + 1_000);
    await page.clock.runFor(3_000);
    await settlePaused(page, w);
    await poke(w);
    assert.deepEqual(await timeOf(page), before, `${kind}: the range, playhead and link unchanged`);
    assert.ok(await same(), `${kind}: the stage, strip and playhead are the same elements, the playhead focused`);
    await page.clock.resume();
  }
  assert.deepEqual(w.errors, []);
  await page.close();
});

// @req ARCH-28
test("axe is clean on Code in History, the strip open, in every design, light and dark", async ({ S }) => {
  for (const id of DESIGNS) {
    for (const dark of [false, true]) {
      const { page, errors } = await openPage(S, "#code?from=v2.10.1&to=v2.11.1", { paradigm: id, dark });
      await historyAt(page);
      assert.deepEqual(await axe(page, [], "#code-stage"), [], `${id} ${dark ? "dark" : "light"}`);
      assert.deepEqual(errors, []);
      await page.close();
    }
  }
});

test.describe("on a first visit", () => {
  test.use({ visitor: "first" });

  // @req UX-24 ARCH-25
  test("someone new sees History's disclosure on the Code tab, alone, as a focusable panel line: what Wit reads and when, the size History may grow to once it has counted the commits, and the wit.json switch; Dismiss puts it away for good", async ({ S }) => {
    const { page, errors } = await openPage(S, "#code");
    await nowAt(page);
    await page.waitForFunction(() => /up to ~\d+ MB/.test(document.querySelector(".first-visit .first-visit-sub")?.textContent ?? ""), null, { timeout: 20_000 });
    const card = await page.evaluate(() => {
      const p = document.querySelector<HTMLElement>(".first-visit")!;
      return { n: document.querySelectorAll(".first-visit, .merge-notice").length, sub: p.querySelector(".first-visit-sub")!.textContent, merge: !!p.querySelector(".merge-notice-t"), live: p.closest("[aria-live], [role=status], [role=alert]") !== null, button: p.querySelector("button")?.textContent };
    });
    assert.deepEqual([card.n, card.merge, card.live], [1, false, false], "one card, the disclosure alone, never a live region");
    assert.match(card.sub!, /^Reading this release's changes now at low priority; the rest of history only when you open History, up to ~1 MB\. To read only the ranges you open, set "history": \{"background": false\} in wit\.json\.$/);
    assert.equal(card.button, "Dismiss the notice");
    await page.click(".first-visit button");
    await page.waitForFunction(() => !document.querySelector(".first-visit"));
    assert.notEqual(await page.evaluate((k) => localStorage.getItem(k), MERGE_NOTICE), null, "dismissing writes the card's key");
    assert.deepEqual(errors, []);
    await page.close();
  });
});

// @req ARCH-28 UI-27
test("History's own event reads the range again: a commit landing after the range (HEAD moved) is filled and its event redraws the strip with a column for it, with no read of the loader's own (the range is at its target tier)", async ({ S }) => {
  const { page, errors } = await openPage(S, "#code?from=v2.10.1&to=v2.11.1");
  await historyAt(page);
  const cols = () => page.$$eval("#code-stage .tl-hist .tl-col", (xs) => xs.length);
  assert.equal(await cols(), 15, "c10 to HEAD (c24)");
  const when = new Date(NOW - 3_600_000).toISOString();
  const git = (...args: string[]) => execFileSync("git", ["-c", "user.name=Wit", "-c", "user.email=wit@example.com", ...args], { cwd: S.root, env: { ...process.env, GIT_AUTHOR_DATE: when, GIT_COMMITTER_DATE: when } });
  writeFileSync(join(S.root, "src", "landed.ts"), "export const landed = 1;\n");
  git("add", "-A");
  git("commit", "-q", "-m", "feat: land after the range");
  await S.fill.refs();
  await page.waitForFunction((n) => document.querySelectorAll("#code-stage .tl-hist .tl-col").length === n, 16, { timeout: 30_000 });
  await settle(page);
  assert.equal(await page.$eval("#tl-b", (e) => e.getAttribute("aria-valuemax")), "15", "B may now reach the new HEAD");
  assert.ok((await page.$eval("#code-stage .tl-hist", (e) => e.outerHTML)).includes("tl-horizon"));
  assert.equal(await page.evaluate(() => document.querySelector("#tl-b")?.getAttribute("aria-valuetext")?.slice(0, 7)), (await timeOf(page)).to?.slice(0, 7), "the range itself unchanged");
  assert.deepEqual(errors, []);
  await page.close();
});
